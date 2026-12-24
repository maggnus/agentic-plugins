#!/usr/bin/env node
// Inspect the same browser state that shot.mjs captures; no second renderer.
// CLI: node inspect.mjs <file-or-url> [shot options] [--fit] [--strict]
// Produces a PNG and a .json report per viewport. Review findings need judgment;
// advisory items are non-blocking heuristics.
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { exitClean } from './cdp.mjs';

// Serialized into Chromium. Keep this function independent of module scope.
export function measureLayout({ fit = false, width = innerWidth, height = innerHeight, maxFindings = 1000, maxPerCode = 40, maxAdvisory = 100, highContrast = false, reducedMotion = false } = {}) {
  const findings = [], advisory = [], seen = new Set(), seenAdvisory = new Set(), fontSamples = new Map();
  const codeCounts = Object.create(null), overflowCounts = Object.create(null);
  const complexTextZones = [], svgZones = [], tableZones = [];
  let truncated = false, textCount = 0, complexBackgrounds = 0;
  const style = el => getComputedStyle(el);
  const box = r => ({ x: Math.round(r.x * 10) / 10, y: Math.round(r.y * 10) / 10,
    width: Math.round(r.width * 10) / 10, height: Math.round(r.height * 10) / 10 });
  const selector = el => {
    if (el.id) return '#' + CSS.escape(el.id);
    const parts = [];
    for (let p = el; p && p.nodeType === 1; p = p.parentElement) {
      const tag = p.localName;
      const siblings = p.parentElement ? [...p.parentElement.children].filter(e => e.localName === tag) : [p];
      parts.unshift(tag + (siblings.length > 1 ? `:nth-of-type(${siblings.indexOf(p) + 1})` : ''));
      if (p === document.body) break;
    }
    return parts.join(' > ');
  };
  const visible = el => {
    if (!el.getClientRects().length) return false;
    for (let p = el; p; p = p.parentElement) {
      const s = style(p);
      if (s.visibility === 'hidden' || s.visibility === 'collapse' || Number(s.opacity) === 0 || s.contentVisibility === 'hidden') return false;
    }
    return true;
  };
  const isSrOnly = el => {
    for (let p = el; p && p !== document.body && p !== document.documentElement; p = p.parentElement) {
      const s = style(p);
      if (s.clip === 'rect(0px, 0px, 0px, 0px)' || /^inset\(\s*50%/i.test(s.clipPath || '')) return true;
      if ((s.position === 'absolute' || s.position === 'fixed') && /(hidden|clip)/.test(s.overflowX) && /(hidden|clip)/.test(s.overflowY)) {
        const r = p.getBoundingClientRect();
        if (r.width <= 1.5 && r.height <= 1.5) return true;
      }
      // Off-screen focus-only skip links (e.g. .skip-link positioned at left: -9999px or top: -200px)
      if (p.localName === 'a' && (s.position === 'absolute' || s.position === 'fixed')) {
        const r = p.getBoundingClientRect();
        if (r.right <= 0 || r.bottom <= 0 || r.left < -500 || r.top < -500) {
          const href = (p.getAttribute('href') || '').trim();
          const cls = typeof p.className === 'string' ? p.className : '';
          const txt = (p.textContent || '').trim();
          if (href.startsWith('#') || /skip|sr-only|visually-hidden/i.test(cls) || /\b(?:skip|jump)\s+to\b/i.test(txt)) return true;
        }
      }
    }
    return false;
  };
  const add = (code, severity, el, message, evidence = {}, rect = el.getBoundingClientRect()) => {
    const sel = selector(el), key = code + '|' + sel;
    if (seen.has(key)) return;
    seen.add(key);
    const count = codeCounts[code] ?? 0;
    if (count >= maxPerCode) {
      overflowCounts[code] = (overflowCounts[code] ?? 0) + 1;
      return;
    }
    if (findings.length >= maxFindings) {
      overflowCounts[code] = (overflowCounts[code] ?? 0) + 1;
      truncated = true;
      return;
    }
    codeCounts[code] = count + 1;
    findings.push({ code, severity, selector: sel,
      craftId: el.closest('[data-craft-id]')?.getAttribute('data-craft-id') ?? null,
      message, rect: rect ? box(rect) : null, evidence });
  };
  const addAdvisory = (code, el, message, evidence = {}, rect = el.getBoundingClientRect()) => {
    const sel = selector(el), key = code + '|' + sel;
    if (seenAdvisory.has(key) || advisory.length >= maxAdvisory) return;
    seenAdvisory.add(key);
    advisory.push({ code, severity: 'advisory', selector: sel,
      craftId: el.closest('[data-craft-id]')?.getAttribute('data-craft-id') ?? null,
      message, rect: rect ? box(rect) : null, evidence });
  };
  const outside = r => r.left < -1 || r.right > width + 1 || r.top < -1 || r.bottom > height + 1;
  const inViewport = r => r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth;
  const clipChains = new Map();
  const clipChain = el => {
    if (clipChains.has(el)) return clipChains.get(el);
    const chain = [];
    let skipping = false, containingBlock = null;
    for (let p = el; p; p = p.parentElement) {
      if (skipping && p !== containingBlock) continue;
      skipping = false; chain.push(p);
      const position = style(p).position;
      if (position === 'absolute') { skipping = true; containingBlock = p.offsetParent; }
      if (position === 'fixed') {
        skipping = true; containingBlock = null;
        for (let a = p.parentElement; a; a = a.parentElement) {
          const s = style(a);
          if (s.transform !== 'none' || ['translate', 'rotate', 'scale'].some(key => s[key] && s[key] !== 'none') ||
              s.perspective !== 'none' || s.filter !== 'none' ||
              s.backdropFilter && s.backdropFilter !== 'none' || /layout|paint|strict|content/.test(s.contain) ||
              /transform|translate|rotate|scale|perspective|filter/.test(s.willChange) || s.contentVisibility === 'auto') {
            containingBlock = a; break;
          }
        }
      }
    }
    clipChains.set(el, chain); return chain;
  };
  const clipping = (el, r, fontSize, control = false) => {
    for (const p of clipChain(el)) {
      // A control's own border is part of its box, not lost interactive area.
      if (control && p === el) continue;
      const s = style(p);
      if (s.display === 'inline') continue; // Overflow does not clip an inline box.
      const px = /^(hidden|clip)$/.test(s.overflowX), py = /^(hidden|clip)$/.test(s.overflowY);
      if (!px && !py) continue;
      const pr = p.getBoundingClientRect();
      const sx = p.offsetWidth ? pr.width / p.offsetWidth : 1;
      const sy = p.offsetHeight ? pr.height / p.offsetHeight : 1;
      const left = pr.left + p.clientLeft * sx, top = pr.top + p.clientTop * sy;
      const right = left + p.clientWidth * sx, bottom = top + p.clientHeight * sy;
      // Range rectangles include font leading. Small vertical excess is not
      // evidence that ink is clipped; require a substantial loss or a hidden line.
      const tolerance = control ? 1 : Math.max(3, fontSize * .25);
      const horizontalTolerance = control ? 1 : 2;
      if (px && (r.left < left - horizontalTolerance || r.right > right + horizontalTolerance) || py &&
          (r.bottom <= top || r.top >= bottom || r.top < top - tolerance || r.bottom > bottom + tolerance)) {
        add(control ? 'control-clipped' : 'text-clipped', 'error', el, control ? 'The control box extends beyond a clipping ancestor, even if its label fits.' : 'Text extends beyond a clipping ancestor.',
          { ancestor: selector(p), clip: { left, top, right, bottom }, text: el.textContent.trim().slice(0, 120) }, r);
        return true;
      }
    }
    return false;
  };
  const isFixedOrSticky = node => {
    for (let p = node; p && p !== document.documentElement; p = p.parentElement) {
      const pos = style(p).position;
      if (pos === 'fixed' || pos === 'sticky') return true;
    }
    return false;
  };
  let safeTop = 0, safeBottom = innerHeight;
  if (!fit) {
    for (const el of document.querySelectorAll('body *')) {
      const pos = style(el).position;
      if ((pos !== 'fixed' && pos !== 'sticky') || !visible(el)) continue;
      const pr = el.getBoundingClientRect();
      if (pr.width < innerWidth * 0.35 || pr.height <= 0 || pr.height >= innerHeight * 0.45) continue;
      if (pr.top <= 40) safeTop = Math.max(safeTop, pr.bottom + 2);
      if (pr.bottom >= innerHeight - 40) safeBottom = Math.min(safeBottom, pr.top - 2);
    }
  }
  const occlusion = (el, r, isControl = false) => {
    const ownCaption = el.localName === 'caption' ? el : el.closest('table > caption');
    const ownTable = ownCaption ? ownCaption.closest('table') : null;
    const sampleOcclusion = rect => {
      const pts = [.2, .5, .8].map(t => [rect.left + rect.width * t, rect.top + rect.height * .5])
        .filter(([x, y]) => x >= 0 && y >= 0 && x < innerWidth && y < innerHeight);
      const blks = pts.map(([x, y]) => document.elementFromPoint(x, y))
        .filter(top => {
          if (!top || top === el || el.contains(top) || top.contains(el)) return false;
          // Avoid false positives when Blink hit-testing on <table><caption> lands on cells/siblings of the same table.
          if (ownTable && (top === ownTable || ownTable.contains(top))) return false;
          return true;
        });
      return { pts, blks };
    };
    if (inViewport(r)) {
      const { pts, blks } = sampleOcclusion(r);
      if (!pts.length || blks.length < Math.ceil(pts.length * 2 / 3)) return;
      if (!fit && !isFixedOrSticky(el) && blks.some(isFixedOrSticky)) {
        const savedY = window.scrollY;
        try {
          const absTop = r.top + savedY;
          const maxScroll = Math.max(0, document.documentElement.scrollHeight - innerHeight);
          const safeCenter = safeTop + Math.max(0, safeBottom - safeTop) / 2;
          const targetY = Math.max(0, Math.min(maxScroll, absTop + r.height / 2 - safeCenter));
          window.scrollTo({ top: targetY, behavior: 'instant' });
          const nr = el.getBoundingClientRect();
          const after = sampleOcclusion(nr);
          if (after.pts.length && after.blks.length >= Math.ceil(after.pts.length * 2 / 3)) {
            add('possible-occlusion', 'review', el, 'Another element covers most sampled points even after scrolling; inspect the screenshot.',
              { blocker: selector(after.blks[0]), blockedSamples: after.blks.length, samples: after.pts.length }, nr);
          }
        } finally {
          window.scrollTo({ top: savedY, behavior: 'instant' });
        }
        return;
      }
      add('possible-occlusion', 'review', el, 'Another element covers most sampled points; inspect the screenshot.',
        { blocker: selector(blks[0]), blockedSamples: blks.length, samples: pts.length }, r);
      return;
    }
    if (isControl && !fit && !isFixedOrSticky(el) && (safeTop > 0 || safeBottom < innerHeight)) {
      const savedY = window.scrollY;
      const absTop = r.top + savedY, absBottom = r.bottom + savedY;
      const maxScroll = Math.max(0, document.documentElement.scrollHeight - innerHeight);
      if (absBottom - safeBottom > maxScroll - 1 || absTop - safeTop < -1) {
        try {
          const safeCenter = safeTop + Math.max(0, safeBottom - safeTop) / 2;
          const targetY = Math.max(0, Math.min(maxScroll, absTop + r.height / 2 - safeCenter));
          window.scrollTo({ top: targetY, behavior: 'instant' });
          const nr = el.getBoundingClientRect();
          const after = sampleOcclusion(nr);
          if (after.pts.length && after.blks.length >= Math.ceil(after.pts.length * 2 / 3) && after.blks.some(isFixedOrSticky)) {
            add('possible-occlusion', 'review', el, 'Control remains covered by a fixed/sticky element at the scroll boundary.',
              { blocker: selector(after.blks[0]), blockedSamples: after.blks.length, samples: after.pts.length }, nr);
          }
        } finally {
          window.scrollTo({ top: savedY, behavior: 'instant' });
        }
      }
    }
  };
  const canvas = document.createElement('canvas'); canvas.width = canvas.height = 1;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const colour = value => {
    ctx.clearRect(0, 0, 1, 1); ctx.fillStyle = value; ctx.fillRect(0, 0, 1, 1);
    return [...ctx.getImageData(0, 0, 1, 1).data].map((x, i) => i === 3 ? x / 255 : x);
  };
  const over = (fg, bg) => [...fg.slice(0, 3).map((v, i) => v * fg[3] + bg[i] * (1 - fg[3])), 1];
  const luminance = rgb => rgb.slice(0, 3).map(v => { const c = v / 255; return c <= .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4; })
    .reduce((sum, x, i) => sum + x * [.2126, .7152, .0722][i], 0);
  const oklabL = ([r, g, b]) => {
    const lin = v => { const c = v / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
    const R = lin(r), G = lin(g), B = lin(b);
    const l = Math.cbrt(0.4122214708 * R + 0.5363325363 * G + 0.0514459929 * B);
    const m = Math.cbrt(0.2119034982 * R + 0.6806995451 * G + 0.1073969566 * B);
    const s = Math.cbrt(0.0883024619 * R + 0.2817188376 * G + 0.6299787005 * B);
    return 0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s;
  };
  const rgbToHex = ([r, g, b]) => '#' + [r, g, b].map(v => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');
  const round2 = n => Math.round(n * 100) / 100;
  const round3 = n => Math.round(n * 1000) / 1000;
  const MEDIA_LAYER_TAG = /^(?:img|picture|video|canvas|svg)$/;
  const visibleLayerRect = (node, stopAt) => {
    const r = node.getBoundingClientRect();
    let left = r.left, top = r.top, right = r.right, bottom = r.bottom;
    const pos = style(node).position;
    if (pos === 'fixed') return { left, top, right, bottom, width: Math.max(0, right - left), height: Math.max(0, bottom - top) };
    let clippingActive = pos !== 'absolute';
    for (let p = node.parentElement; p && p !== stopAt && p !== document.documentElement; p = p.parentElement) {
      const ps = style(p);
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
  const scopeLayerCache = new WeakMap();
  const getScopeLayers = scope => {
    if (scopeLayerCache.has(scope)) return scopeLayerCache.get(scope);
    const layers = [];
    for (const node of scope.querySelectorAll('*')) {
      if (!visible(node)) continue;
      const r = visibleLayerRect(node, scope);
      if (r.width <= 0 || r.height <= 0) continue;
      const ns = style(node);
      const isMedia = MEDIA_LAYER_TAG.test(node.localName);
      const hasComplexPaint = ns.backgroundImage !== 'none' || ns.mixBlendMode !== 'normal' || ns.filter !== 'none';
      const bg = colour(ns.backgroundColor);
      const op = Number(ns.opacity);
      const effAlpha = bg[3] * (Number.isNaN(op) ? 1 : op);
      if (!isMedia && !hasComplexPaint && effAlpha <= 0) continue;
      layers.push({
        node,
        rect: r,
        isComplex: isMedia || hasComplexPaint,
        bg: [bg[0], bg[1], bg[2], effAlpha],
      });
    }
    scopeLayerCache.set(scope, layers);
    return layers;
  };
  const paintRankUnder = (node, lca) => {
    const path = [];
    for (let p = node; p && p !== lca; p = p.parentElement) path.unshift(p);
    for (const p of path) {
      const ps = style(p);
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
  const contrast = (el, sampleRect = null) => {
    const recordComplexZone = () => {
      complexBackgrounds++;
      const zr = sampleRect && sampleRect.width > 0 && sampleRect.height > 0 ? sampleRect : el.getBoundingClientRect();
      if (zr.width > 0 && zr.height > 0) {
        complexTextZones.push([Math.round(zr.top + (window.scrollY || 0)), Math.round(zr.bottom + (window.scrollY || 0))]);
      }
    };
    const chainNodes = [];
    for (let p = el; p; p = p.parentElement) {
      const s = style(p);
      if (s.backgroundImage !== 'none' || Number(s.opacity) !== 1 || s.mixBlendMode !== 'normal' || s.filter !== 'none') {
        recordComplexZone(); return;
      }
      chainNodes.unshift(p);
    }
    const chainBgs = chainNodes.map(p => colour(style(p).backgroundColor));
    let opaqueIdx = -1;
    for (let i = chainBgs.length - 1; i >= 0; i--) {
      if (chainBgs[i][3] >= 0.99) { opaqueIdx = i; break; }
    }
    const underLayers = [];
    if (opaqueIdx < chainNodes.length - 1) {
      const r = sampleRect && sampleRect.width > 0 && sampleRect.height > 0 ? sampleRect : el.getBoundingClientRect();
      const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
      const ancestorIndex = new Map(chainNodes.map((n, idx) => [n, idx]));
      const seenLayers = new Set();
      const findLcaIdx = node => {
        for (let p = node.parentElement; p; p = p.parentElement) {
          const idx = ancestorIndex.get(p);
          if (idx !== undefined) return idx;
        }
        return -1;
      };
      // 1. Viewport hit-test stack for elements inside the current viewport.
      if (cx >= 0 && cy >= 0 && cx < innerWidth && cy < innerHeight) {
        const hitStack = document.elementsFromPoint(cx, cy);
        let elHitIdx = hitStack.indexOf(el);
        if (elHitIdx < 0) elHitIdx = hitStack.findIndex(h => el.contains(h));
        if (elHitIdx >= 0) {
          for (let h = elHitIdx + 1; h < hitStack.length; h++) {
            const layer = hitStack[h];
            if (ancestorIndex.has(layer) || el.contains(layer) || layer.contains(el) || !visible(layer)) continue;
            const lcaIdx = findLcaIdx(layer);
            if (lcaIdx < 0 || opaqueIdx > lcaIdx) continue;
            seenLayers.add(layer);
            const ls = style(layer);
            const isMedia = MEDIA_LAYER_TAG.test(layer.localName);
            const hasComplexPaint = ls.backgroundImage !== 'none' || ls.mixBlendMode !== 'normal' || ls.filter !== 'none';
            const rawBg = colour(ls.backgroundColor);
            const op = Number(ls.opacity);
            const effAlpha = rawBg[3] * (Number.isNaN(op) ? 1 : op);
            if (!isMedia && !hasComplexPaint && effAlpha <= 0) continue;
            underLayers.push({
              node: layer,
              lcaIdx,
              lca: chainNodes[lcaIdx],
              isComplex: isMedia || hasComplexPaint,
              bg: [rawBg[0], rawBg[1], rawBg[2], effAlpha],
              hitRank: h,
            });
          }
        }
      }
      // 2. Geometric intersection up to the deepest opaque ancestor (or document.body)
      // so nested semantic wrappers (<header>/<article>/<aside>/<figure>/<section>) never
      // hide outer section hero images/scrims with pointer-events: none or below the fold.
      const scope = (opaqueIdx >= 0 && chainNodes[opaqueIdx] !== document.documentElement) ? chainNodes[opaqueIdx] : document.body;
      for (const item of getScopeLayers(scope)) {
        const layer = item.node;
        if (seenLayers.has(layer) || ancestorIndex.has(layer) || el.contains(layer) || layer.contains(el)) continue;
        if (cx < item.rect.left || cx > item.rect.right || cy < item.rect.top || cy > item.rect.bottom) continue;
        const lcaIdx = findLcaIdx(layer);
        if (lcaIdx < 0 || opaqueIdx > lcaIdx) continue;
        const lca = chainNodes[lcaIdx];
        if (comparePaintOrder(layer, el, lca) >= 0) continue;
        seenLayers.add(layer);
        underLayers.push({
          node: layer,
          lcaIdx,
          lca,
          isComplex: item.isComplex,
          bg: item.bg,
          hitRank: null,
        });
      }
    }
    // Evaluate layers from top (closest to el) to bottom so an opaque solid layer shields layers beneath it.
    let solidUnderByLca = null;
    if (underLayers.length) {
      underLayers.sort((a, b) => {
        if (a.lcaIdx !== b.lcaIdx) return b.lcaIdx - a.lcaIdx; // deeper LCA is closer to el
        if (a.hitRank !== null && b.hitRank !== null) return a.hitRank - b.hitRank; // smaller hitRank is closer to el
        return comparePaintOrder(b.node, a.node, a.lca); // higher paint order is closer to el
      });
      const visibleUnder = [];
      for (const layer of underLayers) {
        if (layer.isComplex) {
          recordComplexZone(); return;
        }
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
    let bg = [255, 255, 255, 1];
    for (let i = 0; i < chainBgs.length; i++) {
      bg = over(chainBgs[i], bg);
      if (solidUnderByLca?.has(i)) {
        for (const ubg of solidUnderByLca.get(i)) bg = over(ubg, bg);
      }
    }
    const s = style(el), fg = over(colour(s.color), bg);
    const a = luminance(fg), b = luminance(bg), ratio = (Math.max(a, b) + .05) / (Math.min(a, b) + .05);
    const large = parseFloat(s.fontSize) >= 24 || parseFloat(s.fontSize) >= 18.66 && Number(s.fontWeight) >= 700;
    const minRatio = highContrast ? (large ? 4.5 : 7) : (large ? 3 : 4.5);
    if (ratio + .02 < minRatio && !el.closest(':disabled,[aria-disabled="true"]'))
      add('text-contrast', 'review', el, highContrast
        ? 'Computed solid-colour text contrast is below the WCAG AAA high-contrast threshold.'
        : 'Computed solid-colour text contrast is below the reference threshold.',
        { ratio: Math.round(ratio * 100) / 100, threshold: minRatio, ...(highContrast ? { highContrast: true } : {}), foreground: s.color, background: bg.slice(0, 3) });
  };

  const root = document.documentElement;
  // Check document-level overflow before element loops so noisy element findings can never drop it.
  if (root.scrollWidth > width + 1) add('horizontal-overflow', 'error', root, 'Document is wider than the requested viewport.',
    { scrollWidth: root.scrollWidth, viewportWidth: width });
  if (fit && root.scrollHeight > height + 1) add('vertical-overflow', 'error', root, 'Document is taller than the required frame.',
    { scrollHeight: root.scrollHeight, viewportHeight: height });

  // Non-local image guard: block absolute local filesystem paths, file:// URLs, and ../ paths escaping the artifact dir.
  const isFilePage = location.protocol === 'file:';
  const docDirHref = isFilePage ? new URL('./', location.href).href : null;
  const ABS_FS_PATH_RE = /^\/(?:Users|home|tmp|var|private|opt|etc|Volumes|root|mnt|media|srv)\//i;
  const WIN_ABS_PATH_RE = /^(?:[A-Za-z]:[\\/]|\\\\)/;
  const classifyRawImageUrl = (rawUrl, baseHref = location.href) => {
    const raw = String(rawUrl ?? '').trim();
    if (!raw || raw.startsWith('#')) return null;
    if (/^(?:https?:|data:|blob:)/i.test(raw)) return null;
    if (/^file:/i.test(raw)) return { reason: 'file-url', url: raw };
    if (WIN_ABS_PATH_RE.test(raw)) return { reason: 'absolute-filesystem-path', url: raw };
    if (ABS_FS_PATH_RE.test(raw)) return { reason: 'absolute-filesystem-path', url: raw };
    if (isFilePage && raw.startsWith('/')) return { reason: 'absolute-filesystem-path', url: raw };
    if (isFilePage && docDirHref) {
      try {
        const resolvedHref = new URL(raw, baseHref).href;
        if (resolvedHref.startsWith('file:') && !resolvedHref.startsWith(docDirHref)) {
          return { reason: 'escapes-artifact-dir', url: raw, resolved: resolvedHref };
        }
      } catch {}
    }
    return null;
  };
  const parseSrcsetUrls = srcset => {
    const urls = [];
    const s = String(srcset ?? '');
    let i = 0, n = s.length;
    while (i < n) {
      while (i < n && /[\s,]/.test(s[i])) i++;
      if (i >= n) break;
      const start = i;
      if (/^data:/i.test(s.slice(i))) {
        while (i < n && !/\s/.test(s[i])) i++;
        urls.push(s.slice(start, i));
        while (i < n && s[i] !== ',') i++;
      } else {
        while (i < n && !/\s/.test(s[i])) {
          if (s[i] === ',' && (i + 1 >= n || /\s/.test(s[i + 1]))) break;
          i++;
        }
        const raw = s.slice(start, i).replace(/,+$/, '');
        if (raw) urls.push(raw);
        while (i < n && s[i] !== ',') i++;
      }
    }
    return urls;
  };
  const extractCssUrls = val => {
    if (!val || val === 'none' || !/url\(/i.test(val)) return [];
    const out = [];
    for (const m of val.matchAll(/url\(\s*(?:"([^"]*)"|'([^']*)'|([^)\s'"]+))\s*\)/gi)) {
      const u = (m[1] ?? m[2] ?? m[3] ?? '').trim();
      if (u) out.push(u);
    }
    return out;
  };
  for (const imgEl of document.querySelectorAll('img')) {
    if (imgEl.closest('template, noscript')) continue;
    const rawSrc = imgEl.getAttribute('src');
    if (rawSrc) {
      const bad = classifyRawImageUrl(rawSrc, location.href);
      if (bad) {
        add('non-local-image', 'error', imgEl, 'Image src references an absolute local filesystem path, file:// URL, or escapes the artifact directory; import it into local img/ via images.mjs import.',
          { attribute: 'src', ...bad }, imgEl.getBoundingClientRect());
      }
    }
    const rawSrcset = imgEl.getAttribute('srcset');
    if (rawSrcset) {
      for (const u of parseSrcsetUrls(rawSrcset)) {
        const bad = classifyRawImageUrl(u, location.href);
        if (bad) {
          add('non-local-image', 'error', imgEl, 'Image srcset references a non-local or escaping filesystem path; import it into local img/ via images.mjs import.',
            { attribute: 'srcset', ...bad }, imgEl.getBoundingClientRect());
          break;
        }
      }
    }
  }
  for (const srcEl of document.querySelectorAll('source[srcset], picture source[src]')) {
    if (srcEl.closest('template, noscript')) continue;
    const targetRect = srcEl.closest('picture')?.getBoundingClientRect() ?? srcEl.getBoundingClientRect();
    const rawSrcset = srcEl.getAttribute('srcset');
    if (rawSrcset) {
      for (const u of parseSrcsetUrls(rawSrcset)) {
        const bad = classifyRawImageUrl(u, location.href);
        if (bad) {
          add('non-local-image', 'error', srcEl, 'Picture <source srcset> references a non-local or escaping filesystem path; import it into local img/ via images.mjs import.',
            { attribute: 'srcset', ...bad }, targetRect);
          break;
        }
      }
    }
    const rawSrc = srcEl.getAttribute('src');
    if (rawSrc) {
      const bad = classifyRawImageUrl(rawSrc, location.href);
      if (bad) {
        add('non-local-image', 'error', srcEl, 'Picture <source src> references a non-local or escaping filesystem path; import it into local img/ via images.mjs import.',
          { attribute: 'src', ...bad }, targetRect);
      }
    }
  }
  const checkInlineBgUrls = (el, r) => {
    for (const prop of ['backgroundImage', 'background']) {
      const inlineVal = el.style?.[prop];
      if (!inlineVal) continue;
      for (const u of extractCssUrls(inlineVal)) {
        const bad = classifyRawImageUrl(u, location.href);
        if (bad) {
          add('non-local-image', 'error', el, 'Inline CSS background references a non-local or escaping filesystem path; import it into local img/ via images.mjs import.',
            { property: prop, ...bad }, r);
          return true;
        }
      }
    }
    return false;
  };
  const checkBgUrlsOnEl = (el, r) => {
    if (checkInlineBgUrls(el, r)) return;
    const csBg = style(el).backgroundImage;
    for (const u of extractCssUrls(csBg)) {
      if (/^(?:https?:|data:|blob:)/i.test(u)) continue;
      if (isFilePage && docDirHref && /^file:/i.test(u)) {
        if (!u.startsWith(docDirHref)) {
          add('non-local-image', 'error', el, 'Computed CSS background-image references a path outside the artifact directory; import it into local img/ via images.mjs import.',
            { property: 'background-image', reason: 'escapes-artifact-dir', url: u }, r);
          return;
        }
      } else if (/^file:/i.test(u) || ABS_FS_PATH_RE.test(u) || WIN_ABS_PATH_RE.test(u)) {
        add('non-local-image', 'error', el, 'Computed CSS background-image references a non-local filesystem path; import it into local img/ via images.mjs import.',
          { property: 'background-image', reason: /^file:/i.test(u) ? 'file-url' : 'absolute-filesystem-path', url: u }, r);
        return;
      }
    }
  };
  checkBgUrlsOnEl(root, root.getBoundingClientRect());
  if (document.body) checkBgUrlsOnEl(document.body, document.body.getBoundingClientRect());
  // Scan ALL elements with inline style (including hidden tabpanels/drawers) so leaked local
  // background-image paths are caught on the default pass before any tab click.
  for (const styledEl of document.querySelectorAll('[style]')) {
    if (styledEl.closest('template, noscript')) continue;
    checkInlineBgUrls(styledEl, styledEl.getBoundingClientRect());
  }

  const visualBoxes = [];
  const scrollX0 = window.scrollX || 0, scrollY0 = window.scrollY || 0;
  const recordVisualBox = r => {
    if (r.width > 0 && r.height > 0) {
      visualBoxes.push({ left: r.left + scrollX0, top: r.top + scrollY0, right: r.right + scrollX0, bottom: r.bottom + scrollY0 });
    }
  };
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const el = node.parentElement;
    if (!el || !node.textContent.trim() || el.closest('script,style,noscript,svg') || !visible(el) || isSrOnly(el)) continue;
    textCount++;
    const ariaHidden = Boolean(el.closest('[aria-hidden="true"]'));
    const range = document.createRange(); range.selectNodeContents(node);
    const s = style(el);
    let firstRect = null;
    for (const r of range.getClientRects()) {
      if (!r.width || !r.height) continue;
      if (!firstRect) firstRect = r;
      if (!ariaHidden) recordVisualBox(r);
      const clipped = ariaHidden ? false : clipping(el, r, parseFloat(s.fontSize));
      if (fit && outside(r)) add('outside-frame', 'error', el, 'Text is outside the required single-screen frame.', {}, r);
      if (!clipped && !ariaHidden) occlusion(el, r);
    }
    if (!ariaHidden) contrast(el, firstRect);
    const key = [s.fontFamily, s.fontWeight, s.fontStyle, /[^\u0000-\u007f]/.test(node.textContent)].join('|');
    if (!fontSamples.has(key) && fontSamples.size < 48) fontSamples.set(key,
      { selector: selector(el), requested: s.fontFamily, weight: s.fontWeight, sample: node.textContent.trim().slice(0, 80) });
  }
  let internalScrollCount = 0;
  const denseGridSmallTargets = new Map();
  for (const el of document.querySelectorAll('body *')) {
    if (!visible(el) || isSrOnly(el)) continue;
    const s = style(el), r = el.getBoundingClientRect();
    if (r.width > 0 && r.height > 0 && (
      el.matches('img, video, canvas, button, input:not([type="hidden"]), select, textarea, table, hr') ||
      (el.localName === 'svg' && el.closest('svg') === el && Number(s.opacity) >= 0.15)
    )) {
      recordVisualBox(r);
    }
    if (el.localName === 'svg' && el.closest('svg') === el && (r.width >= 120 || r.height >= 96) && r.width >= 32 && r.height >= 32) {
      svgZones.push([Math.round(r.top + scrollY0), Math.round(r.bottom + scrollY0)]);
    }
    if (el.localName === 'table' && r.width > 0 && r.height > 0) {
      tableZones.push([Math.round(r.top + scrollY0), Math.round(r.bottom + scrollY0)]);
    }
    checkBgUrlsOnEl(el, r);
    const scrollX = /^(auto|scroll)$/.test(s.overflowX) && el.scrollWidth > el.clientWidth + 1;
    const scrollY = /^(auto|scroll)$/.test(s.overflowY) && el.scrollHeight > el.clientHeight + 1;
    if (fit && (scrollX || scrollY)) add('scroll-region', 'error', el, 'Scrollable content conflicts with --fit.',
      { scrollWidth: el.scrollWidth, clientWidth: el.clientWidth, scrollHeight: el.scrollHeight, clientHeight: el.clientHeight });
    if (!fit && internalScrollCount < 3 && (s.overflowX === 'auto' || s.overflowX === 'scroll') && el.clientWidth > 0 && el.scrollWidth > el.clientWidth + 2) {
      const hasTableOrGrid = Boolean(el.querySelector('table, [role="grid"], [role="table"]'));
      add('internal-horizontal-scroll', 'review', el,
        width <= 768 || hasTableOrGrid
          ? 'Visible container has internal horizontal scroll; reflow tables/grids or narrow blocks cleanly instead of clipping horizontally.'
          : 'Visible container has internal horizontal scroll; verify that content is not cramped or awkwardly clipped.',
        { scrollWidth: el.scrollWidth, clientWidth: el.clientWidth, viewportWidth: width, hasTableOrGrid }, r);
      internalScrollCount++;
    }
    if (el instanceof HTMLImageElement && el.currentSrc && el.complete && !el.naturalWidth)
      add('broken-image', 'error', el, 'An image failed to decode.', { src: el.getAttribute('src') });
    if (el.matches('button,input:not([type="hidden"]),select,textarea,a[href],[role="button"]')) {
      const labelledBy = (el.getAttribute('aria-labelledby') ?? '').split(/\s+/).map(id => document.getElementById(id)?.textContent ?? '').join('').trim();
      const label = el.getAttribute('aria-label')?.trim() || labelledBy || [...(el.labels ?? [])].map(x => x.textContent).join('').trim()
        || (!el.matches('input,select,textarea') ? el.textContent?.trim() : '') || el.getAttribute('title') || el.querySelector('img[alt]')?.getAttribute('alt')
        || (el.matches('input[type="submit"],input[type="reset"],input[type="button"]') ? el.value || el.type : '')
        || (el.matches('input[type="image"]') ? el.getAttribute('alt') : '');
      if (!label) add('control-name', 'error', el, 'Control has no detectable accessible name.');
      clipping(el, r, 0, true);
      let targetRect = r;
      if (el.matches('input')) {
        const labelEl = el.closest('label') || (el.id ? document.querySelector('label[for="' + CSS.escape(el.id) + '"]') : null);
        if (labelEl) {
          const lr = labelEl.getBoundingClientRect();
          if (lr.width > 0 && lr.height > 0 && getComputedStyle(labelEl).visibility !== 'hidden') {
            targetRect = { width: Math.max(r.width, lr.width), height: Math.max(r.height, lr.height) };
          }
        }
      }
      // WCAG 2.5.8 Inline exception: links flowing inline inside prose/text blocks are exempt from 44px target size.
      const proseContainer = el.localName === 'a' && s.display === 'inline'
        ? el.closest('p, li, td, blockquote, figcaption')
        : null;
      let isInlineProseLink = false;
      if (proseContainer) {
        if (proseContainer.localName === 'li' && el.closest('nav')) {
          const nonLinkText = [...proseContainer.childNodes]
            .filter(n => n !== el && !(n.nodeType === 1 && n.contains(el)))
            .map(n => n.textContent || '')
            .join('')
            .trim();
          isInlineProseLink = nonLinkText.length > 0;
        } else {
          isInlineProseLink = true;
        }
      }
      // Skip visually hidden / off-screen focus-only skip links (e.g. .skip-link positioned at left: -9999px or top: -100px).
      const isOffscreenSkipLink = (() => {
        if (el.localName !== 'a') return false;
        if (s.position !== 'absolute' && s.position !== 'fixed') return false;
        const offscreen = r.right <= 0 || r.bottom <= 0 || r.left < -500 || r.top < -500;
        if (!offscreen) return false;
        const href = (el.getAttribute('href') || '').trim();
        const cls = typeof el.className === 'string' ? el.className : '';
        const txt = (el.textContent || '').trim();
        return href.startsWith('#') || /skip|sr-only|visually-hidden/i.test(cls) || /\b(?:skip|jump)\s+to\b/i.test(txt);
      })();
      const isDisallowedGridControl = Boolean(
        el.matches('[role="tab"], input:not([type="button"]):not([type="submit"]), select, textarea') ||
        el.closest('[role="columnheader"], [role="rowheader"], [role="toolbar"], [role="menubar"], [role="tablist"], thead, th')
      );
      let denseGridHost = null;
      if (!isDisallowedGridControl) {
        if (el.matches('[role="gridcell"]')) {
          denseGridHost = el.closest('[role="grid"], [data-craft-dense-grid]') || el;
        } else {
          const denseAttr = el.closest('[data-craft-dense-grid]');
          if (denseAttr) {
            const p = el.parentElement;
            const isDirectCell = p === denseAttr || (
              p && p.parentElement === denseAttr &&
              !p.matches('header, footer, nav, [role="toolbar"], [role="menubar"], [role="columnheader"], [role="rowheader"], [role="tablist"], thead, th')
            );
            if (isDirectCell) denseGridHost = denseAttr;
          }
        }
      }
      if (!isInlineProseLink && !isOffscreenSkipLink && innerWidth <= 768 && (targetRect.width < 44 || targetRect.height < 44)) {
        if (denseGridHost) {
          const existing = denseGridSmallTargets.get(denseGridHost);
          if (existing) {
            existing.smallCells++;
          } else {
            const ev = {
              width: Math.round(targetRect.width),
              height: Math.round(targetRect.height),
              denseGrid: true,
              container: selector(denseGridHost),
              smallCells: 1,
            };
            denseGridSmallTargets.set(denseGridHost, ev);
            addAdvisory('small-target', el,
              'Dense matrix target is smaller than 44 px on mobile; advisory inside [role="grid"] / [role="gridcell"] / [data-craft-dense-grid].',
              ev, r);
          }
        } else {
          add('small-target', 'review', el,
            'Target is smaller than the skill’s 44 px touch guideline; check spacing and the intended platform.');
        }
      }
      if (highContrast && !isOffscreenSkipLink && el.matches('button, input:not([type="hidden"]):not([type="checkbox"]):not([type="radio"]):not([type="range"]), select, textarea') && !el.closest(':disabled,[aria-disabled="true"]')) {
        const parentChain = [];
        for (let p = el.parentElement; p; p = p.parentElement) parentChain.unshift(p);
        let pbg = [255, 255, 255, 1];
        for (const p of parentChain) pbg = over(colour(style(p).backgroundColor), pbg);
        const pLum = luminance(pbg);
        const cr = rgb => { const l = luminance(rgb); return (Math.max(l, pLum) + .05) / (Math.min(l, pLum) + .05); };
        const fillC = colour(s.backgroundColor);
        const fillRatio = fillC[3] >= 0.5 ? cr(over(fillC, pbg)) : 1;
        const bw = Math.max(parseFloat(s.borderTopWidth) || 0, parseFloat(s.borderBottomWidth) || 0, parseFloat(s.borderLeftWidth) || 0, parseFloat(s.borderRightWidth) || 0);
        const borderC = bw >= 0.75 ? colour(s.borderTopColor) : [0, 0, 0, 0];
        const borderRatio = borderC[3] >= 0.25 ? cr(over(borderC, pbg)) : 1;
        const ow = parseFloat(s.outlineWidth) || 0;
        const outlineC = ow >= 0.75 && s.outlineStyle !== 'none' ? colour(s.outlineColor) : [0, 0, 0, 0];
        const outlineRatio = outlineC[3] >= 0.25 ? cr(over(outlineC, pbg)) : 1;
        const bestRatio = Math.max(fillRatio, borderRatio, outlineRatio);
        if (bestRatio + .02 < 4.5) {
          add('high-contrast-border', 'review', el, 'Control lacks a >= 4.5:1 border or fill contrast against its surface in high-contrast mode.',
            { ratio: Math.round(bestRatio * 100) / 100, threshold: 4.5, borderWidth: bw, fillRatio: Math.round(fillRatio * 100) / 100, borderRatio: Math.round(borderRatio * 100) / 100 }, r);
        }
      }
      if (fit && outside(r)) add('outside-frame', 'error', el, 'Control is outside the required single-screen frame.');
      occlusion(el, r, true);
    }
  }
  if (reducedMotion) {
    for (const el of document.querySelectorAll('h1, h2, h3, main > section, main > article, [data-craft-id]')) {
      if (el.closest('[hidden], [aria-hidden="true"], template, noscript, dialog:not([open]), [role="tabpanel"][hidden]')) continue;
      if (isSrOnly(el)) continue;
      const cs = style(el);
      if (cs.display === 'none' || cs.visibility === 'hidden') continue;
      const r = el.getBoundingClientRect();
      if (r.width <= 0 || r.height <= 0) continue;
      const txt = (el.innerText || '').trim();
      if (!txt) continue;
      if (Number(cs.opacity) < 0.1) {
        add('reduced-motion-hidden', 'review', el, 'Primary content renders invisible (opacity < 0.1) under prefers-reduced-motion: reduce; keep finished state opacity: 1 in base CSS.',
          { opacity: Number(cs.opacity), textSample: txt.slice(0, 60) }, r);
      }
    }
  }
  for (const el of document.querySelectorAll('[hidden]')) {
    const cs = style(el);
    if (cs.display === 'none' || !visible(el)) continue;
    const hr = el.getBoundingClientRect();
    if (hr.width > 0 && hr.height > 0) {
      add('hidden-attribute-visible', 'error', el, 'Element has the HTML hidden attribute, but CSS overrides display so it remains visible.', { display: cs.display, tag: el.localName }, hr);
    }
  }
  const authoredSafeArea = el => {
    let usesSafeAreaPadding = false, hasRigidHeightWithoutSafeArea = false;
    const inspectDecl = decl => {
      if (!decl) return;
      const pb = decl.getPropertyValue('padding-bottom') || '', p = decl.getPropertyValue('padding') || '';
      if (/safe-area-inset-bottom/i.test(pb) || /safe-area-inset-bottom/i.test(p)) usesSafeAreaPadding = true;
      const h = decl.getPropertyValue('height') || '', mh = decl.getPropertyValue('max-height') || '';
      for (const hv of [h, mh]) {
        if (hv && !/^(auto|none|fit-content|min-content|max-content)$/i.test(hv.trim()) && !/safe-area-inset-bottom/i.test(hv)) {
          hasRigidHeightWithoutSafeArea = true;
        }
      }
    };
    const scanRules = list => {
      for (const rule of list || []) {
        if (rule instanceof CSSStyleRule) {
          try { if (el.matches(rule.selectorText)) inspectDecl(rule.style); } catch {}
        } else if (rule.cssRules) {
          if (rule.media?.mediaText && !matchMedia(rule.media.mediaText).matches) continue;
          scanRules(rule.cssRules);
        }
      }
    };
    for (const sheet of document.styleSheets) {
      try { scanRules(sheet.cssRules); } catch {}
    }
    inspectDecl(el.style);
    return { usesSafeAreaPadding, hasRigidHeightWithoutSafeArea };
  };
  for (const el of document.querySelectorAll('body *')) {
    const ps = style(el);
    if (ps.position !== 'fixed' || !visible(el)) continue;
    const pr = el.getBoundingClientRect();
    if (pr.width < innerWidth * 0.35 || pr.height <= 0 || pr.height > 160 || pr.bottom < innerHeight - 8) continue;
    const hasInteractive = [...el.querySelectorAll('button, a[href], [role="button"], [role="tab"]')].some(c => visible(c) && c.getBoundingClientRect().width > 0);
    if (!hasInteractive) continue;
    const sa = authoredSafeArea(el);
    if (width > 768 && !sa.usesSafeAreaPadding) continue;
    const pt = parseFloat(ps.paddingTop) || 0, pb = parseFloat(ps.paddingBottom) || 0;
    const bt = parseFloat(ps.borderTopWidth) || 0, bb = parseFloat(ps.borderBottomWidth) || 0;
    const innerH = pr.height - pt - pb - bt - bb;
    const safeAreaReserve = (sa.usesSafeAreaPadding && sa.hasRigidHeightWithoutSafeArea && ps.boxSizing === 'border-box') ? 34 : 0;
    const effectiveInnerH = innerH - safeAreaReserve;
    if (effectiveInnerH < 44) {
      add('fixed-bar-safe-area-clip', 'review', el, `Fixed bottom bar leaves only ${Math.round(effectiveInnerH * 10) / 10}px expected inner height (< 44px) after padding/borders${safeAreaReserve ? ' and 34px safe-area-inset-bottom reserve' : ''}, risking clipped touch targets.`,
        { height: Math.round(pr.height * 10) / 10, paddingTop: pt, paddingBottom: pb, innerHeight: Math.round(innerH * 10) / 10, safeAreaReserve, effectiveInnerHeight: Math.round(effectiveInnerH * 10) / 10 }, pr);
    }
  }
  if (width <= 480) {
    const hdr = document.querySelector('body > header, [role="banner"]');
    if (hdr && !hdr.querySelector('h1')) {
      const hr = hdr.getBoundingClientRect();
      if (hr.width > 0 && hr.height > 92 && hr.top < 40 && getComputedStyle(hdr).visibility !== 'hidden') {
        add('bloated-mobile-header', 'review', hdr, 'Mobile header exceeds 92px height; compact or collapse navigation.');
      }
    }
  }
  // Subjective aesthetic heuristics -> non-blocking advisory[] (never fails verify with needs-review).
  const h1El = [...document.querySelectorAll('h1')].find(el => el.getClientRects().length > 0 && visible(el) && !isSrOnly(el));
  if (h1El && document.querySelectorAll('section, article').length >= 3 && root.scrollHeight > height * 1.2) {
    const firstScreenHeadings = [...document.querySelectorAll('h1, h2')].filter(el => {
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0 && r.top < height && visible(el) && !isSrOnly(el);
    });
    const bodyParaSizes = [...document.querySelectorAll('p')]
      .filter(el => el.getBoundingClientRect().height > 0 && el.innerText.trim().length > 0 && visible(el) && !isSrOnly(el))
      .map(el => parseFloat(getComputedStyle(el).fontSize) || 0)
      .filter(px => px > 0)
      .sort((a, b) => a - b);
    if (firstScreenHeadings.length && bodyParaSizes.length) {
      const mid = Math.floor(bodyParaSizes.length / 2);
      const bodyPx = bodyParaSizes.length % 2 ? bodyParaSizes[mid] : (bodyParaSizes[mid - 1] + bodyParaSizes[mid]) / 2;
      const maxHeadingPx = Math.max(...firstScreenHeadings.map(el => parseFloat(getComputedStyle(el).fontSize) || 0));
      if (bodyPx > 0 && maxHeadingPx / bodyPx < 1.75) {
        addAdvisory('flat-hierarchy', h1El, `Display-to-body ratio (${(maxHeadingPx / bodyPx).toFixed(2)}x) is below 1.75x.`,
          { maxHeadingPx, medianBodyPx: bodyPx, paragraphCount: bodyParaSizes.length });
      }
    }
  }
  let crampedCount = 0;
  for (const el of document.querySelectorAll('body *')) {
    if (crampedCount >= 5) break;
    const s = getComputedStyle(el);
    if (s.textTransform !== 'uppercase' || s.visibility === 'hidden' || s.display === 'none' || isSrOnly(el)) continue;
    const fs = parseFloat(s.fontSize) || 16;
    if (fs > 14) continue;
    const ls = s.letterSpacing === 'normal' ? 0 : (parseFloat(s.letterSpacing) || 0);
    if (ls >= 0.3) continue;
    const direct = [...el.childNodes].filter(n => n.nodeType === 3).map(n => n.textContent).join('').trim();
    if (direct.replace(/[^\p{L}]/gu, '').length > 6 && el.getClientRects().length > 0) {
      addAdvisory('cramped-uppercase', el, 'Small uppercase text (<=14px) has letter-spacing below 0.3px.');
      crampedCount++;
    }
  }
  const topSections = [...document.querySelectorAll('main > section, body > section')].filter(sec => sec.getClientRects().length > 0 && getComputedStyle(sec).visibility !== 'hidden');
  if (topSections.length >= 4) {
    const isUniformCardGrid = sec => {
      if (sec.querySelector('table')) return false;
      const containers = [sec, ...sec.querySelectorAll('div, ul')];
      for (const box of containers) {
        const st = getComputedStyle(box);
        if (!/grid|flex/.test(st.display)) continue;
        const kids = [...box.children].filter(k => k.getBoundingClientRect().width > 40 && k.getBoundingClientRect().height > 40);
        if (kids.length < 3) continue;
        const rects = kids.map(k => k.getBoundingClientRect());
        const sameRow = rects.filter(r => Math.abs(r.top - rects[0].top) <= 8).length >= 2;
        const uniform = rects.every(r => Math.abs(r.width - rects[0].width) <= 24 && Math.abs(r.height - rects[0].height) <= 40);
        if (sameRow && uniform) return true;
      }
      return false;
    };
    let streak = 0;
    for (let i = 0; i < topSections.length; i++) {
      if (isUniformCardGrid(topSections[i])) {
        streak++;
        if (streak === 3) addAdvisory('card-grid-monotony', topSections[i - 2], 'Three or more consecutive sections use uniform multi-column card grids.');
      } else {
        streak = 0;
      }
    }
  }
  const bodyBg = colour(style(document.body).backgroundColor);
  const htmlBg = colour(style(document.documentElement).backgroundColor);
  const docBg = bodyBg[3] >= 0.92 ? bodyBg : htmlBg[3] >= 0.92 ? htmlBg : [255, 255, 255, 1];
  const docL = oklabL(docBg);
  if (document.querySelectorAll('section, article, aside, [data-craft-id]').length >= 4) {
    let bleedCount = 0, weakCount = 0, sunkenCount = 0;
    const bleedKeys = new Set(), weakKeys = new Set(), sunkenKeys = new Set();
    for (const el of document.querySelectorAll('body *')) {
      if (bleedCount >= 3 && weakCount >= 3 && sunkenCount >= 3) break;
      if (el.closest('script,style,noscript,svg') || !visible(el)) continue;
      const r = el.getBoundingClientRect();
      if (r.width < 120 || r.height < 36) continue;
      const es = style(el);
      if (es.backgroundImage !== 'none') continue;
      const elBg = colour(es.backgroundColor);
      if (elBg[3] < 0.92) continue;
      const elL = oklabL(elBg);
      const structKey = el.localName + '|' + [...el.classList].sort().join('.');
      if (bleedCount < 3 && r.height >= 38 && !bleedKeys.has(structKey) &&
          !(el.matches('button, input, select, textarea, a, label, summary, [role="button"], [role="tab"], [role="switch"]') ||
            el.closest('button, a, label'))) {
        const rgbDiffDoc = Math.abs(elBg[0] - docBg[0]) + Math.abs(elBg[1] - docBg[1]) + Math.abs(elBg[2] - docBg[2]);
        if (Math.abs(elL - docL) < 0.008 && rgbDiffDoc < 6) {
          let surfaceParent = null;
          for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
            const pBg = colour(style(p).backgroundColor);
            if (pBg[3] >= 0.92) {
              const parentDeltaDoc = Math.abs(oklabL(pBg) - docL);
              if (parentDeltaDoc >= 0.025 && parentDeltaDoc < 0.30) { surfaceParent = p; break; }
              if (parentDeltaDoc >= 0.30) break;
            }
          }
          if (surfaceParent) {
            bleedKeys.add(structKey);
            addAdvisory('canvas-bleed-through', el, 'Nested region inside --surface reuses the outer canvas color; keep it transparent with 1px solid var(--border) dividers or use a subtle --surface-2 (L_bg <= L_surface2 <= L_surface).', { parent: selector(surfaceParent) }, r);
            bleedCount++;
          }
        }
      }
      if (sunkenCount < 3 && docL >= 0.85 && !sunkenKeys.has(structKey) && r.width >= 150 && r.height >= 44 &&
          !(el.matches('button, input, select, textarea, a, label, summary, code, pre, kbd, th, td, tr, thead, [role="button"], [role="tab"], [role="switch"], [role="tablist"], [role="radiogroup"]') ||
            el.closest('button, a, label, summary, pre, code, thead, [role="tablist"]') ||
            (r.height <= 64 && el.querySelector('input, select, textarea') && !el.querySelector('table, svg[width], article, section')))) {
        const chromaSpread = Math.max(elBg[0], elBg[1], elBg[2]) - Math.min(elBg[0], elBg[1], elBg[2]);
        if (chromaSpread < 35 && elL < docL - 0.012 && elL > 0.50) {
          let elevatedParent = null;
          for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
            const pBg = colour(style(p).backgroundColor);
            if (pBg[3] >= 0.92) {
              const pL = oklabL(pBg);
              if (Math.abs(pL - docL) >= 0.30 || pL <= docL + 0.01 || pL < 0.94) break;
              elevatedParent = p;
              break;
            }
          }
          if (elevatedParent) {
            sunkenKeys.add(structKey);
            addAdvisory('sunken-inner-surface', el, 'Nested neutral container inside an elevated card is darker than the page canvas (L_el < L_bg); keep it transparent or use L_bg <= L_surface2 <= L_surface.', { parent: selector(elevatedParent) }, r);
            sunkenCount++;
          }
        }
      }
      if (weakCount < 3 && !weakKeys.has(structKey) && r.width >= 180 && r.height >= 80 &&
          parseFloat(es.paddingTop) >= 10 && parseFloat(es.paddingLeft) >= 10) {
        let parentBg = docBg;
        for (let p = el.parentElement; p; p = p.parentElement) {
          const pBg = colour(style(p).backgroundColor);
          if (pBg[3] >= 0.92) { parentBg = pBg; break; }
          if (p === document.body) break;
        }
        const parentL = oklabL(parentBg);
        const rgbDist = Math.abs(elBg[0] - parentBg[0]) + Math.abs(elBg[1] - parentBg[1]) + Math.abs(elBg[2] - parentBg[2]);
        if (rgbDist >= 3 && Math.abs(elL - parentL) < 0.026 && es.boxShadow === 'none') {
          const hasCrispBorder = ['Top', 'Right', 'Bottom', 'Left'].some(side => {
            const bw = parseFloat(es['border' + side + 'Width']) || 0;
            if (bw < 1 || es['border' + side + 'Style'] === 'none') return false;
            const bc = colour(es['border' + side + 'Color']);
            const composited = over(bc, parentBg);
            return Math.abs(oklabL(composited) - parentL) >= 0.055;
          });
          if (!hasCrispBorder) {
            weakKeys.add(structKey);
            addAdvisory('weak-surface-separation', el, 'Container surface differs from its parent by less than 0.026 OKLab L without a crisp border or shadow.',
              { deltaL: Math.round(Math.abs(elL - parentL) * 1000) / 1000 }, r);
            weakCount++;
          }
        }
      }
    }
    const solidButtons = [];
    const bgLOf = node => {
      for (let p = node; p; p = p.parentElement) {
        const bg = colour(style(p).backgroundColor);
        if (bg[3] >= 0.92) return oklabL(bg);
      }
      return docL;
    };
    const cardOf = node => {
      for (let p = node; p && p !== document.body && p !== document.documentElement; p = p.parentElement) {
        if (p.matches('article, form, dialog, aside, header, footer, li, tr')) return p;
        const ps = style(p);
        const hasBorder = ['Top', 'Right', 'Bottom', 'Left'].some(s => (parseFloat(ps['border' + s + 'Width']) || 0) >= 1 && ps['border' + s + 'Style'] !== 'none');
        if (hasBorder || ps.boxShadow !== 'none' || colour(ps.backgroundColor)[3] >= 0.92) return p;
        const parent = p.parentElement;
        if (parent && parent !== document.body && parent !== document.documentElement) {
          const pds = style(parent);
          const isGrid = (pds.display === 'grid' || pds.display === 'inline-grid') && pds.gridTemplateColumns.trim().split(/\s+/).filter(Boolean).length >= 2;
          const isFlex = pds.display === 'flex' || pds.display === 'inline-flex';
          if ((isGrid || isFlex) && (p.querySelector('h1, h2, h3, h4, h5, h6') || p.getBoundingClientRect().height >= 120)) {
            if ([...parent.children].some(c => c !== p && c.getBoundingClientRect().height >= 120)) return p;
          }
        }
      }
      return null;
    };
    const isFilterOrTabGroup = group => {
      if (!group) return false;
      const role = (group.getAttribute('role') || '').toLowerCase();
      if (['tablist', 'radiogroup', 'listbox', 'menu', 'menubar'].includes(role)) return true;
      if (group.hasAttribute('data-filters') || group.hasAttribute('data-filter-group') || group.hasAttribute('data-tabs')) return true;
      const hint = `${group.getAttribute('aria-label') || ''} ${typeof group.className === 'string' ? group.className : ''} ${group.id || ''}`;
      return /\b(?:filters?|filter-bar|filter-group|segmented|tabs?|tablist|chips?|pills?|toggles?|view-switch(?:er)?|sort-bar)\b/i.test(hint);
    };
    const isFilterOrTabControl = btn => {
      const role = (btn.getAttribute('role') || '').toLowerCase();
      if (['tab', 'radio', 'switch', 'option', 'menuitem', 'checkbox'].includes(role)) return true;
      if (btn.hasAttribute('aria-pressed') || btn.hasAttribute('aria-selected') || btn.hasAttribute('aria-checked')) return true;
      if (btn.hasAttribute('data-filter') || btn.hasAttribute('data-tab') || btn.hasAttribute('data-view')) return true;
      if (btn.closest('[role="tablist"], [role="radiogroup"], [role="listbox"], [role="menu"], [data-tabs], .tabs, [data-filters], [data-filter-group]')) return true;
      return isFilterOrTabGroup(btn.parentElement);
    };
    for (const btn of document.querySelectorAll('button, a[href], [role="button"], input[type="submit"], input[type="button"]')) {
      if (!visible(btn) || isFilterOrTabControl(btn)) continue;
      const br = btn.getBoundingClientRect();
      if (br.height < 34 || br.width < 110) continue;
      // Exclude full-card wrapper links from button CTA detection.
      if (btn.localName === 'a' && (br.height > 96 || btn.querySelector('h1, h2, h3, h4, article, section, table'))) continue;
      const btnBg = colour(style(btn).backgroundColor);
      if (btnBg[3] < 0.85) continue;
      const containerL = bgLOf(btn.parentElement);
      if (Math.abs(oklabL(btnBg) - containerL) >= 0.22) solidButtons.push({ btn, br, parent: btn.parentElement, card: cardOf(btn.parentElement) });
    }
    let competingCount = 0;
    const reportedGroups = new Set();
    for (let i = 0; i < solidButtons.length && competingCount < 3; i++) {
      for (let j = i + 1; j < solidButtons.length && competingCount < 3; j++) {
        const a = solidButtons[i], b = solidButtons[j];
        const sameParent = a.parent && a.parent === b.parent;
        const sameCard = a.card && a.card === b.card;
        const dx = Math.max(0, a.br.left - b.br.right, b.br.left - a.br.right);
        const dy = Math.max(0, a.br.top - b.br.bottom, b.br.top - a.br.bottom);
        const dist = Math.hypot(dx, dy);
        if (sameParent || (sameCard && dist <= 28)) {
          const target = (sameParent ? a.parent : a.card) || b.btn;
          if (!reportedGroups.has(target) && !isFilterOrTabGroup(target)) {
            reportedGroups.add(target);
            addAdvisory('competing-solid-actions', target, 'Multiple solid high-contrast action buttons appear in the same group; keep at most one solid CTA and outline secondary/destructive buttons.');
            competingCount++;
          }
        }
      }
    }
    // Anti-wireframe craft advisories (non-blocking).
    if (!highContrast) {
      if (innerWidth >= 1024) {
        const borderedHeroBoxes = [];
        for (const el of document.querySelectorAll('div, section, article, aside, form, nav, button, a, input, svg')) {
          if (!visible(el) || el.matches('tr, td, th, table, thead, tbody')) continue;
          const r = el.getBoundingClientRect();
          if (r.top + scrollY >= 900 || r.width < 60 || r.height < 28) continue;
          const es = style(el);
          if (es.boxShadow !== 'none' || es.backgroundImage !== 'none') continue;
          const fourSides = ['Top', 'Right', 'Bottom', 'Left'].every(side => {
            const bw = parseFloat(es['border' + side + 'Width']) || 0;
            if (bw < 1 || es['border' + side + 'Style'] === 'none') return false;
            return colour(es['border' + side + 'Color'])[3] >= 0.4;
          });
          if (fourSides) borderedHeroBoxes.push(el);
        }
        if (borderedHeroBoxes.length >= 6) {
          addAdvisory('border-box-soup', borderedHeroBoxes[0], `Opening desktop viewport stacks ${borderedHeroBoxes.length} flat 4-sided bordered boxes with no elevation or surface texture; replace nested borders with tonal separation, whitespace, or craft depth.`, { count: borderedHeroBoxes.length });
        }
        const docH = Math.max(document.documentElement.scrollHeight, document.body?.scrollHeight || 0);
        if (docH >= 1400) {
          const hasVisibleImg = [...document.querySelectorAll('img, picture, video, canvas')].some(n => visible(n) && n.getBoundingClientRect().width >= 80 && n.getBoundingClientRect().height >= 60);
          let hasShadow = false, hasGradOrPattern = Boolean(document.querySelector('svg pattern, svg linearGradient, svg radialGradient'));
          const nonZeroRadii = new Set();
          for (const el of document.querySelectorAll('body, main, header, section, article, div, aside, footer, button, a')) {
            if (!visible(el)) continue;
            const es = style(el);
            if (es.boxShadow !== 'none') hasShadow = true;
            if (es.backgroundImage !== 'none' && /(?:gradient|url\()/i.test(es.backgroundImage)) hasGradOrPattern = true;
            const rad = parseFloat(es.borderTopLeftRadius) || 0;
            if (rad >= 2 && rad < 900) nonZeroRadii.add(Math.round(rad));
          }
          if (!hasVisibleImg && !hasShadow && !hasGradOrPattern && nonZeroRadii.size <= 1) {
            addAdvisory('flat-materiality', document.querySelector('main, header') || document.body, 'Full page has zero photography, zero elevation shadows, zero gradients/patterns, and <= 1 corner radius — inspect visually to confirm intentional minimalism rather than flat wireframe.', { images: 0, shadows: 0, gradientsOrPatterns: 0, uniqueRadii: nonZeroRadii.size });
          }
        }
        // Duplicate button-styled CTA labels inside the opening viewport (e.g. same "Reserve a board" button in header + hero).
        if (!fit) {
          const seenCtaLabels = new Map();
          for (const el of document.querySelectorAll('button, a[href]')) {
            if (!visible(el) || el.matches('[role="tab"]')) continue;
            const r = el.getBoundingClientRect();
            if (r.top + scrollY >= height || r.bottom + scrollY > height + 36 || r.width < 56 || r.height < 34) continue;
            const es = style(el);
            const hasFill = colour(es.backgroundColor)[3] >= 0.2;
            const hasFourBorders = ['Top', 'Right', 'Bottom', 'Left'].every(side => {
              const bw = parseFloat(es['border' + side + 'Width']) || 0;
              return bw >= 1 && es['border' + side + 'Style'] !== 'none' && colour(es['border' + side + 'Color'])[3] >= 0.25;
            });
            if (el.localName === 'a' && !hasFill && !hasFourBorders) continue;
            const rawLabel = (el.innerText || '').trim().replace(/\s+/g, ' ');
            const norm = rawLabel.toLowerCase();
            if (norm.length < 4 || norm.length > 48) continue;
            const list = seenCtaLabels.get(norm) ?? [];
            list.push({ el, r, rawLabel, inHeader: Boolean(el.closest('header, nav')) });
            seenCtaLabels.set(norm, list);
          }
          for (const [, items] of seenCtaLabels) {
            if (items.length < 2) continue;
            const distinctParents = new Set(items.map(i => i.el.parentElement));
            if (distinctParents.size < 2) continue;
            addAdvisory('duplicate-viewport-cta', items[0].el,
              `Opening viewport repeats the same button CTA ("${items[0].rawLabel}") ${items.length} times; keep the primary CTA once in the hero and leave top navigation as quiet links.`,
              { label: items[0].rawLabel, count: items.length }, items[0].r);
            break;
          }
        }
        // Cramped multi-column prose strips (e.g. 4-col schedule trapped inside a narrow sub-column).
        if (!fit) {
          let crampedCount = 0;
          for (const el of document.querySelectorAll('main div, main section, main ul, main ol, section div')) {
            if (crampedCount >= 4 || !visible(el) || el.closest('nav, header, table, [role="tablist"], aside')) continue;
            const es = style(el);
            if (!es.display.includes('grid') && !es.display.includes('flex')) continue;
            const cr = el.getBoundingClientRect();
            if (cr.width < 300 || cr.height < 64) continue;
            const kids = [...el.children].filter(c => visible(c) && !c.matches('script, style, template'));
            if (kids.length < 3 || kids.length > 8) continue;
            const kRects = kids.map(c => ({ el: c, r: c.getBoundingClientRect(), txt: (c.innerText || '').trim() }));
            const firstTop = kRects[0].r.top;
            const firstRow = kRects.filter(k => Math.abs(k.r.top - firstTop) <= 48 && k.r.width >= 40);
            if (firstRow.length < 3) continue;
            const proseCols = firstRow.filter(k => k.txt.length >= 42 && k.txt.split(/\s+/).length >= 6 && k.r.height >= 64);
            if (proseCols.length < 3) continue;
            const avgColW = firstRow.reduce((s, k) => s + k.r.width, 0) / firstRow.length;
            const band = el.closest('section, main') || document.body;
            const bandW = band ? Math.max(band.getBoundingClientRect().width, innerWidth * 0.7) : innerWidth;
            const widthRatio = cr.width / bandW;
            const trapped4Col = firstRow.length >= 4 && avgColW < 210 && widthRatio < 0.72;
            const severelyNarrow = avgColW < 165;
            if (trapped4Col || severelyNarrow) {
              add('cramped-multi-column', 'review', el,
                trapped4Col
                  ? `${firstRow.length}-column prose strip (~${Math.round(avgColW)}px/col) is squeezed inside a narrow sub-column (${Math.round(cr.width)}px vs ${Math.round(bandW)}px section width); promote wide multi-column bands to full container width.`
                  : `${firstRow.length}-column prose row is severely cramped (~${Math.round(avgColW)}px/col on ${innerWidth}px desktop); widen container or reduce column count.`,
                { columns: firstRow.length, avgColWidth: Math.round(avgColW), containerWidth: Math.round(cr.width), sectionWidth: Math.round(bandW) }, cr);
              crampedCount++;
            }
          }
          // Lopsided 2-column content grids leaving a tall dead blank column beside stacked sibling blocks.
          let voidCount = 0;
          const paintedContentBottom = root => {
            const rr = root.getBoundingClientRect();
            let maxB = rr.top;
            const nodes = [root, ...root.querySelectorAll('*')];
            for (const n of nodes) {
              if (!visible(n)) continue;
              const nr = n.getBoundingClientRect();
              if (nr.width < 12 || nr.height < 8) continue;
              const isLeafVisual = n.matches('img, svg, canvas, video, figure, input, button, table, hr');
              const hasOwnText = [...n.childNodes].some(ch => ch.nodeType === 3 && ch.textContent.trim().length > 0);
              if (isLeafVisual || hasOwnText) {
                if (nr.bottom > maxB) maxB = nr.bottom;
              }
            }
            return Math.max(0, maxB - rr.top);
          };
          for (const el of document.querySelectorAll('main div, main section, section div')) {
            if (voidCount >= 3 || !visible(el) || el.closest('header, nav, footer, aside')) continue;
            const es = style(el);
            if (!es.display.includes('grid')) continue;
            if (/center|end/.test(es.alignItems || '')) continue;
            const er = el.getBoundingClientRect();
            if (er.top + scrollY < 320 || er.width < 760) continue;
            const kids = [...el.children].filter(c => visible(c) && !c.matches('script, style, template, nav, aside'));
            if (kids.length !== 2) continue;
            const [c0, c1] = kids;
            const r0 = c0.getBoundingClientRect(), r1 = c1.getBoundingClientRect();
            if (Math.abs(r0.top - r1.top) > 60) continue;
            const horizSeparated = r0.right <= r1.left + 8 || r1.right <= r0.left + 8;
            if (!horizSeparated) continue;
            if (style(c0).position === 'sticky' || style(c1).position === 'sticky') continue;
            const h0 = paintedContentBottom(c0), h1 = paintedContentBottom(c1);
            const shortCol = h0 <= h1 ? c0 : c1;
            const tallCol = h0 <= h1 ? c1 : c0;
            const shortH = Math.min(h0, h1), tallH = Math.max(h0, h1);
            const voidH = tallH - shortH;
            const tallKids = [...tallCol.children].filter(c => visible(c) && c.getBoundingClientRect().height >= 40);
            if (shortH >= 48 && (shortCol.innerText || '').trim().length >= 40 && tallKids.length >= 2 && voidH >= 380 && tallH / shortH >= 2.0) {
              const sev = (voidH >= 440 && tallH / shortH >= 2.15) ? 'review' : 'advisory';
              const msg = `Asymmetric 2-column grid leaves a ~${Math.round(voidH)}px dead vertical void below the shorter column (${Math.round(shortH)}px vs ${Math.round(tallH)}px); move lower stacked blocks out to full width or balance rail height.`;
              if (sev === 'review') add('lopsided-grid-void', 'review', el, msg, { shortHeight: Math.round(shortH), tallHeight: Math.round(tallH), voidHeight: Math.round(voidH) }, er);
              else addAdvisory('lopsided-grid-void', el, msg, { shortHeight: Math.round(shortH), tallHeight: Math.round(tallH), voidHeight: Math.round(voidH) }, er);
              voidCount++;
            }
          }
        }
      }
      if (innerWidth <= 480) {
        const heroRegion = document.querySelector('main > section, header + main > section, header');
        if (heroRegion) {
          const heroVisual = [...heroRegion.querySelectorAll('img, svg, canvas, video')].find(n => {
            if (!visible(n) || n.getAttribute('aria-hidden') === 'true') return false;
            const nr = n.getBoundingClientRect();
            return nr.width >= 150 && nr.height >= 120;
          });
          if (heroVisual) {
            const vr = heroVisual.getBoundingClientRect();
            const docTop = Math.round(vr.top + scrollY);
            if (docTop >= 820) {
              addAdvisory('hero-visual-below-fold-mobile', heroVisual, `Primary hero visual starts at y=${docTop}px (below 844px fold on mobile); tighten hero spacing or reorder so the visual lands above the fold.`, { y: docTop }, vr);
            }
          }
        }
      }
    }
  }
  let primSvgCount = 0, svgOverlapCount = 0, svgCollisionCount = 0;
  const segHitsBox = (seg, x1, y1, x2, y2) => {
    const dx = seg.x2 - seg.x1, dy = seg.y2 - seg.y1;
    let t0 = 0, t1 = 1;
    const clip = (p, q) => {
      if (p === 0) return q >= 0;
      const r = q / p;
      if (p < 0) { if (r > t1) return false; if (r > t0) t0 = r; }
      else { if (r < t0) return false; if (r < t1) t1 = r; }
      return true;
    };
    return clip(-dx, seg.x1 - x1) && clip(dx, x2 - seg.x1) && clip(-dy, seg.y1 - y1) && clip(dy, y2 - seg.y1);
  };
  for (const svg of document.querySelectorAll('svg')) {
    if (svg.getAttribute('aria-hidden') === 'true' || !visible(svg)) continue;
    const sr = svg.getBoundingClientRect();
    if (sr.width < 100 || sr.height < 40) continue;
    if (primSvgCount < 3) {
      let flaggedPrim = false;
      if (sr.width >= 220 && sr.height >= 130) {
        const primitives = svg.querySelectorAll('path, line, polyline, polygon, rect, circle, ellipse, text, use').length;
        if (primitives < 12) {
          addAdvisory('primitive-svg', svg, `Large diagram/chart SVG has only ${primitives} primitives; enrich with gridlines, stroke hierarchy, hatching/bands, and callouts.`, { primitives }, sr);
          primSvgCount++; flaggedPrim = true;
        } else {
          const rects = svg.querySelectorAll('rect').length;
          const nonRectShapes = svg.querySelectorAll('path, circle, ellipse, polygon, polyline').length;
          const lines = svg.querySelectorAll('line').length;
          const geoCount = rects + nonRectShapes + lines;
          if (geoCount > 0 && rects / geoCount > 0.8 && nonRectShapes === 0 && lines < 3) {
            addAdvisory('primitive-svg', svg, 'Large diagram/chart SVG is box-only (mostly <rect> without paths, curves, circles, or >= 3 lines); enrich with structural geometry.', { rects, geoCount, lines }, sr);
            primSvgCount++; flaggedPrim = true;
          }
        }
      }
      if (!flaggedPrim) {
        const vb = svg.viewBox?.baseVal;
        const scale = vb && vb.width > 0 && vb.height > 0 ? Math.min(sr.width / vb.width, sr.height / vb.height) : 1;
        for (const t of svg.querySelectorAll('text')) {
          if (t.closest('svg') !== svg || !t.textContent?.trim() || !visible(t)) continue;
          const tr = t.getBoundingClientRect();
          if (tr.width <= 0 || tr.height <= 0) continue;
          const fsAttr = parseFloat(style(t).fontSize) || 0;
          const screenFs = fsAttr > 0 ? fsAttr * scale : tr.height;
          const effectivePx = Math.min(screenFs, tr.height);
          if (effectivePx < 9.5) {
            addAdvisory('primitive-svg', svg, `SVG contains unreadable tiny <text> label (~${Math.round(effectivePx * 10) / 10}px < 9.5px).`, { text: t.textContent.trim().slice(0, 40), screenFontPx: Math.round(screenFs * 10) / 10 }, sr);
            primSvgCount++;
            break;
          }
        }
      }
    }
    if (sr.width >= 180 && sr.height >= 80 && (svgOverlapCount < 3 || svgCollisionCount < 3)) {
      const textNodes = [];
      for (const t of svg.querySelectorAll('text')) {
        if (t.closest('svg') !== svg || !t.textContent?.trim() || !visible(t)) continue;
        const tr = t.getBoundingClientRect();
        if (tr.width > 0 && tr.height > 0) {
          const ts = style(t);
          const poFirst = (ts.paintOrder || '').trim().toLowerCase().split(/\s+/)[0];
          const ctm = typeof t.getScreenCTM === 'function' ? t.getScreenCTM() : null;
          const ctmScale = ctm ? Math.min(Math.hypot(ctm.a, ctm.b), Math.hypot(ctm.c, ctm.d)) : 1;
          const haloW = (parseFloat(ts.strokeWidth) || 0) * (ctmScale > 0 ? ctmScale : 1);
          const haloOp = parseFloat(ts.strokeOpacity);
          let textAncestorOp = 1;
          for (let p = t; p && p !== svg.parentElement; p = p.parentElement) {
            const po = parseFloat(style(p).opacity);
            if (!Number.isNaN(po)) textAncestorOp *= po;
          }
          const strokeCol = ts.stroke && ts.stroke !== 'none' && ts.stroke !== 'transparent' ? colour(ts.stroke) : null;
          const fillCol = ts.fill && ts.fill !== 'none' && ts.fill !== 'transparent' ? colour(ts.fill) : null;
          const haloAlpha = strokeCol ? strokeCol[3] * (Number.isNaN(haloOp) ? 1 : haloOp) * textAncestorOp : 0;
          const noDash = !ts.strokeDasharray || ts.strokeDasharray === 'none';
          const distinctColor = Boolean(strokeCol && (!fillCol || Math.abs(strokeCol[0] - fillCol[0]) + Math.abs(strokeCol[1] - fillCol[1]) + Math.abs(strokeCol[2] - fillCol[2]) > 24));
          const hasStrokeHalo = poFirst === 'stroke' && haloW >= 2 && haloAlpha >= 0.85 && noDash && distinctColor;
          textNodes.push({ el: t, r: tr, text: t.textContent.trim().slice(0, 40), hasStrokeHalo });
        }
      }
      if (svgOverlapCount < 3 && textNodes.length >= 2) {
        let overlapped = false;
        for (let i = 0; i < textNodes.length && !overlapped; i++) {
          for (let j = i + 1; j < textNodes.length; j++) {
            const a = textNodes[i].r, b = textNodes[j].r;
            const ox = Math.min(a.right, b.right) - Math.max(a.left, b.left);
            const oy = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
            if (ox > 3 && oy > 3) {
              add('svg-label-overlap', 'review', svg, 'Two SVG <text> labels overlap each other.', { first: textNodes[i].text, second: textNodes[j].text, overlapX: Math.round(ox * 10) / 10, overlapY: Math.round(oy * 10) / 10 }, sr);
              svgOverlapCount++;
              overlapped = true;
              break;
            }
          }
        }
      }
      if (svgCollisionCount < 3 && textNodes.length >= 1) {
        const rectInfos = [];
        for (const rect of svg.querySelectorAll('rect')) {
          if (rect.closest('svg') !== svg || !visible(rect)) continue;
          const rr = rect.getBoundingClientRect();
          if (rr.width <= 0 || rr.height <= 0) continue;
          const rs = style(rect);
          const fillOp = parseFloat(rs.fillOpacity);
          let ancestorOp = 1;
          for (let p = rect; p && p !== svg.parentElement; p = p.parentElement) {
            const po = parseFloat(style(p).opacity);
            if (!Number.isNaN(po)) ancestorOp *= po;
          }
          const fillAlpha = colour(rs.fill)[3] * (Number.isNaN(fillOp) ? 1 : fillOp) * ancestorOp;
          const opaqueFill = Boolean(rs.fill && rs.fill !== 'none' && rs.fill !== 'transparent' && rs.fill !== 'rgba(0, 0, 0, 0)' && fillAlpha >= 0.85);
          const strokeW = parseFloat(rs.strokeWidth) || 0;
          const strokeOp = parseFloat(rs.strokeOpacity);
          const strokeAlpha = rs.stroke && rs.stroke !== 'none' && rs.stroke !== 'transparent'
            ? colour(rs.stroke)[3] * (Number.isNaN(strokeOp) ? 1 : strokeOp) * ancestorOp : 0;
          const hasStroke = Boolean(strokeW > 0 && strokeAlpha > 0.25);
          rectInfos.push({ el: rect, r: rr, opaqueFill, hasStroke });
        }
        const lineSegs = [];
        for (const line of svg.querySelectorAll('line')) {
          if (line.closest('svg') !== svg || !visible(line)) continue;
          const ls = style(line);
          const strokeW = parseFloat(ls.strokeWidth) || 0;
          const strokeOp = parseFloat(ls.strokeOpacity);
          let lineAncestorOp = 1;
          for (let p = line; p && p !== svg.parentElement; p = p.parentElement) {
            const po = parseFloat(style(p).opacity);
            if (!Number.isNaN(po)) lineAncestorOp *= po;
          }
          if (!ls.stroke || ls.stroke === 'none' || ls.stroke === 'transparent' || strokeW <= 0) continue;
          const strokeAlpha = colour(ls.stroke)[3] * (Number.isNaN(strokeOp) ? 1 : strokeOp) * lineAncestorOp;
          if (strokeAlpha < 0.4) continue;
          if (ls.strokeDasharray && ls.strokeDasharray !== 'none') continue;
          const ctm = typeof line.getScreenCTM === 'function' ? line.getScreenCTM() : null;
          if (!ctm) continue;
          const lx1 = line.x1?.baseVal?.value ?? 0, ly1 = line.y1?.baseVal?.value ?? 0;
          const lx2 = line.x2?.baseVal?.value ?? 0, ly2 = line.y2?.baseVal?.value ?? 0;
          const x1 = ctm.a * lx1 + ctm.c * ly1 + ctm.e, y1 = ctm.b * lx1 + ctm.d * ly1 + ctm.f;
          const x2 = ctm.a * lx2 + ctm.c * ly2 + ctm.e, y2 = ctm.b * lx2 + ctm.d * ly2 + ctm.f;
          if (Math.hypot(x2 - x1, y2 - y1) > 20) lineSegs.push({ el: line, x1, y1, x2, y2 });
        }
        for (const tn of textNodes) {
          const labelPills = rectInfos.filter(ri => ri.opaqueFill &&
            ri.r.left <= tn.r.left + 1 && ri.r.right >= tn.r.right - 1 &&
            ri.r.top <= tn.r.top + 1 && ri.r.bottom >= tn.r.bottom - 1 &&
            Boolean(ri.el.compareDocumentPosition(tn.el) & Node.DOCUMENT_POSITION_FOLLOWING));
          const shielded = obstacleEl =>
            (tn.hasStrokeHalo && Boolean(obstacleEl.compareDocumentPosition(tn.el) & Node.DOCUMENT_POSITION_FOLLOWING)) ||
            labelPills.some(pill => Boolean(obstacleEl.compareDocumentPosition(pill.el) & Node.DOCUMENT_POSITION_FOLLOWING));
          let hit = null;
          for (const ri of rectInfos) {
            if (!ri.hasStroke || ri.r.width < 16 || ri.r.height < 16) continue;
            if (ri.r.width >= sr.width * 0.96 && ri.r.height >= sr.height * 0.96) continue;
            if (shielded(ri.el)) continue;
            if (tn.r.right <= ri.r.left + 1 || tn.r.left >= ri.r.right - 1 || tn.r.bottom <= ri.r.top + 1 || tn.r.top >= ri.r.bottom - 1) continue;
            if (tn.r.left >= ri.r.left + 1 && tn.r.right <= ri.r.right - 1 && tn.r.top >= ri.r.top + 1 && tn.r.bottom <= ri.r.bottom - 1) continue;
            const hitsHorizWall = (tn.r.left < ri.r.left - 0.5 && tn.r.right > ri.r.left + 2) || (tn.r.left < ri.r.right - 2 && tn.r.right > ri.r.right + 0.5);
            const hitsVertWall = (tn.r.top < ri.r.top - 0.5 && tn.r.bottom > ri.r.top + 2) || (tn.r.top < ri.r.bottom - 2 && tn.r.bottom > ri.r.bottom + 0.5);
            if (hitsHorizWall || hitsVertWall) {
              hit = { kind: 'rect-border', text: tn.text };
              break;
            }
          }
          if (!hit && lineSegs.length) {
            const cx1 = tn.r.left + Math.min(4, tn.r.width * 0.2), cx2 = tn.r.right - Math.min(4, tn.r.width * 0.2);
            const cy1 = tn.r.top + Math.min(3, tn.r.height * 0.2), cy2 = tn.r.bottom - Math.min(3, tn.r.height * 0.2);
            if (cx2 > cx1 && cy2 > cy1 && lineSegs.some(seg => !shielded(seg.el) && segHitsBox(seg, cx1, cy1, cx2, cy2))) {
              hit = { kind: 'solid-line', text: tn.text };
            }
          }
          if (hit) {
            add('svg-label-collision', 'review', svg, 'SVG <text> label crosses a structural <rect> border or solid <line> without an opaque <rect> pill or paint-order: stroke halo.', hit, sr);
            svgCollisionCount++;
            break;
          }
        }
      }
    }
  }
  let hasDarkCss = false;
  let hasHighContrastCss = false;
  let hasHighContrastAttrCss = false;
  const declaredThemes = new Set();
  const fontFaceSources = [];
  const scanSheetRules = (list, sheetBase) => {
    for (const rule of list || []) {
      if (rule instanceof CSSStyleRule) {
        if (rule.style.length > 0) {
          if (!hasDarkCss && /\[data-theme\s*=\s*["']?dark["']?\]/i.test(rule.selectorText)) {
            hasDarkCss = true;
          }
          if (!hasHighContrastAttrCss && /\[data-theme\s*=\s*["']?high-contrast["']?\]/i.test(rule.selectorText)) {
            hasHighContrastAttrCss = true;
            hasHighContrastCss = true;
          }
          for (const tm of rule.selectorText.matchAll(/\[data-theme\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\]]+))\]/gi)) {
            const tid = (tm[1] ?? tm[2] ?? tm[3] ?? '').trim().toLowerCase();
            if (/^[a-z0-9][a-z0-9_-]{0,63}$/.test(tid)) declaredThemes.add(tid);
          }
        }
        const bgRaw = (rule.style.getPropertyValue('background-image') || '') + ' ' + (rule.style.getPropertyValue('background') || '');
        if (/url\(/i.test(bgRaw)) {
          for (const u of extractCssUrls(bgRaw)) {
            const bad = classifyRawImageUrl(u, sheetBase);
            if (!bad) continue;
            let matchedEls = [];
            try { matchedEls = [...document.querySelectorAll(rule.selectorText)].slice(0, 5); } catch {}
            if (!matchedEls.length && /::?(?:before|after|backdrop|marker|first-line|first-letter)/i.test(rule.selectorText)) {
              const stripped = rule.selectorText.replace(/::?(?:before|after|backdrop|marker|first-line|first-letter)\b/gi, '').trim();
              if (stripped) { try { matchedEls = [...document.querySelectorAll(stripped)].slice(0, 5); } catch {} }
            }
            const targets = matchedEls.length ? matchedEls : [root];
            for (const tEl of targets) {
              add('non-local-image', 'error', tEl, 'CSS background-image references an absolute local filesystem path, file:// URL, or escapes the artifact directory; import it into local img/ via images.mjs import.',
                { property: 'background-image', selectorRule: rule.selectorText, ...bad }, tEl.getBoundingClientRect());
            }
            break;
          }
        }
      } else if (rule instanceof CSSFontFaceRule) {
        const fam = (rule.style.getPropertyValue('font-family') || '').trim().replace(/^["']|["']$/g, '');
        const src = rule.style.getPropertyValue('src') || '';
        fontFaceSources.push({ family: fam, src });
      } else if (typeof CSSMediaRule !== 'undefined' && rule instanceof CSSMediaRule) {
        const cond = rule.conditionText || rule.media?.mediaText || '';
        if (/prefers-contrast\s*:\s*more/i.test(cond) && rule.cssRules?.length > 0) {
          hasHighContrastCss = true;
        }
      }
      if (rule.cssRules) scanSheetRules(rule.cssRules, sheetBase);
    }
  };
  for (const sheet of document.styleSheets) {
    try { scanSheetRules(sheet.cssRules, sheet.href || location.href); } catch {}
  }
  const hasThemeToggle = Boolean(document.querySelector('[data-theme-toggle], [data-set-theme], button[aria-label*="dark" i], button[aria-label*="theme" i], button[aria-label*="тема" i], button[aria-label*="темн" i], button[aria-label*="тёмн" i]'));
  const hasHighContrastToggle = Boolean(document.querySelector('[data-set-theme="high-contrast"]'));
  const initialThemeRaw = (document.documentElement.getAttribute('data-theme') || '').trim().toLowerCase();
  const initialTheme = /^[a-z0-9][a-z0-9_-]{0,63}$/.test(initialThemeRaw) ? initialThemeRaw : null;
  const tabSeen = new Set(), tabNodes = [], tabs = [];
  for (const el of document.querySelectorAll('[role="tab"], [role="tablist"] button, .tabs button, [data-tabs] button, button[aria-controls], button[data-tab], button[data-view], a[role="tab"]')) {
    if (tabSeen.has(el)) continue;
    tabSeen.add(el);
    const hasExplicitTabSignal =
      el.getAttribute('role') === 'tab' ||
      el.hasAttribute('aria-selected') ||
      el.hasAttribute('data-tab') ||
      el.hasAttribute('data-view') ||
      Boolean(el.closest('[role="tablist"], .tabs, [data-tabs]'));
    if (!hasExplicitTabSignal) {
      const ctrlIds = (el.getAttribute('aria-controls') || '').trim().split(/\s+/).filter(Boolean);
      const controlsTabpanel = ctrlIds.some(id => document.getElementById(id)?.getAttribute('role') === 'tabpanel');
      if (!controlsTabpanel) continue;
    }
    const selected = el.getAttribute('aria-selected') === 'true' || el.classList.contains('active') || el.classList.contains('is-active') || el.getAttribute('data-state') === 'active' || el.getAttribute('aria-pressed') === 'true';
    const tabVis = visible(el);
    tabNodes.push({ el, selector: selector(el), visible: tabVis });
    tabs.push({ index: tabs.length, text: (el.textContent || el.getAttribute('aria-label') || '').trim().slice(0, 80), selector: selector(el), selected, visible: tabVis });
  }
  const round1 = n => Math.round(n * 10) / 10;
  const explicitTabpanelSet = new Set([...document.querySelectorAll('[role="tabpanel"]')]);
  const tabpanelSet = new Set(explicitTabpanelSet);
  const tablistSet = new Set();
  for (const tl of document.querySelectorAll('[role="tablist"]')) {
    if (visible(tl) && ![...explicitTabpanelSet].some(p => tl.contains(p))) tablistSet.add(tl);
  }
  const hasAnyPanel = node => [...tabpanelSet].some(p => node === p || node.contains(p));
  const findTabBarContainer = (tabEl, wrapper) => {
    let best = null;
    for (let p = tabEl.parentElement; p && p !== wrapper && p !== document.body && p !== document.documentElement; p = p.parentElement) {
      if (hasAnyPanel(p)) break;
      const containedTabs = tabNodes.filter(tn => tn.visible && p.contains(tn.el)).length;
      if (containedTabs >= 2) best = p;
    }
    return best;
  };
  for (const tn of tabNodes) {
    if (!tn.visible) continue;
    const explicitList = tn.el.closest('[role="tablist"]');
    if (explicitList && visible(explicitList) && !hasAnyPanel(explicitList)) {
      tablistSet.add(explicitList);
      continue;
    }
    const container = tn.el.closest('.tabs, [data-tabs]');
    if (!container || !visible(container)) continue;
    if (!hasAnyPanel(container)) {
      tablistSet.add(container);
    } else {
      const innerBar = findTabBarContainer(tn.el, container);
      if (innerBar && visible(innerBar)) tablistSet.add(innerBar);
    }
  }
  const tablistNodes = [...tablistSet];
  const isTablistAncestor = node => tablistNodes.some(tl => node === tl || node.contains(tl)) || tabNodes.some(tn => node === tn.el || node.contains(tn.el));
  for (const tn of tabNodes) {
    const ctrlIds = (tn.el.getAttribute('aria-controls') || '').trim().split(/\s+/).filter(Boolean);
    const targets = ctrlIds.map(id => document.getElementById(id)).filter(t => t && !isTablistAncestor(t));
    const explicitTargets = targets.filter(t => t.getAttribute('role') === 'tabpanel');
    for (const target of (explicitTargets.length ? explicitTargets : targets)) {
      tabpanelSet.add(target);
    }
  }
  // Remove any non-[role="tablist"] container that turned out to wrap an implicit aria-controls panel.
  for (const tl of [...tablistSet]) {
    if (tl.getAttribute('role') !== 'tablist' && [...tabpanelSet].some(p => tl === p || tl.contains(p))) {
      tablistSet.delete(tl);
      const sampleTab = tabNodes.find(tn => tn.visible && tl.contains(tn.el));
      const innerBar = sampleTab ? findTabBarContainer(sampleTab.el, tl) : null;
      if (innerBar && visible(innerBar)) tablistSet.add(innerBar);
    }
  }
  const finalTablistNodes = [...tablistSet];
  const tabpanelNodes = [...tabpanelSet];
  const regionTablists = [];
  const pairedByNode = new Map();
  const collectPairedFrom = (startEl, tlSel, { requirePanelInBranch = false, panelNodesForTl = [], minW = 48, minH = 48 } = {}) => {
    for (let child = startEl, parent = startEl.parentElement, depth = 0; parent && parent !== document.body && parent !== document.documentElement && depth < 6; child = parent, parent = parent.parentElement, depth++) {
      const ps = style(parent);
      if (!/^(?:flex|inline-flex|grid|inline-grid)$/.test(ps.display)) continue;
      if (requirePanelInBranch && panelNodesForTl.length > 0 && !panelNodesForTl.some(p => child === p || child.contains(p))) continue;
      const br = child.getBoundingClientRect();
      if (br.width <= 0 || br.height <= 0) continue;
      for (const sib of parent.children) {
        if (sib === child || !visible(sib) || isSrOnly(sib)) continue;
        if (tablistSet.has(sib) || tabpanelSet.has(sib) || finalTablistNodes.some(x => sib.contains(x)) || tabpanelNodes.some(x => sib.contains(x) || x.contains(sib))) continue;
        const sr = sib.getBoundingClientRect();
        if (sr.width < minW || sr.height < minH) continue;
        const overlapY = Math.min(sr.bottom, br.bottom) - Math.max(sr.top, br.top);
        const overlapX = Math.min(sr.right, br.right) - Math.max(sr.left, br.left);
        if (overlapY >= Math.min(20, sr.height * 0.5, br.height * 0.5) && overlapX < Math.min(sr.width, br.width) * 0.2) {
          let list = pairedByNode.get(sib);
          if (!list) { list = []; pairedByNode.set(sib, list); }
          if (!list.includes(tlSel)) list.push(tlSel);
        }
      }
    }
  };
  for (const tl of finalTablistNodes) {
    const r = tl.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) continue;
    const tlSel = selector(tl);
    const tlTabs = tabNodes.filter(tn => tn.visible && tl.contains(tn.el));
    const panelIds = [];
    for (const tn of tlTabs) {
      const ctrlIds = (tn.el.getAttribute('aria-controls') || '').trim().split(/\s+/).filter(Boolean);
      const targets = ctrlIds.map(id => document.getElementById(id)).filter(t => t && tabpanelSet.has(t));
      for (const target of targets) {
        if (target.id && !panelIds.includes(target.id)) panelIds.push(target.id);
      }
    }
    const tlPanels = panelIds.length
      ? panelIds.map(id => document.getElementById(id)).filter(p => p && tabpanelSet.has(p))
      : (finalTablistNodes.length === 1 ? tabpanelNodes : []);
    regionTablists.push({
      selector: tlSel,
      craftId: tl.getAttribute('data-craft-id') || tl.closest('[data-craft-id]')?.getAttribute('data-craft-id') || null,
      x: round1(r.left + scrollX0),
      y: round1(r.top + scrollY0),
      width: round1(r.width),
      height: round1(r.height),
      fixedOrSticky: isFixedOrSticky(tl),
      tabSelectors: tlTabs.map(tn => tn.selector),
      panelIds,
    });
    if (tlPanels.length > 0) {
      collectPairedFrom(tl, tlSel, { requirePanelInBranch: true, panelNodesForTl: tlPanels, minW: 48, minH: 48 });
      for (const tp of tlPanels) {
        if (visible(tp)) collectPairedFrom(tp, tlSel, { requirePanelInBranch: false, minW: 48, minH: 48 });
      }
    } else {
      collectPairedFrom(tl, tlSel, { requirePanelInBranch: false, minW: 120, minH: 80 });
    }
  }
  const regionTabButtons = [];
  for (const tn of tabNodes) {
    if (!tn.visible) continue;
    const r = tn.el.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) continue;
    const ctrlIds = (tn.el.getAttribute('aria-controls') || '').trim().split(/\s+/).filter(Boolean)
      .filter(id => { const t = document.getElementById(id); return Boolean(t && tabpanelSet.has(t)); });
    regionTabButtons.push({
      selector: tn.selector,
      x: round1(r.left + scrollX0),
      y: round1(r.top + scrollY0),
      width: round1(r.width),
      height: round1(r.height),
      panelIds: ctrlIds,
    });
  }
  const regionTabpanels = [];
  for (const tp of tabpanelNodes) {
    if (!visible(tp)) continue;
    const r = tp.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) continue;
    regionTabpanels.push({
      id: tp.id || null,
      selector: selector(tp),
      craftId: tp.getAttribute('data-craft-id') || null,
      x: round1(r.left + scrollX0),
      y: round1(r.top + scrollY0),
      width: round1(r.width),
      height: round1(r.height),
    });
  }
  const regionAnchors = [];
  const anchorSeen = new Set();
  const pushAnchor = el => {
    if (anchorSeen.has(el) || el === document.body || el === document.documentElement || !visible(el) || isSrOnly(el)) return;
    const r = el.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) return;
    anchorSeen.add(el);
    regionAnchors.push({
      selector: selector(el),
      craftId: el.getAttribute('data-craft-id') || null,
      x: round1(r.left + scrollX0),
      y: round1(r.top + scrollY0),
      width: round1(r.width),
      height: round1(r.height),
      fixedOrSticky: isFixedOrSticky(el),
      isTabList: tablistSet.has(el),
      isTabPanel: tabpanelSet.has(el),
      insideTabPanel: Boolean(el.closest('[role="tabpanel"]')) || tabpanelNodes.some(p => p !== el && p.contains(el)),
      containsTabList: finalTablistNodes.some(tl => tl !== el && el.contains(tl)),
      containsTabPanel: tabpanelNodes.some(p => p !== el && el.contains(p)),
      pairedWithTablists: pairedByNode.get(el) ?? [],
    });
  };
  for (const el of pairedByNode.keys()) pushAnchor(el);
  for (const el of document.querySelectorAll('[data-craft-id]')) {
    if (regionAnchors.length >= 120) break;
    pushAnchor(el);
  }
  const regionRects = {
    scroll: { x: round1(scrollX0), y: round1(scrollY0) },
    tablists: regionTablists,
    tabButtons: regionTabButtons,
    tabpanels: regionTabpanels,
    anchors: regionAnchors,
  };
  // Non-blocking compositionProfile telemetry (< 3ms).
  const docH = Math.max(1, root.scrollHeight);
  const docW = Math.max(1, Math.min(width, root.clientWidth || width));
  let profileSections = [...document.querySelectorAll('main > section, body > section')]
    .filter(sec => visible(sec) && style(sec).position !== 'fixed' && sec.getBoundingClientRect().height >= 40);
  if (profileSections.length < 2) {
    const mainEl = document.querySelector('main');
    const mainKids = mainEl
      ? [...mainEl.children].filter(el => visible(el) && style(el).position !== 'fixed' && el.getBoundingClientRect().height >= 40)
      : [];
    if (mainKids.length >= 2) {
      profileSections = mainKids;
    } else if (profileSections.length === 0) {
      const bodyKids = [...document.body.children]
        .filter(el => el.matches('header, main, section, article, footer, div') && visible(el) && style(el).position !== 'fixed' && el.getBoundingClientRect().height >= 40);
      if (bodyKids.length) profileSections = bodyKids;
    }
  }
  const effectiveBgOf = el => {
    const chain = [];
    for (let p = el; p; p = p.parentElement) chain.unshift(p);
    let bg = [255, 255, 255, 1];
    for (const p of chain) {
      const ps = style(p);
      const c = colour(ps.backgroundColor);
      const op = Number(ps.opacity);
      const a = c[3] * (Number.isNaN(op) ? 1 : op);
      if (a > 0) bg = over([c[0], c[1], c[2], a], bg);
    }
    return bg;
  };
  const bgBuckets = new Map();
  let totalSectionH = 0;
  let boxedCardSections = 0;
  const sectionSpans = [];
  for (let idx = 0; idx < profileSections.length; idx++) {
    const sec = profileSections[idx];
    const sr = sec.getBoundingClientRect();
    const sh = Math.max(0, sr.height);
    totalSectionH += sh;
    const secLabel = sec.id ? '#' + sec.id : (sec.getAttribute('data-craft-id') || `section-${idx + 1}`);
    sectionSpans.push({ label: secLabel, top: sr.top + scrollY0, bottom: sr.bottom + scrollY0 });
    let secBg = effectiveBgOf(sec);
    if (colour(style(sec).backgroundColor)[3] < 0.5) {
      for (const child of sec.children) {
        if (!visible(child)) continue;
        const cr = child.getBoundingClientRect();
        if (cr.width >= sr.width * 0.8 && cr.height >= sr.height * 0.8) {
          const cb = colour(style(child).backgroundColor);
          if (cb[3] >= 0.85) { secBg = over(cb, secBg); break; }
        }
      }
    }
    const hex = rgbToHex(secBg);
    const L = round3(oklabL(secBg));
    const entry = bgBuckets.get(hex) ?? { bg: hex, sections: 0, height: 0, oklabL: L };
    entry.sections++;
    entry.height += sh;
    bgBuckets.set(hex, entry);

    // Detect boxed 1px card layout inside this section.
    let cardCount = 0;
    const countedCards = [];
    const secArea = Math.max(1, sr.width * sr.height);
    for (const cand of sec.querySelectorAll('article, li, div, aside')) {
      if (countedCards.some(c => c.contains(cand)) || !visible(cand)) continue;
      const cr = cand.getBoundingClientRect();
      if (cr.width < 160 || cr.height < 80) continue;
      if (cr.width >= sr.width * 0.96 && cr.height >= sr.height * 0.92) continue;
      const cs = style(cand);
      const fourSidedThinBorder = ['Top', 'Right', 'Bottom', 'Left'].every(side => {
        const bw = parseFloat(cs['border' + side + 'Width']) || 0;
        if (bw < 0.5 || bw > 2.5 || cs['border' + side + 'Style'] === 'none') return false;
        return colour(cs['border' + side + 'Color'])[3] >= 0.08;
      });
      const candBg = colour(cs.backgroundColor);
      const distinctFilledCard = candBg[3] >= 0.9 && Math.abs(oklabL(candBg) - L) >= 0.018 &&
        (parseFloat(cs.paddingTop) >= 12 && parseFloat(cs.paddingLeft) >= 12) &&
        (parseFloat(cs.borderTopLeftRadius) > 0 || cs.boxShadow !== 'none');
      if (fourSidedThinBorder || distinctFilledCard) {
        countedCards.push(cand);
        cardCount++;
        if (fourSidedThinBorder && (cr.width * cr.height) / secArea >= 0.4) cardCount++;
      }
    }
    if (cardCount >= 2) boxedCardSections++;
  }
  const sectionBackgrounds = totalSectionH > 0
    ? [...bgBuckets.values()]
      .map(b => ({ bg: b.bg, sections: b.sections, heightShare: round3(b.height / totalSectionH), oklabL: b.oklabL }))
      .sort((a, b) => b.heightShare - a.heightShare || b.sections - a.sections)
    : [{ bg: rgbToHex(docBg), sections: 0, heightShare: 1, oklabL: round3(docL) }];

  let imgCount = 0, imgArea = 0, imgInFirstScreen = false;
  const imgNodes = [];
  for (const img of document.querySelectorAll('img')) {
    if (!visible(img) || !img.complete || !img.naturalWidth) continue;
    const ir = img.getBoundingClientRect();
    if (ir.width < 24 || ir.height < 24) continue;
    imgCount++;
    imgNodes.push(img);
    imgArea += Math.min(ir.width, docW) * ir.height;
    const absTop = ir.top + scrollY0, absBottom = ir.bottom + scrollY0;
    if (absTop < height && absBottom > 0 && ir.height >= 60) imgInFirstScreen = true;
  }
  for (const el of document.querySelectorAll('body *')) {
    if (el.localName === 'img' || !visible(el)) continue;
    const bi = style(el).backgroundImage;
    if (!bi || bi === 'none' || !/\burl\(/i.test(bi) || /data:image\/svg\+xml/i.test(bi)) continue;
    if (imgNodes.some(img => el.contains(img))) continue;
    const er = el.getBoundingClientRect();
    if (er.width < 120 || er.height < 80) continue;
    imgCount++;
    imgArea += Math.min(er.width, docW) * er.height;
    const absTop = er.top + scrollY0, absBottom = er.bottom + scrollY0;
    if (absTop < height && absBottom > 0) imgInFirstScreen = true;
  }
  const imgAreaShare = round3(Math.min(1, imgArea / Math.max(1, docW * docH)));

  const profBodySizes = [...document.querySelectorAll('p')]
    .filter(el => el.getBoundingClientRect().height > 0 && el.innerText.trim().length > 0 && visible(el) && !isSrOnly(el))
    .map(el => parseFloat(style(el).fontSize) || 0)
    .filter(px => px > 0)
    .sort((a, b) => a - b);
  const profBodyPx = profBodySizes.length
    ? (profBodySizes.length % 2 ? profBodySizes[Math.floor(profBodySizes.length / 2)] : (profBodySizes[profBodySizes.length / 2 - 1] + profBodySizes[profBodySizes.length / 2]) / 2)
    : (parseFloat(style(document.body).fontSize) || 16);
  const profH1Px = h1El ? Math.round((parseFloat(style(h1El).fontSize) || 0) * 10) / 10 : null;
  const profBodyRounded = Math.round(profBodyPx * 10) / 10;
  const profRatio = profH1Px && profBodyRounded > 0 ? round2(profH1Px / profBodyRounded) : null;

  // Fast whitespaceStats: vertical gap radar + 2D grid coverage & empty margins.
  const clippedY = [];
  for (const b of visualBoxes) {
    const t = Math.max(0, Math.min(docH, b.top));
    const bt = Math.max(0, Math.min(docH, b.bottom));
    if (bt > t) clippedY.push([t, bt]);
  }
  clippedY.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const yBands = [];
  for (const [t, bt] of clippedY) {
    if (!yBands.length || t > yBands[yBands.length - 1][1]) yBands.push([t, bt]);
    else if (bt > yBands[yBands.length - 1][1]) yBands[yBands.length - 1][1] = bt;
  }
  const sectionAtY = y => {
    for (const sp of sectionSpans) {
      if (y >= sp.top - 4 && y <= sp.bottom + 4) return sp.label;
    }
    return null;
  };
  const largeVerticalGaps = [];
  let maxVerticalGapPx = 0;
  const recordGap = (fromY, toY, fallbackLabel) => {
    const gap = Math.round(toY - fromY);
    if (gap > maxVerticalGapPx) maxVerticalGapPx = gap;
    if (gap >= 140 && largeVerticalGaps.length < 20) {
      const a = fromY <= 1 ? 'top-edge' : (sectionAtY(fromY) || `y=${Math.round(fromY)}`);
      const b = toY >= docH - 1 ? 'bottom-edge' : (sectionAtY(toY) || `y=${Math.round(toY)}`);
      const between = fallbackLabel ?? (a === b ? `inside ${a}` : `${a} -> ${b}`);
      largeVerticalGaps.push({ between, gapPx: gap, fromY: Math.round(fromY), toY: Math.round(toY) });
    }
  };
  if (yBands.length === 0) {
    recordGap(0, docH, 'empty-document');
  } else {
    if (yBands[0][0] > 0) recordGap(0, yBands[0][0]);
    for (let i = 0; i < yBands.length - 1; i++) recordGap(yBands[i][1], yBands[i + 1][0]);
    if (yBands[yBands.length - 1][1] < docH) recordGap(yBands[yBands.length - 1][1], docH);
  }

  const COLS = 48;
  const ROWS = Math.min(240, Math.max(24, Math.ceil(docH / 32)));
  const cellW = docW / COLS;
  const cellH = docH / ROWS;
  const grid = new Uint8Array(COLS * ROWS);
  for (const b of visualBoxes) {
    const l = Math.max(0, Math.min(docW, b.left)), ri = Math.max(0, Math.min(docW, b.right));
    const t = Math.max(0, Math.min(docH, b.top)), bt = Math.max(0, Math.min(docH, b.bottom));
    if (ri <= l || bt <= t) continue;
    const c0 = Math.max(0, Math.min(COLS - 1, Math.floor(l / cellW)));
    const c1 = Math.max(0, Math.min(COLS - 1, Math.floor((ri - 0.001) / cellW)));
    const r0 = Math.max(0, Math.min(ROWS - 1, Math.floor(t / cellH)));
    const r1 = Math.max(0, Math.min(ROWS - 1, Math.floor((bt - 0.001) / cellH)));
    for (let gr = r0; gr <= r1; gr++) {
      const rowOff = gr * COLS;
      for (let gc = c0; gc <= c1; gc++) grid[rowOff + gc] = 1;
    }
  }
  let filledCells = 0, occupiedRows = 0, marginShareSum = 0;
  for (let gr = 0; gr < ROWS; gr++) {
    const rowOff = gr * COLS;
    let minC = COLS, maxC = -1;
    for (let gc = 0; gc < COLS; gc++) {
      if (grid[rowOff + gc]) {
        filledCells++;
        if (gc < minC) minC = gc;
        if (gc > maxC) maxC = gc;
      }
    }
    if (maxC >= 0) {
      occupiedRows++;
      marginShareSum += (minC + (COLS - 1 - maxC)) / COLS;
    }
  }
  const contentCoverageRatio = round3(filledCells / (COLS * ROWS));
  const emptyMarginShare = occupiedRows > 0 ? round3(marginShareSum / occupiedRows) : 1;

  const compositionProfile = {
    documentHeight: docH,
    viewportRatio: round2(docH / Math.max(1, height)),
    topSections: profileSections.length,
    sectionBackgrounds,
    boxedCardSections,
    images: { count: imgCount, areaShare: imgAreaShare, inFirstScreen: imgInFirstScreen },
    typographyScale: { h1Px: profH1Px, bodyPx: profBodyRounded, ratio: profRatio },
    whitespaceStats: {
      largeVerticalGaps,
      maxVerticalGapPx,
      contentCoverageRatio,
      emptyMarginShare,
    },
  };
  if (!fit && !highContrast) {
    if (innerWidth >= 1024 && profileSections.length >= 2) {
      const interiorGaps = largeVerticalGaps.filter(g => g.between.includes(' -> ') && !g.between.startsWith('top-edge') && !g.between.endsWith('bottom-edge'));
      const worstGap = interiorGaps.reduce((best, g) => (!best || g.gapPx > best.gapPx ? g : best), null);
      if (worstGap && worstGap.gapPx > 175) {
        addAdvisory('excessive-section-gap', document.querySelector('main') || document.body,
          `Wide ${worstGap.gapPx}px blank vertical seam (${worstGap.between}); tighten adjacent section padding unless an intentional dramatic pause.`,
          worstGap, null);
      }
    }
    if (Math.min(innerWidth, width) <= 480 && compositionProfile.viewportRatio > 6.5) {
      addAdvisory('mobile-scroll-bloat', document.querySelector('main') || document.body,
        `Mobile page scrolls ${compositionProfile.viewportRatio}x viewport height (${docH}px at ${width}px wide, > 6.5x target); tighten <= 768px section padding (40–56px), crop portrait photos to 4:3/16:10 on mobile, and compact stacked ledger rows.`,
        { documentHeight: docH, viewportRatio: compositionProfile.viewportRatio, width }, null);
    }
  }

  const mergeIntervals = list => {
    const clean = list.filter(iv => Array.isArray(iv) && iv.length === 2 && Number.isFinite(iv[0]) && Number.isFinite(iv[1]) && iv[1] > iv[0])
      .sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const merged = [];
    for (const [a, b] of clean) {
      if (!merged.length || a > merged[merged.length - 1][1] + 4) merged.push([a, b]);
      else if (b > merged[merged.length - 1][1]) merged[merged.length - 1][1] = b;
    }
    return merged.slice(0, 60);
  };

  return { viewport: { width, height }, layoutViewport: { width: innerWidth, height: innerHeight }, document: { width: root.scrollWidth, height: root.scrollHeight },
    fit, findings, advisory, overflowCounts, truncated,
    discoveredStates: {
      hasDarkTheme: hasDarkCss || hasThemeToggle,
      hasHighContrastTheme: hasHighContrastCss || hasHighContrastToggle,
      hasHighContrastAttr: hasHighContrastAttrCss || hasHighContrastToggle,
      initialTheme,
      declaredThemes: [...declaredThemes].sort(),
      tabs,
    },
    coverage: { textNodes: textCount, complexBackgroundsSkipped: complexBackgrounds },
    compositionProfile,
    visualZones: {
      complexText: mergeIntervals(complexTextZones),
      svgs: mergeIntervals(svgZones),
      tables: mergeIntervals(tableZones),
    },
    regionRects,
    fontSamples: [...fontSamples.values()], fontFaces: [...document.fonts].map(f => ({ family: f.family, status: f.status, weight: f.weight })),
    fontFaceSources,
    limitations: ['Heuristic text/box checks, not a complete accessibility or visual-quality audit.',
      'Occlusion samples visible hit targets; transparent and pointer-events:none overlays may need manual review.',
      'Text metrics are not glyph outlines; small vertical excess is tolerated.',
      'Shadow DOM, iframe contents, canvas text, pseudo-elements, complex backgrounds and images of text need manual review.'] };
}

export async function checkTabKeyboard(send, report) {
  report.discoveredStates.tabKeyboard = { applicable: false, tested: false, passed: null, tablists: [] };
  try {
    const tabSetup = await send('Runtime.evaluate', {
      expression: `(() => {
        const isVis = el => {
          if (!el.getClientRects().length) return false;
          for (let p = el; p; p = p.parentElement) {
            const s = getComputedStyle(p);
            if (s.visibility === 'hidden' || s.visibility === 'collapse' || Number(s.opacity) === 0 || s.contentVisibility === 'hidden') return false;
          }
          return true;
        };
        const sel = el => {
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
        const lists = [];
        for (const list of document.querySelectorAll('[role="tablist"]')) {
          if (!isVis(list)) continue;
          const tabs = [...list.querySelectorAll('[role="tab"]')].filter(t =>
            t.closest('[role="tablist"]') === list &&
            isVis(t) &&
            !t.disabled &&
            t.getAttribute('aria-disabled') !== 'true'
          );
          if (tabs.length < 2) continue;
          const r = list.getBoundingClientRect();
          const startSelectedIdx = tabs.findIndex(t => t.getAttribute('aria-selected') === 'true');
          const startActiveIdx = startSelectedIdx >= 0 ? startSelectedIdx : 0;
          lists.push({
            list,
            tabs,
            vertical: list.getAttribute('aria-orientation') === 'vertical',
            startSelectedIdx,
            startActiveIdx,
            selector: sel(list),
            craftId: list.closest('[data-craft-id]')?.getAttribute('data-craft-id') ?? null,
            rect: { x: Math.round(r.x * 10) / 10, y: Math.round(r.y * 10) / 10, width: Math.round(r.width * 10) / 10, height: Math.round(r.height * 10) / 10 },
            tabCount: tabs.length,
          });
        }
        window.__craftTabProbes = lists;
        return lists.map((item, idx) => ({
          idx,
          vertical: item.vertical,
          atEnd: item.startActiveIdx === item.tabs.length - 1,
          selector: item.selector,
          craftId: item.craftId,
          rect: item.rect,
          tabCount: item.tabCount,
        }));
      })()`,
      returnByValue: true,
    });
    const infos = tabSetup.result?.value ?? [];
    if (infos.length) {
      const listResults = [];
      for (const info of infos) {
        const fwd = info.vertical
          ? { key: 'ArrowDown', code: 'ArrowDown', windowsVirtualKeyCode: 40, nativeVirtualKeyCode: 40 }
          : { key: 'ArrowRight', code: 'ArrowRight', windowsVirtualKeyCode: 39, nativeVirtualKeyCode: 39 };
        const bwd = info.vertical
          ? { key: 'ArrowUp', code: 'ArrowUp', windowsVirtualKeyCode: 38, nativeVirtualKeyCode: 38 }
          : { key: 'ArrowLeft', code: 'ArrowLeft', windowsVirtualKeyCode: 37, nativeVirtualKeyCode: 37 };
        await send('Runtime.evaluate', {
          expression: `(() => {
            const p = window.__craftTabProbes?.[${info.idx}];
            if (p) p.tabs[p.startActiveIdx].focus({ preventScroll: true });
          })()`,
        });
        const firstKey = info.atEnd ? bwd : fwd;
        const secondKey = info.atEnd ? fwd : bwd;
        await send('Input.dispatchKeyEvent', { type: 'keyDown', ...firstKey });
        await send('Input.dispatchKeyEvent', { type: 'keyUp', ...firstKey });
        const step1Res = await send('Runtime.evaluate', {
          expression: `(() => {
            const p = window.__craftTabProbes?.[${info.idx}];
            if (!p) return null;
            const focusIdx = p.tabs.indexOf(document.activeElement);
            const selIdx = p.tabs.findIndex(t => t.getAttribute('aria-selected') === 'true');
            const moved = (focusIdx >= 0 && focusIdx !== p.startActiveIdx) || (selIdx >= 0 && selIdx !== p.startSelectedIdx);
            return { moved, focusIdx, selIdx };
          })()`,
          returnByValue: true,
        });
        await send('Input.dispatchKeyEvent', { type: 'keyDown', ...secondKey });
        await send('Input.dispatchKeyEvent', { type: 'keyUp', ...secondKey });
        const step2Res = await send('Runtime.evaluate', {
          expression: `(() => {
            const p = window.__craftTabProbes?.[${info.idx}];
            if (!p) return null;
            const focusIdx = p.tabs.indexOf(document.activeElement);
            const selIdx = p.tabs.findIndex(t => t.getAttribute('aria-selected') === 'true');
            return { focusIdx, selIdx };
          })()`,
          returnByValue: true,
        });
        await send('Runtime.evaluate', {
          expression: `(() => {
            const p = window.__craftTabProbes?.[${info.idx}];
            if (!p) return;
            const curSel = p.tabs.findIndex(t => t.getAttribute('aria-selected') === 'true');
            if (p.startSelectedIdx >= 0 && curSel !== p.startSelectedIdx) p.tabs[p.startSelectedIdx].click();
            if (document.activeElement && typeof document.activeElement.blur === 'function') document.activeElement.blur();
          })()`,
        });
        const s1 = step1Res.result?.value;
        const s2 = step2Res.result?.value;
        const step1Moved = Boolean(s1?.moved);
        const step2Moved = Boolean(s1 && s2 && ((s2.focusIdx >= 0 && s2.focusIdx !== s1.focusIdx) || (s2.selIdx >= 0 && s2.selIdx !== s1.selIdx)));
        const movedForward = info.atEnd ? step2Moved : step1Moved;
        const movedBackward = info.atEnd ? step1Moved : step2Moved;
        const passed = movedForward && movedBackward;
        listResults.push({
          selector: info.selector,
          tabCount: info.tabCount,
          vertical: info.vertical,
          movedForward,
          movedBackward,
          passed,
        });
        if (!passed) {
          report.findings.push({
            code: 'tab-keyboard-navigation',
            severity: 'review',
            selector: info.selector,
            craftId: info.craftId,
            rect: info.rect,
            message: `Tabs inside [role="tablist"] do not respond to ${info.vertical ? 'ArrowDown/ArrowUp' : 'ArrowRight/ArrowLeft'} keyboard navigation in both directions.`,
            evidence: { tabCount: info.tabCount, vertical: info.vertical, movedForward, movedBackward },
          });
        }
      }
      await send('Runtime.evaluate', { expression: 'delete window.__craftTabProbes;' });
      report.discoveredStates.tabKeyboard = {
        applicable: true,
        tested: true,
        passed: listResults.every(r => r.passed),
        tablists: listResults,
      };
    }
  } catch (err) {
    report.limitations.push('Tab keyboard navigation check unavailable: ' + err.message);
  }
}

export async function checkFocusStates(send, report) {
  try {
    const setupRes = await send('Runtime.evaluate', {
      expression: `(() => {
        const isVis = el => {
          if (!el.getClientRects().length) return false;
          for (let p = el; p; p = p.parentElement) {
            const s = getComputedStyle(p);
            if (s.visibility === 'hidden' || s.visibility === 'collapse' || Number(s.opacity) === 0 || s.contentVisibility === 'hidden') return false;
          }
          const r = el.getBoundingClientRect();
          return r.width >= 20 && r.height >= 16;
        };
        const sel = el => {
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
        const canvas = document.createElement('canvas'); canvas.width = canvas.height = 1;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        const toRgba = v => {
          ctx.clearRect(0, 0, 1, 1); ctx.fillStyle = v; ctx.fillRect(0, 0, 1, 1);
          return [...ctx.getImageData(0, 0, 1, 1).data].map((x, i) => i === 3 ? x / 255 : x);
        };
        const over = (fg, bg) => [...fg.slice(0, 3).map((v, i) => v * fg[3] + bg[i] * (1 - fg[3])), 1];
        const resolveParentBg = el => {
          const layers = [];
          let complexBg = false;
          for (let p = el.parentElement; p; p = p.parentElement) {
            const ps = getComputedStyle(p);
            if (ps.backgroundImage && ps.backgroundImage !== 'none') complexBg = true;
            const bg = toRgba(ps.backgroundColor);
            if (bg[3] > 0) layers.push(bg);
            if (bg[3] >= 0.999) break;
          }
          if (!complexBg) {
            const r = el.getBoundingClientRect();
            const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
            const scope = el.closest('section, header, footer, article, main') || document.body;
            for (const m of scope.querySelectorAll('img, video, canvas, picture')) {
              if (el.contains(m) || m.contains(el)) continue;
              const mr = m.getBoundingClientRect();
              if (mr.width > 0 && mr.height > 0 && cx >= mr.left && cx <= mr.right && cy >= mr.top && cy <= mr.bottom) {
                complexBg = true;
                break;
              }
            }
          }
          let cur = [255, 255, 255, 1];
          for (let i = layers.length - 1; i >= 0; i--) cur = over(layers[i], cur);
          return { bg: cur, complexBg };
        };
        const inputs = [...document.querySelectorAll('input:not([type="hidden"]):not([type="checkbox"]):not([type="radio"]):not([type="range"]):not([type="file"]):not([type="submit"]):not([type="button"]):not([disabled]), textarea:not([disabled])')].filter(isVis);
        const actions = [...document.querySelectorAll('button:not([disabled]), a[href]')].filter(isVis);
        const picked = [];
        const seenBg = new Set();
        for (const el of inputs.slice(0, 6)) {
          const s = getComputedStyle(el);
          const bt = parseFloat(s.borderTopWidth) || 0, br = parseFloat(s.borderRightWidth) || 0, bb = parseFloat(s.borderBottomWidth) || 0, bl = parseFloat(s.borderLeftWidth) || 0;
          const isUnderline = bb >= 0.5 && bt < 0.5 && br < 0.5 && bl < 0.5;
          const r = el.getBoundingClientRect();
          const bgInfo = resolveParentBg(el);
          picked.push({
            el, kind: 'input', isUnderline, selector: sel(el),
            craftId: el.closest('[data-craft-id]')?.getAttribute('data-craft-id') ?? null,
            rect: { x: Math.round(r.x), y: Math.round(r.y), width: Math.round(r.width), height: Math.round(r.height) },
            parentBg: bgInfo.bg,
            complexBg: bgInfo.complexBg,
            restBoxShadow: s.boxShadow || 'none',
          });
        }
        for (const el of actions) {
          if (picked.length >= 12) break;
          const s = getComputedStyle(el);
          const bgInfo = resolveParentBg(el);
          const pbg = bgInfo.bg;
          const key = pbg.slice(0, 3).map(v => Math.round(v / 16)).join(',');
          if (seenBg.has(key) && picked.length >= 8) continue;
          seenBg.add(key);
          const r = el.getBoundingClientRect();
          picked.push({
            el, kind: 'action', isUnderline: false, selector: sel(el),
            craftId: el.closest('[data-craft-id]')?.getAttribute('data-craft-id') ?? null,
            rect: { x: Math.round(r.x), y: Math.round(r.y), width: Math.round(r.width), height: Math.round(r.height) },
            parentBg: pbg,
            complexBg: bgInfo.complexBg,
            restBoxShadow: s.boxShadow || 'none',
          });
        }
        window.__craftFocusProbes = picked;
        return picked.map((p, idx) => ({ idx, kind: p.kind, isUnderline: p.isUnderline, selector: p.selector, craftId: p.craftId, rect: p.rect, parentBg: p.parentBg, complexBg: p.complexBg, restBoxShadow: p.restBoxShadow }));
      })()`,
      returnByValue: true,
    });
    const probes = setupRes.result?.value ?? [];
    if (!probes.length) return;
    await send('DOM.enable');
    await send('CSS.enable');
    const { root } = await send('DOM.getDocument', { depth: 0 });
    const parseColor = str => {
      const m = String(str || '').match(/rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*([\d.]+))?\s*\)/i);
      if (!m) return null;
      return [Number(m[1]), Number(m[2]), Number(m[3]), m[4] === undefined ? 1 : Number(m[4])];
    };
    const lum = ([r, g, b]) => [r, g, b].map(v => { const c = v / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; })
      .reduce((s, x, i) => s + x * [0.2126, 0.7152, 0.0722][i], 0);
    const overRgb = (fg, bg) => [0, 1, 2].map(i => fg[i] * fg[3] + bg[i] * (1 - fg[3]));
    const ratio = (a, b) => { const l1 = lum(a), l2 = lum(b); return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05); };
    const toHex = ([r, g, b]) => '#' + [r, g, b].map(v => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');
    let underlineHits = 0, contrastHits = 0;

    for (const p of probes) {
      let nodeId = 0;
      try {
        const q = await send('DOM.querySelector', { nodeId: root.nodeId, selector: p.selector });
        nodeId = q?.nodeId || 0;
        if (!nodeId) continue;
        await send('CSS.forcePseudoState', { nodeId, forcedPseudoClasses: ['focus', 'focus-visible'] });
        const stRes = await send('Runtime.evaluate', {
          expression: `(() => {
            const item = window.__craftFocusProbes?.[${p.idx}];
            if (!item) return null;
            const s = getComputedStyle(item.el);
            return {
              outlineStyle: s.outlineStyle,
              outlineWidth: parseFloat(s.outlineWidth) || 0,
              outlineColor: s.outlineColor,
              boxShadow: s.boxShadow,
            };
          })()`,
          returnByValue: true,
        });
        const fs = stRes.result?.value;
        if (!fs) continue;
        // Parse box-shadow layers and isolate ONLY layers added or changed on focus (never credit a pre-existing rest shadow).
        const parseShadowLayers = rawShadow => {
          if (!rawShadow || rawShadow === 'none') return [];
          return rawShadow.split(/,(?![^(]*\))/).map(raw => {
            const trimmed = raw.trim();
            const inset = /\binset\b/i.test(trimmed);
            const colMatch = trimmed.match(/rgba?\([^)]+\)/i);
            const col = colMatch ? parseColor(colMatch[0]) : null;
            const rest = trimmed.replace(/rgba?\([^)]+\)/ig, '').replace(/\binset\b/ig, '').trim();
            const px = [...rest.matchAll(/(-?[\d.]+)px/g)].map(m => Number(m[1]));
            const ox = px[0] ?? 0;
            const oy = px[1] ?? 0;
            const blur = px[2] ?? 0;
            const spread = px[3] ?? 0;
            const normKey = `${inset ? 'in' : 'out'}|${col ? col.map(v => Math.round(v * 1000) / 1000).join(',') : 'none'}|${ox}|${oy}|${blur}|${spread}`;
            return { inset, col, ox, oy, blur, spread, normKey };
          });
        };
        const restCounts = new Map();
        for (const layer of parseShadowLayers(p.restBoxShadow)) {
          restCounts.set(layer.normKey, (restCounts.get(layer.normKey) ?? 0) + 1);
        }
        const addedShadowLayers = [];
        for (const layer of parseShadowLayers(fs.boxShadow)) {
          const prevCount = restCounts.get(layer.normKey) ?? 0;
          if (prevCount > 0) {
            restCounts.set(layer.normKey, prevCount - 1);
            continue;
          }
          addedShadowLayers.push(layer);
        }
        const outerRings = addedShadowLayers
          .filter(l => !l.inset && l.col && l.col[3] >= 0.05 && Math.abs(l.ox) <= 1 && Math.abs(l.oy) <= 1 && l.spread >= 1.5 && l.blur <= 3)
          .map(l => ({ col: l.col, spread: l.spread, blur: l.blur, crisp: l.blur <= 1 }));
        const outlineCol = parseColor(fs.outlineColor);
        const explicitOutline = fs.outlineStyle && !['none', 'auto'].includes(fs.outlineStyle) && fs.outlineWidth >= 1.5 && outlineCol && outlineCol[3] >= 0.05;
        if (p.isUnderline && underlineHits < 3 && (outerRings.length > 0 || explicitOutline)) {
          report.findings.push({
            code: 'underline-focus-box',
            severity: 'review',
            selector: p.selector,
            craftId: p.craftId,
            rect: p.rect,
            message: 'Borderless underline input draws an outer focus rectangle box; style underline focus by thickening/brightening the bottom rule and subtle surface tint instead of wrapping an outer box.',
            evidence: { outlineStyle: fs.outlineStyle, outlineWidth: fs.outlineWidth, boxShadow: fs.boxShadow },
          });
          underlineHits++;
        }
        // Check visible focus indicator contrast against solid painted section background (WCAG 1.4.11 >= 3:1).
        // Translucent outlines and crisp newly-added box-shadow rings are always composited against parentBg and checked;
        // soft blurred glow halos (blur > 1) are excluded unless paired with an outline/crisp ring, and any passing focus indicator satisfies contrast.
        if (!p.complexBg && contrastHits < 4) {
          const allIndicators = [];
          const requiredIndicators = [];
          if (explicitOutline) {
            allIndicators.push(outlineCol);
            requiredIndicators.push(outlineCol);
          }
          for (const ring of outerRings) {
            allIndicators.push(ring.col);
            if (ring.crisp) requiredIndicators.push(ring.col);
          }
          if (requiredIndicators.length > 0) {
            const bestAny = allIndicators.reduce((best, col) => {
              const painted = overRgb(col, p.parentBg);
              const cr = ratio(painted, p.parentBg);
              return cr > best.cr ? { cr, painted } : best;
            }, { cr: 0, painted: p.parentBg });
            if (bestAny.cr < 3.0) {
              report.findings.push({
                code: 'focus-ring-low-contrast',
                severity: 'review',
                selector: p.selector,
                craftId: p.craftId,
                rect: p.rect,
                message: `Focus ring (${toHex(bestAny.painted)}) has only ${bestAny.cr.toFixed(2)}:1 contrast (< 3:1) against its surrounding background (${toHex(p.parentBg)}); override :focus-visible in chromatic/dark sections to use high-contrast var(--fg).`,
                evidence: { ring: toHex(bestAny.painted), background: toHex(p.parentBg), contrast: Number(bestAny.cr.toFixed(2)) },
              });
              contrastHits++;
            }
          }
        }
      } finally {
        if (nodeId) {
          await send('CSS.forcePseudoState', { nodeId, forcedPseudoClasses: [] }).catch(() => {});
        }
      }
    }
    await send('Runtime.evaluate', { expression: 'delete window.__craftFocusProbes;' }).catch(() => {});
  } catch (err) {
    report.limitations.push('Focus state craft check unavailable: ' + err.message);
  }
}

