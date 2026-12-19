#!/usr/bin/env node
// craft-design exporter: dependency-free Design System Package, PDF, Hi-DPI PNG,
// and standalone HTML bundle export. Node 22+, Chromium for PDF/PNG.
//
//   node export.mjs <source.html|tokens.css|tokens.json|design.json>
//     [--format package|pdf|png|html-bundle] [--out FILE_OR_DIR]
//     [--name "System Name"] [--project-css]
//     [--paper letter|a4|legal|tabloid|a5|a3] [--landscape] [--print-mode fixed|flow] [--grayscale-check]
//     [--scale 1|2|3] [--width N] [--height N] [--full] [--theme <id>] [--wait MS] [--json]

import { createServer } from 'node:http';
import {
  copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync,
  realpathSync, renameSync, statSync, writeFileSync,
} from 'node:fs';
import { basename, dirname, extname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { randomUUID } from 'node:crypto';
import { collectLocalAssets, exitClean, findBrowser, launchBrowser } from './cdp.mjs';
import { auditTokenContrast, exportTokens } from './tokens.mjs';

export const PAPER_SIZES = {
  letter: { widthIn: 8.5, heightIn: 11, widthPx: 816, heightPx: 1056 },
  a4: { widthIn: 8.27, heightIn: 11.69, widthPx: 794, heightPx: 1123 },
  legal: { widthIn: 8.5, heightIn: 14, widthPx: 816, heightPx: 1344 },
  tabloid: { widthIn: 11, heightIn: 17, widthPx: 1056, heightPx: 1632 },
  a5: { widthIn: 5.83, heightIn: 8.27, widthPx: 559, heightPx: 794 },
  a3: { widthIn: 11.69, heightIn: 16.54, widthPx: 1123, heightPx: 1587 },
};

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8', '.htm': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.gif': 'image/gif', '.webp': 'image/webp', '.avif': 'image/avif',
  '.woff': 'font/woff', '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.otf': 'font/otf',
};

const THEME_ID_RE = /^[a-z0-9][a-z0-9_-]{0,63}$/i;
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const safeJson = obj => JSON.stringify(obj).replace(/</g, '\\u003c');

function writeFileAtomic(target, content) {
  mkdirSync(dirname(target), { recursive: true });
  const tmp = `${target}.${randomUUID()}.tmp`;
  writeFileSync(tmp, content, { flag: 'wx' });
  renameSync(tmp, target);
}

function safeSlug(raw, fallback = 'export') {
  return String(raw ?? '').replace(/[^a-zA-Z0-9._-]+/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '') || fallback;
}

function isDesignManifestFile(filePath) {
  if (!/\.json$/i.test(filePath)) return false;
  try {
    const data = JSON.parse(readFileSync(filePath, 'utf8'));
    return Boolean(data && typeof data === 'object' && Array.isArray(data.artboards));
  } catch {
    return false;
  }
}

function loadDesignManifest(manifestPath) {
  const abs = resolve(manifestPath);
  const root = realpathSync(dirname(abs));
  const data = JSON.parse(readFileSync(abs, 'utf8'));
  if (!data || typeof data !== 'object' || !Array.isArray(data.artboards)) {
    throw new Error(`Invalid design.json manifest: ${manifestPath}`);
  }
  const resolveInside = rel => {
    if (typeof rel !== 'string' || !rel.trim() || rel.includes('\0')) return null;
    const clean = rel.replace(/^\/+/, '');
    const candidate = resolve(root, clean);
    if (candidate !== root && !candidate.startsWith(root + sep)) return null;
    try {
      const real = realpathSync(candidate);
      if (real !== root && !real.startsWith(root + sep)) return null;
      return statSync(real).isFile() ? real : null;
    } catch {
      return null;
    }
  };
  const artboards = [];
  data.artboards.forEach((item, idx) => {
    if (!item || typeof item.file !== 'string') return;
    const absFile = resolveInside(item.file);
    if (!absFile) return;
    const relFile = relative(root, absFile).split(sep).join('/');
    artboards.push({
      id: typeof item.id === 'string' && item.id.trim() ? item.id.trim() : `board-${idx + 1}`,
      title: typeof item.title === 'string' && item.title.trim() ? item.title.trim() : relFile,
      file: relFile,
      absFile,
      width: Number.isFinite(Number(item.width)) && Number(item.width) > 0 ? Math.round(Number(item.width)) : 1440,
      height: Number.isFinite(Number(item.height)) && Number(item.height) > 0 ? Math.round(Number(item.height)) : null,
      print: item.print === 'flow' ? 'flow' : item.print === 'fixed' ? 'fixed' : null,
      paper: typeof item.paper === 'string' && PAPER_SIZES[item.paper.toLowerCase()] ? item.paper.toLowerCase() : null,
      landscape: Boolean(item.landscape),
      scale: Number.isFinite(Number(item.scale)) && Number(item.scale) > 0 ? Number(item.scale) : null,
      page: typeof item.page === 'string' ? item.page : null,
    });
  });
  const tokensFile = typeof data.tokens === 'string' ? resolveInside(data.tokens) : null;
  return {
    path: abs,
    root,
    title: typeof data.title === 'string' && data.title.trim() ? data.title.trim() : basename(root),
    tokensFile,
    artboards,
    exports: Array.isArray(data.exports) ? data.exports : [],
  };
}

function startStaticServer(rootDir, extraRoutes = {}) {
  const realRoot = realpathSync(rootDir);
  return new Promise((resolveStart, rejectStart) => {
    const server = createServer((req, res) => {
      const pathname = (req.url || '/').split('?')[0];
      if (Object.hasOwn(extraRoutes, pathname)) {
        const entry = extraRoutes[pathname];
        res.writeHead(200, { 'Content-Type': entry.contentType || 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end(entry.body);
        return;
      }
      let decoded;
      try { decoded = decodeURIComponent(pathname.replace(/^\/+/, '')); } catch { res.writeHead(400); res.end('Bad path'); return; }
      const candidate = resolve(realRoot, decoded || 'index.html');
      if (candidate !== realRoot && !candidate.startsWith(realRoot + sep)) { res.writeHead(403); res.end('Forbidden'); return; }
      let real;
      try { real = realpathSync(candidate); } catch { res.writeHead(404); res.end('Not found'); return; }
      if (real !== realRoot && !real.startsWith(realRoot + sep)) { res.writeHead(403); res.end('Forbidden'); return; }
      try {
        if (!statSync(real).isFile()) { res.writeHead(404); res.end('Not found'); return; }
        const ext = extname(real).toLowerCase();
        res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream', 'Cache-Control': 'no-store' });
        res.end(readFileSync(real));
      } catch {
        res.writeHead(500); res.end('Read error');
      }
    });
    server.on('error', rejectStart);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolveStart({
        origin: `http://127.0.0.1:${addr.port}`,
        close: () => new Promise(ok => server.close(() => ok())),
      });
    });
  });
}

function parseDsCardHeader(html) {
  const firstLine = String(html).split('\n', 1)[0] || '';
  const m = firstLine.match(/<!--\s*@dsCard\b([\s\S]*?)-->/i);
  if (!m) return {};
  const attrs = {};
  for (const a of m[1].matchAll(/([a-zA-Z0-9_-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s]+))/g)) {
    attrs[a[1].toLowerCase()] = a[2] ?? a[3] ?? a[4] ?? '';
  }
  return {
    group: attrs.group || null,
    height: Number.isFinite(Number(attrs.height)) ? Math.max(40, Math.min(4000, Number(attrs.height))) : 140,
    subtitle: attrs.subtitle || null,
  };
}

function copyTreeSafe(srcDir, dstDir, maxFileBytes = 12 * 1024 * 1024) {
  const copied = [];
  if (!existsSync(srcDir)) return copied;
  const realBase = realpathSync(srcDir);
  const walk = cur => {
    for (const entry of readdirSync(cur, { withFileTypes: true })) {
      if (entry.name.startsWith('.') || entry.name === 'node_modules') continue;
      const full = join(cur, entry.name);
      let real;
      try { real = realpathSync(full); } catch { continue; }
      if (!real.startsWith(realBase + sep)) continue;
      if (entry.isDirectory()) {
        walk(full);
      } else if (entry.isFile()) {
        const st = statSync(real);
        if (st.size > maxFileBytes) continue;
        const rel = relative(realBase, real).split(sep).join('/');
        const target = join(dstDir, rel);
        mkdirSync(dirname(target), { recursive: true });
        copyFileSync(real, target);
        copied.push(rel);
      }
    }
  };
  walk(realBase);
  return copied.sort();
}

