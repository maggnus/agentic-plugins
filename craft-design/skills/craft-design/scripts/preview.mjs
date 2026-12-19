#!/usr/bin/env node
// craft-design preview: dependency-free read-only multi-frame viewing board.
//
//   node preview.mjs [root] [--port 4178] [--host 127.0.0.1]

import { createServer } from 'node:http';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, statSync, watch, createReadStream } from 'node:fs';
import { basename, extname, join, relative, resolve, sep } from 'node:path';

const SKIP = /(^|[\\/])(\.|node_modules)([\\/]|$)/;
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.htm': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.jsx': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.md': 'text/markdown; charset=utf-8', '.txt': 'text/plain; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif',
  '.webp': 'image/webp', '.avif': 'image/avif', '.ico': 'image/x-icon', '.woff': 'font/woff', '.woff2': 'font/woff2',
  '.ttf': 'font/ttf', '.otf': 'font/otf', '.mp4': 'video/mp4', '.webm': 'video/webm', '.mp3': 'audio/mpeg', '.wav': 'audio/wav',
};

const USAGE = 'usage: node preview.mjs [root] [--port 4178] [--host 127.0.0.1]';
const args = process.argv.slice(2);
function takeFlag(name) {
  const i = args.indexOf(name);
  if (i < 0) return undefined;
  const val = args[i + 1];
  if (val === undefined || val.startsWith('--')) {
    console.error(USAGE);
    process.exit(2);
  }
  return args.splice(i, 2)[1];
}

const portRaw = takeFlag('--port');
const hostRaw = takeFlag('--host');
if (args.some(a => a.startsWith('-')) || args.length > 1) {
  console.error(USAGE);
  process.exit(2);
}

const port = portRaw !== undefined ? Number(portRaw) : 4178;
const host = hostRaw || '127.0.0.1';
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  console.error(USAGE);
  process.exit(2);
}

const rawRoot = resolve(args[0] || 'design');
mkdirSync(rawRoot, { recursive: true });
const root = realpathSync(rawRoot);
const rootId = createHash('sha256').update(root).digest('hex');
const rootName = basename(root) || 'Design Board';
const encodePath = p => String(p).split('/').map(encodeURIComponent).join('/');

function hasHiddenOrSkippedSegment(relPath) {
  const parts = String(relPath).split(/[/\\]+/).filter(Boolean);
  return parts.some(seg => (seg.startsWith('.') && seg !== '.') || seg === 'node_modules');
}

function inside(rel, allowMissingIndex = false) {
  let decoded;
  try {
    decoded = decodeURIComponent(rel);
  } catch {
    return null;
  }
  if (decoded.includes('\0')) return null;
  if (hasHiddenOrSkippedSegment(decoded)) return null;
  const candidate = resolve(root, '.' + sep + decoded);
  if (candidate !== root && !candidate.startsWith(root + sep)) return null;
  let real;
  try {
    real = realpathSync(candidate);
  } catch {
    return null;
  }
  if (real !== root && !real.startsWith(root + sep)) return null;
  if (real !== root && hasHiddenOrSkippedSegment(relative(root, real))) return null;
  let st;
  try {
    st = statSync(real);
  } catch {
    return null;
  }
  if (st.isDirectory()) {
    if (!allowMissingIndex) return null;
    const idx = join(real, 'index.html');
    let realIdx;
    try {
      realIdx = realpathSync(idx);
    } catch {
      return null;
    }
    if (!realIdx.startsWith(root + sep)) return null;
    if (hasHiddenOrSkippedSegment(relative(root, realIdx))) return null;
    try {
      return statSync(realIdx).isFile() ? realIdx : null;
    } catch {
      return null;
    }
  }
  return st.isFile() ? real : null;
}

function htmlFiles(dir = root, out = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name.startsWith('.') || entry.name === 'node_modules') continue;
    const full = join(dir, entry.name);
    let real;
    try {
      real = realpathSync(full);
    } catch {
      continue;
    }
    if (!real.startsWith(root + sep)) continue;
    if (hasHiddenOrSkippedSegment(relative(root, real))) continue;
    let st;
    try {
      st = statSync(real);
    } catch {
      continue;
    }
    if (entry.isDirectory()) htmlFiles(full, out);
    else if (/\.html?$/i.test(entry.name) && st.isFile()) {
      out.push(relative(root, full).split(sep).join('/'));
    }
  }
  return out.sort();
}