export async function checkReducedMotion(send, report, { restoreMediaFeatures = [] } = {}) {
  try {
    const beforeRes = await send('Runtime.evaluate', {
      expression: `(() => {
        const items = [];
        const sel = el => el.id ? '#' + CSS.escape(el.id) : (el.getAttribute('data-craft-id') ? '[data-craft-id="' + CSS.escape(el.getAttribute('data-craft-id')) + '"]' : el.localName);
        const nodes = [...document.querySelectorAll('h1, h2, h3, main > section, main > article, [data-craft-id]')].slice(0, 120);
        window.__craftRmNodes = [];
        for (const el of nodes) {
          if (el.closest('[hidden], [aria-hidden="true"], template, noscript, dialog:not([open])')) continue;
          const st = getComputedStyle(el);
          if (st.display === 'none' || st.visibility === 'hidden') continue;
          const r = el.getBoundingClientRect();
          if (r.width <= 0 || r.height <= 0) continue;
          const txt = (el.innerText || '').trim();
          if (!txt || Number(st.opacity) < 0.5) continue;
          const idx = window.__craftRmNodes.push(el) - 1;
          items.push({ idx, selector: sel(el), craftId: el.getAttribute('data-craft-id') || null, textSample: txt.slice(0, 60) });
        }
        return items;
      })()`,
      returnByValue: true,
    });
    const baseline = beforeRes.result?.value ?? [];
    await send('Emulation.setEmulatedMedia', {
      features: [
        ...restoreMediaFeatures.filter(f => f.name !== 'prefers-reduced-motion'),
        { name: 'prefers-reduced-motion', value: 'reduce' },
      ],
    });
    const afterRes = await send('Runtime.evaluate', {
      expression: `new Promise(ok => setTimeout(() => {
        void document.documentElement.offsetHeight;
        const nodes = window.__craftRmNodes || [];
        const hidden = [];
        for (let i = 0; i < nodes.length; i++) {
          const el = nodes[i];
          const st = getComputedStyle(el);
          if (st.display !== 'none' && st.visibility !== 'hidden' && Number(st.opacity) < 0.1) {
            const r = el.getBoundingClientRect();
            hidden.push({ idx: i, opacity: Number(st.opacity), rect: { x: Math.round(r.x), y: Math.round(r.y), width: Math.round(r.width), height: Math.round(r.height) } });
          }
        }
        const activeAnims = (document.getAnimations?.() ?? []).filter(a => {
          if (a.playState !== 'running') return false;
          const timing = a.effect?.getComputedTiming?.() ?? {};
          const dur = Number(timing.duration ?? 0);
          const iters = Number(timing.iterations ?? 1);
          return (!Number.isFinite(iters) || iters > 1 || dur > 50);
        }).slice(0, 5).map(a => ({
          name: a.animationName || a.id || 'animation',
          duration: a.effect?.getComputedTiming?.().duration ?? null,
          iterations: a.effect?.getComputedTiming?.().iterations ?? null,
        }));
        delete window.__craftRmNodes;
        ok({ hidden, activeAnims });
      }, 50))`,
      awaitPromise: true,
      returnByValue: true,
    });
    const after = afterRes.result?.value ?? { hidden: [], activeAnims: [] };
    for (const h of after.hidden.slice(0, 10)) {
      const info = baseline[h.idx];
      if (!info) continue;
      report.findings.push({
        code: 'reduced-motion-hidden',
        severity: 'review',
        selector: info.selector,
        craftId: info.craftId,
        rect: h.rect,
        message: 'Element became invisible (opacity < 0.1) under prefers-reduced-motion: reduce; keep finished visible state opacity: 1 in base CSS.',
        evidence: { opacity: h.opacity, textSample: info.textSample },
      });
    }
    if (after.activeAnims.length > 0) {
      report.advisory.push({
        code: 'reduced-motion-animation',
        severity: 'advisory',
        selector: null,
        craftId: null,
        rect: null,
        message: `${after.activeAnims.length} animation(s) kept running under prefers-reduced-motion: reduce; stop or collapse motion inside @media (prefers-reduced-motion: reduce).`,
        evidence: { animations: after.activeAnims },
      });
    }
    report.discoveredStates.reducedMotion = {
      tested: true,
      hiddenCount: after.hidden.length,
      activeAnimations: after.activeAnims.length,
    };
  } catch (err) {
    report.limitations.push('Reduced-motion emulation check unavailable: ' + err.message);
  } finally {
    await send('Emulation.setEmulatedMedia', { features: restoreMediaFeatures }).catch(() => {});
  }
}