function buildPackageReadme({ name, dsJson, audit, components, assets }) {
  const themes = dsJson.color?.themes ?? [{ id: 'light', name: 'Light' }];
  const lines = [
    `# ${name} — Design System Package`,
    '',
    `Generated deterministically by \`craft-design\` \`export.mjs --format package\`.`,
    '',
    '## Included files',
    '',
    '| File | Purpose |',
    '|---|---|',
    '| `tokens.css` | Canonical CSS custom properties (`:root` + theme scopes) |',
    '| `tokens.json` | Portable design-system token list (`version: 1`) |',
    '| `tokens.dtcg.json` | W3C Design Tokens Community Group JSON (`$value`/`$type`) |',
    '| `theme.tailwind.css` | Tailwind v4 `@theme` / `@theme inline` drop-in sheet |',
    '| `preview.html` | Interactive local token & contrast explorer |',
    '| `manifest.json` | Machine-readable package manifest (`manifestVersion: 3`) |',
    '',
    '## Quick start',
    '',
    '```html',
    '<link rel="stylesheet" href="./tokens.css">',
    '```',
    '',
    `Switch themes by setting \`data-theme="<id>"\` on \`<html>\`. Declared themes: ${themes.map(t => `\`${t.id}\` (${t.name})`).join(', ')}.`,
    '',
  ];

  if (dsJson.color?.tokens?.length) {
    lines.push('## Color tokens', '');
    lines.push(`| Token | ${themes.map(t => t.name).join(' | ')} |`);
    lines.push(`|---|${themes.map(() => '---').join('|')}|`);
    for (const tok of dsJson.color.tokens) {
      const cells = themes.map((t, i) => {
        const val = typeof tok.value === 'string'
          ? (i === 0 ? tok.value : '—')
          : (tok.value?.[t.id] ?? (i === 0 ? Object.values(tok.value || {})[0] : '—') ?? '—');
        return `\`${String(val)}\``;
      });
      lines.push(`| \`--${tok.name}\` | ${cells.join(' | ')} |`);
    }
    lines.push('');
  }

  if (audit?.themes?.length) {
    lines.push('## Computed WCAG contrast & colorblind safety', '');
    for (const th of audit.themes) {
      lines.push(`### Theme: \`${th.theme}\` (text floor ${th.textThreshold}:1, border floor ${th.borderThreshold}:1)`, '');
      if (th.pairs.length) {
        lines.push('| Foreground | Background | Role | Ratio | Status |');
        lines.push('|---|---|---|---|---|');
        for (const p of th.pairs) {
          lines.push(`| \`${p.fg}\` | \`${p.bg}\` | ${p.kind} | **${p.ratio}:1** | ${p.pass ? `PASS (${p.level})` : `FAIL (< ${p.threshold}:1)`} |`);
        }
        lines.push('');
      }
      if (th.cvdWarnings.length) {
        lines.push('**Colorblind (CVD) advisories:**', '');
        for (const w of th.cvdWarnings) lines.push(`- ${w.message}`);
        lines.push('');
      }
    }
  }

  if (dsJson.type?.families && Object.keys(dsJson.type.families).length) {
    lines.push('## Typography', '');
    lines.push('| Role | Stack |');
    lines.push('|---|---|');
    for (const [k, stack] of Object.entries(dsJson.type.families)) {
      lines.push(`| \`--font-${k}\` | \`${stack}\` |`);
    }
    lines.push('');
  }

  if (components.length) {
    lines.push('## Components', '');
    for (const c of components) {
      lines.push(`- **${c.name}**${c.group ? ` (${c.group})` : ''} — \`${c.preview}\``);
    }
    lines.push('');
  }

  if (assets.length) {
    lines.push('## Assets', '');
    for (const a of assets.slice(0, 60)) lines.push(`- \`assets/${a}\``);
    lines.push('');
  }

  return lines.join('\n');
}