function readVerificationSummary() {
  const vDir = join(root, '.craft-verification');
  if (!existsSync(vDir)) return null;
  const candidates = [];
  const direct = join(vDir, 'summary.json');
  if (existsSync(direct)) candidates.push(direct);
  try {
    for (const entry of readdirSync(vDir, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const p = join(vDir, entry.name, 'summary.json');
      if (existsSync(p)) candidates.push(p);
    }
  } catch {}
  let latestComplete = null;
  let latestCompleteMtime = -1;
  let latestAny = null;
  let latestAnyMtime = -1;
  for (const file of candidates) {
    try {
      const st = statSync(file);
      const data = JSON.parse(readFileSync(file, 'utf8'));
      const summary = {
        status: String(data.status || 'unknown'),
        stage: String(data.stage || 'full'),
        widths: Array.isArray(data.frames) ? data.frames.map(f => f.width).filter(Number.isFinite) : [],
        clean: Boolean(data.clean),
        updatedAt: new Date(st.mtimeMs).toISOString(),
      };
      if (st.mtimeMs > latestAnyMtime) {
        latestAny = summary;
        latestAnyMtime = st.mtimeMs;
      }
      if (summary.status !== 'incomplete' && st.mtimeMs > latestCompleteMtime) {
        latestComplete = summary;
        latestCompleteMtime = st.mtimeMs;
      }
    } catch {}
  }
  return latestComplete || latestAny;
}

function sanitizeGuides(rawGuides) {
  if (!Array.isArray(rawGuides)) return [];
  const out = [];
  for (const g of rawGuides.slice(0, 8)) {
    if (!g || typeof g !== 'object') continue;
    const kind = g.kind === 'columns' || g.kind === 'rows' || g.kind === 'grid' ? g.kind : null;
    if (!kind) continue;
    out.push({
      kind,
      count: Number.isFinite(Number(g.count)) && Number(g.count) > 0 ? Math.min(48, Math.round(Number(g.count))) : (kind === 'columns' ? 12 : 6),
      gutter: Number.isFinite(Number(g.gutter)) && Number(g.gutter) >= 0 ? Math.round(Number(g.gutter)) : 16,
      margin: Number.isFinite(Number(g.margin)) && Number(g.margin) >= 0 ? Math.round(Number(g.margin)) : 24,
      size: Number.isFinite(Number(g.size)) && Number(g.size) >= 4 ? Math.round(Number(g.size)) : 8,
      color: typeof g.color === 'string' && /^[#a-zA-Z0-9(),.%\s/-]{3,48}$/.test(g.color) ? g.color : null,
    });
  }
  return out;
}

function boardState() {
  const files = htmlFiles();
  const fallbackTitle = basename(root) || 'Design Board';
  const verification = readVerificationSummary();
  const manifestPath = join(root, 'design.json');
  if (existsSync(manifestPath)) {
    try {
      const data = JSON.parse(readFileSync(manifestPath, 'utf8'));
      if (data && Array.isArray(data.artboards)) {
        const pages = Array.isArray(data.pages)
          ? data.pages
              .filter(p => p && typeof p.id === 'string' && p.id.trim())
              .map(p => ({ id: p.id.trim(), name: typeof p.name === 'string' && p.name.trim() ? p.name.trim() : p.id.trim() }))
          : [];
        const artboards = [];
        data.artboards.forEach((item, index) => {
          if (!item || typeof item.file !== 'string' || !item.file.trim()) return;
          const cleanFile = item.file.replace(/^\/+/, '');
          const abs = inside(cleanFile, false);
          if (!abs) return;
          const relFile = relative(root, abs).split(sep).join('/');
          const w = Number(item.width);
          const h = Number(item.height);
          const x = item.x !== undefined && item.x !== null ? Number(item.x) : null;
          const y = item.y !== undefined && item.y !== null ? Number(item.y) : null;
          artboards.push({
            id: typeof item.id === 'string' && item.id.trim() ? item.id.trim() : `${relFile}-${index}`,
            title: typeof item.title === 'string' && item.title.trim() ? item.title.trim() : relFile,
            file: relFile,
            width: Number.isFinite(w) && w > 0 ? Math.round(w) : 1440,
            height: Number.isFinite(h) && h > 0 ? Math.round(h) : null,
            group: typeof item.group === 'string' && item.group.trim() ? item.group.trim() : relFile,
            ...(typeof item.page === 'string' && item.page.trim() ? { page: item.page.trim() } : {}),
            ...(Number.isFinite(x) ? { x: Math.round(x) } : {}),
            ...(Number.isFinite(y) ? { y: Math.round(y) } : {}),
            ...(Array.isArray(item.guides) ? { guides: sanitizeGuides(item.guides) } : {}),
          });
        });
        const sections = Array.isArray(data.sections)
          ? data.sections
              .filter(s => s && typeof s.name === 'string' && Number.isFinite(Number(s.w)) && Number.isFinite(Number(s.h)))
              .map((s, idx) => ({
                id: typeof s.id === 'string' && s.id.trim() ? s.id.trim() : `section-${idx + 1}`,
                name: s.name.trim(),
                x: Number.isFinite(Number(s.x)) ? Math.round(Number(s.x)) : 0,
                y: Number.isFinite(Number(s.y)) ? Math.round(Number(s.y)) : 0,
                w: Math.max(40, Math.round(Number(s.w))),
                h: Math.max(40, Math.round(Number(s.h))),
                ...(typeof s.page === 'string' && s.page.trim() ? { page: s.page.trim() } : {}),
                ...(typeof s.color === 'string' && /^[#a-zA-Z0-9(),.%\s/-]{3,48}$/.test(s.color) ? { color: s.color } : {}),
              }))
          : [];
        const notes = Array.isArray(data.notes)
          ? data.notes
              .filter(n => n && typeof n.text === 'string' && n.text.trim())
              .map((n, idx) => ({
                id: typeof n.id === 'string' && n.id.trim() ? n.id.trim() : `note-${idx + 1}`,
                kind: n.kind === 'title1' ? 'title1' : 'sticky',
                text: n.text.trim(),
                x: Number.isFinite(Number(n.x)) ? Math.round(Number(n.x)) : 0,
                y: Number.isFinite(Number(n.y)) ? Math.round(Number(n.y)) : 0,
                ...(Number.isFinite(Number(n.w)) ? { w: Math.max(80, Math.round(Number(n.w))) } : {}),
                ...(Number.isFinite(Number(n.maxW)) ? { maxW: Math.max(120, Math.round(Number(n.maxW))) } : {}),
                ...(typeof n.page === 'string' && n.page.trim() ? { page: n.page.trim() } : {}),
                ...(typeof n.color === 'string' && /^[#a-zA-Z0-9(),.%\s/-]{3,48}$/.test(n.color) ? { color: n.color } : {}),
              }))
          : [];
        const tokensAbs = typeof data.tokens === 'string' ? inside(data.tokens.replace(/^\/+/, ''), false) : null;
        return {
          rootName,
          mode: 'manifest',
          version: Number.isInteger(data.version) ? data.version : 1,
          title: typeof data.title === 'string' && data.title.trim() ? data.title.trim() : fallbackTitle,
          ...(tokensAbs ? { tokens: relative(root, tokensAbs).split(sep).join('/') } : {}),
          pages,
          sections,
          notes,
          files,
          artboards,
          verification,
        };
      }
    } catch {}
  }
  return {
    rootName,
    mode: 'auto',
    version: 1,
    title: fallbackTitle,
    pages: [],
    sections: [],
    notes: [],
    files,
    artboards: [],
    verification,
  };
}

const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const safeJson = obj => JSON.stringify(obj).replace(/</g, '\\u003c');

const BASE_STYLE = `
:root{color-scheme:light dark;--bg:oklch(96% .004 260);--canvas:oklch(92% .005 260);--fg:oklch(20% .01 260);--muted:oklch(48% .01 260);--line:oklch(85% .006 260);--panel:oklch(99% .002 260);--accent:oklch(55% .17 255);--dot:oklch(80% .008 260);--ok:oklch(52% .14 155);--warn:oklch(62% .16 70);--bad:oklch(56% .19 25)}
@media (prefers-color-scheme:dark){:root{--bg:oklch(17% .006 260);--canvas:oklch(14% .006 260);--fg:oklch(93% .004 260);--muted:oklch(68% .008 260);--line:oklch(29% .008 260);--panel:oklch(21% .007 260);--accent:oklch(72% .14 255);--dot:oklch(28% .01 260);--ok:oklch(70% .14 155);--warn:oklch(76% .14 75);--bad:oklch(70% .16 25)}}
*{box-sizing:border-box}
[hidden]{display:none!important}
html,body{height:100%;margin:0}
body{font:13px/1.4 -apple-system,BlinkMacSystemFont,"Segoe UI",system-ui,sans-serif;background:var(--bg);color:var(--fg);overflow:hidden}
a{color:inherit;text-decoration:none}
button{font:inherit;color:inherit;background:transparent;border:1px solid var(--line);border-radius:6px;padding:4px 9px;min-height:28px;cursor:pointer;white-space:nowrap}
button:hover{background:color-mix(in oklch,var(--fg) 8%,transparent)}
button:focus-visible,a:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
button[aria-pressed=true]{background:var(--fg);color:var(--bg);border-color:var(--fg)}
button:disabled{opacity:.4;cursor:not-allowed}
button:disabled:hover{background:transparent}
.muted{color:var(--muted)}
.badge{display:inline-flex;align-items:center;gap:5px;padding:2px 8px;border-radius:999px;border:1px solid var(--line);font-size:11px;font-weight:600;white-space:nowrap}
.badge[data-status="passed"]{color:var(--ok);border-color:color-mix(in oklch,var(--ok) 45%,transparent)}
.badge[data-status="needs-review"]{color:var(--warn);border-color:color-mix(in oklch,var(--warn) 45%,transparent)}
.badge[data-status="failed"],.badge[data-status="incomplete"]{color:var(--bad);border-color:color-mix(in oklch,var(--bad) 45%,transparent)}`;

const OVERLAY_CSS = ':host{position:absolute;inset:0;pointer-events:none;overflow:hidden}.grid{position:absolute;inset:0;display:none;background-image:linear-gradient(to right,rgba(59,130,246,.20) 1px,transparent 1px),linear-gradient(to bottom,rgba(59,130,246,.20) 1px,transparent 1px),linear-gradient(to right,rgba(59,130,246,.08) 1px,transparent 1px),linear-gradient(to bottom,rgba(59,130,246,.08) 1px,transparent 1px);background-size:64px 64px,64px 64px,8px 8px,8px 8px}.guides{position:absolute;inset:0;display:none}.guide-col{position:absolute;top:0;bottom:0;background:rgba(239,68,68,.09);border-left:1px solid rgba(239,68,68,.28);border-right:1px solid rgba(239,68,68,.28)}.guide-row{position:absolute;left:0;right:0;background:rgba(59,130,246,.08);border-top:1px solid rgba(59,130,246,.25);border-bottom:1px solid rgba(59,130,246,.25)}.ids{position:absolute;inset:0;display:none}.id-tag{position:absolute;font:600 10px/1.2 ui-monospace,SFMono-Regular,Menlo,monospace;color:#fff;background:rgba(15,23,42,.78);border:1px solid rgba(59,130,246,.65);border-radius:4px;padding:2px 5px;max-width:220px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.inspect-box{position:absolute;display:none;border:2px solid #2563eb;background:rgba(37,99,235,.12);border-radius:2px;box-sizing:border-box}';

const THEME_HELPER_JS = `
function detectDocThemes(doc) {
  const attrThemes = new Set();
  const mediaCss = { dark: [], light: [], 'high-contrast': [] };
  const themeRe = /\\[data-theme\\s*=\\s*(?:"([^"]+)"|'([^']+)'|([^\\]\\s]+))\\]/gi;
  const walk = rules => {
    if (!rules) return;
    for (const rule of rules) {
      if (rule.selectorText) {
        let m;
        themeRe.lastIndex = 0;
        while ((m = themeRe.exec(rule.selectorText)) !== null) {
          const id = (m[1] || m[2] || m[3] || '').trim().toLowerCase();
          if (id) attrThemes.add(id);
        }
      }
      if (rule.type === 4 && rule.conditionText) {
        const cond = rule.conditionText.toLowerCase();
        const inner = [...(rule.cssRules || [])].map(r => r.cssText).join('\\n');
        if (inner) {
          if (/prefers-color-scheme\\s*:\\s*dark/.test(cond)) mediaCss.dark.push(inner);
          if (/prefers-color-scheme\\s*:\\s*light/.test(cond)) mediaCss.light.push(inner);
          if (/prefers-contrast\\s*:\\s*more/.test(cond)) mediaCss['high-contrast'].push(inner);
        }
      }
      if (rule.cssRules && rule.cssRules.length) walk(rule.cssRules);
    }
  };
  for (const sheet of (doc.styleSheets || [])) {
    try { walk(sheet.cssRules); } catch {}
  }
  const supported = new Set(attrThemes);
  if (mediaCss.dark.length) supported.add('dark');
  if (mediaCss.light.length) supported.add('light');
  if (mediaCss['high-contrast'].length) supported.add('high-contrast');
  const initAttr = (doc.documentElement && doc.documentElement.getAttribute('data-theme') || '').toLowerCase();
  if ((supported.has('dark') || supported.has('high-contrast')) && initAttr !== 'dark') {
    supported.add('light');
  }
  return {
    attrThemes,
    mediaCss: {
      dark: mediaCss.dark.join('\\n'),
      light: mediaCss.light.join('\\n'),
      'high-contrast': mediaCss['high-contrast'].join('\\n'),
    },
    supported,
  };
}
function applyDocThemeMode(doc, mode, initialTheme, info) {
  const mediaId = '__craft-preview-media-theme';
  const oldMedia = doc.getElementById(mediaId);
  if (oldMedia) oldMedia.remove();
  if (mode === 'auto') {
    if (initialTheme !== null && initialTheme !== undefined) doc.documentElement.setAttribute('data-theme', initialTheme);
    else doc.documentElement.removeAttribute('data-theme');
    return;
  }
  doc.documentElement.setAttribute('data-theme', mode);
  if (info && !info.attrThemes.has(mode) && info.mediaCss[mode] && doc.head) {
    const st = doc.createElement('style');
    st.id = mediaId;
    st.textContent = info.mediaCss[mode];
    doc.head.appendChild(st);
  }
}
function syncThemeButtons(groupEl, supportedSet, activeMode, onPick) {
  if (!groupEl) return activeMode;
  groupEl.querySelectorAll('[data-theme-custom="1"]').forEach(el => el.remove());
  const builtins = new Set(['auto', 'light', 'dark', 'high-contrast']);
  for (const id of [...supportedSet].sort()) {
    if (builtins.has(id)) continue;
    const btn = document.createElement('button');
    btn.dataset.themeMode = id;
    btn.dataset.themeCustom = '1';
    btn.setAttribute('aria-pressed', String(activeMode === id));
    btn.textContent = id;
    btn.title = 'Force data-theme=' + id + ' in memory';
    btn.addEventListener('click', () => onPick(id));
    groupEl.appendChild(btn);
  }
  let nextMode = activeMode;
  if (nextMode !== 'auto' && !supportedSet.has(nextMode)) nextMode = 'auto';
  const hasAlternateThemes = supportedSet.size > 0;
  groupEl.hidden = !hasAlternateThemes;
  for (const btn of groupEl.querySelectorAll('[data-theme-mode]')) {
    const id = btn.dataset.themeMode;
    if (id === 'auto') {
      btn.disabled = !hasAlternateThemes;
      btn.hidden = !hasAlternateThemes;
      btn.title = hasAlternateThemes ? 'Document default theme' : 'Single-theme document (no alternate CSS themes declared)';
    } else {
      const ok = supportedSet.has(id);
      btn.disabled = !ok;
      btn.hidden = !ok;
      btn.title = ok
        ? 'Preview ' + id + ' theme in memory'
        : 'Not declared in this page\\'s CSS (add [data-theme="' + id + '"]' + (id === 'dark' ? ' or prefers-color-scheme: dark' : id === 'high-contrast' ? ' or prefers-contrast: more' : '') + ')';
    }
    btn.setAttribute('aria-pressed', String(nextMode === id));
  }
  return nextMode;
}
`;

function indexPage() {
  const initial = boardState();
  const navLinks = initial.files.map(f => `<a class="file-chip" data-file="${esc(f)}" href="/view/${encodePath(f)}">${esc(f)}</a>`).join('');
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(initial.title)} · craft-design preview</title><style>${BASE_STYLE}
body{display:flex;flex-direction:column;--zoom:1}
header.topbar{display:flex;align-items:center;gap:10px;padding:8px 14px;border-bottom:1px solid var(--line);background:var(--panel);z-index:20;flex-wrap:wrap}
.brand{display:flex;align-items:baseline;gap:8px;margin-right:4px}
.brand strong{font-size:14px;font-weight:600}
.files-bar{display:flex;align-items:center;gap:4px;overflow-x:auto;max-width:34vw;padding:2px 0}
.file-chip{display:inline-flex;align-items:center;gap:4px;padding:3px 8px;border:1px solid var(--line);border-radius:6px;font-size:12px;white-space:nowrap}
.file-chip:hover{background:color-mix(in oklch,var(--fg) 8%,transparent)}
.spacer{flex:1}
.group{display:flex;align-items:center;gap:4px}
.viewport{position:relative;flex:1;overflow:hidden;background-color:var(--canvas);background-image:radial-gradient(var(--dot) 1px,transparent 1px);background-size:20px 20px;cursor:grab;user-select:none}
.viewport.panning{cursor:grabbing}
.stage{position:absolute;left:0;top:0;transform-origin:0 0;will-change:transform}
.group-title{position:absolute;font-size:13px;font-weight:600;color:var(--muted);white-space:nowrap;transform-origin:top left;transform:scale(calc(1 / var(--zoom))) translateY(calc(-100% - 34px));pointer-events:none}
.board{position:absolute;background:#fff;box-shadow:0 0 0 1px var(--line),0 10px 30px oklch(0% 0 0/.12);border-radius:2px}
.board-label{position:absolute;left:0;bottom:100%;padding-bottom:6px;display:flex;align-items:center;gap:8px;white-space:nowrap;transform-origin:bottom left;transform:scale(calc(1 / var(--zoom)));font-size:12px;max-width:calc((100% + 64px) * var(--zoom));overflow:hidden}
.board-label strong{font-weight:600;overflow:hidden;text-overflow:ellipsis}
.board-label .dims{color:var(--muted);font-variant-numeric:tabular-nums}
.board-label a{color:var(--muted);padding:1px 5px;border-radius:4px;border:1px solid transparent}
.board-label a:hover{color:var(--fg);border-color:var(--line);background:var(--panel)}
.board-body{position:relative;width:100%;height:100%;overflow:hidden}
.board-body iframe{display:block;border:0;width:100%;height:100%;background:#fff}
.overlay-host{position:absolute;inset:0;pointer-events:none;z-index:5}
.pages-bar{display:flex;align-items:center;gap:6px;padding:6px 14px;border-bottom:1px solid var(--line);background:var(--panel);overflow-x:auto}
.canvas-section{position:absolute;border:1.5px dashed color-mix(in oklch,var(--fg) 26%,transparent);background:color-mix(in oklch,var(--fg) 3%,transparent);border-radius:14px;pointer-events:none}
.canvas-section-label{position:absolute;left:0;bottom:calc(100% + 10px);font-size:15px;font-weight:700;color:var(--fg);white-space:nowrap;transform-origin:bottom left;transform:scale(calc(1 / var(--zoom)))}
.canvas-note-title1{position:absolute;font-size:32px;font-weight:700;line-height:1.15;color:var(--fg);pointer-events:none;letter-spacing:-0.02em}
.canvas-note-sticky{position:absolute;padding:16px 18px;border-radius:10px;background:#fef3c7;color:#1c1917;border:1px solid rgba(180,83,9,.28);box-shadow:0 6px 18px rgba(0,0,0,.1);font:14px/1.45 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;pointer-events:none;white-space:pre-wrap}
.drawer{position:fixed;top:52px;right:14px;width:340px;max-height:calc(100vh - 70px);overflow:auto;background:var(--panel);border:1px solid var(--line);border-radius:10px;box-shadow:0 12px 32px oklch(0% 0 0/.18);padding:14px;z-index:40;display:grid;gap:10px}
.drawer-head{display:flex;align-items:center;justify-content:space-between;gap:8px;border-bottom:1px solid var(--line);padding-bottom:8px}
.drawer-head strong{font-size:13px}
.kv{display:grid;grid-template-columns:84px 1fr;gap:4px 8px;font-size:12px}
.kv dt{color:var(--muted)}.kv dd{margin:0;word-break:break-word;font-family:ui-monospace,SFMono-Regular,Menlo,monospace}
.swatch-row{display:flex;align-items:center;gap:8px;padding:4px 0;font-size:12px;border-bottom:1px solid color-mix(in oklch,var(--line) 60%,transparent)}
.swatch-dot{width:18px;height:18px;border-radius:4px;border:1px solid var(--line);flex:none}
.tweak-row{display:grid;gap:4px;padding:6px 0;border-bottom:1px solid color-mix(in oklch,var(--line) 60%,transparent);font-size:12px}
.tweak-row label{display:flex;justify-content:space-between;font-weight:500}
.tweak-row input,.tweak-row select{font:inherit;padding:4px 6px;border:1px solid var(--line);border-radius:5px;background:var(--bg);color:var(--fg)}
.toast{position:fixed;left:50%;bottom:18px;transform:translateX(-50%);background:var(--fg);color:var(--bg);padding:6px 12px;border-radius:8px;font-size:12px;z-index:60;opacity:0;pointer-events:none;transition:opacity .15s}
.toast.show{opacity:1}
.empty{position:absolute;inset:0;display:grid;place-items:center;padding:24px;text-align:center}
.empty-card{max-width:440px;background:var(--panel);border:1px solid var(--line);border-radius:12px;padding:24px;box-shadow:0 8px 28px oklch(0% 0 0/.08)}
.empty-card h2{margin:0 0 8px;font-size:16px}
.empty-card p{margin:0;color:var(--muted)}
</style></head><body>
<header class="topbar">
  <div class="brand"><strong id="board-title">${esc(initial.title)}</strong><span class="muted" id="file-count">${initial.files.length} file${initial.files.length === 1 ? '' : 's'}</span><span class="badge" id="verify-badge" hidden></span></div>
  <nav class="files-bar" id="files-bar" aria-label="Files">${navLinks}</nav>
  <div class="spacer"></div>
  <div class="group" id="layout-group" role="group" aria-label="Layout widths">
    <button data-layout="pair" aria-pressed="true">Pair 1440+390</button>
    <button data-layout="1440">1440</button>
    <button data-layout="1024">1024</button>
    <button data-layout="768">768</button>
    <button data-layout="390">390</button>
  </div>
  <div class="group" id="theme-group" role="group" aria-label="Theme preview">
    <button data-theme-mode="auto" aria-pressed="true" title="Document default theme">Theme: Auto</button>
    <button data-theme-mode="light" aria-pressed="false" title="Force data-theme=light in memory">Light</button>
    <button data-theme-mode="dark" aria-pressed="false" title="Force data-theme=dark in memory">Dark</button>
    <button data-theme-mode="high-contrast" aria-pressed="false" title="Force data-theme=high-contrast in memory">High Contrast</button>
  </div>
  <div class="group" role="group" aria-label="Camera">
    <button id="btn-fit" title="Fit all (Cmd/Ctrl+0)">Fit</button>
    <button id="btn-zoom-out" title="Zoom out (Cmd/Ctrl+-)">−</button>
    <button id="btn-zoom-reset" title="100% (Cmd/Ctrl+1)">100%</button>
    <button id="btn-zoom-in" title="Zoom in (Cmd/Ctrl+=)">+</button>
  </div>
  <button id="btn-grid" aria-pressed="false" title="Toggle 8px grid & layout guides (Shift+G)">Grid 8px</button>
  <button id="btn-ids" aria-pressed="false" title="Toggle data-craft-id labels">IDs</button>
  <button id="btn-reduced-motion" aria-pressed="false" title="Preview with reduced motion">Reduce Motion</button>
  <button id="btn-inspect" aria-pressed="false" title="Click any element to inspect & copy for agent">Inspect</button>
  <button id="btn-tokens" aria-pressed="false" title="Live tokens and contrast ratios">Tokens</button>
  <button id="btn-tweaks" aria-pressed="false" title="Declarative tweaks panel">Tweaks</button>
</header>
<nav class="pages-bar" id="pages-bar" aria-label="Canvas pages" hidden></nav>
<main class="viewport" id="viewport">
  <div class="stage" id="stage"></div>
  <div class="empty" id="empty" ${initial.files.length ? 'hidden' : ''}>
    <div class="empty-card">
      <h2>No HTML files yet</h2>
      <p>Watching <code>${esc(rootName)}</code>. Frames appear automatically when the first HTML artifact is written.</p>
    </div>
  </div>
</main>
<aside class="drawer" id="inspector-drawer" hidden aria-label="Element inspector"></aside>
<aside class="drawer" id="tokens-drawer" hidden aria-label="Tokens and contrast"></aside>
<aside class="drawer" id="tweaks-drawer" hidden aria-label="Declarative tweaks"></aside>
<div class="toast" id="toast" role="status" aria-live="polite"></div>
<script>
const INITIAL = ${safeJson(initial)};
const GAP_X = 96, GAP_Y = 420, MIN_ZOOM = 0.15, MAX_ZOOM = 4;
const viewport = document.getElementById('viewport');
const stage = document.getElementById('stage');
const emptyEl = document.getElementById('empty');
const filesBar = document.getElementById('files-bar');
const layoutGroup = document.getElementById('layout-group');
const themeGroup = document.getElementById('theme-group');
const boardTitle = document.getElementById('board-title');
const fileCount = document.getElementById('file-count');
const verifyBadge = document.getElementById('verify-badge');
const zoomResetBtn = document.getElementById('btn-zoom-reset');
const gridBtn = document.getElementById('btn-grid');
const idsBtn = document.getElementById('btn-ids');
const reducedMotionBtn = document.getElementById('btn-reduced-motion');
const inspectBtn = document.getElementById('btn-inspect');
const tokensBtn = document.getElementById('btn-tokens');
const tweaksBtn = document.getElementById('btn-tweaks');
const pagesBar = document.getElementById('pages-bar');
const inspectorDrawer = document.getElementById('inspector-drawer');
const tokensDrawer = document.getElementById('tokens-drawer');
const tweaksDrawer = document.getElementById('tweaks-drawer');
const toastEl = document.getElementById('toast');

let state = INITIAL;
let layoutMode = localStorage.getItem('craft-board-layout') || 'pair';
let showGrid = localStorage.getItem('craft-board-grid') === '1';
let showIds = localStorage.getItem('craft-board-ids') === '1';
let reduceMotion = localStorage.getItem('craft-board-rm') === '1';
let inspectMode = false;
let showTokensDrawer = false;
let showTweaksDrawer = false;
let activePage = INITIAL.pages && INITIAL.pages.length ? INITIAL.pages[0].id : null;
let activeTweakOverrides = {};
let toastTimer = null;
let themeMode = 'auto';
let cam = { x: 48, y: 64, zoom: 1 };
let boards = [];
let bounds = { minX: 0, minY: 0, maxX: 0, maxY: 0, width: 0, height: 0 };
let spaceDown = false;
let initializedCamera = false;

function encodePath(p) {
  return String(p).split('/').map(encodeURIComponent).join('/');
}

function escHtml(s) {
  return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}

function defaultHeight(width) {
  return width < 600 ? 844 : 900;
}

function renderVerifyBadge(v) {
  if (!v || !v.status) { verifyBadge.hidden = true; return; }
  verifyBadge.hidden = false;
  verifyBadge.dataset.status = v.status;
  const w = v.widths && v.widths.length ? ' (' + v.widths.join(', ') + ')' : '';
  const st = v.stage && v.stage !== 'full' ? ' [' + v.stage + ']' : '';
  verifyBadge.textContent = 'Verify: ' + v.status + st + w;
}

function showToast(msg) {
  toastEl.textContent = msg;
  toastEl.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.remove('show'), 1600);
}

function copyText(text, label) {
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(text).then(() => showToast(label || 'Copied')).catch(() => showToast('Copy unavailable'));
  } else {
    showToast(label || 'Ready');
  }
}

function pageMatches(itemPage) {
  if (!state.pages || !state.pages.length || !activePage) return true;
  if (!itemPage) return activePage === state.pages[0].id;
  return itemPage === activePage;
}

function buildSpecs(data) {
  if (data.mode === 'manifest') {
    return data.artboards.filter(a => pageMatches(a.page)).map(a => ({
      id: a.id,
      title: a.title,
      file: a.file,
      width: a.width,
      fixedHeight: a.height,
      height: a.height || defaultHeight(a.width),
      group: a.group || a.file,
      explicitX: typeof a.x === 'number' ? a.x : null,
      explicitY: typeof a.y === 'number' ? a.y : null,
      guides: Array.isArray(a.guides) ? a.guides : [],
    }));
  }
  const widths = layoutMode === 'pair' ? [1440, 390] : [Number(layoutMode) || 1440];
  const specs = [];
  for (const file of data.files) {
    for (const w of widths) {
      specs.push({
        id: file + '@' + w,
        title: widths.length > 1 ? file + ' · ' + w + 'px' : file,
        file,
        width: w,
        fixedHeight: null,
        height: defaultHeight(w),
        group: file,
        explicitX: null,
        explicitY: null,
        guides: [],
      });
    }
  }
  return specs;
}

function layoutBoards(list) {
  const hasExplicit = list.length > 0 && list.every(b => b.explicitX !== null && b.explicitY !== null);
  const groupLabels = [];
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  const includeRect = (x, y, w, h) => {
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x + w > maxX) maxX = x + w;
    if (y + h > maxY) maxY = y + h;
  };
  if (hasExplicit) {
    for (const b of list) {
      b.x = b.explicitX;
      b.y = b.explicitY;
      includeRect(b.x, b.y - 48, b.width, b.height + 48);
    }
  } else {
    const groups = [];
    const byGroup = new Map();
    for (const b of list) {
      let arr = byGroup.get(b.group);
      if (!arr) { arr = []; byGroup.set(b.group, arr); groups.push([b.group, arr]); }
      arr.push(b);
    }
    let y = 0;
    for (const [groupName, items] of groups) {
      let x = 0;
      let rowH = 0;
      groupLabels.push({ name: groupName, x: 0, y });
      for (const b of items) {
        b.x = x;
        b.y = y;
        includeRect(b.x, b.y - 96, b.width, b.height + 96);
        x += b.width + GAP_X;
        if (b.height > rowH) rowH = b.height;
      }
      y += rowH + GAP_Y;
    }
  }
  for (const sec of (state.sections || []).filter(s => pageMatches(s.page))) {
    includeRect(sec.x, sec.y - 48, sec.w, sec.h + 48);
  }
  for (const note of (state.notes || []).filter(n => pageMatches(n.page))) {
    includeRect(note.x, note.y, note.w || note.maxW || 280, 120);
  }
  if (!Number.isFinite(minX)) return { groups: [], bounds: { minX: 0, minY: 0, maxX: 0, maxY: 0, width: 0, height: 0 } };
  return {
    groups: groupLabels,
    bounds: { minX, minY, maxX, maxY, width: Math.max(1, maxX - minX), height: Math.max(1, maxY - minY) },
  };
}

function applyCamera() {
  stage.style.transform = 'translate3d(' + cam.x + 'px,' + cam.y + 'px,0) scale(' + cam.zoom + ')';
  document.body.style.setProperty('--zoom', String(cam.zoom));
  zoomResetBtn.textContent = Math.round(cam.zoom * 100) + '%';
}

function zoomAt(cx, cy, factor) {
  const next = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, cam.zoom * factor));
  const ratio = next / cam.zoom;
  cam.x = cx - (cx - cam.x) * ratio;
  cam.y = cy - (cy - cam.y) * ratio;
  cam.zoom = next;
  applyCamera();
}

function fitView() {
  if (!boards.length) { cam = { x: 48, y: 64, zoom: 1 }; applyCamera(); return; }
  const rect = viewport.getBoundingClientRect();
  const pad = 84;
  const availW = Math.max(120, rect.width - pad * 2);
  const availH = Math.max(120, rect.height - pad * 2);
  const bw = Math.max(1, bounds.width);
  const bh = Math.max(1, bounds.height);
  const fitH = Math.min(bh, 2400);
  const z = Math.min(1, Math.max(MIN_ZOOM, Math.min(availW / bw, availH / fitH)));
  cam.zoom = z;
  cam.x = (rect.width - bw * z) / 2 - bounds.minX * z;
  cam.y = bh > 2400 ? (pad - bounds.minY * z) : ((rect.height - bh * z) / 2 - bounds.minY * z);
  applyCamera();
}

function focusBoard(board) {
  if (!board) return;
  const rect = viewport.getBoundingClientRect();
  const pad = 56;
  const z = Math.min(1, Math.max(MIN_ZOOM, Math.min((rect.width - pad * 2) / board.width, (rect.height - pad * 2) / Math.min(board.height, 960))));
  cam.zoom = z;
  cam.x = (rect.width - board.width * z) / 2 - board.x * z;
  cam.y = pad - board.y * z;
  applyCamera();
}

function ensureOverlay(board) {
  const host = board.overlayHost;
  if (!host._shadow) {
    host._shadow = host.attachShadow({ mode: 'closed' });
    const style = document.createElement('style');
    style.textContent = ${JSON.stringify(OVERLAY_CSS)};
    const grid = document.createElement('div');
    grid.className = 'grid';
    const guides = document.createElement('div');
    guides.className = 'guides';
    const ids = document.createElement('div');
    ids.className = 'ids';
    const inspectBox = document.createElement('div');
    inspectBox.className = 'inspect-box';
    host._shadow.append(style, grid, guides, ids, inspectBox);
    host._grid = grid;
    host._guides = guides;
    host._ids = ids;
    host._inspectBox = inspectBox;
  }
  host._grid.style.display = showGrid ? 'block' : 'none';
  host._guides.style.display = showGrid && board.guides && board.guides.length ? 'block' : 'none';
  host._guides.textContent = '';
  if (showGrid && board.guides && board.guides.length) {
    for (const g of board.guides) {
      if (g.kind === 'columns') {
        const inner = Math.max(1, board.width - g.margin * 2 - g.gutter * (g.count - 1));
        const colW = inner / g.count;
        for (let i = 0; i < g.count; i++) {
          const d = document.createElement('div');
          d.className = 'guide-col';
          d.style.left = (g.margin + i * (colW + g.gutter)) + 'px';
          d.style.width = colW + 'px';
          if (g.color) d.style.background = g.color;
          host._guides.appendChild(d);
        }
      } else if (g.kind === 'rows') {
        const inner = Math.max(1, board.height - g.margin * 2 - g.gutter * (g.count - 1));
        const rowH = inner / g.count;
        for (let i = 0; i < g.count; i++) {
          const d = document.createElement('div');
          d.className = 'guide-row';
          d.style.top = (g.margin + i * (rowH + g.gutter)) + 'px';
          d.style.height = rowH + 'px';
          if (g.color) d.style.background = g.color;
          host._guides.appendChild(d);
        }
      } else if (g.kind === 'grid') {
        host._grid.style.backgroundSize = (g.size * 8) + 'px ' + (g.size * 8) + 'px,' + (g.size * 8) + 'px ' + (g.size * 8) + 'px,' + g.size + 'px ' + g.size + 'px,' + g.size + 'px ' + g.size + 'px';
      }
    }
  }
  host._ids.style.display = showIds ? 'block' : 'none';
  host._ids.textContent = '';
  if (showIds) {
    let doc;
    try { doc = board.iframe.contentDocument; } catch { doc = null; }
    if (doc) {
      let count = 0;
      for (const el of doc.querySelectorAll('[data-craft-id]')) {
        if (count >= 120) break;
        const r = el.getBoundingClientRect();
        if (r.width <= 0 || r.height <= 0) continue;
        const tag = document.createElement('span');
        tag.className = 'id-tag';
        tag.textContent = el.getAttribute('data-craft-id');
        tag.style.left = Math.max(0, Math.round(r.left)) + 'px';
        tag.style.top = Math.max(0, Math.round(r.top)) + 'px';
        host._ids.appendChild(tag);
        count++;
      }
    }
  }
}

function parseRgbCss(str) {
  const m = String(str || '').match(/rgba?\\(\\s*([\\d.]+)\\s*,\\s*([\\d.]+)\\s*,\\s*([\\d.]+)(?:\\s*,\\s*([\\d.]+))?/i);
  if (!m) return null;
  return [Number(m[1]), Number(m[2]), Number(m[3]), m[4] !== undefined ? Number(m[4]) : 1];
}
function lumRgb(c) {
  const f = v => { const x = v / 255; return x <= 0.04045 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4); };
  return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]);
}
function contrastPairRgb(fg, bg) {
  if (!fg || !bg) return null;
  const a = lumRgb(fg), b = lumRgb(bg);
  return Math.round(((Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)) * 100) / 100;
}
function resolveParentBg(el, doc) {
  let bg = [255, 255, 255, 1];
  const chain = [];
  for (let p = el; p; p = p.parentElement) chain.unshift(p);
  for (const p of chain) {
    const c = parseRgbCss(doc.defaultView.getComputedStyle(p).backgroundColor);
    if (c && c[3] > 0) {
      const a = c[3];
      bg = [Math.round(c[0] * a + bg[0] * (1 - a)), Math.round(c[1] * a + bg[1] * (1 - a)), Math.round(c[2] * a + bg[2] * (1 - a)), 1];
    }
  }
  return bg;
}
function uniqueSelector(el) {
  if (el.id) return '#' + CSS.escape(el.id);
  const cid = el.getAttribute('data-craft-id');
  if (cid) return '[data-craft-id="' + cid + '"]';
  const parts = [];
  let cur = el;
  for (let i = 0; i < 4 && cur && cur.nodeType === 1 && cur.tagName !== 'HTML'; i++) {
    let seg = cur.tagName.toLowerCase();
    if (cur.classList && cur.classList.length) seg += '.' + [...cur.classList].slice(0, 2).join('.');
    parts.unshift(seg);
    cur = cur.parentElement;
  }
  return parts.join(' > ');
}

function showInspector(board, el) {
  const doc = board.iframe.contentDocument;
  if (!doc) return;
  for (const b of boards) {
    if (b.overlayHost?._inspectBox) b.overlayHost._inspectBox.style.display = 'none';
  }
  ensureOverlay(board);
  const r = el.getBoundingClientRect();
  const box = board.overlayHost._inspectBox;
  box.style.display = 'block';
  box.style.left = Math.round(r.left) + 'px';
  box.style.top = Math.round(r.top) + 'px';
  box.style.width = Math.max(4, Math.round(r.width)) + 'px';
  box.style.height = Math.max(4, Math.round(r.height)) + 'px';

  const st = doc.defaultView.getComputedStyle(el);
  const cid = el.getAttribute('data-craft-id') || '';
  const sel = uniqueSelector(el);
  const text = (el.innerText || el.getAttribute('aria-label') || '').trim().replace(/\\s+/g, ' ').slice(0, 120);
  const fg = parseRgbCss(st.color);
  const bg = resolveParentBg(el, doc);
  const cr = contrastPairRgb(fg, bg);
  const agentRef = 'File: ' + board.file + ' (' + board.width + 'px)' + (cid ? ' | data-craft-id="' + cid + '"' : '') + ' | Selector: ' + sel + (text ? ' | Text: "' + text + '"' : '') + ' | Box: ' + Math.round(r.width) + 'x' + Math.round(r.height) + 'px | Font: ' + st.fontSize + ' ' + st.fontFamily.split(',')[0] + (cr ? ' | Contrast: ' + cr + ':1' : '');

  inspectorDrawer.hidden = false;
  inspectorDrawer.innerHTML = '<div class="drawer-head"><strong>Element Inspector</strong><button type="button" id="insp-close">✕</button></div>'
    + '<dl class="kv">'
    + '<dt>File</dt><dd>' + escHtml(board.file) + ' (' + board.width + 'px)</dd>'
    + (cid ? '<dt>craft-id</dt><dd>' + escHtml(cid) + '</dd>' : '')
    + '<dt>Selector</dt><dd>' + escHtml(sel) + '</dd>'
    + '<dt>Box</dt><dd>' + Math.round(r.width) + ' × ' + Math.round(r.height) + ' px</dd>'
    + '<dt>Font</dt><dd>' + escHtml(st.fontSize + ' / ' + st.lineHeight + ' · ' + st.fontFamily.split(',')[0]) + '</dd>'
    + '<dt>Color</dt><dd>' + escHtml(st.color) + (cr ? ' (' + cr + ':1 ' + (cr >= 4.5 ? 'Good contrast' : cr >= 3 ? 'Large only' : 'Poor contrast') + ')' : '') + '</dd>'
    + (text ? '<dt>Text</dt><dd>' + escHtml(text) + '</dd>' : '')
    + '</dl>'
    + '<div style="display:flex;gap:6px;flex-wrap:wrap"><button type="button" id="insp-copy-agent">Copy for agent</button><button type="button" id="insp-copy-html">Copy HTML</button></div>';
  inspectorDrawer.querySelector('#insp-close').onclick = () => {
    inspectorDrawer.hidden = true;
    box.style.display = 'none';
  };
  inspectorDrawer.querySelector('#insp-copy-agent').onclick = () => copyText(agentRef, 'Copied element reference for agent');
  inspectorDrawer.querySelector('#insp-copy-html').onclick = () => copyText((el.outerHTML || '').slice(0, 6000), 'Copied element HTML');
}

function renderTokensDrawer() {
  if (!showTokensDrawer) { tokensDrawer.hidden = true; return; }
  tokensDrawer.hidden = false;
  const board = boards[0];
  let doc = null;
  try { doc = board && board.iframe.contentDocument; } catch {}
  if (!doc || !doc.documentElement) {
    tokensDrawer.innerHTML = '<div class="drawer-head"><strong>Tokens &amp; Contrast</strong><button type="button" id="tok-close">✕</button></div><p class="muted">Waiting for an artboard to load…</p>';
    tokensDrawer.querySelector('#tok-close').onclick = () => { showTokensDrawer = false; tokensBtn.setAttribute('aria-pressed', 'false'); tokensDrawer.hidden = true; };
    return;
  }
  const names = new Set();
  for (const sheet of doc.styleSheets) {
    try {
      for (const rule of sheet.cssRules || []) {
        if (rule.style) {
          for (const prop of rule.style) if (prop.startsWith('--')) names.add(prop);
        }
      }
    } catch {}
  }
  const cs = doc.defaultView.getComputedStyle(doc.documentElement);
  const probe = doc.createElement('span');
  probe.style.cssText = 'position:fixed;visibility:hidden;pointer-events:none';
  doc.body.appendChild(probe);
  const resolved = new Map();
  const entries = [];
  for (const name of [...names].sort()) {
    const val = cs.getPropertyValue(name).trim();
    if (!val) continue;
    probe.style.color = '';
    probe.style.color = 'var(' + name + ')';
    const rgb = probe.style.color ? parseRgbCss(doc.defaultView.getComputedStyle(probe).color) : null;
    const isColor = Boolean(rgb && /(?:^#|rgb|hsl|oklch|oklab|color-mix)/i.test(val) || /^--(?:bg|surface|fg|ink|muted|border|accent|success|warn|danger|info)/i.test(name));
    if (isColor && rgb) resolved.set(name, rgb);
    entries.push({ name, val, isColor, rgb });
  }
  probe.remove();

  const pairChecks = [];
  const bgKey = ['--bg', '--surface'].find(k => resolved.has(k));
  const surfKey = ['--surface', '--surface-raised', '--surface-2'].find(k => k !== bgKey && resolved.has(k));
  const check = (fgK, bgK) => {
    if (!fgK || !bgK || !resolved.has(fgK) || !resolved.has(bgK)) return;
    const cr = contrastPairRgb(resolved.get(fgK), resolved.get(bgK));
    if (cr != null) pairChecks.push({ fg: fgK, bg: bgK, ratio: cr });
  };
  for (const g of [bgKey, surfKey].filter(Boolean)) {
    for (const ink of ['--fg', '--ink', '--muted', '--ink-muted', '--border']) check(ink, g);
  }
  if (resolved.has('--accent') && resolved.has('--accent-on')) check('--accent-on', '--accent');
  if (resolved.has('--accent') && resolved.has('--on-accent')) check('--on-accent', '--accent');

  let body = '<div class="drawer-head"><strong>Tokens &amp; Contrast (' + entries.length + ')</strong><button type="button" id="tok-close">✕</button></div>';
  if (pairChecks.length) {
    body += '<div style="font-size:11px;font-weight:600;color:var(--muted);text-transform:uppercase">Contrast areas</div>';
    for (const p of pairChecks) {
      const status = p.ratio >= 4.5 ? 'passed' : p.ratio >= 3 ? 'needs-review' : 'failed';
      const label = p.ratio >= 4.5 ? 'Good contrast' : p.ratio >= 3 ? 'Large / UI' : 'Poor contrast';
      body += '<div class="swatch-row"><span style="flex:1;font-family:ui-monospace,monospace">' + escHtml(p.fg) + ' / ' + escHtml(p.bg) + '</span><span class="badge" data-status="' + status + '">' + p.ratio + ':1 · ' + label + '</span></div>';
    }
  }
  body += '<div style="font-size:11px;font-weight:600;color:var(--muted);text-transform:uppercase;margin-top:4px">Tokens</div>';
  for (const e of entries.slice(0, 48)) {
    body += '<div class="swatch-row" style="cursor:pointer" data-copy-tok="' + escHtml(e.name) + '">'
      + (e.isColor ? '<span class="swatch-dot" style="background:' + escHtml(e.val) + '"></span>' : '')
      + '<span style="font-family:ui-monospace,monospace;font-weight:600">' + escHtml(e.name) + '</span>'
      + '<span class="muted" style="margin-left:auto;max-width:130px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">' + escHtml(e.val) + '</span></div>';
  }
  tokensDrawer.innerHTML = body;
  tokensDrawer.querySelector('#tok-close').onclick = () => { showTokensDrawer = false; tokensBtn.setAttribute('aria-pressed', 'false'); tokensDrawer.hidden = true; };
  for (const row of tokensDrawer.querySelectorAll('[data-copy-tok]')) {
    row.onclick = () => copyText('var(' + row.dataset.copyTok + ')', 'Copied var(' + row.dataset.copyTok + ')');
  }
}

function discoverTweaks() {
  const list = [];
  const seen = new Set();
  const board = boards[0];
  let doc = null;
  try { doc = board && board.iframe.contentDocument; } catch {}
  if (!doc) return list;
  const meta = doc.querySelector('meta[name="craft-tweaks"]');
  if (meta && meta.content) {
    try {
      const parsed = JSON.parse(meta.content);
      if (Array.isArray(parsed)) {
        for (const item of parsed.slice(0, 16)) {
          if (!item || typeof item.target !== 'string') continue;
          const id = item.id || item.target;
          if (seen.has(id)) continue;
          seen.add(id);
          list.push(item);
        }
      }
    } catch {}
  }
  for (const el of doc.querySelectorAll('[data-craft-tweak]')) {
    if (list.length >= 16) break;
    try {
      const item = JSON.parse(el.getAttribute('data-craft-tweak'));
      if (item && typeof item.target === 'string' && !seen.has(item.id || item.target)) {
        seen.add(item.id || item.target);
        list.push(item);
      }
    } catch {}
  }
  return list;
}

function applyTweakOverridesToBoard(board) {
  let doc;
  try { doc = board.iframe.contentDocument; } catch { return; }
  if (!doc || !doc.documentElement) return;
  for (const [target, val] of Object.entries(activeTweakOverrides)) {
    if (target.startsWith('--')) doc.documentElement.style.setProperty(target, String(val));
    else if (target.startsWith('data-')) {
      if (val === false || val === '') doc.documentElement.removeAttribute(target);
      else doc.documentElement.setAttribute(target, String(val));
    }
  }
}

function renderTweaksDrawer() {
  if (!showTweaksDrawer) { tweaksDrawer.hidden = true; return; }
  tweaksDrawer.hidden = false;
  const tweaks = discoverTweaks();
  let body = '<div class="drawer-head"><strong>Tweaks (' + tweaks.length + ')</strong><button type="button" id="tw-close">✕</button></div>';
  if (!tweaks.length) {
    body += '<p class="muted" style="margin:0;font-size:12px">No declarative tweaks found on this artboard. Declare <code>&lt;meta name="craft-tweaks" content=&apos;[{"label":"Accent","type":"color","target":"--accent"}]&apos;&gt;</code> to expose live levers here.</p>';
  } else {
    const cs = boards[0]?.iframe?.contentDocument ? boards[0].iframe.contentDocument.defaultView.getComputedStyle(boards[0].iframe.contentDocument.documentElement) : null;
    for (const tw of tweaks) {
      const curRaw = activeTweakOverrides[tw.target] ?? (tw.target.startsWith('--') && cs ? cs.getPropertyValue(tw.target).trim() : (tw.default ?? ''));
      const label = tw.label || tw.target;
      body += '<div class="tweak-row"><label><span>' + escHtml(label) + '</span><span class="muted">' + escHtml(String(curRaw)) + '</span></label>';
      if (tw.type === 'range') {
        const num = parseFloat(curRaw) || Number(tw.min || 0);
        body += '<input type="range" data-tw-target="' + escHtml(tw.target) + '" data-tw-unit="' + escHtml(tw.unit || '') + '" min="' + escHtml(tw.min ?? 0) + '" max="' + escHtml(tw.max ?? 100) + '" step="' + escHtml(tw.step ?? 1) + '" value="' + escHtml(num) + '">';
      } else if (tw.type === 'color') {
        const hex = /^#[0-9a-f]{6}$/i.test(curRaw) ? curRaw : '#2563eb';
        body += '<input type="color" data-tw-target="' + escHtml(tw.target) + '" value="' + escHtml(hex) + '">';
      } else if (tw.type === 'enum' && Array.isArray(tw.options)) {
        body += '<select data-tw-target="' + escHtml(tw.target) + '">' + tw.options.map(o => '<option value="' + escHtml(o) + '"' + (String(o) === String(curRaw) ? ' selected' : '') + '>' + escHtml(o) + '</option>').join('') + '</select>';
      } else if (tw.type === 'boolean') {
        const checked = curRaw === true || curRaw === 'true' || curRaw === '1';
        body += '<input type="checkbox" data-tw-target="' + escHtml(tw.target) + '"' + (checked ? ' checked' : '') + '>';
      } else {
        body += '<input type="text" data-tw-target="' + escHtml(tw.target) + '" value="' + escHtml(curRaw) + '">';
      }
      body += '</div>';
    }
    body += '<div style="display:flex;gap:6px"><button type="button" id="tw-copy">Copy overrides</button><button type="button" id="tw-reset">Reset</button></div>';
  }
  tweaksDrawer.innerHTML = body;
  tweaksDrawer.querySelector('#tw-close').onclick = () => { showTweaksDrawer = false; tweaksBtn.setAttribute('aria-pressed', 'false'); tweaksDrawer.hidden = true; };
  for (const inp of tweaksDrawer.querySelectorAll('[data-tw-target]')) {
    const handler = () => {
      const target = inp.dataset.twTarget;
      const unit = inp.dataset.twUnit || '';
      const val = inp.type === 'checkbox' ? inp.checked : (inp.value + unit);
      activeTweakOverrides[target] = val;
      for (const b of boards) applyTweakOverridesToBoard(b);
      const valSpan = inp.closest('.tweak-row')?.querySelector('.muted');
      if (valSpan) valSpan.textContent = String(val);
      if (showTokensDrawer) renderTokensDrawer();
    };
    inp.addEventListener('input', handler);
    inp.addEventListener('change', handler);
  }
  const copyBtn = tweaksDrawer.querySelector('#tw-copy');
  if (copyBtn) copyBtn.onclick = () => {
    const lines = Object.entries(activeTweakOverrides).map(([k, v]) => k.startsWith('--') ? k + ': ' + v + ';' : k + '="' + v + '"');
    copyText(lines.join('\\n') || '(no overrides yet)', 'Copied tweak overrides');
  };
  const resetBtn = tweaksDrawer.querySelector('#tw-reset');
  if (resetBtn) resetBtn.onclick = () => {
    activeTweakOverrides = {};
    for (const b of boards) {
      try { b.iframe.contentWindow.location.reload(); } catch {}
    }
    renderTweaksDrawer();
  };
}

function updateOverlays() {
  gridBtn.setAttribute('aria-pressed', String(showGrid));
  idsBtn.setAttribute('aria-pressed', String(showIds));
  for (const b of boards) if (b.overlayHost) ensureOverlay(b);
}

${THEME_HELPER_JS}

function selectBoardThemeMode(mode) {
  themeMode = mode;
  for (const x of themeGroup.querySelectorAll('[data-theme-mode]')) {
    x.setAttribute('aria-pressed', String(x.dataset.themeMode === themeMode));
  }
  for (const b of boards) applyThemeToBoard(b, true);
  if (showTokensDrawer) renderTokensDrawer();
}

function refreshBoardThemesToolbar() {
  const union = new Set();
  for (const b of boards) {
    if (b.themeInfo && b.themeInfo.supported) {
      for (const id of b.themeInfo.supported) union.add(id);
    }
  }
  const next = syncThemeButtons(themeGroup, union, themeMode, selectBoardThemeMode);
  if (next !== themeMode) selectBoardThemeMode(next);
}

function applyThemeToBoard(board, force) {
  let doc;
  try { doc = board.iframe.contentDocument; } catch { return; }
  if (!doc || !doc.documentElement) return;
  if (board.initialTheme === undefined) {
    board.initialTheme = doc.documentElement.getAttribute('data-theme');
  }
  board.themeInfo = detectDocThemes(doc);
  if (themeMode !== 'auto' || force) {
    applyDocThemeMode(doc, themeMode, board.initialTheme, board.themeInfo);
  }
  const rmId = '__craft-preview-reduced-motion';
  const existing = doc.getElementById(rmId);
  if (reduceMotion) {
    if (!existing && doc.head) {
      const st = doc.createElement('style');
      st.id = rmId;
      st.textContent = '*,*::before,*::after{animation-duration:0.001ms!important;animation-iteration-count:1!important;transition-duration:0.001ms!important;scroll-behavior:auto!important}';
      doc.head.appendChild(st);
    }
  } else if (existing) {
    existing.remove();
  }
}

function relayout() {
  const res = layoutBoards(boards);
  bounds = res.bounds;
  for (const b of boards) {
    b.el.style.left = b.x + 'px';
    b.el.style.top = b.y + 'px';
    b.el.style.width = b.width + 'px';
    b.el.style.height = b.height + 'px';
    b.dimsEl.textContent = b.width + ' × ' + b.height;
  }
  stage.querySelectorAll('.group-title').forEach(el => el.remove());
  for (const g of res.groups) {
    const label = document.createElement('div');
    label.className = 'group-title';
    label.textContent = g.name;
    label.style.left = g.x + 'px';
    label.style.top = g.y + 'px';
    stage.appendChild(label);
  }
}

function canScroll(doc, dx, dy) {
  const rootEl = doc.scrollingElement || doc.documentElement;
  if (!rootEl) return false;
  if (Math.abs(dy) >= Math.abs(dx)) {
    if (dy < 0 && rootEl.scrollTop > 0) return true;
    if (dy > 0 && rootEl.scrollTop + rootEl.clientHeight < rootEl.scrollHeight - 1) return true;
  } else {
    if (dx < 0 && rootEl.scrollLeft > 0) return true;
    if (dx > 0 && rootEl.scrollLeft + rootEl.clientWidth < rootEl.scrollWidth - 1) return true;
  }
  return false;
}

function isEditable(el) {
  if (!el) return false;
  return /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) || el.isContentEditable;
}

function handleShortcut(e) {
  if (isEditable(e.target)) return false;
  if (e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey && (e.key === 'G' || e.key === 'g')) {
    e.preventDefault();
    showGrid = !showGrid;
    localStorage.setItem('craft-board-grid', showGrid ? '1' : '0');
    updateOverlays();
    return true;
  }
  if (!(e.ctrlKey || e.metaKey)) return false;
  const rect = viewport.getBoundingClientRect();
  const cx = rect.width / 2, cy = rect.height / 2;
  if (e.key === '=' || e.key === '+') { e.preventDefault(); zoomAt(cx, cy, 1.2); return true; }
  if (e.key === '-') { e.preventDefault(); zoomAt(cx, cy, 1 / 1.2); return true; }
  if (e.key === '0') { e.preventDefault(); fitView(); return true; }
  if (e.key === '1') {
    e.preventDefault();
    zoomAt(cx, cy, 1 / cam.zoom);
    return true;
  }
  return false;
}

function attachIframe(board) {
  const frame = board.iframe;
  const measure = () => {
    if (board.fixedHeight) return;
    let doc;
    try { doc = frame.contentDocument; } catch { return; }
    if (!doc || !doc.documentElement) return;
    const minH = defaultHeight(board.width);
    const natural = Math.min(16000, Math.max(minH, doc.documentElement.scrollHeight, doc.body ? doc.body.scrollHeight : 0));
    if (natural !== board.height) {
      board.height = natural;
      relayout();
    }
    if (showIds) ensureOverlay(board);
  };
  frame.addEventListener('load', () => {
    let win, doc;
    try { win = frame.contentWindow; doc = frame.contentDocument; } catch { return; }
    if (!win || !doc) return;
    applyThemeToBoard(board, false);
    refreshBoardThemesToolbar();
    applyTweakOverridesToBoard(board);
    if (board === boards[0]) {
      if (showTokensDrawer) renderTokensDrawer();
      if (showTweaksDrawer) renderTweaksDrawer();
    }
    if (board.pendingScrollY) {
      try { win.scrollTo(0, board.pendingScrollY); } catch {}
      board.pendingScrollY = 0;
    }
    measure();
    if (typeof ResizeObserver === 'function' && doc.documentElement) {
      const ro = new ResizeObserver(measure);
      ro.observe(doc.documentElement);
    }
    win.addEventListener('wheel', e => {
      const rect = frame.getBoundingClientRect();
      const vRect = viewport.getBoundingClientRect();
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        const cx = rect.left - vRect.left + e.clientX * cam.zoom;
        const cy = rect.top - vRect.top + e.clientY * cam.zoom;
        zoomAt(cx, cy, Math.exp(-e.deltaY * 0.004));
        return;
      }
      if (!canScroll(doc, e.deltaX, e.deltaY)) {
        e.preventDefault();
        cam.x -= e.deltaX;
        cam.y -= e.deltaY;
        applyCamera();
      }
    }, { passive: false });
    win.addEventListener('keydown', handleShortcut);
    doc.addEventListener('click', e => {
      if (inspectMode) {
        e.preventDefault();
        e.stopPropagation();
        const targetEl = e.target && e.target.nodeType === 1 ? e.target : null;
        if (targetEl) showInspector(board, targetEl);
        return;
      }
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const anchor = e.target && e.target.closest ? e.target.closest('a[href]') : null;
      if (!anchor) return;
      const href = anchor.getAttribute('href');
      if (!href || href.startsWith('#')) return;
      let resolved;
      try { resolved = new URL(href, win.location.href); } catch { return; }
      if (resolved.origin !== window.location.origin || !resolved.pathname.startsWith('/raw/')) return;
      let targetFile;
      try { targetFile = decodeURIComponent(resolved.pathname.slice(5)); } catch { return; }
      const targetBoard = boards.find(b => b.file === targetFile);
      if (targetBoard) {
        e.preventDefault();
        focusBoard(targetBoard);
      }
    });
  });
}

function renderBoard(data, preserveCamera = false) {
  state = data;
  boardTitle.textContent = data.title;
  fileCount.textContent = data.files.length + ' file' + (data.files.length === 1 ? '' : 's');
  renderVerifyBadge(data.verification);
  layoutGroup.hidden = data.mode === 'manifest';
  for (const btn of layoutGroup.querySelectorAll('[data-layout]')) {
    btn.setAttribute('aria-pressed', String(btn.dataset.layout === layoutMode));
  }
  filesBar.innerHTML = data.files.map(f => '<a class="file-chip" data-file="' + escHtml(f) + '" href="/view/' + encodePath(f) + '">' + escHtml(f) + '</a>').join('');
  for (const chip of filesBar.querySelectorAll('.file-chip')) {
    chip.addEventListener('click', e => {
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const target = boards.find(b => b.file === chip.dataset.file);
      if (target) { e.preventDefault(); focusBoard(target); }
    });
  }

  const pages = Array.isArray(data.pages) ? data.pages : [];
  if (pages.length) {
    if (!activePage || !pages.some(p => p.id === activePage)) activePage = pages[0].id;
    pagesBar.hidden = false;
    pagesBar.innerHTML = pages.map(p => '<button type="button" data-page-id="' + escHtml(p.id) + '" aria-pressed="' + String(p.id === activePage) + '">' + escHtml(p.name) + '</button>').join('');
    for (const pBtn of pagesBar.querySelectorAll('[data-page-id]')) {
      pBtn.onclick = () => { activePage = pBtn.dataset.pageId; renderBoard(state, false); };
    }
  } else {
    activePage = null;
    pagesBar.hidden = true;
  }

  const specs = buildSpecs(data);
  emptyEl.hidden = specs.length > 0;
  stage.innerHTML = '';

  // Render canvas sections behind artboards.
  for (const sec of (data.sections || []).filter(s => pageMatches(s.page))) {
    const secEl = document.createElement('div');
    secEl.className = 'canvas-section';
    secEl.style.left = sec.x + 'px';
    secEl.style.top = sec.y + 'px';
    secEl.style.width = sec.w + 'px';
    secEl.style.height = sec.h + 'px';
    if (sec.color) secEl.style.borderColor = sec.color;
    const lbl = document.createElement('div');
    lbl.className = 'canvas-section-label';
    lbl.textContent = sec.name;
    secEl.appendChild(lbl);
    stage.appendChild(secEl);
  }

  boards = specs.map(spec => {
    const el = document.createElement('section');
    el.className = 'board';
    const label = document.createElement('div');
    label.className = 'board-label';
    const title = document.createElement('strong');
    title.textContent = spec.title;
    const dims = document.createElement('span');
    dims.className = 'dims';
    const open = document.createElement('a');
    open.href = '/view/' + encodePath(spec.file);
    open.textContent = '↗';
    open.title = 'Open single view';
    label.append(title, dims, open);

    const body = document.createElement('div');
    body.className = 'board-body';
    const iframe = document.createElement('iframe');
    iframe.title = spec.title;
    iframe.src = '/raw/' + encodePath(spec.file);
    const overlayHost = document.createElement('div');
    overlayHost.className = 'overlay-host';
    body.append(iframe, overlayHost);
    el.append(label, body);
    stage.appendChild(el);

    const board = { ...spec, el, dimsEl: dims, iframe, overlayHost, pendingScrollY: 0 };
    attachIframe(board);
    return board;
  });

  // Render canvas notes (title1 headings and stickies).
  for (const note of (data.notes || []).filter(n => pageMatches(n.page))) {
    const nEl = document.createElement('div');
    nEl.className = note.kind === 'title1' ? 'canvas-note-title1' : 'canvas-note-sticky';
    nEl.textContent = note.text;
    nEl.style.left = note.x + 'px';
    nEl.style.top = note.y + 'px';
    if (note.w) nEl.style.width = note.w + 'px';
    if (note.maxW) nEl.style.maxWidth = note.maxW + 'px';
    if (note.color) {
      if (note.kind === 'title1') nEl.style.color = note.color;
      else nEl.style.background = note.color;
    }
    stage.appendChild(nEl);
  }

  relayout();
  updateOverlays();
  if (!preserveCamera || !initializedCamera) {
    fitView();
    initializedCamera = true;
  } else {
    applyCamera();
  }
}

let drag = null;
viewport.addEventListener('pointerdown', e => {
  if (e.button === 1 || (e.button === 0 && (spaceDown || e.target === viewport || e.target === stage))) {
    e.preventDefault();
    drag = { x: e.clientX, y: e.clientY, camX: cam.x, camY: cam.y, id: e.pointerId };
    viewport.setPointerCapture(e.pointerId);
    viewport.classList.add('panning');
  }
});
viewport.addEventListener('pointermove', e => {
  if (!drag || e.pointerId !== drag.id) return;
  cam.x = drag.camX + (e.clientX - drag.x);
  cam.y = drag.camY + (e.clientY - drag.y);
  applyCamera();
});
const endDrag = e => {
  if (!drag || e.pointerId !== drag.id) return;
  drag = null;
  viewport.classList.remove('panning');
};
viewport.addEventListener('pointerup', endDrag);
viewport.addEventListener('pointercancel', endDrag);

viewport.addEventListener('wheel', e => {
  e.preventDefault();
  const rect = viewport.getBoundingClientRect();
  if (e.ctrlKey || e.metaKey) {
    zoomAt(e.clientX - rect.left, e.clientY - rect.top, Math.exp(-e.deltaY * 0.004));
  } else {
    cam.x -= e.deltaX;
    cam.y -= e.deltaY;
    applyCamera();
  }
}, { passive: false });

window.addEventListener('keydown', e => {
  if (e.code === 'Space' && !isEditable(e.target)) spaceDown = true;
  handleShortcut(e);
});
window.addEventListener('keyup', e => { if (e.code === 'Space') spaceDown = false; });

for (const btn of layoutGroup.querySelectorAll('[data-layout]')) {
  btn.addEventListener('click', () => {
    layoutMode = btn.dataset.layout;
    localStorage.setItem('craft-board-layout', layoutMode);
    renderBoard(state, false);
  });
}

for (const btn of themeGroup.querySelectorAll('[data-theme-mode]')) {
  btn.addEventListener('click', () => {
    if (btn.disabled) return;
    selectBoardThemeMode(btn.dataset.themeMode);
  });
}

document.getElementById('btn-fit').addEventListener('click', fitView);
document.getElementById('btn-zoom-in').addEventListener('click', () => {
  const r = viewport.getBoundingClientRect();
  zoomAt(r.width / 2, r.height / 2, 1.25);
});
document.getElementById('btn-zoom-out').addEventListener('click', () => {
  const r = viewport.getBoundingClientRect();
  zoomAt(r.width / 2, r.height / 2, 1 / 1.25);
});
zoomResetBtn.addEventListener('click', () => {
  const r = viewport.getBoundingClientRect();
  zoomAt(r.width / 2, r.height / 2, 1 / cam.zoom);
});
gridBtn.addEventListener('click', () => {
  showGrid = !showGrid;
  localStorage.setItem('craft-board-grid', showGrid ? '1' : '0');
  updateOverlays();
});
idsBtn.addEventListener('click', () => {
  showIds = !showIds;
  localStorage.setItem('craft-board-ids', showIds ? '1' : '0');
  updateOverlays();
});
reducedMotionBtn.setAttribute('aria-pressed', String(reduceMotion));
reducedMotionBtn.addEventListener('click', () => {
  reduceMotion = !reduceMotion;
  localStorage.setItem('craft-board-rm', reduceMotion ? '1' : '0');
  reducedMotionBtn.setAttribute('aria-pressed', String(reduceMotion));
  for (const b of boards) applyThemeToBoard(b, false);
});
inspectBtn.addEventListener('click', () => {
  inspectMode = !inspectMode;
  inspectBtn.setAttribute('aria-pressed', String(inspectMode));
  if (!inspectMode) {
    inspectorDrawer.hidden = true;
    for (const b of boards) if (b.overlayHost?._inspectBox) b.overlayHost._inspectBox.style.display = 'none';
  }
});
tokensBtn.addEventListener('click', () => {
  showTokensDrawer = !showTokensDrawer;
  tokensBtn.setAttribute('aria-pressed', String(showTokensDrawer));
  if (showTokensDrawer) { showTweaksDrawer = false; tweaksBtn.setAttribute('aria-pressed', 'false'); tweaksDrawer.hidden = true; }
  renderTokensDrawer();
});
tweaksBtn.addEventListener('click', () => {
  showTweaksDrawer = !showTweaksDrawer;
  tweaksBtn.setAttribute('aria-pressed', String(showTweaksDrawer));
  if (showTweaksDrawer) { showTokensDrawer = false; tokensBtn.setAttribute('aria-pressed', 'false'); tokensDrawer.hidden = true; }
  renderTweaksDrawer();
});

renderBoard(INITIAL, false);

new EventSource('/events').onmessage = async () => {
  try {
    const res = await fetch('/api/board', { cache: 'no-store' });
    if (!res.ok) return;
    const next = await res.json();
    const prevSpecs = buildSpecs(state).map(s => s.id + ':' + s.width + ':' + s.fixedHeight).join('|');
    const nextSpecs = buildSpecs(next).map(s => s.id + ':' + s.width + ':' + s.fixedHeight).join('|');
    renderVerifyBadge(next.verification);
    if (prevSpecs !== nextSpecs || state.mode !== next.mode) {
      const hadBoards = boards.length > 0;
      renderBoard(next, hadBoards);
    } else {
      state = next;
      for (const b of boards) {
        try {
          b.pendingScrollY = b.iframe.contentWindow.scrollY || 0;
          b.iframe.contentWindow.location.reload();
        } catch {
          b.iframe.src = '/raw/' + encodePath(b.file) + '?t=' + Date.now();
        }
      }
    }
  } catch {}
};
</script></body></html>`;
}

function viewPage(file) {
  const encoded = encodePath(file);
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(file)} · preview</title><style>${BASE_STYLE}
body{display:flex;flex-direction:column}
header{display:flex;flex-wrap:wrap;gap:8px;align-items:center;padding:8px 12px;border-bottom:1px solid var(--line);background:var(--panel)}
header .path{font-weight:600;margin-right:auto;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:35vw}
.group{display:flex;gap:4px}
.stage{flex:1;overflow:auto;display:flex;justify-content:center;background:var(--bg)}
.frame-wrap{position:relative;height:100%;width:100%;transition:width .2s}
.framed .frame-wrap{box-shadow:0 0 0 1px var(--line),0 8px 32px oklch(0% 0 0/.12)}
iframe{border:0;background:#fff;height:100%;width:100%;display:block}
.overlay-host{position:absolute;inset:0;pointer-events:none;z-index:5}
</style></head><body>
<header>
  <a href="/" aria-label="Back to board">← Board</a>
  <span class="path" title="${esc(file)}">${esc(file)}</span>
  <div class="group" role="group" aria-label="Viewport width">
    <button data-w="" aria-pressed="true">Fill</button>
    <button data-w="1440">Desktop 1440</button>
    <button data-w="1024">Laptop 1024</button>
    <button data-w="768">Tablet 768</button>
    <button data-w="390">Phone 390</button>
  </div>
  <div class="group" id="theme-group" role="group" aria-label="Theme preview">
    <button data-theme-mode="auto" aria-pressed="true">Theme: Auto</button>
    <button data-theme-mode="light" aria-pressed="false">Light</button>
    <button data-theme-mode="dark" aria-pressed="false">Dark</button>
    <button data-theme-mode="high-contrast" aria-pressed="false">High Contrast</button>
  </div>
  <button id="btn-grid" aria-pressed="false">Grid 8px</button>
  <button id="btn-ids" aria-pressed="false">IDs</button>
  <button id="btn-reduced-motion" aria-pressed="false">Reduce Motion</button>
  <a href="/raw/${encoded}" target="_blank" rel="noopener">Raw ↗</a>
</header>
<div class="stage" id="stage">
  <div class="frame-wrap" id="wrap">
    <iframe id="frame" title="${esc(file)}" src="/raw/${encoded}"></iframe>
    <div class="overlay-host" id="overlay-host"></div>
  </div>
</div>
<script>
const frame = document.getElementById('frame');
const stage = document.getElementById('stage');
const wrap = document.getElementById('wrap');
const gridBtn = document.getElementById('btn-grid');
const idsBtn = document.getElementById('btn-ids');
const overlayHost = document.getElementById('overlay-host');
const shadow = overlayHost.attachShadow({ mode: 'closed' });
const styleEl = document.createElement('style');
styleEl.textContent = ${JSON.stringify(OVERLAY_CSS)};
const gridDiv = document.createElement('div');
gridDiv.className = 'grid';
const idsDiv = document.createElement('div');
idsDiv.className = 'ids';
shadow.append(styleEl, gridDiv, idsDiv);

let showGrid = localStorage.getItem('craft-board-grid') === '1';
let showIds = localStorage.getItem('craft-board-ids') === '1';
let reduceMotion = localStorage.getItem('craft-board-rm') === '1';
let themeMode = 'auto';
let initialTheme = undefined;
let scroll = 0;
const rmBtn = document.getElementById('btn-reduced-motion');

function applyOverlays() {
  gridBtn.setAttribute('aria-pressed', String(showGrid));
  idsBtn.setAttribute('aria-pressed', String(showIds));
  gridDiv.style.display = showGrid ? 'block' : 'none';
  idsDiv.style.display = showIds ? 'block' : 'none';
  idsDiv.textContent = '';
  if (showIds) {
    let doc;
    try { doc = frame.contentDocument; } catch { doc = null; }
    if (doc) {
      let count = 0;
      for (const el of doc.querySelectorAll('[data-craft-id]')) {
        if (count >= 120) break;
        const r = el.getBoundingClientRect();
        if (r.width <= 0 || r.height <= 0) continue;
        const tag = document.createElement('span');
        tag.className = 'id-tag';
        tag.textContent = el.getAttribute('data-craft-id');
        tag.style.left = Math.max(0, Math.round(r.left)) + 'px';
        tag.style.top = Math.max(0, Math.round(r.top)) + 'px';
        idsDiv.appendChild(tag);
        count++;
      }
    }
  }
}

${THEME_HELPER_JS}

const viewThemeGroup = document.getElementById('theme-group');
let viewThemeInfo = null;

function selectViewThemeMode(mode) {
  themeMode = mode;
  for (const x of viewThemeGroup.querySelectorAll('[data-theme-mode]')) {
    x.setAttribute('aria-pressed', String(x.dataset.themeMode === themeMode));
  }
  applyTheme(true);
}

function applyTheme(force) {
  let doc;
  try { doc = frame.contentDocument; } catch { return; }
  if (!doc || !doc.documentElement) return;
  if (initialTheme === undefined) initialTheme = doc.documentElement.getAttribute('data-theme');
  viewThemeInfo = detectDocThemes(doc);
  const next = syncThemeButtons(viewThemeGroup, viewThemeInfo.supported, themeMode, selectViewThemeMode);
  if (next !== themeMode) {
    themeMode = next;
    force = true;
  }
  if (themeMode !== 'auto' || force) {
    applyDocThemeMode(doc, themeMode, initialTheme, viewThemeInfo);
  }
  const rmId = '__craft-preview-reduced-motion';
  const existing = doc.getElementById(rmId);
  if (reduceMotion) {
    if (!existing && doc.head) {
      const st = doc.createElement('style');
      st.id = rmId;
      st.textContent = '*,*::before,*::after{animation-duration:0.001ms!important;animation-iteration-count:1!important;transition-duration:0.001ms!important;scroll-behavior:auto!important}';
      doc.head.appendChild(st);
    }
  } else if (existing) {
    existing.remove();
  }
}

rmBtn.setAttribute('aria-pressed', String(reduceMotion));
rmBtn.onclick = () => {
  reduceMotion = !reduceMotion;
  localStorage.setItem('craft-board-rm', reduceMotion ? '1' : '0');
  rmBtn.setAttribute('aria-pressed', String(reduceMotion));
  applyTheme(false);
};

gridBtn.onclick = () => {
  showGrid = !showGrid;
  localStorage.setItem('craft-board-grid', showGrid ? '1' : '0');
  applyOverlays();
};
idsBtn.onclick = () => {
  showIds = !showIds;
  localStorage.setItem('craft-board-ids', showIds ? '1' : '0');
  applyOverlays();
};
for (const btn of viewThemeGroup.querySelectorAll('[data-theme-mode]')) {
  btn.onclick = () => {
    if (btn.disabled) return;
    selectViewThemeMode(btn.dataset.themeMode);
  };
}
applyOverlays();

document.querySelectorAll('[data-w]').forEach(b => b.onclick = () => {
  document.querySelectorAll('[data-w]').forEach(x => x.setAttribute('aria-pressed', x === b));
  wrap.style.width = b.dataset.w ? b.dataset.w + 'px' : '100%';
  stage.classList.toggle('framed', !!b.dataset.w);
  localStorage.setItem('craft-w', b.dataset.w);
});
const saved = localStorage.getItem('craft-w');
if (saved) document.querySelector('[data-w="' + saved + '"]')?.click();

frame.addEventListener('load', () => {
  applyTheme(false);
  try { frame.contentWindow.scrollTo(0, scroll); } catch {}
  if (showIds) applyOverlays();
  try { frame.contentWindow.addEventListener('scroll', () => { if (showIds) applyOverlays(); }, { passive: true }); } catch {}
});
new EventSource('/events').onmessage = () => {
  try { scroll = frame.contentWindow.scrollY || 0; } catch {}
  frame.contentWindow.location.reload();
};
</script></body></html>`;
}

const clients = new Set();
function broadcast(payload) {
  const data = `data: ${JSON.stringify(payload)}\n\n`;
  for (const res of [...clients]) {
    try {
      res.write(data);
    } catch {
      clients.delete(res);
      try { res.destroy(); } catch {}
    }
  }
}

let timer = null;
let changed = new Set();
function onChange(name) {
  if (!name || SKIP.test(name)) return;
  const file = String(name).split(sep).join('/');
  changed.add(file);
  clearTimeout(timer);
  timer = setTimeout(() => {
    broadcast({ files: [...changed] });
    changed = new Set();
  }, 120);
}

try {
  watch(root, { recursive: true }, (_event, name) => onChange(name));
} catch {
  let last = new Map();
  const scan = (dir = root, seen = new Map()) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const p = join(dir, e.name);
      if (SKIP.test(p)) continue;
      try {
        if (e.isDirectory()) scan(p, seen);
        else seen.set(p, statSync(p).mtimeMs);
      } catch {}
    }
    return seen;
  };
  last = scan();
  setInterval(() => {
    const now = scan();
    for (const [p, mtime] of now) if (last.get(p) !== mtime) onChange(relative(root, p));
    for (const p of last.keys()) if (!now.has(p)) onChange(relative(root, p));
    last = now;
  }, 800);
}

