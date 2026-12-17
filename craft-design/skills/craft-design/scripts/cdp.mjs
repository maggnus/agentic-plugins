// Shared headless Chromium / CDP driver, process-group cleanup and source-digest helpers.
import { spawn, execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { dirname, extname, join, relative, resolve, sep } from 'node:path';

export function sha256(value) {
  return createHash('sha256').update(value).digest('hex');
}

export function timed(promise, ms, message) {
  let timer;
  return Promise.race([
    promise,
    new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error(message)), ms);
      timer.unref?.();
    }),
  ]).finally(() => clearTimeout(timer));
}

// Authoritative browser lookup: when CHROME_PATH is set, use ONLY it (never silently fall back).
export function findBrowser() {
  if (Object.hasOwn(process.env, 'CHROME_PATH') && String(process.env.CHROME_PATH).trim() !== '') {
    return existsSync(process.env.CHROME_PATH) ? process.env.CHROME_PATH : null;
  }
  const home = process.env.HOME || '';
  const macApps = ['Google Chrome', 'Chromium', 'Microsoft Edge', 'Brave Browser', 'Google Chrome Canary'];
  for (const app of macApps) {
    const candidates = [
      `/Applications/${app}.app/Contents/MacOS/${app}`,
      ...(home ? [`${home}/Applications/${app}.app/Contents/MacOS/${app}`] : []),
    ];
    for (const candidate of candidates) {
      if (existsSync(candidate)) return candidate;
    }
  }
  const names = [
    'google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser',
    'microsoft-edge', 'microsoft-edge-stable', 'brave-browser',
  ];
  for (const name of names) {
    try {
      const found = execFileSync('which', [name], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
      if (found && existsSync(found)) return found;
    } catch {}
  }
  return null;
}

function killProcessGroup(chrome) {
  try {
    if (chrome.pid) {
      process.kill(-chrome.pid, 'SIGKILL');
      return;
    }
  } catch {}
  try { chrome.kill('SIGKILL'); } catch {}
}

async function removeProfile(profile) {
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      rmSync(profile, { recursive: true, force: true });
      return;
    } catch {
      if (attempt < 2) await new Promise(ok => { const t = setTimeout(ok, 40); t.unref?.(); });
    }
  }
}

