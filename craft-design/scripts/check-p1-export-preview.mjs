#!/usr/bin/env node
// P1 regression suite: portable ds-json v1, WCAG/CVD contrast audit, export.mjs
// (package, Fixed/Flow PDF + grayscale-check, Hi-DPI @2x PNG, html-bundle, batch),
// design.json v2 preview.mjs (pages, sections, notes, guides, Inspect, Tokens, Tweaks),
// and batch verify.mjs design.json.

import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { findBrowser, launchBrowser } from '../skills/craft-design/scripts/cdp.mjs';
import { auditTokenContrast, exportTokens, importTokens, inspectHtml, runTokensCheck, validateGoogleFontLinks } from '../skills/craft-design/scripts/tokens.mjs';
import { exportHtmlBundle, exportPackage, exportPdf, exportPng, runExport } from '../skills/craft-design/scripts/export.mjs';
import { inspectPage } from '../skills/craft-design/scripts/inspect.mjs';
import { verify } from '../skills/craft-design/scripts/verify.mjs';

const plugin = join(dirname(fileURLToPath(import.meta.url)), '..');
const skill = join(plugin, 'skills/craft-design');
const scriptsDir = join(skill, 'scripts');
const work = mkdtempSync(join(tmpdir(), 'craft-p1-test-'));

function makeReadyState(statePath) {
  const guideScript = join(scriptsDir, 'craft-guide.mjs');
  const b = spawnSync(process.execPath, [guideScript, 'begin', '--state', statePath, '--mode', 'refine', '--no-guard'], { encoding: 'utf8' });
  assert.equal(b.status, 0, 'begin --mode refine failed: ' + b.stderr);
  return statePath;
}