export async function inspectPage(send, options = {}) {
  const { networkFailures = [], skipTabKeyboard = false, skipReducedMotion = false, restoreMediaFeatures = [], ...layoutOpts } = options;
  const result = await send('Runtime.evaluate', { expression: `(${measureLayout.toString()})(${JSON.stringify(layoutOpts)})`, returnByValue: true });
  if (result.exceptionDetails || !result.result?.value) throw new Error('layout inspection failed: ' + (result.exceptionDetails?.text ?? 'no report'));
  const report = result.result.value;
  if (!Array.isArray(report.advisory)) report.advisory = [];
  report.fonts = [];
  try {
    await send('DOM.enable'); await send('CSS.enable');
    const { root } = await send('DOM.getDocument', { depth: 0 });
    for (const sample of report.fontSamples) {
      const { nodeId } = await send('DOM.querySelector', { nodeId: root.nodeId, selector: sample.selector });
      if (!nodeId) continue;
      const { fonts } = await send('CSS.getPlatformFontsForNode', { nodeId });
      report.fonts.push({ ...sample, actual: fonts });
    }
  } catch (err) { report.limitations.push('Actual fonts unavailable: ' + err.message); }
  delete report.fontSamples;

  const fontFaceSources = Array.isArray(report.fontFaceSources) ? report.fontFaceSources : [];
  delete report.fontFaceSources;
  const OFFLINE_NET_ERR = /ERR_(?:INTERNET_DISCONNECTED|NAME_NOT_RESOLVED|FAILED|TUNNEL_CONNECTION_FAILED|PROXY_CONNECTION_FAILED|CONNECTION_REFUSED|ADDRESS_UNREACHABLE|NETWORK_ACCESS_DENIED|NETWORK_CHANGED|TIMED_OUT|CONNECTION_TIMED_OUT|CONNECTION_RESET|CONNECTION_CLOSED)/i;
  const externalOfflineFontFailures = networkFailures.filter(f =>
    /^https?:\/\//i.test(f.url || '') &&
    OFFLINE_NET_ERR.test(f.errorText || '') &&
    (f.type === 'Font' || f.type === 'Stylesheet' || /\.(?:woff2?|ttf|otf|eot)(?:$|\?)/i.test(f.url || ''))
  );
  for (const face of report.fontFaces.filter(f => f.status === 'error')) {
    const fam = String(face.family ?? '').trim().replace(/^["']|["']$/g, '').toLowerCase();
    const matchingRules = fontFaceSources.filter(r => r.family.toLowerCase() === fam);
    const urls = matchingRules.flatMap(r => [...r.src.matchAll(/url\(\s*(?:"([^"]+)"|'([^']+)'|([^)\s]+))\s*\)/gi)].map(m => m[1] ?? m[2] ?? m[3] ?? ''));
    const hasOnlyLocalOrDataSrc = urls.length > 0 && urls.every(u => /^(?:data:|file:)/i.test(u) || !/^https?:\/\//i.test(u));
    const matchedErrors = externalOfflineFontFailures.filter(err =>
      !urls.length || urls.some(u => /^https?:\/\//i.test(u) && (err.url === u || err.url.startsWith(u.split('?')[0])))
      || err.type === 'Font'
    );
    const offlineNetwork = matchedErrors.length > 0 && !hasOnlyLocalOrDataSrc;
    if (offlineNetwork) {
      report.advisory.push({
        code: 'font-load-error',
        severity: 'advisory',
        offlineNetwork: true,
        selector: null,
        craftId: null,
        rect: null,
        message: 'A declared external font failed to load due to offline/sandbox network failure.',
        evidence: { ...face, offlineNetwork: true, networkErrors: matchedErrors.slice(0, 5) },
      });
    } else {
      report.findings.push({
        code: 'font-load-error',
        severity: 'review',
        offlineNetwork: false,
        selector: null,
        craftId: null,
        rect: null,
        message: 'A declared font failed to load; compare requested and actual fonts.',
        evidence: { ...face, offlineNetwork: false },
      });
    }
  }

  // Flag HTTP >= 400 webfont stylesheet / font responses (e.g. broken Google Fonts :wght@ URL returning HTTP 400),
  // which otherwise leave document.fonts empty and silently fall back to system fonts.
  const seenFontUrls = new Set();
  for (const nf of networkFailures) {
    if (!Number.isFinite(nf.status) || nf.status < 400) continue;
    const isFontAsset = nf.type === 'Font' || /fonts\.googleapis\.com|fonts\.gstatic\.com|\.(?:woff2?|ttf|otf|eot)(?:$|\?)/i.test(nf.url || '');
    if (!isFontAsset || seenFontUrls.has(nf.url)) continue;
    seenFontUrls.add(nf.url);
    report.findings.push({
      code: 'font-load-error',
      severity: 'review',
      offlineNetwork: false,
      selector: null,
      craftId: null,
      rect: null,
      message: `Webfont request returned HTTP ${nf.status} (${nf.url}); verify declared family names and supported weight ranges.`,
      evidence: { url: nf.url, status: nf.status, type: nf.type },
    });
  }
  // Advisory for silent non-Latin script fallback (e.g. Latin-only webfont rendering Cyrillic/CJK/Arabic in system fallback).
  const loadedCustomFamilies = new Set(
    (report.fontFaces ?? [])
      .filter(f => f.status === 'loaded')
      .map(f => String(f.family ?? '').trim().replace(/^["']|["']$/g, '').toLowerCase())
      .filter(Boolean)
  );
  const NON_LATIN_SCRIPT_RE = /[\u0400-\u052F\u0370-\u03FF\u0590-\u06FF\u3040-\u30FF\u4E00-\u9FFF\uAC00-\uD7AF]/;
  const seenFallbackFams = new Set();
  for (const sample of report.fonts) {
    if (!NON_LATIN_SCRIPT_RE.test(sample.sample || '')) continue;
    const primaryReq = String(sample.requested || '').split(',')[0]?.trim().replace(/^["']|["']$/g, '');
    if (!primaryReq || !loadedCustomFamilies.has(primaryReq.toLowerCase())) continue;
    const actualList = Array.isArray(sample.actual) ? sample.actual : [];
    if (!actualList.length) continue;
    const usedCustom = actualList.some(f => f.isCustomFont && Number(f.glyphCount) > 0);
    const dedupeKey = primaryReq.toLowerCase();
    if (!usedCustom && !seenFallbackFams.has(dedupeKey)) {
      seenFallbackFams.add(dedupeKey);
      report.advisory.push({
        code: 'font-script-fallback',
        severity: 'advisory',
        selector: sample.selector ?? null,
        craftId: null,
        rect: null,
        message: `Webfont "${primaryReq}" is loaded but lacks glyphs for non-Latin text ("${String(sample.sample).slice(0, 40)}"), falling back to system font "${actualList[0]?.familyName ?? 'system'}". Pick a script-verified family.`,
        evidence: { requested: primaryReq, sample: sample.sample, actual: actualList },
      });
    }
  }

  report.discoveredStates.tabKeyboard = { applicable: false, tested: false, passed: null, tablists: [] };
  if (!skipTabKeyboard) {
    await checkTabKeyboard(send, report);
  }
  if (!layoutOpts.highContrast && !layoutOpts.reducedMotion && (report.viewport?.width ?? 1440) >= 1024) {
    await checkFocusStates(send, report);
  }
  if (!skipReducedMotion && !layoutOpts.reducedMotion) {
    await checkReducedMotion(send, report, { restoreMediaFeatures });
  }
  report.summary = {
    errors: report.findings.filter(f => f.severity === 'error').length,
    review: report.findings.filter(f => f.severity === 'review').length,
    advisory: report.advisory.length,
  };
  return report;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  void (async () => {
    try {
      const { parseShotArgs, runShot } = await import('./shot.mjs');
      const opts = parseShotArgs([...process.argv.slice(2), '--inspect']);
      const result = await runShot(opts);
      exitClean(result.exitCode);
    } catch (err) {
      const code = err?.exitCode ?? (err?.code === 'NO_BROWSER' || err?.code === 'NO_WEBSOCKET' ? 3 : 1);
      console.error(err?.userMessage ?? `inspect failed: ${err.message}`);
      exitClean(code);
    }
  })();
}
