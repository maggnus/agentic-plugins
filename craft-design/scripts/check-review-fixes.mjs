#!/usr/bin/env node
// Regression cases from independent review & Wave 1 hardening: supplied/adapted scales,
// browser defaults, interactive/border-0 tokens, project CSS, resolutions, security
// (images/preview/brand-kit/contract), long-page evidence and responsive state coverage.
import assert from 'node:assert/strict';
import http from 'node:http';
import { readFileSync, writeFileSync, mkdtempSync, rmSync, readdirSync, existsSync, mkdirSync, symlinkSync } from 'node:fs';
import { join, dirname, relative } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { inspectHtml, runTokensCheck, exportTokens, importTokens } from '../skills/craft-design/scripts/tokens.mjs';
import { capabilities, validatePlan, curriculum } from '../skills/craft-design/scripts/craft-guide.mjs';
import { findBrowser, launchBrowser, collectLocalAssets, resolveLocalAssetPath } from '../skills/craft-design/scripts/cdp.mjs';
import { parseShotArgs, runShot } from '../skills/craft-design/scripts/shot.mjs';
import { verify, detectTabLayoutShifts } from '../skills/craft-design/scripts/verify.mjs';
import { assertSafeUrl, fetchSafe, isBlockedIp, validateOpenverseId, MAX_IMAGE_BYTES } from '../skills/craft-design/scripts/images.mjs';
import { waitForExpectations } from '../skills/craft-design/scripts/contract.mjs';
import { guard, words } from '../hooks/guard.mjs';

const skill = join(dirname(fileURLToPath(import.meta.url)), '../skills/craft-design');
const css = readFileSync(join(skill, 'library/design-systems/stripe/tokens.css'), 'utf8');
const wrap = (theme, styles, body = '<h1>Review fixture</h1><p>Required information</p>') =>
  `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>/* tokens:start */\n${theme}\n/* tokens:end */\n${styles}</style><body>${body}</body></html>`;
const system = wrap(css, 'body{background:var(--bg);color:var(--fg);font-family:var(--font-body);padding:var(--space-4)}h1{font-family:var(--font-display)}article{background:var(--surface)}button{background:var(--accent);color:var(--accent-on)}', '<h1>Review fixture</h1><article><p>Required information</p><button>Continue</button></article>');

// --- Static preservedScale (exact + adapted + custom unused still blocked) ---
const report = inspectHtml(system);
assert.equal(report.warnings.length, 0, JSON.stringify(report.warnings));
assert.ok(report.exceptions[0].matchingSystems.includes('stripe'));
assert.ok(!report.exceptions[0].adapted, 'exact unmodified scale is not flagged as adapted');
assert.ok(report.exceptions[0].tokens.length > 0);
assert.match(report.exceptions[0].tokenMapSha256, /^[a-f0-9]{64}$/);
assert.ok(
  inspectHtml(system.replace('/* tokens:end */', ':root{--unused-custom:19px}/* tokens:end */'))
    .warnings.some(w => w.code === 'unused-token' && w.message.includes('--unused-custom')),
  'custom values are not waived by an existing bundled scale'
);

// Partial adaptation of a bundled library scale is accepted (adapted: true), while --unused-custom stays blocked.
const adaptedSystem = system.replace('--bg:           #ffffff;', '--bg:           #fefefe;');
const adaptedReport = inspectHtml(adaptedSystem);
assert.equal(adaptedReport.warnings.length, 0, 'partially adapted library scale preserves unused scale steps');
assert.equal(adaptedReport.exceptions.length, 1);
assert.equal(adaptedReport.exceptions[0].adapted, true);
assert.ok(adaptedReport.exceptions[0].matchingSystems.includes('stripe'));
assert.ok(
  inspectHtml(adaptedSystem.replace('/* tokens:end */', ':root{--unused-custom:19px}/* tokens:end */'))
    .warnings.some(w => w.code === 'unused-token' && w.message.includes('--unused-custom')),
  '--unused-custom remains blocked even on an adapted library scale'
);
const explicitMarkerSystem = wrap(
  ':root{--bg:#faf9f6;--surface:#ffffff;--surface-warm:#f3f1ec;--fg:#111;--fg-2:#333;--muted:#666;--meta:var(--muted);--border:#ddd;--border-soft:var(--border);--accent:#1d4ed8;--accent-on:#fff;--accent-hover:#1e40af;--accent-active:#1e3a8a;--success:#16a34a;--warn:#d97706;--danger:#dc2626;--font-display:sans-serif;--font-body:sans-serif;--font-mono:monospace;--text-xs:12px;--text-sm:14px;--text-base:16px;--text-lg:18px;--text-xl:22px;--text-2xl:32px;--space-1:4px;--space-2:8px;--space-3:12px;--space-4:16px}',
  'body{background:var(--bg);color:var(--fg);font-family:var(--font-body)}'
).replace('/* tokens:start */', '/* tokens:start system=stripe */');
const explicitMarkerRep = inspectHtml(explicitMarkerSystem);
assert.equal(explicitMarkerRep.warnings.length, 0, JSON.stringify(explicitMarkerRep.warnings));
assert.equal(explicitMarkerRep.exceptions[0]?.adapted, true);
assert.equal(explicitMarkerRep.exceptions[0]?.declaredSystem, 'stripe');

// Custom theme sharing common token names with a library scale (e.g. posthog) but custom values
// must NOT match preservedScale Branch 3 without an explicit system=<id> marker.
{
  const posthogCss = readFileSync(join(skill, 'library/design-systems/posthog/tokens.css'), 'utf8');
  const posthogNames = [...new Set([...posthogCss.matchAll(/(--[\w-]+)\s*:/g)].map(m => m[1]))];
  const customRoot = posthogNames.map((n, idx) => `  ${n}: oklch(${50 + (idx % 35)}% 0.08 ${(idx * 17) % 360});`).join('\n');
  const customNamedHtml = wrap(`:root {\n${customRoot}\n}`, 'body{background:var(--bg);color:var(--fg)}');
  const customNamedRep = inspectHtml(customNamedHtml);
  assert.ok(!customNamedRep.exceptions.some(e => e.code === 'preserved-system-scale'), 'custom theme with different values is not falsely matched to a library scale');
  assert.ok(customNamedRep.warnings.some(w => w.code === 'unused-token'), 'unused custom tokens are reported when scale values do not match');
}

for (const name of readdirSync(join(skill, 'library/design-systems'))) {
  const file = join(skill, 'library/design-systems', name, 'tokens.css'); if (!existsSync(file)) continue;
  const r = inspectHtml(wrap(readFileSync(file, 'utf8'), 'body{color:var(--fg)}'));
  assert.ok(r.exceptions.some(e => e.matchingSystems.includes(name)), name + ': every copied scale must include its own source among matches');
  assert.ok(!r.warnings.some(w => w.code === 'unused-token'), name + ': supplied scale is preserved');
}

// --- Static CSS expressions: border-radius: 50%, token-bound & achromatic shadows/scrims, relative em/% font-size ---
const exprHtml = wrap(
  ':root{--bg:#fff;--fg:#111;--border:#cbd5e1;--accent:#2563eb;--text-base:16px;--text-hero:48px}',
  'body{background:var(--bg);color:var(--fg);font-size:var(--text-base)}.avatar{border-radius:50%;box-shadow:0 0 0 1px var(--border)}.pill{border-radius:9999px;box-shadow:inset 0 1px 2px var(--accent)}.scrim{background:linear-gradient(180deg,rgba(0,0,0,0),rgba(0,0,0,0.45)),radial-gradient(circle,oklch(100% 0 0 / 0.14),transparent)}.elev{box-shadow:0 8px 24px rgba(0,0,0,0.45),inset 0 1px 0 rgb(255 255 255 / 0.15);text-shadow:0 2px 12px rgb(0 0 0 / 0.4);filter:drop-shadow(0 4px 10px oklch(0 0 0 / 0.35))}.opt{font-size:1.05em}.pct{font-size:92%}.fluid{font-size:clamp(var(--text-base),2vw,var(--text-hero))}',
  '<div class="avatar">A</div><div class="pill">B</div><div class="scrim elev opt">C</div><div class="pct fluid">D</div>'
);
assert.deepEqual(inspectHtml(exprHtml).warnings, [], 'achromatic translucent shadows/scrims, relative em/% font-size, and clamp(var()) pass static check');

// Raw chromatic literals, opaque rgba(0,0,0,1), rgba outside shadow/gradient, and raw px/rem font-size remain blocked.
for (const [label, badRule] of [
  ['hex color', '.x{color:#123456}'],
  ['opaque black in shadow', '.x{box-shadow:0 4px 12px rgba(0,0,0,1)}'],
  ['colored rgba in shadow', '.x{box-shadow:0 4px 12px rgba(18,33,28,0.45)}'],
  ['achromatic rgba on plain background', '.x{background:rgba(0,0,0,0.45)}'],
  ['raw px font-size', '.x{font-size:18px}'],
  ['raw rem font-size', '.x{font-size:1.25rem}'],
]) {
  const rep = inspectHtml(exprHtml.replace('</style>', badRule + '</style>'));
  assert.ok(rep.warnings.some(w => w.code === 'literal'), `${label} still caught as literal`);
}

// svg-colors is emitted with severity: advisory (non-blocking).
{
  const svgAdvRep = inspectHtml(exprHtml.replace('</body>', '<svg viewBox="0 0 40 40"><path fill="#b91c1c" d="M0 0h20v20z"/><circle cx="20" cy="20" r="8" fill="#0ea5e9"/></svg></body>'));
  assert.equal(svgAdvRep.warnings.length, 1);
  assert.equal(svgAdvRep.warnings[0].code, 'svg-colors');
  assert.equal(svgAdvRep.warnings[0].severity, 'advisory');
}

