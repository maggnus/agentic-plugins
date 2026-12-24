#!/usr/bin/env node
// Behavioral fixtures: defects, legitimate overflow, fonts, advisory heuristics and final evidence.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { findBrowser, launchBrowser } from '../skills/craft-design/scripts/cdp.mjs';
import { parseShotArgs, runShot, renderOverviewSheet } from '../skills/craft-design/scripts/shot.mjs';

const script = join(dirname(fileURLToPath(import.meta.url)), '../skills/craft-design/scripts/inspect.mjs');
const work = mkdtempSync(join(tmpdir(), 'craft-inspection-test-'));
const html = content => `<!doctype html><html lang="en"><meta name="viewport" content="width=device-width,initial-scale=1">
<style>*{box-sizing:border-box}body{margin:0;padding:16px;font:16px/24px Arial,sans-serif;color:#111;background:white}
button,input{font:inherit;min-height:48px;min-width:96px}section{margin-bottom:16px}h1{font-size:36px;line-height:.9;margin:0 0 24px}
.clipped{width:220px;height:42px;overflow:hidden}.scroll{width:250px;height:60px;overflow:auto}
.stack{position:relative;height:50px}.covered{position:absolute;inset:0 auto auto 0}.cover{position:absolute;left:0;top:0;width:220px;height:30px;background:black;color:white}
@font-face{font-family:BrokenFixture;src:url(data:font/woff2;base64,bm90LWEtZm9udA==)}
</style><body>${content}</body></html>`;
const bad = html(`<section class="clipped" data-craft-id="clip">Visible first row<br>Partly hidden row<br>Entirely hidden row</section>
<section class="stack"><span class="covered" data-craft-id="covered">Covered words</span><div class="cover">Opaque panel</div></section>
<img data-craft-id="broken-image" src="missing.png" width="80" height="80" alt="Missing fixture">
<input data-craft-id="unnamed"><p style="font-family:BrokenFixture,Arial">Fallback sample</p>`);
const good = html(`<h1 data-craft-id="tight-leading">Readable title</h1><p data-craft-id="plain">Readable paragraph</p>
<button data-craft-id="nested"><span>Save changes</span></button>
<section class="scroll" data-craft-id="allowed-scroll">Row one<br>Row two<br>Row three<br>Row four</section>
<div hidden class="clipped">Ignored hidden text with overflow</div>
<label>Name <input value="Ada"></label><button id="open">Open</button><section id="state" hidden>Visible after click</section>
<script>document.querySelector('#open').onclick=()=>document.querySelector('#state').hidden=false</script>`);
const repaired = bad.replace('class="clipped"', '').replace('<div class="cover">Opaque panel</div>', '')
  .replace('src="missing.png"', 'src="data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="80" height="80"/>') + '"')
  .replace('<input data-craft-id="unnamed">', '<input data-craft-id="unnamed" aria-label="Name">');

function runCli(name, source, options = [], env = process.env, width = 720) {
  const file = join(work, name + '.html'), out = join(work, name + '.png');
  writeFileSync(file, source);
  const r = spawnSync(process.execPath, [script, file, '--width', String(width), '--height', '640', '--wait', '0', '--out', out, ...options],
    { encoding: 'utf8', timeout: 60000, env });
  const report = existsSync(join(work, name + '.json')) ? JSON.parse(readFileSync(join(work, name + '.json'), 'utf8')) : null;
  return { ...r, file, out, report };
}