export async function launchBrowser({
  prefix = 'craft-design-chrome-',
  startupTimeoutMs = 15000,
  connectTimeoutMs = 10000,
  commandTimeoutMs = 60000,
  extraArgs = [],
} = {}) {
  const executable = findBrowser();
  if (!executable) {
    const err = new Error('no Chrome, Chromium, Edge or Brave found; set CHROME_PATH or review statically');
    err.code = 'NO_BROWSER';
    throw err;
  }
  if (typeof WebSocket !== 'function') {
    const err = new Error('Node 22 or newer is required (global WebSocket)');
    err.code = 'NO_WEBSOCKET';
    throw err;
  }

  const profile = mkdtempSync(join(tmpdir(), prefix));
  const chrome = spawn(executable, [
    '--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run', '--no-default-browser-check',
    '--mute-audio', `--user-data-dir=${profile}`, '--remote-debugging-port=0', ...extraArgs, 'about:blank',
  ], { stdio: ['ignore', 'ignore', 'pipe'], detached: true });

  let socket = null;
  let seq = 0;
  let closingPromise = null;
  let closed = false;
  const pending = new Map();
  const listeners = new Set();

  const rejectPending = reason => {
    const err = reason instanceof Error ? reason : new Error(String(reason));
    for (const { ko } of pending.values()) ko(err);
    pending.clear();
  };

  const emergencyCleanup = sig => {
    closed = true;
    try { socket?.close(); } catch {}
    try { chrome.stderr?.removeAllListeners(); chrome.stderr?.destroy(); } catch {}
    killProcessGroup(chrome);
    try { chrome.unref(); } catch {}
    try { rmSync(profile, { recursive: true, force: true }); } catch {}
    process.off('SIGINT', onSigInt);
    process.off('SIGTERM', onSigTerm);
    process.exit(sig === 'SIGINT' ? 130 : 143);
  };
  const onSigInt = () => emergencyCleanup('SIGINT');
  const onSigTerm = () => emergencyCleanup('SIGTERM');
  process.on('SIGINT', onSigInt);
  process.on('SIGTERM', onSigTerm);

  const close = () => {
    if (closingPromise) return closingPromise;
    closed = true;
    closingPromise = (async () => {
      process.off('SIGINT', onSigInt);
      process.off('SIGTERM', onSigTerm);
      rejectPending('browser closed');
      listeners.clear();
      try { socket?.close(); } catch {}
      socket = null;
      const exited = new Promise(ok => {
        if (chrome.exitCode !== null || chrome.signalCode) ok();
        else chrome.once('exit', ok);
      });
      try {
        chrome.stderr?.removeAllListeners();
        chrome.stderr?.destroy();
      } catch {}
      killProcessGroup(chrome);
      await timed(exited, 3000, 'browser cleanup timed out').catch(() => {});
      try { chrome.unref(); } catch {}
      await removeProfile(profile);
    })();
    return closingPromise;
  };

  try {
    const endpoint = await timed(new Promise((ok, ko) => {
      let log = '';
      let settled = false;
      const done = (fn, val) => {
        if (settled) return;
        settled = true;
        chrome.off('error', onErr);
        chrome.off('exit', onExit);
        fn(val);
      };
      const onData = chunk => {
        log = (log + chunk).slice(-16000);
        if (!settled) {
          const match = log.match(/DevTools listening on (ws:\/\/\S+)/);
          if (match) done(ok, match[1]);
        }
      };
      const onErr = err => done(ko, err);
      const onExit = code => done(ko, new Error(`browser exited (${code}): ${log.trim().split('\n').slice(-2).join(' ')}`));
      chrome.stderr.on('data', onData);
      chrome.on('error', onErr);
      chrome.on('exit', onExit);
    }), startupTimeoutMs, 'browser startup timed out');

    socket = new WebSocket(endpoint);
    await timed(new Promise((ok, ko) => {
      socket.onopen = ok;
      socket.onerror = () => ko(new Error('cannot connect to the browser'));
    }), connectTimeoutMs, 'browser connection timed out');

    socket.onmessage = event => {
      let msg;
      try { msg = JSON.parse(event.data); } catch { return; }
      if (msg.id && pending.has(msg.id)) {
        const { ok, ko } = pending.get(msg.id);
        pending.delete(msg.id);
        msg.error ? ko(new Error(msg.error.message)) : ok(msg.result);
      } else if (msg.method) {
        for (const listener of [...listeners]) {
          try { listener(msg); } catch {}
        }
      }
    };
    socket.onclose = () => rejectPending('browser connection closed');
  } catch (err) {
    await close();
    throw err;
  }

  const send = (method, params = {}, sessionId, timeoutMs = commandTimeoutMs) => {
    if (closed || !socket || socket.readyState !== 1) {
      return Promise.reject(new Error(`browser connection is not open (${method})`));
    }
    const id = ++seq;
    const req = new Promise((ok, ko) => {
      pending.set(id, { ok, ko });
      try {
        socket.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
      } catch (err) {
        pending.delete(id);
        ko(err);
      }
    });
    return timed(req, timeoutMs, `${method} timed out`).finally(() => pending.delete(id));
  };

  const onEvent = handler => {
    listeners.add(handler);
    return () => { listeners.delete(handler); };
  };

  const onceEvent = (method, sessionId, timeoutMs = 0) => {
    let off = () => {};
    const promise = new Promise(ok => {
      off = onEvent(msg => {
        if (msg.method === method && (sessionId === undefined || msg.sessionId === sessionId)) {
          off();
          ok(msg.params);
        }
      });
    });
    if (timeoutMs > 0) {
      return timed(promise, timeoutMs, `${method} timed out`).finally(off);
    }
    return { promise, cancel: off };
  };

  const browser = {
    pid: chrome.pid,
    profile,
    get closed() { return closed; },
    send,
    onEvent,
    onceEvent,
    openPage: () => openPage(browser),
    close,
  };
  return browser;
}