function buildPackagePreviewHtml({ name, dsJson, audit, coverPath, components, assets }) {
  const themes = dsJson.color?.themes ?? [{ id: 'light', name: 'Light' }];
  const payload = { name, themes, dsJson, audit, coverPath, components, assets };
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(name)} — Design System Explorer</title>
<link rel="stylesheet" href="./tokens.css">
<style>
  *, *::before, *::after { box-sizing: border-box; }
  [hidden] { display: none !important; }
  html, body { margin: 0; padding: 0; }
  body {
    background: var(--bg, var(--surface, #f8f8f6));
    color: var(--fg, var(--ink, #141413));
    font-family: var(--font-body, var(--font-sans, system-ui, -apple-system, sans-serif));
    line-height: 1.5;
  }
  .ds-chrome {
    position: sticky; top: 0; z-index: 30;
    display: flex; flex-wrap: wrap; align-items: center; gap: 10px;
    padding: 10px 24px;
    background: var(--surface, var(--surface-raised, var(--bg, #ffffff)));
    border-bottom: 1px solid var(--border, var(--line, rgba(128,128,128,.28)));
    font: 13px/1.3 system-ui, -apple-system, sans-serif;
  }
  .ds-chrome strong { font-size: 14px; margin-right: 8px; }
  .ds-ctrl-group { display: inline-flex; flex-wrap: wrap; gap: 4px; align-items: center; }
  .ds-btn {
    font: inherit; color: inherit; background: transparent;
    border: 1px solid var(--border, var(--line, rgba(128,128,128,.35)));
    border-radius: 6px; padding: 5px 10px; min-height: 32px; cursor: pointer;
  }
  .ds-btn:focus-visible { outline: 2px solid transparent; outline-offset: 2px; box-shadow: 0 0 0 2px var(--bg, #fff), 0 0 0 4px var(--accent, currentColor); }
  .ds-btn[aria-pressed="true"] {
    background: var(--fg, var(--ink, #141413));
    color: var(--bg, var(--surface, #ffffff));
    border-color: var(--fg, var(--ink, #141413));
  }
  .ds-spacer { flex: 1; }
  .ds-wrap { max-width: 1120px; margin: 0 auto; padding: 28px 24px 72px; display: grid; gap: 40px; }
  .ds-cover-frame {
    width: 100%; border: 1px solid var(--border, var(--line, rgba(128,128,128,.28)));
    border-radius: var(--radius-lg, var(--radius-md, 12px)); overflow: hidden;
    background: var(--surface, var(--bg, #fff));
  }
  .ds-cover-frame iframe { display: block; width: 100%; border: 0; }
  .ds-cover-plate {
    position: relative; min-height: 240px; padding: 36px 32px;
    display: grid; grid-template-columns: 1.2fr 1fr; gap: 24px; align-items: end;
    border: 1px solid var(--border, var(--line, rgba(128,128,128,.28)));
    border-radius: var(--radius-lg, var(--radius-md, 12px));
    background: var(--surface, var(--surface-raised, var(--bg, #fff)));
    overflow: hidden;
  }
  @media (max-width: 720px) { .ds-cover-plate { grid-template-columns: 1fr; } }
  .ds-cover-plate h1 {
    margin: 0; font-family: var(--font-display, var(--font-body, var(--font-sans, inherit)));
    font-size: clamp(36px, 5vw, 68px); line-height: 0.98; letter-spacing: -0.025em;
  }
  .ds-cover-meta { margin: 10px 0 0; color: var(--muted, var(--ink-muted, inherit)); font-size: 14px; }
  .ds-cover-blocks { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; height: 150px; align-items: end; }
  .ds-cover-block { border-radius: var(--radius-md, 8px); border: 1px solid var(--border, var(--line, rgba(128,128,128,.2))); }
  .ds-section h2 {
    margin: 0 0 14px; font-size: 20px; font-weight: 600;
    padding-bottom: 8px; border-bottom: 1px solid var(--border, var(--line, rgba(128,128,128,.25)));
  }
  .ds-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(210px, 1fr)); gap: 12px; }
  .ds-swatch {
    display: flex; flex-direction: column; text-align: left; padding: 0; cursor: pointer;
    background: var(--surface, var(--surface-raised, var(--bg, #fff)));
    color: inherit; border: 1px solid var(--border, var(--line, rgba(128,128,128,.28)));
    border-radius: var(--radius-md, 8px); overflow: hidden;
  }
  .ds-swatch:focus-visible { outline: 2px solid transparent; outline-offset: 2px; box-shadow: 0 0 0 2px var(--bg, #fff), 0 0 0 4px var(--accent, currentColor); }
  .ds-chip { height: 64px; width: 100%; border-bottom: 1px solid var(--border, var(--line, rgba(128,128,128,.2))); }
  .ds-swatch-meta { padding: 10px 12px; display: grid; gap: 3px; font-size: 12px; }
  .ds-swatch-name { font-family: var(--font-mono, ui-monospace, SFMono-Regular, monospace); font-weight: 600; }
  .ds-swatch-val { color: var(--muted, var(--ink-muted, inherit)); font-family: var(--font-mono, ui-monospace, monospace); font-size: 11px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .ds-table-wrap { overflow-x: auto; }
  .ds-table { width: 100%; border-collapse: separate; border-spacing: 0; font-size: 13px; border: 1px solid var(--border, var(--line, rgba(128,128,128,.28))); border-radius: var(--radius-md, 8px); overflow: hidden; }
  .ds-table th, .ds-table td { padding: 9px 12px; text-align: left; border-bottom: 1px solid var(--border, var(--line, rgba(128,128,128,.22))); }
  .ds-table tr:last-child td { border-bottom: 0; }
  .ds-table th { background: var(--surface-2, var(--surface, transparent)); font-weight: 600; }
  .ds-badge { display: inline-block; padding: 2px 7px; border-radius: 999px; font-size: 11px; font-weight: 600; border: 1px solid currentColor; }
  .ds-pass { color: var(--success-ink, var(--success, #166534)); }
  .ds-fail { color: var(--danger-ink, var(--danger, #b91c1c)); }
  .ds-planes { display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 14px; }
  .ds-plane { padding: 18px; border-radius: var(--radius-md, 8px); border: 1px solid var(--border, var(--line, rgba(128,128,128,.3))); min-height: 92px; display: flex; flex-direction: column; justify-content: space-between; }
  .ds-scale-row { display: grid; grid-template-columns: 160px 1fr; gap: 16px; align-items: baseline; padding: 10px 0; border-bottom: 1px solid var(--border, var(--line, rgba(128,128,128,.2))); }
  @media (max-width: 640px) { .ds-scale-row { grid-template-columns: 1fr; gap: 4px; } }
  .ds-bar-row { display: flex; align-items: center; gap: 12px; padding: 6px 0; font-size: 13px; }
  .ds-bar-label { width: 150px; font-family: var(--font-mono, ui-monospace, monospace); flex: none; }
  .ds-bar { height: 18px; background: var(--accent, var(--fg, #111)); border-radius: 3px; }
  .ds-comp-card { border: 1px solid var(--border, var(--line, rgba(128,128,128,.28))); border-radius: var(--radius-md, 8px); overflow: hidden; background: var(--surface, var(--bg, #fff)); }
  .ds-comp-head { padding: 10px 14px; border-bottom: 1px solid var(--border, var(--line, rgba(128,128,128,.22))); display: flex; justify-content: space-between; font-size: 13px; font-weight: 600; }
  .ds-comp-card iframe { display: block; width: 100%; border: 0; }
  .ds-toast { position: fixed; right: 20px; bottom: 20px; padding: 8px 14px; border-radius: 8px; background: var(--fg, var(--ink, #111)); color: var(--bg, var(--surface, #fff)); font: 12px/1.3 ui-monospace, monospace; opacity: 0; pointer-events: none; transition: opacity .15s; z-index: 60; }
  .ds-toast.show { opacity: 1; }
  html.ds-rm *, html.ds-rm *::before, html.ds-rm *::after { animation-duration: 0.001ms !important; transition-duration: 0.001ms !important; }
</style>
</head>
<body>
<svg aria-hidden="true" width="0" height="0" style="position:absolute;width:0;height:0;overflow:hidden">
  <defs>
    <filter id="cvd-protanopia"><feColorMatrix type="matrix" values="0.152 1.053 -0.205 0 0 0.115 0.786 0.099 0 0 -0.004 -0.048 1.052 0 0 0 0 0 1 0"/></filter>
    <filter id="cvd-deuteranopia"><feColorMatrix type="matrix" values="0.367 0.861 -0.228 0 0 0.280 0.673 0.047 0 0 -0.012 0.043 0.969 0 0 0 0 0 1 0"/></filter>
    <filter id="cvd-tritanopia"><feColorMatrix type="matrix" values="1.256 -0.077 -0.179 0 0 -0.078 0.931 0.148 0 0 0.005 0.691 0.304 0 0 0 0 0 1 0"/></filter>
    <filter id="cvd-grayscale"><feColorMatrix type="saturate" values="0"/></filter>
  </defs>
</svg>
<header class="ds-chrome">
  <strong>${esc(name)}</strong>
  <div class="ds-ctrl-group" id="theme-controls" role="group" aria-label="Theme"></div>
  <div class="ds-spacer"></div>
  <label style="display:inline-flex;align-items:center;gap:6px">Vision
    <select id="cvd-select" class="ds-btn" aria-label="Color vision simulation">
      <option value="">Normal</option>
      <option value="protanopia">Protanopia</option>
      <option value="deuteranopia">Deuteranopia</option>
      <option value="tritanopia">Tritanopia</option>
      <option value="grayscale">Grayscale</option>
    </select>
  </label>
  <button type="button" class="ds-btn" id="rm-toggle" aria-pressed="false">Reduce Motion</button>
</header>
<main class="ds-wrap" id="app"></main>
<div class="ds-toast" id="toast" role="status" aria-live="polite"></div>
<script>
const DATA = ${safeJson(payload)};
const app = document.getElementById('app');
const themeBar = document.getElementById('theme-controls');
const cvdSelect = document.getElementById('cvd-select');
const rmToggle = document.getElementById('rm-toggle');
const toast = document.getElementById('toast');
let activeTheme = DATA.themes[0]?.id || 'light';
let toastTimer = null;

function notify(msg) {
  toast.textContent = msg;
  toast.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove('show'), 1400);
}

function copyToken(name) {
  const txt = 'var(' + name + ')';
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(txt).then(() => notify('Copied ' + txt)).catch(() => notify(txt));
  } else {
    notify(txt);
  }
}

function syncFrameTheme(iframe) {
  if (!iframe) return;
  try {
    const d = iframe.contentDocument;
    if (d && d.documentElement) {
      if (activeTheme === DATA.themes[0]?.id) d.documentElement.removeAttribute('data-theme');
      else d.documentElement.setAttribute('data-theme', activeTheme);
    }
  } catch {}
  try {
    iframe.contentWindow?.postMessage({ type: 'craft-ds-theme', theme: activeTheme, isDefault: activeTheme === DATA.themes[0]?.id }, '*');
  } catch {}
}

function setTheme(id) {
  activeTheme = id;
  if (id === DATA.themes[0]?.id) document.documentElement.removeAttribute('data-theme');
  else document.documentElement.setAttribute('data-theme', id);
  for (const btn of themeBar.querySelectorAll('button')) {
    btn.setAttribute('aria-pressed', String(btn.dataset.setTheme === id));
  }
  renderApp();
}

for (const t of DATA.themes) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'ds-btn';
  b.dataset.setTheme = t.id;
  b.setAttribute('aria-pressed', String(t.id === activeTheme));
  b.textContent = t.name;
  b.onclick = () => setTheme(t.id);
  themeBar.appendChild(b);
}

cvdSelect.onchange = () => {
  app.style.filter = cvdSelect.value ? 'url(#cvd-' + cvdSelect.value + ')' : '';
};

rmToggle.onclick = () => {
  const on = !document.documentElement.classList.toggle('ds-rm');
  rmToggle.setAttribute('aria-pressed', String(!on));
};

function escH(s) { return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]); }

function renderApp() {
  const cs = getComputedStyle(document.documentElement);
  const readVar = name => cs.getPropertyValue(name).trim();
  const colors = DATA.dsJson.color?.tokens || [];
  const auditTheme = (DATA.audit?.themes || []).find(t => t.theme === activeTheme) || DATA.audit?.themes?.[0] || null;
  let html = '';

  if (DATA.coverPath) {
    html += '<section class="ds-cover-frame"><iframe data-ds-frame title="System cover" src="' + escH(DATA.coverPath) + '" style="height:288px"></iframe></section>';
  } else {
    const sampleBlocks = colors.slice(0, 4).map((t, i) => {
      const heights = [140, 108, 124, 72];
      return '<div class="ds-cover-block" style="height:' + heights[i % 4] + 'px;background:var(--' + escH(t.name) + ')"></div>';
    }).join('');
    html += '<section class="ds-cover-plate"><div><h1>' + escH(DATA.name) + '</h1><p class="ds-cover-meta">' + colors.length + ' color token(s) · ' + DATA.themes.map(t => escH(t.name)).join(' / ') + '</p></div><div class="ds-cover-blocks" aria-hidden="true">' + sampleBlocks + '</div></section>';
  }

  // Color swatches
  if (colors.length) {
    html += '<section class="ds-section"><h2>Color Tokens (click to copy)</h2><div class="ds-grid">';
    for (const tok of colors) {
      const cssName = '--' + tok.name;
      const computed = readVar(cssName) || (typeof tok.value === 'string' ? tok.value : (tok.value?.[activeTheme] || ''));
      html += '<button type="button" class="ds-swatch" data-copy="' + escH(cssName) + '"><span class="ds-chip" style="background:var(' + escH(cssName) + ')"></span><span class="ds-swatch-meta"><span class="ds-swatch-name">' + escH(cssName) + '</span><span class="ds-swatch-val">' + escH(computed) + '</span></span></button>';
    }
    html += '</div></section>';
  }

  // Surface planes
  const surfaceCandidates = ['--bg', '--surface', '--surface-2', '--surface-raised'].filter(n => readVar(n));
  if (surfaceCandidates.length >= 2) {
    html += '<section class="ds-section"><h2>Surface Hierarchy</h2><div class="ds-planes">';
    for (const s of surfaceCandidates) {
      html += '<div class="ds-plane" style="background:var(' + escH(s) + ')"><strong style="font-family:var(--font-mono,monospace)">' + escH(s) + '</strong><span style="font-size:12px;color:var(--muted,var(--ink-muted,inherit))">' + escH(readVar(s)) + '</span></div>';
    }
    html += '</div></section>';
  }

  // Contrast table
  if (auditTheme && auditTheme.pairs.length) {
    html += '<section class="ds-section"><h2>Computed WCAG Contrast (' + escH(auditTheme.theme) + ')</h2><div class="ds-table-wrap"><table class="ds-table"><thead><tr><th>Foreground</th><th>Background</th><th>Role</th><th>Ratio</th><th>Result</th></tr></thead><tbody>';
    for (const p of auditTheme.pairs) {
      html += '<tr><td><code>' + escH(p.fg) + '</code></td><td><code>' + escH(p.bg) + '</code></td><td>' + escH(p.kind) + '</td><td><strong>' + p.ratio + ':1</strong></td><td><span class="ds-badge ' + (p.pass ? 'ds-pass' : 'ds-fail') + '">' + (p.pass ? 'PASS ' + escH(p.level) : 'FAIL < ' + p.threshold + ':1') + '</span></td></tr>';
    }
    html += '</tbody></table></div>';
    if (auditTheme.cvdWarnings.length) {
      html += '<p style="margin-top:12px;font-size:13px"><strong>Colorblind advisories:</strong> ' + auditTheme.cvdWarnings.map(w => escH(w.message)).join(' · ') + '</p>';
    }
    html += '</section>';
  }

  // Typography
  const families = DATA.dsJson.type?.families || {};
  const groups = DATA.dsJson.type?.groups || [];
  if (Object.keys(families).length || groups.length) {
    html += '<section class="ds-section"><h2>Typography</h2>';
    for (const [k, stack] of Object.entries(families)) {
      html += '<div class="ds-scale-row"><code>--font-' + escH(k) + '</code><div style="font-family:var(--font-' + escH(k) + ');font-size:20px">The quick brown fox jumps over the lazy dog — 0123456789<div style="font-size:12px;color:var(--muted,var(--ink-muted,inherit));font-family:var(--font-mono,monospace)">' + escH(stack) + '</div></div></div>';
    }
    for (const grp of groups) {
      for (const st of grp.styles || []) {
        html += '<div class="ds-scale-row"><code>--text-' + escH(st.name) + ' (' + escH(st.fontSize) + ')</code><div style="font-size:var(--text-' + escH(st.name) + ',' + escH(st.fontSize) + ');line-height:' + escH(st.lineHeight || 1.3) + ';font-weight:' + escH(st.fontWeight || 400) + '">' + escH(st.sample || (DATA.name + ' — ' + st.name)) + '</div></div>';
      }
    }
    html += '</section>';
  }

  // Spacing & Radius
  const spacing = DATA.dsJson.spacing?.tokens || [];
  const radii = DATA.dsJson.radius?.tokens || [];
  if (spacing.length || radii.length) {
    html += '<section class="ds-section"><h2>Spacing &amp; Radii</h2>';
    for (const sp of spacing) {
      html += '<div class="ds-bar-row"><span class="ds-bar-label">--' + escH(sp.name) + '</span><span class="ds-bar" style="width:min(360px, var(--' + escH(sp.name) + '))"></span><span>' + escH(sp.value) + '</span></div>';
    }
    if (radii.length) {
      html += '<div class="ds-planes" style="margin-top:16px">';
      for (const rd of radii) {
        html += '<div class="ds-plane" style="border-radius:var(--' + escH(rd.name) + ');min-height:72px"><code>--' + escH(rd.name) + '</code><span>' + escH(rd.value) + '</span></div>';
      }
      html += '</div>';
    }
    html += '</section>';
  }

  // Components (mounted if present in source project)
  if (DATA.components.length) {
    html += '<section class="ds-section"><h2>Components</h2><div style="display:grid;gap:16px">';
    for (const c of DATA.components) {
      html += '<article class="ds-comp-card"><div class="ds-comp-head"><span>' + escH(c.name) + '</span><span style="color:var(--muted,var(--ink-muted,inherit))">' + escH(c.group || '') + '</span></div><iframe data-ds-frame title="' + escH(c.name) + '" src="' + escH(c.preview) + '" style="height:' + (c.height || 140) + 'px"></iframe></article>';
    }
    html += '</div></section>';
  }

  app.innerHTML = html;
  for (const sw of app.querySelectorAll('[data-copy]')) {
    sw.onclick = () => copyToken(sw.dataset.copy);
  }
  for (const iframe of app.querySelectorAll('iframe[data-ds-frame]')) {
    iframe.addEventListener('load', () => syncFrameTheme(iframe));
    syncFrameTheme(iframe);
  }
}

renderApp();
</script>
</body>
</html>
`;
}

export function exportPackage(source, { outDir, name = null, projectCss = false } = {}) {
  const absSource = resolve(source);
  if (!existsSync(absSource) || !statSync(absSource).isFile()) {
    throw new Error(`Source file not found: ${source}`);
  }
  let tokenSource = absSource;
  let sourceDir = dirname(absSource);
  let resolvedName = name;
  if (isDesignManifestFile(absSource)) {
    const manifest = loadDesignManifest(absSource);
    sourceDir = manifest.root;
    if (!resolvedName) resolvedName = manifest.title;
    tokenSource = manifest.tokensFile ?? manifest.artboards[0]?.absFile;
    if (!tokenSource) throw new Error('design.json has no tokens file or artboard HTML for package export');
  }
  if (!resolvedName) resolvedName = basename(sourceDir) || basename(absSource, extname(absSource));

  const targetDir = resolve(outDir);
  mkdirSync(targetDir, { recursive: true });

  const cssRes = exportTokens(tokenSource, { format: 'css', projectCss });
  const dtcgRes = exportTokens(tokenSource, { format: 'dtcg', projectCss });
  const dsRes = exportTokens(tokenSource, { format: 'ds-json', projectCss });
  const twRes = exportTokens(tokenSource, { format: 'tailwind-v4', projectCss });
  const audit = auditTokenContrast(tokenSource, { projectCss });

  writeFileAtomic(join(targetDir, 'tokens.css'), cssRes.output);
  writeFileAtomic(join(targetDir, 'tokens.dtcg.json'), dtcgRes.output);
  writeFileAtomic(join(targetDir, 'tokens.json'), dsRes.output);
  writeFileAtomic(join(targetDir, 'theme.tailwind.css'), twRes.output);

  // Copy optional authored components/ and assets/ directories if present alongside the source.
  let coverPath = null;
  const components = [];
  const srcComponentsDir = join(sourceDir, 'components');
  if (existsSync(srcComponentsDir) && statSync(srcComponentsDir).isDirectory()) {
    copyTreeSafe(srcComponentsDir, join(targetDir, 'components'));
    for (const entry of readdirSync(join(targetDir, 'components'), { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const prev = join(targetDir, 'components', entry.name, 'preview.html');
      if (!existsSync(prev)) continue;
      if (entry.name === 'Cover' && !existsSync(join(targetDir, 'components', 'Cover', 'README.md'))) {
        coverPath = 'components/Cover/preview.html';
        continue;
      }
      const meta = parseDsCardHeader(readFileSync(prev, 'utf8'));
      components.push({
        name: entry.name,
        group: meta.group,
        height: meta.height,
        subtitle: meta.subtitle,
        preview: `components/${entry.name}/preview.html`,
      });
    }
    components.sort((a, b) => a.name.localeCompare(b.name));
  }
  const assets = existsSync(join(sourceDir, 'assets'))
    ? copyTreeSafe(join(sourceDir, 'assets'), join(targetDir, 'assets'))
    : [];

  const readme = buildPackageReadme({ name: resolvedName, dsJson: dsRes.json, audit, components, assets });
  const previewHtml = buildPackagePreviewHtml({ name: resolvedName, dsJson: dsRes.json, audit, coverPath, components, assets });
  writeFileAtomic(join(targetDir, 'README.md'), readme);
  writeFileAtomic(join(targetDir, 'preview.html'), previewHtml);

  const files = ['tokens.css', 'tokens.json', 'tokens.dtcg.json', 'theme.tailwind.css', 'README.md', 'preview.html', 'manifest.json'];
  const manifest = {
    manifestVersion: 3,
    name: resolvedName,
    themes: dsRes.json.color?.themes ?? [],
    tokenCount: cssRes.count,
    darkCount: cssRes.darkCount,
    ...(cssRes.extraThemes ? { extraThemes: cssRes.extraThemes } : {}),
    files,
    ...(coverPath ? { cover: coverPath } : {}),
    components,
    assets,
    contrastAudit: {
      passed: audit.passed,
      failingCount: audit.failingCount,
      cvdWarningCount: audit.cvdWarningCount,
    },
  };
  writeFileAtomic(join(targetDir, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');

  return {
    format: 'package',
    outDir: targetDir,
    name: resolvedName,
    files,
    manifest,
    audit,
  };
}

async function applyThemeAndSettle(page, { theme, wait = 0, printMedia = false, grayscale = false }) {
  const s = page.send;
  const mediaFeatures = [];
  if (theme === 'high-contrast') mediaFeatures.push({ name: 'prefers-contrast', value: 'more' });
  if (printMedia || mediaFeatures.length) {
    await s('Emulation.setEmulatedMedia', {
      ...(printMedia ? { media: 'print' } : {}),
      ...(mediaFeatures.length ? { features: mediaFeatures } : {}),
    });
  }
  await s('Runtime.evaluate', {
    expression: 'document.fonts ? Promise.race([document.fonts.ready, new Promise(r => setTimeout(r, 5000))]).then(() => true) : true',
    awaitPromise: true,
  });
  if (theme) {
    await s('Runtime.evaluate', { expression: `document.documentElement.setAttribute('data-theme', ${JSON.stringify(theme)})` });
  }
  await s('Runtime.evaluate', {
    expression: `(() => {
      for (const a of document.getAnimations?.() ?? []) {
        const t = a.effect?.getComputedTiming?.() ?? {};
        if (Number.isFinite(t.iterations) && Number.isFinite(t.duration) && t.duration > 0) {
          try { a.finish(); } catch {}
        }
      }
      if (${Boolean(grayscale)}) {
        document.documentElement.style.filter = 'grayscale(1)';
      }
      return true;
    })()`,
  });
  if (wait > 0) await new Promise(ok => setTimeout(ok, wait));
}

async function collectExportDiagnostics(page, expectedHeight = null) {
  const res = await page.send('Runtime.evaluate', {
    expression: `(() => {
      const fonts = [...(document.fonts ?? [])];
      const failedFonts = fonts.filter(f => f.status === 'error').map(f => f.family);
      const docW = Math.max(document.documentElement.scrollWidth, document.body?.scrollWidth ?? 0);
      const docH = Math.max(document.documentElement.scrollHeight, document.body?.scrollHeight ?? 0);
      return {
        failedFonts: [...new Set(failedFonts)],
        docW,
        docH,
        overflowed: ${expectedHeight ? `docH > ${expectedHeight} + 4` : 'false'},
      };
    })()`,
    returnByValue: true,
  });
  return res.result?.value ?? { failedFonts: [], docW: 0, docH: 0, overflowed: false };
}

async function renderOnePdfPage(browser, url, outPdfPath, opts) {
  const {
    widthPx, heightPx, paperInW, paperInH, landscape = false,
    printMode = 'fixed', theme = null, wait = 0, grayscaleCheck = false,
  } = opts;
  const page = await browser.openPage();
  const s = page.send;
  try {
    await s('Page.enable');
    await s('Emulation.setDeviceMetricsOverride', {
      width: Math.max(320, Math.round(widthPx)),
      height: Math.max(320, Math.round(heightPx)),
      deviceScaleFactor: 1,
      mobile: false,
    });
    const loaded = page.once('Page.loadEventFired', 20000);
    const nav = await s('Page.navigate', { url });
    if (nav.errorText) throw new Error(`${nav.errorText} (${url})`);
    await loaded.catch(() => {});
    await applyThemeAndSettle(page, { theme, wait, printMedia: true, grayscale: false });
    const diag = await collectExportDiagnostics(page, printMode === 'fixed' ? heightPx : null);
    const pdfRes = await s('Page.printToPDF', {
      landscape: Boolean(landscape),
      displayHeaderFooter: false,
      printBackground: true,
      scale: 1,
      paperWidth: paperInW,
      paperHeight: paperInH,
      marginTop: 0,
      marginBottom: 0,
      marginLeft: 0,
      marginRight: 0,
      preferCSSPageSize: printMode === 'flow',
      ...(printMode === 'fixed' && !opts.multiPage ? { pageRanges: '1' } : {}),
    });
    const pdfBuf = Buffer.from(pdfRes.data, 'base64');
    writeFileAtomic(outPdfPath, pdfBuf);

    let grayscalePng = null;
    if (grayscaleCheck) {
      await applyThemeAndSettle(page, { theme, wait: 0, printMedia: true, grayscale: true });
      const shotParams = { format: 'png' };
      if (printMode === 'flow' && diag.docH > heightPx) {
        const capH = Math.min(12000, Math.max(heightPx, Math.round(diag.docH)));
        shotParams.clip = { x: 0, y: 0, width: Math.max(320, Math.round(widthPx)), height: capH, scale: 1 };
        shotParams.captureBeyondViewport = true;
      }
      const shot = await s('Page.captureScreenshot', shotParams);
      grayscalePng = outPdfPath.replace(/\.pdf$/i, '') + '-grayscale.png';
      writeFileAtomic(grayscalePng, Buffer.from(shot.data, 'base64'));
    }

    const warnings = [];
    if (diag.failedFonts.length) warnings.push(`Fallback font(s) used: ${diag.failedFonts.join(', ')}`);
    if (printMode === 'fixed' && diag.overflowed) warnings.push(`Fixed page content (${diag.docH}px) exceeds frame height (${heightPx}px) and may clip in PDF.`);
    return { path: outPdfPath, bytes: pdfBuf.length, printMode, paperInW, paperInH, grayscalePng, warnings, diagnostics: diag };
  } finally {
    await page.close();
  }
}

export async function exportPdf(source, options = {}, sharedBrowser = null) {
  const {
    outPath, paper = 'letter', landscape = false, printMode = null,
    theme = null, wait = 0, grayscaleCheck = false, width = null, height = null,
  } = options;
  if (!outPath) throw new Error('exportPdf requires --out <file.pdf|dir>');
  const paperSpec = PAPER_SIZES[String(paper).toLowerCase()];
  if (!paperSpec) throw new Error(`Unknown --paper "${paper}"; expected ${Object.keys(PAPER_SIZES).join(', ')}`);
  const absSource = resolve(source);
  if (!existsSync(absSource)) throw new Error(`Source not found: ${source}`);

  let browser = sharedBrowser;
  let ownsBrowser = false;
  if (!browser) {
    if (!findBrowser() || typeof WebSocket !== 'function') {
      const err = new Error('Chromium browser unavailable for PDF export.');
      err.exitCode = 3;
      throw err;
    }
    browser = await launchBrowser({ prefix: 'craft-design-export-' });
    ownsBrowser = true;
  }

  try {
    if (isDesignManifestFile(absSource)) {
      const manifest = loadDesignManifest(absSource);
      if (!manifest.artboards.length) throw new Error('design.json contains no valid artboards');
      const target = resolve(outPath);
      const singleCombined = /\.pdf$/i.test(target);
      if (singleCombined && manifest.artboards.length > 1) {
        // Combine fixed artboards into one multi-page vector PDF via local HTTP wrapper.
        const first = manifest.artboards[0];
        const wPx = first.width || paperSpec.widthPx;
        const hPx = first.height || paperSpec.heightPx;
        const pagesMarkup = manifest.artboards.map(b => {
          const bw = b.width || wPx;
          const bh = b.height || hPx;
          const relUrl = '/' + b.file.split('/').map(encodeURIComponent).join('/');
          return `<div class="sheet" style="width:${bw}px;height:${bh}px"><iframe src="${relUrl}" style="width:${bw}px;height:${bh}px;border:0;display:block"></iframe></div>`;
        }).join('\n');
        const wrapperHtml = `<!doctype html><html><head><meta charset="utf-8"><style>@page{size:${(wPx / 96).toFixed(4)}in ${(hPx / 96).toFixed(4)}in;margin:0}html,body{margin:0;padding:0;background:#fff}.sheet{page-break-after:always;break-after:page;overflow:hidden}.sheet:last-child{page-break-after:auto;break-after:auto}</style></head><body>${pagesMarkup}</body></html>`;
        const srv = await startStaticServer(manifest.root, {
          '/__craft_pdf_bundle__.html': { contentType: 'text/html; charset=utf-8', body: wrapperHtml },
        });
        try {
          const page = await browser.openPage();
          const s = page.send;
          try {
            await s('Page.enable');
            await s('Emulation.setDeviceMetricsOverride', { width: wPx, height: hPx, deviceScaleFactor: 1, mobile: false });
            const loaded = page.once('Page.loadEventFired', 20000);
            await s('Page.navigate', { url: `${srv.origin}/__craft_pdf_bundle__.html` });
            await loaded.catch(() => {});
            await new Promise(ok => setTimeout(ok, Math.max(250, wait)));
            if (theme) {
              await s('Runtime.evaluate', {
                expression: `for (const f of document.querySelectorAll('iframe')) { try { f.contentDocument?.documentElement?.setAttribute('data-theme', ${JSON.stringify(theme)}); } catch {} }`,
              });
            }
            const pdfRes = await s('Page.printToPDF', {
              landscape: false,
              displayHeaderFooter: false,
              printBackground: true,
              scale: 1,
              paperWidth: wPx / 96,
              paperHeight: hPx / 96,
              marginTop: 0, marginBottom: 0, marginLeft: 0, marginRight: 0,
              preferCSSPageSize: true,
            });
            const pdfBuf = Buffer.from(pdfRes.data, 'base64');
            writeFileAtomic(target, pdfBuf);
            let grayscalePng = null;
            if (grayscaleCheck) {
              await s('Runtime.evaluate', { expression: 'document.documentElement.style.filter = "grayscale(1)"' });
              const shot = await s('Page.captureScreenshot', { format: 'png' });
              grayscalePng = target.replace(/\.pdf$/i, '') + '-grayscale.png';
              writeFileAtomic(grayscalePng, Buffer.from(shot.data, 'base64'));
            }
            return { format: 'pdf', combined: true, pages: manifest.artboards.length, path: target, bytes: pdfBuf.length, grayscalePng, warnings: [] };
          } finally {
            await page.close();
          }
        } finally {
          await srv.close();
        }
      }
      // Per-artboard PDFs into directory (or single artboard -> target).
      const outputs = [];
      for (const board of manifest.artboards) {
        const bMode = printMode || board.print || (board.height ? 'fixed' : 'flow');
        const bPaper = PAPER_SIZES[board.paper || paper] || paperSpec;
        const bLandscape = Boolean(landscape || board.landscape);
        const wPx = bMode === 'flow' ? bPaper.widthPx : board.width;
        const hPx = bMode === 'flow' ? bPaper.heightPx : (board.height || bPaper.heightPx);
        const paperInW = bMode === 'flow' ? bPaper.widthIn : wPx / 96;
        const paperInH = bMode === 'flow' ? bPaper.heightIn : hPx / 96;
        const dest = singleCombined ? target : join(target, `${safeSlug(board.id)}.pdf`);
        const res = await renderOnePdfPage(browser, pathToFileURL(board.absFile).href, dest, {
          widthPx: wPx, heightPx: hPx, paperInW, paperInH, landscape: bLandscape,
          printMode: bMode, theme, wait, grayscaleCheck,
        });
        outputs.push({ id: board.id, ...res });
      }
      return { format: 'pdf', outputs, warnings: outputs.flatMap(o => o.warnings) };
    }

    const effMode = printMode || (width && height ? 'fixed' : 'flow');
    const effW = width ? Number(width) : (landscape && effMode === 'fixed' ? paperSpec.heightPx : paperSpec.widthPx);
    const effH = height ? Number(height) : (landscape && effMode === 'fixed' ? paperSpec.widthPx : paperSpec.heightPx);
    const paperInW = effMode === 'fixed' ? effW / 96 : paperSpec.widthIn;
    const paperInH = effMode === 'fixed' ? effH / 96 : paperSpec.heightIn;
    const target = resolve(outPath);
    const res = await renderOnePdfPage(browser, pathToFileURL(absSource).href, target, {
      widthPx: effW, heightPx: effH, paperInW, paperInH, landscape: effMode === 'flow' ? false : landscape,
      printMode: effMode, theme, wait, grayscaleCheck,
    });
    return { format: 'pdf', ...res };
  } finally {
    if (ownsBrowser) await browser.close();
  }
}

async function renderOnePng(browser, url, outPngPath, { width = 1440, height = 900, scale = 2, full = false, theme = null, wait = 0 }) {
  const page = await browser.openPage();
  const s = page.send;
  try {
    await s('Page.enable');
    const mobile = width < 600;
    await s('Emulation.setDeviceMetricsOverride', {
      width: Math.round(width),
      height: Math.round(height),
      deviceScaleFactor: scale,
      mobile,
    });
    const loaded = page.once('Page.loadEventFired', 20000);
    const nav = await s('Page.navigate', { url });
    if (nav.errorText) throw new Error(`${nav.errorText} (${url})`);
    await loaded.catch(() => {});
    await applyThemeAndSettle(page, { theme, wait });
    const diag = await collectExportDiagnostics(page);
    const params = { format: 'png' };
    if (full) {
      const capH = Math.min(16384, Math.max(height, diag.docH || height));
      params.clip = { x: 0, y: 0, width: Math.round(width), height: capH, scale: 1 };
      params.captureBeyondViewport = true;
    }
    const { data } = await s('Page.captureScreenshot', params);
    const buf = Buffer.from(data, 'base64');
    writeFileAtomic(outPngPath, buf);
    const pxW = buf.readUInt32BE(16);
    const pxH = buf.readUInt32BE(20);
    return { path: outPngPath, bytes: buf.length, width: pxW, height: pxH, scale, cssWidth: Math.round(width), cssHeight: Math.round(height) };
  } finally {
    await page.close();
  }
}

export async function exportPng(source, options = {}, sharedBrowser = null) {
  const { outPath, scale = 2, width = null, height = null, full = false, theme = null, wait = 0, artboard = null } = options;
  if (!outPath) throw new Error('exportPng requires --out <file.png|dir>');
  if (![1, 2, 3].includes(Number(scale))) throw new Error('--scale must be 1, 2 or 3');
  const absSource = resolve(source);
  if (!existsSync(absSource)) throw new Error(`Source not found: ${source}`);

  let browser = sharedBrowser;
  let ownsBrowser = false;
  if (!browser) {
    if (!findBrowser() || typeof WebSocket !== 'function') {
      const err = new Error('Chromium browser unavailable for PNG export.');
      err.exitCode = 3;
      throw err;
    }
    browser = await launchBrowser({ prefix: 'craft-design-export-' });
    ownsBrowser = true;
  }

  try {
    if (isDesignManifestFile(absSource)) {
      const manifest = loadDesignManifest(absSource);
      if (!manifest.artboards.length) throw new Error('design.json contains no valid artboards');
      const selectedBoards = artboard ? manifest.artboards.filter(b => b.id === artboard) : manifest.artboards;
      if (artboard && !selectedBoards.length) throw new Error(`Artboard not found in design.json: ${artboard}`);
      const target = resolve(outPath);
      const outputs = [];
      for (const board of selectedBoards) {
        const bScale = board.scale || Number(scale);
        const bw = (selectedBoards.length === 1 && width) ? Number(width) : (board.width || (width ? Number(width) : 1440));
        const bh = (selectedBoards.length === 1 && height) ? Number(height) : (board.height || (height ? Number(height) : (bw < 600 ? 844 : 900)));
        const dest = /\.png$/i.test(target)
          ? (selectedBoards.length === 1
            ? target
            : join(dirname(target), `${basename(target, extname(target))}-${safeSlug(board.id)}${bScale > 1 ? `@${bScale}x` : ''}.png`))
          : join(target, `${safeSlug(board.id)}${bScale > 1 ? `@${bScale}x` : ''}.png`);
        const wantFull = full || (!board.height && !height);
        const res = await renderOnePng(browser, pathToFileURL(board.absFile).href, dest, {
          width: bw, height: bh, scale: bScale, full: wantFull, theme, wait,
        });
        outputs.push({ id: board.id, ...res });
      }
      return { format: 'png', outputs };
    }

    const w = width ? Number(width) : 1440;
    const h = height ? Number(height) : (w < 600 ? 844 : 900);
    const res = await renderOnePng(browser, pathToFileURL(absSource).href, resolve(outPath), {
      width: w, height: h, scale: Number(scale), full, theme, wait,
    });
    return { format: 'png', ...res };
  } finally {
    if (ownsBrowser) await browser.close();
  }
}

export function exportHtmlBundle(source, { outDir, projectCss = false, inline = false } = {}) {
  const absSource = resolve(source);
  if (!existsSync(absSource) || !statSync(absSource).isFile()) {
    throw new Error(`Source file not found: ${source}`);
  }
  const srcRoot = realpathSync(dirname(absSource));
  const targetDir = resolve(outDir);
  mkdirSync(targetDir, { recursive: true });

  const html = readFileSync(absSource, 'utf8');
  const htmlDest = join(targetDir, basename(absSource));
  const copied = [basename(absSource)];
  const warnings = [];
  const externalUrls = new Set();

  const resolveLocalFile = rawRef => {
    const clean = String(rawRef || '').trim().split(/[?#]/)[0];
    if (!clean || clean.startsWith('#') || clean.startsWith('data:') || clean.startsWith('mailto:') || clean.startsWith('tel:')) return null;
    if (/^https?:\/\//i.test(clean) || clean.startsWith('//')) { externalUrls.add(clean); return null; }
    if (isAbsolute(clean) || clean.includes('..')) { warnings.push(`Skipped non-local path: ${clean}`); return null; }
    const candidate = resolve(srcRoot, clean);
    if (!candidate.startsWith(srcRoot + sep) || !existsSync(candidate)) return null;
    const real = realpathSync(candidate);
    if (!real.startsWith(srcRoot + sep) || !statSync(real).isFile()) return null;
    return { real, rel: relative(srcRoot, real).split(sep).join('/') };
  };

  const scannedText = new Set();
  const tryCopyLocalRef = rawRef => {
    const hit = resolveLocalFile(rawRef);
    if (!hit) return;
    const dest = join(targetDir, hit.rel);
    if (!copied.includes(hit.rel)) {
      mkdirSync(dirname(dest), { recursive: true });
      copyFileSync(hit.real, dest);
      copied.push(hit.rel);
    }
    if (!scannedText.has(hit.rel) && /\.(?:css|m?js)$/i.test(hit.rel)) {
      scannedText.add(hit.rel);
      const body = readFileSync(hit.real, 'utf8');
      const dirRel = dirname(hit.rel);
      if (/\.css$/i.test(hit.rel)) {
        for (const m of body.matchAll(/@import\s+(?:url\(\s*)?(?:"([^"]+)"|'([^']+)'|([^)\s;]+))(?:\s*\))?/gi)) {
          const ref = m[1] ?? m[2] ?? m[3];
          if (/^https?:\/\//i.test(ref || '')) externalUrls.add(ref);
          else tryCopyLocalRef(join(dirRel, String(ref || '').split(/[?#]/)[0]).split(sep).join('/'));
        }
        for (const m of body.matchAll(/url\(\s*(?:"([^"]+)"|'([^']+)'|([^)\s]+))\s*\)/gi)) {
          const ref = m[1] ?? m[2] ?? m[3];
          if (/^https?:\/\//i.test(ref || '')) externalUrls.add(ref);
          else tryCopyLocalRef(join(dirRel, String(ref || '').split(/[?#]/)[0]).split(sep).join('/'));
        }
      } else {
        for (const m of body.matchAll(/\b(?:import|export)\b[^'"\n;]*?\bfrom\s*["']([^"']+)["']|\bimport\s*\(\s*["']([^"']+)["']\s*\)/g)) {
          const ref = m[1] ?? m[2];
          if (ref && ref.startsWith('.')) tryCopyLocalRef(join(dirRel, ref.split(/[?#]/)[0]).split(sep).join('/'));
        }
      }
    }
  };

  let outHtml = html;
  if (inline) {
    outHtml = outHtml.replace(/<link\b([^>]*)\brel\s*=\s*(?:"stylesheet"|'stylesheet'|stylesheet)([^>]*)>/gi, (tag) => {
      const hm = tag.match(/\bhref\s*=\s*(?:"([^"]+)"|'([^']+)')/i);
      const hit = hm ? resolveLocalFile(hm[1] ?? hm[2]) : null;
      if (!hit || !/\.css$/i.test(hit.rel)) return tag;
      return `<style data-inlined="${hit.rel}">\n${readFileSync(hit.real, 'utf8')}\n</style>`;
    });
    outHtml = outHtml.replace(/<script\b([^>]*)\bsrc\s*=\s*(?:"([^"]+)"|'([^']+)')([^>]*)>\s*<\/script>/gi, (tag, pre, q1, q2, post) => {
      const hit = resolveLocalFile(q1 ?? q2);
      if (!hit || !/\.m?js$/i.test(hit.rel)) return tag;
      const attrs = (pre + post).trim();
      const safeJs = readFileSync(hit.real, 'utf8').replace(/<\/script/gi, '<\\/script');
      return `<script${attrs ? ' ' + attrs : ''} data-inlined="${hit.rel}">\n${safeJs}\n</script>`;
    });
  }
  writeFileAtomic(htmlDest, outHtml);

  for (const m of outHtml.matchAll(/\b(?:src|href|poster)\s*=\s*(?:"([^"]+)"|'([^']+)')/gi)) {
    tryCopyLocalRef(m[1] ?? m[2]);
  }
  for (const m of outHtml.matchAll(/url\(\s*(?:"([^"]+)"|'([^']+)'|([^)\s]+))\s*\)/gi)) {
    tryCopyLocalRef(m[1] ?? m[2] ?? m[3]);
  }
  const assets = collectLocalAssets(absSource, outHtml, { projectCss });
  for (const cssFile of assets.cssFiles) {
    tryCopyLocalRef(cssFile.relPath);
  }

  try {
    const cssTok = exportTokens(absSource, { format: 'css', projectCss });
    if (!inline && !existsSync(join(targetDir, 'tokens.css'))) {
      writeFileAtomic(join(targetDir, 'tokens.css'), cssTok.output);
      copied.push('tokens.css');
    }
  } catch {}

  if (externalUrls.size) {
    warnings.push(`External URLs remain online-only (${[...externalUrls].slice(0, 5).join(', ')}).`);
  }
  if (/\bfetch\s*\(/.test(outHtml)) {
    warnings.push('Page uses fetch() — open via a local HTTP server (e.g. preview.mjs) rather than file://.');
  }

  return { format: 'html-bundle', outDir: targetDir, inline: Boolean(inline), files: copied.sort(), warnings };
}

export async function runExport(argv) {
  const args = [...argv];
  if (!args.length || args.includes('--help') || args.includes('-h')) {
    return {
      exitCode: 0,
      help: [
        'usage: export.mjs <source.html|tokens.css|tokens.json|design.json> [options]',
        '  --format <package|pdf|png|html-bundle>   Export target (omit on design.json to run exports[])',
        '  --out <file-or-dir>                      Output file or directory',
        '  --name <title>                           Package display name (--format package)',
        '  --project-css                            Include local linked project CSS',
        '  --paper <letter|a4|legal|tabloid|a5|a3>  PDF paper size (default: letter)',
        '  --landscape                              Landscape orientation (Fixed PDF)',
        '  --print-mode <fixed|flow>                PDF pagination mode',
        '  --grayscale-check                        Also save print-emulated grayscale PNG alongside PDF',
        '  --scale <1|2|3>                          Hi-DPI PNG deviceScaleFactor (default: 2)',
        '  --width <px> --height <px> [--full]      Viewport dimensions for PNG / Fixed PDF',
        '  --theme <id>                             Theme attribute before capture (dark, high-contrast, ...)',
        '  --inline                                 Inline local linked CSS/JS into standalone HTML (--format html-bundle)',
        '  --wait <ms>                              Extra settle wait before capture',
        '  --json                                   Print structured JSON output',
      ].join('\n'),
    };
  }

  const take = (flag, fallback = null) => {
    const idx = args.indexOf(flag);
    if (idx < 0) return fallback;
    if (args[idx + 1] === undefined || args[idx + 1].startsWith('--')) throw new Error(`Missing value for ${flag}`);
    return args.splice(idx, 2)[1];
  };
  const flag = name => {
    const idx = args.indexOf(name);
    if (idx < 0) return false;
    args.splice(idx, 1);
    return true;
  };

  const format = take('--format', null);
  const out = take('--out', null);
  const name = take('--name', null);
  const paper = take('--paper', 'letter');
  const printMode = take('--print-mode', null);
  const scaleRaw = take('--scale', '2');
  const widthRaw = take('--width', null);
  const heightRaw = take('--height', null);
  const theme = take('--theme', null);
  const waitRaw = take('--wait', '0');
  const projectCss = flag('--project-css');
  const landscape = flag('--landscape');
  const grayscaleCheck = flag('--grayscale-check');
  const inline = flag('--inline');
  const full = flag('--full');
  const jsonOut = flag('--json');

  if (args.length !== 1 || args[0].startsWith('--')) {
    throw new Error('Expected exactly one source path (HTML, tokens.css, tokens.json, or design.json).');
  }
  if (theme && !THEME_ID_RE.test(theme)) throw new Error(`Invalid --theme "${theme}"`);
  if (printMode && !['fixed', 'flow'].includes(printMode)) throw new Error('Invalid --print-mode; expected fixed or flow');

  const source = resolve(args[0]);
  const scale = Number(scaleRaw);
  const wait = Math.max(0, Number(waitRaw) || 0);
  const width = widthRaw ? Number(widthRaw) : null;
  const height = heightRaw ? Number(heightRaw) : null;

  // Batch design.json exports[] runner when --format is omitted.
  if (!format && isDesignManifestFile(source)) {
    const manifest = loadDesignManifest(source);
    if (!manifest.exports.length) {
      throw new Error('design.json has no exports[] entries; pass --format <package|pdf|png|html-bundle> --out <path>.');
    }
    const needsBrowser = manifest.exports.some(e => e.format === 'pdf' || e.format === 'png');
    let browser = null;
    if (needsBrowser) {
      if (!findBrowser() || typeof WebSocket !== 'function') {
        const err = new Error('Chromium browser unavailable for PDF/PNG exports in design.json.');
        err.exitCode = 3;
        throw err;
      }
      browser = await launchBrowser({ prefix: 'craft-design-export-' });
    }
    try {
      const results = [];
      for (const spec of manifest.exports) {
        const targetOut = resolve(manifest.root, spec.out || `dist/${spec.format}`);
        if (spec.format === 'package') {
          results.push(exportPackage(source, { outDir: targetOut, name: spec.name || manifest.title, projectCss: Boolean(spec.projectCss ?? projectCss) }));
        } else if (spec.format === 'pdf') {
          results.push(await exportPdf(source, {
            outPath: targetOut, paper: spec.paper || paper, landscape: Boolean(spec.landscape),
            printMode: spec.printMode || null, theme: spec.theme || theme, wait, grayscaleCheck: Boolean(spec.grayscaleCheck ?? grayscaleCheck),
          }, browser));
        } else if (spec.format === 'png') {
          results.push(await exportPng(source, {
            outPath: targetOut, scale: spec.scale || scale, width: spec.width || null,
            height: spec.height || null, full: Boolean(spec.full), theme: spec.theme || theme, wait,
            artboard: spec.artboard || null,
          }, browser));
        } else if (spec.format === 'html-bundle') {
          const entry = spec.file ? resolve(manifest.root, spec.file) : manifest.artboards[0]?.absFile;
          if (!entry) throw new Error('html-bundle export requires an artboard HTML file');
          results.push(exportHtmlBundle(entry, { outDir: targetOut, projectCss: Boolean(spec.projectCss ?? projectCss), inline: Boolean(spec.inline ?? inline) }));
        } else {
          throw new Error(`Unsupported export format in design.json: ${spec.format}`);
        }
      }
      return { exitCode: 0, jsonOut, result: { manifest: source, exports: results } };
    } finally {
      if (browser) await browser.close();
    }
  }

  if (!format || !['package', 'pdf', 'png', 'html-bundle'].includes(format)) {
    throw new Error('Missing or invalid --format; expected package, pdf, png or html-bundle.');
  }
  if (!out) throw new Error('Missing required --out <file-or-dir>.');

  let result;
  if (format === 'package') {
    result = exportPackage(source, { outDir: out, name, projectCss });
  } else if (format === 'pdf') {
    result = await exportPdf(source, { outPath: out, paper, landscape, printMode, theme, wait, grayscaleCheck, width, height });
  } else if (format === 'png') {
    result = await exportPng(source, { outPath: out, scale, width, height, full, theme, wait });
  } else {
    result = exportHtmlBundle(source, { outDir: out, projectCss, inline });
  }
  return { exitCode: 0, jsonOut, result };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  void (async () => {
    try {
      const res = await runExport(process.argv.slice(2));
      if (res.help) console.log(res.help);
      else if (res.jsonOut) console.log(JSON.stringify(res.result, null, 2));
      else console.log(JSON.stringify(res.result));
      exitClean(res.exitCode);
    } catch (err) {
      const code = err?.exitCode ?? 2;
      console.error(`export failed: ${err.message}`);
      exitClean(code);
    }
  })();
}
