#!/usr/bin/env node
// craft-design screenshot: render an HTML file or URL at an exact CSS viewport
// with an installed Chromium-family browser, print the PNG path and a layout
// report (viewport, page height, horizontal overflow).
//
//   node shot.mjs <file-or-url> [--width 1440,390] [--height 900] [--full]
//                               [--at <y|css-selector>] [--click <css-selector>]...
//                               [--out shot.png] [--wait 1500]
//                               [--mode auto|desktop|mobile] [--contract file.json]
//                               [--scenario fixture.json]
//
// --width takes one or more comma-separated widths (one PNG each); widths below
// 600 emulate a phone in auto mode (mobile viewport, touch, height 844 unless --height is
// given). --full loads lazy images and captures up to 16000px without changing
// the viewport; --at scrolls to a CSS offset or to the
// first element matching a selector. --click (repeatable) clicks the first
// element matching each selector in order before the capture, and a file path
// may end in ?query and/or #fragment, so a state (a tab, the back of a card,
// an open menu) can be shot. Set CHROME_PATH to choose the browser.

import { existsSync, mkdirSync, readFileSync, writeFileSync, statSync, unlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { launchBrowser, findBrowser, sha256, timed, exitClean, collectLocalAssets, computeSourceDigest } from './cdp.mjs';
import { inspectPage, checkTabKeyboard, checkReducedMotion } from './inspect.mjs';
import { validateContract, waitForExpectations, evaluateExpectations } from './contract.mjs';
import { validateScenario, applyScenario } from './scenario.mjs';

const USAGE = 'usage: node shot.mjs <file-or-url> [--width 1440,390] [--height 900] [--mode auto|desktop|mobile] [--theme <name>] [--high-contrast] [--reduced-motion] [--full] [--strips] [--strips-near-click] [--overview sheet.png] [--scenario fixture.json] [--at <y|selector>] [--click <selector>]... [--out shot.png] [--inspect [--fit] [--strict] [--contract file.json]]';
const THEME_NAME_RE = /^[a-z0-9][a-z0-9_-]{0,63}$/i;
const MAX_CAPTURE_HEIGHT = 16000;

function cliError(message, exitCode = 2) {
  const err = new Error(message);
  err.exitCode = exitCode;
  err.userMessage = message;
  return err;
}

export function parseShotArgs(argv) {
  const args = [...argv];
  const flag = (name, fallback) => {
    const i = args.indexOf(name);
    if (i < 0) return fallback;
    if (args[i + 1] === undefined || args[i + 1].startsWith('--')) throw cliError(`missing value for ${name}`, 2);
    return args.splice(i, 2)[1];
  };
  const clicks = [];
  for (let i = args.indexOf('--click'); i >= 0; i = args.indexOf('--click')) {
    if (args[i + 1] === undefined || args[i + 1].startsWith('--')) throw cliError('missing value for --click', 2);
    clicks.push(args.splice(i, 2)[1]);
  }
  const bool = name => { const i = args.indexOf(name); return i >= 0 ? (args.splice(i, 1), true) : false; };
  const widths = String(flag('--width', '1440')).split(',').map(Number);
  const heightFlag = flag('--height');
  const wait = Number(flag('--wait', 1500));
  const at = flag('--at', '');
  const full = bool('--full');
  const strips = bool('--strips');
  const stripsNearClick = bool('--strips-near-click');
  const inspect = bool('--inspect');
  const fit = bool('--fit');
  const strict = bool('--strict');
  const projectCss = bool('--project-css');
  const highContrast = bool('--high-contrast');
  const reducedMotion = bool('--reduced-motion');
  const mode = flag('--mode', 'auto');
  const theme = flag('--theme');
  const contractPath = flag('--contract');
  const scenarioPath = flag('--scenario');
  const overview = flag('--overview');
  const overviewPrefix = flag('--overview-prefix');
  const overviewSheet = flag('--overview-sheet');
  const out = flag('--out');
  const target = args[0];
  const unknown = args.filter(a => a.startsWith('--'));
  if (unknown.length) throw cliError(`unknown option: ${unknown.join(' ')}`, 2);
  if (overviewSheet) {
    if (!out || args.length > 0) throw cliError('usage: node shot.mjs --overview-sheet <spec.json> --out <overview.png>', 2);
    return { overviewSheet, out };
  }
  if (
    !target || args.length > 1 ||
    widths.some(w => !(Number.isFinite(w) && w > 0)) ||
    (heightFlag !== undefined && !(Number.isFinite(Number(heightFlag)) && Number(heightFlag) > 0)) ||
    !Number.isFinite(wait) || wait < 0 ||
    ((fit || strict || contractPath) && !inspect) ||
    !['auto', 'desktop', 'mobile'].includes(mode) ||
    (theme !== undefined && !THEME_NAME_RE.test(theme))
  ) {
    throw cliError(USAGE, 2);
  }
  return {
    target,
    widths,
    height: heightFlag !== undefined ? Number(heightFlag) : undefined,
    wait,
    at,
    clicks,
    full,
    strips,
    stripsNearClick,
    inspect,
    fit,
    strict,
    projectCss,
    highContrast,
    reducedMotion,
    mode,
    theme: theme !== undefined ? theme.toLowerCase() : undefined,
    contractPath,
    scenarioPath,
    overview,
    overviewPrefix,
    out,
  };
}

// Measured inside the page against the requested width: a phone viewport grows
// to fit wide content, so the layout width alone hides overflow.
const MEASURE = width => `(() => {
  const w = Math.min(${width}, document.documentElement.clientWidth);
  const out = [];
  for (const el of document.querySelectorAll('body *')) {
    const r = el.getBoundingClientRect();
    if (!r.width || r.right <= w + 1 && r.left >= -1) continue;
    let p = el.parentElement, clipped = false;
    for (; p && p !== document.body; p = p.parentElement) {
      const s = getComputedStyle(p);
      if (/(hidden|clip|auto|scroll)/.test(s.overflowX)) { const pr = p.getBoundingClientRect(); if (pr.right <= w + 1 && pr.left >= -1) { clipped = true; break; } }
    }
    if (clipped) continue;
    const id = el.closest('[data-craft-id]')?.getAttribute('data-craft-id');
    out.push(el.tagName.toLowerCase() + (el.id ? '#' + el.id : '') + (el.classList[0] ? '.' + el.classList[0] : '') + (id ? ' [' + id + ']' : '') + ' ' + Math.round(r.left) + '..' + Math.round(r.right));
    if (out.length >= 6) break;
  }
  const internalScrollRegions = [...document.querySelectorAll('body,body *')].filter(el => {
    const r=el.getBoundingClientRect(),s=getComputedStyle(el);
    return r.width>0 && r.height>0 && s.visibility!=='hidden' &&
      (/^(auto|scroll)$/.test(s.overflowY) && el.scrollHeight>el.clientHeight+1 || /^(auto|scroll)$/.test(s.overflowX) && el.scrollWidth>el.clientWidth+1);
  }).length;
  return JSON.stringify({ internalScrollRegions, innerWidth, viewport: w, page: document.documentElement.scrollHeight, scrollWidth: document.documentElement.scrollWidth, overflow: out });
})()`;

const SCROLL_EXPR = at => `(() => {
  const at = ${JSON.stringify(at)};
  const el = /^\\d+$/.test(at) ? null : document.querySelector(at);
  if (!el && !/^\\d+$/.test(at)) return 'no element matches ' + at;
  window.scrollTo({ top: el ? el.getBoundingClientRect().top + scrollY : Number(at), behavior: 'instant' });
  return '';
})()`;

const CLICK_REGION_EXPR = selector => `(() => {
  const el = document.querySelector(${JSON.stringify(selector)});
  if (!el) return null;
  const isVisible = node => {
    if (!node || !node.getClientRects || !node.getClientRects().length) return false;
    const st = getComputedStyle(node);
    return st.display !== 'none' && st.visibility !== 'hidden' && Number(st.opacity) !== 0;
  };
  let minY = Infinity, maxY = -Infinity;
  const include = node => {
    if (!isVisible(node)) return false;
    const r = node.getBoundingClientRect();
    if (r.height <= 0 || r.width <= 0) return false;
    const top = r.top + window.scrollY;
    const bottom = r.bottom + window.scrollY;
    if (top < minY) minY = top;
    if (bottom > maxY) maxY = bottom;
    return true;
  };
  include(el);
  let panelIncluded = false;
  const ctrlIds = (el.getAttribute('aria-controls') || '').trim().split(/\\s+/).filter(Boolean);
  for (const id of ctrlIds) {
    const panel = document.getElementById(id);
    if (panel && include(panel)) panelIncluded = true;
  }
  if (!panelIncluded) {
    const tablist = el.closest('[role="tablist"], .tabs, [data-tabs]');
    if (tablist) {
      include(tablist);
      const scopes = [tablist.parentElement, el.closest('section, article, main > div')].filter(Boolean);
      for (const scope of scopes) {
        for (const p of scope.querySelectorAll('[role="tabpanel"]')) {
          if (include(p)) panelIncluded = true;
        }
        if (panelIncluded) break;
      }
    }
  }
  if (!panelIncluded) {
    const container = el.closest('section, article, main > div');
    if (container && isVisible(container)) {
      const cr = container.getBoundingClientRect();
      const docH = Math.max(document.documentElement.scrollHeight, 1);
      if (cr.height > 0 && cr.height <= Math.max(innerHeight * 3, docH * 0.6)) {
        include(container);
      }
    }
  }
  if (!Number.isFinite(minY) || !Number.isFinite(maxY) || maxY <= minY) return null;
  return { minY, maxY };
})()`;

const FINISH_FINITE_ANIMATIONS = `new Promise(ok => requestAnimationFrame(() => {
  for (const a of document.getAnimations?.() ?? []) {
    const end = a.effect?.getComputedTiming?.().endTime;
    if (Number.isFinite(end)) {
      try { a.finish(); } catch {}
    }
  }
  requestAnimationFrame(ok);
}))`;

// After a click or a #fragment, wait for the transitions and animations it started (finite
// ones only, at most 3 s), so the shot shows the state and not the motion.
const SETTLE = `new Promise(ok => requestAnimationFrame(() => requestAnimationFrame(ok))).then(() => Promise.race([
  Promise.all(document.getAnimations().filter(a => Number.isFinite(a.effect?.getComputedTiming().endTime)).map(a => a.finished.catch(() => null))),
  new Promise(ok => setTimeout(ok, 3000)),
])).then(() => new Promise(ok => setTimeout(ok, 100)))`;

// Resizing the viewport to the page height changes vh layouts and triggers lazy
// images after measurement. Visit the page at the requested viewport instead,
// let those images settle, then measure and capture without resizing.
const PREPARE_FULL = `(async () => {
  const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
  const step = Math.max(200, Math.floor(innerHeight * 0.8));
  for (let y = 0; y < Math.min(document.documentElement.scrollHeight, ${MAX_CAPTURE_HEIGHT}); y += step) {
    window.scrollTo({ top: y, behavior: 'instant' });
    await pause(100);
  }
  await Promise.race([
    Promise.all([...document.images].map(img => img.decode().catch(() => {}))),
    pause(5000),
  ]);
  window.scrollTo({ top: 0, behavior: 'instant' });
  await pause(100);
  return [...document.images].filter(img => !img.complete || !img.naturalWidth).length;
})()`;

const HOVER_CONTRAST_FN = `function() {
  const r = this.getBoundingClientRect();
  const st = getComputedStyle(this);
  if (r.width <= 0 || r.height <= 0 || st.visibility === 'hidden' || st.display === 'none') return null;
  if (!this.innerText || !this.innerText.trim()) return null;
  if (st.backgroundImage !== 'none' || st.mixBlendMode !== 'normal' || st.filter !== 'none') return null;
  const parse = c => {
    if (!c || c === 'transparent' || c === 'rgba(0, 0, 0, 0)') return [0, 0, 0, 0];
    const m = c.match(/rgba?\\((\\d+(?:\\.\\d+)?),\\s*(\\d+(?:\\.\\d+)?),\\s*(\\d+(?:\\.\\d+)?)(?:,\\s*([\\d.]+))?\\)/);
    if (m) return [+m[1], +m[2], +m[3], m[4] === undefined ? 1 : +m[4]];
    const cv = window.__craftColorCanvas || (window.__craftColorCanvas = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }));
    const ctx = cv.getContext('2d', { willReadFrequently: true });
    ctx.clearRect(0, 0, 1, 1); ctx.fillStyle = c; ctx.fillRect(0, 0, 1, 1);
    const d = ctx.getImageData(0, 0, 1, 1).data;
    return [d[0], d[1], d[2], d[3] / 255];
  };
  const over = (fg, bg) => {
    const a = fg[3];
    return [fg[0] * a + bg[0] * (1 - a), fg[1] * a + bg[1] * (1 - a), fg[2] * a + bg[2] * (1 - a), 1];
  };
  const isVis = node => {
    if (!node.getClientRects().length) return false;
    for (let p = node; p; p = p.parentElement) {
      const ps = getComputedStyle(p);
      if (ps.visibility === 'hidden' || ps.visibility === 'collapse' || Number(ps.opacity) === 0 || ps.contentVisibility === 'hidden') return false;
    }
    return true;
  };
  const ancestorNodes = [];
  for (let p = this.parentElement; p; p = p.parentElement) {
    const ps = getComputedStyle(p);
    if (ps.backgroundImage !== 'none' || ps.mixBlendMode !== 'normal' || ps.filter !== 'none') return null;
    ancestorNodes.unshift(p);
  }
  const elOpRaw = parseFloat(st.opacity);
  const elOp = Number.isNaN(elOpRaw) ? 1 : Math.max(0, Math.min(1, elOpRaw));
  const bg = parse(st.backgroundColor);
  const fg = parse(st.color);
  if (!bg || !fg) return null;

  const ancestorBgs = ancestorNodes.map(p => {
    const ps = getComputedStyle(p);
    const pOp = parseFloat(ps.opacity);
    const op = Number.isNaN(pOp) ? 1 : Math.max(0, Math.min(1, pOp));
    const pCol = parse(ps.backgroundColor);
    return [pCol[0], pCol[1], pCol[2], pCol[3] * op];
  });
  let opaqueAncestorIdx = -1;
  for (let i = ancestorBgs.length - 1; i >= 0; i--) {
    if (ancestorBgs[i][3] >= 0.99) { opaqueAncestorIdx = i; break; }
  }

  let solidUnderByLca = null;
  if (bg[3] * elOp < 0.99) {
    const MEDIA_TAG = /^(?:img|picture|video|canvas|svg)$/;
    const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    const ancIndex = new Map(ancestorNodes.map((n, idx) => [n, idx]));
    const findLcaIdx = node => {
      for (let p = node.parentElement; p; p = p.parentElement) {
        const idx = ancIndex.get(p);
        if (idx !== undefined) return idx;
      }
      return -1;
    };
    const paintRankUnder = (node, lca) => {
      const path = [];
      for (let p = node; p && p !== lca; p = p.parentElement) path.unshift(p);
      for (const p of path) {
        const ps = getComputedStyle(p);
        const z = parseInt(ps.zIndex, 10);
        if (!Number.isNaN(z)) return { layer: z < 0 ? -1 : 1, z };
        if (ps.position !== 'static') return { layer: 1, z: 0 };
      }
      return { layer: 0, z: 0 };
    };
    const comparePaintOrder = (a, b, lca) => {
      const ra = paintRankUnder(a, lca), rb = paintRankUnder(b, lca);
      if (ra.layer !== rb.layer) return ra.layer - rb.layer;
      if (ra.z !== rb.z) return ra.z - rb.z;
      const pos = a.compareDocumentPosition(b);
      if (pos & Node.DOCUMENT_POSITION_FOLLOWING) return -1;
      if (pos & Node.DOCUMENT_POSITION_PRECEDING) return 1;
      return 0;
    };
    const underLayers = [];
    const seenLayers = new Set();
    if (cx >= 0 && cy >= 0 && cx < innerWidth && cy < innerHeight) {
      const hitStack = document.elementsFromPoint(cx, cy);
      let elHitIdx = hitStack.indexOf(this);
      if (elHitIdx < 0) elHitIdx = hitStack.findIndex(h => this.contains(h));
      if (elHitIdx >= 0) {
        for (let h = elHitIdx + 1; h < hitStack.length; h++) {
          const layer = hitStack[h];
          if (ancIndex.has(layer) || this.contains(layer) || layer.contains(this) || !isVis(layer)) continue;
          const lcaIdx = findLcaIdx(layer);
          if (lcaIdx < 0 || opaqueAncestorIdx > lcaIdx) continue;
          seenLayers.add(layer);
          const ls = getComputedStyle(layer);
          const isMedia = MEDIA_TAG.test(layer.localName);
          const hasComplexPaint = ls.backgroundImage !== 'none' || ls.mixBlendMode !== 'normal' || ls.filter !== 'none';
          const rawBg = parse(ls.backgroundColor);
          const op = parseFloat(ls.opacity);
          const effAlpha = rawBg[3] * (Number.isNaN(op) ? 1 : Math.max(0, Math.min(1, op)));
          if (!isMedia && !hasComplexPaint && effAlpha <= 0) continue;
          underLayers.push({ node: layer, lcaIdx, lca: ancestorNodes[lcaIdx], isComplex: isMedia || hasComplexPaint, bg: [rawBg[0], rawBg[1], rawBg[2], effAlpha], hitRank: h });
        }
      }
    }
    const visibleLayerRect = (node, stopAt) => {
      const nr = node.getBoundingClientRect();
      let left = nr.left, top = nr.top, right = nr.right, bottom = nr.bottom;
      const pos = getComputedStyle(node).position;
      if (pos === 'fixed') return { left, top, right, bottom, width: Math.max(0, right - left), height: Math.max(0, bottom - top) };
      let clippingActive = pos !== 'absolute';
      for (let p = node.parentElement; p && p !== stopAt && p !== document.documentElement; p = p.parentElement) {
        const ps = getComputedStyle(p);
        if (!clippingActive) {
          if (ps.position !== 'static' || ps.transform !== 'none' || ps.filter !== 'none' || /^(?:layout|paint|strict|content)$/.test(ps.contain)) {
            clippingActive = true;
          } else {
            continue;
          }
        }
        const clipX = /^(?:hidden|clip|scroll|auto)$/.test(ps.overflowX);
        const clipY = /^(?:hidden|clip|scroll|auto)$/.test(ps.overflowY);
        if (clipX || clipY) {
          const pr = p.getBoundingClientRect();
          if (clipX) { left = Math.max(left, pr.left); right = Math.min(right, pr.right); }
          if (clipY) { top = Math.max(top, pr.top); bottom = Math.min(bottom, pr.bottom); }
        }
      }
      return { left, top, right, bottom, width: Math.max(0, right - left), height: Math.max(0, bottom - top) };
    };
    const scope = (opaqueAncestorIdx >= 0 && ancestorNodes[opaqueAncestorIdx] !== document.documentElement) ? ancestorNodes[opaqueAncestorIdx] : document.body;
    for (const layer of scope.querySelectorAll('*')) {
      if (seenLayers.has(layer) || layer === this || ancIndex.has(layer) || this.contains(layer) || layer.contains(this) || !isVis(layer)) continue;
      const lr = visibleLayerRect(layer, scope);
      if (lr.width <= 0 || lr.height <= 0 || cx < lr.left || cx > lr.right || cy < lr.top || cy > lr.bottom) continue;
      const lcaIdx = findLcaIdx(layer);
      if (lcaIdx < 0 || opaqueAncestorIdx > lcaIdx) continue;
      const lca = ancestorNodes[lcaIdx];
      if (comparePaintOrder(layer, this, lca) >= 0) continue;
      const ls = getComputedStyle(layer);
      const isMedia = MEDIA_TAG.test(layer.localName);
      const hasComplexPaint = ls.backgroundImage !== 'none' || ls.mixBlendMode !== 'normal' || ls.filter !== 'none';
      const rawBg = parse(ls.backgroundColor);
      const op = parseFloat(ls.opacity);
      const effAlpha = rawBg[3] * (Number.isNaN(op) ? 1 : Math.max(0, Math.min(1, op)));
      if (!isMedia && !hasComplexPaint && effAlpha <= 0) continue;
      seenLayers.add(layer);
      underLayers.push({ node: layer, lcaIdx, lca, isComplex: isMedia || hasComplexPaint, bg: [rawBg[0], rawBg[1], rawBg[2], effAlpha], hitRank: null });
    }
    if (underLayers.length) {
      underLayers.sort((a, b) => {
        if (a.lcaIdx !== b.lcaIdx) return b.lcaIdx - a.lcaIdx;
        if (a.hitRank !== null && b.hitRank !== null) return a.hitRank - b.hitRank;
        return comparePaintOrder(b.node, a.node, a.lca);
      });
      const visibleUnder = [];
      for (const layer of underLayers) {
        if (layer.isComplex) return null;
        visibleUnder.push(layer);
        if (layer.bg[3] >= 0.99) break;
      }
      solidUnderByLca = new Map();
      for (let i = visibleUnder.length - 1; i >= 0; i--) {
        const layer = visibleUnder[i];
        const bucket = solidUnderByLca.get(layer.lcaIdx) ?? [];
        bucket.push(layer.bg);
        solidUnderByLca.set(layer.lcaIdx, bucket);
      }
    }
  }

  let parentBg = [255, 255, 255, 1];
  for (let i = 0; i < ancestorBgs.length; i++) {
    parentBg = over(ancestorBgs[i], parentBg);
    if (solidUnderByLca?.has(i)) {
      for (const ubg of solidUnderByLca.get(i)) parentBg = over(ubg, parentBg);
    }
  }
  // Exact CSS Porter-Duff compositing: element bg & fg inside group, then group opacity over real parentBg.
  const effBg = over([bg[0], bg[1], bg[2], bg[3] * elOp], parentBg);
  const aOut = fg[3] + bg[3] * (1 - fg[3]);
  const grpRgb = aOut > 0
    ? [
        (fg[0] * fg[3] + bg[0] * bg[3] * (1 - fg[3])) / aOut,
        (fg[1] * fg[3] + bg[1] * bg[3] * (1 - fg[3])) / aOut,
        (fg[2] * fg[3] + bg[2] * bg[3] * (1 - fg[3])) / aOut,
      ]
    : [0, 0, 0];
  const effFg = over([grpRgb[0], grpRgb[1], grpRgb[2], aOut * elOp], parentBg);
  const lum = ([R, G, B]) => [R, G, B].map(v => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }).reduce((a, b, i) => a + b * [0.2126, 0.7152, 0.0722][i], 0);
  const L1 = lum(effFg), L2 = lum(effBg);
  const ratio = (Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05);
  const selector = el => {
    if (el.id) return '#' + CSS.escape(el.id);
    const parts = [];
    for (let p = el; p && p.nodeType === 1; p = p.parentElement) {
      const tag = p.localName;
      const sibs = p.parentElement ? [...p.parentElement.children].filter(e => e.localName === tag) : [p];
      parts.unshift(tag + (sibs.length > 1 ? ':nth-of-type(' + (sibs.indexOf(p) + 1) + ')' : ''));
      if (p === document.body) break;
    }
    return parts.join(' > ');
  };
  return { ratio, opacity: elOp, sel: selector(this), craftId: this.getAttribute('data-craft-id') || null };
}`;

async function checkHoverContrast(s) {
  const findings = [];
  let injected = false;
  try {
    await s('DOM.enable');
    await s('CSS.enable');
    await s('Runtime.evaluate', {
      expression: `(() => {
        if (document.querySelector('style[data-craft-no-transition]')) return;
        const st = document.createElement('style');
        st.setAttribute('data-craft-no-transition', '1');
        st.textContent = '*,*::before,*::after{transition:none!important;animation:none!important}';
        (document.head || document.documentElement).appendChild(st);
      })()`,
    });
    injected = true;
    const { root: docRoot } = await s('DOM.getDocument', { depth: 0 });
    // Prioritize buttons/role=button before links so long nav bars do not starve action buttons; test up to 24 total (including outlined/ghost/text controls).
    const { nodeIds: btnIds } = await s('DOM.querySelectorAll', { nodeId: docRoot.nodeId, selector: 'button, [role="button"]' });
    const { nodeIds: linkIds } = await s('DOM.querySelectorAll', { nodeId: docRoot.nodeId, selector: 'a[href]' });
    const seenNodes = new Set();
    const candidateIds = [];
    for (const id of [...btnIds, ...linkIds]) {
      if (!seenNodes.has(id)) { seenNodes.add(id); candidateIds.push(id); }
    }
    let tested = 0;
    for (const nodeId of candidateIds) {
      if (tested >= 24) break;
      const { object } = await s('DOM.resolveNode', { nodeId });
      if (!object?.objectId) continue;
      const rest = await s('Runtime.callFunctionOn', {
        objectId: object.objectId,
        functionDeclaration: HOVER_CONTRAST_FN,
        returnByValue: true,
      });
      const base = rest.result?.value;
      if (!base || base.opacity === 0) continue;
      tested++;
      if (base.ratio < 4.5) continue;
      try {
        await s('CSS.forcePseudoState', { nodeId, forcedPseudoClasses: ['hover'] });
        const hov = await s('Runtime.callFunctionOn', {
          objectId: object.objectId,
          functionDeclaration: HOVER_CONTRAST_FN,
          returnByValue: true,
        });
        const hovered = hov.result?.value;
        const hoverRatio = hovered?.ratio;
        if (typeof hoverRatio === 'number' && hoverRatio < 3.0) {
          findings.push({
            code: 'hover-contrast-loss',
            severity: 'review',
            selector: base.sel,
            craftId: base.craftId,
            message: `Contrast drops from ${base.ratio.toFixed(2)} to ${hoverRatio.toFixed(2)} on :hover.`,
            evidence: { baseRatio: Math.round(base.ratio * 100) / 100, hoverRatio: Math.round(hoverRatio * 100) / 100, hoverOpacity: hovered.opacity },
          });
        }
      } finally {
        await s('CSS.forcePseudoState', { nodeId, forcedPseudoClasses: [] }).catch(() => {});
      }
    }
  } catch {} finally {
    if (injected) {
      await s('Runtime.evaluate', {
        expression: `new Promise(ok => {
          void document.documentElement.offsetHeight;
          document.querySelectorAll('style[data-craft-no-transition]').forEach(el => el.remove());
          requestAnimationFrame(() => ok(true));
        })`,
        awaitPromise: true,
      }).catch(() => {});
    }
  }
  return findings;
}

function escapeHtmlText(text) {
  return String(text ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

// Render a compact overview contact sheet (<= 1440px wide) from captured strips
// using an already-running headless Chromium instance (no external npm deps).
export async function renderOverviewSheet(cdpOrOptions, strips, meta = {}, outPath) {
  if (!outPath) throw cliError('renderOverviewSheet requires outPath', 2);
  const resolvedOut = resolve(outPath);
  const rawItems = Array.isArray(strips) ? strips.filter(st => st?.screenshot && existsSync(st.screenshot)) : [];
  const items = rawItems.length
    ? rawItems
    : (meta?.fallbackScreenshot && existsSync(meta.fallbackScreenshot)
      ? [{ index: 1, y: 0, width: meta.width || 1440, height: meta.height || meta.documentHeight || 900, screenshot: meta.fallbackScreenshot }]
      : []);
  if (!items.length) throw cliError('renderOverviewSheet: no existing strip screenshots provided', 2);

  const pageWidth = Number(meta?.width) || items[0].width || 1440;
  const docHeight = Number(meta?.documentHeight) || items.reduce((m, s) => Math.max(m, (s.y || 0) + (s.height || 0)), 0) || items[0].height || 900;
  const isNarrowMobile = !meta?.columns && pageWidth <= 500;
  const cols = Number.isInteger(meta?.columns) && meta.columns >= 1
    ? meta.columns
    : isNarrowMobile
      ? (items.length <= 1 ? 1 : items.length === 2 ? 2 : items.length === 3 ? 3 : items.length === 4 ? 4 : items.length === 5 ? 5 : items.length <= 8 ? 4 : 5)
      : (items.length === 1 ? 1 : items.length === 2 ? 2 : 3);
  const sheetWidth = isNarrowMobile
    ? (cols === 1 ? 520 : cols === 2 ? 920 : cols === 3 ? 1280 : 1440)
    : (cols === 1 ? 1000 : cols === 2 ? 1320 : 1440);
  const gridGap = cols >= 4 ? 14 : 18;
  const sourceLabel = meta?.sourceName ? escapeHtmlText(meta.sourceName) : 'page';
  const headerTitle = meta?.title ? escapeHtmlText(meta.title) : `OVERVIEW · ${sourceLabel}`;
  const statsLabel = meta?.statsLabel
    ? escapeHtmlText(meta.statsLabel)
    : `${pageWidth} × ${Math.round(docHeight)} px · ${items.length} strip${items.length === 1 ? '' : 's'}`;
  const cardsHtml = items.map((st, i) => {
    const idx = st.index ?? (i + 1);
    const y = Math.round(st.y ?? 0);
    const h = st.height ? Math.round(st.height) : null;
    const rangeTxt = st.meta ? escapeHtmlText(st.meta) : (h ? `y=${y}..${y + h}` : `y=${y}`);
    const tagTxt = st.label ? escapeHtmlText(st.label) : `S${idx}`;
    const srcUrl = pathToFileURL(resolve(st.screenshot)).href;
    return `<figure class="tile"><figcaption><span class="tag">${tagTxt}</span><span class="meta">(${rangeTxt})</span></figcaption><div class="frame"><img src="${escapeHtmlText(srcUrl)}" alt="${tagTxt}"></div></figure>`;
  }).join('\n');

  const sheetHtml = `<!doctype html><html lang="en"><head><meta charset="utf-8"><style>
    *{box-sizing:border-box}
    html,body{margin:0;padding:0;background:#18181b;color:#f4f4f5;font:13px/1.4 ui-monospace,SFMono-Regular,Menlo,Monaco,Consolas,monospace}
    .sheet{width:${sheetWidth}px;padding:20px 24px 24px;background:#18181b}
    .hdr{display:flex;justify-content:space-between;align-items:baseline;gap:16px;padding-bottom:14px;margin-bottom:16px;border-bottom:1px solid rgba(255,255,255,.14)}
    .title{font-weight:700;font-size:14px;letter-spacing:.03em;color:#fafafa}
    .stats{font-size:12px;color:#a1a1aa}
    .grid{display:grid;grid-template-columns:repeat(${cols},minmax(0,1fr));gap:${gridGap}px;align-items:start}
    .tile{margin:0;background:#27272a;border:1px solid rgba(255,255,255,.14);border-radius:6px;overflow:hidden}
    figcaption{display:flex;justify-content:space-between;align-items:center;padding:7px 10px;background:#202024;border-bottom:1px solid rgba(255,255,255,.1);font-size:12px}
    .tag{font-weight:700;color:#fafafa}
    .meta{color:#a1a1aa}
    .frame{background:#09090b;line-height:0}
    img{display:block;width:100%;height:auto}
  </style></head><body><main class="sheet">
    <header class="hdr">
      <div class="title">${headerTitle}</div>
      <div class="stats">${statsLabel}</div>
    </header>
    <section class="grid">${cardsHtml}</section>
  </main></body></html>`;

  mkdirSync(dirname(resolvedOut), { recursive: true });
  const tmpHtml = join(dirname(resolvedOut), `.craft-overview-${randomUUID()}.html`);
  writeFileSync(tmpHtml, sheetHtml);

  let browser = null;
  let ownsBrowser = false;
  let page = null;
  let send = null;
  if (typeof cdpOrOptions === 'function') {
    send = cdpOrOptions;
  } else if (cdpOrOptions && typeof cdpOrOptions.openPage === 'function') {
    browser = cdpOrOptions;
  } else if (cdpOrOptions && typeof cdpOrOptions.send === 'function') {
    send = cdpOrOptions.send;
  } else {
    if (!findBrowser()) throw cliError('no Chrome, Chromium, Edge or Brave found; set CHROME_PATH', 3);
    browser = await launchBrowser({ prefix: 'craft-design-overview-' });
    ownsBrowser = true;
  }

  try {
    if (browser) {
      page = await browser.openPage();
      send = page.send;
    }
    await send('Page.enable');
    await send('Emulation.setDeviceMetricsOverride', { width: sheetWidth, height: 900, deviceScaleFactor: 1, mobile: false });
    const loaded = page ? page.once('Page.loadEventFired', 15000) : null;
    const nav = await send('Page.navigate', { url: pathToFileURL(tmpHtml).href });
    if (nav?.errorText) throw new Error(nav.errorText);
    if (loaded) await loaded.catch(() => {});
    const measuredH = (await send('Runtime.evaluate', {
      expression: `(async () => {
        await Promise.race([
          Promise.all([...document.images].map(img => img.decode().catch(() => {}))),
          new Promise(r => setTimeout(r, 5000)),
        ]);
        return Math.ceil(document.querySelector('.sheet')?.getBoundingClientRect().height || document.documentElement.scrollHeight || 900);
      })()`,
      awaitPromise: true,
      returnByValue: true,
    })).result?.value ?? 900;
    const captureHeight = Math.max(120, Math.min(Number(measuredH) || 900, MAX_CAPTURE_HEIGHT));
    const { data } = await send('Page.captureScreenshot', {
      format: 'png',
      clip: { x: 0, y: 0, width: sheetWidth, height: captureHeight, scale: 1 },
      captureBeyondViewport: true,
    });
    const pngBuf = Buffer.from(data, 'base64');
    writeFileSync(resolvedOut, pngBuf);
    return {
      path: resolvedOut,
      width: sheetWidth,
      height: captureHeight,
      columns: cols,
      stripsCount: items.length,
      sha256: sha256(pngBuf),
    };
  } finally {
    try { unlinkSync(tmpHtml); } catch {}
    if (page) await page.close().catch(() => {});
    if (ownsBrowser && browser) await browser.close().catch(() => {});
  }
}

export async function runShot(rawOpts, sharedBrowser = null) {
  if (rawOpts?.overviewSheet) {
    const spec = JSON.parse(readFileSync(resolve(rawOpts.overviewSheet), 'utf8'));
    const info = await renderOverviewSheet(sharedBrowser, spec.tiles ?? [], spec.meta ?? {}, rawOpts.out);
    const log = rawOpts.logger?.log ?? ((...a) => console.log(...a));
    log(`overview: ${info.path}`);
    return { exitCode: 0, inspectionFailed: false, frames: [], overview: info };
  }
  const opts = {
    widths: [1440],
    height: undefined,
    wait: 1500,
    at: '',
    clicks: [],
    full: false,
    strips: false,
    stripsNearClick: false,
    inspect: false,
    fit: false,
    strict: false,
    projectCss: false,
    highContrast: false,
    reducedMotion: false,
    mode: 'auto',
    theme: undefined,
    contractPath: undefined,
    scenarioPath: undefined,
    overview: undefined,
    overviewPrefix: undefined,
    skipHoverContrast: false,
    skipTabKeyboard: false,
    skipReducedMotion: false,
    out: undefined,
    logger: null,
    ...rawOpts,
  };
  const log = opts.logger?.log ?? ((...a) => console.log(...a));
  const logErr = opts.logger?.error ?? ((...a) => console.error(...a));
  const { target, widths, height: heightFlag, wait, at, clicks, full, strips: stripsFlag, stripsNearClick, inspect, fit, strict, projectCss, highContrast, reducedMotion, mode, theme, contractPath, scenarioPath, overview, overviewPrefix, skipHoverContrast, skipTabKeyboard, skipReducedMotion, out: outFlag } = opts;

  let contract = null, contractBytes;
  try {
    if (contractPath) { contractBytes = readFileSync(contractPath); contract = validateContract(JSON.parse(contractBytes.toString('utf8'))); }
  } catch (error) { throw cliError(`invalid contract: ${error.message}`, 2); }
  let scenario = null, scenarioBytes;
  try {
    if (scenarioPath) { scenarioBytes = readFileSync(scenarioPath); scenario = validateScenario(JSON.parse(scenarioBytes.toString('utf8'))); }
  } catch (error) { throw cliError(`invalid scenario: ${error.message}`, 2); }

  const isUrl = /^[a-z][a-z\d+.-]*:\/\//i.test(target);
  const [, file, suffix = ''] = isUrl ? [null, target, ''] : target.match(/^([^?#]*)(.*)$/);
  let sourceFile;
  try { sourceFile = !isUrl ? resolve(file) : new URL(target).protocol === 'file:' ? fileURLToPath(target) : null; }
  catch (error) { throw cliError(`invalid source: ${error.message}`, 2); }
  if (sourceFile && !existsSync(sourceFile)) throw cliError(`not found: ${sourceFile}`, 2);
  // The preview's /view/ page is a shell around an iframe; shoot the artifact itself.
  const url = isUrl ? target.replace(/^(http:\/\/(?:127\.0\.0\.1|localhost):\d+)\/view\//, '$1/raw/') : pathToFileURL(resolve(file)).href + suffix;

  const shotDir = join(tmpdir(), 'craft-design-shots');
  const stem = isUrl ? new URL(target).pathname.split('/').filter(Boolean).slice(-2).join('-').replace(/\.[^.]+$/, '') || 'page'
    : resolve(file).split(/[\\/]/).slice(-2).join('-').replace(/\.[^.]+$/, '');
  const outPath = (width, height) => {
    if (outFlag) return resolve(widths.length > 1 ? outFlag.replace(/(\.png)?$/i, `-${width}.png`) : outFlag);
    mkdirSync(shotDir, { recursive: true });
    const where = (clicks.length || suffix ? '-state' : '') + (full ? '-full' : at ? `-at-${String(at).replace(/[^\w-]+/g, '')}` : '');
    return join(shotDir, `${stem}-${width}x${height}${where}-${Date.now()}.png`);
  };

  // A report named like its contract would otherwise destroy the expectations.
  // Also refuse aliases/hardlinks to either input, before launching the browser.
  if (outFlag || overview || overviewPrefix) {
    const inputs = [...(sourceFile ? [sourceFile] : []), ...(contractPath ? [contractPath] : []), ...(scenarioPath ? [scenarioPath] : [])];
    const sameFile = (a, b) => {
      if (resolve(a) === resolve(b)) return true;
      if (!existsSync(a) || !existsSync(b)) return false;
      const x = statSync(a), y = statSync(b);
      return x.dev === y.dev && x.ino === y.ino;
    };
    if (overview) {
      const ovResolved = resolve(overview);
      if (inputs.some(input => sameFile(ovResolved, input))) {
        throw cliError(`output would overwrite an input: ${ovResolved}`, 2);
      }
    }
    if (overviewPrefix) {
      for (const width of widths) {
        const ovResolved = resolve(`${overviewPrefix}-${width}.png`);
        if (inputs.some(input => sameFile(ovResolved, input))) {
          throw cliError(`output would overwrite an input: ${ovResolved}`, 2);
        }
      }
    }
    if (outFlag) {
      for (const width of widths) {
        const out = outPath(width, 0);
        for (const result of [out, ...(inspect || scenario ? [out.replace(/\.png$/i, '') + '.json'] : [])]) {
          if (inputs.some(input => sameFile(result, input))) {
            throw cliError(`output would overwrite an input: ${result}`, 2);
          }
        }
      }
    }
  }

  let browser = sharedBrowser;
  let ownsBrowser = false;
  if (!browser) {
    if (!findBrowser()) throw cliError('no Chrome, Chromium, Edge or Brave found; set CHROME_PATH or review statically', 3);
    if (typeof WebSocket !== 'function') throw cliError('Node 22 or newer is required (global WebSocket)', 3);
    browser = await launchBrowser({ prefix: 'craft-design-chrome-' });
    ownsBrowser = true;
  }

  // Dynamic timeout scaled to viewport count, capture depth, strips, waits and contracts.
  const perWidthMs = 45000 + wait + (full ? 35000 : 0) + ((stripsFlag || stripsNearClick || inspect) ? 20000 : 0)
    + clicks.length * 5000 + (contract?.timeoutMs ?? 0) + (scenario?.timeoutMs ?? 0);
  const totalTimeoutMs = Math.min(600000, Math.max(60000, widths.length * perWidthMs));

  let inspectionFailed = false;
  const frameResults = [];

  async function shootWidth(width) {
    const mobile = mode === 'mobile' || (mode === 'auto' && width < 600);
    const height = Number(heightFlag ?? (mobile ? 844 : 900));
    const page = await browser.openPage();
    const s = page.send;
    const metricsFor = h => ({ width, height: h, deviceScaleFactor: 1, mobile, screenWidth: width, screenHeight: height });
    const runtime = { errors: [], truncated: false };
    const requests = new Map();
    const networkFailures = [];
    try {
      if (inspect) {
        page.on(msg => {
          let entry;
          if (msg.method === 'Runtime.exceptionThrown') {
            const e = msg.params.exceptionDetails;
            entry = { kind: 'exception', message: e.exception?.description ?? e.text, url: e.url ?? null, line: e.lineNumber ?? null };
          } else if (msg.method === 'Runtime.consoleAPICalled' && ['error', 'assert'].includes(msg.params.type)) {
            entry = { kind: 'console', message: msg.params.args.map(a => a.value ?? a.description ?? '').join(' ') };
          } else if (msg.method === 'Network.requestWillBeSent') {
            requests.set(msg.params.requestId, { url: msg.params.request?.url ?? '', type: msg.params.type ?? '' });
          } else if (msg.method === 'Network.responseReceived') {
            const resp = msg.params.response ?? {};
            const status = Number(resp.status ?? 0);
            const reqType = msg.params.type ?? requests.get(msg.params.requestId)?.type ?? '';
            const reqUrl = resp.url ?? requests.get(msg.params.requestId)?.url ?? '';
            if (status >= 400 && reqUrl && (reqType === 'Font' || reqType === 'Stylesheet' || /fonts\.googleapis\.com|\.(?:woff2?|ttf|otf|eot)(?:$|\?)/i.test(reqUrl))) {
              networkFailures.push({ url: reqUrl, type: reqType || 'Stylesheet', status, errorText: `HTTP ${status}` });
            }
          } else if (msg.method === 'Network.loadingFailed') {
            const req = requests.get(msg.params.requestId) ?? {};
            const reqUrl = req.url ?? '';
            const errorText = String(msg.params.errorText ?? '');
            const reqType = msg.params.type ?? req.type ?? '';
            if (reqUrl && errorText) networkFailures.push({ url: reqUrl, type: reqType, errorText });
          }
          if (entry) {
            entry.message = String(entry.message).slice(0, 2000);
            if (runtime.errors.length < 100) runtime.errors.push(entry); else runtime.truncated = true;
          }
        });
        await s('Runtime.enable');
        await s('Network.enable');
      }
      await s('Page.enable');
      const effectiveHighContrast = Boolean(highContrast || theme === 'high-contrast');
      const mediaFeatures = [];
      if (effectiveHighContrast) mediaFeatures.push({ name: 'prefers-contrast', value: 'more' });
      if (reducedMotion) mediaFeatures.push({ name: 'prefers-reduced-motion', value: 'reduce' });
      if (mediaFeatures.length) {
        await s('Emulation.setEmulatedMedia', { features: mediaFeatures });
      }
      await s('Emulation.setDeviceMetricsOverride', metricsFor(height));
      if (mobile) await s('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
      const loaded = page.once('Page.loadEventFired', 20000);
      const nav = await s('Page.navigate', { url });
      if (nav.errorText) throw new Error(`${nav.errorText} (${url})`);
      await loaded.catch(() => {});
      await s('Runtime.evaluate', { expression: 'document.fonts ? Promise.race([document.fonts.ready, new Promise(r => setTimeout(r, 5000))]).then(() => true) : true', awaitPromise: true });
      await s('Runtime.evaluate', { expression: FINISH_FINITE_ANIMATIONS, awaitPromise: true });

      let themeSwitch = null, themeToggleSelector = null;
      if (theme) {
        const currentTheme = ((await s('Runtime.evaluate', { expression: `document.documentElement.getAttribute('data-theme')`, returnByValue: true })).result.value || '').trim().toLowerCase();
        const clickVisibleToggle = async (tier1, tier2) => {
          const togglePrep = (await s('Runtime.evaluate', {
            expression: `(async () => {
              const visible = el => {
                const st = getComputedStyle(el);
                return Boolean(el.getClientRects().length) && st.visibility !== 'hidden' && st.display !== 'none' && Number(st.opacity) !== 0;
              };
              const notDialogOrSettings = el => {
                if (el.getAttribute('aria-haspopup') === 'dialog' || el.getAttribute('aria-haspopup') === 'menu') return false;
                const lbl = (el.getAttribute('aria-label') || '') + ' ' + (el.textContent || '');
                return !/(?:settings|menu|config|dialog|modal|open|настройк|меню|параметр)/i.test(lbl);
              };
              let list = ${tier1 ? `[...document.querySelectorAll(${JSON.stringify(tier1)})].filter(visible)` : '[]'};
              if (!list.length && ${Boolean(tier2)}) list = [...document.querySelectorAll(${JSON.stringify(tier2 || '')})].filter(el => visible(el) && notDialogOrSettings(el));
              if (!list.length) return { found: false };
              const el = list[0];
              const desc = el.id ? '#' + el.id : el.tagName.toLowerCase() + (el.getAttribute('aria-label') ? '[aria-label="' + el.getAttribute('aria-label') + '"]' : '');
              let safeTop = 0, safeBottom = innerHeight;
              for (const f of document.querySelectorAll('body *')) {
                const fs = getComputedStyle(f);
                if ((fs.position !== 'fixed' && fs.position !== 'sticky') || !f.getClientRects().length || fs.visibility === 'hidden' || fs.display === 'none') continue;
                if (f === el || f.contains(el) || el.contains(f)) continue;
                const fr = f.getBoundingClientRect();
                if (fr.width < innerWidth * 0.35 || fr.height <= 0 || fr.height >= innerHeight * 0.45) continue;
                if (fr.top <= 40) safeTop = Math.max(safeTop, fr.bottom + 2);
                if (fr.bottom >= innerHeight - 40) safeBottom = Math.min(safeBottom, fr.top - 2);
              }
              const r0 = el.getBoundingClientRect();
              const absTop = r0.top + scrollY;
              const maxScroll = Math.max(0, document.documentElement.scrollHeight - innerHeight);
              const safeCenter = safeTop + Math.max(0, safeBottom - safeTop) / 2;
              const targetY = Math.max(0, Math.min(maxScroll, absTop + r0.height / 2 - safeCenter));
              window.scrollTo({ top: targetY, behavior: 'instant' });
              await new Promise(ok => requestAnimationFrame(() => requestAnimationFrame(ok)));
              const r = el.getBoundingClientRect();
              const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
              if (cx < 0 || cy < 0 || cx >= innerWidth || cy >= innerHeight) return { found: true, reachable: false, selector: desc };
              const hit = document.elementFromPoint(cx, cy);
              if (!hit || (hit !== el && !el.contains(hit) && !hit.contains(el))) return { found: true, reachable: false, selector: desc };
              return { found: true, reachable: true, cx, cy, selector: desc };
            })()`,
            awaitPromise: true,
            returnByValue: true,
          })).result.value;
          const buttonFound = Boolean(togglePrep?.found);
          themeToggleSelector = togglePrep?.selector ?? null;
          if (buttonFound && togglePrep.reachable) {
            await s('Input.dispatchMouseEvent', { type: 'mouseMoved', x: togglePrep.cx, y: togglePrep.cy, button: 'none' });
            await s('Input.dispatchMouseEvent', { type: 'mousePressed', x: togglePrep.cx, y: togglePrep.cy, button: 'left', clickCount: 1 });
            await s('Input.dispatchMouseEvent', { type: 'mouseReleased', x: togglePrep.cx, y: togglePrep.cy, button: 'left', clickCount: 1 });
            await s('Runtime.evaluate', { expression: SETTLE, awaitPromise: true });
          }
          return buttonFound;
        };
        if (theme === 'dark') {
          if (currentTheme === 'dark') {
            themeSwitch = 'already-dark';
          } else {
            const THEME_TIER1 = '[data-theme-toggle], [data-set-theme="dark"], [aria-pressed][aria-label*="dark" i], [aria-pressed][aria-label*="theme" i], [aria-pressed][aria-label*="тема" i], [aria-pressed][aria-label*="тёмн" i], [aria-pressed][aria-label*="темн" i]';
            const THEME_TIER2 = 'button[aria-label*="dark" i], button[aria-label*="тёмн" i], button[aria-label*="темн" i], button[aria-label*="theme" i], button[aria-label*="тема" i]';
            const buttonFound = await clickVisibleToggle(THEME_TIER1, THEME_TIER2);
            const afterTheme = (await s('Runtime.evaluate', { expression: `document.documentElement.getAttribute('data-theme')`, returnByValue: true })).result.value;
            if (afterTheme === 'dark') {
              themeSwitch = 'clicked';
            } else {
              await s('Runtime.evaluate', { expression: `document.documentElement.setAttribute('data-theme', 'dark')` });
              await s('Runtime.evaluate', { expression: SETTLE, awaitPromise: true });
              themeSwitch = buttonFound ? 'broken-toggle-fallback' : 'attribute-fallback';
            }
            await s('Runtime.evaluate', { expression: 'window.scrollTo({ top: 0, behavior: "instant" })' });
          }
        } else if (theme === 'light' && currentTheme === 'dark') {
          const LIGHT_TIER1 = '[data-theme-toggle], [data-set-theme="light"], [aria-pressed][aria-label*="light" i], [aria-pressed][aria-label*="theme" i], [aria-pressed][aria-label*="тема" i], [aria-pressed][aria-label*="светл" i]';
          const LIGHT_TIER2 = 'button[aria-label*="light" i], button[aria-label*="светл" i], button[aria-label*="theme" i], button[aria-label*="тема" i]';
          const buttonFound = await clickVisibleToggle(LIGHT_TIER1, LIGHT_TIER2);
          const afterTheme = ((await s('Runtime.evaluate', { expression: `document.documentElement.getAttribute('data-theme')`, returnByValue: true })).result.value || '').trim().toLowerCase();
          if (afterTheme !== 'dark') {
            themeSwitch = 'clicked';
          } else {
            await s('Runtime.evaluate', { expression: `document.documentElement.setAttribute('data-theme', 'light')` });
            await s('Runtime.evaluate', { expression: SETTLE, awaitPromise: true });
            themeSwitch = buttonFound ? 'broken-toggle-fallback' : 'attribute-fallback';
          }
          await s('Runtime.evaluate', { expression: 'window.scrollTo({ top: 0, behavior: "instant" })' });
        } else if (currentTheme === theme) {
          themeSwitch = `already-${theme}`;
        } else {
          const explicitBtn = `[data-set-theme="${theme}"]`;
          const buttonFound = await clickVisibleToggle(explicitBtn, null);
          const afterTheme = ((await s('Runtime.evaluate', { expression: `document.documentElement.getAttribute('data-theme')`, returnByValue: true })).result.value || '').trim().toLowerCase();
          if (afterTheme === theme) {
            themeSwitch = 'clicked';
          } else {
            await s('Runtime.evaluate', { expression: `document.documentElement.setAttribute('data-theme', ${JSON.stringify(theme)})` });
            await s('Runtime.evaluate', { expression: SETTLE, awaitPromise: true });
            themeSwitch = buttonFound ? 'broken-toggle-fallback' : 'attribute-fallback';
          }
          if (buttonFound) await s('Runtime.evaluate', { expression: 'window.scrollTo({ top: 0, behavior: "instant" })' });
        }
      }
      if (wait > 0) await new Promise(ok => setTimeout(ok, wait));
      const appliedScenario = scenario ? await applyScenario(s, scenario) : null;
      if (scenario) {
        await s('Runtime.evaluate', { expression: SETTLE, awaitPromise: true });
        await s('Runtime.evaluate', { expression: 'document.fonts ? Promise.race([document.fonts.ready, new Promise(r => setTimeout(r, 5000))]).then(() => true) : true', awaitPromise: true });
      }
      if (suffix) await s('Runtime.evaluate', { expression: SETTLE, awaitPromise: true });
      for (const selector of clicks) {
        const prep = (await s('Runtime.evaluate', {
          expression: `(async () => {
            const el = document.querySelector(${JSON.stringify(selector)});
            if (!el) return { error: 'no element matches ' + ${JSON.stringify(selector)} };
            const st = getComputedStyle(el);
            if (!el.getClientRects().length || st.visibility === 'hidden' || st.display === 'none' || Number(st.opacity) === 0) {
              return { error: 'click target is not visible: ' + ${JSON.stringify(selector)} };
            }
            let safeTop = 0, safeBottom = innerHeight;
            for (const f of document.querySelectorAll('body *')) {
              const fs = getComputedStyle(f);
              if ((fs.position !== 'fixed' && fs.position !== 'sticky') || !f.getClientRects().length || fs.visibility === 'hidden' || fs.display === 'none') continue;
              if (f === el || f.contains(el) || el.contains(f)) continue;
              const fr = f.getBoundingClientRect();
              if (fr.width < innerWidth * 0.35 || fr.height <= 0 || fr.height >= innerHeight * 0.45) continue;
              if (fr.top <= 40) safeTop = Math.max(safeTop, fr.bottom + 2);
              if (fr.bottom >= innerHeight - 40) safeBottom = Math.min(safeBottom, fr.top - 2);
            }
            const r0 = el.getBoundingClientRect();
            const absTop = r0.top + scrollY;
            const maxScroll = Math.max(0, document.documentElement.scrollHeight - innerHeight);
            const safeCenter = safeTop + Math.max(0, safeBottom - safeTop) / 2;
            const targetY = Math.max(0, Math.min(maxScroll, absTop + r0.height / 2 - safeCenter));
            window.scrollTo({ top: targetY, behavior: 'instant' });
            await new Promise(ok => requestAnimationFrame(() => requestAnimationFrame(ok)));
            const r = el.getBoundingClientRect();
            const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
            if (cx < 0 || cy < 0 || cx >= innerWidth || cy >= innerHeight) {
              return { error: 'click target outside viewport after scroll: ' + ${JSON.stringify(selector)} };
            }
            const hit = document.elementFromPoint(cx, cy);
            if (!hit || (hit !== el && !el.contains(hit) && !hit.contains(el))) {
              const desc = hit ? (hit.tagName.toLowerCase() + (hit.id ? '#' + hit.id : hit.classList[0] ? '.' + hit.classList[0] : '')) : 'nothing';
              return { error: 'click target occluded by ' + desc };
            }
            return { cx, cy };
          })()`,
          awaitPromise: true,
          returnByValue: true,
        })).result.value;
        if (prep?.error) throw new Error(prep.error);
        await s('Input.dispatchMouseEvent', { type: 'mouseMoved', x: prep.cx, y: prep.cy, button: 'none' });
        await s('Input.dispatchMouseEvent', { type: 'mousePressed', x: prep.cx, y: prep.cy, button: 'left', clickCount: 1 });
        await s('Input.dispatchMouseEvent', { type: 'mouseReleased', x: prep.cx, y: prep.cy, button: 'left', clickCount: 1 });
        await s('Runtime.evaluate', { expression: SETTLE, awaitPromise: true });
      }
      const readiness = contract ? await waitForExpectations(s, contract) : null;
      if (full) {
        const prepared = await s('Runtime.evaluate', { expression: PREPARE_FULL, awaitPromise: true, returnByValue: true });
        if (prepared.exceptionDetails) throw new Error('could not prepare the full page');
        if (prepared.result.value) logErr(`warning: ${prepared.result.value} image(s) failed to load or were not ready within 5 s`);
      } else if (at) {
        const missing = (await s('Runtime.evaluate', { expression: SCROLL_EXPR(at), returnByValue: true })).result.value;
        if (missing) throw new Error(missing);
        await new Promise(ok => setTimeout(ok, 100));
      }
      await s('Runtime.evaluate', { expression: FINISH_FINITE_ANIMATIONS, awaitPromise: true });
      const hoverFindings = inspect && !skipHoverContrast ? await checkHoverContrast(s) : [];
      const metrics = JSON.parse((await s('Runtime.evaluate', { expression: MEASURE(width), returnByValue: true })).result.value);
      const params = { format: 'png' };
      if (full) {
        const pageH = Math.min(metrics.page, MAX_CAPTURE_HEIGHT);
        if (metrics.page > pageH) logErr(`warning: full capture limited to ${pageH}px of ${metrics.page}px`);
        params.clip = { x: 0, y: 0, width, height: pageH, scale: 1 };
        params.captureBeyondViewport = true;
      }
      const { data } = await s('Page.captureScreenshot', params);
      const out = outPath(width, height);
      const pngBuf = Buffer.from(data, 'base64');
      writeFileSync(out, pngBuf);
      const strips = [];
      const uncoveredIntervals = [];
      let stripScope = null;
      const overviewWidth = widths.includes(1440) ? 1440 : widths[0];
      const targetOverview = overviewPrefix ? `${overviewPrefix}-${width}.png` : (overview && width === overviewWidth ? overview : null);
      if (full && (stripsFlag || stripsNearClick || inspect || Boolean(targetOverview))) {
        const captureHeight = Math.min(metrics.page, MAX_CAPTURE_HEIGHT);
        if (captureHeight > height * 1.35) {
          const MAX_STRIPS = 24;
          const step = Math.max(120, height - 80);
          let yList = [0];
          while (yList[yList.length - 1] + height < captureHeight && yList.length < MAX_STRIPS) {
            const nextY = Math.min(captureHeight - height, yList[yList.length - 1] + step);
            if (nextY <= yList[yList.length - 1]) break;
            yList.push(nextY);
          }
          if (stripsNearClick && clicks.length > 0) {
            const lastClick = clicks[clicks.length - 1];
            const clickRegion = (await s('Runtime.evaluate', {
              expression: CLICK_REGION_EXPR(lastClick),
              returnByValue: true,
            })).result?.value ?? null;
            if (clickRegion && Number.isFinite(clickRegion.minY) && Number.isFinite(clickRegion.maxY) && clickRegion.maxY > clickRegion.minY) {
              const clampedMinY = Math.max(0, Math.floor(clickRegion.minY - 160));
              const clampedMaxY = Math.min(captureHeight, Math.ceil(clickRegion.maxY + 160));
              let filtered = yList.filter(y => {
                const stripH = Math.min(height, captureHeight - y);
                return y < clampedMaxY && (y + stripH) > clampedMinY;
              });
              if (!filtered.length && yList.length) {
                const mid = (clampedMinY + clampedMaxY) / 2;
                let bestY = yList[0], bestDist = Infinity;
                for (const y of yList) {
                  const stripH = Math.min(height, captureHeight - y);
                  const dist = Math.abs((y + stripH / 2) - mid);
                  if (dist < bestDist) { bestDist = dist; bestY = y; }
                }
                filtered = [bestY];
              }
              yList = filtered;
              stripScope = 'click-region';
            }
          }
          for (let idx = 0; idx < yList.length; idx++) {
            const y = yList[idx];
            const stripHeight = Math.min(height, captureHeight - y);
            const { data: stripData } = await s('Page.captureScreenshot', {
              format: 'png',
              clip: { x: 0, y, width, height: stripHeight, scale: 1 },
              captureBeyondViewport: true,
            });
            const stripPath = out.replace(/\.png$/i, `-s${idx + 1}.png`);
            const stripBuf = Buffer.from(stripData, 'base64');
            writeFileSync(stripPath, stripBuf);
            strips.push({ index: idx + 1, y, width, height: stripHeight, screenshot: stripPath, screenshotSha256: sha256(stripBuf) });
          }
          if (stripScope === 'click-region') {
            if (captureHeight < metrics.page) uncoveredIntervals.push({ from: captureHeight, to: metrics.page });
          } else {
            let coveredEnd = 0;
            for (const st of strips) {
              if (st.y > coveredEnd) uncoveredIntervals.push({ from: coveredEnd, to: st.y });
              coveredEnd = Math.max(coveredEnd, st.y + st.height);
            }
            if (coveredEnd < metrics.page) uncoveredIntervals.push({ from: coveredEnd, to: metrics.page });
          }
        } else if (captureHeight < metrics.page) {
          uncoveredIntervals.push({ from: captureHeight, to: metrics.page });
        }
      }

      let overviewInfo = null;
      let overviewError = null;
      if (targetOverview) {
        try {
          overviewInfo = await renderOverviewSheet(
            browser,
            strips,
            {
              width,
              height,
              documentHeight: metrics.page,
              sourceName: sourceFile ? basename(sourceFile) : target,
              fallbackScreenshot: out,
            },
            targetOverview,
          );
          log(`overview: ${overviewInfo.path}`);
        } catch (err) {
          overviewError = err?.message ?? String(err);
          logErr(`warning: overview sheet failed (${targetOverview}): ${overviewError}`);
        }
      }

      let evidence;
      const sourceDigest = sourceFile ? computeSourceDigest(sourceFile, { projectCss }) : null;
      if (inspect || scenario) {
        const rendered = await s('Runtime.evaluate', { expression: 'document.documentElement.outerHTML', returnByValue: true });
        evidence = {
          schemaVersion: 1,
          source: target,
          url,
          capturedAt: new Date().toISOString(),
          screenshot: out,
          ...(overviewInfo ? { overview: overviewInfo.path } : {}),
          ...(overviewError ? { overviewError } : {}),
          strips,
          ...(stripScope ? { stripScope } : {}),
          uncoveredIntervals,
          viewport: { width, height },
          capture: {
            width,
            height: full ? Math.min(metrics.page, MAX_CAPTURE_HEIGHT) : height,
            documentHeight: metrics.page,
            documentWidth: metrics.scrollWidth,
            internalScrollRegions: metrics.internalScrollRegions,
            fullDocument: metrics.internalScrollRegions === 0 && metrics.scrollWidth <= width && (full ? metrics.page <= MAX_CAPTURE_HEIGHT : !at && metrics.page <= height),
            limited: full && metrics.page > MAX_CAPTURE_HEIGHT,
          },
          screenshotSha256: sha256(pngBuf),
          sourceSha256: sourceDigest ? sourceDigest.sourceSha256 : null,
          ...(sourceDigest?.assetsSha256 ? { assetsSha256: sourceDigest.assetsSha256 } : {}),
          renderedHtmlSha256: sha256(rendered.result.value),
          state: { clicks, fragment: suffix, at, full, mode, mobile, theme: theme ?? null, ...(effectiveHighContrast ? { highContrast: true } : {}), ...(reducedMotion ? { reducedMotion: true } : {}), ...(themeSwitch ? { themeSwitch } : {}) },
        };
        if (scenario) evidence.state.scenario = { path: resolve(scenarioPath), sha256: sha256(scenarioBytes), apply: scenario.apply, ...appliedScenario };
      }

      let reportPath = null;
      let finalReport = null;
      if (inspect) {
        // Ensure any finite CSS animation re-triggered by captureBeyondViewport screenshots
        // settles cleanly to its resting state before layout/rect inspection.
        await s('Runtime.evaluate', { expression: FINISH_FINITE_ANIMATIONS, awaitPromise: true });
        // Defer tabKeyboard and reducedMotion until AFTER contract expectations so probes cannot perturb contract evaluation.
        const report = await inspectPage(s, {
          fit,
          width,
          height,
          highContrast: effectiveHighContrast,
          reducedMotion,
          skipTabKeyboard: true,
          skipReducedMotion: true,
          restoreMediaFeatures: mediaFeatures,
          networkFailures,
        });
        if (sourceFile && (!report.discoveredStates.hasDarkTheme || !report.discoveredStates.hasHighContrastTheme)) {
          try {
            const localAssets = collectLocalAssets(sourceFile, readFileSync(sourceFile, 'utf8'), { projectCss });
            if (!report.discoveredStates.hasDarkTheme && localAssets.cssFiles.some(c => /\[data-theme\s*=\s*["']?dark["']?\]/i.test(c.content))) {
              report.discoveredStates.hasDarkTheme = true;
            }
            if (!report.discoveredStates.hasHighContrastTheme && localAssets.cssFiles.some(c => /\[data-theme\s*=\s*["']?high-contrast["']?\]|prefers-contrast\s*:\s*more/i.test(c.content))) {
              report.discoveredStates.hasHighContrastTheme = true;
              if (localAssets.cssFiles.some(c => /\[data-theme\s*=\s*["']?high-contrast["']?\]/i.test(c.content))) {
                report.discoveredStates.hasHighContrastAttr = true;
              }
            }
          } catch {}
        }
        Object.assign(report, evidence, { runtime });
        if (!Array.isArray(report.advisory)) report.advisory = [];
        if (themeSwitch === 'broken-toggle-fallback') {
          report.findings.push({
            code: 'broken-theme-toggle',
            severity: 'review',
            selector: themeToggleSelector,
            craftId: null,
            rect: null,
            message: `Visible theme toggle button did not switch data-theme to "${theme}" on real click; fell back to attribute mutation.`,
            evidence: { themeSwitch, targetTheme: theme, selector: themeToggleSelector },
          });
        }
        if (hoverFindings.length) report.findings.push(...hoverFindings);
        if (evidence.capture.limited) {
          const truncFinding = {
            code: 'capture-truncated',
            severity: strips.length > 0 ? 'advisory' : 'error',
            selector: null,
            craftId: null,
            rect: null,
            message: strips.length > 0
              ? 'The full-page overview exceeded the 16000px image height limit; inspect the 1:1 viewport strips and any remaining uncovered intervals explicitly.'
              : 'The full-page capture exceeded the image height limit. Capture and review the remaining sections explicitly.',
            evidence: { ...evidence.capture, stripsCount: strips.length, uncoveredIntervals },
          };
          if (strips.length > 0) report.advisory.push(truncFinding);
          else report.findings.push(truncFinding);
        }
        if (contract) {
          const ready = await evaluateExpectations(s, contract.ready ?? []);
          const checks = await evaluateExpectations(s, contract.checks ?? []);
          report.contract = { path: resolve(contractPath), sha256: sha256(contractBytes), readiness, ready, checks };
          if (readiness.timedOut) report.findings.push({ code: 'readiness-timeout', severity: 'error', selector: null,
            message: 'Required ready state did not appear before the contract timeout.', evidence: readiness });
          for (const result of [...ready, ...checks].filter(r => !r.pass)) report.findings.push({ code: 'content-contract', severity: 'error',
            selector: result.check.selector, message: 'Rendered content does not meet an explicit expectation.', evidence: result });
        }
        if (clicks.length === 0 && !skipTabKeyboard) {
          await checkTabKeyboard(s, report);
        }
        if (clicks.length === 0 && !theme && !reducedMotion && !skipReducedMotion) {
          await checkReducedMotion(s, report, { restoreMediaFeatures: mediaFeatures });
        }
        for (const error of runtime.errors) report.findings.push({ code: 'runtime-error', severity: contract?.noRuntimeErrors ? 'error' : 'review',
          selector: null, message: 'The browser reported an exception or console error.', evidence: error });
        if (runtime.truncated) report.findings.push({ code: 'runtime-truncated', severity: contract?.noRuntimeErrors ? 'error' : 'review',
          selector: null, message: 'Runtime errors exceeded the 100-entry capture limit.' });
        report.summary = {
          errors: report.findings.filter(f => f.severity === 'error').length,
          review: report.findings.filter(f => f.severity === 'review').length,
          advisory: report.advisory.length,
        };
        report.limitations.push('Runtime coverage: current page and same-process frames; caught errors, worker/OOPIF failures and private framework error channels are not exhaustively captured.');
        reportPath = out.replace(/\.png$/i, '') + '.json';
        writeFileSync(reportPath, JSON.stringify(report, null, 2) + '\n');
        finalReport = report;
        log(`  inspection: ${report.summary.errors} error(s), ${report.summary.review} review finding(s)${report.summary.advisory ? `, ${report.summary.advisory} advisory` : ''}${report.truncated ? '; truncated' : ''}: ${reportPath}`);
        for (const f of report.findings.slice(0, 12)) log(`    ${f.severity} ${f.code}: ${f.selector ?? 'page'}${f.craftId ? ' [' + f.craftId + ']' : ''}`);
        inspectionFailed ||= report.summary.errors > 0 || report.truncated;
      } else if (scenario) {
        reportPath = out.replace(/\.png$/i, '') + '.json';
        finalReport = { ...evidence, kind: 'capture-evidence', inspected: false };
        writeFileSync(reportPath, JSON.stringify(finalReport, null, 2) + '\n');
        log(`  scenario evidence (not inspection): ${reportPath}`);
      }

      const layout = metrics.innerWidth === width ? '' : `, laid out ${metrics.innerWidth}px wide`;
      const overflow = metrics.scrollWidth > width + 1 || metrics.overflow.length
        ? `HORIZONTAL OVERFLOW (page ${metrics.scrollWidth}px): ${metrics.overflow.join('; ') || 'source not found'}`
        : 'no horizontal overflow';
      log(out);
      log(`  ${width}x${height}${mobile ? ' mobile' : ''}${layout}, page height ${metrics.page}px, ${overflow}`);
      frameResults.push({ width, height, mobile, out, ...(overviewInfo ? { overview: overviewInfo.path } : {}), reportPath, report: finalReport, metrics });
    } finally {
      await page.close();
    }
  }

  try {
    await timed((async () => {
      for (const width of widths) await shootWidth(width);
    })(), totalTimeoutMs, `timed out after ${Math.round(totalTimeoutMs / 1000)} s`);
  } finally {
    if (ownsBrowser) await browser.close();
  }

  return {
    exitCode: strict && inspectionFailed ? 1 : 0,
    inspectionFailed,
    frames: frameResults,
  };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  void (async () => {
    try {
      const opts = parseShotArgs(process.argv.slice(2));
      const result = await runShot(opts);
      exitClean(result.exitCode);
    } catch (err) {
      const code = err?.exitCode ?? (err?.code === 'NO_BROWSER' || err?.code === 'NO_WEBSOCKET' ? 3 : 1);
      console.error(err?.userMessage ?? `screenshot failed: ${err.message}`);
      exitClean(code);
    }
  })();
}