function send(res, status, body, type = 'text/html; charset=utf-8') {
  res.writeHead(status, { 'content-type': type, 'cache-control': 'no-store' });
  res.end(body);
}

function isAllowedHost(hostHeader) {
  if (!hostHeader || typeof hostHeader !== 'string') return false;
  const h = hostHeader.trim().toLowerCase();
  let hostname;
  if (h.startsWith('[')) {
    const close = h.indexOf(']');
    if (close < 0) return false;
    const rest = h.slice(close + 1);
    if (rest && !/^:\d+$/.test(rest)) return false;
    hostname = h.slice(0, close + 1);
  } else {
    const parts = h.split(':');
    if (parts.length > 2) return false;
    if (parts.length === 2 && !/^\d+$/.test(parts[1])) return false;
    hostname = parts[0];
  }
  const allowed = new Set(['localhost', '127.0.0.1', '[::1]']);
  const bound = host.toLowerCase();
  allowed.add(bound.includes(':') && !bound.startsWith('[') ? `[${bound}]` : bound);
  return allowed.has(hostname);
}

const server = createServer((req, res) => {
  if (!isAllowedHost(req.headers.host)) return send(res, 403, 'Forbidden host', 'text/plain');
  let url;
  try {
    url = new URL(req.url || '/', 'http://localhost');
  } catch {
    return send(res, 400, 'Bad Request', 'text/plain');
  }
  if (url.origin !== 'http://localhost') return send(res, 400, 'Bad Request', 'text/plain');
  const path = url.pathname;
  if (path === '/') return send(res, 200, indexPage());
  if (path === '/api/info') return send(res, 200, JSON.stringify({ app: 'craft-design-preview', rootId, rootName }), 'application/json');
  if (path === '/api/board') return send(res, 200, JSON.stringify(boardState()), 'application/json');
  if (path === '/events') {
    res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', connection: 'keep-alive' });
    res.write(': connected\n\n');
    clients.add(res);
    req.on('close', () => clients.delete(res));
    return;
  }
  if (path.startsWith('/view/')) {
    const abs = inside(path.slice(6), false);
    if (!abs) return send(res, 404, 'Not found', 'text/plain');
    const rel = relative(root, abs).split(sep).join('/');
    return send(res, 200, viewPage(rel));
  }
  if (path.startsWith('/raw/')) {
    const abs = inside(path.slice(5), true);
    if (!abs) return send(res, 404, 'Not found', 'text/plain');
    const stream = createReadStream(abs);
    stream.on('open', () => {
      if (!res.headersSent) {
        res.writeHead(200, { 'content-type': TYPES[extname(abs).toLowerCase()] || 'application/octet-stream', 'cache-control': 'no-store' });
      }
      stream.pipe(res);
    });
    stream.on('error', () => {
      if (!res.headersSent) send(res, 404, 'Not found', 'text/plain');
      else res.destroy();
    });
    res.on('close', () => stream.destroy());
    return;
  }
  send(res, 404, 'Not found', 'text/plain');
});