try {
  // 1. Portable ds-json v1 import -> CSS -> export ds-json roundtrip (Light, Dark, High-Contrast + aliases + @font-face).
  {
    const dsSource = {
      version: 1,
      color: {
        themes: [
          { id: 'light', name: 'Light' },
          { id: 'dark', name: 'Dark' },
          { id: 'high-contrast', name: 'High contrast' },
        ],
        tokens: [
          { name: 'bg', value: { light: '#faf8f4', dark: '#141619', 'high-contrast': '#ffffff' }, usage: 'Page ground' },
          { name: 'surface', value: { light: '#ffffff', dark: '#1d2126', 'high-contrast': '#ffffff' }, usage: 'Raised surface' },
          { name: 'fg', value: { light: '#141619', dark: '#f2f4f7', 'high-contrast': '#000000' }, usage: 'Primary ink on bg and surface' },
          { name: 'muted', value: { light: '#525866', dark: '#a6aebc', 'high-contrast': '#1a1a1a' }, usage: 'Secondary ink' },
          { name: 'border', value: { light: '#757c8a', dark: '#7c8494', 'high-contrast': '#333333' }, usage: 'Interactive control border' },
          { name: 'accent', value: { light: '#005a9c', dark: '#56b4e9', 'high-contrast': '#003d73' }, usage: 'Primary accent fill' },
          { name: 'on-accent', value: { light: '#ffffff', dark: '#0b1015', 'high-contrast': '#ffffff' }, usage: 'Text on accent' },
          { name: 'link', value: '{accent}', usage: 'Alias to accent' },
          { name: 'success', value: { light: '#0072b2', dark: '#56b4e9', 'high-contrast': '#004c7a' }, usage: 'Okabe-Ito blue' },
          { name: 'danger', value: { light: '#d55e00', dark: '#f08c4b', 'high-contrast': '#9e3800' }, usage: 'Okabe-Ito vermillion' },
        ],
      },
      type: {
        fonts: [{ family: 'BrandSans', file: 'BrandSans.woff2', weight: '400 700', style: 'normal' }],
        families: { display: '"BrandSans", Georgia, serif', body: '"BrandSans", system-ui, sans-serif' },
        groups: [{ name: 'Scale', family: 'body', styles: [{ name: 'hero', fontSize: '48px', lineHeight: 1.05, fontWeight: 700 }, { name: 'body', fontSize: '16px', lineHeight: 1.5, fontWeight: 400 }] }],
      },
      spacing: { tokens: [{ name: 'space-2', value: '8px' }, { name: 'space-4', value: '16px' }] },
      radius: { tokens: [{ name: 'radius-sm', value: '4px' }, { name: 'radius-md', value: '10px' }] },
      shadow: { tokens: [{ name: 'shadow-sm', value: { light: '0 2px 8px rgba(0,0,0,0.08)', dark: '0 2px 10px rgba(0,0,0,0.4)', 'high-contrast': 'none' } }] },
    };

    const imp = importTokens({ sources: [{ file: 'tokens.json', json: dsSource }], darkSelector: '[data-theme="dark"]' });
    assert.equal(imp.warnings.length, 0, 'ds-json import emits 0 warnings');
    assert.ok(imp.css.includes('@font-face') && imp.css.includes('fonts/BrandSans.woff2'), 'ds-json import emits @font-face');
    assert.ok(imp.css.includes('--link: var(--accent);'), 'ds-json import resolves {alias} to var()');
    assert.ok(imp.css.includes('[data-theme="dark"]') && imp.css.includes('[data-theme="high-contrast"]'), 'ds-json import preserves multi-theme scopes');
    assert.ok(imp.extraThemes?.['high-contrast'] > 0, 'ds-json import reports extraThemes.high-contrast');

    const dsCssFile = join(work, 'ds-roundtrip.css');
    writeFileSync(dsCssFile, imp.css);
    const reExport = exportTokens(dsCssFile, { format: 'ds-json' });
    assert.equal(reExport.json.version, 1);
    assert.deepEqual(reExport.json.color.themes.map(t => t.id), ['light', 'dark', 'high-contrast']);
    const linkTok = reExport.json.color.tokens.find(t => t.name === 'link');
    assert.ok(linkTok && (linkTok.value === '{accent}' || linkTok.value?.light === '{accent}'), 'ds-json export preserves {alias}');
    assert.ok(reExport.json.spacing?.tokens?.length >= 2 && reExport.json.radius?.tokens?.length >= 2, 'ds-json export preserves spacing & radius');

    // Re-import exported ds-json cleanly.
    const imp2 = importTokens({ sources: [{ file: 're.json', json: reExport.json }], darkSelector: '[data-theme="dark"]' });
    assert.equal(imp2.warnings.length, 0, 'roundtripped ds-json imports with 0 warnings');

    // 2. Contrast & Colorblind (CVD) audit: Okabe-Ito passes cleanly; collapsing red/green triggers CVD advisory.
    const okAudit = auditTokenContrast(dsCssFile);
    assert.equal(okAudit.passed, true, 'Okabe-Ito 3-theme system passes WCAG AA & HC AAA: ' + JSON.stringify(okAudit.themes.map(t => t.failingPairs)));
    assert.equal(okAudit.cvdWarningCount, 0, 'Okabe-Ito blue/vermillion triggers 0 CVD warnings');

    const badCvdCss = join(work, 'bad-cvd.css');
    writeFileSync(badCvdCss, `:root { --bg: #ffffff; --fg: #999999; --success: #4a9e3f; --danger: #b5452a; }\n`);
    const badAudit = auditTokenContrast(badCvdCss);
    assert.equal(badAudit.passed, false, 'low-contrast --fg fails audit');
    assert.ok(badAudit.cvdWarningCount > 0, 'similar-luminance red/green collapses under protanopia/deuteranopia and emits CVD warning');

    // Overlay/section ink tokens (--hero-ink) pair with --hero-bg when present and are not falsely checked against light --bg.
    const heroInkCss = join(work, 'hero-ink.css');
    writeFileSync(heroInkCss, `:root { --bg: #f3eee3; --fg: #181c19; --hero-bg: #121513; --hero-ink: #f6f1e6; --overlay-ink: #ffffff; --status-danger-ink: #9b1c1c; }\n`);
    const heroAudit = auditTokenContrast(heroInkCss);
    assert.equal(heroAudit.passed, true, 'paired --hero-ink on --hero-bg and unpaired --overlay-ink pass cleanly: ' + JSON.stringify(heroAudit.themes[0].failingPairs));
    assert.ok(heroAudit.themes[0].pairs.some(p => p.fg === '--hero-ink' && p.bg === '--hero-bg'), '--hero-ink is audited against --hero-bg');
    assert.ok(heroAudit.themes[0].pairs.some(p => p.fg === '--status-danger-ink' && p.bg === '--bg'), '--status-danger-ink is audited against --bg');
  }

  // Build realistic fixture workspace for package, PDF, PNG, html-bundle, preview, and batch verify tests.
  const projDir = join(work, 'studio-site');
  mkdirSync(join(projDir, 'img'), { recursive: true });
  mkdirSync(join(projDir, 'components/Cover'), { recursive: true });
  mkdirSync(join(projDir, 'components/Chip'), { recursive: true });
  writeFileSync(join(projDir, 'img/mark.svg'), '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width="64" height="64"><rect width="64" height="64" rx="12" fill="#183a2c"/><circle cx="32" cy="32" r="14" fill="#d4a353"/></svg>');
  const sharedTokensCss = `:root {
  --bg: #f6f3ec;
  --surface: #ffffff;
  --surface-2: #ede8dc;
  --fg: #141917;
  --muted: #4b5550;
  --border: #6f7773;
  --accent: #183a2c;
  --accent-on: #ffffff;
  --font-display: Georgia, serif;
  --font-body: system-ui, -apple-system, sans-serif;
  --text-hero: 42px;
  --text-body: 16px;
  --space-4: 16px;
  --space-6: 24px;
  --radius-md: 8px;
}
[data-theme="dark"] {
  --bg: #121614;
  --surface: #1b221f;
  --surface-2: #242e2a;
  --fg: #eef2ef;
  --muted: #a6b2ac;
  --border: #76857e;
  --accent: #68c499;
  --accent-on: #0c1712;
}
[data-theme="high-contrast"] {
  --bg: #ffffff;
  --fg: #000000;
  --surface: #ffffff;
  --surface-2: #f4f4f4;
  --muted: #1a1a1a;
  --border: #333333;
  --accent: #000000;
  --accent-on: #ffffff;
}
`;
  writeFileSync(join(projDir, 'tokens.css'), sharedTokensCss);
  writeFileSync(join(projDir, 'components/Cover/preview.html'), '<!-- @dsCard height=288 -->\n<!doctype html><html><head><link rel="stylesheet" href="../../tokens.css"><style>body{margin:0;background:var(--bg);color:var(--fg);font-family:var(--font-display);padding:32px}</style></head><body><h1>Studio Cover</h1></body></html>');
  writeFileSync(join(projDir, 'components/Chip/preview.html'), '<!-- @dsCard group="Status" height=64 -->\n<!doctype html><html><head><link rel="stylesheet" href="../../tokens.css"><style>body{margin:0;padding:16px;background:var(--bg);color:var(--fg);font-family:var(--font-body)}.chip{display:inline-block;padding:4px 10px;border:1px solid var(--border);border-radius:var(--radius-md)}</style></head><body><span class="chip">Verified</span></body></html>');

  const pageA = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="craft-tweaks" content='[{"id":"accent","label":"Accent","type":"color","target":"--accent"},{"id":"radius","label":"Radius","type":"range","target":"--radius-md","min":0,"max":24,"step":2,"unit":"px"}]'>
<title>Studio Landing</title>
<style>/* tokens:start */
${sharedTokensCss}
/* tokens:end */
* { box-sizing: border-box; }
body { margin: 0; background: var(--bg); color: var(--fg); font-family: var(--font-body); font-size: var(--text-body); line-height: 1.5; }
main { max-width: 960px; margin: 0 auto; padding: var(--space-6); }
.card { background: var(--surface); border: 1.5px solid var(--border); border-radius: var(--radius-md); padding: var(--space-6); display: grid; gap: var(--space-4); }
h1 { margin: 0; font-family: var(--font-display); font-size: var(--text-hero); line-height: 1.1; }
p { margin: 0; color: var(--muted); }
.cta { display: inline-flex; align-items: center; justify-content: center; min-height: 44px; min-width: 120px; padding: 10px 18px; border-radius: var(--radius-md); border: 1.5px solid var(--accent); background: var(--accent); color: var(--accent-on); font-weight: 600; text-decoration: none; cursor: pointer; }
.meta { background: var(--surface-2); padding: var(--space-4); border-radius: var(--radius-md); }
</style>
</head>
<body>
<main>
  <section class="card" data-craft-id="hero-card">
    <img src="img/mark.svg" width="48" height="48" alt="Studio mark">
    <h1 data-craft-id="hero-title">Studio Artifact</h1>
    <p data-craft-id="hero-lead">Real tokens, multi-theme contrast, and deterministic export.</p>
    <div class="meta">Secondary surface check</div>
    <div><button type="button" class="cta" data-craft-id="primary-cta" data-theme-toggle id="btn-theme">Switch Theme</button></div>
  </section>
</main>
<script>
document.getElementById('btn-theme').onclick = () => {
  const h = document.documentElement;
  h.setAttribute('data-theme', h.getAttribute('data-theme') === 'dark' ? 'light' : 'dark');
};
</script>
</body>
</html>`;
  const pageB = pageA.replace('Studio Artifact', 'Second Screen').replace('Studio Landing', 'Studio Details');
  writeFileSync(join(projDir, 'index.html'), pageA);
  writeFileSync(join(projDir, 'detail.html'), pageB);

  const designManifest = {
    version: 2,
    title: 'Studio Design Canvas',
    tokens: 'tokens.css',
    pages: [
      { id: 'main', name: 'Main Flows' },
      { id: 'alt', name: 'Archive' },
    ],
    sections: [
      { id: 'sec-hero', name: 'Landing & Detail', x: -40, y: -40, w: 1860, h: 980, page: 'main' },
    ],
    notes: [
      { id: 'n-title', kind: 'title1', text: 'Core Screens', x: 0, y: -120, page: 'main' },
      { id: 'n-sticky', kind: 'sticky', text: 'Check high-contrast borders', x: 1520, y: 40, w: 220, page: 'main' },
    ],
    artboards: [
      { id: 'landing-desktop', title: 'Landing Desktop', file: 'index.html', width: 800, height: 600, x: 0, y: 0, page: 'main', print: 'fixed', guides: [{ kind: 'columns', count: 12, gutter: 16, margin: 24 }] },
      { id: 'detail-desktop', title: 'Detail Desktop', file: 'detail.html', width: 800, height: 600, x: 880, y: 0, page: 'main', print: 'fixed' },
    ],
    exports: [
      { format: 'package', out: 'dist/ds-pkg', name: 'Studio System' },
      { format: 'html-bundle', out: 'dist/bundle', file: 'index.html' },
    ],
  };
  const manifestPath = join(projDir, 'design.json');
  writeFileSync(manifestPath, JSON.stringify(designManifest, null, 2));

  // 3. Standalone Design System Package export (--format package).
  {
    const pkgDir = join(work, 'out-pkg');
    const pkgRes = exportPackage(manifestPath, { outDir: pkgDir, name: 'Studio System' });
    assert.equal(pkgRes.format, 'package');
    for (const f of ['tokens.css', 'tokens.json', 'tokens.dtcg.json', 'theme.tailwind.css', 'README.md', 'preview.html', 'manifest.json']) {
      assert.ok(existsSync(join(pkgDir, f)), `package includes ${f}`);
    }
    assert.equal(pkgRes.manifest.manifestVersion, 3);
    assert.equal(pkgRes.manifest.cover, 'components/Cover/preview.html', 'package mounts Cover/preview.html automatically');
    assert.equal(pkgRes.manifest.components.length, 1, 'package indexes authored Chip component preview');
    assert.equal(pkgRes.manifest.components[0].name, 'Chip');
    assert.equal(pkgRes.manifest.contrastAudit.passed, true, 'package contrast audit passes');
    assert.ok(readFileSync(join(pkgDir, 'README.md'), 'utf8').includes('Computed WCAG contrast'), 'README contains computed contrast matrix');
  }

  // 4. Standalone HTML bundle export (--format html-bundle) + design.json batch exports[] runner.
  {
    const bundleDir = join(work, 'out-bundle');
    const bRes = exportHtmlBundle(join(projDir, 'index.html'), { outDir: bundleDir });
    assert.ok(bRes.files.includes('index.html') && bRes.files.includes('img/mark.svg') && bRes.files.includes('tokens.css'), 'html-bundle copies HTML, local SVG, and tokens.css');
    const batchRes = await runExport([manifestPath]);
    assert.equal(batchRes.exitCode, 0);
    assert.equal(batchRes.result.exports.length, 2, 'design.json exports[] runs all declared targets');
    assert.ok(existsSync(join(projDir, 'dist/ds-pkg/preview.html')), 'batch export created package preview.html');
    assert.ok(existsSync(join(projDir, 'dist/bundle/img/mark.svg')), 'batch export created html-bundle');
  }

  // Browser tests: PDF (Fixed, Combined Multi-page, Flow + Grayscale check), Hi-DPI @2x PNG, preview.mjs v2 UI, and batch verify.mjs design.json.
  if (process.env.CI || !findBrowser()) {
    console.log('P1 browser checks skipped: browser unavailable or CI');
  } else {
    const browser = await launchBrowser({ prefix: 'craft-p1-browser-' });
    try {
      // 5. Fixed single-page PDF + --grayscale-check.
      const fixedPdf = join(work, 'fixed.pdf');
      const fixedRes = await exportPdf(join(projDir, 'index.html'), {
        outPath: fixedPdf, printMode: 'fixed', width: 800, height: 600, grayscaleCheck: true,
      }, browser);
      assert.equal(readFileSync(fixedPdf).subarray(0, 5).toString('ascii'), '%PDF-', 'fixed PDF has valid %PDF- magic header');
      assert.ok(fixedRes.bytes > 1000, 'fixed PDF is non-empty');
      assert.ok(fixedRes.grayscalePng && existsSync(fixedRes.grayscalePng), 'grayscale check PNG written');
      assert.equal(readFileSync(fixedRes.grayscalePng).subarray(1, 4).toString('ascii'), 'PNG', 'grayscale check is valid PNG');

      // 6. Combined multi-artboard PDF from design.json.
      const comboPdf = join(work, 'combined.pdf');
      const comboRes = await exportPdf(manifestPath, { outPath: comboPdf }, browser);
      assert.equal(comboRes.combined, true);
      assert.equal(comboRes.pages, 2);
      assert.equal(readFileSync(comboPdf).subarray(0, 5).toString('ascii'), '%PDF-', 'combined multi-page PDF has valid %PDF- header');

      // 7. Flow A4 PDF.
      const flowPdf = join(work, 'flow-a4.pdf');
      await exportPdf(join(projDir, 'index.html'), { outPath: flowPdf, paper: 'a4', printMode: 'flow' }, browser);
      assert.equal(readFileSync(flowPdf).subarray(0, 5).toString('ascii'), '%PDF-', 'flow A4 PDF has valid %PDF- header');

      // 8. Hi-DPI @2x PNG export verifies exact 2x pixel dimensions in PNG IHDR.
      const hidpiPng = join(work, 'hero@2x.png');
      const pngRes = await exportPng(join(projDir, 'index.html'), { outPath: hidpiPng, width: 800, height: 600, scale: 2 }, browser);
      const pngBuf = readFileSync(hidpiPng);
      assert.equal(pngBuf.subarray(1, 4).toString('ascii'), 'PNG');
      assert.equal(pngBuf.readUInt32BE(16), 1600, '@2x PNG width is exact 1600px');
      assert.equal(pngBuf.readUInt32BE(20), 1200, '@2x PNG height is exact 1200px');
      assert.equal(pngRes.width, 1600);

      // 8b. design.json PNG export respects artboard filter and writes a single PNG file without forcing full-page height.
      const abPng = join(work, 'hero-single@2x.png');
      const abPngRes = await exportPng(manifestPath, { outPath: abPng, artboard: 'landing-desktop', width: 800, height: 500, scale: 2 }, browser);
      assert.equal(abPngRes.outputs.length, 1, 'artboard filter exports only selected artboard');
      assert.equal(statSync(abPng).isFile(), true, 'single-artboard .png target writes a file, not a directory');
      assert.equal(abPngRes.outputs[0].width, 1600);
      assert.equal(abPngRes.outputs[0].height, 1000);

      // 9. Package preview.html renders cleanly in Chromium & switches themes live.
      const pkgPreviewUrl = pathToFileURL(join(work, 'out-pkg/preview.html')).href;
      const pPage = await browser.openPage();
      try {
        await pPage.send('Page.enable');
        const loaded = pPage.once('Page.loadEventFired', 15000);
        await pPage.send('Page.navigate', { url: pkgPreviewUrl });
        await loaded.catch(() => {});
        const res = await pPage.send('Runtime.evaluate', {
          expression: `(() => {
            const hcBtn = document.querySelector('[data-set-theme="high-contrast"]');
            if (hcBtn) hcBtn.click();
            return {
              swatches: document.querySelectorAll('.ds-swatch').length,
              coverFrame: Boolean(document.querySelector('.ds-cover-frame iframe')),
              compCards: document.querySelectorAll('.ds-comp-card').length,
              themeAfterClick: document.documentElement.getAttribute('data-theme'),
            };
          })()`,
          returnByValue: true,
        });
        const v = res.result.value;
        assert.ok(v.swatches >= 8, `preview.html renders color swatches (${v.swatches})`);
        assert.equal(v.coverFrame, true, 'preview.html mounts Cover iframe');
        assert.equal(v.compCards, 1, 'preview.html mounts Chip component preview');
        assert.equal(v.themeAfterClick, 'high-contrast', 'preview.html theme button switches to high-contrast');
      } finally {
        await pPage.close();
      }

      // 10. Live preview.mjs v2: pages, sections, notes, guides, Click Inspector, Tokens & Contrast drawer, Tweaks drawer.
      const previewProc = spawn(process.execPath, [join(scriptsDir, 'preview.mjs'), projDir, '--port', '4291'], { stdio: ['ignore', 'pipe', 'pipe'] });
      let previewUrl = null;
      await new Promise((ok, fail) => {
        const timer = setTimeout(() => fail(new Error('preview.mjs failed to start within 8s')), 8000);
        previewProc.stdout.on('data', chunk => {
          const m = chunk.toString().match(/http:\/\/127\.0\.0\.1:\d+\//);
          if (m) { previewUrl = m[0]; clearTimeout(timer); ok(); }
        });
        previewProc.on('exit', code => { clearTimeout(timer); fail(new Error('preview.mjs exited early: ' + code)); });
      });
      try {
        const apiBoard = await (await fetch(previewUrl + 'api/board')).json();
        assert.equal(apiBoard.version, 2);
        assert.equal(apiBoard.pages.length, 2);
        assert.equal(apiBoard.sections.length, 1);
        assert.equal(apiBoard.notes.length, 2);
        assert.equal(apiBoard.artboards[0].guides.length, 1);

        const viewHtml = await (await fetch(previewUrl + 'view/index.html')).text();
        assert.ok(viewHtml.includes('high-contrast') && viewHtml.includes('btn-reduced-motion'), '/view/ toolbar has High Contrast & Reduce Motion');

        const page = await browser.openPage();
        try {
          await page.send('Page.enable');
          const loaded = page.once('Page.loadEventFired', 15000);
          await page.send('Page.navigate', { url: previewUrl });
          await loaded.catch(() => {});
          await new Promise(ok => setTimeout(ok, 450));
          const uiCheck = await page.send('Runtime.evaluate', {
            expression: `(() => {
              const pagesShown = !document.getElementById('pages-bar').hidden;
              const secCount = document.querySelectorAll('.canvas-section').length;
              const noteCount = document.querySelectorAll('.canvas-note-title1, .canvas-note-sticky').length;
              // Toggle Tokens drawer
              document.getElementById('btn-tokens').click();
              const tokensText = document.getElementById('tokens-drawer').innerText;
              // Toggle Tweaks drawer & change --radius-md
              document.getElementById('btn-tweaks').click();
              const rangeInput = document.querySelector('#tweaks-drawer input[type="range"]');
              let radiusAfter = null;
              if (rangeInput) {
                rangeInput.value = '20';
                rangeInput.dispatchEvent(new Event('input', { bubbles: true }));
                const doc0 = document.querySelector('.board iframe')?.contentDocument;
                radiusAfter = doc0?.documentElement?.style?.getPropertyValue('--radius-md')?.trim() ?? null;
              }
              // Toggle Inspect mode and click h1 inside first board
              document.getElementById('btn-inspect').click();
              const h1 = document.querySelector('.board iframe')?.contentDocument?.querySelector('h1');
              if (h1) h1.click();
              const inspHidden = document.getElementById('inspector-drawer').hidden;
              const inspText = document.getElementById('inspector-drawer').innerText;
              return { pagesShown, secCount, noteCount, tokensText, radiusAfter, inspHidden, inspText };
            })()`,
            returnByValue: true,
          });
          const u = uiCheck.result.value;
          assert.equal(u.pagesShown, true, 'pages bar visible for design.json v2');
          assert.equal(u.secCount, 1, 'canvas section rendered');
          assert.equal(u.noteCount, 2, 'title1 & sticky notes rendered');
          assert.ok(u.tokensText.includes('Good contrast'), 'Tokens & Contrast drawer computes live contrast');
          assert.equal(u.radiusAfter, '20px', 'Tweaks drawer mutates --radius-md live');
          assert.equal(u.inspHidden, false, 'Click Inspector opens on element click');
          assert.ok(u.inspText.includes('hero-title') && u.inspText.includes('Copy for agent'), 'Inspector shows data-craft-id and Copy for agent');
        } finally {
          await page.close();
        }
      } finally {
        previewProc.kill('SIGTERM');
      }
    } finally {
      await browser.close();
    }

    // 11. Batch verify.mjs design.json verifies all artboards in one Chromium run.
    const statePath = makeReadyState(join(projDir, '.craft-guide.json'));
    let rawBatch = '';
    const origLog = console.log;
    console.log = v => { rawBatch = String(v); };
    let batchStatus;
    try {
      batchStatus = await verify([manifestPath, '--state', statePath, '--wait', '0']);
    } finally {
      console.log = origLog;
    }
    assert.equal(batchStatus, 0, 'batch verify.mjs design.json passes cleanly: ' + rawBatch);
    const batchData = JSON.parse(rawBatch);
    assert.equal(batchData.mode, 'batch');
    assert.equal(batchData.passed, true);
    assert.equal(batchData.counts.artboards, 2);
    assert.equal(batchData.counts.passedArtboards, 2);
    assert.ok(existsSync(batchData.report), 'batch summary.json written to disk');
  }

  // 12. P2: Offline Google Fonts registry & pre-render static URL axis/script validator + doc integrity.
  {
    const gfReg = JSON.parse(readFileSync(join(skill, 'references/google-fonts.json'), 'utf8'));
    assert.equal(gfReg.schemaVersion, 1);
    assert.ok(Object.keys(gfReg.families).length >= 65, 'google-fonts.json covers >= 65 verified families');
    for (const cyrFam of ['Cormorant Garamond', 'Playfair Display', 'Oswald', 'Unbounded', 'Dela Gothic One', 'Manrope']) {
      assert.ok(gfReg.families[cyrFam]?.scripts?.includes('cyrillic'), `google-fonts.json includes Cyrillic display/sans family ${cyrFam}`);
    }
    const cyrDisplayHtml = `<!doctype html><html lang="ru"><head>
      <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Cormorant+Garamond:ital,wght@0,400..700;1,400&family=Unbounded:wght@400..800&family=Dela+Gothic+One&family=Manrope:wght@400..700&display=swap">
      <style>/* tokens:start */:root{--bg:#fff;--fg:#111}/* tokens:end */body{background:var(--bg);color:var(--fg)}</style>
    </head><body><h1>Шахматный клуб «Ферзь»</h1></body></html>`;
    assert.deepEqual(validateGoogleFontLinks(cyrDisplayHtml), [], 'new Cyrillic display Google Fonts pass static axis/script validation cleanly');
    assert.equal(gfReg.families['IBM Plex Sans'].reserved, true, 'IBM Plex Sans carries RFN reserved: true');
    assert.equal(gfReg.families['Space Grotesk'].weights[1], 700, 'Space Grotesk max weight is 700');
    assert.equal(gfReg.families['Space Grotesk'].italic, false, 'Space Grotesk has no italic');

    const badAxisHtml = `<!doctype html><html><head>
      <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Space+Grotesk:ital,wght@0,400;1,800&family=Libre+Baskerville:wght@400..700&display=swap">
      <style>/* tokens:start */:root{--bg:#fff;--fg:#111}/* tokens:end */body{background:var(--bg);color:var(--fg)}</style>
    </head><body><h1>Test</h1></body></html>`;
    const badAxisFindings = validateGoogleFontLinks(badAxisHtml);
    assert.ok(badAxisFindings.some(f => f.code === 'google-fonts-axis' && /italic/i.test(f.message)), 'flags Space Grotesk ital=1');
    assert.ok(badAxisFindings.some(f => f.code === 'google-fonts-axis' && /800/.test(f.message)), 'flags Space Grotesk weight 800');
    assert.ok(badAxisFindings.some(f => f.code === 'google-fonts-axis' && /static/i.test(f.message)), 'flags static Libre Baskerville range syntax');
    const staticCheck = inspectHtml(badAxisHtml);
    assert.ok(staticCheck.warnings.some(w => w.code === 'google-fonts-axis'), 'inspectHtml surfaces google-fonts-axis warning');

    const badScriptHtml = `<!doctype html><html lang="ru"><head>
      <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Newsreader:wght@400..700&display=swap">
      <style>/* tokens:start */:root{--bg:#fff;--fg:#111}/* tokens:end */body{background:var(--bg);color:var(--fg)}</style>
    </head><body><h1>Шахматный клуб</h1></body></html>`;
    const scriptFindings = validateGoogleFontLinks(badScriptHtml);
    assert.ok(scriptFindings.some(f => f.code === 'google-fonts-script' && f.severity === 'advisory' && /cyrillic/i.test(f.message)), 'emits advisory when Cyrillic HTML links only Latin-only Newsreader');

    const goodGfHtml = `<!doctype html><html lang="ru"><head>
      <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Literata:ital,wght@0,400..700;1,400&family=Inter:wght@400;600&display=swap">
      <style>/* tokens:start */:root{--bg:#fff;--fg:#111}/* tokens:end */body{background:var(--bg);color:var(--fg)}</style>
    </head><body><h1>Шахматный клуб</h1></body></html>`;
    assert.deepEqual(validateGoogleFontLinks(goodGfHtml), [], 'valid Cyrillic-capable Literata + Inter produces 0 warnings');

    // P2 reference integrity assertions.
    const pd = readFileSync(join(skill, 'references/print-and-diagrams.md'), 'utf8');
    for (const kw of ['spine', 'Swimlanes', 'Tournament brackets', 'Causal loops', 'trifolds', 'grayscale-check', 'shared baseline']) {
      assert.ok(pd.includes(kw), `print-and-diagrams.md covers ${kw}`);
    }
    const vc = readFileSync(join(skill, 'references/visual-concepts.md'), 'utf8');
    assert.ok(vc.includes('data-picture-slot') && vc.includes('Strict honest `alt`'), 'visual-concepts.md covers data-picture-slot & honest alt');
    const ch = readFileSync(join(skill, 'references/charter.md'), 'utf8');
    assert.ok(ch.includes('CDN supply-chain pinning') && ch.includes('proprietary/copyrighted UI'), 'charter.md covers CDN pinning & IP honesty');
    const cc = readFileSync(join(skill, 'references/charter-craft.md'), 'utf8');
    assert.ok(cc.includes('WCAG 2.3.1') && cc.includes('@property --n'), 'charter-craft.md covers WCAG 2.3.1 Three Flashes & @property --n');
  }

  // 13. Architectural craft upgrade: regime-aware tokens.mjs, conic-gradient & translucent hairline borders, modular html-bundle --inline.
  {
    const expressiveHtml = `<!doctype html><html><head><style>/* tokens:start */
:root { --bg: #0f1115; --fg: #f4f1ea; --accent: #ff4d2e; --unused-tone: #123456; }
/* tokens:end */
body { background: var(--bg); color: var(--fg); }
.hero { background-image: conic-gradient(from 90deg, #ff4d2e, #1648d8); box-shadow: 0 24px 64px rgba(15, 17, 21, 0.45); border: 1px solid rgba(255, 255, 255, 0.14); border-radius: 22px; }
h1 { font-size: clamp(56px, 8vw, 132px); }
</style></head><body><section class="hero"><h1>Poster</h1></section></body></html>`;

    const strictCheck = inspectHtml(expressiveHtml, { regime: 'instrument' });
    const strictBlocking = strictCheck.warnings.filter(w => w.severity !== 'advisory');
    assert.ok(strictBlocking.some(w => w.code === 'literal'), 'instrument regime keeps decorative literals blocking');
    assert.ok(strictBlocking.some(w => w.code === 'unused-token'), 'instrument regime keeps unused-token blocking');

    const editorialCheck = inspectHtml(expressiveHtml, { regime: 'editorial' });
    const editorialBlocking = editorialCheck.warnings.filter(w => w.severity !== 'advisory');
    assert.equal(editorialBlocking.length, 0, 'editorial regime treats decorative shadows, conic-gradient, radii, display sizes & unused tokens as non-blocking advisory: ' + JSON.stringify(editorialBlocking));
    assert.ok(editorialCheck.warnings.some(w => w.code === 'literal' && w.severity === 'advisory'), 'editorial still reports decorative literals as advisory');

    const brokenEditorial = inspectHtml(`<!doctype html><html><head><style>/* tokens:start */:root{--bg:#fff;--fg:#111}/* tokens:end */body{background:var(--bg);color:var(--missing-ink)}</style></head><body><h1>Broken</h1></body></html>`, { regime: 'editorial' });
    assert.ok(brokenEditorial.warnings.some(w => w.code === 'undefined-token' && w.severity !== 'advisory'), 'editorial regime still blocks broken undefined-token references');

    // Modular multi-file HTML bundle with CSS @import + --inline single-file output.
    const modDir = join(work, 'modular-site');
    mkdirSync(modDir, { recursive: true });
    writeFileSync(join(modDir, 'tokens.css'), '/* tokens:start */\n:root { --bg: #ffffff; --fg: #111111; }\n/* tokens:end */\n');
    writeFileSync(join(modDir, 'extra.css'), '.badge { font-weight: 700; }\n');
    writeFileSync(join(modDir, 'styles.css'), '@import "./extra.css";\nbody { background: var(--bg); color: var(--fg); }\n');
    writeFileSync(join(modDir, 'app.js'), 'window.__ready = true;\n');
    writeFileSync(join(modDir, 'index.html'), '<!doctype html><html><head><link rel="stylesheet" href="./tokens.css"><link rel="stylesheet" href="./styles.css"></head><body><h1>Modular</h1><script src="./app.js"></script></body></html>');

    const modBundle = exportHtmlBundle(join(modDir, 'index.html'), { outDir: join(work, 'out-mod-bundle') });
    assert.ok(modBundle.files.includes('extra.css') && modBundle.files.includes('app.js'), 'html-bundle crawls CSS @import and local JS');
    const inlineBundle = exportHtmlBundle(join(modDir, 'index.html'), { outDir: join(work, 'out-inline-bundle'), inline: true });
    const inlinedHtml = readFileSync(join(work, 'out-inline-bundle/index.html'), 'utf8');
    assert.ok(inlineBundle.inline === true && inlinedHtml.includes('data-inlined="tokens.css"') && inlinedHtml.includes('data-inlined="app.js"'), 'html-bundle --inline embeds linked local CSS and JS cleanly');

    // Linked modular styles.css must catch broken undefined-token references even in editorial mode.
    const badModDir = join(work, 'modular-bad-token');
    mkdirSync(badModDir, { recursive: true });
    writeFileSync(join(badModDir, 'tokens.css'), '/* tokens:start */\n:root { --bg: #ffffff; --fg: #111111; }\n/* tokens:end */\n');
    writeFileSync(join(badModDir, 'styles.css'), 'body { background: var(--bg); color: var(--typo-missing-ink); }\n');
    const badModHtml = '<!doctype html><html><head><link rel="stylesheet" href="./tokens.css"><link rel="stylesheet" href="./styles.css"></head><body><h1>Broken</h1></body></html>';
    writeFileSync(join(badModDir, 'index.html'), badModHtml);
    const badModCheck = inspectHtml(badModHtml, { sourceFile: join(badModDir, 'index.html'), regime: 'editorial' });
    assert.ok(badModCheck.warnings.some(w => w.code === 'undefined-token' && w.severity !== 'advisory' && w.message.includes('--typo-missing-ink')), 'modular linked styles.css blocks undefined-token references');
  }

  // 14. Focus craft, cramped-column / lopsided-void detectors in inspect.mjs & honest theme toolbar in preview.mjs.
  const chrome2 = findBrowser();
  if (chrome2) {
    const craftDir = join(work, 'craft-detectors');
    mkdirSync(craftDir, { recursive: true });
    writeFileSync(join(craftDir, 'single.html'), `<!doctype html><html><head><style>
      body { margin: 0; background: #ffffff; color: #111111; font-family: system-ui; padding: 32px; }
    </style></head><body><h1>Single Theme</h1></body></html>`);
    writeFileSync(join(craftDir, 'media-dark.html'), `<!doctype html><html><head><style>
      body { margin: 0; background: #ffffff; color: #111111; font-family: system-ui; padding: 32px; }
      @media (prefers-color-scheme: dark) {
        body { background: #101318; color: #f5f5f5; }
      }
    </style></head><body><h1>Media Dark Only</h1></body></html>`);
    writeFileSync(join(craftDir, 'bad-craft.html'), `<!doctype html><html><head><style>
      * { box-sizing: border-box; }
      body { margin: 0; font-family: system-ui, sans-serif; background: #ffffff; color: #111111; }
      header { height: 360px; padding: 48px; background: #eceef0; }
      .split { max-width: 1200px; margin: 0 auto; padding: 48px 0; display: grid; grid-template-columns: 0.36fr 0.64fr; gap: 48px; align-items: start; }
      .right-col { display: grid; gap: 36px; }
      .hero-box { height: 420px; background: #dfe3e8; padding: 24px; }
      .ribbon { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 12px; }
      .slot { padding: 12px 8px; }
      .red-band { background: #9b2008; color: #ffffff; padding: 64px 48px; }
      .red-band input { background: transparent; border: 0; border-bottom: 2px solid #ffffff; color: #ffffff; min-height: 44px; padding: 8px 2px; }
      .red-band input:focus-visible, .red-band button:focus-visible { outline: 2px solid transparent; box-shadow: 0 0 0 2px #9b2008, 0 0 0 4px #0d1014; }
      .red-band button { background: #0d1014; color: #ffffff; border: 0; min-height: 44px; padding: 0 24px; border-radius: 999px; }
      .nav-cta, .hero-cta { display: inline-flex; align-items: center; min-height: 40px; padding: 0 18px; background: #0e4a35; color: #ffffff; text-decoration: none; border-radius: 4px; }
      .gap-after { margin-bottom: 140px; }
      .gap-before { margin-top: 140px; }
    </style></head><body>
      <header><nav><a class="nav-cta" href="#claim">Reserve a board</a></nav><h1>Studio Header</h1><div><a class="hero-cta" href="#claim">Reserve a board</a></div></header>
      <main>
        <section class="split gap-after">
          <div class="rail"><h2>Short rail heading</h2><p>Two short sentences of narrative copy sitting beside a tall multi-block right column.</p></div>
          <div class="right-col">
            <div class="hero-box"><p>Tall photographic feature block occupying the top of the right column.</p></div>
            <div class="ribbon">
              <article class="slot"><h3>Tuesday</h3><p>Three matched rapid games with post-game board analysis at the bar.</p></article>
              <article class="slot"><h3>Thursday</h3><p>Five-round open Swiss ladder with walk-in pairings for all levels.</p></article>
              <article class="slot"><h3>Saturday</h3><p>Long-form rated afternoon rounds on weighted sets under skylight.</p></article>
              <article class="slot"><h3>Sunday</h3><p>Unpaired drop-in tables, endgame clinics, and casual boards all day.</p></article>
            </div>
          </div>
        </section>
        <section class="red-band gap-before" id="claim">
          <label for="u">Your name</label>
          <input id="u" type="text" placeholder="Nadia">
          <button type="button">Claim a board</button>
        </section>
      </main>
    </body></html>`);
    writeFileSync(join(craftDir, 'good-craft.html'), `<!doctype html><html><head><style>
      * { box-sizing: border-box; }
      body { margin: 0; font-family: system-ui, sans-serif; background: #ffffff; color: #111111; }
      header { padding: 48px; background: #eceef0; }
      .wrap { max-width: 1200px; margin: 0 auto; padding: 48px 0; }
      .split { display: grid; grid-template-columns: 0.4fr 0.6fr; gap: 48px; align-items: stretch; }
      .rail { display: flex; flex-direction: column; justify-content: space-between; }
      .hero-box { height: 360px; background: #dfe3e8; padding: 24px; }
      .ribbon { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 24px; margin-top: 48px; }
      .slot { padding: 16px 0; }
      .red-band { background: #b8270a; color: #ffffff; padding: 64px 48px; }
      .red-band input { background: transparent; border: 0; border-bottom: 2px solid rgba(255,255,255,0.65); color: #ffffff; min-height: 44px; padding: 8px 6px; }
      .red-band input:focus, .red-band input:focus-visible { outline: 2px solid transparent; border-bottom-color: #ffffff; box-shadow: inset 0 -2px 0 #ffffff; background: rgba(255,255,255,0.14); }
      .red-band button { background: #0d1014; color: #ffffff; border: 0; min-height: 44px; padding: 0 24px; border-radius: 999px; }
      .red-band button:focus-visible { outline: 2px solid transparent; box-shadow: 0 0 0 2px #b8270a, 0 0 0 4px #ffffff; }
    </style></head><body>
      <header><h1>Studio Header</h1></header>
      <main>
        <section class="wrap">
          <div class="split">
            <div class="rail"><div><h2>Balanced rail heading</h2><p>Two short sentences of narrative copy anchored cleanly.</p></div><p>28 boards · DGT clocks · Walk-in pairings</p></div>
            <div class="hero-box"><p>Photographic feature block balanced cleanly against the rail.</p></div>
          </div>
          <div class="ribbon">
            <article class="slot"><h3>Tuesday</h3><p>Three matched rapid games with post-game board analysis at the bar.</p></article>
            <article class="slot"><h3>Thursday</h3><p>Five-round open Swiss ladder with walk-in pairings for all levels.</p></article>
            <article class="slot"><h3>Saturday</h3><p>Long-form rated afternoon rounds on weighted sets under skylight.</p></article>
            <article class="slot"><h3>Sunday</h3><p>Unpaired drop-in tables, endgame clinics, and casual boards all day.</p></article>
          </div>
        </section>
        <section class="red-band gap-before" id="claim">
          <label for="u">Your name</label>
          <input id="u" type="text" placeholder="Nadia">
          <button type="button">Claim a board</button>
        </section>
      </main>
    </body></html>`);

    const browser2 = await launchBrowser(chrome2);
    try {
      const inspectOne = async filePath => {
        const p = await browser2.openPage();
        try {
          await p.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
          await p.send('Page.enable');
          const loaded = p.once('Page.loadEventFired', 15000);
          await p.send('Page.navigate', { url: pathToFileURL(filePath).href });
          await loaded.catch(() => {});
          return await inspectPage(p.send, { width: 1440, height: 900, skipTabKeyboard: true, skipReducedMotion: true });
        } finally {
          await p.close();
        }
      };
      const badRep = await inspectOne(join(craftDir, 'bad-craft.html'));
      const badCodes = new Set(badRep.findings.map(f => f.code));
      const badAdvCodes = new Set(badRep.advisory.map(f => f.code));
      assert.ok(badCodes.has('cramped-multi-column'), 'inspect.mjs catches cramped 4-column schedule inside narrow sub-column: ' + JSON.stringify([...badCodes]));
      assert.ok(badCodes.has('lopsided-grid-void'), 'inspect.mjs catches lopsided 2-column grid dead vertical void: ' + JSON.stringify([...badCodes]));
      assert.ok(badCodes.has('underline-focus-box'), 'inspect.mjs catches outer box-shadow rectangle on borderless underline input: ' + JSON.stringify([...badCodes]));
      assert.ok(badCodes.has('focus-ring-low-contrast'), 'inspect.mjs catches dark focus ring (< 3:1) on saturated red band: ' + JSON.stringify([...badCodes]));
      assert.ok(badAdvCodes.has('excessive-section-gap'), 'inspect.mjs flags wide > 175px blank vertical section seam as advisory: ' + JSON.stringify([...badAdvCodes]));
      assert.ok(badAdvCodes.has('duplicate-viewport-cta'), 'inspect.mjs catches duplicate opening-screen CTA label in header + hero: ' + JSON.stringify([...badAdvCodes]));

      // Mobile scroll bloat detector on 390x844.
      writeFileSync(join(craftDir, 'tall-mobile.html'), `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><style>body{margin:0}main section{height:1600px;padding:48px}</style></head><body><main><section><h1>One</h1></section><section><h2>Two</h2></section><section><h2>Three</h2></section><section><h2>Four</h2></section></main></body></html>`);
      const mp = await browser2.openPage();
      try {
        await mp.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
        await mp.send('Page.enable');
        const mLoaded = mp.once('Page.loadEventFired', 15000);
        await mp.send('Page.navigate', { url: pathToFileURL(join(craftDir, 'tall-mobile.html')).href });
        await mLoaded.catch(() => {});
        const mRep = await inspectPage(mp.send, { width: 390, height: 844, skipTabKeyboard: true, skipReducedMotion: true });
        assert.ok(mRep.advisory.some(a => a.code === 'mobile-scroll-bloat'), 'inspect.mjs emits mobile-scroll-bloat advisory when 390px page exceeds 6.5x vh');
      } finally {
        await mp.close();
      }

      const goodRep = await inspectOne(join(craftDir, 'good-craft.html'));
      const goodCodes = new Set([...goodRep.findings, ...goodRep.advisory].map(f => f.code));
      for (const code of ['cramped-multi-column', 'lopsided-grid-void', 'underline-focus-box', 'focus-ring-low-contrast', 'excessive-section-gap', 'duplicate-viewport-cta']) {
        assert.ok(!goodCodes.has(code), `clean layout & focus craft avoids ${code}`);
      }

      // Focus-ring halo regression: soft translucent/blurred box-shadow halos, crisp inner ring + soft outer halo,
      // strong outline + soft box-shadow halo, and white focus rings over photo hero must NOT trigger false focus-ring-low-contrast.
      const photoSvg = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="400"><rect width="1200" height="400" fill="#17241e"/></svg>');
      writeFileSync(join(craftDir, 'focus-halo.html'), `<!doctype html><html><head><style>
        * { box-sizing: border-box; }
        body { margin: 0; font-family: system-ui, sans-serif; background: #141716; color: #f4f1ea; padding: 32px; }
        .row { display: flex; gap: 16px; flex-wrap: wrap; margin-bottom: 24px; }
        button { min-height: 44px; padding: 0 20px; border-radius: 6px; border: 1px solid #c69a52; background: #1c2220; color: #f4f1ea; cursor: pointer; }
        #btn-outline-halo:focus-visible { outline: 2px solid #f4f1ea; outline-offset: 2px; box-shadow: 0 0 0 6px rgba(198, 154, 82, 0.25); }
        #btn-double-halo:focus-visible { outline: none; box-shadow: 0 0 0 2px #f4f1ea, 0 0 0 6px rgba(198, 154, 82, 0.24), 0 0 14px rgba(198, 154, 82, 0.35); }
        #btn-blur-halo:focus-visible { outline: none; box-shadow: 0 0 12px 4px rgba(198, 154, 82, 0.45); }
        .photo-hero { position: relative; min-height: 240px; padding: 32px; background: #f4f1ea; overflow: hidden; }
        .photo-hero img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; pointer-events: none; }
        .photo-hero button { position: relative; z-index: 1; background: rgba(0,0,0,0.35); color: #ffffff; border: 1px solid #ffffff; }
        .photo-hero button:focus-visible { outline: 2px solid #ffffff; outline-offset: 3px; }
      </style></head><body>
        <div class="row">
          <button id="btn-outline-halo" type="button">Outline + soft halo</button>
          <button id="btn-double-halo" type="button">Crisp ring + soft outer halo</button>
          <button id="btn-blur-halo" type="button">Soft blurred glow</button>
        </div>
        <section class="photo-hero">
          <img src="${photoSvg}" alt="Dark walnut hall">
          <button id="btn-photo-focus" type="button">Hero action</button>
        </section>
      </body></html>`);
      const haloRep = await inspectOne(join(craftDir, 'focus-halo.html'));
      const haloFocusIssues = haloRep.findings.filter(f => f.code === 'focus-ring-low-contrast');
      assert.equal(haloFocusIssues.length, 0, 'soft box-shadow halos, crisp+halo pairs, and photo-hero focus rings emit 0 false focus-ring-low-contrast: ' + JSON.stringify(haloFocusIssues));

      // B2 regression: translucent low-contrast outline (rgba(220,220,220,.55) on white) and weak focus ring added atop
      // a pre-existing dark rest box-shadow MUST be caught, while a valid >= 3:1 box-shadow focus halo passes cleanly.
      writeFileSync(join(craftDir, 'focus-b2.html'), `<!doctype html><html><head><style>
        * { box-sizing: border-box; }
        body { margin: 0; font-family: system-ui, sans-serif; background: #ffffff; color: #111111; padding: 32px; display: flex; gap: 16px; flex-wrap: wrap; }
        button { min-height: 44px; padding: 0 20px; border-radius: 6px; border: 1px solid #111111; background: #111111; color: #ffffff; cursor: pointer; }
        #b2-translucent-outline:focus-visible { outline: 3px solid rgba(220, 220, 220, 0.55); outline-offset: 2px; }
        #b2-rest-shadow-weak-ring { box-shadow: 0 0 0 2px #000000; }
        #b2-rest-shadow-weak-ring:focus-visible { outline: none; box-shadow: 0 0 0 2px #000000, 0 0 0 5px #eeeeee; }
        #b2-rest-shadow-weak-outline { box-shadow: 0 0 0 2px #000000; }
        #b2-rest-shadow-weak-outline:focus-visible { outline: 2px solid #eeeeee; outline-offset: 2px; }
        #b2-valid-shadow-ring:focus-visible { outline: none; box-shadow: 0 0 0 3px rgba(24, 58, 44, 0.85); }
      </style></head><body>
        <button id="b2-translucent-outline" type="button">Translucent weak outline</button>
        <button id="b2-rest-shadow-weak-ring" type="button">Rest shadow + weak focus ring</button>
        <button id="b2-rest-shadow-weak-outline" type="button">Rest shadow + weak outline</button>
        <button id="b2-valid-shadow-ring" type="button">Valid contrast shadow ring</button>
      </body></html>`);
      const b2Rep = await inspectOne(join(craftDir, 'focus-b2.html'));
      const b2FocusSels = b2Rep.findings.filter(f => f.code === 'focus-ring-low-contrast').map(f => f.selector);
      assert.ok(b2FocusSels.includes('#b2-translucent-outline'), 'B2(a): translucent rgba(220,220,220,.55) outline on white is caught: ' + JSON.stringify(b2FocusSels));
      assert.ok(b2FocusSels.includes('#b2-rest-shadow-weak-ring'), 'B2(b1): weak #eee focus ring added atop constant black rest shadow is caught: ' + JSON.stringify(b2FocusSels));
      assert.ok(b2FocusSels.includes('#b2-rest-shadow-weak-outline'), 'B2(b2): weak #eee outline atop constant black rest shadow is caught: ' + JSON.stringify(b2FocusSels));
      assert.ok(!b2FocusSels.includes('#b2-valid-shadow-ring'), 'B2: valid >= 3:1 box-shadow focus halo passes without false positive');

      // Verify preview.mjs disables undeclared themes and emulates @media (prefers-color-scheme: dark).
      const prevProc2 = spawn(process.execPath, [join(scriptsDir, 'preview.mjs'), craftDir, '--port', '4292'], { stdio: ['ignore', 'pipe', 'pipe'] });
      let prevUrl2 = null;
      await new Promise((ok, fail) => {
        const timer = setTimeout(() => fail(new Error('preview.mjs #2 failed to start')), 8000);
        prevProc2.stdout.on('data', chunk => {
          const m = chunk.toString().match(/http:\/\/127\.0\.0\.1:\d+\//);
          if (m) { prevUrl2 = m[0]; clearTimeout(timer); ok(); }
        });
        prevProc2.on('exit', code => { clearTimeout(timer); fail(new Error('preview.mjs #2 exited early: ' + code)); });
      });
      try {
        const tp = await browser2.openPage();
        try {
          await tp.send('Page.enable');
          const l1 = tp.once('Page.loadEventFired', 15000);
          await tp.send('Page.navigate', { url: prevUrl2 + 'view/single.html' });
          await l1.catch(() => {});
          await new Promise(ok => setTimeout(ok, 350));
          const singleRes = await tp.send('Runtime.evaluate', {
            expression: `({
              groupHidden: document.getElementById('theme-group').hidden,
              darkDisabled: document.querySelector('[data-theme-mode="dark"]').disabled,
              darkHidden: document.querySelector('[data-theme-mode="dark"]').hidden,
              hcDisabled: document.querySelector('[data-theme-mode="high-contrast"]').disabled,
              darkTitle: document.querySelector('[data-theme-mode="dark"]').title,
            })`,
            returnByValue: true,
          });
          assert.equal(singleRes.result.value.groupHidden, true, 'single-theme page hides unused theme group cleanly (no grey button clutter)');
          assert.equal(singleRes.result.value.darkDisabled, true, 'single-theme page disables unsupported Dark button');
          assert.equal(singleRes.result.value.darkHidden, true, 'single-theme page hides unsupported Dark button');
          assert.equal(singleRes.result.value.hcDisabled, true, 'single-theme page disables unsupported High Contrast button');
          assert.ok(/Not declared/i.test(singleRes.result.value.darkTitle), 'disabled button explains missing CSS theme');

          const l2 = tp.once('Page.loadEventFired', 15000);
          await tp.send('Page.navigate', { url: prevUrl2 + 'view/media-dark.html' });
          await l2.catch(() => {});
          await new Promise(ok => setTimeout(ok, 350));
          const mediaRes = await tp.send('Runtime.evaluate', {
            expression: `(() => {
              const btn = document.querySelector('[data-theme-mode="dark"]');
              const groupHidden = document.getElementById('theme-group').hidden;
              const hcHidden = document.querySelector('[data-theme-mode="high-contrast"]').hidden;
              const beforeDisabled = btn.disabled;
              btn.click();
              const doc = document.getElementById('frame').contentDocument;
              return {
                groupHidden,
                hcHidden,
                beforeDisabled,
                bgAfter: getComputedStyle(doc.body).backgroundColor,
                hasMediaStyle: Boolean(doc.getElementById('__craft-preview-media-theme')),
              };
            })()`,
            returnByValue: true,
          });
          assert.equal(mediaRes.result.value.groupHidden, false, 'multi-theme page reveals theme group');
          assert.equal(mediaRes.result.value.hcHidden, true, 'undeclared high-contrast button stays hidden on dark-only page');
          assert.equal(mediaRes.result.value.beforeDisabled, false, '@media (prefers-color-scheme: dark) enables Dark button');
          assert.equal(mediaRes.result.value.hasMediaStyle, true, 'preview.mjs injects media dark rules on Dark click');
          assert.equal(mediaRes.result.value.bgAfter, 'rgb(16, 19, 24)', 'clicking Dark switches @media-only dark theme live');
        } finally {
          await tp.close();
        }
      } finally {
        prevProc2.kill('SIGTERM');
      }
    } finally {
      await browser2.close();
    }
  }

  // 15. Regime stress-test bug fixes: ds-json standalone typography roundtrip, transitive dark deferred aliases,
  //     verify.mjs mobile-scroll-bloat escalation (no crash) + publication suppression, and print-media PDF diagnostics.
  {
    // 15a. Standalone --leading-*/--tracking-*/--weight-* tokens survive export --format ds-json -> import losslessly.
    const standaloneCss = `/* tokens:start */
:root {
  --bg: #ffffff;
  --fg: #111111;
  --font-body: "Inter", sans-serif;
  --text-base: 16px;
  --leading-tight: 1.15;
  --leading-normal: 1.5;
  --tracking-wide: 0.06em;
  --weight-bold: 700;
}
/* tokens:end */`;
    const standalonePath = join(work, 'standalone.css');
    writeFileSync(standalonePath, standaloneCss);
    const dsExp = exportTokens(standalonePath, { format: 'ds-json', label: 'standalone.css' });
    assert.ok(Array.isArray(dsExp.json.type?.tokens) && dsExp.json.type.tokens.length === 4, 'ds-json preserves standalone typography tokens: ' + JSON.stringify(dsExp.json.type));
    const reImp = importTokens({ sources: [{ file: 'tokens.json', json: dsExp.json }] });
    for (const tok of ['--leading-tight', '--leading-normal', '--tracking-wide', '--weight-bold', '--text-base']) {
      assert.ok(reImp.css.includes(tok), `ds-json roundtrip restores ${tok}`);
    }
  }

  if (chrome2) {
    const regDir = join(work, 'regime-bugfixes');
    mkdirSync(regDir, { recursive: true });
    // 15b. Dark theme with color-scheme: dark + --focus-ring: var(--accent-hover) must not leak --accent-hover into active consumers.
    const darkAliasPath = join(regDir, 'dark-alias.html');
    writeFileSync(darkAliasPath, `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>/* tokens:start */
:root { color-scheme: light; --bg: #ffffff; --fg: #111111; --font-body: system-ui, sans-serif; --accent: #1d4ed8; --accent-hover: #1e40af; --focus-ring: var(--accent); }
[data-theme="dark"] { color-scheme: dark; --bg: #0b0f15; --fg: #edf2f8; --accent: #60a5fa; --accent-hover: #93c5fd; --focus-ring: var(--accent-hover); }
/* tokens:end */
body { margin: 0; background: var(--bg); color: var(--fg); font-family: var(--font-body); padding: 24px; }
button { background: var(--accent); color: var(--bg); border: 0; padding: 12px 20px; }
button:hover { background: var(--accent-hover); }
button:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; }
</style></head><body><h1>Instrument</h1><button type="button">Run</button></body></html>`);
    const darkTokRes = await runTokensCheck({ file: darkAliasPath, widths: [1440], theme: 'dark', regime: 'instrument', strict: true, json: true });
    const darkBlocking = darkTokRes.report.findings.filter(f => f.severity !== 'advisory');
    assert.equal(darkBlocking.length, 0, 'color-scheme: dark + --focus-ring: var(--accent-hover) defers cleanly without mutation-no-effect: ' + JSON.stringify(darkBlocking));

    // 15c. verify.mjs mobile-scroll-bloat escalation does NOT crash (ReferenceError) and cleanly escalates to review on non-publication while suppressing on publication.
    const bloatPath = join(regDir, 'bloat.html');
    writeFileSync(bloatPath, `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>/* tokens:start */
:root { --bg: #ffffff; --fg: #111111; --font-body: system-ui, sans-serif; }
/* tokens:end */
body { margin: 0; background: var(--bg); color: var(--fg); font-family: var(--font-body); }
section { min-height: 500px; padding: 32px; }
@media (max-width: 480px) { section { min-height: 1850px; } }
</style></head><body><main><section><h1>Heading</h1><p>One</p></section><section><h2>Two</h2><p>Two</p></section><section><h2>Three</h2><p>Three</p></section><section><h2>Four</h2><p>Four</p></section></main></body></html>`);
    const bloatState = makeReadyState(join(regDir, '.bloat-guide.json'));
    const pubState = makeReadyState(join(regDir, '.pub-guide.json'));
    const pubObj = JSON.parse(readFileSync(pubState, 'utf8'));
    pubObj.plan = { ...(pubObj.plan || {}), regime: 'publication' };
    writeFileSync(pubState, JSON.stringify(pubObj, null, 2));

    let rawBloat = '', rawPub = '';
    const origL = console.log;
    console.log = v => { rawBloat = String(v); };
    let bloatExit;
    try {
      bloatExit = await verify([bloatPath, '--state', bloatState, '--stage', 'full', '--width', '1440,390', '--wait', '0']);
    } finally { console.log = origL; }
    assert.equal(bloatExit, 1, 'extreme mobile-scroll-bloat exits 1 (needs-review), NOT crash exit 2: ' + rawBloat);
    const bloatJson = JSON.parse(rawBloat);
    assert.equal(bloatJson.status, 'needs-review');
    assert.ok(bloatJson.topFindings.some(f => f.code === 'mobile-scroll-bloat'), 'escalated mobile-scroll-bloat appears in topFindings');
    assert.ok(bloatJson.next.includes('--no-guard'), 'verify.mjs preserves --no-guard in references/inspection.md hint');

    console.log = v => { rawPub = String(v); };
    let pubExit;
    try {
      pubExit = await verify([bloatPath, '--state', pubState, '--stage', 'full', '--width', '1440,390', '--wait', '0']);
    } finally { console.log = origL; }
    const pubJson = JSON.parse(rawPub);
    assert.equal(pubExit, 0, 'publication regime suppresses mobile-scroll-bloat: ' + rawPub);
    assert.ok(!(pubJson.advisories || []).some(a => a.code === 'mobile-scroll-bloat'), 'publication has zero mobile-scroll-bloat advisories');

    // 15d. Flow PDF diagnostics measure @media print layout & grayscale-check captures beyond Page 1.
    const printOnlyPath = join(regDir, 'print-flow.html');
    writeFileSync(printOnlyPath, `<!doctype html><html lang="en"><head><meta charset="utf-8"><style>
      body { margin: 0; font-family: system-ui; background: #fff; color: #111; }
      .wide-screen { width: 1100px; height: 900px; }
      .page2 { height: 900px; }
      @media print { .wide-screen { width: 700px; } }
    </style></head><body><div class="wide-screen"><h1>Page 1</h1></div><div class="page2"><h2>Page 2</h2></div></body></html>`);
    const pdfRes = await exportPdf(printOnlyPath, { outPath: join(regDir, 'flow.pdf'), printMode: 'flow', paper: 'letter', grayscaleCheck: true });
    assert.ok(pdfRes.diagnostics.docW <= 816, `PDF diagnostics measure @media print width (${pdfRes.diagnostics.docW} <= 816)`);
    assert.ok(pdfRes.grayscalePng && existsSync(pdfRes.grayscalePng), 'Flow PDF emits grayscale PNG');
    const gsBuf = readFileSync(pdfRes.grayscalePng);
    const gsHeight = gsBuf.readUInt32BE(20);
    assert.ok(gsHeight > 1200, `Flow PDF --grayscale-check captures beyond Page 1 (got ${gsHeight}px tall)`);
  }

  console.log('P1/P2 export, ds-json, CVD audit, Google Fonts validator, preview v2, and batch verify checks passed');
} finally {
  rmSync(work, { recursive: true, force: true });
}