try {
  // Verify fail-closed exit 3 when CHROME_PATH points to an absent binary.
  const absentResult = runCli('absent-browser', good, ['--strict'], { ...process.env, CHROME_PATH: join(work, 'absent') });
  assert.equal(absentResult.status, 3, 'absent CHROME_PATH fails closed with exit 3');
  const invalid = runCli('invalid', good, ['--width', 'Infinity']);
  assert.equal(invalid.status, 2, invalid.stderr);

  // Match the package's browser-test policy: hosted CI may lack a usable sandbox.
  if (process.env.CI || !findBrowser()) {
    console.log(`inspection browser fixtures skipped: ${process.env.CI ? 'CI browser sandbox not assumed' : 'browser unavailable'} (not a pass)`);
  } else {
    const browser = await launchBrowser({ prefix: 'craft-inspection-test-' });
    const run = async (name, source, options = [], width = 720, height = 640) => {
      const file = join(work, name + '.html'), out = join(work, name + '.png');
      writeFileSync(file, source);
      const lines = [];
      const logger = { log: (...a) => lines.push(a.join(' ')), error: (...a) => lines.push(a.join(' ')) };
      const opts = parseShotArgs([file, '--width', String(width), '--height', String(height), '--wait', '0', '--out', out, ...options, '--inspect']);
      const res = await runShot({ ...opts, logger }, browser);
      const report = existsSync(join(work, name + '.json')) ? JSON.parse(readFileSync(join(work, name + '.json'), 'utf8')) : null;
      return { status: res.exitCode, stdout: lines.join('\n'), stderr: '', file, out, report };
    };
    try {
      const badResult = await run('bad', bad, ['--strict']);
      assert.equal(badResult.status, 1, badResult.stdout + badResult.stderr);
      const findings = badResult.report.findings;
      for (const code of ['text-clipped', 'possible-occlusion', 'broken-image', 'control-name', 'font-load-error'])
        assert.ok(findings.some(f => f.code === code), `${code} detected: ${JSON.stringify(findings)}`);
      assert.equal(findings.find(f => f.code === 'text-clipped').craftId, 'clip');
      assert.ok(badResult.report.fonts.some(f => f.actual.some(a => a.glyphCount > 0)), 'actual fonts have rendered glyphs');
      const hash = value => createHash('sha256').update(value).digest('hex');
      assert.equal(badResult.report.sourceSha256, hash(readFileSync(badResult.file)));
      assert.equal(badResult.report.screenshotSha256, hash(readFileSync(badResult.out)));
      assert.equal(readFileSync(badResult.file, 'utf8'), bad, 'inspection leaves source unchanged');

      const valid = await run('good', good, ['--strict']);
      assert.equal(valid.status, 0, valid.stdout + valid.stderr);
      assert.equal(valid.report.summary.errors, 0);
      assert.ok(!valid.report.findings.some(f => ['text-clipped', 'possible-occlusion'].includes(f.code)), 'tight leading, nested labels and ordinary scroll are not defects');
      const fits = await run('no-scroll-contract', good, ['--fit', '--strict']);
      assert.equal(fits.status, 1);
      assert.ok(fits.report.findings.some(f => f.code === 'scroll-region' && f.craftId === 'allowed-scroll'));

      const fixed = await run('repaired', repaired, ['--strict']);
      assert.equal(fixed.status, 0, fixed.stdout + fixed.stderr);
      assert.ok(!fixed.report.findings.some(f => ['text-clipped', 'possible-occlusion', 'broken-image', 'control-name'].includes(f.code)), 'repairs remove the corresponding findings');

      const cutControl = html('<div style="height:80px;width:220px;overflow:hidden"><button data-craft-id="cut-control" style="height:100px">Save</button></div>');
      const clippedControl = await run('clipped-control', cutControl, ['--strict']);
      assert.equal(clippedControl.status, 1, clippedControl.stdout);
      assert.ok(clippedControl.report.findings.some(f => f.code === 'control-clipped' && f.craftId === 'cut-control'));
      assert.ok(!clippedControl.report.findings.some(f => f.code === 'text-clipped'), 'the label fits; the missing target area is the defect');
      const cutHorizontal = await run('clipped-control-x', html('<div style="height:80px;width:130px;overflow:clip"><button style="width:250px;text-align:left">Save</button></div>'), ['--strict']);
      assert.equal(cutHorizontal.status, 1, cutHorizontal.stdout);
      assert.ok(cutHorizontal.report.findings.some(f => f.code === 'control-clipped'));
      const controlRepaired = await run('control-repaired', cutControl.replace('height:80px', 'height:120px'), ['--strict']);
      assert.equal(controlRepaired.status, 0, controlRepaired.stdout);
      const scrollControl = await run('control-scroll', html('<div style="height:80px;width:220px;overflow:auto"><button style="height:100px">Save</button></div>'), ['--strict']);
      assert.equal(scrollControl.status, 0, scrollControl.stdout);
      const ownBorder = await run('control-border', html('<button style="border:12px solid black;overflow:hidden">Save</button>'), ['--strict']);
      assert.equal(ownBorder.status, 0, ownBorder.stdout);
      const fixedControl = html('<div style="height:40px;width:60px;overflow:hidden"><button style="position:fixed;left:200px;top:120px">Save</button></div>');
      assert.equal((await run('control-fixed-escape', fixedControl, ['--strict'])).status, 0, 'a fixed control can escape a static clipping parent');
      const controlTransformed = await run('control-fixed-clipped', html('<div style="height:40px;width:60px;overflow:hidden;translate:0px"><button style="position:fixed;left:200px;top:120px">Save</button></div>'), ['--strict']);
      assert.equal(controlTransformed.status, 1, controlTransformed.stdout);
      assert.ok(controlTransformed.report.findings.some(f => f.code === 'control-clipped'));

      const clicked = await run('clicked', good, ['--click', '#open']);
      assert.equal(clicked.status, 0, clicked.stderr);
      assert.equal(clicked.report.coverage.textNodes, valid.report.coverage.textNodes + 1, 'inspection sees the revealed interaction state');
      assert.deepEqual(clicked.report.state.clicks, ['#open']);
      const outside = await run('outside', html('<p style="position:absolute;top:700px">Outside frame</p>'), ['--fit', '--strict']);
      assert.equal(outside.status, 1);
      assert.ok(outside.report.findings.some(f => f.code === 'outside-frame'));

      const mobileWide = await run('mobile-wide', html('<div style="width:800px;height:40px">Wide content</div>'), ['--strict'], 390);
      assert.equal(mobileWide.status, 1, mobileWide.stdout);
      assert.equal(mobileWide.report.viewport.width, 390, 'requested frame remains separate from expanded mobile layout');
      assert.ok(mobileWide.report.findings.some(f => f.code === 'horizontal-overflow'));
      const mobileFit = await run('mobile-fit', html('<div style="width:800px;height:40px">Wide content</div><p style="position:absolute;top:700px">Below frame</p>'), ['--fit', '--strict'], 390);
      assert.equal(mobileFit.status, 1);
      assert.ok(mobileFit.report.findings.some(f => f.code === 'outside-frame'));

      const fixedText = '<div style="width:100px;height:50px;overflow:hidden"><span style="position:fixed;left:200px;top:100px">Fully visible fixed text</span></div>';
      const fixedEscape = await run('fixed-escape', html(fixedText), ['--strict']);
      assert.equal(fixedEscape.status, 0, fixedEscape.stdout);
      assert.ok(!fixedEscape.report.findings.some(f => f.code === 'text-clipped'));
      const fixedClipped = await run('fixed-clipped', html(fixedText.replace('overflow:hidden', 'overflow:hidden;transform:translate(0)')), ['--strict']);
      assert.equal(fixedClipped.status, 1);
      assert.ok(fixedClipped.report.findings.some(f => f.code === 'text-clipped'), 'a transformed ancestor really does clip its fixed descendant');
      for (const [property, value] of [['translate', '0px'], ['rotate', '0deg'], ['scale', '1'], ['will-change', 'translate']]) {
        const transformed = await run('fixed-' + property, html(fixedText.replace('overflow:hidden', `overflow:hidden;${property}:${value}`)), ['--strict']);
        assert.equal(transformed.status, 1, transformed.stdout);
        assert.ok(transformed.report.findings.some(f => f.code === 'text-clipped'), `${property} establishes a clipping containing block`);
      }

      const unnamed = await run('unnamed-values', html('<select id="choice"><option>Value only</option></select><textarea id="notes">Existing value</textarea>'), ['--strict']);
      assert.equal(unnamed.status, 1);
      assert.deepEqual(unnamed.report.findings.filter(f => f.code === 'control-name').map(f => f.selector).sort(), ['#choice', '#notes']);
      const named = await run('named-values', html('<label>Choice<select><option>Value</option></select></label><textarea aria-label="Notes">Existing value</textarea>'), ['--strict']);
      assert.equal(named.status, 0, named.stdout);

      const radioCard = await run('radio-label', html('<label style="display:inline-flex;align-items:center;min-width:120px;min-height:56px"><input type="radio" name="plan" style="min-width:16px;min-height:16px;width:16px;height:16px"> Pro</label>'), ['--strict'], 390);
      assert.equal(radioCard.status, 0, radioCard.stdout);
      assert.ok(!radioCard.report.findings.some(f => f.code === 'small-target'), 'input inside large <label> uses label target size');

      // WCAG 2.5.8 Inline exception: inline <a href> inside <p> at 390px is exempt from small-target; standalone tiny link is still flagged.
      const inlineLinkCheck = await run('inline-prose-link', html('<p>Read the <a href="#docs" id="prose-link">full documentation</a> before proceeding.</p><a href="#tiny" id="tiny-link" style="display:inline-block;width:24px;height:20px">Go</a>'), [], 390);
      assert.ok(!inlineLinkCheck.report.findings.some(f => f.code === 'small-target' && f.selector === '#prose-link'), 'inline <a href> inside <p> at 390px does not trigger small-target (WCAG 2.5.8)');
      assert.ok(inlineLinkCheck.report.findings.some(f => f.code === 'small-target' && f.selector === '#tiny-link'), 'standalone small link still triggers small-target at 390px');

      // <table><caption> does not trigger false-positive possible-occlusion.
      const tableCaptionCheck = await run('table-caption', html('<table style="width:100%;border-collapse:collapse"><caption style="text-align:left;padding:8px 0;font-weight:600">Quarterly revenue summary</caption><thead><tr><th>Quarter</th><th>Revenue</th></tr></thead><tbody><tr><td>Q1</td><td>$12.4M</td></tr><tr><td>Q2</td><td>$14.8M</td></tr></tbody></table>'), ['--strict'], 720);
      assert.equal(tableCaptionCheck.status, 0, tableCaptionCheck.stdout);
      assert.ok(!tableCaptionCheck.report.findings.some(f => f.code === 'possible-occlusion'), '<table><caption> does not trigger false possible-occlusion');

      const bloatedHdr = await run('bloated-header', html('<header style="height:120px"><nav><a href="#a" style="display:inline-block;min-height:48px">Home</a></nav></header><main><h1>Title</h1></main>'), [], 390);
      assert.ok(bloatedHdr.report.findings.some(f => f.code === 'bloated-mobile-header' && f.severity === 'review'), 'bloated mobile header detected as review');

      // 7 subjective heuristics must emit into report.advisory (never report.findings).
      const bleedHtml = '<!doctype html><body style="margin:0;background:#090b12;color:#f0f0f0">' +
        '<section data-craft-id="s1" style="background:#121722;padding:24px;width:400px">' +
        '<div data-craft-id="inner" style="background:#090b12;width:200px;height:60px">Bleed</div>' +
        '</section><section data-craft-id="s2"></section><section data-craft-id="s3"></section></body>';
      const bleedCheck = await run('bleed', bleedHtml, [], 1440);
      assert.ok(bleedCheck.report.advisory.some(f => f.code === 'canvas-bleed-through' && f.severity === 'advisory'), 'canvas-bleed-through emitted in advisory');
      assert.ok(!bleedCheck.report.findings.some(f => f.code === 'canvas-bleed-through'), 'canvas-bleed-through is not in findings');

      const weakHtml = '<!doctype html><body style="margin:0;background:#F4F1EA;color:#111">' +
        '<section data-craft-id="c1" style="background:#FAF8F3;width:300px;height:120px;padding:16px;border:1px solid rgba(0,0,0,0.04)">Weak card</section>' +
        '<section data-craft-id="c2"></section><section data-craft-id="c3"></section><section data-craft-id="c4"></section></body>';
      const weakCheck = await run('weak-surface', weakHtml, [], 1440);
      assert.ok(weakCheck.report.advisory.some(f => f.code === 'weak-surface-separation' && f.severity === 'advisory'), 'weak-surface-separation emitted in advisory');
      assert.ok(!weakCheck.report.findings.some(f => f.code === 'weak-surface-separation'), 'weak-surface-separation is not in findings');

      const darkBorderHtml = '<!doctype html><body style="margin:0;background:#0e0e11;color:#f0f0f0">' +
        '<section data-craft-id="d1" style="background:#141417;width:300px;height:120px;padding:16px;border:1px solid rgba(255,255,255,0.08)">Dark card</section>' +
        '<section data-craft-id="d2"></section><section data-craft-id="d3"></section><section data-craft-id="d4"></section></body>';
      const darkBorderCheck = await run('dark-border', darkBorderHtml, [], 1440);
      assert.ok(!darkBorderCheck.report.advisory.some(f => f.code === 'weak-surface-separation'), '1px solid rgba(255,255,255,0.08) on dark panel is crisp');

      const onDarkHtml = '<!doctype html><body style="margin:0;background:#ffffff;color:#111">' +
        '<section data-craft-id="od1" style="background:#15140f;color:#fff;padding:32px">' +
        '<div data-craft-id="od-card" style="background:#ffffff;color:#111;width:240px;height:80px">Light card inside .on-dark</div>' +
        '</section><section data-craft-id="od2"></section><section data-craft-id="od3"></section></body>';
      const onDarkCheck = await run('on-dark', onDarkHtml, [], 1440);
      assert.ok(!onDarkCheck.report.advisory.some(f => f.code === 'canvas-bleed-through'), 'light cards inside inverse .on-dark band are not flagged as bleed-through');

      const sunkenHtml = '<!doctype html><body style="margin:0;background:#F8FAFC;color:#111">' +
        '<section data-craft-id="sk1" style="background:#FFFFFF;padding:24px;width:400px">' +
        '<div data-craft-id="sk-in" style="background:#E2E8F0;width:240px;height:64px">Sunken box</div>' +
        '</section><section data-craft-id="sk2"></section><section data-craft-id="sk3"></section></body>';
      const sunkenCheck = await run('sunken', sunkenHtml, [], 1440);
      assert.ok(sunkenCheck.report.advisory.some(f => f.code === 'sunken-inner-surface' && f.severity === 'advisory'), 'sunken-inner-surface emitted in advisory');
      assert.ok(!sunkenCheck.report.findings.some(f => f.code === 'sunken-inner-surface'), 'sunken-inner-surface is not in findings');

      const primSvgHtml = '<!doctype html><body style="margin:0;background:#fff;color:#111">' +
        '<section data-craft-id="ps1"><svg width="320" height="180" viewBox="0 0 320 180"><rect x="10" y="10" width="300" height="160" fill="none" stroke="#111"/><polyline points="20,140 120,80 220,110 300,40" fill="none" stroke="#2563EB"/></svg></section>' +
        '<section data-craft-id="ps2"></section><section data-craft-id="ps3"></section><section data-craft-id="ps4"></section></body>';
      const primSvgCheck = await run('prim-svg', primSvgHtml, [], 1440);
      assert.ok(primSvgCheck.report.advisory.some(f => f.code === 'primitive-svg' && f.severity === 'advisory'), 'primitive-svg emitted in advisory');
      assert.ok(!primSvgCheck.report.findings.some(f => f.code === 'primitive-svg'), 'primitive-svg is not in findings');

      // card-grid-monotony, cramped-uppercase, and flat-hierarchy (median <p>) -> advisory.
      const cardRow = '<div style="display:grid;grid-template-columns:repeat(3,200px);gap:16px"><div style="height:100px;background:#fff;border:1px solid #cbd5e1">A</div><div style="height:100px;background:#fff;border:1px solid #cbd5e1">B</div><div style="height:100px;background:#fff;border:1px solid #cbd5e1">C</div></div>';
      const advisorySuiteHtml = `<!doctype html><body style="margin:0;padding:24px;background:#fff;color:#111;font-family:Arial,sans-serif">
        <main>
          <section style="min-height:320px"><h1 style="font-size:24px;margin:0 0 8px">Modest title</h1>
            <p style="font-size:16px">Body paragraph one with median 16px size.</p>
            <p style="font-size:16px">Body paragraph two with median 16px size.</p>
            <p style="font-size:11px">Small caption footnote.</p>
            <span style="text-transform:uppercase;font-size:12px;letter-spacing:0">QUARTERLY REPORT</span>
          </section>
          <section style="min-height:320px">${cardRow}</section>
          <section style="min-height:320px">${cardRow}</section>
          <section style="min-height:320px">${cardRow}</section>
        </main></body>`;
      const advSuite = await run('advisory-suite', advisorySuiteHtml, [], 1440, 640);
      for (const code of ['flat-hierarchy', 'cramped-uppercase', 'card-grid-monotony']) {
        assert.ok(advSuite.report.advisory.some(f => f.code === code && f.severity === 'advisory'), `${code} emitted in advisory`);
        assert.ok(!advSuite.report.findings.some(f => f.code === code), `${code} is not in findings`);
      }
      assert.equal(advSuite.report.advisory.find(f => f.code === 'flat-hierarchy').evidence.medianBodyPx, 16, 'flat-hierarchy computes median <p> font-size');
      const strongHierarchy = await run('strong-hierarchy', advisorySuiteHtml.replace('font-size:24px', 'font-size:36px'), [], 1440, 640);
      assert.ok(!strongHierarchy.report.advisory.some(f => f.code === 'flat-hierarchy'), '36px / 16px (2.25x) does not trigger flat-hierarchy');

      // competing-solid-actions emits into report.advisory (non-blocking), covers <a href> CTAs, and excludes filter/tab groups.
      const competingHtml = '<!doctype html><body style="margin:0;background:#F8FAFC;color:#111">' +
        '<section data-craft-id="btn-sec1"><div style="display:flex;gap:12px">' +
        '<button style="background:#2563EB;color:#fff;width:140px;height:40px;border:0">Save</button>' +
        '<button style="background:#DC2626;color:#fff;width:140px;height:40px;border:0">Delete</button>' +
        '</div></section><section data-craft-id="btn-sec2"></section><section data-craft-id="btn-sec3"></section><section data-craft-id="btn-sec4"></section></body>';
      const competingCheck = await run('competing', competingHtml, [], 1440);
      assert.ok(competingCheck.report.advisory.some(f => f.code === 'competing-solid-actions' && f.severity === 'advisory'), 'competing-solid-actions detected as advisory');
      assert.ok(!competingCheck.report.findings.some(f => f.code === 'competing-solid-actions'), 'competing-solid-actions is not a blocking review finding');

      const competingLinksHtml = '<!doctype html><body style="margin:0;background:#F8FAFC;color:#111">' +
        '<section data-craft-id="cta-sec1"><div style="display:flex;gap:12px">' +
        '<a href="#start" style="display:inline-flex;align-items:center;justify-content:center;background:#2563EB;color:#fff;width:140px;height:40px;text-decoration:none">Start trial</a>' +
        '<a href="#demo" style="display:inline-flex;align-items:center;justify-content:center;background:#0F172A;color:#fff;width:140px;height:40px;text-decoration:none">Book demo</a>' +
        '</div></section><section data-craft-id="cta-sec2"></section><section data-craft-id="cta-sec3"></section><section data-craft-id="cta-sec4"></section></body>';
      const competingLinksCheck = await run('competing-links', competingLinksHtml, [], 1440);
      assert.ok(competingLinksCheck.report.advisory.some(f => f.code === 'competing-solid-actions' && f.severity === 'advisory'), 'competing-solid-actions detects paired solid <a href> CTAs as advisory');
      assert.ok(!competingLinksCheck.report.findings.some(f => f.code === 'competing-solid-actions'), 'competing-solid-actions links are not in findings');

      const filterBarHtml = '<!doctype html><body style="margin:0;background:#F8FAFC;color:#111">' +
        '<section data-craft-id="flt-sec1"><div class="filter-bar" data-filters style="display:flex;gap:12px">' +
        '<button aria-pressed="true" style="background:#0F172A;color:#fff;width:130px;height:40px;border:0">All</button>' +
        '<button aria-pressed="true" style="background:#2563EB;color:#fff;width:130px;height:40px;border:0">Active</button>' +
        '</div></section><section data-craft-id="flt-sec2"></section><section data-craft-id="flt-sec3"></section><section data-craft-id="flt-sec4"></section></body>';
      const filterBarCheck = await run('filter-bar', filterBarHtml, [], 1440);
      assert.ok(!filterBarCheck.report.advisory.some(f => f.code === 'competing-solid-actions') && !filterBarCheck.report.findings.some(f => f.code === 'competing-solid-actions'), 'filter/toggle groups are excluded from competing-solid-actions');

      const cleanCardsHtml = '<!doctype html><body style="margin:0;background:#F8FAFC;color:#111">' +
        '<section data-craft-id="cc1" style="display:flex;gap:20px;padding:24px">' +
        '<article style="background:#FFFFFF;padding:20px;border:1px solid #E2E8F0"><input value="A" style="background:#E2E8F0;width:180px;height:48px;border:0"><button style="background:#2563EB;color:#fff;width:140px;height:40px;border:0">Plan A</button></article>' +
        '<article style="background:#FFFFFF;padding:20px;border:1px solid #E2E8F0"><button style="background:#2563EB;color:#fff;width:140px;height:40px;border:0">Plan B</button></article>' +
        '<article style="background:#FFFFFF;padding:20px;border:1px solid #E2E8F0"><button style="background:#2563EB;color:#fff;width:140px;height:40px;border:0">Plan C</button></article>' +
        '</section><section data-craft-id="cc2"></section><section data-craft-id="cc3"></section></body>';
      const cleanCardsCheck = await run('clean-cards', cleanCardsHtml, [], 1440);
      assert.ok(!cleanCardsCheck.report.advisory.some(f => f.code === 'competing-solid-actions') && !cleanCardsCheck.report.findings.some(f => f.code === 'competing-solid-actions'), 'adjacent article cards with one solid CTA each do not trigger competing-solid-actions');
      assert.ok(!cleanCardsCheck.report.advisory.some(f => f.code === 'sunken-inner-surface'), 'input and button inside white card do not trigger sunken-inner-surface');

      const edgeCleanHtml = '<!doctype html><body style="margin:0;background:#F8FAFC;color:#111">' +
        '<header data-craft-id="hdr" style="background:#FFFFFF;padding:16px;display:flex;gap:16px">' +
        '<div style="background:#E2E8F0;width:240px;height:48px;display:flex;align-items:center"><input value="Search" style="width:200px"></div>' +
        '<div role="tablist" style="background:#E2E8F0;width:220px;height:48px;display:flex"><button role="tab">A</button><button role="tab">B</button></div>' +
        '</header>' +
        '<main style="background:#FFFFFF;padding:24px">' +
        '<section data-craft-id="ondark" style="background:#151821;color:#fff;padding:24px">' +
        '<div style="background:#94A3B8;color:#111;width:260px;height:64px">Nested inside .on-dark</div>' +
        '</section>' +
        '<section data-craft-id="grid-cols" style="background:#FFFFFF;padding:24px;display:grid;grid-template-columns:repeat(3,220px);gap:20px">' +
        '<div class="col"><h3>Tier 1</h3><div style="height:80px">Details</div><button style="background:#2563EB;color:#fff;width:100%;height:40px;border:0">Select 1</button></div>' +
        '<div class="col"><h3>Tier 2</h3><div style="height:80px">Details</div><button style="background:#2563EB;color:#fff;width:100%;height:40px;border:0">Select 2</button></div>' +
        '<div class="col"><h3>Tier 3</h3><div style="height:80px">Details</div><button style="background:#2563EB;color:#fff;width:100%;height:40px;border:0">Select 3</button></div>' +
        '</section></main><section data-craft-id="ec4"></section></body>';
      const edgeCleanCheck = await run('edge-clean', edgeCleanHtml, [], 1440);
      assert.ok(!edgeCleanCheck.report.advisory.some(f => f.code === 'sunken-inner-surface'), '.on-dark inside white main, search wrapper, and tablist do not trigger sunken-inner-surface');
      assert.ok(!edgeCleanCheck.report.advisory.some(f => f.code === 'competing-solid-actions') && !edgeCleanCheck.report.findings.some(f => f.code === 'competing-solid-actions'), 'transparent grid column cards with gap:20px inside white section do not trigger competing-solid-actions');

      const wrappedFooterBtnsHtml = '<!doctype html><body style="margin:0;background:#F8FAFC;color:#111">' +
        '<section data-craft-id="wf1" style="background:#FFFFFF;padding:24px"><div style="display:flex;gap:12px">' +
        '<div class="btn-wrap" style="height:40px"><button style="background:#2563EB;color:#fff;width:140px;height:40px;border:0">Save</button></div>' +
        '<div class="btn-wrap" style="height:40px"><button style="background:#DC2626;color:#fff;width:140px;height:40px;border:0">Delete</button></div>' +
        '</div></section><section data-craft-id="wf2"></section><section data-craft-id="wf3"></section><section data-craft-id="wf4"></section></body>';
      const wrappedFooterBtnsCheck = await run('wrapped-footer-btns', wrappedFooterBtnsHtml, [], 1440);
      assert.ok(wrappedFooterBtnsCheck.report.advisory.some(f => f.code === 'competing-solid-actions' && f.severity === 'advisory'), 'two solid buttons wrapped in small btn-wrap divs inside one panel trigger competing-solid-actions as advisory');
      assert.ok(!wrappedFooterBtnsCheck.report.findings.some(f => f.code === 'competing-solid-actions'), 'wrapped competing-solid-actions is not in findings');

      // Mobile menu / disclosure buttons with aria-controls+aria-expanded (without tab role/context or role="tabpanel" target)
      // must NOT be classified as discoveredStates.tabs, while genuine tabs and tabpanel controllers still are.
      const menuVsTabsHtml = html(`
        <header>
          <button type="button" id="mobile-menu-btn" aria-expanded="false" aria-controls="mobile-drawer" aria-label="Open navigation">Menu</button>
          <nav id="mobile-drawer" hidden><a href="#home">Home</a></nav>
        </header>
        <section>
          <button type="button" id="faq-toggle" aria-expanded="false" aria-controls="faq-answer">FAQ</button>
          <div id="faq-answer" hidden><p>Answer copy</p></div>
        </section>
        <section>
          <button type="button" id="panel-ctrl-btn" aria-controls="explicit-tabpanel">Panel view</button>
          <div id="explicit-tabpanel" role="tabpanel"><p>Tabpanel content</p></div>
        </section>
        <section>
          <div role="tablist">
            <button type="button" role="tab" id="real-tab-1" aria-selected="true" aria-controls="rt-p1">Tab One</button>
            <button type="button" role="tab" id="real-tab-2" aria-selected="false" aria-controls="rt-p2">Tab Two</button>
          </div>
          <div id="rt-p1" role="tabpanel"><p>First panel</p></div>
          <div id="rt-p2" role="tabpanel" hidden><p>Second panel</p></div>
        </section>`);
      const menuVsTabsCheck = await run('menu-vs-tabs', menuVsTabsHtml, [], 390, 844);
      const tabSelectors = menuVsTabsCheck.report.discoveredStates.tabs.map(t => t.selector);
      assert.ok(!tabSelectors.includes('#mobile-menu-btn'), 'mobile menu disclosure button is excluded from discoveredStates.tabs');
      assert.ok(!tabSelectors.includes('#faq-toggle'), 'non-tabpanel disclosure button is excluded from discoveredStates.tabs');
      assert.ok(tabSelectors.includes('#panel-ctrl-btn'), 'button[aria-controls] targeting role="tabpanel" stays in discoveredStates.tabs');
      assert.ok(tabSelectors.includes('#real-tab-1') && tabSelectors.includes('#real-tab-2'), 'genuine [role="tab"] buttons stay in discoveredStates.tabs');

      // shot.mjs --strips-near-click: scopes 1:1 strips on long pages to the clicked tab + panel region.
      const longNearClickHtml = `<!doctype html><html lang="en"><meta name="viewport" content="width=device-width,initial-scale=1">
        <style>*{box-sizing:border-box}body{margin:0;padding:16px;font:16px/24px Arial,sans-serif;color:#111;background:#fff}
        .pad{height:1800px;background:#f8fafc}[role="tablist"]{display:flex;gap:8px;margin-bottom:12px}
        [role="tab"]{min-height:48px;min-width:96px;padding:8px 16px}[hidden]{display:none}.panel{min-height:240px;padding:16px;border:1px solid #cbd5e1}</style>
        <body><div class="pad"><h1>Top</h1></div>
        <section><div role="tablist"><button role="tab" id="nt1" aria-selected="true" aria-controls="np1">One</button><button role="tab" id="nt2" aria-selected="false" aria-controls="np2">Two</button></div>
        <div id="np1" role="tabpanel" class="panel">Panel 1</div><div id="np2" role="tabpanel" class="panel" hidden>Panel 2</div></section>
        <div class="pad"><p>Bottom</p></div>
        <script>document.querySelector('#nt2').onclick=()=>{document.querySelector('#nt1').setAttribute('aria-selected','false');document.querySelector('#nt2').setAttribute('aria-selected','true');document.querySelector('#np1').hidden=true;document.querySelector('#np2').hidden=false;};</script>
        </body></html>`;
      const fullStripsRun = await run('near-click-full', longNearClickHtml, ['--full'], 720, 640);
      const scopedStripsRun = await run('near-click-scoped', longNearClickHtml, ['--full', '--click', '#nt2', '--strips-near-click'], 720, 640);
      assert.equal(fullStripsRun.report.stripScope, undefined, 'full capture does not set click-region stripScope');
      assert.ok(fullStripsRun.report.strips.length >= 6, 'full capture generates all strips across 4000px page');
      assert.equal(scopedStripsRun.report.stripScope, 'click-region', '--strips-near-click sets stripScope: click-region');
      assert.ok(scopedStripsRun.report.strips.length >= 1 && scopedStripsRun.report.strips.length < fullStripsRun.report.strips.length, 'scoped tab capture emits strictly fewer strips than full capture');
      assert.deepEqual(scopedStripsRun.report.uncoveredIntervals, [], '--strips-near-click does not mark intentionally skipped regions as uncoveredIntervals');

      // Photo hero (<img> + gradient .scrim + light text/button) on light <body>: 0 false text-contrast & hover-contrast-loss,
      // both above and below the fold, while solid-background contrast bugs & opaque cards over photos are still caught.
      const photoSvgUri = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="500"><rect width="1200" height="500" fill="#1b2a24"/></svg>');
      const photoHeroHtml = `<!doctype html><html lang="en"><meta name="viewport" content="width=device-width,initial-scale=1">
        <style>*{box-sizing:border-box}body{margin:0;background:#f3f2ec;color:#111;font:16px/1.5 Arial,sans-serif}
        .hero{position:relative;min-height:420px;overflow:hidden}.hero img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;pointer-events:none}
        .scrim{position:absolute;inset:0;background:linear-gradient(180deg,rgba(0,0,0,0.12),rgba(0,0,0,0.75));pointer-events:none}
        .copy{position:relative;z-index:1;padding:48px}.hero-hdr{position:relative;z-index:2;padding:48px}.ghost{background:rgba(0,0,0,0.22);color:#fff;border:1px solid #fff;min-height:44px;padding:10px 20px}
        .ghost:hover{background:rgba(255,255,255,0.22);color:#fff}
        .opaque-card{margin-top:16px;background:#ffffff;padding:16px;width:300px}
        .sib-white-card{position:absolute;left:0;right:0;bottom:0;height:140px;background:#ffffff;z-index:1;pointer-events:none}
        .sib-white-copy{position:absolute;left:48px;bottom:48px;z-index:2}
        .sib-section{position:relative;min-height:160px;padding:32px}.sib-bg{position:absolute;inset:0;background:#12211c;pointer-events:none}
        .sib-copy{position:relative;z-index:1}.spacer{height:900px;padding:32px}</style>
        <body><main>
          <section class="hero">
            <img src="${photoSvgUri}" alt="Club interior">
            <div class="scrim" aria-hidden="true"></div>
            <header class="hero-hdr">
              <h1 id="hero-title" style="color:#ffffff;font-size:48px;margin:0 0 12px">Grand Chess Salon</h1>
              <p id="hero-sub" style="color:#f4f4f0">White editorial copy inside nested header over photo and scrim.</p>
              <button id="hero-cta" class="ghost" type="button">Reserve board</button>
              <div class="opaque-card"><p id="bad-in-opaque-card" style="color:#eeeeee;margin:0">Unreadable on white card</p></div>
            </header>
          </section>
          <section class="hero" style="min-height:320px">
            <img src="${photoSvgUri}" alt="Card backdrop" style="z-index:0">
            <div class="copy"><section class="inner"><p id="nested-sec-good" style="color:#ffffff">White text inside nested section over photo</p></section></div>
            <div class="sib-white-card" aria-hidden="true"></div>
            <div class="sib-white-copy"><p id="bad-over-white-sib" style="color:#ffffff;margin:0">White over opaque white sibling</p></div>
          </section>
          <section class="sib-section">
            <div class="sib-bg" aria-hidden="true"></div>
            <div class="sib-copy">
              <h2 id="good-on-dark-sib" style="color:#ffffff;margin:0 0 8px">Readable on solid sibling</h2>
              <p id="bad-on-dark-sib" style="color:#1b2e28;margin:0">Low contrast on solid sibling</p>
            </div>
          </section>
          <section class="spacer">
            <p id="real-bad-contrast" style="color:#eeeee8">Real low contrast on light canvas</p>
          </section>
          <section class="hero">
            <img src="${photoSvgUri}" alt="Lower photo">
            <div class="scrim" aria-hidden="true"></div>
            <header class="hero-hdr">
              <h2 id="below-fold-hero-h2" style="color:#ffffff;font-size:36px;margin:0 0 8px">Below-fold nested header heading</h2>
              <p id="below-fold-hero-p" style="color:#f4f4f0;margin:0">Below-fold nested header copy over photo and scrim.</p>
            </header>
          </section>
        </main></body></html>`;
      const photoHeroRun = await run('photo-hero', photoHeroHtml, ['--full'], 1440, 720);
      const contrastSelectors = photoHeroRun.report.findings.filter(f => f.code === 'text-contrast').map(f => f.selector);
      assert.ok(photoHeroRun.report.coverage.complexBackgroundsSkipped >= 5, 'photo hero marks text over img+scrim (including nested <header>/<section>) as complexBackgroundsSkipped');
      assert.ok(!contrastSelectors.includes('#hero-title') && !contrastSelectors.includes('#hero-sub') && !contrastSelectors.includes('#hero-cta'), 'above-fold nested <header> text/button over photo+scrim produce 0 false text-contrast');
      assert.ok(!contrastSelectors.includes('#nested-sec-good'), 'nested <section> over outer <section> photo produces 0 false text-contrast');
      assert.ok(!contrastSelectors.includes('#below-fold-hero-h2') && !contrastSelectors.includes('#below-fold-hero-p'), 'below-fold (y > 1200) nested <header> heading/copy over photo+scrim produce 0 false text-contrast');
      assert.ok(!contrastSelectors.includes('#good-on-dark-sib'), 'solid dark sibling layer composites cleanly for readable white text');
      assert.ok(!photoHeroRun.report.findings.some(f => f.code === 'hover-contrast-loss' && f.selector === '#hero-cta'), 'ghost button inside nested <header> over photo+scrim does not trigger false hover-contrast-loss');
      assert.ok(contrastSelectors.includes('#real-bad-contrast'), 'real low contrast on solid light canvas is still caught');
      assert.ok(contrastSelectors.includes('#bad-on-dark-sib'), 'real low contrast on solid dark sibling is still caught');
      assert.ok(contrastSelectors.includes('#bad-in-opaque-card'), 'low contrast inside opaque white card over photo is still caught');
      assert.ok(contrastSelectors.includes('#bad-over-white-sib'), 'white text over opaque white sibling layer above photo is still caught');

      // Decorative [aria-hidden="true"] bleed/quiet typography is exempt from text-clipped and text-contrast, while real defects still report.
      const bleedTypeHtml = html(`
        <section style="position:relative;width:320px;height:110px;overflow:hidden;border:1px solid #ccc;background:#ffffff">
          <span id="bleed-num" aria-hidden="true" style="position:absolute;right:-32px;top:-28px;font-size:160px;line-height:1;opacity:0.15">01</span>
          <span id="quiet-aria-num" aria-hidden="true" style="position:absolute;left:8px;top:4px;font-size:48px;line-height:1;color:#e5e5e5">02</span>
          <p style="position:relative;z-index:1;margin:16px">Editorial chapter copy</p>
        </section>
        <section style="width:200px;height:40px;overflow:hidden;background:#ffffff">
          <p id="real-clipped-text" style="margin:0">First line<br>Second line<br>Third hidden line</p>
        </section>
        <section style="background:#ffffff;padding:8px">
          <p id="real-quiet-text" style="margin:0;color:#e5e5e5">Low contrast non-hidden text</p>
        </section>`);
      const bleedTypeRun = await run('bleed-type', bleedTypeHtml, [], 720, 640);
      const clippedSelectors = bleedTypeRun.report.findings.filter(f => f.code === 'text-clipped').map(f => f.selector);
      const bleedContrastSelectors = bleedTypeRun.report.findings.filter(f => f.code === 'text-contrast').map(f => f.selector);
      assert.ok(!clippedSelectors.includes('#bleed-num'), 'aria-hidden decorative bleed numeral does not trigger text-clipped');
      assert.ok(clippedSelectors.includes('#real-clipped-text'), 'non-aria-hidden clipped text still triggers error: text-clipped');
      assert.ok(!bleedContrastSelectors.includes('#quiet-aria-num'), 'aria-hidden quiet decorative numeral (opacity: 1) does not trigger text-contrast');
      assert.ok(bleedContrastSelectors.includes('#real-quiet-text'), 'non-aria-hidden low-contrast text still triggers text-contrast');

      // compositionProfile + whitespaceStats + shot.mjs --overview contact sheet PNG (<= 1440px wide).
      const overviewPng = join(work, 'overview-1440.png');
      const profileHtml = `<!doctype html><html lang="en"><meta name="viewport" content="width=device-width,initial-scale=1">
        <style>*{box-sizing:border-box}body{margin:0;background:#f3f2ec;color:#111;font:16px/1.5 Arial,sans-serif}
        section{padding:48px 180px}section.s1{min-height:700px}section.s2{min-height:700px;margin-top:220px}
        section.s3{min-height:700px;background:#12211c;color:#f4f4f0}
        h1{font-size:64px;margin:0 0 16px}.cards{display:grid;grid-template-columns:repeat(3,1fr);gap:16px}
        .card{background:#fff;border:1px solid #d4d4ce;padding:20px;min-height:120px}</style>
        <body><main>
          <section class="s1"><h1>Editorial Masthead</h1><p>Opening story paragraph with generous scale.</p><img src="${photoSvgUri}" width="400" height="220" alt="Hero photo"></section>
          <section class="s2"><div class="cards"><article class="card">Card A</article><article class="card">Card B</article><article class="card">Card C</article></div></section>
          <section class="s3"><h2>Dark chapter</h2><p>Contrasting full-bleed band.</p></section>
        </main></body></html>`;
      const profileRun = await run('profile-overview', profileHtml, ['--full', '--overview', overviewPng], 1440, 900);
      assert.equal(profileRun.status, 0, profileRun.stdout);
      assert.equal(profileRun.report.overview, overviewPng, '--overview path recorded in frame report');
      assert.ok(existsSync(overviewPng), 'overview-1440.png written to disk');
      const ovBuf = readFileSync(overviewPng);
      assert.equal(ovBuf.subarray(1, 4).toString(), 'PNG', 'overview-1440.png is a valid PNG');
      const ovWidth = ovBuf.readUInt32BE(16), ovHeight = ovBuf.readUInt32BE(20);
      assert.ok(ovWidth > 0 && ovWidth <= 1440 && ovHeight > 0, `overview PNG dimensions (${ovWidth}x${ovHeight}) fit <= 1440px wide`);
      const cp = profileRun.report.compositionProfile;
      assert.ok(cp && cp.documentHeight >= 2000 && cp.viewportRatio >= 2, 'compositionProfile captures documentHeight and viewportRatio');
      assert.equal(cp.topSections, 3, 'compositionProfile counts topSections');
      assert.ok(cp.sectionBackgrounds.length >= 2, 'compositionProfile detects contrasting section backgrounds');
      assert.equal(cp.boxedCardSections, 1, 'compositionProfile detects boxedCardSections');
      assert.equal(cp.images.count, 1, 'compositionProfile counts decoded images');
      assert.equal(cp.images.inFirstScreen, true, 'compositionProfile detects first-screen image');
      assert.equal(cp.typographyScale.h1Px, 64);
      assert.equal(cp.typographyScale.ratio, 4);
      assert.ok(cp.whitespaceStats && cp.whitespaceStats.maxVerticalGapPx >= 200, 'whitespaceStats detects large vertical gap');
      assert.ok(cp.whitespaceStats.largeVerticalGaps.some(g => g.gapPx >= 200), 'largeVerticalGaps reports >= 140px void');
      assert.ok(cp.whitespaceStats.contentCoverageRatio > 0 && cp.whitespaceStats.contentCoverageRatio < 1, 'contentCoverageRatio in (0, 1)');
      assert.ok(cp.whitespaceStats.emptyMarginShare >= 0 && cp.whitespaceStats.emptyMarginShare < 1, 'emptyMarginShare in [0, 1)');

      // Mobile contact sheet (width <= 500): renderOverviewSheet uses 4-5 columns and stays <= 1440px wide.
      const mobileLongHtml = `<!doctype html><html lang="en"><meta name="viewport" content="width=device-width,initial-scale=1">
        <style>*{box-sizing:border-box}body{margin:0;background:#18181b;color:#fafafa;font:16px/1.5 Arial,sans-serif}
        section{min-height:820px;padding:24px;border-bottom:1px solid #3f3f46}</style>
        <body><main>${Array.from({ length: 9 }, (_, i) => `<section><h2>Mobile Act ${i + 1}</h2><p>Compact mobile band ${i + 1}.</p></section>`).join('')}</main></body></html>`;
      const mobileOverviewPng = join(work, 'overview-390.png');
      const mobileOvRun = await run('mobile-overview', mobileLongHtml, ['--full', '--overview', mobileOverviewPng], 390, 844);
      assert.equal(mobileOvRun.status, 0, mobileOvRun.stdout);
      assert.ok(mobileOvRun.report.strips.length >= 9, `long mobile page generates >= 9 strips (got ${mobileOvRun.report.strips.length})`);
      assert.ok(existsSync(mobileOverviewPng), 'mobile overview-390.png written to disk');
      const mobOvBuf = readFileSync(mobileOverviewPng);
      assert.equal(mobOvBuf.subarray(1, 4).toString(), 'PNG', 'mobile overview-390.png is a valid PNG');
      const mobOvW = mobOvBuf.readUInt32BE(16), mobOvH = mobOvBuf.readUInt32BE(20);
      assert.ok(mobOvW > 0 && mobOvW <= 1440 && mobOvH > 0, `mobile overview dimensions (${mobOvW}x${mobOvH}) fit <= 1440px wide`);
      const directMob5 = await renderOverviewSheet(browser, mobileOvRun.report.strips, { width: 390, height: 844, documentHeight: mobileOvRun.report.capture.documentHeight, sourceName: 'mobile.html' }, join(work, 'overview-390-5col.png'));
      assert.equal(directMob5.columns, 5, '9+ mobile strips render in 5 columns');
      assert.ok(directMob5.width <= 1440 && directMob5.height < 2200, `5-col mobile overview stays compact (${directMob5.width}x${directMob5.height})`);
      const directMob4 = await renderOverviewSheet(browser, mobileOvRun.report.strips.slice(0, 6), { width: 390, height: 844, documentHeight: 4800, sourceName: 'mobile.html' }, join(work, 'overview-390-4col.png'));
      assert.equal(directMob4.columns, 4, '6-8 mobile strips render in 4 columns');
      assert.ok(directMob4.width <= 1440, '4-col mobile overview stays <= 1440px wide');

      // non-local-image guard: blocks absolute local paths (/Users/..., /tmp/...), file://, and ../ escaping artifact dir
      // on <img src>, <source srcset>, and CSS background-image: url(...), while allowing relative img/..., data:, and https://.
      const imgDir = join(work, 'img');
      mkdirSync(imgDir, { recursive: true });
      writeFileSync(join(imgDir, 'ok.svg'), '<svg xmlns="http://www.w3.org/2000/svg" width="80" height="80"><rect width="80" height="80" fill="#1b4332"/></svg>');
      const badNonLocalHtml = `<!doctype html><html lang="en"><meta name="viewport" content="width=device-width,initial-scale=1">
        <style>
          body{margin:0;padding:16px;background:#fff;color:#111;font:16px/1.5 Arial,sans-serif}
          .css-abs{width:120px;height:60px;background-image:url("/Users/example/.gemini/brain/bg.png")}
          .css-file{width:120px;height:60px;background-image:url("file:///tmp/bg2.png")}
        </style>
        <body>
          <img id="img-abs" src="/Users/example/.gemini/brain/hero.png" width="80" height="80" alt="Absolute leak">
          <img id="img-file" src="file:///tmp/hero.png" width="80" height="80" alt="File URL leak">
          <img id="img-esc" src="../outside-escape.png" width="80" height="80" alt="Escaping relative path">
          <picture>
            <source id="src-abs" srcset="/tmp/pic.webp 1x, img/ok.svg 2x">
            <img id="pic-ok" src="img/ok.svg" width="80" height="80" alt="OK fallback">
          </picture>
          <div id="bg-abs" class="css-abs"></div>
          <div id="bg-file" class="css-file"></div>
          <div id="bg-inline-esc" style="width:120px;height:60px;background-image:url('../inline-escape.png')"></div>
          <div id="bg-hidden-tab" hidden style="width:120px;height:60px;background-image:url('/Users/example/.gemini/brain/hidden-tab-leak.png')"></div>
        </body></html>`;
      const badNonLocalRun = await run('non-local-bad', badNonLocalHtml, ['--strict'], 720, 640);
      assert.equal(badNonLocalRun.status, 1, 'non-local-image triggers strict error exit 1');
      const nonLocalSels = badNonLocalRun.report.findings.filter(f => f.code === 'non-local-image' && f.severity === 'error').map(f => f.selector);
      for (const expectedSel of ['#img-abs', '#img-file', '#img-esc', '#src-abs', '#bg-abs', '#bg-file', '#bg-inline-esc', '#bg-hidden-tab']) {
        assert.ok(nonLocalSels.includes(expectedSel), `non-local-image error detected on ${expectedSel} (got ${JSON.stringify(nonLocalSels)})`);
      }
      assert.ok(!nonLocalSels.includes('#pic-ok'), 'valid relative img/ok.svg is not flagged as non-local-image');

      const goodLocalImgHtml = `<!doctype html><html lang="en"><meta name="viewport" content="width=device-width,initial-scale=1">
        <style>body{margin:0;padding:16px;background:#fff;color:#111;font:16px/1.5 Arial,sans-serif}.bg-ok{width:120px;height:60px;background-image:url("img/ok.svg")}</style>
        <body><img src="img/ok.svg" width="80" height="80" alt="Local"><img src="${photoSvgUri}" width="80" height="80" alt="Data URI"><div class="bg-ok"></div></body></html>`;
      const goodLocalImgRun = await run('non-local-good', goodLocalImgHtml, ['--strict'], 720, 640);
      assert.equal(goodLocalImgRun.status, 0, 'valid local img/ and data: URLs pass with 0 non-local-image errors: ' + goodLocalImgRun.stdout);
      assert.ok(!goodLocalImgRun.report.findings.some(f => f.code === 'non-local-image'));

      // B1: Dense matrix cells (elements with role="gridcell", or direct cell children of [data-craft-dense-grid]) demote small-target
      // to advisory, while columnheader/rowheader sort buttons, toolbar buttons, action buttons nested inside gridcell, tabs, and ordinary
      // buttons/links remain blocking review small-target findings.
      const boardCells = Array.from({ length: 64 }, (_, i) => `<button id="sq-${i}" role="gridcell" style="width:32px;height:32px;min-width:0;min-height:0;padding:0;font-size:11px">${i + 1}</button>`).join('');
      const denseGridHtml = `<!doctype html><html lang="en"><meta name="viewport" content="width=device-width,initial-scale=1">
        <style>*{box-sizing:border-box}body{margin:0;padding:12px;background:#fff;color:#111;font:14px/1.4 Arial,sans-serif}
        .chess{display:grid;grid-template-columns:repeat(8,32px);gap:1px;margin-bottom:12px}
        .cal{display:grid;grid-template-columns:repeat(7,34px);gap:2px;margin-bottom:12px}
        .cal button{width:34px;height:34px;min-width:0;min-height:0;padding:0;font-size:11px}
        .tiny-ctrl{display:inline-flex;align-items:center;justify-content:center;width:32px;height:32px;min-width:0;min-height:0;padding:0;font-size:12px}</style>
        <body>
          <div role="grid" aria-label="Chess board" class="chess">
            <div role="columnheader"><button id="col-sort-btn" type="button" class="tiny-ctrl">Sort</button></div>
            <div role="rowheader"><button id="row-hdr-btn" type="button" class="tiny-ctrl">Row</button></div>
            <div role="toolbar"><button id="grid-toolbar-btn" type="button" class="tiny-ctrl">Reset</button></div>
            <div role="gridcell"><button id="table-action-btn" type="button" class="tiny-ctrl">Edit</button></div>
            ${boardCells}
          </div>
          <div data-craft-dense-grid class="cal">
            <button id="cal-1" type="button">1</button>
            <button id="cal-2" type="button">2</button>
            <div role="toolbar"><button id="cal-toolbar-btn" type="button" class="tiny-ctrl">Prev</button></div>
            <button id="cal-tab" role="tab" type="button" class="tiny-ctrl">Tab</button>
          </div>
          <button id="ordinary-small-btn" type="button" class="tiny-ctrl">Go</button>
          <a id="ordinary-small-link" href="#x" class="tiny-ctrl">Hi</a>
        </body></html>`;
      const denseGridRun = await run('dense-grid-390', denseGridHtml, [], 390, 844);
      const blockingSmallSels = denseGridRun.report.findings.filter(f => f.code === 'small-target').map(f => f.selector);
      const advisorySmallSels = denseGridRun.report.advisory.filter(f => f.code === 'small-target' && f.severity === 'advisory').map(f => f.selector);
      assert.ok(!blockingSmallSels.some(s => s.startsWith('#sq-') || s === '#cal-1' || s === '#cal-2'), `dense-grid cells must not emit blocking small-target (got ${JSON.stringify(blockingSmallSels)})`);
      assert.ok(advisorySmallSels.includes('#sq-0') && advisorySmallSels.includes('#cal-1'), 'dense-grid cells emit small-target in report.advisory');
      for (const mustBlock of ['#col-sort-btn', '#row-hdr-btn', '#grid-toolbar-btn', '#table-action-btn', '#cal-toolbar-btn', '#cal-tab', '#ordinary-small-btn', '#ordinary-small-link']) {
        assert.ok(blockingSmallSels.includes(mustBlock), `B1: ${mustBlock} must remain blocking review small-target (got ${JSON.stringify(blockingSmallSels)})`);
      }

      // Per-code cap eliminates global maxFindings = 200 cliff:
      // 256 distinct-craftId small-target buttons + 4 text-contrast defects + horizontal-overflow at 390px
      // must NOT set truncated:true and must NEVER drop horizontal-overflow or text-contrast.
      const cells256 = Array.from({ length: 256 }, (_, i) => `<button id="c-${i}" data-craft-id="cell-${i}" style="width:18px;height:18px;padding:0;min-width:0;min-height:0">${i}</button>`).join('');
      const cap256Html = `<!doctype html><html lang="en"><meta name="viewport" content="width=device-width,initial-scale=1">
        <style>*{box-sizing:border-box}body{margin:0;padding:8px;background:#ffffff;color:#111111;font:14px/1.4 Arial,sans-serif}
        .grid{display:flex;flex-wrap:wrap;gap:2px;width:620px}.faint{color:#e6e6e6;margin:4px 0}</style>
        <body>
          <div class="grid">${cells256}</div>
          <footer>
            <p id="fc-1" data-craft-id="colophon-1" class="faint">Colophon contrast 1</p>
            <p id="fc-2" data-craft-id="colophon-2" class="faint">Colophon contrast 2</p>
            <p id="fc-3" data-craft-id="colophon-3" class="faint">Colophon contrast 3</p>
            <p id="fc-4" data-craft-id="colophon-4" class="faint">Colophon contrast 4</p>
          </footer>
        </body></html>`;
      const cap256Run = await run('cap-256', cap256Html, ['--strict'], 390, 844);
      assert.equal(cap256Run.report.truncated, false, '256 small-target warnings do not set truncated: true');
      assert.equal(cap256Run.report.findings.filter(f => f.code === 'small-target').length, 40, 'per-code cap retains 40 detailed small-target findings');
      assert.equal(cap256Run.report.overflowCounts?.['small-target'], 216, 'overflowCounts tracks remaining 216 small-target occurrences');
      assert.ok(cap256Run.report.findings.some(f => f.code === 'horizontal-overflow' && f.severity === 'error'), 'horizontal-overflow is never dropped by 256 small-target findings');
      const foundContrast = cap256Run.report.findings.filter(f => f.code === 'text-contrast').map(f => f.selector).sort();
      assert.deepEqual(foundContrast, ['#fc-1', '#fc-2', '#fc-3', '#fc-4'], 'all 4 text-contrast findings survive 256 small-target findings');

      // Off-screen focus-only skip-links (.skip-link at left:-9999px) under body { overflow-x: clip }
      // are exempt from mobile small-target AND text-clipped / control-clipped, while visible small links stay flagged.
      const skipLinkHtml = `<!doctype html><html lang="en"><meta name="viewport" content="width=device-width,initial-scale=1">
        <style>body{margin:0;padding:16px;background:#fff;color:#111;font:16px/1.5 Arial,sans-serif;overflow-x:clip}
        .skip-link{position:absolute;left:-9999px;top:0;width:16px;height:16px}
        .tiny-vis{display:inline-block;width:20px;height:20px;background:#111;color:#fff;font-size:12px}</style>
        <body>
          <a id="skip-main" class="skip-link" href="#main">Skip to main</a>
          <main id="main"><a id="tiny-vis" class="tiny-vis" href="#a">Go</a></main>
        </body></html>`;
      const skipLinkRun = await run('skip-link-390', skipLinkHtml, ['--strict'], 390, 844);
      const smallTargetSels = skipLinkRun.report.findings.filter(f => f.code === 'small-target').map(f => f.selector);
      const skipClipSels = skipLinkRun.report.findings.filter(f => (f.code === 'text-clipped' || f.code === 'control-clipped') && f.selector === '#skip-main');
      assert.ok(!smallTargetSels.includes('#skip-main'), 'off-screen .skip-link is exempt from small-target');
      assert.equal(skipClipSels.length, 0, 'off-screen .skip-link under overflow-x: clip is exempt from text-clipped/control-clipped');
      assert.ok(smallTargetSels.includes('#tiny-vis'), 'visible small link still triggers small-target');

      // HTTP 400 on a webfont stylesheet/font asset surfaces as review: font-load-error (e.g. invalid Google Fonts :wght@ range).
      const http = await import('node:http');
      const fontSrv = http.createServer((req, res) => {
        if (req.url?.includes('bad-font.woff2')) {
          res.writeHead(400, { 'Content-Type': 'text/plain' });
          res.end('Bad font request');
          return;
        }
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(`<!doctype html><html lang="en"><head><style>@font-face{font-family:"BrokenWeight";src:url("/bad-font.woff2") format("woff2");}body{margin:0;padding:16px;font-family:"BrokenWeight",sans-serif;background:#fff;color:#111}</style></head><body><h1>Font HTTP 400 test</h1></body></html>`);
      });
      await new Promise(ok => fontSrv.listen(0, '127.0.0.1', ok));
      try {
        const port = fontSrv.address().port;
        const png400 = join(work, 'font-400.png');
        const font400Opts = parseShotArgs([`http://127.0.0.1:${port}/`, '--width', '720', '--height', '480', '--out', png400, '--inspect', '--wait', '300']);
        await runShot({ ...font400Opts, logger: { log() {}, error() {} } }, browser);
        const font400Report = JSON.parse(readFileSync(join(work, 'font-400.json'), 'utf8'));
        assert.ok(font400Report.findings.some(f => f.code === 'font-load-error' && f.evidence?.status === 400), 'HTTP 400 font response surfaces font-load-error with status 400');
      } finally {
        await new Promise(ok => fontSrv.close(ok));
      }

      console.log('inspection fixtures passed: clipping, bleed-type, photo-hero contrast, non-local-image, per-code cap, off-screen skip-link, occlusion, repair, scroll policy, WCAG inline links, captions, 8 advisory heuristics, compositionProfile, overview sheets (desktop+mobile), names, images, fonts, state and hashes');
    } finally {
      await browser.close();
    }
  }
} finally { rmSync(work, { recursive: true, force: true }); }