const urlHost = host.includes(':') && !host.startsWith('[') ? `[${host}]` : host;

async function existing(p) {
  try {
    const r = await fetch(`http://${urlHost}:${p}/api/info`, { signal: AbortSignal.timeout(800) });
    const info = await r.json();
    return info.app === 'craft-design-preview' ? (info.rootId ?? null) : null;
  } catch {
    return null;
  }
}

function announce(p, running) {
  const base = `http://${urlHost}:${p}/`;
  console.log(`craft-design preview${running ? ' already running' : ''}: ${base}  (root: ${root})`);
  console.log(`artifacts open at ${base}view/<path under root>, for example ${base}view/<slug>/index.html`);
  for (const file of htmlFiles().slice(0, 12)) console.log(`  ${base}view/${encodePath(file)}`);
}

async function listen(p, attempts = 20) {
  if (await existing(p) === rootId) { announce(p, true); process.exit(0); }
  const onListening = () => { server.off('error', onError); announce(server.address().port, false); };
  const onError = err => {
    server.off('listening', onListening);
    if (err.code === 'EADDRINUSE' && attempts > 1) listen(p + 1, attempts - 1);
    else { console.error(`craft-design preview: ${err.message}`); process.exit(1); }
  };
  server.once('error', onError);
  server.once('listening', onListening);
  server.listen(p, host);
}

listen(port);