export async function openPage(browser) {
  const { targetId } = await browser.send('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await browser.send('Target.attachToTarget', { targetId, flatten: true });
  const unsubs = new Set();
  let pageClosed = false;

  const send = (method, params = {}, timeoutMs) => browser.send(method, params, sessionId, timeoutMs);

  const on = (methodOrHandler, maybeHandler) => {
    const filterMethod = typeof methodOrHandler === 'string' ? methodOrHandler : null;
    const handler = filterMethod ? maybeHandler : methodOrHandler;
    const wrapped = msg => {
      if (msg.sessionId !== sessionId) return;
      if (filterMethod && msg.method !== filterMethod) return;
      handler(filterMethod ? msg.params : msg);
    };
    const off = browser.onEvent(wrapped);
    const cleanup = () => { off(); unsubs.delete(cleanup); };
    unsubs.add(cleanup);
    return cleanup;
  };

  const once = (method, timeoutMs = 0) => {
    let off = () => {};
    const promise = new Promise(ok => {
      off = on(method, params => {
        off();
        ok(params);
      });
    });
    if (timeoutMs > 0) {
      return timed(promise, timeoutMs, `${method} timed out`).finally(off);
    }
    return promise;
  };

  const close = async () => {
    if (pageClosed) return;
    pageClosed = true;
    for (const off of [...unsubs]) off();
    unsubs.clear();
    if (!browser.closed) {
      await browser.send('Target.closeTarget', { targetId }).catch(() => {});
    }
  };

  return { targetId, sessionId, send, on, once, close };
}

// Deterministic CLI exit: flush buffered stdout/stderr pipes cleanly, then exit.
export function exitClean(code = 0) {
  process.exitCode = code;
  let exited = false;
  const finish = () => {
    if (exited) return;
    exited = true;
    process.exit(code);
  };
  const guard = setTimeout(finish, 500);
  guard.unref?.();
  try {
    const flushStream = (stream, cb) => {
      if (!stream || stream.destroyed || !stream.writable) { cb(); return; }
      try { stream.write('', cb); } catch { cb(); }
    };
    flushStream(process.stdout, () => flushStream(process.stderr, finish));
  } catch {
    finish();
  }
}

// ---- Shared local relative asset discovery (HTML + local CSS/JS) ------------

const PROJECT_ROOT_MARKERS = [
  '.git',
  'package.json',
  'pnpm-workspace.yaml',
  'Cargo.toml',
  'go.mod',
  'pyproject.toml',
  '.craft-guide.json',
];

const ASSET_EXTENSIONS = {
  css: new Set(['.css']),
  js: new Set(['.js', '.mjs', '.cjs']),
  any: new Set(['.css', '.js', '.mjs', '.cjs']),
};

function realpathOrResolve(dirPath) {
  const abs = resolve(dirPath);
  try { return realpathSync(abs); } catch { return abs; }
}

function isInsideDir(targetPath, rootDir) {
  const realRoot = realpathOrResolve(rootDir);
  const prefix = realRoot.endsWith(sep) ? realRoot : realRoot + sep;
  return targetPath === realRoot || targetPath.startsWith(prefix);
}

function isForbiddenBoundary(dirPath) {
  const real = realpathOrResolve(dirPath);
  if (dirname(real) === real) return true;
  const anchors = [
    '/tmp', '/private', '/private/tmp', '/var', '/private/var',
    '/etc', '/private/etc', '/usr', '/opt', '/System', '/Library',
    '/Users', '/home', '/root',
    tmpdir(), homedir(),
  ];
  for (const rawAnchor of anchors) {
    if (!rawAnchor) continue;
    const anchor = realpathOrResolve(rawAnchor);
    if (isInsideDir(anchor, real)) return true;
  }
  return false;
}

function findProjectRoot(startDir) {
  let current = realpathOrResolve(startDir);
  for (let depth = 0; depth < 16; depth++) {
    if (isForbiddenBoundary(current)) return null;
    if (PROJECT_ROOT_MARKERS.some(marker => existsSync(join(current, marker)))) {
      return current;
    }
    const parent = dirname(current);
    if (parent === current) break;
    current = parent;
  }
  return null;
}

function boundedAncestor(baseDir, maxDepth) {
  let boundary = realpathOrResolve(baseDir);
  const steps = Math.max(0, Math.min(Number(maxDepth) || 0, 2));
  for (let i = 0; i < steps; i++) {
    const parent = dirname(boundary);
    if (parent === boundary || isForbiddenBoundary(parent)) break;
    boundary = parent;
  }
  return boundary;
}

export function isLocalRelativeHref(href) {
  if (!href || typeof href !== 'string') return false;
  const trimmed = href.trim();
  if (!trimmed || trimmed.startsWith('/') || trimmed.startsWith('#') || trimmed.startsWith('?')) return false;
  if (/^[a-z][a-z\d+.-]*:/i.test(trimmed)) return false;
  return true;
}

export function resolveLocalAssetPath(
  baseDir,
  href,
  { projectRoot = null, allowParentDepth = 0, kind = null, allowedExtensions = null } = {},
) {
  if (!baseDir || !isLocalRelativeHref(href)) return null;
  const clean = href.trim().split(/[?#]/)[0];
  if (!clean) return null;
  let decoded;
  try { decoded = decodeURIComponent(clean); } catch { return null; }
  if (decoded.includes('\0')) return null;
  const candidate = resolve(baseDir, decoded);
  if (!existsSync(candidate)) return null;
  let real, st;
  try {
    real = realpathSync(candidate);
    st = statSync(real);
  } catch {
    return null;
  }
  if (!st.isFile()) return null;
  const allowedExts = allowedExtensions
    ? new Set([...allowedExtensions].map(e => String(e).toLowerCase()))
    : (kind && ASSET_EXTENSIONS[kind]) || ASSET_EXTENSIONS.any;
  const ext = extname(real).toLowerCase();
  if (!ext || !allowedExts.has(ext)) return null;

  let boundaryRoot;
  if (projectRoot) {
    boundaryRoot = realpathOrResolve(projectRoot);
  } else {
    const detectedRoot = findProjectRoot(baseDir);
    if (detectedRoot) {
      boundaryRoot = detectedRoot;
    } else {
      boundaryRoot = allowParentDepth > 0 ? boundedAncestor(baseDir, allowParentDepth) : realpathOrResolve(baseDir);
    }
  }
  return isInsideDir(real, boundaryRoot) ? real : null;
}

function stripHtmlComments(html) {
  return html.replace(/<!--[\s\S]*?-->/g, '');
}

function extractCssImports(css) {
  const imports = [];
  const cleaned = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const re = /@import\s+(?:url\(\s*(?:"([^"]+)"|'([^']+)'|([^)\s]+))\s*\)|"([^"]+)"|'([^']+)')/gi;
  for (const m of cleaned.matchAll(re)) {
    const href = m[1] ?? m[2] ?? m[3] ?? m[4] ?? m[5];
    if (href) imports.push(href);
  }
  return imports;
}

export function collectLocalAssets(sourceFile, html, { projectCss = false } = {}) {
  const logicalBaseDir = dirname(resolve(sourceFile));
  const baseDir = realpathSync(logicalBaseDir);
  const detectedRoot = findProjectRoot(baseDir);
  const boundaryRoot = detectedRoot ?? (projectCss ? boundedAncestor(baseDir, 2) : baseDir);
  const stripped = stripHtmlComments(html);
  const cssFiles = [];
  const jsFiles = [];
  const seenCss = new Set();
  const seenJs = new Set();

  const addCss = (fromDir, logicalFromDir, href) => {
    const real = resolveLocalAssetPath(fromDir, href, { projectRoot: boundaryRoot, kind: 'css' });
    if (!real || seenCss.has(real)) return;
    seenCss.add(real);
    let content;
    try { content = readFileSync(real, 'utf8'); } catch { return; }
    let logicalPath = real;
    try {
      const clean = href.trim().split(/[?#]/)[0];
      const decoded = decodeURIComponent(clean);
      if (decoded && !decoded.includes('\0')) {
        logicalPath = resolve(logicalFromDir, decoded);
      }
    } catch {}
    cssFiles.push({
      href,
      path: real,
      logicalPath,
      relPath: relative(baseDir, real).split(sep).join('/'),
      content,
    });
    for (const imp of extractCssImports(content)) {
      addCss(dirname(real), dirname(logicalPath), imp);
    }
  };

  for (const m of stripped.matchAll(/<link\b([^>]*?)>/gi)) {
    const attrs = m[1];
    const relMatch = attrs.match(/\brel\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/i);
    const relVal = relMatch ? (relMatch[1] ?? relMatch[2] ?? relMatch[3] ?? '') : '';
    if (!/\bstylesheet\b/i.test(relVal)) continue;
    const hrefMatch = attrs.match(/\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/i);
    const href = hrefMatch ? (hrefMatch[1] ?? hrefMatch[2] ?? hrefMatch[3] ?? '') : '';
    if (href) addCss(baseDir, logicalBaseDir, href);
  }

  for (const m of stripped.matchAll(/<script\b([^>]*?)>/gi)) {
    const attrs = m[1];
    const srcMatch = attrs.match(/\bsrc\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/i);
    const src = srcMatch ? (srcMatch[1] ?? srcMatch[2] ?? srcMatch[3] ?? '') : '';
    if (!src) continue;
    const real = resolveLocalAssetPath(baseDir, src, { projectRoot: boundaryRoot, kind: 'js' });
    if (!real || seenJs.has(real)) continue;
    seenJs.add(real);
    jsFiles.push({
      src,
      path: real,
      relPath: relative(baseDir, real).split(sep).join('/'),
    });
  }

  return { baseDir, projectRoot: boundaryRoot, cssFiles, jsFiles };
}

export function computeSourceDigest(sourceFile, { projectCss = false } = {}) {
  const abs = resolve(sourceFile);
  const bytes = readFileSync(abs);
  const htmlSha256 = sha256(bytes);
  const html = bytes.toString('utf8');
  const { cssFiles, jsFiles } = collectLocalAssets(abs, html, { projectCss });
  const assetEntries = [];
  const seen = new Set();
  for (const item of [...cssFiles, ...jsFiles]) {
    if (seen.has(item.path)) continue;
    seen.add(item.path);
    assetEntries.push({
      path: item.relPath,
      sha256: sha256(readFileSync(item.path)),
    });
  }
  assetEntries.sort((a, b) => a.path.localeCompare(b.path));
  const assetsSha256 = assetEntries.length ? sha256(JSON.stringify(assetEntries)) : null;
  const sourceSha256 = assetsSha256 ? sha256(`${htmlSha256}\n${assetsSha256}`) : htmlSha256;
  return { sourceSha256, htmlSha256, assetsSha256, localAssets: assetEntries };
}