// tokens.mjs export (--format css|dtcg|tailwind-v4) on page with .on-dark and --space-* passes clean roundtrip.
{
  const exportWork = mkdtempSync(join(tmpdir(), 'craft-export-roundtrip-'));
  try {
    const expHtmlFile = join(exportWork, 'index.html');
    writeFileSync(expHtmlFile, wrap(
      `:root {
        --bg: #f3f2ec;
        --fg: #111412;
        --accent: #1d4ed8;
        --space-2: 8px;
        --space-4: 16px;
        --font-body: "Inter", sans-serif;
      }
      [data-theme="dark"] {
        --bg: #12211c;
        --fg: #f1f1ec;
        --accent: #60a5fa;
      }
      .on-dark {
        --bg: #12211c;
        --fg: #f1f1ec;
        --chapter-only: #e5b869;
      }`,
      'body{background:var(--bg);color:var(--fg);font-family:var(--font-body);padding:var(--space-4)}.on-dark{background:var(--bg);color:var(--chapter-only)}',
      '<main><section><h1>Home</h1></section><section class="on-dark"><p>Chapter</p></section></main>'
    ));
    const cssExp = exportTokens(expHtmlFile, { format: 'css' });
    assert.match(cssExp.output, /--space-4:\s*16px;/);
    assert.match(cssExp.output, /\[data-theme="dark"\]/);
    assert.ok(!cssExp.output.includes('.on-dark') && !cssExp.output.includes('--chapter-only'), 'css export excludes local chapter scopes');

    const dtcgExp = exportTokens(expHtmlFile, { format: 'dtcg' });
    assert.equal(dtcgExp.json.spacing?.['4']?.$value, '16px');
    assert.equal(dtcgExp.json.color?.bg?.$extensions?.['craft-design']?.modes?.dark, '#12211c');
    assert.ok(!JSON.stringify(dtcgExp.json).includes('chapter-only'), 'dtcg export excludes local chapter tokens');
    const reimported = importTokens({ sources: [{ file: 'tokens.json', json: dtcgExp.json }] });
    assert.match(reimported.css, /--space-4:\s*16px;/);
    assert.match(reimported.css, /--bg:\s*#12211c;/);

    const twExp = exportTokens(expHtmlFile, { format: 'tailwind-v4' });
    assert.match(twExp.output, /@theme inline/);
    assert.match(twExp.output, /--spacing-4:\s*var\(--space-4\);/);
    assert.ok(!twExp.output.includes('.on-dark') && !twExp.output.includes('--chapter-only'), 'tailwind-v4 export excludes local chapter scopes');
  } finally {
    rmSync(exportWork, { recursive: true, force: true });
  }
}

const theme = ':root{--bg:#fff;--fg:#111;--font-body:Arial,sans-serif;--text-base:16px;--space-4:16px}';
const styles = 'body{margin:0;background:var(--bg);color:var(--fg);font-family:var(--font-body);font-size:var(--text-base);padding:var(--space-4)}';
const ua = wrap(theme, styles);
const work = mkdtempSync(join(tmpdir(), 'craft-review-fixes-'));

try {
  // --- Local project CSS (--project-css / <link rel="stylesheet">) static checks ---
  const projDir = join(work, 'proj');
  mkdirSync(join(projDir, 'shared'), { recursive: true });
  mkdirSync(join(projDir, 'screens'), { recursive: true });
  writeFileSync(join(projDir, 'shared/tokens.css'), ':root{--bg:#ffffff;--fg:#0f172a;--accent:#1d4ed8;--unused-shared:99px}\n');
  const linkedScreen = join(projDir, 'screens/home.html');
  const linkedHtml = '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="../shared/tokens.css"><style>body{margin:0;background:var(--bg);color:var(--fg)}a{color:var(--accent)}</style><body><main><h1>Linked CSS</h1><a href="#x">Link</a></main></body></html>';
  writeFileSync(linkedScreen, linkedHtml);
  const linkedStatic = inspectHtml(linkedHtml, { sourceFile: linkedScreen, projectCss: true });
  assert.deepEqual(linkedStatic.warnings, [], 'local parent stylesheet with --project-css passes static inspection without external-css or theme-markers warnings');
  assert.equal(linkedStatic.projectCssTheme, true);
  assert.ok(linkedStatic.exceptions.some(e => e.code === 'project-css-registry' && e.tokens.includes('--unused-shared')));

  // --- B1: Hard project-root boundary & extension filtering in cdp.mjs (--project-css isolation) ---
  {
    const outsideSecret = join(work, 'outside-secret.css');
    writeFileSync(outsideSecret, ':root{--secret:#ff00ff}\n');
    const gitRepo = join(work, 'git-repo');
    mkdirSync(join(gitRepo, '.git'), { recursive: true });
    mkdirSync(join(gitRepo, 'shared'), { recursive: true });
    mkdirSync(join(gitRepo, 'screens'), { recursive: true });
    mkdirSync(join(gitRepo, 'a/b'), { recursive: true });
    writeFileSync(join(gitRepo, 'shared/theme.css'), ':root{--bg:#faf9f6;--fg:#111827}\n');
    writeFileSync(join(gitRepo, 'screens/secret.env'), 'TOKEN=supersecret\n');
    writeFileSync(join(gitRepo, 'screens/app.mjs'), 'export const ok = 1;\n');
    symlinkSync(join(gitRepo, 'screens/secret.env'), join(gitRepo, 'screens/sym-secret.css'));

    // (1) Outside project root (.git) MUST NOT be read even with projectCss: true.
    const repoScreen = join(gitRepo, 'screens/page.html');
    const relEtcPasswd = relative(join(gitRepo, 'screens'), '/etc/passwd').replace(/\\/g, '/');
    const escapeHtml = `<!doctype html>
      <link rel="stylesheet" href="../../outside-secret.css">
      <link rel="stylesheet" href="../../../../etc/passwd">
      <link rel="stylesheet" href="${relEtcPasswd}">
      <link rel="stylesheet" href="secret.env">
      <link rel="stylesheet" href="sym-secret.css">
      <script src="app.mjs"></script>
      <script src="secret.env"></script>
      <script src="../shared/theme.css"></script>
      <body><h1>B1 boundary</h1></body>`;
    writeFileSync(repoScreen, escapeHtml);
    const escapeAssets = collectLocalAssets(repoScreen, escapeHtml, { projectCss: true });
    assert.equal(escapeAssets.cssFiles.length, 0, 'B1: project with .git refuses ../../outside-secret.css, /etc/passwd, .env, and symlink-to-.env');
    assert.deepEqual(escapeAssets.jsFiles.map(j => j.relPath), ['app.mjs'], 'B1: script src only accepts .js/.mjs/.cjs');
    assert.equal(resolveLocalAssetPath(join(gitRepo, 'screens'), '../../outside-secret.css', { allowParentDepth: 4, kind: 'css' }), null, 'B1: direct resolveLocalAssetPath never escapes detected .git root');
    assert.equal(resolveLocalAssetPath(join(gitRepo, 'screens'), relEtcPasswd, { allowParentDepth: 4, kind: 'css' }), null, 'B1: direct resolveLocalAssetPath refuses /etc/passwd');

    // (2) Legitimate nested relative stylesheet INSIDE the .git project root STILL works.
    const nestedPage = join(gitRepo, 'a/b/page.html');
    const nestedHtml = '<!doctype html><link rel="stylesheet" href="../../shared/theme.css"><body><h1>Nested</h1></body>';
    writeFileSync(nestedPage, nestedHtml);
    const nestedAssets = collectLocalAssets(nestedPage, nestedHtml, { projectCss: true });
    assert.equal(nestedAssets.cssFiles.length, 1, 'B1: legitimate ../../shared/theme.css inside .git root is still read');
    assert.ok(nestedAssets.cssFiles[0].content.includes('--bg:#faf9f6'));

    // (3) CSS @import cascade cannot crawl past the project root boundary.
    writeFileSync(join(gitRepo, 'shared/importer.css'), '@import "../../outside-secret.css";\n:root{--ok:#123}\n');
    const importHtml = '<!doctype html><link rel="stylesheet" href="../shared/importer.css"><body></body>';
    const importAssets = collectLocalAssets(repoScreen, importHtml, { projectCss: true });
    assert.equal(importAssets.cssFiles.length, 1, 'B1: @import inside project CSS cannot escape project root');
    assert.ok(importAssets.cssFiles[0].path.endsWith('importer.css'));

    // (4) Markerless isolated directory directly under tmpdir() cannot ascend into tmpdir().
    const isoHtmlPath = join(work, 'isolated.html');
    const relFromWorkEtc = relative(work, '/etc/passwd').replace(/\\/g, '/');
    writeFileSync(isoHtmlPath, `<!doctype html><link rel="stylesheet" href="${relFromWorkEtc}">`);
    assert.equal(resolveLocalAssetPath(work, relFromWorkEtc, { allowParentDepth: 4, kind: 'css' }), null, 'B1: markerless tmp dir cannot read /etc/passwd');
    const cargoProj = join(work, 'cargo-proj');
    mkdirSync(join(cargoProj, 'sub'), { recursive: true });
    writeFileSync(join(cargoProj, 'Cargo.toml'), '[package]\nname="x"\n');
    assert.equal(resolveLocalAssetPath(join(cargoProj, 'sub'), '../../outside-secret.css', { allowParentDepth: 4, kind: 'css' }), null, 'B1: Cargo.toml marker establishes hard boundary');
  }

  // --- 6 mocked --resolutions tests via verify(argv, mockRun) (0 cold Chrome launches) ---
  const plan = { visualPath: 'direct', reason: 'Test fixture', tools: { generation: { status: 'unavailable', evidence: 'Image generation tool not available in test environment' }, viewing: { status: 'available', evidence: 'Test screenshots' } }, visualContract: { source: 'project-brand', brandSource: 'fixture/brand.css' }, capabilities: Object.fromEntries(capabilities.map(c => [c.id, { choice: 'skip', evidence: 'Unit fixture' }])) };
  const extra = validatePlan(plan), guide = curriculum(extra), state = join(work, 'state.json');
  writeFileSync(state, JSON.stringify({ schema: 1, extra, plan, phase: 'ready', edition: guide.edition, acknowledged: guide.pages.length }));

  const mockHtml = join(work, 'mock-res.html');
  writeFileSync(mockHtml, wrap(theme, styles, '<main><h1>Mock</h1><button id="ok-btn">OK</button></main>'));
  const sha = bytes => createHash('sha256').update(bytes).digest('hex');
  const mockSha = sha(readFileSync(mockHtml));

  const runMockVerify = (extraArgs, opts = {}) => {
    let out = null;
    const recordedCalls = [];
    const origLog = console.log;
    console.log = v => { out = JSON.parse(v); };
    try {
      const mockRunner = (_cmd, args) => {
        recordedCalls.push([...args]);
        const rawSource = args[0].endsWith('/tokens.mjs') ? args[2] : args[1];
        const src = rawSource.replace(/[?#].*$/, '');
        const widths = args[args.indexOf('--width') + 1].split(',').map(Number);
        const srcHash = sha(readFileSync(src));
        if (args[0].endsWith('/tokens.mjs')) {
          return { status: 0, stdout: JSON.stringify({ schemaVersion: 1, source: src, sourceSha256: srcHash, widths, browserAvailable: true, findings: [] }) };
        }
        const output = args[args.indexOf('--out') + 1];
        const isDark = args.includes('--theme') && args[args.indexOf('--theme') + 1] === 'dark';
        const isTab = args.includes('--click');
        for (const w of widths) {
          const png = widths.length > 1 ? output.replace('.png', '-' + w + '.png') : output;
          const bytes = Buffer.from(`png-${w}-${isDark ? 'dark' : isTab ? 'tab' : 'default'}`);
          writeFileSync(png, bytes);
          const findings = isDark ? (opts.darkFindings ?? []) : isTab ? (opts.tabFindings ?? []) : (opts.defaultFindings ?? []);
          writeFileSync(png.replace('.png', '.json'), JSON.stringify({
            schemaVersion: 1, sourceSha256: srcHash,
            viewport: { width: w, height: w < 600 ? 844 : 900 },
            capture: { width: w, height: w < 600 ? 844 : 900, documentHeight: w < 600 ? 844 : 900, fullDocument: true, limited: false },
            screenshot: png, strips: [], ...(args.includes('--strips-near-click') ? { stripScope: 'click-region' } : {}),
            screenshotSha256: sha(bytes),
            discoveredStates: { hasDarkTheme: Boolean(opts.hasDarkTheme), tabs: opts.tabs ?? [] },
            findings,
          }));
        }
        return { status: 0, stdout: 'captured' };
      };
      const status = verify([mockHtml, '--state', state, ...extraArgs], mockRunner);
      return { status, data: out, calls: recordedCalls };
    } finally {
      console.log = origLog;
    }
  };

  // (1) Stale --resolutions fails closed even with 0 review findings.
  const badResFile = join(work, 'bad-resolutions.json');
  writeFileSync(badResFile, JSON.stringify({ version: 1, sourceSha256: '0000000000000000', items: [] }));
  const staleZero = runMockVerify(['--width', '1440,390', '--resolutions', badResFile]);
  assert.equal(staleZero.status, 1, 'stale --resolutions fails even when 0 review findings exist');
  assert.equal(staleZero.data.passed, false);
  assert.equal(staleZero.data.technicalPassed, false);
  assert.ok(staleZero.data.resolutionsError);

  // (2) Default-only resolution must not silence dark-theme finding.
  const darkFinding = [{ code: 'text-contrast', severity: 'review', selector: 'main > p', message: 'Low dark contrast' }];
  const defaultOnlyRes = join(work, 'default-only-res.json');
  writeFileSync(defaultOnlyRes, JSON.stringify({
    version: 1, sourceSha256: mockSha,
    items: [
      { code: 'text-contrast', selector: 'main > p', width: 1440, resolution: 'source-exception', rationale: 'Default theme check rationale with enough length.', evidence: 'Checked default frame PNGs carefully' },
      { code: 'text-contrast', selector: 'main > p', width: 390, resolution: 'source-exception', rationale: 'Default theme check rationale with enough length.', evidence: 'Checked default frame PNGs carefully' },
    ],
  }));
  const stillDarkReview = runMockVerify(['--width', '1440,390', '--resolutions', defaultOnlyRes], { hasDarkTheme: true, darkFindings: darkFinding });
  assert.equal(stillDarkReview.status, 1, 'default resolution must not silence dark-theme finding');
  assert.equal(stillDarkReview.data.status, 'needs-review');

  // (3) Explicit state: dark-theme + selector + width closes dark-theme finding.
  const darkRes = join(work, 'dark-res.json');
  writeFileSync(darkRes, JSON.stringify({
    version: 1, sourceSha256: mockSha,
    items: [
      { code: 'text-contrast', state: 'dark-theme', selector: 'main > p', width: 1440, resolution: 'source-exception', rationale: 'Dark theme contrast exception documented explicitly.', evidence: 'frame-dark-1440.png inspected' },
      { code: 'text-contrast', state: 'dark-theme', selector: 'main > p', width: 390, resolution: 'source-exception', rationale: 'Dark theme contrast exception documented explicitly.', evidence: 'frame-dark-390.png inspected' },
    ],
  }));
  const darkResolved = runMockVerify(['--width', '1440,390', '--resolutions', darkRes], { hasDarkTheme: true, darkFindings: darkFinding });
  assert.equal(darkResolved.status, 0, 'explicit state:dark-theme resolution closes dark-theme finding');
  assert.equal(darkResolved.data.acceptedReviews.length, 2);

  // (4) Bulk waiver without width is rejected at schema validation.
  const bulkNoWidthRes = join(work, 'bulk-no-width.json');
  writeFileSync(bulkNoWidthRes, JSON.stringify({
    version: 1, sourceSha256: mockSha,
    items: [{ code: 'small-target', selector: '#ok-btn', resolution: 'false-positive', rationale: 'Attempting bulk cross-width waiver without width.' }],
  }));
  const bulkNoWidth = runMockVerify(['--width', '768', '--resolutions', bulkNoWidthRes], {
    defaultFindings: [{ code: 'small-target', severity: 'review', selector: '#ok-btn', message: 'Too small' }],
  });
  assert.equal(bulkNoWidth.status, 1, 'bulk waiver without width is rejected');
  assert.match(bulkNoWidth.data.resolutionsError ?? '', /width/);

  // (5) Bulk waiver without selector for element-level finding does NOT match.
  const bulkNoSelRes = join(work, 'bulk-no-sel.json');
  writeFileSync(bulkNoSelRes, JSON.stringify({
    version: 1, sourceSha256: mockSha,
    items: [{ code: 'small-target', width: 768, resolution: 'false-positive', rationale: 'Attempting bulk waiver without element selector.' }],
  }));
  const bulkNoSel = runMockVerify(['--width', '768', '--resolutions', bulkNoSelRes], {
    defaultFindings: [{ code: 'small-target', severity: 'review', selector: '#ok-btn', message: 'Too small' }],
  });
  assert.equal(bulkNoSel.status, 1, 'bulk waiver without selector cannot close element-level finding');
  assert.equal(bulkNoSel.data.status, 'needs-review');
  assert.equal(bulkNoSel.data.counts.unresolvedReviews, 1);

  // (6) Targeted false-positive with explicit selector + width + rationale succeeds.
  const targetedFpRes = join(work, 'targeted-fp.json');
  writeFileSync(targetedFpRes, JSON.stringify({
    version: 1, sourceSha256: mockSha,
    items: [{ code: 'small-target', selector: '#ok-btn', width: 768, resolution: 'false-positive', rationale: 'Verified #ok-btn sits inside a 48px padded touch hit-area wrapper.' }],
  }));
  const targetedFp = runMockVerify(['--width', '768', '--resolutions', targetedFpRes], {
    defaultFindings: [{ code: 'small-target', severity: 'review', selector: '#ok-btn', message: 'Too small' }],
  });
  assert.equal(targetedFp.status, 0, 'targeted false-positive with explicit selector and width is accepted');
  assert.equal(targetedFp.data.acceptedReviews.length, 1);
  assert.equal(targetedFp.data.acceptedReviews[0].resolution, 'false-positive');

  // (7) Mocked verifyWithRunner: tab captures receive --strips-near-click and omit --contract (N1).
  {
    const mockContract = join(work, 'mock-contract.json');
    writeFileSync(mockContract, JSON.stringify({ version: 1, checks: [{ selector: 'h1', textIncludes: 'Mock' }] }));
    const mockTabs = [
      { index: 0, text: 'Tab 1', selector: '#t1', selected: true, visible: true },
      { index: 1, text: 'Tab 2', selector: '#t2', selected: false, visible: true },
    ];
    const tabArgsRun = runMockVerify(['--width', '1440,390', '--contract', mockContract], { hasDarkTheme: true, tabs: mockTabs });
    assert.equal(tabArgsRun.status, 0, 'mocked verify with contract and tabs succeeds');
    const inspectCalls = tabArgsRun.calls.filter(c => c[0].endsWith('/inspect.mjs'));
    const baseCall = inspectCalls.find(c => !c.includes('--theme') && !c.includes('--click'));
    const darkCall = inspectCalls.find(c => c.includes('--theme'));
    const tabCalls = inspectCalls.filter(c => c.includes('--click'));
    assert.equal(tabCalls.length, 2, 'two tab calls (1440 and 390)');
    assert.ok(baseCall.includes('--contract') && !baseCall.includes('--strips-near-click'), 'base frame keeps --contract and full strips');
    assert.ok(darkCall.includes('--contract') && !darkCall.includes('--strips-near-click'), 'dark frame keeps --contract and full strips');
    for (const tc of tabCalls) {
      assert.ok(tc.includes('--strips-near-click'), 'tab inspect receives --strips-near-click');
      assert.ok(!tc.includes('--contract') && !tc.includes(mockContract), 'N1: tab inspect does not forward --contract');
    }
  }

  // --- Security & hardening unit tests: images.mjs ---
  for (const blockedUrl of [
    'http://127.0.0.1/secret.png',
    'http://169.254.169.254/latest/meta-data/',
    'http://[::1]/loopback.png',
    'http://localhost/local.png',
    'http://localhost./x',
    'http://metadata.google.internal./x',
    'http://foo.local./x',
    'http://[::ffff:127.0.0.1]/mapped.png',
    'http://[::ffff:0:127.0.0.1]/translated.png',
    'file:///etc/passwd',
  ]) {
    await assert.rejects(() => assertSafeUrl(blockedUrl), /refused|unsupported/i, `images SSRF blocks ${blockedUrl}`);
  }
  assert.equal(isBlockedIp('::ffff:0:127.0.0.1'), true, 'C3: RFC 2765 ::ffff:0:127.0.0.1 is blocked');
  assert.equal(isBlockedIp('::ffff:0:169.254.169.254'), true, 'C3: RFC 2765 ::ffff:0:169.254.169.254 is blocked');
  assert.equal(isBlockedIp('::ffff:0:93.184.216.34'), false, 'C3: RFC 2765 public IPv4 is not falsely blocked');
  await assert.rejects(
    () => assertSafeUrl('https://evil.example/img.png', async () => [{ address: '127.0.0.1', family: 4 }]),
    /refused/i,
    'images SSRF blocks hostname resolving to 127.0.0.1'
  );
  const publicResolver = async () => [{ address: '93.184.216.34', family: 4 }];
  await assert.rejects(
    () => fetchSafe('https://cdn.example/not-an-image', {
      json: false,
      resolver: publicResolver,
      fetchImpl: async () => new Response('<html>oops</html>', { status: 200, headers: { 'content-type': 'text/html' } }),
    }),
    /expected image\/\*/i,
    'images fetchSafe rejects non-image Content-Type'
  );
  await assert.rejects(
    () => fetchSafe('https://cdn.example/huge.png', {
      json: false,
      resolver: publicResolver,
      fetchImpl: async () => new Response(new Uint8Array(10), { status: 200, headers: { 'content-type': 'image/png', 'content-length': String(MAX_IMAGE_BYTES + 1) } }),
    }),
    /exceeds .* limit/i,
    'images fetchSafe rejects Content-Length over MAX_IMAGE_BYTES'
  );
  await assert.rejects(
    () => fetchSafe('https://cdn.example/stream-huge.png', {
      json: false,
      maxBytes: 16,
      resolver: publicResolver,
      fetchImpl: async () => new Response(new Uint8Array(32), { status: 200, headers: { 'content-type': 'image/png' } }),
    }),
    /exceeds .* limit/i,
    'images fetchSafe rejects streamed body over byte limit'
  );
  await assert.rejects(
    () => fetchSafe('https://cdn.example/redir.png', {
      json: false,
      resolver: publicResolver,
      fetchImpl: async () => new Response('', { status: 302, headers: { location: 'http://169.254.169.254/latest' } }),
    }),
    /refused/i,
    'images fetchSafe blocks SSRF redirect target'
  );
  const imagesSrc = readFileSync(join(skill, 'scripts/images.mjs'), 'utf8');
  assert.ok(imagesSrc.includes('${OPENVERSE}${encodeURIComponent(id)}/'), 'openverse ref id is URL-encoded');
  for (const badId of ['', '   ', '.', '..', '../../evil', 'a/b', 'a\\b', 'a?b', 'a#b', 'a b']) {
    assert.throws(() => validateOpenverseId(badId), /invalid openverse ref/, `C3: validateOpenverseId rejects ${JSON.stringify(badId)}`);
  }
  assert.equal(validateOpenverseId('e9d97a98-621b-4ec2-bf70-f47a74380452'), 'e9d97a98-621b-4ec2-bf70-f47a74380452', 'C3: valid UUID passes validateOpenverseId');
  for (const badRef of ['openverse:   ', 'openverse:..', 'openverse:../../evil']) {
    const badOpenverse = spawnSync(process.execPath, [join(skill, 'scripts/images.mjs'), 'get', badRef, work], { encoding: 'utf8', timeout: 5000 });
    assert.equal(badOpenverse.status, 1, `C3: ${badRef} fails before network call`);
    assert.match(badOpenverse.stderr, /invalid openverse ref/);
  }

  // --- Security unit tests: preview.mjs (/raw/.env, /raw/.craft-guide.json, Host header, /api/info, B4 malformed URL, C2 symlink-to-hidden) ---
  const prevRoot = join(work, 'preview-sec');
  mkdirSync(join(prevRoot, 'demo'), { recursive: true });
  writeFileSync(join(prevRoot, 'demo/index.html'), '<!doctype html><h1>Safe</h1>');
  writeFileSync(join(prevRoot, '.env'), 'SECRET=topsecret\n');
  writeFileSync(join(prevRoot, '.craft-guide.json'), '{"phase":"ready"}\n');
  symlinkSync(join(prevRoot, '.env'), join(prevRoot, 'sym-hidden.html'));
  const prevPort = 49100 + Math.floor(Math.random() * 900);
  const prevServer = spawn(process.execPath, [join(skill, 'scripts/preview.mjs'), prevRoot, '--port', String(prevPort)], { stdio: ['ignore', 'pipe', 'inherit'] });
  try {
    let prevOut = '';
    const prevBase = await new Promise((resolveUrl, rejectUrl) => {
      const timer = setTimeout(() => rejectUrl(new Error('preview security fixture did not start')), 10000);
      prevServer.stdout.on('data', chunk => {
        prevOut += chunk;
        const m = prevOut.match(/http:\/\/127\.0\.0\.1:(\d+)\//);
        if (m) { clearTimeout(timer); resolveUrl({ base: m[0], port: Number(m[1]) }); }
      });
    });
    assert.equal((await fetch(`${prevBase.base}raw/.env`)).status, 404, 'preview blocks /raw/.env');
    assert.equal((await fetch(`${prevBase.base}raw/.craft-guide.json`)).status, 404, 'preview blocks /raw/.craft-guide.json');
    assert.equal((await fetch(`${prevBase.base}view/.env`)).status, 404, 'preview blocks /view/.env');
    assert.equal((await fetch(`${prevBase.base}raw/sym-hidden.html`)).status, 404, 'C2: preview blocks /raw/sym-hidden.html symlink to .env');
    const boardRes = await fetch(`${prevBase.base}api/board`);
    assert.equal(boardRes.status, 200);
    const boardJson = await boardRes.json();
    assert.ok(boardJson.files.includes('demo/index.html'), 'C2: legitimate HTML file listed in /api/board');
    assert.ok(!boardJson.files.includes('sym-hidden.html'), 'C2: symlink to .env is omitted from /api/board');
    const sendRawPath = reqPath => new Promise((resolveStatus, rejectReq) => {
      const req = http.request({ host: '127.0.0.1', port: prevBase.port, path: reqPath, headers: { Host: `127.0.0.1:${prevBase.port}` } }, res => {
        res.resume();
        resolveStatus(res.statusCode);
      });
      req.on('error', rejectReq);
      req.end();
    });
    assert.equal(await sendRawPath('//127.0.0.1:99999/raw/index.html'), 400, 'B4: malformed protocol-relative URL returns 400 without crashing server');
    assert.equal(await sendRawPath('//evil.example/raw/index.html'), 400, 'B4: authority-changing protocol-relative URL returns 400');
    const aliveAfterMalformed = await fetch(`${prevBase.base}raw/demo/index.html`);
    assert.equal(aliveAfterMalformed.status, 200, 'B4: preview server stays alive and serves 200 after malformed URL');
    const infoRes = await fetch(`${prevBase.base}api/info`);
    assert.equal(infoRes.status, 200);
    const infoJson = await infoRes.json();
    assert.equal(infoJson.app, 'craft-design-preview');
    assert.match(infoJson.rootId, /^[a-f0-9]{64}$/);
    assert.equal(infoJson.root, undefined, '/api/info does not expose absolute root path');
    assert.ok(!JSON.stringify(infoJson).includes(work), '/api/info omits filesystem path');
    const evilHostStatus = await new Promise((resolveStatus, rejectReq) => {
      const req = http.request({ host: '127.0.0.1', port: prevBase.port, path: '/api/info', headers: { Host: `evil.example:${prevBase.port}` } }, res => {
        res.resume();
        resolveStatus(res.statusCode);
      });
      req.on('error', rejectReq);
      req.end();
    });
    assert.equal(evilHostStatus, 403, 'preview rejects DNS-rebinding Host header with 403');
  } finally {
    prevServer.kill();
  }

  // C2: IPv6 host bracket formatting in preview.mjs existing() and announce().
  {
    const ipv6Port = 50000 + Math.floor(Math.random() * 900);
    const ipv6Server = spawn(process.execPath, [join(skill, 'scripts/preview.mjs'), prevRoot, '--host', '::1', '--port', String(ipv6Port)], { stdio: ['ignore', 'pipe', 'pipe'] });
    try {
      let ipv6Out = '', ipv6Err = '';
      const ipv6Started = await new Promise(resolveStart => {
        const timer = setTimeout(() => resolveStart(null), 5000);
        ipv6Server.stdout.on('data', chunk => {
          ipv6Out += chunk;
          const m = ipv6Out.match(/http:\/\/\[::1\]:(\d+)\//);
          if (m) { clearTimeout(timer); resolveStart({ base: m[0], port: Number(m[1]) }); }
        });
        ipv6Server.stderr.on('data', chunk => { ipv6Err += chunk; });
        ipv6Server.once('exit', () => { clearTimeout(timer); resolveStart(null); });
      });
      if (ipv6Started) {
        assert.equal((await fetch(`${ipv6Started.base}api/info`)).status, 200, 'C2: preview serves over IPv6 [::1]');
        const reuse = spawnSync(process.execPath, [join(skill, 'scripts/preview.mjs'), prevRoot, '--host', '::1', '--port', String(ipv6Started.port)], { encoding: 'utf8', timeout: 5000 });
        assert.equal(reuse.status, 0, 'C2: preview existing() reuses running IPv6 instance: ' + reuse.stderr);
        assert.match(reuse.stdout, /already running: http:\/\/\[::1\]:\d+\//, 'C2: IPv6 announce brackets host');
      } else if (!/EADDRNOTAVAIL|EAFNOSUPPORT|EPERM/i.test(ipv6Err)) {
        assert.fail('C2: IPv6 preview failed unexpectedly: ' + ipv6Err);
      }
    } finally {
      ipv6Server.kill();
    }
  }

  // --- contract.mjs boundary: waitedMs === timeout ---
  {
    const origNow = Date.now;
    const ticks = [1000, 1000, 1050];
    let idx = 0, calls = 0;
    Date.now = () => ticks[Math.min(idx++, ticks.length - 1)];
    try {
      const res = await waitForExpectations(async () => {
        calls++;
        return { result: { value: [{ pass: false }] } };
      }, { ready: [{ selector: '#ready' }], timeoutMs: 50 });
      assert.equal(calls, 1, 'boundary waitedMs === timeout does not poll an extra iteration');
      assert.equal(res.waitedMs, 50);
      assert.equal(res.timedOut, true, 'waitedMs === timeout marks readiness as timedOut');
    } finally {
      Date.now = origNow;
    }
  }

  // --- brand-kit.mjs: --lang validation and non-object brand.json rejection ---
  {
    const bkScript = join(skill, 'scripts/brand-kit.mjs');
    const bkJson = join(work, 'bk-valid.json');
    const bkOut = join(work, 'bk-ru.html');
    writeFileSync(bkJson, JSON.stringify({ name: 'Acme', locale: 'de-DE' }));
    const ruRun = spawnSync(process.execPath, [bkScript, bkJson, '--status', 'ready', '--lang', 'ru', '--out', bkOut], { encoding: 'utf8' });
    assert.equal(ruRun.status, 0, ruRun.stderr);
    const ruHtml = readFileSync(bkOut, 'utf8');
    assert.ok(ruHtml.includes('<html lang="ru"') && ruHtml.includes('"locale":"ru"'), '--lang overrides html lang and payload locale');
    const deOut = join(work, 'bk-de.html');
    const deRun = spawnSync(process.execPath, [bkScript, bkJson, '--status', 'ready', '--out', deOut], { encoding: 'utf8' });
    assert.equal(deRun.status, 0, deRun.stderr);
    assert.ok(readFileSync(deOut, 'utf8').includes('<html lang="de-DE"'), 'brand.locale is used when --lang is omitted');
    const badLang = spawnSync(process.execPath, [bkScript, bkJson, '--lang', 'en<script>'], { encoding: 'utf8' });
    assert.equal(badLang.status, 2, 'invalid --lang exits 2');
    for (const [label, payload] of [['array', '[]'], ['string', '"brand"'], ['null', 'null']]) {
      const badBrand = join(work, `bk-${label}.json`);
      writeFileSync(badBrand, payload);
      const r = spawnSync(process.execPath, [bkScript, badBrand], { encoding: 'utf8' });
      assert.equal(r.status, 1, `non-object brand.json (${label}) exits 1`);
      assert.match(r.stderr, /expected a JSON object/);
    }
  }

  // --- Browser regressions using 1 shared Chrome for runTokensCheck + runShot ---
  if (!process.env.CI && findBrowser()) {
    const html = join(work, 'index.html');
    const sharedBrowser = await launchBrowser({ prefix: 'craft-review-fixes-' });
    const silentLogger = { log: () => {}, error: () => {} };
    const runTokens = async (text, opts = {}) => {
      writeFileSync(html, text);
      const { exitCode, report: data, logText } = await runTokensCheck({
        file: opts.file ?? html,
        widths: opts.widths ?? [1440, 390],
        theme: opts.theme ?? null,
        strict: true,
        json: true,
        projectCss: Boolean(opts.projectCss),
        logger: silentLogger,
      }, sharedBrowser);
      return { status: exitCode, stdout: JSON.stringify(data), stderr: logText, data };
    };
    const runInspect = async (src, outPng, extraArgs = []) => {
      writeFileSync(html, src);
      const lines = [];
      const logger = { log: (...a) => lines.push(a.join(' ')), error: (...a) => lines.push(a.join(' ')) };
      let status = 0, stderr = '';
      try {
        const opts = parseShotArgs([html, '--wait', '0', '--out', outPng, ...extraArgs]);
        const res = await runShot({ ...opts, logger }, sharedBrowser);
        status = res.exitCode;
      } catch (err) {
        status = err?.exitCode ?? 1;
        stderr = err?.userMessage ?? err.message;
      }
      const repFile = outPng.replace(/\.png$/i, '.json');
      return { status, stdout: lines.join('\n'), stderr, report: existsSync(repFile) ? JSON.parse(readFileSync(repFile, 'utf8')) : null };
    };
    const runVerify = async (options = []) => {
      let latest = null;
      const origLog = console.log;
      console.log = v => { latest = JSON.parse(v); };
      try {
        const status = await verify([html, '--state', state, '--width', '1440,390', '--wait', '0', ...options]);
        return { status, stdout: JSON.stringify(latest), stderr: '', data: latest };
      } finally {
        console.log = origLog;
      }
    };

    try {
      let r = await runTokens(system);
      assert.equal(r.status, 0, r.stdout + r.stderr);
      assert.equal(r.data.findings.length, 0, 'distinct semantic variables with the same values are valid');
      r = await runTokens(ua);
      assert.equal(r.status, 0, r.stdout + r.stderr);
      assert.equal(r.data.findings.length, 0, 'default p margin is not a copied author value');
      // kind === 'space' no longer triggers false possible-duplicate when literal padding/margin/gap coincides with --space-*.
      r = await runTokens(ua.replace('</style>', 'p{margin:16px;padding:16px}.bar{display:flex;gap:16px;padding-inline:16px;margin-block:16px}</style>').replace('</body>', '<div class="bar"><span>One</span><span>Two</span></div></body>'));
      assert.equal(r.status, 0, 'literal padding/margin/gap coinciding with --space-4 produces 0 possible-duplicate: ' + r.stdout);
      assert.ok(!r.data.findings.some(f => f.code === 'possible-duplicate'));
      r = await runTokens(ua.replace('</style>', '@media(max-width:600px){body{font-size:16px}}</style>'));
      assert.equal(r.status, 1, 'responsive broken binding must still fail');
      assert.ok(r.data.findings.some(f => f.code === 'mutation-no-effect'));
      // Non-space kinds (color, radius, text) keep strict possible-duplicate checks, including logical properties and unsafe aliases.
      const radTheme = ':root{--bg:#ffffff;--fg:#111111;--accent:#1d4ed8;--radius-md:12px;--font-body:sans-serif}';
      const radBaseCss = 'body{margin:0;background:var(--bg);color:var(--fg);font-family:var(--font-body)}.card{border-radius:var(--radius-md);border:1px solid var(--accent);padding:16px}';
      for (const [extraTok, style] of [['', 'border-start-start-radius:12px'], ['', '--r-copy:12px;border-radius:var(--r-copy)'], ['--radius-sm:6px;', 'border-radius:calc(var(--radius-sm) + 6px)']]) {
        const dupRad = await runTokens(wrap(radTheme.replace('--bg:', extraTok + '--bg:'), radBaseCss + `.bar{${style}}`, '<div class="card">Ref</div><div class="bar">Copied radius</div>'));
        assert.equal(dupRad.status, 1, style + dupRad.stdout);
        assert.ok(dupRad.data.findings.some(f => f.code === 'possible-duplicate'), style);
      }
      const semanticRadAlias = await runTokens(wrap(radTheme.replace('--bg:', '--radius-panel:12px;--bg:'), radBaseCss + '.bar{--local-r:var(--radius-panel);border-radius:var(--local-r)}', '<div class="card">Ref</div><div class="bar">Distinct semantic alias</div>'));
      assert.equal(semanticRadAlias.status, 0, semanticRadAlias.stdout);
      const unsafeColorAlias = await runTokens(wrap(radTheme.replace('--bg:', '--brand-copy:var(--local-hex);--bg:'), radBaseCss + ':root{--local-hex:#1d4ed8}.bar{color:var(--brand-copy)}', '<div class="card">Ref</div><div class="bar">Alias to copied color</div>'));
      assert.equal(unsafeColorAlias.status, 1, unsafeColorAlias.stdout);
      assert.ok(unsafeColorAlias.data.findings.some(f => f.code === 'possible-duplicate'));

      // Local contrast scope (.on-dark) + [data-theme="dark"] with matching --fg/--bg and chapter-only tokens -> 0 warnings in both light and dark.
      const onDarkDualTheme = `:root{--bg:#f3f2ec;--fg:#121514;--surface:#ffffff;--accent:#1d4ed8;--band-ink:#121514;--font-body:sans-serif}
        [data-theme="dark"]{--bg:#12211c;--fg:#f1f1ec;--surface:#1b2d27;--accent:#60a5fa;--band-ink:#f1f1ec}
        .on-dark{--bg:#12211c;--fg:#f1f1ec;--surface:#1b2d27;--band-ink:#f1f1ec;--chapter-muted:#c4d1cb}`;
      const onDarkDualCss = 'body{margin:0;background:var(--bg);color:var(--fg);font-family:var(--font-body)}.light-sec{padding:24px;background:var(--surface)}.on-dark{padding:24px;background:var(--bg);color:var(--fg)}.on-dark .sub{color:var(--chapter-muted)}.on-dark .lead{color:var(--band-ink)}a{color:var(--accent)}';
      const onDarkDualHtml = wrap(onDarkDualTheme, onDarkDualCss, '<main><section class="light-sec"><h1>Salon</h1><a href="#x">Link</a></section><section class="on-dark"><h2 class="lead">Dark Chapter</h2><p class="sub">Chapter detail</p></section></main>');
      const onDarkLightRes = await runTokens(onDarkDualHtml, { widths: [1440, 390] });
      assert.equal(onDarkLightRes.status, 0, '.on-dark + [data-theme=dark] passes in light mode with 0 warnings: ' + onDarkLightRes.stdout);
      assert.equal(onDarkLightRes.data.summary.warnings, 0);
      const onDarkDarkRes = await runTokens(onDarkDualHtml, { widths: [1440, 390], theme: 'dark' });
      assert.equal(onDarkDarkRes.status, 0, '.on-dark + [data-theme=dark] passes in dark mode with 0 possible-duplicate/mutation-no-effect: ' + onDarkDarkRes.stdout);
      assert.equal(onDarkDarkRes.data.summary.warnings, 0);

      // B2: Broken overridden binding inside .on-dark must still fail with mutation-no-effect (exit 1).
      const brokenOnDarkHtml = wrap(
        ':root{--bg:#faf8f5;--fg:#18181b;--broken-tok:#c2410c;--font-body:sans-serif}\n.on-dark{--bg:#111113;--fg:#f4f4f5;--broken-tok:#fb923c}',
        'body{margin:0;background:var(--bg);color:var(--fg);font-family:var(--font-body)}.on-dark{padding:24px;background:var(--bg);color:var(--fg)}.on-dark .item{color:var(--broken-tok)}.on-dark p.item{color:var(--fg)}',
        '<main><section class="on-dark"><p class="item">Overridden dark token</p></section></main>'
      );
      const brokenOnDarkRes = await runTokens(brokenOnDarkHtml, { widths: [1440] });
      assert.equal(brokenOnDarkRes.status, 1, 'B2: broken overridden binding inside .on-dark fails with exit 1');
      assert.ok(brokenOnDarkRes.data.findings.some(f => f.code === 'mutation-no-effect' && f.message.includes('--broken-tok')), 'B2: mutation-no-effect caught for --broken-tok');
      assert.equal(brokenOnDarkRes.data.frames[0].results.find(x => x.token === '--broken-tok')?.boundToLocalThemeScope, false);

      // Pseudo-elements (::before/::after) and dynamic JS state selectors (.is-selected, [aria-invalid="true"], [data-open="true"]) -> 0 mutation-no-effect.
      const pseudoStateTheme = ':root{--bg:#ffffff;--fg:#111111;--badge-dot:#1d4ed8;--rule-after:#94a3b8;--sel-border:#16a34a;--err-border:#dc2626;--open-bg:#f1f5f9;--font-body:sans-serif}';
      const pseudoStateCss = `body{margin:0;background:var(--bg);color:var(--fg);font-family:var(--font-body);padding:20px}
        .item::before{content:"";display:inline-block;width:8px;height:8px;background:var(--badge-dot)}
        .item::after{content:"";display:block;height:1px;background:var(--rule-after)}
        .card{border:1px solid var(--fg);padding:12px}.card.is-selected{border-color:var(--sel-border)}
        input{border:1px solid var(--fg);padding:8px}input[aria-invalid="true"]{border-color:var(--err-border)}
        .panel[data-open="true"]{background:var(--open-bg)}`;
      const pseudoStateHtml = wrap(pseudoStateTheme, pseudoStateCss, '<main><div class="item">Row</div><div class="card">Card</div><input aria-label="Email"><div class="panel">Panel</div></main>');
      const pseudoStateRes = await runTokens(pseudoStateHtml, { widths: [1440] });
      assert.equal(pseudoStateRes.status, 0, '::before/::after and dynamic JS state selectors pass with 0 mutation-no-effect: ' + pseudoStateRes.stdout);
      assert.ok(pseudoStateRes.data.frames[0].results.find(x => x.token === '--badge-dot').changed > 0, '::before mutation detected');
      assert.ok(pseudoStateRes.data.frames[0].results.find(x => x.token === '--rule-after').changed > 0, '::after mutation detected');
      assert.equal(pseudoStateRes.data.frames[0].results.find(x => x.token === '--sel-border').deferredToInteractiveState, true);
      assert.equal(pseudoStateRes.data.frames[0].results.find(x => x.token === '--err-border').deferredToInteractiveState, true);
      assert.equal(pseudoStateRes.data.frames[0].results.find(x => x.token === '--open-bg').deferredToInteractiveState, true);
      // Dead dynamic selector whose base element does not exist in DOM still triggers mutation-no-effect.
      const deadDynamicRes = await runTokens(pseudoStateHtml.replace('--open-bg:#f1f5f9;', '--open-bg:#f1f5f9;--ghost:#9333ea;').replace('</style>', '.ghost-widget.is-selected{color:var(--ghost)}</style>'), { widths: [1440] });
      assert.equal(deadDynamicRes.status, 1, 'dead dynamic selector with absent base still triggers mutation-no-effect');
      assert.ok(deadDynamicRes.data.findings.some(f => f.code === 'mutation-no-effect' && f.message.includes('--ghost')));

      // svg-colors is advisory and does not cause tokens.mjs --strict exit 1.
      const svgTokRes = await runTokens(wrap(':root{--bg:#ffffff;--fg:#111111;--font-body:sans-serif}', 'body{background:var(--bg);color:var(--fg);font-family:var(--font-body)}', '<main><h1>Artwork</h1><svg width="48" height="48" viewBox="0 0 48 48"><circle cx="24" cy="24" r="18" fill="#b91c1c"/><rect x="10" y="10" width="12" height="12" fill="#0ea5e9"/></svg></main>'), { widths: [1440] });
      assert.equal(svgTokRes.status, 0, 'svg-colors does not block tokens.mjs --strict: ' + svgTokRes.stdout);
      assert.equal(svgTokRes.data.summary.warnings, 0);
      assert.equal(svgTokRes.data.summary.advisory, 1);
      assert.equal(svgTokRes.data.advisories[0].code, 'svg-colors');

      // border: 0 + color: var(--accent-on) where --accent-on === --bg produces 0 false possible-duplicate.
      const borderZeroTheme = ':root{--bg:#ffffff;--fg:#111111;--accent:#1d4ed8;--accent-on:#ffffff;--font-body:sans-serif}';
      const borderZeroCss = 'body{margin:0;background:var(--bg);color:var(--fg);font-family:var(--font-body)}button{background:var(--accent);color:var(--accent-on);border:0;padding:12px 20px}';
      const borderZeroRes = await runTokens(wrap(borderZeroTheme, borderZeroCss, '<main><button type="button">Primary</button></main>'));
      assert.equal(borderZeroRes.status, 0, 'border: 0 with --accent-on === --bg produces 0 false possible-duplicate: ' + borderZeroRes.stdout);
      assert.equal(borderZeroRes.data.findings.length, 0);

      // :hover / :focus-visible tokens resolve as deferredToInteractiveState without mutation-no-effect.
      const interactiveTheme = ':root{--bg:#ffffff;--fg:#111111;--accent:#1d4ed8;--accent-hover:#1e40af;--focus-ring:#2563eb;--font-body:sans-serif}';
      const interactiveCss = 'body{margin:0;background:var(--bg);color:var(--fg);font-family:var(--font-body)}button{background:var(--accent);color:var(--bg);border:0;padding:10px 18px}button:hover{background:var(--accent-hover)}button:focus-visible{outline:2px solid var(--focus-ring)}';
      const interactiveRes = await runTokens(wrap(interactiveTheme, interactiveCss, '<main><button type="button">Hoverable</button></main>'));
      assert.equal(interactiveRes.status, 0, ':hover/:focus-visible tokens pass strict tokens check: ' + interactiveRes.stdout);
      assert.equal(interactiveRes.data.frames[0].results.find(x => x.token === '--accent-hover').deferredToInteractiveState, true);
      assert.equal(interactiveRes.data.frames[0].results.find(x => x.token === '--focus-ring').deferredToInteractiveState, true);

      // B4: Modern :is(:hover, :focus-visible) / :where(:focus-visible, .is-active) / :is(.foo:hover, :focus-visible) strip cleanly,
      // while absent base selectors like .ghost:is(:hover, :focus-visible) still fail with mutation-no-effect.
      const modernInteractiveTheme = ':root{--bg:#faf8f5;--fg:#18181b;--hover-c:#b91c1c;--where-c:#1d4ed8;--mixed-c:#047857;--active-is-c:#92400e;--font-body:sans-serif}';
      const modernInteractiveCss = 'body{margin:0;background:var(--bg);color:var(--fg);font-family:var(--font-body)}.btn{padding:10px 18px;border:1px solid var(--fg);background:var(--bg);color:var(--fg)}.btn:is(:hover, :focus-visible){color:var(--hover-c)}.btn:where(:focus-visible, .is-active){border-color:var(--where-c)}.btn:is(.foo:hover, :focus-visible){outline-color:var(--mixed-c)}.btn:is(.foo, :hover){background:var(--active-is-c)}';
      const modernInteractiveHtml = wrap(modernInteractiveTheme, modernInteractiveCss, '<main><button class="btn foo" type="button">Click</button></main>');
      const modernInteractiveRes = await runTokens(modernInteractiveHtml, { widths: [1440] });
      assert.equal(modernInteractiveRes.status, 0, 'B4: :is/:where interactive selectors defer cleanly: ' + modernInteractiveRes.stdout);
      assert.equal(modernInteractiveRes.data.frames[0].results.find(x => x.token === '--hover-c')?.deferredToInteractiveState, true);
      assert.equal(modernInteractiveRes.data.frames[0].results.find(x => x.token === '--where-c')?.deferredToInteractiveState, true);
      assert.equal(modernInteractiveRes.data.frames[0].results.find(x => x.token === '--mixed-c')?.deferredToInteractiveState, true);
      assert.ok((modernInteractiveRes.data.frames[0].results.find(x => x.token === '--active-is-c')?.changed ?? 0) > 0, 'B4: .btn:is(.foo, :hover) mutates matched .btn.foo directly');
      const ghostModernHtml = wrap(
        modernInteractiveTheme.replace('--font-body:sans-serif', '--ghost-c:#7c3aed;--font-body:sans-serif'),
        modernInteractiveCss + '.ghost:is(:hover, :focus-visible){color:var(--ghost-c)}',
        '<main><button class="btn foo" type="button">Click</button></main>'
      );
      const ghostModernRes = await runTokens(ghostModernHtml, { widths: [1440] });
      assert.equal(ghostModernRes.status, 1, 'B4: absent .ghost:is(:hover, :focus-visible) still triggers mutation-no-effect');
      assert.ok(ghostModernRes.data.findings.some(f => f.code === 'mutation-no-effect' && f.message.includes('--ghost-c')));

      // v17.4 P0: Universal dynamic states ([data-*] except data-craft-id, dynamic [aria-*], .is-*/.has-*)
      // and display:none containers with a dynamic/media reveal rule (.mobile-drawer + .mobile-drawer.is-open).
      {
        const universalTheme = `:root{
          --bg:#faf8f5;--fg:#18181b;--font-body:sans-serif;
          --sq-last:#eab308;--sq-hint:#16a34a;--sq-mate:#dc2626;--sq-legal:#2563eb;
          --sq-check:#7c3aed;--busy-c:#0284c7;--warn-c:#d97706;
          --drawer-bg:#111827;--drawer-link:#f8fafc;--drawer-icon:#f59e0b;--neg-bg:#0f172a
        }`;
        const universalCss = `body{margin:0;background:var(--bg);color:var(--fg);font-family:var(--font-body);padding:20px}
          .sq{width:40px;height:40px;position:relative;display:inline-block}
          .sq[data-last="true"]::before{content:"";position:absolute;inset:0;background:var(--sq-last)}
          .sq[data-hint="true"]::after{content:"";position:absolute;inset:4px;border:2px solid var(--sq-hint)}
          .sq[data-mate="true"]{background:var(--sq-mate)}
          .sq[data-legal="true"]::before{content:"";position:absolute;inset:8px;background:var(--sq-legal)}
          .sq:is([data-check="true"], .is-custom-open)::after{content:"";position:absolute;inset:2px;border:1px solid var(--sq-check)}
          .btn{padding:10px 16px;background:var(--bg);color:var(--fg);border:1px solid var(--fg)}
          .btn[aria-busy="true"]{color:var(--busy-c)}
          .btn.has-warning{border-color:var(--warn-c)}
          .mobile-drawer{display:none;background:var(--drawer-bg);padding:20px}
          .mobile-drawer a{color:var(--drawer-link)}
          .mobile-drawer.is-open{display:flex}
          .neg-panel{background:var(--neg-bg);padding:16px}
          .neg-panel:not(.is-expanded){display:none}`;
        const universalBody = `<main>
          <div class="sq"></div>
          <button class="btn" type="button" aria-label="Play">Play</button>
          <p data-craft-id="x">Static craft node</p>
          <div class="mobile-drawer"><a href="#a">Menu</a><svg width="16" height="16"><circle cx="8" cy="8" r="6" fill="var(--drawer-icon)"/></svg></div>
          <div class="neg-panel"><span>Collapsed panel</span></div>
        </main>`;
        const universalHtml = wrap(universalTheme, universalCss, universalBody);
        const universalRes = await runTokens(universalHtml, { widths: [1440, 390] });
        assert.equal(universalRes.status, 0, 'v17.4: universal data-*/aria-*/.is-*/.has-* and .mobile-drawer pass with 0 warnings: ' + universalRes.stdout);
        for (const tok of ['--sq-last', '--sq-hint', '--sq-mate', '--sq-legal', '--sq-check', '--busy-c', '--warn-c']) {
          assert.equal(universalRes.data.frames[0].results.find(x => x.token === tok)?.deferredToInteractiveState, true, `${tok} deferredToInteractiveState`);
        }
        for (const tok of ['--drawer-bg', '--drawer-link', '--drawer-icon', '--neg-bg']) {
          assert.equal(universalRes.data.frames[0].results.find(x => x.token === tok)?.deferredToHiddenState, true, `${tok} deferredToHiddenState`);
        }

        // Negative 1: [data-craft-id="x"] with broken overridden binding still fails with mutation-no-effect.
        const brokenCraftIdRes = await runTokens(
          universalHtml
            .replace('--neg-bg:#0f172a', '--neg-bg:#0f172a;--broken-craft:#be123c')
            .replace('</style>', '[data-craft-id="x"]{color:var(--broken-craft)}p[data-craft-id="x"]{color:var(--fg)}</style>'),
          { widths: [1440] }
        );
        assert.equal(brokenCraftIdRes.status, 1, 'v17.4: broken [data-craft-id="x"] binding still triggers mutation-no-effect');
        assert.ok(brokenCraftIdRes.data.findings.some(f => f.code === 'mutation-no-effect' && f.message.includes('--broken-craft')));

        // Negative 2: Static [aria-label="..."] is NOT treated as dynamic state; broken binding fails.
        const brokenAriaLabelRes = await runTokens(
          universalHtml
            .replace('--neg-bg:#0f172a', '--neg-bg:#0f172a;--broken-aria:#9333ea')
            .replace('</style>', '[aria-label="MissingBtn"]{color:var(--broken-aria)}</style>'),
          { widths: [1440] }
        );
        assert.equal(brokenAriaLabelRes.status, 1, 'v17.4: static [aria-label] with absent target triggers mutation-no-effect');
        assert.ok(brokenAriaLabelRes.data.findings.some(f => f.code === 'mutation-no-effect' && f.message.includes('--broken-aria')));

        // Negative 3: .nonexistent[data-last="true"] and .nonexistent:is([data-last="true"], .is-custom-open) still fail.
        const ghostDataRes = await runTokens(
          universalHtml
            .replace('--neg-bg:#0f172a', '--neg-bg:#0f172a;--ghost-data:#059669;--ghost-is:#0891b2')
            .replace('</style>', '.nonexistent[data-last="true"]::before{content:"";background:var(--ghost-data)}.nonexistent:is([data-last="true"], .is-custom-open){color:var(--ghost-is)}</style>'),
          { widths: [1440] }
        );
        assert.equal(ghostDataRes.status, 1, 'v17.4: .nonexistent[data-last="true"] still triggers mutation-no-effect');
        assert.ok(ghostDataRes.data.findings.some(f => f.code === 'mutation-no-effect' && f.message.includes('--ghost-data')));
        assert.ok(ghostDataRes.data.findings.some(f => f.code === 'mutation-no-effect' && f.message.includes('--ghost-is')));

        // Negative 4: Dead display:none block without any dynamic/media reveal rule still fails (including pseudo-only .is-open::before).
        const deadDisplayNoneRes = await runTokens(
          universalHtml
            .replace('--neg-bg:#0f172a', '--neg-bg:#0f172a;--dead-none:#b45309')
            .replace('</style>', '.dead-drawer{display:none;background:var(--dead-none)}.dead-drawer.is-open::before{display:block;content:""}</style>')
            .replace('</main>', '<div class="dead-drawer">Dead block</div></main>'),
          { widths: [1440] }
        );
        assert.equal(deadDisplayNoneRes.status, 1, 'v17.4: dead display:none block without real reveal rule triggers mutation-no-effect');
        assert.ok(deadDisplayNoneRes.data.findings.some(f => f.code === 'mutation-no-effect' && f.message.includes('--dead-none')));

        // Negative 5 (R1-B2): Dead display:none blocks with dynamic rules that do NOT change display
        // (opacity/transform/visibility/color only) must STILL trigger mutation-no-effect.
        const deadDisplayCases = {
          'opacity-only': '.dead{display:none;background:var(--dead-b2)}.dead.is-open{opacity:1}',
          'transform-only': '.dead{display:none;background:var(--dead-b2)}.dead:hover{transform:translateY(-2px)}',
          'visibility-only': '.dead{display:none;background:var(--dead-b2)}.dead.is-open{visibility:visible}',
          'dynamic-color-only': '.dead{display:none}.dead.is-open{color:var(--dead-b2)}',
        };
        for (const [caseName, deadCss] of Object.entries(deadDisplayCases)) {
          const deadCaseRes = await runTokens(
            universalHtml
              .replace('--neg-bg:#0f172a', '--neg-bg:#0f172a;--dead-b2:#be185d')
              .replace('</style>', `${deadCss}</style>`)
              .replace('</main>', '<div class="dead">Dead block</div></main>'),
            { widths: [1440] }
          );
          assert.equal(deadCaseRes.status, 1, `R1-B2 (${caseName}): dead display:none block must trigger mutation-no-effect`);
          assert.ok(deadCaseRes.data.findings.some(f => f.code === 'mutation-no-effect' && f.message.includes('--dead-b2')), `R1-B2 (${caseName}): reports --dead-b2`);
        }
      }

      // Local project --project-css runtime mutation check via shared browser.
      const linkedRuntime = await runTokensCheck({ file: linkedScreen, widths: [1440], strict: true, json: true, projectCss: true, logger: silentLogger }, sharedBrowser);
      assert.equal(linkedRuntime.exitCode, 0, 'linked parent stylesheet passes runtime tokens check with --project-css: ' + JSON.stringify(linkedRuntime.report.findings));
      assert.equal(linkedRuntime.report.projectCssTheme, true);

      // Symlinked directory (/tmp -> /private/tmp style): localCssByUrl matches logical sheet.href without breaking applicabilityKnown.
      {
        const symRealDir = join(work, 'sym-real-dir');
        const symLinkDir = join(work, 'sym-link-dir');
        mkdirSync(symRealDir, { recursive: true });
        writeFileSync(join(symRealDir, 'tokens.css'), ':root{--bg:#ffffff;--fg:#0f172a;--accent:#1d4ed8;--accent-hover:#1e40af;--font-body:sans-serif}\n');
        writeFileSync(join(symRealDir, 'index.html'), '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="./tokens.css"><style>body{margin:0;background:var(--bg);color:var(--fg);font-family:var(--font-body)}button{background:var(--accent);color:var(--bg);border:0;padding:10px 18px}button:hover{background:var(--accent-hover)}</style><body><main><h1>Symlinked</h1><button type="button">Action</button></main></body></html>');
        symlinkSync(symRealDir, symLinkDir);
        const symRes = await runTokensCheck({
          file: join(symLinkDir, 'index.html'),
          widths: [1440],
          strict: true,
          json: true,
          projectCss: true,
          logger: silentLogger,
        }, sharedBrowser);
        assert.equal(symRes.exitCode, 0, 'symlinked HTML + local tokens.css passes without false mutation-no-effect: ' + JSON.stringify(symRes.report.findings));
        assert.equal(symRes.report.findings.length, 0);
        assert.deepEqual(symRes.report.frames[0].applicabilityLimits, []);
        assert.equal(symRes.report.frames[0].results.find(x => x.token === '--accent-hover')?.deferredToInteractiveState, true);
      }

      // Responsive @media cascade override (another semantic token) + single-width DEFERRED_MEDIA viewport feature.
      {
        const mediaOverrideTheme = ':root{--bg:#ffffff;--fg:#111111;--font-body:sans-serif;--text-hero:48px;--text-mobile:28px;--space-desk:40px;--space-mob:16px}';
        const mediaOverrideCss = 'body{margin:0;background:var(--bg);color:var(--fg);font-family:var(--font-body)}.wrap{padding:var(--space-desk)}h1{font-size:var(--text-hero);margin:0}@media(max-width:600px){.wrap{padding:var(--space-mob)}h1{font-size:var(--text-mobile)}}';
        const mediaOverrideRes = await runTokens(wrap(mediaOverrideTheme, mediaOverrideCss, '<main class="wrap"><h1>Responsive cascade</h1></main>'), { widths: [1440, 390] });
        assert.equal(mediaOverrideRes.status, 0, 'responsive @media semantic token override passes without false mutation-no-effect: ' + mediaOverrideRes.stdout);
        assert.equal(mediaOverrideRes.data.findings.length, 0);
        assert.equal(mediaOverrideRes.data.frames[1].results.find(x => x.token === '--text-hero')?.inactiveInThisViewport, true);
        assert.equal(mediaOverrideRes.data.frames[1].results.find(x => x.token === '--space-desk')?.inactiveInThisViewport, true);

        // Single-width check where a token is only referenced inside an inactive @media (max-width: 600px) block.
        const singleWidthMedia = await runTokens(wrap(mediaOverrideTheme, mediaOverrideCss, '<main class="wrap"><h1>Single width</h1></main>'), { widths: [1440] });
        assert.equal(singleWidthMedia.status, 0, 'single-width inactive @media(max-width) defers cleanly: ' + singleWidthMedia.stdout);
        assert.equal(singleWidthMedia.data.frames[0].results.find(x => x.token === '--text-mobile')?.deferredToInteractiveState, true);
        assert.equal(singleWidthMedia.data.frames[0].results.find(x => x.token === '--space-mob')?.deferredToInteractiveState, true);
      }

      // possible-duplicate suppression: margin-inline: auto / margin: 0 auto AND token-bound border/outline shorthands,
      // while genuine color literals in border shorthand are still caught.
      {
        const autoAndBorderTheme = ':root{--bg:#ffffff;--fg:#111111;--accent:#1d4ed8;--focus-ring:#1d4ed8;--space-8:48px;--font-body:sans-serif}';
        const autoAndBorderCss = '*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--fg);font-family:var(--font-body)}.shell{width:396px;padding:var(--space-8) 0}.centered-inline{width:300px;margin-inline:auto}.centered-shorthand{width:300px;margin:0 auto}.btn-a{border:1px solid var(--accent);outline:2px solid var(--accent);background:var(--bg);color:var(--fg);padding:8px 16px}.btn-b{color:var(--focus-ring);background:var(--bg);border:0;padding:8px 16px}';
        const autoBorderOk = await runTokens(wrap(autoAndBorderTheme, autoAndBorderCss, '<div class="shell"><div class="centered-inline">Inline auto</div><div class="centered-shorthand">Shorthand auto</div><button class="btn-a" type="button">A</button><button class="btn-b" type="button">B</button></div>'), { widths: [1440] });
        assert.equal(autoBorderOk.status, 0, 'margin-inline: auto, margin: 0 auto, and border: 1px solid var(--accent) produce 0 false possible-duplicate: ' + autoBorderOk.stdout);
        assert.equal(autoBorderOk.data.findings.length, 0);

        const literalBorderRes = await runTokens(wrap(':root{--bg:#ffffff;--fg:#111111;--accent:#1d4ed8;--bw:1px;--font-body:sans-serif}',
          'body{margin:0;background:var(--bg);color:var(--fg);font-family:var(--font-body)}a{color:var(--accent)}.bad-btn{border:var(--bw) solid #1d4ed8;background:var(--bg);color:var(--fg);padding:8px}',
          '<main><a href="#x">Link</a><button class="bad-btn" type="button">Literal border</button></main>'), { widths: [1440] });
        assert.equal(literalBorderRes.status, 1, 'genuine color literal inside border shorthand is still caught');
        assert.ok(literalBorderRes.data.findings.some(f => f.code === 'possible-duplicate'), 'literal color inside border shorthand triggers possible-duplicate');
      }

      // Arbitrary CSS variable names + non-color categories (--weight, --tracking, --opacity, --z-modal).
      const customTheme = ':root{--bg-canvas:#fafafa;--ink-primary:#18181b;--surface-alt:#ffffff;--f-ui:sans-serif;--fs-hero:36px;--pad-box:20px;--round-panel:10px}';
      const customStyles = 'body{background:var(--bg-canvas);color:var(--ink-primary);font-family:var(--f-ui)}.card{background:var(--surface-alt);padding:var(--pad-box);border-radius:var(--round-panel)}h1{font-size:var(--fs-hero)}';
      const customOk = await runTokens(wrap(customTheme, customStyles, '<main class="card"><h1>Custom tokens</h1></main>'));
      assert.equal(customOk.status, 0, 'arbitrary token names pass cleanly: ' + customOk.stdout);
      const customBroken = await runTokens(wrap(':root{--bg-canvas:#fafafa;--ink-primary:#18181b;--f-ui:sans-serif;--pad-box:20px;--unused-custom:12px}',
        'body{background:var(--bg-canvas);color:var(--ink-primary);font-family:var(--f-ui)}.card{padding:20px}', '<main class="card"><h1>Broken</h1></main>'));
      assert.equal(customBroken.status, 1, 'arbitrary token literal/unused failure caught');
      assert.ok(customBroken.data.findings.some(f => f.code === 'literal' || f.code === 'unused-token'));

      const propKindsTheme = ':root{--bg:#ffffff;--fg:#111111;--font-body:sans-serif;--weight:600;--tracking:0.04em;--fade:0.85;--z-modal:40}';
      const propKindsStyles = 'body{background:var(--bg);color:var(--fg);font-family:var(--font-body)}h1{font-weight:var(--weight);letter-spacing:var(--tracking);opacity:var(--fade);position:relative;z-index:var(--z-modal)}';
      const propKindsOk = await runTokens(wrap(propKindsTheme, propKindsStyles, '<main><h1>Typed tokens</h1></main>'));
      assert.equal(propKindsOk.status, 0, 'weight/tracking/opacity/z-index pass without false mutation-no-effect: ' + propKindsOk.stdout);
      assert.equal(propKindsOk.data.frames[0].results.find(x => x.token === '--z-modal').skipped, true, 'z-index token is skipped cleanly');
      const brokenWeight = await runTokens(wrap(':root{--bg:#ffffff;--fg:#111111;--font-body:sans-serif;--weight:600}', 'body{background:var(--bg);color:var(--fg);font-family:var(--font-body)}@media(min-width:1px){h1{font-weight:600}}', '<main><h1>Broken weight</h1></main>'));
      assert.equal(brokenWeight.status, 1, 'unused/unbound weight token is caught');

      // SVG font-size literal inside <svg> style is still caught.
      const svgLitTok = await runTokens(wrap(':root{--bg:#ffffff;--fg:#111111}', 'body{margin:0;background:var(--bg);color:var(--fg)}',
        '<main><svg width="100" height="40"><text x="10" y="20" style="font-size:12px">SVG literal</text></svg></main>'));
      assert.equal(svgLitTok.status, 1, 'font-size literal inside <svg> style is still caught');
      assert.ok(svgLitTok.data.findings.some(f => f.code === 'literal' && f.message.includes('font-size')));

      // capture-truncated: with automatic 1:1 viewport strips on --full --inspect, moves to advisory (exit 0) and records uncoveredIntervals.
      const tallHtml = wrap(theme, styles + 'main{min-height:17000px}', '<main><h1>Beyond the capture limit</h1></main>');
      const limitWithStrips = await runInspect(tallHtml, join(work, 'limited.png'), ['--width', '390', '--full', '--strict', '--inspect']);
      assert.equal(limitWithStrips.status, 0, 'with strips, capture-truncated moves to advisory: ' + limitWithStrips.stdout + limitWithStrips.stderr);
      assert.equal(limitWithStrips.report.capture.limited, true);
      assert.equal(limitWithStrips.report.capture.fullDocument, false);
      assert.equal(readFileSync(join(work, 'limited.png')).readUInt32BE(20), limitWithStrips.report.capture.height);
      assert.ok(limitWithStrips.report.capture.height < limitWithStrips.report.capture.documentHeight);
      assert.ok(limitWithStrips.report.strips.length > 0, '--full --inspect emits 1:1 viewport strips');
      assert.ok(limitWithStrips.report.uncoveredIntervals.length > 0, 'uncovered height beyond 16000px is recorded');
      assert.ok(limitWithStrips.report.advisory.some(f => f.code === 'capture-truncated' && f.severity === 'advisory'), 'with strips, capture-truncated is emitted in advisory');
      assert.ok(!limitWithStrips.report.findings.some(f => f.code === 'capture-truncated'), 'with strips, capture-truncated is not a blocking error');

      // Horizontal overflow wider than capture.
      const wideRes = await runInspect(wrap(theme, styles + 'main{min-width:700px;min-height:1200px}', '<main><h1>Wider than the capture</h1></main>'), join(work, 'wide.png'), ['--width', '390', '--full', '--strict', '--inspect']);
      assert.equal(wideRes.status, 1);
      assert.equal(wideRes.report.capture.limited, false);
      assert.equal(wideRes.report.capture.fullDocument, false);
      assert.ok(wideRes.report.capture.documentWidth > wideRes.report.capture.width);
      assert.ok(wideRes.report.findings.some(f => f.code === 'horizontal-overflow'));

      // 768px small-target detection.
      const res768 = await runInspect(wrap(':root{--bg:#ffffff;--fg:#111111;--font-body:sans-serif;--text-body:16px}', 'body{margin:0;background:var(--bg);color:var(--fg);font-family:var(--font-body);font-size:var(--text-body);padding:20px}button{width:36px;height:36px;padding:0}', '<main><button type="button">OK</button></main>'), join(work, 'small-768.png'), ['--width', '768', '--inspect']);
      assert.ok(res768.report.findings.some(f => f.code === 'small-target'), '768px enforces >= 44px touch target');

      // Geometric --click reachability in shot.mjs & smart possible-occlusion in inspect.mjs.
      const occludedClick = await runInspect(wrap(':root{--bg:#ffffff;--fg:#111111}',
        'body{margin:0;background:var(--bg);color:var(--fg);font-family:sans-serif}.overlay{position:fixed;inset:0;z-index:20;background:rgba(0,0,0,0.2)}#target{margin:40px;padding:12px 20px}',
        '<div class="overlay"></div><button id="target">Covered button</button>'), join(work, 'occl.png'), ['--width', '1440', '--click', '#target']);
      assert.notEqual(occludedClick.status, 0, 'shot.mjs rejects --click on occluded target');
      assert.match(occludedClick.stderr, /occluded by/i);

      const smartOccl = await runInspect(wrap(':root{--bg:#ffffff;--fg:#111111;--bar:#e2e8f0}',
        'body{margin:0;background:var(--bg);color:var(--fg);font-family:sans-serif}header{position:fixed;top:0;left:0;right:0;height:60px;background:var(--bar);z-index:10}main{padding-top:80px}section{min-height:1100px}.bottom-bar{position:fixed;bottom:0;left:0;right:0;height:64px;background:var(--bar);z-index:10}#trapped-btn{min-height:44px;padding:10px 16px}',
        '<header>Top bar</header><main><section><h1>Scrollable feed</h1><p>Normal copy below fixed header.</p></section><button id="trapped-btn">Trapped at bottom</button></main><div class="bottom-bar">Bottom nav</div>'), join(work, 'smart-occl.png'), ['--width', '1440', '--full', '--inspect']);
      assert.equal(smartOccl.status, 0, smartOccl.stderr);
      assert.ok(smartOccl.report.findings.some(f => f.code === 'possible-occlusion' && f.selector === '#trapped-btn'), 'trapped bottom button triggers possible-occlusion');
      assert.ok(!smartOccl.report.findings.some(f => f.code === 'possible-occlusion' && f.selector !== '#trapped-btn'), 'normal flow under fixed header does not false-positive');

      // Extended primitive-svg (box-only rect diagram + tiny <9.5px text) -> advisory.
      const boxSvg = `<svg width="320" height="180" viewBox="0 0 320 180"><rect x="10" y="10" width="300" height="160" fill="#eee"/><rect x="20" y="20" width="80" height="40" fill="#ccc"/><rect x="120" y="20" width="80" height="40" fill="#ccc"/><rect x="220" y="20" width="80" height="40" fill="#ccc"/><rect x="20" y="70" width="80" height="40" fill="#ccc"/><rect x="120" y="70" width="80" height="40" fill="#ccc"/><rect x="220" y="70" width="80" height="40" fill="#ccc"/><rect x="20" y="120" width="80" height="40" fill="#ccc"/><rect x="120" y="120" width="80" height="40" fill="#ccc"/><rect x="220" y="120" width="80" height="40" fill="#ccc"/><rect x="30" y="30" width="20" height="20" fill="#999"/><rect x="130" y="30" width="20" height="20" fill="#999"/></svg>`;
      const tinyTextSvg = `<svg width="320" height="180" viewBox="0 0 640 360"><path d="M10 10 L600 10" stroke="#333"/><path d="M10 60 L600 60" stroke="#333"/><path d="M10 110 L600 110" stroke="#333"/><path d="M10 160 L600 160" stroke="#333"/><path d="M10 210 L600 210" stroke="#333"/><path d="M10 260 L600 260" stroke="#333"/><circle cx="100" cy="100" r="10" fill="#333"/><circle cx="200" cy="120" r="10" fill="#333"/><circle cx="300" cy="140" r="10" fill="#333"/><circle cx="400" cy="160" r="10" fill="#333"/><circle cx="500" cy="180" r="10" fill="#333"/><text x="20" y="30" font-size="12">Too small at 0.5x scale (6px)</text></svg>`;
      const svgRep = await runInspect(wrap(':root{--bg:#ffffff;--fg:#111111}', 'body{background:var(--bg);color:var(--fg);font-family:sans-serif}', '<main><section>' + boxSvg + '</section><section>' + tinyTextSvg + '</section><section></section><section></section></main>'), join(work, 'svg.png'), ['--width', '1440', '--inspect']);
      assert.equal(svgRep.report.advisory.filter(f => f.code === 'primitive-svg').length, 2, 'both box-only and tiny-text SVGs flagged in advisory as primitive-svg');

      // Compressed SVG 300x100 with viewBox 0 0 600 200 -> advisory.
      const compressedTinySvg = `<svg width="300" height="100" viewBox="0 0 600 200"><rect x="10" y="10" width="580" height="180" fill="#f8fafc" stroke="#cbd5e1"/><text x="30" y="60" font-size="14">7px on screen</text></svg>`;
      const compressedOkSvg = `<svg width="300" height="100" viewBox="0 0 600 200"><rect x="10" y="10" width="580" height="180" fill="#f8fafc" stroke="#cbd5e1"/><text x="30" y="80" font-size="22">11px on screen</text></svg>`;
      const compSvgRep = await runInspect(wrap(':root{--bg:#ffffff;--fg:#111111}', 'body{background:var(--bg);color:var(--fg);font-family:sans-serif}', `<main><section>${compressedTinySvg}</section><section>${compressedOkSvg}</section></main>`), join(work, 'comp-svg.png'), ['--width', '1440', '--inspect']);
      const compPrim = compSvgRep.report.advisory.filter(f => f.code === 'primitive-svg');
      assert.equal(compPrim.length, 1, 'only compressed SVG with <9.5px text is flagged in advisory');
      assert.ok(compPrim[0].evidence.text.includes('7px'));

      // svg-label-overlap & svg-label-collision (walls, DOM order, translucent pills, halos, large node rect).
      const overlapSvg = `<svg id="ov" width="280" height="120" viewBox="0 0 280 120"><text x="40" y="60" font-size="14">Alpha Label</text><text x="60" y="64" font-size="14">Beta Label</text></svg>`;
      const wallCollisionSvg = `<svg id="wc" width="280" height="120" viewBox="0 0 280 120"><rect x="80" y="20" width="120" height="80" fill="none" stroke="#111" stroke-width="2"/><text x="40" y="65" font-size="14">Crosses Wall</text></svg>`;
      const topWallSvg = `<svg id="tw" width="280" height="120" viewBox="0 0 280 120"><rect x="40" y="40" width="200" height="60" fill="none" stroke="#111" stroke-width="2"/><text x="90" y="44" font-size="14">Top Wall</text></svg>`;
      const bottomWallSvg = `<svg id="bw" width="280" height="120" viewBox="0 0 280 120"><rect x="40" y="20" width="200" height="60" fill="none" stroke="#111" stroke-width="2"/><text x="90" y="84" font-size="14">Bottom Wall</text></svg>`;
      const rightWallSvg = `<svg id="rw" width="280" height="120" viewBox="0 0 280 120"><rect x="40" y="20" width="120" height="80" fill="none" stroke="#111" stroke-width="2"/><text x="120" y="65" font-size="14">Right Wall</text></svg>`;
      const lineCollisionSvg = `<svg id="lc" width="280" height="120" viewBox="0 0 280 120"><line x1="20" y1="60" x2="260" y2="60" stroke="#111" stroke-width="2"/><text x="80" y="64" font-size="14">Crosses Line</text></svg>`;
      const pillBeforeLineSvg = `<svg id="pbl" width="280" height="120" viewBox="0 0 280 120"><rect x="75" y="45" width="120" height="26" fill="#ffffff"/><line x1="20" y1="60" x2="260" y2="60" stroke="#111" stroke-width="2"/><text x="80" y="64" font-size="14">Pill Under Line</text></svg>`;
      const faintPillSvg = `<svg id="fp" width="280" height="120" viewBox="0 0 280 120"><line x1="20" y1="60" x2="260" y2="60" stroke="#111" stroke-width="2"/><rect x="75" y="45" width="120" height="26" fill="#ffffff" fill-opacity="0.1"/><text x="80" y="64" font-size="14">Faint Pill</text></svg>`;
      const opacityPillSvg = `<svg id="op" width="280" height="120" viewBox="0 0 280 120"><line x1="20" y1="60" x2="260" y2="60" stroke="#111" stroke-width="2"/><g opacity="0.2"><rect x="75" y="45" width="120" height="26" fill="#ffffff"/></g><text x="80" y="64" font-size="14">Opacity Pill</text></svg>`;
      const cleanDiagramSvg = `<svg id="okd" width="280" height="120" viewBox="0 0 280 120"><rect x="20" y="20" width="140" height="80" fill="none" stroke="#111" stroke-width="2"/><text x="36" y="65" font-size="14">Inside Box</text><line x1="20" y1="105" x2="260" y2="105" stroke="#111" stroke-width="2"/><rect x="175" y="90" width="76" height="24" fill="#ffffff"/><text x="180" y="107" font-size="14">With Pill</text><line x1="160" y1="40" x2="195" y2="40" stroke="#111" stroke-width="1.5"/><text x="200" y="45" font-size="14">Callout</text></svg>`;
      const colRep = await runInspect(wrap(':root{--bg:#ffffff;--fg:#111111}', 'body{background:var(--bg);color:var(--fg);font-family:sans-serif}', `<main>${overlapSvg}${wallCollisionSvg}${topWallSvg}${lineCollisionSvg}${cleanDiagramSvg}</main>`), join(work, 'svg-col.png'), ['--width', '1440', '--inspect']);
      assert.deepEqual(colRep.report.findings.filter(f => f.code === 'svg-label-overlap').map(f => f.selector), ['#ov'], 'overlap detected only on #ov');
      assert.deepEqual(colRep.report.findings.filter(f => f.code === 'svg-label-collision').map(f => f.selector).sort(), ['#lc', '#tw', '#wc'], 'collision detected on vertical/top walls and line, not #okd');

      const colRep2 = await runInspect(wrap(':root{--bg:#ffffff;--fg:#111111}', 'body{background:var(--bg);color:var(--fg);font-family:sans-serif}', `<main>${pillBeforeLineSvg}${faintPillSvg}${opacityPillSvg}</main>`), join(work, 'svg-col2.png'), ['--width', '1440', '--inspect']);
      assert.deepEqual(colRep2.report.findings.filter(f => f.code === 'svg-label-collision').map(f => f.selector).sort(), ['#fp', '#op', '#pbl']);

      const colRep3 = await runInspect(wrap(':root{--bg:#ffffff;--fg:#111111}', 'body{background:var(--bg);color:var(--fg);font-family:sans-serif}', `<main>${bottomWallSvg}${rightWallSvg}</main>`), join(work, 'svg-col3.png'), ['--width', '1440', '--inspect']);
      assert.deepEqual(colRep3.report.findings.filter(f => f.code === 'svg-label-collision').map(f => f.selector).sort(), ['#bw', '#rw']);

      const svgCalRep = await runInspect(wrap(':root{--bg:#ffffff;--fg:#111111}', 'body{margin:0;background:var(--bg);color:var(--fg);font-family:sans-serif}',
        `<main><svg width="320" height="160" viewBox="0 0 320 160"><g opacity="0.12"><line x1="20" y1="40" x2="300" y2="40" stroke="#111" stroke-width="1"/><line x1="20" y1="80" x2="300" y2="80" stroke="#111" stroke-width="1"/><line x1="20" y1="120" x2="300" y2="120" stroke="#111" stroke-width="1"/><rect x="20" y="20" width="280" height="120" fill="none" stroke="#111" stroke-width="1"/></g><line x1="20" y1="100" x2="300" y2="100" stroke="#111" stroke-width="2"/><text x="60" y="84" font-size="12" fill="#111">Faint grid label</text><text x="180" y="104" font-size="12" fill="#111" stroke="#ffffff" stroke-width="4" paint-order="stroke">Halo protected</text></svg></main>`), join(work, 'svg-cal.png'), ['--width', '1440', '--inspect']);
      assert.ok(!svgCalRep.report.findings.some(f => f.code === 'svg-label-collision'));

      const badHaloRep = await runInspect(wrap(':root{--bg:#ffffff;--fg:#111111}', 'body{margin:0;background:var(--bg);color:var(--fg);font-family:sans-serif}',
        `<main><svg width="320" height="160" viewBox="0 0 320 160"><line x1="20" y1="80" x2="300" y2="80" stroke="#111" stroke-width="2"/><text x="100" y="84" font-size="12" fill="#111" stroke="#111" stroke-width="4" paint-order="stroke">Bad halo</text></svg></main>`), join(work, 'bad-halo.png'), ['--width', '1440', '--inspect']);
      assert.ok(badHaloRep.report.findings.some(f => f.code === 'svg-label-collision'));

      const largeNodeRep = await runInspect(wrap(':root{--bg:#ffffff;--fg:#111111}', 'body{margin:0;background:var(--bg);color:var(--fg);font-family:sans-serif}',
        `<main><svg width="320" height="160" viewBox="0 0 320 160"><line x1="20" y1="80" x2="300" y2="80" stroke="#111" stroke-width="2"/><rect x="40" y="50" width="240" height="60" fill="#ffffff" stroke="#111" stroke-width="1"/><text x="120" y="84" font-size="12" fill="#111">Node title</text></svg></main>`), join(work, 'large-node.png'), ['--width', '1440', '--inspect']);
      assert.ok(!largeNodeRep.report.findings.some(f => f.code === 'svg-label-collision'));

      // broken-theme-toggle vs clicked theme toggle & dialog opener.
      const toggleThemeCss = ':root{--bg:#ffffff;--fg:#111111}[data-theme="dark"]{--bg:#0f172a;--fg:#f8fafc}body{background:var(--bg);color:var(--fg);font-family:sans-serif;padding:24px}button{min-height:44px;min-width:120px}';
      const brokenTogRep = await runInspect(wrap('', toggleThemeCss, '<main><button id="open-settings" aria-label="Open theme settings">Settings</button><button data-theme-toggle aria-label="Toggle dark theme">Dark mode</button><h1>Broken toggle</h1></main>'), join(work, 'broken-toggle.png'), ['--width', '1440', '--theme', 'dark', '--inspect']);
      assert.equal(brokenTogRep.report.state.themeSwitch, 'broken-toggle-fallback');
      assert.ok(brokenTogRep.report.findings.some(f => f.code === 'broken-theme-toggle' && f.severity === 'review' && !/open-settings/.test(f.selector ?? '')));

      const okTogRep = await runInspect(wrap('', toggleThemeCss, '<main><button id="open-settings" aria-label="Open theme settings">Settings</button><button data-theme-toggle aria-label="Toggle dark theme">Dark mode</button><h1>Working toggle</h1></main><script>document.querySelector("#open-settings").onclick=()=>{document.body.setAttribute("data-opened-settings","1");};document.querySelector("[data-theme-toggle]").onclick=()=>{document.documentElement.setAttribute("data-theme","dark");};</script>'), join(work, 'ok-toggle.png'), ['--width', '1440', '--theme', 'dark', '--inspect']);
      assert.equal(okTogRep.report.state.themeSwitch, 'clicked');
      assert.ok(!okTogRep.report.findings.some(f => f.code === 'broken-theme-toggle'));

      const settingsOnlyRep = await runInspect(wrap('', toggleThemeCss, '<main><button id="open-settings" aria-label="Open theme settings" aria-haspopup="dialog">Theme settings</button><h1>Only settings</h1></main>'), join(work, 'settings-only.png'), ['--width', '1440', '--theme', 'dark', '--inspect']);
      assert.equal(settingsOnlyRep.report.state.themeSwitch, 'attribute-fallback');

      // [hidden] overridden by CSS -> hidden-attribute-visible.
      const hiddenRep = await runInspect(wrap(':root{--bg:#ffffff;--fg:#111111}', 'body{margin:0;background:var(--bg);color:var(--fg);font-family:sans-serif}svg{display:block}',
        '<main><h1>Hidden attr check</h1><svg hidden width="32" height="32" viewBox="0 0 24 24"><circle cx="12" cy="12" r="8" fill="#111"/></svg></main>'), join(work, 'hidden-vis.png'), ['--width', '1440', '--inspect']);
      assert.ok(hiddenRep.report.findings.some(f => f.code === 'hidden-attribute-visible' && f.severity === 'error'));

      // Fixed bottom bar safe-area clip checks.
      const tightBarRep = await runInspect(wrap(':root{--bg:#ffffff;--fg:#111111;--surface:#f8fafc}',
        'body{margin:0;background:var(--bg);color:var(--fg);font-family:sans-serif}.tight-bar{box-sizing:border-box;position:fixed;left:0;right:0;bottom:0;height:56px;padding:8px 16px 20px;background:var(--surface);display:flex;align-items:center}.tight-bar button{height:28px}',
        '<main><h1>Safe area</h1></main><nav class="tight-bar"><button>Home</button></nav>'), join(work, 'tight-bar.png'), ['--width', '390', '--inspect']);
      assert.ok(tightBarRep.report.findings.some(f => f.code === 'fixed-bar-safe-area-clip'));

      const okBarRep = await runInspect(wrap(':root{--bg:#ffffff;--fg:#111111;--surface:#f8fafc}',
        'body{margin:0;background:var(--bg);color:var(--fg);font-family:sans-serif}.ok-bar{position:fixed;left:0;right:0;bottom:0;min-height:64px;padding:8px 16px 16px;background:var(--surface);display:flex;align-items:center}.ok-bar button{min-height:44px;min-width:44px}',
        '<main><h1>Safe area ok</h1></main><nav class="ok-bar"><button>Home</button></nav>'), join(work, 'ok-bar.png'), ['--width', '390', '--inspect']);
      assert.ok(!okBarRep.report.findings.some(f => f.code === 'fixed-bar-safe-area-clip'));

      const deskBarRep = await runInspect(wrap(':root{--bg:#ffffff;--fg:#111111;--surface:#f8fafc}',
        'body{margin:0;background:var(--bg);color:var(--fg);font-family:sans-serif}.desk-bar{box-sizing:border-box;position:fixed;left:0;right:0;bottom:0;height:40px;padding:3px 16px;background:var(--surface);display:flex;align-items:center}.desk-bar button{height:34px}',
        '<main><h1>Desktop bar</h1></main><div class="desk-bar"><button>Status</button></div>'), join(work, 'desk-bar.png'), ['--width', '1440', '--inspect']);
      assert.ok(!deskBarRep.report.findings.some(f => f.code === 'fixed-bar-safe-area-clip'));

      const envBarRep = await runInspect(wrap(':root{--bg:#ffffff;--fg:#111111;--surface:#f8fafc}',
        'body{margin:0;background:var(--bg);color:var(--fg);font-family:sans-serif}.env-bar{box-sizing:border-box;position:fixed;left:0;right:0;bottom:0;height:56px;padding:6px 16px calc(6px + env(safe-area-inset-bottom));background:var(--surface);display:flex;align-items:center}.env-bar button{min-height:44px}',
        '<main><h1>Env bar</h1></main><nav class="env-bar"><button>Home</button></nav>'), join(work, 'env-bar.png'), ['--width', '390', '--inspect']);
      assert.ok(envBarRep.report.findings.some(f => f.code === 'fixed-bar-safe-area-clip'));

      // Close sharedBrowser before verifyInProcess runs (each verifyInProcess owns 1 Chrome cleanly).
      await sharedBrowser.close();

      // End-to-end verifyInProcess checks (full document, contract, internal scroll, dark theme + tabs, calm UI, horizontal scroll, tab keyboard).
      writeFileSync(html, wrap(theme, styles + 'main{min-height:1800px;display:flex;flex-direction:column}#pricing{margin-top:auto}@media(max-width:600px){#pricing{display:none}}', '<main><h1>Long page</h1><p>Visible start</p><section id="pricing"><h2>Pricing</h2><p>£24 per month</p></section></main>'));
      const full = await runVerify();
      assert.equal(full.status, 0, full.stdout + full.stderr);
      assert.equal(full.data.coverage.content, 'not checked: compare required facts across every frame');
      assert.equal(full.data.coverage.screenshots, 'full documents');
      for (const frame of full.data.frames) {
        const png = readFileSync(frame.screenshot);
        assert.equal(png.subarray(1, 4).toString(), 'PNG');
        assert.equal(png.readUInt32BE(20), frame.capture.documentHeight, 'actual PNG covers the whole measured document');
        assert.ok(frame.capture.height > frame.height, 'image extends below the viewport');
      }
      const contractFile = join(work, 'expectations.json');
      writeFileSync(contractFile, JSON.stringify({ version: 1, checks: [{ selector: '#pricing', textIncludes: '£24 per month' }] }));
      const missing = await runVerify(['--contract', contractFile]);
      assert.equal(missing.status, 1, missing.stdout);
      assert.equal(missing.data.status, 'failed');
      assert.equal(missing.data.counts.checkFailures, 0, 'missing required content is a finding, not tool failure');
      assert.ok(missing.data.frames.find(f => f.width === 390).errors > 0, 'required price hidden on mobile fails explicitly');
      assert.equal(missing.data.frames.find(f => f.width === 1440).errors, 0);

      writeFileSync(html, wrap(theme, styles + 'html,body{height:100%;overflow:hidden;box-sizing:border-box}main{height:100%;overflow:auto}section{min-height:1400px}', '<main><section><h1>Internal scroll</h1></section><section>Required footer</section></main>'));
      const nested = await runVerify();
      assert.ok(nested.data.frames.every(f => f.capture.internalScrollRegions > 0 && !f.capture.fullDocument));
      assert.match(nested.data.coverage.screenshots, /internal scroll regions/);

      writeFileSync(html, wrap(theme, styles + 'html{height:100%;overflow:hidden}body{height:100%;overflow:auto;box-sizing:border-box}section{min-height:1400px}', '<section><h1>Body scroll region</h1></section><section>Offscreen footer</section>'));
      const bodyScroll = await runVerify();
      assert.ok(bodyScroll.data.frames.every(f => f.capture.internalScrollRegions > 0 && !f.capture.fullDocument));
      assert.match(bodyScroll.data.coverage.screenshots, /internal scroll regions/);

      // Auto-check of [data-theme="dark"] and inactive [role="tab"] across 1440 and 390 + keyboard arrows.
      const themedTabsTheme = ':root{--bg:#f8fafc;--surface:#ffffff;--fg:#0f172a;--border:#cbd5e1;--accent:#1d4ed8;--accent-on:#ffffff;--font-body:system-ui,sans-serif}[data-theme="dark"]{--bg:#0f172a;--surface:#1e293b;--fg:#f1f5f9;--border:#334155;--accent:#60a5fa;--accent-on:#0f172a}';
      const themedTabsCss = 'body{margin:0;background:var(--bg);color:var(--fg);font-family:var(--font-body);padding:24px}.tabs{display:flex;gap:8px;margin-bottom:16px}[role="tab"]{min-height:44px;min-width:88px;padding:10px 16px;border:1px solid var(--border);background:var(--surface);color:var(--fg)}[role="tab"][aria-selected="true"]{background:var(--accent);color:var(--accent-on)}.panel{padding:20px;background:var(--surface);border:1px solid var(--border)}[hidden]{display:none}';
      const themedTabsBody = `<main><div role="tablist" class="tabs"><button role="tab" id="t1" aria-selected="true" aria-controls="p1">Overview</button><button role="tab" id="t2" aria-selected="false" aria-controls="p2">Details</button></div><section id="p1" class="panel"><h1>Overview</h1><p>Primary panel content with readable contrast.</p></section><section id="p2" class="panel" hidden><h2>Details</h2><p>Secondary tab panel content.</p></section></main><script>const tabs=[...document.querySelectorAll('[role=tab]')];const activate=b=>{for(const x of tabs){const on=x===b;x.setAttribute('aria-selected',String(on));document.getElementById(x.getAttribute('aria-controls')).hidden=!on;}};for(const b of tabs){b.onclick=()=>activate(b);b.onkeydown=e=>{const i=tabs.indexOf(b);if(e.key==='ArrowRight'||e.key==='ArrowLeft'){const n=tabs[(i+(e.key==='ArrowRight'?1:-1)+tabs.length)%tabs.length];n.focus();activate(n);}};}</script>`;
      writeFileSync(html, wrap(themedTabsTheme, themedTabsCss, themedTabsBody));
      const goodStates = await runVerify();
      assert.equal(goodStates.status, 0, 'page with valid dark theme and 2 tabs passes: ' + goodStates.stdout);
      assert.equal(goodStates.data.stateCoverage.darkTheme.declared, true);
      assert.equal(goodStates.data.stateCoverage.darkTheme.checked, true);
      assert.equal(goodStates.data.stateCoverage.tabs.total, 2);
      assert.equal(goodStates.data.stateCoverage.tabs.checked, 2);
      assert.equal(goodStates.data.stateCoverage.tabs.keyboard?.passed, true);
      assert.deepEqual(goodStates.data.stateCoverage.tabs.perWidth, [{ width: 1440, total: 2, inactive: 1, checked: 1 }, { width: 390, total: 2, inactive: 1, checked: 1 }]);
      assert.ok(goodStates.data.stateCoverage.tabs.frames.some(f => f.width === 1440 && f.screenshot.endsWith('state-tab-1-1440.png')));
      assert.ok(goodStates.data.stateCoverage.tabs.frames.some(f => f.width === 390 && f.screenshot.endsWith('state-tab-1-390.png')));

      // Long page with tabs + --contract targeting default panel #p1: verifyInProcess scopes tab strips (--strips-near-click)
      // and does not forward --contract into tab-state captures (N1).
      const longTabsCss = themedTabsCss + '.spacer{height:2200px;background:var(--bg)}';
      const longTabsBody = `<main><section class="spacer"><h1>Long document</h1><p>Top section content.</p></section>${themedTabsBody.replace(/^<main>|<\/main>$/g, '')}<section class="spacer"><p>Footer section content.</p></section></main>`;
      writeFileSync(html, wrap(themedTabsTheme, longTabsCss, longTabsBody));
      const tabContract = join(work, 'tab-contract.json');
      writeFileSync(tabContract, JSON.stringify({ version: 1, checks: [{ selector: '#p1', textIncludes: 'Primary panel content' }] }));
      const longTabsVerify = await runVerify(['--contract', tabContract]);
      assert.equal(longTabsVerify.status, 0, 'long page with default-panel --contract and tabs passes verifyInProcess: ' + longTabsVerify.stdout);
      const base1440 = longTabsVerify.data.frames.find(f => f.width === 1440);
      const tab1440 = longTabsVerify.data.stateFrames.find(f => f.state === 'tab-1' && f.width === 1440);
      assert.ok(base1440.strips.length >= 4, 'baseline 1440 frame keeps full-page strips');
      assert.equal(tab1440.stripScope, 'click-region', 'tab state frame records stripScope: click-region');
      assert.ok(tab1440.strips.length >= 1 && tab1440.strips.length < base1440.strips.length, `tab strips (${tab1440.strips.length}) are fewer than full-page strips (${base1440.strips.length})`);
      assert.deepEqual(tab1440.uncoveredIntervals, [], 'click-region does not emit false uncoveredIntervals');

      // Bad dark theme contrast fails verify.
      writeFileSync(html, wrap(themedTabsTheme.replace('--fg:#f1f5f9', '--fg:#1e293b'), themedTabsCss, themedTabsBody));
      const badDark = await runVerify();
      assert.equal(badDark.status, 1, 'low contrast in dark theme fails verify');
      assert.ok(badDark.data.diagnostics.some(d => d.code === 'text-contrast' && d.state === 'dark-theme'));

      // Runtime error on 2nd tab fails verify.
      writeFileSync(html, wrap(themedTabsTheme, themedTabsCss, themedTabsBody.replace('document.getElementById(x.getAttribute(\'aria-controls\')).hidden=!on;', 'if(b.id==="t2")throw new Error("tab2 boom");document.getElementById(x.getAttribute("aria-controls")).hidden=!on;')));
      const badTab = await runVerify();
      assert.equal(badTab.status, 1, 'runtime error on 2nd tab fails verify');
      assert.ok(badTab.data.diagnostics.some(d => d.code === 'runtime-error' && d.state === 'tab-1'));

      // Calm restrained light interface passes cleanly (0 errors, 0 reviews, no tabs keyboard tested=false).
      writeFileSync(html, wrap(':root{--bg:#f8f9fa;--surface:#ffffff;--fg:#111827;--muted:#4b5563;--border:#d1d5db;--accent:#1d4ed8;--accent-on:#ffffff;--font-body:system-ui,sans-serif;--text-hero:34px;--text-body:16px}',
        '*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--fg);font-family:var(--font-body);line-height:1.5;padding:32px 20px}main{max-width:760px;margin:0 auto;background:var(--surface);border:1px solid var(--border);padding:32px}h1{font-size:var(--text-hero);margin:0 0 12px}p{font-size:var(--text-body);color:var(--muted);margin:0 0 24px}button{min-height:44px;min-width:140px;padding:12px 20px;background:var(--accent);color:var(--accent-on);border:1px solid var(--accent);font-size:var(--text-body);cursor:pointer}button:hover{background:var(--fg);border-color:var(--fg)}',
        '<main data-craft-id="hero"><h1>Calm Studio Brief</h1><p>Restrained light layout with clear contrast and a single primary action.</p><button type="button">Request proposal</button></main>'));
      const calmVerify = await runVerify();
      assert.equal(calmVerify.status, 0, 'calm restrained UI passes verify cleanly: ' + calmVerify.stdout);
      assert.equal(calmVerify.data.passed, true);
      assert.equal(calmVerify.data.clean, true);
      assert.equal(calmVerify.data.counts.renderErrors, 0);
      assert.equal(calmVerify.data.counts.renderReviews, 0);
      assert.equal(calmVerify.data.stateCoverage.tabs.keyboard.tested, false);
      assert.equal(calmVerify.data.stateCoverage.tabs.keyboard.passed, null);

      // internal-horizontal-scroll at 390px (clean on 1440px, vertical scroll unaffected).
      writeFileSync(html, wrap(':root{--bg:#ffffff;--fg:#111111;--border:#cbd5e1}',
        'body{margin:0;background:var(--bg);color:var(--fg);font-family:sans-serif;padding:16px}.tbl-wrap{overflow-x:auto;max-width:100%;border:1px solid var(--border)}table{min-width:680px;width:100%;border-collapse:collapse}th,td{padding:8px 12px;border-bottom:1px solid var(--border)}.vscroll{height:60px;overflow-y:auto}',
        '<main><h1>Schedule</h1><div class="tbl-wrap"><table><thead><tr><th>Stage</th><th>Metric</th><th>Target</th><th>Notes</th></tr></thead><tbody><tr><td>Build</td><td>120ms</td><td>150ms</td><td>Optimal</td></tr></tbody></table></div><div class="vscroll"><p>Row 1</p><p>Row 2</p><p>Row 3</p><p>Row 4</p></div></main>'));
      const hScrollRes = await runVerify();
      assert.equal(hScrollRes.status, 1, 'internal-horizontal-scroll at 390px triggers needs-review');
      assert.ok(hScrollRes.data.diagnostics.some(d => d.code === 'internal-horizontal-scroll' && d.width === 390));
      assert.ok(!hScrollRes.data.diagnostics.some(d => d.code === 'internal-horizontal-scroll' && d.width === 1440));
      assert.ok(!hScrollRes.data.diagnostics.some(d => d.code === 'internal-horizontal-scroll' && /vscroll/.test(d.selector ?? '')));

      // Missing / one-way ArrowRight/ArrowLeft keyboard navigation on [role="tablist"].
      const oneWayTabHtml = wrap(':root{--bg:#ffffff;--fg:#111111;--border:#cbd5e1;--font-body:sans-serif}',
        'body{margin:0;background:var(--bg);color:var(--fg);font-family:var(--font-body);padding:24px}[role="tablist"]{display:flex;gap:8px}[role="tab"]{min-height:44px;min-width:88px;border:1px solid var(--border);background:transparent}[hidden]{display:none}',
        '<main><div role="tablist"><button role="tab" aria-selected="true" aria-controls="p1" id="t1">Tab 1</button><button role="tab" aria-selected="false" aria-controls="p2" id="t2">Tab 2</button></div><section id="p1" role="tabpanel">Panel 1</section><section id="p2" role="tabpanel" hidden>Panel 2</section></main><script>const ts=[...document.querySelectorAll("[role=tab]")];ts.forEach((b,i)=>{b.onclick=()=>{ts.forEach(x=>x.setAttribute("aria-selected",String(x===b)));};b.onkeydown=e=>{if(e.key==="ArrowRight"){ts[(i+1)%ts.length].focus();ts[(i+1)%ts.length].click();}};});</script>');
      writeFileSync(html, oneWayTabHtml);
      const oneWayRes = await runVerify();
      assert.equal(oneWayRes.status, 1, 'one-way arrow navigation fails tab-keyboard-navigation');
      assert.equal(oneWayRes.data.stateCoverage.tabs.keyboard.passed, false);
      assert.ok(oneWayRes.data.diagnostics.some(d => d.code === 'tab-keyboard-navigation'));
      assert.match(oneWayRes.data.next, /references\/inspection\.md/, 'failed/needs-review verify hints reading references/inspection.md');
      // B1: Execute the exact command printed in verify.mjs's next hint (both --no-guard and guarded via guard.mjs)
      // plus negative path traversal test.
      {
        const hintMatch = oneWayRes.data.next.match(/via:\s*(node\s+.+?read\s+--path\s+references\/inspection\.md)/);
        assert.ok(hintMatch, 'B1: verify.mjs next contains runnable read command');
        const hintCmd = hintMatch[1];
        const hintArgv = words(hintCmd);
        const noGuardHint = spawnSync(process.execPath, [hintArgv[1], '--no-guard', ...hintArgv.slice(2)], { encoding: 'utf8' });
        assert.equal(noGuardHint.status, 0, 'B1: --no-guard hint command exits 0: ' + noGuardHint.stderr);
        assert.ok(noGuardHint.stdout.includes('# Render inspection') && noGuardHint.stdout.includes('--resolutions'), 'B1: --no-guard hint returns references/inspection.md content');
        const guardTmp = join(work, 'b1-guard-tmp');
        const guardData = join(guardTmp, 'craft-guide-guards-' + (process.getuid?.() ?? 'user'));
        mkdirSync(guardTmp, { recursive: true });
        const guardDecision = guard({ session_id: 'b1-hint', cwd: work, tool_name: 'Bash', tool_input: { command: hintCmd } }, { root: skill, data: guardData });
        assert.notEqual(guardDecision.hookSpecificOutput?.permissionDecision, 'deny', 'B1: guard.mjs allows verify.mjs hint command');
        const guardedHint = spawnSync(process.execPath, hintArgv.slice(1), { cwd: work, encoding: 'utf8', env: { ...process.env, TMPDIR: guardTmp } });
        assert.equal(guardedHint.status, 0, 'B1: guarded hint command exits 0: ' + guardedHint.stderr);
        assert.ok(guardedHint.stdout.includes('# Render inspection') && guardedHint.stdout.includes('--resolutions'), 'B1: guarded hint returns references/inspection.md content');
        const travAttempt = spawnSync(process.execPath, [hintArgv[1], '--no-guard', 'read', '--path', 'references/../SKILL.md'], { encoding: 'utf8' });
        assert.equal(travAttempt.status, 2, 'B1: path traversal references/../SKILL.md rejected with exit 2');
      }

      // End-to-end verify: overview-1440.png, --stage sketch (fast, skips tokens/dark/tabs),
      // svg-colors routed to advisories (non-blocking), compositionProfile + whitespaceStats,
      // and non-blocking advisory: planned-chapter-missing when visualContract promised a dark chapter.
      const chapterPlan = {
        visualPath: 'direct',
        reason: 'Editorial page with promised dark chapter',
        tools: {
          generation: { status: 'available', evidence: 'Image generator available in session' },
          viewing: { status: 'available', evidence: 'Browser screenshots' },
        },
        visualContract: {
          source: 'custom-spec',
          palette: 'Warm ivory canvas (#f3f2ec) paired with deep forest dark chapter (.on-dark #12211c) and ink (#111412)',
          tonalPlan: 'Light editorial opener leading into one full-bleed dark chapter (.on-dark #12211c) for contrast',
          typography: 'Instrument Serif / Inter for headings and editorial copy',
        },
        capabilities: Object.fromEntries(capabilities.map(c => [c.id, { choice: 'skip', evidence: 'Unit fixture' }])),
      };
      const chapterExtra = validatePlan(chapterPlan);
      const chapterGuide = curriculum(chapterExtra);
      const chapterState = join(work, 'chapter-state.json');
      writeFileSync(chapterState, JSON.stringify({
        schema: 1, extra: chapterExtra, plan: chapterPlan, phase: 'ready',
        edition: chapterGuide.edition, acknowledged: chapterGuide.pages.length,
      }));
      const runChapterVerify = async (options = []) => {
        let latest = null;
        const origLog = console.log;
        console.log = v => { latest = JSON.parse(v); };
        try {
          const status = await verify([html, '--state', chapterState, '--width', '1440,390', '--wait', '0', ...options]);
          return { status, stdout: JSON.stringify(latest), data: latest };
        } finally {
          console.log = origLog;
        }
      };

      const flatSectionsHtml = wrap(
        `:root{--bg:#f3f2ec;--fg:#111412;--surface:#ffffff;--border:#d6d4cc;--accent:#1d4ed8;--accent-on:#ffffff;--font-body:system-ui,sans-serif;--text-hero:48px;--text-body:16px;--space-4:16px}
         [data-theme="dark"]{--bg:#12211c;--fg:#f1f1ec;--surface:#1b2d27;--border:#2d453d;--accent:#60a5fa;--accent-on:#0f172a}`,
        `*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--fg);font-family:var(--font-body);font-size:var(--text-body)}
         main{padding-bottom:var(--space-4)}section{min-height:520px;padding:48px 140px}section+section{margin-top:180px}
         h1{font-size:var(--text-hero);margin:0 0 12px}
         .tabs{display:flex;gap:16px}[role="tab"]{min-height:44px;min-width:96px;padding:10px 16px;border:1px solid var(--border);background:var(--surface);color:var(--fg)}
         [role="tab"][aria-selected="true"]{background:var(--accent);color:var(--accent-on)}[hidden]{display:none}`,
        `<main>
           <section><h1>Chess Salon</h1><p>Opening prose with clear scale.</p>
             <svg width="48" height="48" viewBox="0 0 48 48" aria-hidden="true"><circle cx="24" cy="24" r="18" fill="#b91c1c"/><rect x="14" y="14" width="20" height="20" fill="#0ea5e9"/></svg>
           </section>
           <section>
             <div role="tablist" class="tabs"><button role="tab" id="ct1" aria-selected="true" aria-controls="cp1">Schedule</button><button role="tab" id="ct2" aria-selected="false" aria-controls="cp2">Archive</button></div>
             <div id="cp1" role="tabpanel"><p>Weekly blitz evenings.</p></div>
             <div id="cp2" role="tabpanel" hidden><p>Past tournament records.</p></div>
           </section>
           <section><h2>Membership</h2><p>Apply in person.</p></section>
         </main>
         <script>const ts=[...document.querySelectorAll('[role=tab]')];const act=b=>{ts.forEach(x=>{const on=x===b;x.setAttribute('aria-selected',String(on));document.getElementById(x.getAttribute('aria-controls')).hidden=!on;});};ts.forEach((b,i)=>{b.onclick=()=>act(b);b.onkeydown=e=>{if(e.key==='ArrowRight'||e.key==='ArrowLeft'){const n=ts[(i+(e.key==='ArrowRight'?1:-1)+ts.length)%ts.length];n.focus();act(n);}};});</script>`
      );
      writeFileSync(html, flatSectionsHtml);

      // (a) --stage sketch: fast, skips tokens/dark/tabs, generates overview-1440.png & compositionProfile with whitespaceStats.
      const tSketch0 = Date.now();
      const sketchRes = await runChapterVerify(['--stage', 'sketch']);
      const sketchMs = Date.now() - tSketch0;
      assert.equal(sketchRes.status, 0, '--stage sketch passes cleanly: ' + sketchRes.stdout);
      assert.equal(sketchRes.data.stage, 'sketch');
      assert.ok(sketchRes.data.overview && existsSync(sketchRes.data.overview), '--stage sketch generates overview-1440.png');
      assert.equal(sketchRes.data.frames[0].overview, sketchRes.data.overview);
      const sketchOvBuf = readFileSync(sketchRes.data.overview);
      assert.equal(sketchOvBuf.subarray(1, 4).toString(), 'PNG');
      assert.ok(sketchOvBuf.readUInt32BE(16) <= 1440 && sketchOvBuf.readUInt32BE(20) > 0);
      assert.ok(!sketchRes.data.checks.some(c => c.name === 'tokens' || c.name === 'tokens-dark' || c.name === 'inspect-dark' || c.name.startsWith('inspect-tab-')), '--stage sketch skips tokens, dark theme and tab clicks');
      assert.ok(sketchRes.data.compositionProfile?.whitespaceStats?.maxVerticalGapPx >= 140, 'sketch compositionProfile reports whitespaceStats');
      assert.equal(sketchRes.data.compositionProfile.images.generationTool, 'available');
      assert.match(sketchRes.data.compositionProfile.declaredFonts ?? '', /Instrument Serif/);
      assert.match(sketchRes.data.next, /overview-1440\.png/, 'sketch next reminds to review overview-1440.png');
      assert.ok(sketchMs < 15000, `sketch completed promptly (${sketchMs}ms)`);

      // (b) --stage full: overview-1440.png, svg-colors -> advisory (non-blocking), planned-chapter-missing -> advisory (non-blocking).
      const fullChapterRes = await runChapterVerify();
      assert.equal(fullChapterRes.status, 0, 'full verify with svg-colors and planned-chapter-missing passes (both advisory): ' + fullChapterRes.stdout);
      assert.equal(fullChapterRes.data.passed, true);
      assert.equal(fullChapterRes.data.counts.tokenWarnings, 0, 'svg-colors is not counted in blocking tokenWarnings');
      assert.ok(fullChapterRes.data.advisories.some(a => a.code === 'svg-colors' && a.severity === 'advisory'), 'svg-colors routed to advisories[]');
      assert.ok(fullChapterRes.data.advisories.some(a => a.code === 'planned-chapter-missing' && a.severity === 'advisory'), 'planned-chapter-missing emitted as non-blocking advisory');
      assert.ok(fullChapterRes.data.overview && existsSync(fullChapterRes.data.overview), 'full verify generates overview-1440.png');
      assert.equal(fullChapterRes.data.frames[0].overview, fullChapterRes.data.overview);
      assert.ok(typeof fullChapterRes.data.compositionSummary === 'string' && fullChapterRes.data.compositionSummary.includes('1440×'));

      // (c) Adding the promised .on-dark chapter clears planned-chapter-missing AND passes tokens + tokens-dark cleanly.
      const withDarkChapterHtml = flatSectionsHtml
        .replace('[data-theme="dark"]{--bg:#12211c;--fg:#f1f1ec;--surface:#1b2d27;--border:#2d453d;--accent:#60a5fa;--accent-on:#0f172a}',
          '[data-theme="dark"]{--bg:#12211c;--fg:#f1f1ec;--surface:#1b2d27;--border:#2d453d;--accent:#60a5fa;--accent-on:#0f172a}\n.on-dark{--bg:#12211c;--fg:#f1f1ec;--surface:#1b2d27;--border:#2d453d}')
        .replace('h1{font-size:var(--text-hero);margin:0 0 12px}', 'h1{font-size:var(--text-hero);margin:0 0 12px}.on-dark{background:var(--bg);color:var(--fg)}')
        .replace('<section><h2>Membership</h2>', '<section class="on-dark"><h2>Membership</h2>');
      writeFileSync(html, withDarkChapterHtml);
      const fulfilledChapterRes = await runChapterVerify();
      assert.equal(fulfilledChapterRes.status, 0, 'page with fulfilled .on-dark chapter + [data-theme=dark] passes full verify: ' + fulfilledChapterRes.stdout);
      assert.ok(!fulfilledChapterRes.data.advisories.some(a => a.code === 'planned-chapter-missing'), 'planned-chapter-missing clears once contrasting chapter is present');

      // C1: .chapter-paper / paper spread / Russian бумажная глава recognition in checkPlannedChapterDrift.
      {
        const makePaperState = (name, tonalPlan, palette = 'Deep nocturnal slate (#12211c) canvas with ivory ink (#f1f1ec) and brass accent (#c49a45)') => {
          const p = {
            ...chapterPlan,
            visualContract: {
              source: 'custom-spec',
              palette,
              tonalPlan,
              typography: 'Instrument Serif / Inter for headings and editorial copy',
            },
          };
          const ex = validatePlan(p);
          const g = curriculum(ex);
          const st = join(work, `${name}-state.json`);
          writeFileSync(st, JSON.stringify({ schema: 1, extra: ex, plan: p, phase: 'ready', edition: g.edition, acknowledged: g.pages.length }));
          return st;
        };
        const runWithState = async (st, extraOpts = []) => {
          let latest = null;
          const origLog = console.log;
          console.log = v => { latest = JSON.parse(v); };
          try {
            const status = await verify([html, '--state', st, '--width', '1440', '--wait', '0', '--stage', 'sketch', ...extraOpts]);
            return { status, data: latest };
          } finally {
            console.log = origLog;
          }
        };
        const flatDarkHtml = wrap(
          ':root{--bg:#12211c;--fg:#f1f1ec;--font-body:system-ui,sans-serif;--text-hero:48px;--text-body:16px}',
          '*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--fg);font-family:var(--font-body);font-size:var(--text-body)}section{min-height:420px;padding:48px 120px}h1{font-size:var(--text-hero);margin:0 0 12px}',
          '<main><section><h1>Nocturnal Salon</h1><p>First dark act.</p></section><section><h2>Manifesto</h2><p>Second dark act missing paper spread.</p></section></main>'
        );
        writeFileSync(html, flatDarkHtml);
        const paperStateEn = makePaperState('paper-en', 'Dark nocturnal ground with one .chapter-paper spread for the manifesto');
        const paperMissEn = await runWithState(paperStateEn);
        assert.equal(paperMissEn.status, 0);
        assert.ok(paperMissEn.data.advisories.some(a => a.code === 'planned-chapter-missing'), 'C1: .chapter-paper promise emits planned-chapter-missing when flat');
        const paperStateRu = makePaperState('paper-ru', 'Тёмная основа и одна бумажная глава для каталога');
        const paperMissRu = await runWithState(paperStateRu);
        assert.equal(paperMissRu.status, 0);
        assert.ok(paperMissRu.data.advisories.some(a => a.code === 'planned-chapter-missing'), 'C1: Russian бумажная глава promise emits planned-chapter-missing when flat');
        const paperNegState = makePaperState('paper-neg', 'Dark nocturnal ground without .chapter-paper or paper spread');
        const paperNegRes = await runWithState(paperNegState);
        assert.equal(paperNegRes.status, 0);
        assert.ok(!paperNegRes.data.advisories.some(a => a.code === 'planned-chapter-missing'), 'C1: explicit negation without .chapter-paper does not emit planned-chapter-missing');
        writeFileSync(html, flatDarkHtml.replace('h1{font-size:var(--text-hero);margin:0 0 12px}', 'h1{font-size:var(--text-hero);margin:0 0 12px}.chapter-paper{background:#f3f2ec;color:#111412}').replace('<section><h2>Manifesto</h2>', '<section class="chapter-paper"><h2>Manifesto</h2>'));
        const paperFulfilled = await runWithState(paperStateEn);
        assert.equal(paperFulfilled.status, 0);
        assert.ok(!paperFulfilled.data.advisories.some(a => a.code === 'planned-chapter-missing'), 'C1: fulfilled .chapter-paper section clears planned-chapter-missing');
      }

      // v17.4 P1: overview-390.png + compositionProfile.mobile.viewportRatio + tall mobile scroll hint (non-blocking).
      {
        const tallMobileHtml = wrap(
          ':root{--bg:#f8f9fa;--fg:#111827;--surface:#ffffff;--border:#cbd5e1;--font-body:system-ui,sans-serif;--text-hero:48px;--text-body:16px}',
          '*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--fg);font-family:var(--font-body);font-size:var(--text-body)}section{min-height:920px;padding:32px;border-bottom:1px solid var(--border);background:var(--surface)}h1{font-size:var(--text-hero);margin:0 0 12px}',
          `<main>${Array.from({ length: 7 }, (_, i) => `<section>${i === 0 ? '<h1>Long Editorial</h1>' : `<h2>Act ${i + 1}</h2>`}<p>Act ${i + 1} copy with clear contrast.</p></section>`).join('')}</main>`
        );
        writeFileSync(html, tallMobileHtml);
        const tallMobVerify = await runVerify();
        assert.equal(tallMobVerify.status, 0, 'tall mobile page passes without blocking review from >6.5x hint: ' + tallMobVerify.stdout);
        assert.equal(tallMobVerify.data.passed, true);
        assert.ok(tallMobVerify.data.overview && existsSync(tallMobVerify.data.overview), 'desktop overview-1440.png exists');
        assert.ok(tallMobVerify.data.overviewMobile && existsSync(tallMobVerify.data.overviewMobile), 'mobile overview-390.png exists');
        assert.equal(tallMobVerify.data.overviews?.desktop, tallMobVerify.data.overview);
        assert.equal(tallMobVerify.data.overviews?.mobile, tallMobVerify.data.overviewMobile);
        assert.equal(tallMobVerify.data.frames.find(f => f.width === 390)?.overview, tallMobVerify.data.overviewMobile);
        const mobOvBytes = readFileSync(tallMobVerify.data.overviewMobile);
        assert.equal(mobOvBytes.subarray(1, 4).toString(), 'PNG', 'overview-390.png is a valid PNG');
        assert.ok(mobOvBytes.readUInt32BE(16) <= 1440 && mobOvBytes.readUInt32BE(20) > 0, 'overview-390.png fits <= 1440px wide');
        const mobProf = tallMobVerify.data.compositionProfile?.mobile;
        assert.ok(mobProf && mobProf.width === 390 && mobProf.documentHeight > 5600 && mobProf.viewportRatio > 6.5, `compositionProfile.mobile populated (${JSON.stringify(mobProf)})`);
        assert.match(tallMobVerify.data.compositionSummary ?? '', /mobile 390×\d+px \(\d+(?:\.\d+)?x vh\)/, 'compositionSummary includes mobile dimensions and vh ratio');
        assert.match(tallMobVerify.data.compositionSummary ?? '', /> 6\.5x vh/, 'compositionSummary includes soft hint when mobile viewportRatio > 6.5');
      }

      // v17.4 P1: stdout grouping collapses 32 identical small-target findings in one data-craft-id
      // while keeping a separate colophon finding visible in stdout AND preserving all raw items in summary.json.
      {
        const boardBtns = Array.from({ length: 32 }, (_, i) => `<button id="sq-${i + 1}" class="sq-btn" type="button">${i + 1}</button>`).join('');
        const groupedHtml = wrap(
          ':root{--bg:#ffffff;--fg:#111111;--faint:#e5e5e5;--border:#cbd5e1;--font-body:system-ui,sans-serif;--text-xs:12px}',
          '*{box-sizing:border-box}body{margin:0;padding:16px;background:var(--bg);color:var(--fg);font-family:var(--font-body)}.board{display:grid;grid-template-columns:repeat(8,28px);gap:4px}.sq-btn{width:24px;height:24px;padding:0;border:1px solid var(--border);background:var(--bg);color:var(--fg);font-size:var(--text-xs)}#colophon-note{color:var(--faint);margin-top:24px}',
          `<main><h1>Board</h1><div class="board" data-craft-id="board">${boardBtns}</div><footer data-craft-id="colophon"><p id="colophon-note">Colophon low contrast</p></footer></main>`
        );
        writeFileSync(html, groupedHtml);
        let rawStdout = '';
        const origLog = console.log;
        console.log = v => { rawStdout = v; };
        let grpStatus;
        try {
          grpStatus = await verify([html, '--state', state, '--width', '390', '--wait', '0']);
        } finally {
          console.log = origLog;
        }
        assert.equal(grpStatus, 1, 'board + colophon defects fail verify with needs-review');
        const grpData = JSON.parse(rawStdout);
        assert.equal(grpData.status, 'needs-review');
        assert.ok(Buffer.byteLength(rawStdout, 'utf8') < 16000, `grouped stdout stays compact (got ${Buffer.byteLength(rawStdout, 'utf8')} bytes)`);
        const boardRevGroup = grpData.unresolvedReviews.find(r => r.code === 'small-target' && r.craftId === 'board');
        assert.ok(boardRevGroup, 'stdout unresolvedReviews contains grouped small-target for board');
        assert.equal(boardRevGroup.count, 32, 'stdout unresolvedReviews groups all 32 small-target findings');
        assert.deepEqual(boardRevGroup.groupedSelectors, ['#sq-1', '#sq-2', '...'], 'groupedSelectors lists first, second, and ellipsis');
        assert.ok(grpData.unresolvedReviews.some(r => r.code === 'text-contrast' && r.craftId === 'colophon'), 'colophon finding stays visible in stdout unresolvedReviews');
        const boardDiagGroup = grpData.diagnostics.find(d => d.code === 'small-target' && d.craftId === 'board');
        assert.equal(boardDiagGroup?.count, 32, 'stdout diagnostics groups all 32 small-target findings');
        assert.ok(grpData.diagnostics.some(d => d.code === 'text-contrast' && d.craftId === 'colophon'), 'colophon finding stays visible in stdout diagnostics');
        const diskSummary = JSON.parse(readFileSync(grpData.report, 'utf8'));
        assert.equal(diskSummary.unresolvedReviews.filter(r => r.code === 'small-target' && r.craftId === 'board').length, 32, 'summary.json on disk preserves all 32 raw unresolvedReviews');
        assert.equal(diskSummary.diagnostics.filter(d => d.code === 'small-target' && d.craftId === 'board').length, 32, 'summary.json on disk preserves all 32 raw diagnostics');
      }

      // v17.4 P1: verify.mjs --only tokens runs tokens + tokens-dark without inspect/PNGs and exits cleanly.
      {
        const darkOkHtml = wrap(
          ':root{--bg:#f8fafc;--fg:#0f172a;--accent:#1d4ed8;--font-body:system-ui,sans-serif}[data-theme="dark"]{--bg:#0f172a;--fg:#f1f5f9;--accent:#60a5fa}',
          'body{margin:0;background:var(--bg);color:var(--fg);font-family:var(--font-body);padding:24px}a{color:var(--accent)}',
          '<main><h1>Token fast pass</h1><a href="#x">Link</a></main>'
        );
        writeFileSync(html, darkOkHtml);
        const tokOnlyRes = await runVerify(['--only', 'tokens']);
        assert.equal(tokOnlyRes.status, 0, '--only tokens passes on clean dual-theme page: ' + tokOnlyRes.stdout);
        assert.equal(tokOnlyRes.data.stage, 'tokens-only');
        assert.equal(tokOnlyRes.data.passed, true);
        assert.equal(tokOnlyRes.data.frames.length, 0, '--only tokens captures 0 render frames');
        assert.deepEqual(tokOnlyRes.data.checks.map(c => c.name), ['tokens', 'tokens-dark'], '--only tokens runs tokens + tokens-dark only');
        assert.equal(tokOnlyRes.data.next, 'Token-only check passed; run full verify.mjs (--width 1440,390 --full) and view final PNGs before delivery.');
        assert.match(tokOnlyRes.data.report, /index-tokens--[^/]+\/summary\.json$/, '--only tokens uses index-tokens-- dir prefix');

        const darkBrokenHtml = darkOkHtml.replace('a{color:var(--accent)}', 'a{color:var(--accent)}[data-theme="dark"] a{color:var(--fg)}');
        writeFileSync(html, darkBrokenHtml);
        const tokOnlyFail = await runVerify(['--only', 'tokens']);
        assert.equal(tokOnlyFail.status, 1, '--only tokens catches dark-theme mutation-no-effect');
        assert.equal(tokOnlyFail.data.passed, false);
        assert.ok(tokOnlyFail.data.diagnostics.some(d => d.check === 'tokens-dark' && d.code === 'mutation-no-effect'));
      }

      // v17.5: tab-layout-shift catches stretched/jumping paired stages (with & without data-craft-id),
      // catches shifting [role="tablist"], ignores elements strictly below in flow, passes cleanly when fixed,
      // and accepts a valid --resolutions entry.
      {
        const tabShiftBase = (spreadAlign, boardJustify, includeBoardCraftId = true, tablistBelow = false) => wrap(
          ':root{--bg:#f5f2ea;--fg:#111412;--surface:#ffffff;--surface-2:#ece7dc;--border:#cfc8ba;--accent:#1f4f38;--accent-on:#ffffff;--font-body:system-ui,sans-serif;--text-hero:44px;--text-body:16px;--space-4:16px;--space-6:24px}',
          `*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--fg);font-family:var(--font-body);font-size:var(--text-body)}
           main{padding:32px;max-width:1200px;margin:0 auto}h1{font-size:var(--text-hero);margin:0 0 16px}
           .spread{display:grid;grid-template-columns:360px 1fr;gap:var(--space-6);align-items:${spreadAlign}}
           @media (max-width:768px){.spread{grid-template-columns:1fr}}
           .board{background:var(--surface);border:1px solid var(--border);padding:var(--space-4);display:flex;flex-direction:column;justify-content:${boardJustify};gap:var(--space-4)}
           .board-square{height:240px;background:var(--surface-2);border:1px solid var(--border)}
           .sheet{background:var(--surface);border:1px solid var(--border);padding:var(--space-4);display:flex;flex-direction:column;gap:var(--space-4)}
           .tabs{display:flex;gap:8px}[role="tab"]{min-height:44px;min-width:96px;padding:8px 16px;border:1px solid var(--border);background:var(--surface-2);color:var(--fg)}
           [role="tab"][aria-selected="true"]{background:var(--accent);color:var(--accent-on);border-color:var(--accent)}
           .panel-tall{min-height:360px}.panel-short{min-height:140px}[hidden]{display:none !important}
           footer{margin-top:48px;padding:24px;border-top:1px solid var(--border)}`,
          `<main>
             <section data-craft-id="hero-top"><h1>Endgame Study</h1><p>Interactive study layout stability probe.</p></section>
             <section class="spread" data-craft-id="study-spread">
               <div class="board"${includeBoardCraftId ? ' data-craft-id="study-board"' : ''}><div class="board-square">Board</div><p>White to move</p></div>
               <div class="sheet" data-craft-id="study-sheet">
                 ${tablistBelow ? '' : '<div role="tablist" class="tabs" data-craft-id="study-tabs"><button type="button" role="tab" id="ts-a" aria-selected="true" aria-controls="tp-a">Main Line</button><button type="button" role="tab" id="ts-b" aria-selected="false" aria-controls="tp-b">Capture Line</button></div>'}
                 <div id="tp-a" role="tabpanel" class="panel-tall"><p>Main line moves spanning six pairs with extended commentary.</p></div>
                 <div id="tp-b" role="tabpanel" class="panel-short" hidden><p>Short capture line.</p></div>
                 ${tablistBelow ? '<div role="tablist" class="tabs" data-craft-id="study-tabs"><button type="button" role="tab" id="ts-a" aria-selected="true" aria-controls="tp-a">Main Line</button><button type="button" role="tab" id="ts-b" aria-selected="false" aria-controls="tp-b">Capture Line</button></div>' : ''}
               </div>
             </section>
             <footer data-craft-id="below-footer"><p>Closing colophon strictly below the tab section.</p></footer>
           </main>
           <script>
             const ts=[...document.querySelectorAll('[role=tab]')];
             const act=b=>{ts.forEach(x=>{const on=x===b;x.setAttribute('aria-selected',String(on));document.getElementById(x.getAttribute('aria-controls')).hidden=!on;});};
             ts.forEach((b,i)=>{b.onclick=()=>act(b);b.onkeydown=e=>{if(e.key==='ArrowRight'||e.key==='ArrowLeft'){const n=ts[(i+(e.key==='ArrowRight'?1:-1)+ts.length)%ts.length];n.focus();act(n);}};});
           </script>`
        );

        // (a) Stretched paired board jumps/shrinks on desktop when switching tabs -> blocked as needs-review (tab-layout-shift), footer below NOT flagged.
        writeFileSync(html, tabShiftBase('stretch', 'space-between', true, false));
        const shiftFail = await runVerify();
        assert.equal(shiftFail.status, 1, 'stretched paired board triggers tab-layout-shift: ' + shiftFail.stdout);
        assert.equal(shiftFail.data.status, 'needs-review');
        assert.equal(shiftFail.data.passed, false);
        assert.ok(shiftFail.data.unresolvedReviews.some(r => r.code === 'tab-layout-shift' && r.width === 1440 && r.state === 'tab-1' && r.craftId === 'study-board'), 'catches paired study-board height shift on 1440');
        assert.ok(!shiftFail.data.unresolvedReviews.some(r => r.code === 'tab-layout-shift' && r.craftId === 'below-footer'), 'does not falsely flag footer strictly below tab section');
        assert.ok(!shiftFail.data.unresolvedReviews.some(r => r.code === 'tab-layout-shift' && r.width === 390), 'stacked 390px layout with unchanged top board has no false positive');

        // (a2) Valid --resolutions accepts tab-layout-shift cleanly.
        const shiftItem = shiftFail.data.unresolvedReviews.find(r => r.code === 'tab-layout-shift');
        const shiftResPath = join(work, 'tab-shift-resolutions.json');
        writeFileSync(shiftResPath, JSON.stringify({
          version: 1,
          sourceSha256: shiftFail.data.sourceSha256,
          items: [{
            code: 'tab-layout-shift',
            width: 1440,
            state: 'tab-1',
            selector: shiftItem.selector,
            resolution: 'source-exception',
            rationale: 'Intentional synchronized height test waiver for regression coverage.',
            evidence: 'Verified in test fixture state-tab-1-1440.png.',
          }],
        }));
        const shiftWaived = await runVerify(['--resolutions', shiftResPath]);
        assert.equal(shiftWaived.status, 0, 'valid --resolutions accepts tab-layout-shift: ' + shiftWaived.stdout);
        assert.ok(shiftWaived.data.acceptedReviews.some(r => r.code === 'tab-layout-shift' && r.width === 1440 && r.state === 'tab-1'));

        // (b) Paired sibling WITHOUT data-craft-id is still caught via flex/grid sibling detection.
        writeFileSync(html, tabShiftBase('stretch', 'space-between', false, false));
        const noIdShift = await runVerify();
        assert.equal(noIdShift.status, 1, 'paired sibling without data-craft-id still triggers tab-layout-shift');
        assert.ok(noIdShift.data.unresolvedReviews.some(r => r.code === 'tab-layout-shift' && r.width === 1440 && r.state === 'tab-1'), 'catches paired sibling without data-craft-id');

        // (c) Fixed with align-items: start + justify-content: flex-start -> passes cleanly on both 1440 and 390 even though footer below shifts.
        writeFileSync(html, tabShiftBase('start', 'flex-start', true, false));
        const shiftFixed = await runVerify();
        assert.equal(shiftFixed.status, 0, 'align-items: start clears tab-layout-shift on both widths: ' + shiftFixed.stdout);
        assert.equal(shiftFixed.data.passed, true);
        assert.equal(shiftFixed.data.counts.unresolvedReviews, 0);

        // (d) Shifting [role="tablist"] itself (placed below resizing panel) -> caught as tab-layout-shift on tablist.
        writeFileSync(html, tabShiftBase('start', 'flex-start', true, true));
        const tablistJump = await runVerify();
        assert.equal(tablistJump.status, 1, 'jumping [role="tablist"] triggers tab-layout-shift: ' + tablistJump.stdout);
        assert.ok(tablistJump.data.unresolvedReviews.some(r => r.code === 'tab-layout-shift' && r.craftId === 'study-tabs'), 'catches jumping tablist');
      }
    } finally {
      await sharedBrowser.close();
    }
  }

  // v17.4 P1 (non-browser): --only tokens rejects --stage sketch (exit 2) and .craft-verification/ auto-rotation + --keep-history.
  {
    const badOnlyCli = spawnSync(process.execPath, [join(skill, 'scripts/verify.mjs'), mockHtml, '--state', state, '--only', 'tokens', '--stage', 'sketch'], { encoding: 'utf8' });
    assert.equal(badOnlyCli.status, 2, '--only tokens + --stage sketch exits 2');
    assert.match(badOnlyCli.stderr, /cannot be combined with --stage/i);

    const rotDir = join(work, 'rotation-test');
    mkdirSync(rotDir, { recursive: true });
    const rotState = join(rotDir, '.craft-guide.json');
    writeFileSync(rotState, readFileSync(state, 'utf8'));
    const rotIndex = join(rotDir, 'index.html');
    const rotOther = join(rotDir, 'other.html');
    writeFileSync(rotIndex, wrap(theme, styles, '<main><h1>Index</h1></main>'));
    writeFileSync(rotOther, wrap(theme, styles, '<main><h1>Other</h1></main>'));
    const rotRun = (targetFile, extraArgs) => {
      let out = null;
      const origLog = console.log;
      console.log = v => { out = JSON.parse(v); };
      try {
        const mockRunner = (_cmd, args) => {
          const rawSource = args[0].endsWith('/tokens.mjs') ? args[2] : args[1];
          const src = rawSource.replace(/[?#].*$/, '');
          const widths = args[args.indexOf('--width') + 1].split(',').map(Number);
          const srcHash = sha(readFileSync(src));
          if (args[0].endsWith('/tokens.mjs')) {
            return { status: 0, stdout: JSON.stringify({ schemaVersion: 1, source: src, sourceSha256: srcHash, widths, browserAvailable: true, findings: [] }) };
          }
          const output = args[args.indexOf('--out') + 1];
          for (const w of widths) {
            const png = widths.length > 1 ? output.replace('.png', '-' + w + '.png') : output;
            const bytes = Buffer.from(`rot-png-${w}`);
            writeFileSync(png, bytes);
            writeFileSync(png.replace('.png', '.json'), JSON.stringify({
              schemaVersion: 1, sourceSha256: srcHash,
              viewport: { width: w, height: w < 600 ? 844 : 900 },
              capture: { width: w, height: w < 600 ? 844 : 900, documentHeight: w < 600 ? 844 : 900, fullDocument: true, limited: false },
              screenshot: png, strips: [], screenshotSha256: sha(bytes),
              discoveredStates: { hasDarkTheme: false, tabs: [] }, findings: [],
            }));
          }
          return { status: 0, stdout: 'captured' };
        };
        const status = verify([targetFile, '--state', rotState, '--width', '1440', ...extraArgs], mockRunner);
        return { status, data: out };
      } finally {
        console.log = origLog;
      }
    };

    const verifyDir = join(rotDir, '.craft-verification');
    assert.equal(rotRun(rotIndex, ['--stage', 'sketch']).status, 0);
    assert.equal(rotRun(rotIndex, ['--only', 'tokens']).status, 0);
    assert.equal(rotRun(rotOther, []).status, 0);
    const full1 = rotRun(rotIndex, []);
    assert.equal(full1.status, 0);
    const full2 = rotRun(rotIndex, []);
    assert.equal(full2.status, 0);

    const afterTwoFull = readdirSync(verifyDir);
    assert.equal(afterTwoFull.filter(n => n.startsWith('index--')).length, 1, `2 consecutive full runs keep only 1 index--* dir (got ${JSON.stringify(afterTwoFull)})`);
    assert.equal(afterTwoFull.filter(n => n.startsWith('index-sketch--')).length, 1, 'index-sketch--* preserved by full auto-rotation');
    assert.equal(afterTwoFull.filter(n => n.startsWith('index-tokens--')).length, 1, 'index-tokens--* preserved by full auto-rotation');
    assert.equal(afterTwoFull.filter(n => n.startsWith('other--')).length, 1, 'other--* preserved by full auto-rotation');
    assert.ok(!existsSync(dirname(full1.data.report)), 'older index--* directory removed');
    assert.ok(existsSync(dirname(full2.data.report)), 'latest index--* directory kept');

    const fullKeep = rotRun(rotIndex, ['--keep-history']);
    assert.equal(fullKeep.status, 0);
    const afterKeep = readdirSync(verifyDir);
    assert.equal(afterKeep.filter(n => n.startsWith('index--')).length, 2, `--keep-history retains both index--* dirs (got ${JSON.stringify(afterKeep)})`);
    assert.match(fullKeep.data.repeatCommand, /--keep-history/, 'repeatCommand retains --keep-history');
  }

  // v17.5 (non-browser): detectTabLayoutShifts edge cases + verifyWithRunner parity.
  {
    const baseMock = {
      regionRects: {
        scroll: { x: 0, y: 0 },
        tablists: [
          { selector: '#tl-1', craftId: 'tabs-1', x: 500, y: 400, width: 400, height: 48, fixedOrSticky: false, tabSelectors: ['#t1', '#t2'], panelIds: ['p1', 'p2'] },
          { selector: '#tl-2', craftId: 'tabs-2', x: 100, y: 1200, width: 400, height: 48, fixedOrSticky: false, tabSelectors: ['#t3', '#t4'], panelIds: ['p3', 'p4'] },
        ],
        tabpanels: [
          { id: 'p1', selector: '#p1', craftId: null, x: 500, y: 460, width: 400, height: 300 },
        ],
        anchors: [
          { selector: '#sticky-hdr', craftId: 'site-header', x: 0, y: 0, width: 1440, height: 64, fixedOrSticky: true, isTabList: false, isTabPanel: false, insideTabPanel: false, containsTabList: false, containsTabPanel: false, pairedWithTablists: [] },
          { selector: '#board-col', craftId: 'study-board', x: 60, y: 400, width: 412, height: 360, fixedOrSticky: false, isTabList: false, isTabPanel: false, insideTabPanel: false, containsTabList: false, containsTabPanel: false, pairedWithTablists: ['#tl-1'] },
          { selector: '#footer-below', craftId: 'site-footer', x: 0, y: 900, width: 1440, height: 180, fixedOrSticky: false, isTabList: false, isTabPanel: false, insideTabPanel: false, containsTabList: false, containsTabPanel: false, pairedWithTablists: [] },
        ],
      },
    };
    const afterMock = {
      regionRects: {
        scroll: { x: 0, y: 320 },
        tablists: [
          { selector: '#tl-1', craftId: 'tabs-1', x: 500, y: 400, width: 400, height: 48, fixedOrSticky: false, tabSelectors: ['#t1', '#t2'], panelIds: ['p1', 'p2'] },
          { selector: '#tl-2', craftId: 'tabs-2', x: 100, y: 1120, width: 400, height: 48, fixedOrSticky: false, tabSelectors: ['#t3', '#t4'], panelIds: ['p3', 'p4'] },
        ],
        tabpanels: [
          { id: 'p2', selector: '#p2', craftId: null, x: 500, y: 460, width: 400, height: 220 },
        ],
        anchors: [
          { selector: '#sticky-hdr', craftId: 'site-header', x: 0, y: 320, width: 1440, height: 64, fixedOrSticky: true, isTabList: false, isTabPanel: false, insideTabPanel: false, containsTabList: false, containsTabPanel: false, pairedWithTablists: [] },
          { selector: '#board-col', craftId: 'study-board', x: 60, y: 400, width: 412, height: 280, fixedOrSticky: false, isTabList: false, isTabPanel: false, insideTabPanel: false, containsTabList: false, containsTabPanel: false, pairedWithTablists: ['#tl-1'] },
          { selector: '#footer-below', craftId: 'site-footer', x: 0, y: 820, width: 1440, height: 180, fixedOrSticky: false, isTabList: false, isTabPanel: false, insideTabPanel: false, containsTabList: false, containsTabPanel: false, pairedWithTablists: [] },
        ],
      },
    };
    const directShifts = detectTabLayoutShifts(baseMock, afterMock, { tabSelector: '#t2', stateLabel: 'tab-1', width: 1440 });
    assert.equal(directShifts.length, 1, `only paired board flagged (got ${JSON.stringify(directShifts)})`);
    assert.equal(directShifts[0].craftId, 'study-board');
    assert.equal(directShifts[0].evidence.dHeight, -80);

    // Verify verifyWithRunner parity on injected mock runner.
    let runnerOut = null;
    const origLog = console.log;
    console.log = v => { runnerOut = JSON.parse(v); };
    let runnerExit;
    try {
      const shiftRunner = (_cmd, args) => {
        const rawSource = args[0].endsWith('/tokens.mjs') ? args[2] : args[1];
        const src = rawSource.replace(/[?#].*$/, '');
        const widths = args[args.indexOf('--width') + 1].split(',').map(Number);
        const srcHash = sha(readFileSync(src));
        if (args[0].endsWith('/tokens.mjs')) {
          return { status: 0, stdout: JSON.stringify({ schemaVersion: 1, source: src, sourceSha256: srcHash, widths, browserAvailable: true, findings: [] }) };
        }
        const output = args[args.indexOf('--out') + 1];
        const isClick = args.includes('--click');
        for (const w of widths) {
          const png = widths.length > 1 ? output.replace('.png', '-' + w + '.png') : output;
          const bytes = Buffer.from(`shift-mock-${w}-${isClick}`);
          writeFileSync(png, bytes);
          writeFileSync(png.replace('.png', '.json'), JSON.stringify({
            schemaVersion: 1, sourceSha256: srcHash,
            viewport: { width: w, height: 900 },
            capture: { width: w, height: 900, documentHeight: isClick ? 1200 : 1280, fullDocument: true, limited: false },
            screenshot: png, strips: [], screenshotSha256: sha(bytes),
            discoveredStates: {
              hasDarkTheme: false,
              tabs: [
                { index: 0, text: 'Tab 1', selector: '#t1', selected: !isClick, visible: true },
                { index: 1, text: 'Tab 2', selector: '#t2', selected: isClick, visible: true },
              ],
            },
            regionRects: (isClick ? afterMock : baseMock).regionRects,
            findings: [],
          }));
        }
        return { status: 0, stdout: 'captured' };
      };
      runnerExit = verify([mockHtml, '--state', state, '--width', '1440'], shiftRunner);
    } finally {
      console.log = origLog;
    }
    assert.equal(runnerExit, 1, 'verifyWithRunner catches tab-layout-shift with exit 1');
    assert.equal(runnerOut.status, 'needs-review');
    assert.ok(runnerOut.unresolvedReviews.some(r => r.code === 'tab-layout-shift' && r.craftId === 'study-board' && r.state === 'tab-1'));
  }

  // Non-browser: validatePlan rejects tools.*.status='unavailable' when evidence only says "not needed" / "не нужна".
  for (const badEv of ['не нужна', 'не требуется', 'MCP не нужна', 'browser not needed', 'not needed', 'unnecessary']) {
    assert.throws(() => validatePlan({
      visualPath: 'direct', reason: 'Direct HTML build',
      tools: { generation: { status: 'unavailable', evidence: badEv }, viewing: { status: 'available', evidence: 'Browser screenshots' } },
      visualContract: { source: 'project-brand', brandSource: 'brand.css' },
      use: ['inspection'],
    }), /cannot be "unavailable"/i, `rejects unavailable with "${badEv}"`);
  }
  assert.doesNotThrow(() => validatePlan({
    visualPath: 'direct', reason: 'Direct HTML build',
    tools: { generation: { status: 'unavailable', evidence: 'Image generation MCP tool not available in environment' }, viewing: { status: 'available', evidence: 'Browser screenshots' } },
    visualContract: { source: 'project-brand', brandSource: 'brand.css' },
    use: ['inspection'],
  }), 'accepts unavailable with factual absence evidence');
  console.log('Review regression checks passed' + (process.env.CI ? ' (browser cases skipped in CI)' : ''));
} finally { rmSync(work, { recursive: true, force: true }); }
