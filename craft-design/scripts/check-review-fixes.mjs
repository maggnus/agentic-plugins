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
import { inspectHtml, runTokensCheck, exportTokens, importTokens, computeVisualDigest } from '../skills/craft-design/scripts/tokens.mjs';
import { capabilities, validatePlan, curriculum } from '../skills/craft-design/scripts/craft-guide.mjs';
import { findBrowser, launchBrowser, collectLocalAssets, resolveLocalAssetPath } from '../skills/craft-design/scripts/cdp.mjs';
import { parseShotArgs, runShot } from '../skills/craft-design/scripts/shot.mjs';
import { verify, detectTabLayoutShifts, computeFlaggedStrips, fitStdoutPayload, VERIFY_STDOUT_BUDGET_BYTES } from '../skills/craft-design/scripts/verify.mjs';
import { assertSafeUrl, fetchSafe, isBlockedIp, isFakeIp, isFakeIpV4, TRUSTED_MEDIA_HOSTS, validateOpenverseId, importImage, sanitizeImageStem, MAX_IMAGE_BYTES } from '../skills/craft-design/scripts/images.mjs';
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
    let rawOut = '';
    let out = null;
    const recordedCalls = [];
    const origLog = console.log;
    console.log = v => { rawOut = String(v); out = JSON.parse(rawOut); };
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
      const bytes = Buffer.byteLength(rawOut, 'utf8');
      assert.ok(bytes <= VERIFY_STDOUT_BUDGET_BYTES, `mocked verify stdout <= ${VERIFY_STDOUT_BUDGET_BYTES} B (got ${bytes})`);
      const summary = out?.report && existsSync(out.report) ? JSON.parse(readFileSync(out.report, 'utf8')) : null;
      return { status, data: out, summary, bytes, calls: recordedCalls };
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
  assert.equal(darkResolved.data.acceptedReviewCount, 2);
  assert.equal(darkResolved.summary.acceptedReviews.length, 2);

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
  assert.equal(targetedFp.data.acceptedReviewCount, 1);
  assert.equal(targetedFp.summary.acceptedReviews.length, 1);
  assert.equal(targetedFp.summary.acceptedReviews[0].resolution, 'false-positive');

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
  // Package 2: macOS TUN / fake-IP (198.18.0.0/15) support for trusted media domains + explicit opt-in,
  // while strictly blocking raw IP literals and all private/loopback/link-local/ULA ranges.
  {
    assert.equal(isFakeIpV4('198.18.0.103'), true, '198.18.0.103 is fake-IP');
    assert.equal(isFakeIp('198.19.255.254'), true, '198.19.255.254 is fake-IP');
    assert.equal(isFakeIp('::ffff:198.18.0.55'), true, 'IPv4-mapped fake-IP recognized');
    assert.equal(isFakeIp('198.20.0.1'), false, '198.20.0.1 is outside 198.18.0.0/15');
    assert.equal(isBlockedIp('198.18.0.103'), true, 'isBlockedIp remains fail-closed for 198.18.0.0/15 by default');
    for (const host of ['commons.wikimedia.org', 'upload.wikimedia.org', 'api.openverse.org']) {
      assert.ok(TRUSTED_MEDIA_HOSTS.has(host), `TRUSTED_MEDIA_HOSTS includes ${host}`);
    }
    const fakeIpResolver = async () => [{ address: '198.18.0.103', family: 4 }];
    // Raw IP literals in URL are NEVER allowed, even with allowFakeIp: true.
    for (const rawIpUrl of ['http://198.18.0.103/a.png', 'https://198.19.0.1/b.png', 'https://93.184.216.34/c.png', 'http://[::1]/d.png']) {
      await assert.rejects(() => assertSafeUrl(rawIpUrl, fakeIpResolver, { allowFakeIp: true }), /raw IP|refused/i, `raw IP URL refused even with allowFakeIp: ${rawIpUrl}`);
    }
    // Trusted media domains resolving to 198.18.0.0/15 succeed without flags.
    for (const trustedUrl of [
      'https://commons.wikimedia.org/w/api.php?action=query',
      'https://upload.wikimedia.org/wikipedia/commons/a/ab/Chess.jpg',
      'https://api.openverse.org/v1/images/?q=chess',
    ]) {
      const safe = await assertSafeUrl(trustedUrl, fakeIpResolver);
      assert.equal(safe.href, trustedUrl, `trusted host ${safe.hostname} allowed over 198.18.0.0/15`);
    }
    // Trusted media domains resolving to real private/loopback/link-local/ULA IPs remain strictly blocked!
    for (const badAddr of ['127.0.0.1', '10.0.0.1', '172.16.0.1', '192.168.1.1', '169.254.169.254', 'fc00::1', 'fe80::1']) {
      await assert.rejects(
        () => assertSafeUrl('https://commons.wikimedia.org/w/api.php', async () => [{ address: badAddr, family: badAddr.includes(':') ? 6 : 4 }], { allowFakeIp: true }),
        /refused/i,
        `trusted host resolving to ${badAddr} stays blocked`
      );
    }
    // Untrusted domain over 198.18.0.0/15 is rejected by default with clear diagnostic, allowed with allowFakeIp or CRAFT_ALLOW_FAKE_IP=1.
    await assert.rejects(
      () => assertSafeUrl('https://thirdparty.example/photo.jpg', fakeIpResolver),
      /--allow-fake-ip|CRAFT_ALLOW_FAKE_IP=1/,
      'third-party fake-IP refusal mentions --allow-fake-ip / CRAFT_ALLOW_FAKE_IP=1'
    );
    await assert.doesNotReject(
      () => assertSafeUrl('https://thirdparty.example/photo.jpg', fakeIpResolver, { allowFakeIp: true }),
      'third-party fake-IP allowed with { allowFakeIp: true }'
    );
    const prevEnv = process.env.CRAFT_ALLOW_FAKE_IP;
    process.env.CRAFT_ALLOW_FAKE_IP = '1';
    try {
      await assert.doesNotReject(
        () => assertSafeUrl('https://thirdparty.example/photo.jpg', fakeIpResolver),
        'third-party fake-IP allowed with CRAFT_ALLOW_FAKE_IP=1'
      );
    } finally {
      if (prevEnv === undefined) delete process.env.CRAFT_ALLOW_FAKE_IP; else process.env.CRAFT_ALLOW_FAKE_IP = prevEnv;
    }
    // Mixed DNS response (198.18.0.55 + 127.0.0.1) is still blocked even with allowFakeIp.
    await assert.rejects(
      () => assertSafeUrl('https://thirdparty.example/photo.jpg', async () => [{ address: '198.18.0.55', family: 4 }, { address: '127.0.0.1', family: 4 }], { allowFakeIp: true }),
      /refused/i,
      'mixed DNS with 127.0.0.1 stays blocked'
    );
    // Redirect chain from trusted media host to another hostname resolving to 198.18.0.55 succeeds; redirect to 192.168.1.1 or raw IP fails.
    let hop = 0;
    const redirOk = await fetchSafe('https://commons.wikimedia.org/wiki/Special:FilePath/Chess.jpg', {
      json: false,
      resolver: async () => [{ address: '198.18.0.55', family: 4 }],
      fetchImpl: async () => {
        hop++;
        if (hop === 1) return new Response('', { status: 302, headers: { location: 'https://cdn-mirror.wikimedia.example/chess.jpg' } });
        return new Response(new Uint8Array([0xff, 0xd8, 0xff]), { status: 200, headers: { 'content-type': 'image/jpeg' } });
      },
    });
    assert.equal(redirOk.length, 3, 'trusted redirect chain over 198.18.0.0/15 succeeds');
    await assert.rejects(
      () => fetchSafe('https://commons.wikimedia.org/wiki/Special:FilePath/Bad.jpg', {
        json: false,
        resolver: async host => [{ address: host === 'commons.wikimedia.org' ? '198.18.0.55' : '192.168.1.10', family: 4 }],
        fetchImpl: async () => new Response('', { status: 302, headers: { location: 'https://evil-lan.example/x.jpg' } }),
      }),
      /refused/i,
      'trusted redirect to private 192.168.1.10 stays blocked'
    );
    await assert.rejects(
      () => fetchSafe('https://commons.wikimedia.org/wiki/Special:FilePath/Raw.jpg', {
        json: false,
        resolver: fakeIpResolver,
        fetchImpl: async () => new Response('', { status: 302, headers: { location: 'http://198.18.0.55/raw.jpg' } }),
      }),
      /raw IP|refused/i,
      'trusted redirect to raw IP 198.18.0.55 stays blocked'
    );
  }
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
      let rawOut = '';
      let latest = null;
      const origLog = console.log;
      console.log = v => { rawOut = String(v); latest = JSON.parse(rawOut); };
      try {
        const status = await verify([html, '--state', state, '--width', '1440,390', '--wait', '0', ...options]);
        const bytes = Buffer.byteLength(rawOut, 'utf8');
        assert.ok(bytes <= VERIFY_STDOUT_BUDGET_BYTES, `verify stdout must stay <= ${VERIFY_STDOUT_BUDGET_BYTES} B (got ${bytes} B)`);
        const summary = latest?.report && existsSync(latest.report) ? JSON.parse(readFileSync(latest.report, 'utf8')) : null;
        return { status, stdout: rawOut, bytes, stderr: '', data: latest, summary };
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

      // Package 4: Contrast chapters (.on-dark, .chapter-paper, .chapter-light, .band-*) overriding --bg/--fg/--surface/--accent
      // (inside tokens:start..end, via var() below tokens:end, or directly in linked styles.css) produce 0 false possible-duplicate,
      // while genuine copied color literals still fail.
      {
        const chapterThemeBase = `:root{--bg:#12100e;--fg:#f1efe8;--surface:#1c1916;--accent:#c69a52;--ink-paper:#12100e;--paper-bg:#f1efe8;--paper-surface:#ffffff;--paper-accent:#8a5e1a;--font-body:sans-serif}`;
        const chapterInlineTheme = `${chapterThemeBase}
          .chapter-paper{--bg:#f1efe8;--fg:#12100e;--surface:#ffffff;--accent:#8a5e1a}
          .on-dark{--bg:#12100e;--fg:#f1efe8;--surface:#1c1916}
          .band-brass{--bg:#c69a52;--fg:#12100e;--accent:#12100e}`;
        const chapterInlineCss = `body{margin:0;background:var(--bg);color:var(--fg);font-family:var(--font-body)}
          .chapter-paper,.chapter-light,.on-dark,.band-brass{background:var(--bg);color:var(--fg);padding:24px}
          .chapter-light{--bg:var(--paper-bg);--fg:var(--ink-paper);--surface:var(--paper-surface);--accent:var(--paper-accent)}
          .chapter-paper .card{background:var(--surface);border:1px solid var(--accent);padding:16px}
          .lead{color:var(--ink-paper)}.pill{background:var(--paper-bg);color:var(--ink-paper)}a{color:var(--accent)}`;
        const chapterInlineHtml = wrap(
          chapterInlineTheme,
          chapterInlineCss,
          `<main>
            <section class="on-dark"><h1>Nocturnal Salon</h1><a href="#p">Visit</a></section>
            <section class="chapter-paper"><div class="card"><h2 class="lead">Archival Spread</h2><p>Warm paper chapter.</p></div></section>
            <section class="chapter-light"><span class="pill">Notice</span><a href="#l">Read</a></section>
            <section class="band-brass"><h2>Evening Finals</h2></section>
          </main>`
        );
        const chapterInlineRes = await runTokens(chapterInlineHtml, { widths: [1440] });
        assert.equal(chapterInlineRes.status, 0, 'contrast chapters pass cleanly with 0 false possible-duplicate: ' + chapterInlineRes.stdout);
        assert.ok(!chapterInlineRes.data.findings.some(f => f.code === 'possible-duplicate'), 'zero false possible-duplicate in contrast chapters');

        // Linked styles.css with contrast chapter literal overrides outside tokens:start..end -> 0 false possible-duplicate & exit 0.
        const modChapDir = join(work, 'mod-contrast-chapters');
        mkdirSync(modChapDir, { recursive: true });
        writeFileSync(join(modChapDir, 'tokens.css'), `/* tokens:start */\n${chapterThemeBase}\n/* tokens:end */\n`);
        writeFileSync(join(modChapDir, 'styles.css'), `body{margin:0;background:var(--bg);color:var(--fg);font-family:var(--font-body)}
          section.on-dark,.chapter.on-dark{--bg:#12100e;--fg:#f1efe8;--surface:#1c1916;background:var(--bg);color:var(--fg);padding:24px}
          section.chapter-paper{--bg:#f1efe8;--fg:#12100e;--surface:#ffffff;--accent:#8a5e1a;background:var(--bg);color:var(--fg);padding:24px}
          section.chapter-paper .card{background:var(--surface);border:1px solid var(--accent);padding:16px}
          main > section.chapter-light{--bg:#f1efe8;--fg:#12100e;--surface:#ffffff;background:var(--bg);color:var(--fg);padding:24px}
          .chapter.band-ink{--bg:#c69a52;--fg:#12100e;--accent:#12100e;background:var(--bg);color:var(--fg);padding:24px}
          .lead{color:var(--ink-paper)}.pill{background:var(--paper-bg);color:var(--ink-paper)}a{color:var(--accent)}`);
        const modChapHtml = join(modChapDir, 'index.html');
        writeFileSync(modChapHtml, `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="./tokens.css"><link rel="stylesheet" href="./styles.css"></head><body><main><section class="chapter on-dark"><h1>Salon</h1><a href="#p">Visit</a></section><section class="chapter-paper"><div class="card"><h2 class="lead">Spread</h2></div></section><section class="chapter-light"><span class="pill">Tag</span><a href="#l">Read</a></section><section class="chapter band-ink"><h2>Band</h2></section></main></body></html>`);
        const modChapRes = await runTokensCheck({ file: modChapHtml, widths: [1440], strict: true, json: true, logger: silentLogger }, sharedBrowser);
        assert.equal(modChapRes.exitCode, 0, 'B3: compound contrast chapter selectors (section.on-dark, .chapter.on-dark, section.chapter-paper, .chapter.band-ink) pass cleanly: ' + JSON.stringify(modChapRes.report.findings));
        assert.ok(!modChapRes.report.findings.some(f => f.code === 'possible-duplicate'));

        // B3: Inline compound selectors inside tokens:start..end + var() override below tokens:end also pass cleanly.
        const compoundInlineTheme = `${chapterThemeBase}
          section.on-dark,.chapter.on-dark{--bg:#12100e;--fg:#f1efe8;--surface:#1c1916}
          section.chapter-paper{--bg:#f1efe8;--fg:#12100e;--surface:#ffffff;--accent:#8a5e1a}
          .chapter.band-ink{--bg:#c69a52;--fg:#12100e;--accent:#12100e}`;
        const compoundInlineCss = `body{margin:0;background:var(--bg);color:var(--fg);font-family:var(--font-body)}
          section.on-dark,section.chapter-paper,main > section.chapter-light,.chapter.band-ink{background:var(--bg);color:var(--fg);padding:24px}
          main > section.chapter-light{--bg:var(--paper-bg);--fg:var(--ink-paper);--surface:var(--paper-surface);--accent:var(--paper-accent)}
          section.chapter-paper .card{background:var(--surface);border:1px solid var(--accent);padding:16px}
          .lead{color:var(--ink-paper)}.pill{background:var(--paper-bg);color:var(--ink-paper)}a{color:var(--accent)}`;
        const compoundInlineHtml = wrap(
          compoundInlineTheme,
          compoundInlineCss,
          `<main>
            <section class="chapter on-dark"><h1>Salon</h1><a href="#p">Visit</a></section>
            <section class="chapter-paper"><div class="card"><h2 class="lead">Spread</h2></div></section>
            <section class="chapter-light"><span class="pill">Tag</span><a href="#l">Read</a></section>
            <section class="chapter band-ink"><h2>Band</h2></section>
          </main>`
        );
        const compoundInlineRes = await runTokens(compoundInlineHtml, { widths: [1440] });
        assert.equal(compoundInlineRes.status, 0, 'B3: inline compound contrast selectors pass with 0 possible-duplicate: ' + compoundInlineRes.stdout);
        assert.ok(!compoundInlineRes.data.findings.some(f => f.code === 'possible-duplicate'));

        // Copied literal color outside contrast chapter overrides still fails with possible-duplicate/literal!
        const badDupChapHtml = chapterInlineHtml.replace('</style>', '.copied-bad{color:#c69a52}</style>').replace('</main>', '<p class="copied-bad">Copied accent</p></main>');
        const badDupChapRes = await runTokens(badDupChapHtml, { widths: [1440] });
        assert.equal(badDupChapRes.status, 1, 'genuine copied color literal still fails');
        assert.ok(badDupChapRes.data.findings.some(f => f.code === 'possible-duplicate' || f.code === 'literal'), 'genuine copied color literal caught');

        // B10 regression: non-contrast `.chapter-*` classes such as `.chapter-title` MUST NOT be exempted as contrast chapters;
        // shadowing `--fg: #12100e` on `.chapter-title` in linked styles.css must trigger possible-duplicate (exit 1).
        const b10Dir = join(work, 'b10-chapter-title');
        mkdirSync(b10Dir, { recursive: true });
        writeFileSync(join(b10Dir, 'tokens.css'), `/* tokens:start */\n:root{--bg:#faf9f6;--fg:#111111;--accent:#1d4ed8;--font-body:sans-serif}\n/* tokens:end */\n`);
        writeFileSync(join(b10Dir, 'styles.css'), `body{margin:0;background:var(--bg);color:var(--fg);font-family:var(--font-body)}
          .chapter-title{--fg:#111111;color:var(--fg)}
          a{color:var(--accent)}`);
        const b10Html = join(b10Dir, 'index.html');
        writeFileSync(b10Html, `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="./tokens.css"><link rel="stylesheet" href="./styles.css"></head><body><main><h1 class="chapter-title">Heading</h1><p>Body</p><a href="#x">Link</a></main></body></html>`);
        const b10Res = await runTokensCheck({ file: b10Html, widths: [1440], strict: true, json: true, logger: silentLogger }, sharedBrowser);
        assert.equal(b10Res.exitCode, 1, 'B10: .chapter-title duplicating --fg: #111111 must fail with possible-duplicate: ' + JSON.stringify(b10Res.report.findings));
        assert.ok(b10Res.report.findings.some(f => f.code === 'possible-duplicate' && f.message.includes('--fg')), 'B10: reports possible-duplicate on --fg for .chapter-title');
      }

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

        // Responsive desktop-only token + @container + dynamic empty .form-status[data-state="ok"] -> 0 false mutation-no-effect.
        const dynStatusTheme = ':root{--bg:#ffffff;--fg:#111111;--ok-ink:#166534;--space-8:64px;--space-4:16px;--font-body:sans-serif}';
        const dynStatusCss = 'body{margin:0;background:var(--bg);color:var(--fg);font-family:var(--font-body)}.deck{container-type:inline-size;padding:var(--space-4)}@media(min-width:900px){.deck{padding:var(--space-8)}}@container (min-width:500px){.deck h1{margin:0}}.form-status:empty{display:none}.form-status[data-state="ok"]{color:var(--ok-ink)}input::-webkit-inner-spin-button{margin:0}';
        const dynStatusRes = await runTokens(wrap(dynStatusTheme, dynStatusCss, '<main class="deck"><h1>Acoustic Study</h1><span class="form-status" role="status"></span></main>'), { widths: [1440, 390] });
        assert.equal(dynStatusRes.status, 0, 'responsive --space-8 + @container + empty .form-status[data-state="ok"] passes with 0 mutation-no-effect: ' + dynStatusRes.stdout);
        assert.equal(dynStatusRes.data.findings.length, 0);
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
      assert.equal(full.summary.coverage.content, 'not checked: compare required facts across every frame');
      assert.equal(full.summary.coverage.screenshots, 'full documents');
      for (const frame of full.summary.frames) {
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
      assert.ok(nested.summary.frames.every(f => f.capture.internalScrollRegions > 0 && !f.capture.fullDocument));
      assert.match(nested.summary.coverage.screenshots, /internal scroll regions/);

      writeFileSync(html, wrap(theme, styles + 'html{height:100%;overflow:hidden}body{height:100%;overflow:auto;box-sizing:border-box}section{min-height:1400px}', '<section><h1>Body scroll region</h1></section><section>Offscreen footer</section>'));
      const bodyScroll = await runVerify();
      assert.ok(bodyScroll.summary.frames.every(f => f.capture.internalScrollRegions > 0 && !f.capture.fullDocument));
      assert.match(bodyScroll.summary.coverage.screenshots, /internal scroll regions/);

      // Auto-check of [data-theme="dark"] and inactive [role="tab"] across 1440 and 390 + keyboard arrows + dark/tab overviews.
      const themedTabsTheme = ':root{--bg:#f8fafc;--surface:#ffffff;--fg:#0f172a;--border:#cbd5e1;--accent:#1d4ed8;--accent-on:#ffffff;--font-body:system-ui,sans-serif}[data-theme="dark"]{--bg:#0f172a;--surface:#1e293b;--fg:#f1f5f9;--border:#334155;--accent:#60a5fa;--accent-on:#0f172a}';
      const themedTabsCss = 'body{margin:0;background:var(--bg);color:var(--fg);font-family:var(--font-body);padding:24px}.tabs{display:flex;gap:8px;margin-bottom:16px}[role="tab"]{min-height:44px;min-width:88px;padding:10px 16px;border:1px solid var(--border);background:var(--surface);color:var(--fg)}[role="tab"][aria-selected="true"]{background:var(--accent);color:var(--accent-on)}.panel{padding:20px;background:var(--surface);border:1px solid var(--border)}[hidden]{display:none}';
      const themedTabsBody = `<main><div role="tablist" class="tabs"><button role="tab" id="t1" aria-selected="true" aria-controls="p1">Overview</button><button role="tab" id="t2" aria-selected="false" aria-controls="p2">Details</button></div><section id="p1" class="panel"><h1>Overview</h1><p>Primary panel content with readable contrast.</p></section><section id="p2" class="panel" hidden><h2>Details</h2><p>Secondary tab panel content.</p></section></main><script>const tabs=[...document.querySelectorAll('[role=tab]')];const activate=b=>{for(const x of tabs){const on=x===b;x.setAttribute('aria-selected',String(on));document.getElementById(x.getAttribute('aria-controls')).hidden=!on;}};for(const b of tabs){b.onclick=()=>activate(b);b.onkeydown=e=>{const i=tabs.indexOf(b);if(e.key==='ArrowRight'||e.key==='ArrowLeft'){const n=tabs[(i+(e.key==='ArrowRight'?1:-1)+tabs.length)%tabs.length];n.focus();activate(n);}};}</script>`;
      writeFileSync(html, wrap(themedTabsTheme, themedTabsCss, themedTabsBody));
      const goodStates = await runVerify();
      assert.equal(goodStates.status, 0, 'page with valid dark theme and 2 tabs passes: ' + goodStates.stdout);
      assert.equal(goodStates.summary.stateCoverage.darkTheme.declared, true);
      assert.equal(goodStates.summary.stateCoverage.darkTheme.checked, true);
      assert.equal(goodStates.summary.stateCoverage.tabs.total, 2);
      assert.equal(goodStates.summary.stateCoverage.tabs.checked, 2);
      assert.equal(goodStates.summary.stateCoverage.tabs.keyboard?.passed, true);
      assert.deepEqual(goodStates.summary.stateCoverage.tabs.perWidth, [{ width: 1440, total: 2, inactive: 1, checked: 1 }, { width: 390, total: 2, inactive: 1, checked: 1 }]);
      assert.ok(goodStates.summary.stateCoverage.tabs.frames.some(f => f.width === 1440 && f.screenshot.endsWith('state-tab-1-1440.png')));
      assert.ok(goodStates.summary.stateCoverage.tabs.frames.some(f => f.width === 390 && f.screenshot.endsWith('state-tab-1-390.png')));
      assert.ok(goodStates.data.overviews?.darkDesktop && existsSync(goodStates.data.overviews.darkDesktop), 'overview-dark-1440.png generated for dark theme');
      assert.ok(goodStates.data.overviews?.darkMobile && existsSync(goodStates.data.overviews.darkMobile), 'overview-dark-390.png generated for dark theme');
      assert.ok(goodStates.data.overviews?.tabs && existsSync(goodStates.data.overviews.tabs), 'overview-tabs.png generated for tab states');
      for (const ovFile of [goodStates.data.overviews.darkDesktop, goodStates.data.overviews.darkMobile, goodStates.data.overviews.tabs]) {
        const b = readFileSync(ovFile);
        assert.equal(b.subarray(1, 4).toString(), 'PNG', `${ovFile} is a valid PNG`);
        assert.ok(b.readUInt32BE(16) <= 1440 && b.readUInt32BE(20) > 0, `${ovFile} dimensions fit <= 1440px`);
      }

      // Long page with tabs + --contract targeting default panel #p1: verifyInProcess scopes tab strips (--strips-near-click)
      // and does not forward --contract into tab-state captures (N1).
      const longTabsCss = themedTabsCss + '.spacer{height:2200px;background:var(--bg)}';
      const longTabsBody = `<main><section class="spacer"><h1>Long document</h1><p>Top section content.</p></section>${themedTabsBody.replace(/^<main>|<\/main>$/g, '')}<section class="spacer"><p>Footer section content.</p></section></main>`;
      writeFileSync(html, wrap(themedTabsTheme, longTabsCss, longTabsBody));
      const tabContract = join(work, 'tab-contract.json');
      writeFileSync(tabContract, JSON.stringify({ version: 1, checks: [{ selector: '#p1', textIncludes: 'Primary panel content' }] }));
      const longTabsVerify = await runVerify(['--contract', tabContract]);
      assert.equal(longTabsVerify.status, 0, 'long page with default-panel --contract and tabs passes verifyInProcess: ' + longTabsVerify.stdout);
      const base1440 = longTabsVerify.summary.frames.find(f => f.width === 1440);
      const tab1440 = longTabsVerify.summary.stateFrames.find(f => f.state === 'tab-1' && f.width === 1440);
      assert.ok(base1440.strips.length >= 4, 'baseline 1440 frame keeps full-page strips');
      assert.equal(tab1440.stripScope, 'click-region', 'tab state frame records stripScope: click-region');
      assert.ok(tab1440.strips.length >= 1 && tab1440.strips.length < base1440.strips.length, `tab strips (${tab1440.strips.length}) are fewer than full-page strips (${base1440.strips.length})`);
      assert.deepEqual(tab1440.uncoveredIntervals, [], 'click-region does not emit false uncoveredIntervals');

      // Bad dark theme contrast fails verify.
      writeFileSync(html, wrap(themedTabsTheme.replace('--fg:#f1f5f9', '--fg:#1e293b'), themedTabsCss, themedTabsBody));
      const badDark = await runVerify();
      assert.equal(badDark.status, 1, 'low contrast in dark theme fails verify');
      assert.ok(badDark.data.topFindings.some(d => d.code === 'text-contrast' && d.state === 'dark-theme'));

      // Runtime error on 2nd tab fails verify.
      writeFileSync(html, wrap(themedTabsTheme, themedTabsCss, themedTabsBody.replace('document.getElementById(x.getAttribute(\'aria-controls\')).hidden=!on;', 'if(b.id==="t2")throw new Error("tab2 boom");document.getElementById(x.getAttribute("aria-controls")).hidden=!on;')));
      const badTab = await runVerify();
      assert.equal(badTab.status, 1, 'runtime error on 2nd tab fails verify');
      assert.ok(badTab.data.topFindings.some(d => d.code === 'runtime-error' && d.state === 'tab-1'));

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
      assert.equal(calmVerify.summary.stateCoverage.tabs.keyboard.tested, false);
      assert.equal(calmVerify.summary.stateCoverage.tabs.keyboard.passed, null);

      // internal-horizontal-scroll at 390px (clean on 1440px, vertical scroll unaffected).
      writeFileSync(html, wrap(':root{--bg:#ffffff;--fg:#111111;--border:#cbd5e1}',
        'body{margin:0;background:var(--bg);color:var(--fg);font-family:sans-serif;padding:16px}.tbl-wrap{overflow-x:auto;max-width:100%;border:1px solid var(--border)}table{min-width:680px;width:100%;border-collapse:collapse}th,td{padding:8px 12px;border-bottom:1px solid var(--border)}.vscroll{height:60px;overflow-y:auto}',
        '<main><h1>Schedule</h1><div class="tbl-wrap"><table><thead><tr><th>Stage</th><th>Metric</th><th>Target</th><th>Notes</th></tr></thead><tbody><tr><td>Build</td><td>120ms</td><td>150ms</td><td>Optimal</td></tr></tbody></table></div><div class="vscroll"><p>Row 1</p><p>Row 2</p><p>Row 3</p><p>Row 4</p></div></main>'));
      const hScrollRes = await runVerify();
      assert.equal(hScrollRes.status, 1, 'internal-horizontal-scroll at 390px triggers needs-review');
      assert.ok(hScrollRes.data.topFindings.some(d => d.code === 'internal-horizontal-scroll' && d.width === 390));
      assert.ok(!hScrollRes.data.topFindings.some(d => d.code === 'internal-horizontal-scroll' && d.width === 1440));
      assert.ok(!hScrollRes.summary.diagnostics.some(d => d.code === 'internal-horizontal-scroll' && /vscroll/.test(d.selector ?? '')));

      // Missing / one-way ArrowRight/ArrowLeft keyboard navigation on [role="tablist"].
      const oneWayTabHtml = wrap(':root{--bg:#ffffff;--fg:#111111;--border:#cbd5e1;--font-body:sans-serif}',
        'body{margin:0;background:var(--bg);color:var(--fg);font-family:var(--font-body);padding:24px}[role="tablist"]{display:flex;gap:8px}[role="tab"]{min-height:44px;min-width:88px;border:1px solid var(--border);background:transparent}[hidden]{display:none}',
        '<main><div role="tablist"><button role="tab" aria-selected="true" aria-controls="p1" id="t1">Tab 1</button><button role="tab" aria-selected="false" aria-controls="p2" id="t2">Tab 2</button></div><section id="p1" role="tabpanel">Panel 1</section><section id="p2" role="tabpanel" hidden>Panel 2</section></main><script>const ts=[...document.querySelectorAll("[role=tab]")];ts.forEach((b,i)=>{b.onclick=()=>{ts.forEach(x=>x.setAttribute("aria-selected",String(x===b)));};b.onkeydown=e=>{if(e.key==="ArrowRight"){ts[(i+1)%ts.length].focus();ts[(i+1)%ts.length].click();}};});</script>');
      writeFileSync(html, oneWayTabHtml);
      const oneWayRes = await runVerify();
      assert.equal(oneWayRes.status, 1, 'one-way arrow navigation fails tab-keyboard-navigation');
      assert.equal(oneWayRes.summary.stateCoverage.tabs.keyboard.passed, false);
      assert.ok(oneWayRes.data.topFindings.some(d => d.code === 'tab-keyboard-navigation'));
      assert.match(oneWayRes.data.next, /references\/inspection\.md/, 'failed/needs-review verify hints reading references/inspection.md');
      // B1: Execute the exact command printed in verify.mjs's next hint (both --no-guard and guarded via guard.mjs)
      // plus negative path traversal test. Oversized stateless reads emit compact card <= 1800 B pointing to managed packet.
      {
        const hintMatch = oneWayRes.data.next.match(/via:\s*(node\s+.+?read\s+--path\s+references\/inspection\.md)/);
        assert.ok(hintMatch, 'B1: verify.mjs next contains runnable read command');
        const hintCmd = hintMatch[1];
        const hintArgv = words(hintCmd);
        const readMaybePacket = out => {
          const pm = out.match(/^Packet file: (.+?) \(\d+ bytes\)$/m);
          return pm && existsSync(pm[1]) ? readFileSync(pm[1], 'utf8') : out;
        };
        const noGuardHint = spawnSync(process.execPath, [hintArgv[1], '--no-guard', ...hintArgv.slice(2)], { encoding: 'utf8' });
        assert.equal(noGuardHint.status, 0, 'B1: --no-guard hint command exits 0: ' + noGuardHint.stderr);
        assert.ok(Buffer.byteLength(noGuardHint.stdout, 'utf8') <= 1800, 'B1: --no-guard hint emits compact stdout <= 1800 B');
        const noGuardBody = readMaybePacket(noGuardHint.stdout);
        assert.ok(noGuardBody.includes('# Render inspection') && noGuardBody.includes('--resolutions'), 'B1: --no-guard hint packet contains references/inspection.md content');
        const guardTmp = join(work, 'b1-guard-tmp');
        const guardData = join(guardTmp, 'craft-guide-guards-' + (process.getuid?.() ?? 'user'));
        mkdirSync(guardTmp, { recursive: true });
        const guardDecision = guard({ session_id: 'b1-hint', cwd: work, tool_name: 'Bash', tool_input: { command: hintCmd } }, { root: skill, data: guardData });
        assert.notEqual(guardDecision.hookSpecificOutput?.permissionDecision, 'deny', 'B1: guard.mjs allows verify.mjs hint command');
        const guardedHint = spawnSync(process.execPath, hintArgv.slice(1), { cwd: work, encoding: 'utf8', env: { ...process.env, TMPDIR: guardTmp } });
        assert.equal(guardedHint.status, 0, 'B1: guarded hint command exits 0: ' + guardedHint.stderr);
        assert.ok(Buffer.byteLength(guardedHint.stdout, 'utf8') <= 1800, 'B1: guarded hint emits compact stdout <= 1800 B');
        const guardedBody = readMaybePacket(guardedHint.stdout);
        assert.ok(guardedBody.includes('# Render inspection') && guardedBody.includes('--resolutions'), 'B1: guarded hint packet contains references/inspection.md content');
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
        let rawOut = '';
        let latest = null;
        const origLog = console.log;
        console.log = v => { rawOut = String(v); latest = JSON.parse(rawOut); };
        try {
          const status = await verify([html, '--state', chapterState, '--width', '1440,390', '--wait', '0', ...options]);
          assert.ok(Buffer.byteLength(rawOut, 'utf8') <= VERIFY_STDOUT_BUDGET_BYTES, `chapter verify stdout <= ${VERIFY_STDOUT_BUDGET_BYTES} B`);
          const summary = latest?.report && existsSync(latest.report) ? JSON.parse(readFileSync(latest.report, 'utf8')) : null;
          return { status, stdout: rawOut, data: latest, summary };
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
      assert.ok(!sketchRes.summary.checks.some(c => c.name === 'tokens' || c.name === 'tokens-dark' || c.name === 'inspect-dark' || c.name.startsWith('inspect-tab-')), '--stage sketch skips tokens, dark theme and tab clicks');
      assert.ok(sketchRes.summary.checks.some(c => c.name === 'tokens-static' && c.exitCode === 0), '--stage sketch runs fast static token check (tokens-static)');
      assert.ok(sketchRes.summary.compositionProfile?.whitespaceStats?.maxVerticalGapPx >= 140, 'sketch compositionProfile reports whitespaceStats');
      assert.equal(sketchRes.summary.compositionProfile.images.generationTool, 'available');
      assert.match(sketchRes.summary.compositionProfile.declaredFonts ?? '', /Instrument Serif/);
      assert.match(sketchRes.data.next, /overview-1440\.png/, 'sketch next reminds to review overview-1440.png');
      assert.ok(sketchMs < 15000, `sketch completed promptly (${sketchMs}ms)`);

      // Package 4: --stage sketch catches undefined-token, token-cycle, and google-fonts-axis statically (<50ms, no browser mutations),
      // while routing unused-token and google-fonts-script as non-blocking advisory.
      {
        const brokenUndefHtml = flatSectionsHtml.replace('color:var(--fg)', 'color:var(--missing-typo-fg)');
        writeFileSync(html, brokenUndefHtml);
        const undefRes = await runChapterVerify(['--stage', 'sketch']);
        assert.equal(undefRes.status, 1, '--stage sketch fails fast on undefined-token');
        assert.ok(undefRes.summary.checks.some(c => c.name === 'tokens-static' && c.exitCode === 1), 'tokens-static reports exitCode 1');
        assert.ok(undefRes.data.topFindings.some(f => f.code === 'undefined-token'), 'topFindings includes undefined-token');

        const brokenCycleHtml = flatSectionsHtml.replace('--accent:#1d4ed8;', '--accent:var(--cyc-b);--cyc-b:var(--accent);');
        writeFileSync(html, brokenCycleHtml);
        const cycRes = await runChapterVerify(['--stage', 'sketch']);
        assert.equal(cycRes.status, 1, '--stage sketch fails fast on token-cycle');
        assert.ok(cycRes.data.topFindings.some(f => f.code === 'token-cycle'), 'topFindings includes token-cycle');

        const brokenFontAxisHtml = flatSectionsHtml.replace('<style>', '<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Space+Grotesk:ital,wght@0,400;1,800&display=swap"><style>');
        writeFileSync(html, brokenFontAxisHtml);
        const fontAxisRes = await runChapterVerify(['--stage', 'sketch']);
        assert.equal(fontAxisRes.status, 1, '--stage sketch fails fast on google-fonts-axis');
        assert.ok(fontAxisRes.data.topFindings.some(f => f.code === 'google-fonts-axis'), 'topFindings includes google-fonts-axis');

        const advSketchHtml = flatSectionsHtml
          .replace('<html lang="en">', '<html lang="ru">')
          .replace('--accent:#1d4ed8;', '--accent:#1d4ed8;--unused-sketch-tok:#224466;')
          .replace('<style>', '<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Newsreader:wght@400..700&display=swap"><style>')
          .replace('Chess Salon', 'Клуб');
        writeFileSync(html, advSketchHtml);
        const advSketchRes = await runChapterVerify(['--stage', 'sketch']);
        assert.equal(advSketchRes.status, 0, '--stage sketch keeps unused-token and google-fonts-script as non-blocking advisory: ' + advSketchRes.stdout);
        assert.equal(advSketchRes.summary.advisories.filter(a => a.code === 'unused-token').length, 1, 'unused-token routed once to advisories in sketch');
        assert.equal(advSketchRes.summary.advisories.filter(a => a.code === 'google-fonts-script').length, 1, 'google-fonts-script routed once to advisories in sketch');

        // Restore original fixture for subsequent full verify tests.
        writeFileSync(html, flatSectionsHtml);
      }

      // B4 regression: --project-css (both --stage sketch --project-css and full tokens/verify --project-css)
      // MUST catch undefined-token in linked local CSS while resolving valid shared project tokens cleanly.
      {
        const b4Dir = join(work, 'b4-proj-css');
        mkdirSync(join(b4Dir, 'shared'), { recursive: true });
        mkdirSync(join(b4Dir, 'page'), { recursive: true });
        writeFileSync(join(b4Dir, 'shared/tokens.css'), ':root{--bg:#ffffff;--fg:#111111;--accent:#1d4ed8;--font-body:sans-serif}\n');
        const b4LinkedCss = join(b4Dir, 'page/linked.css');
        const b4Page = join(b4Dir, 'page/index.html');
        writeFileSync(b4LinkedCss, 'body{margin:0;background:var(--bg);color:var(--fg);font-family:var(--font-body);padding:24px}\nh1{color:var(--mistake)}\n');
        const b4Html = '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="../shared/tokens.css"><link rel="stylesheet" href="./linked.css"></head><body><main><h1>Project CSS Test</h1><p>Content</p></main></body></html>';
        writeFileSync(b4Page, b4Html);

        const b4Static = inspectHtml(b4Html, { sourceFile: b4Page, projectCss: true });
        assert.ok(b4Static.warnings.some(w => w.code === 'undefined-token' && w.message.includes('--mistake')), 'B4: inspectHtml(--project-css) catches undefined --mistake in linked.css');

        const runB4Verify = async (extraArgs) => {
          let raw = '';
          const origLog = console.log;
          console.log = v => { raw = String(v); };
          try {
            const status = await verify([b4Page, '--state', state, '--width', '1440', '--wait', '0', ...extraArgs]);
            return { status, data: JSON.parse(raw) };
          } finally { console.log = origLog; }
        };
        const b4SketchFail = await runB4Verify(['--stage', 'sketch', '--project-css']);
        assert.equal(b4SketchFail.status, 1, 'B4: --stage sketch --project-css fails with exit 1 on undefined --mistake in linked.css');
        assert.ok(b4SketchFail.data.topFindings.some(f => f.code === 'undefined-token' && f.message.includes('--mistake')), 'B4: sketch topFindings reports --mistake');

        const b4FullFail = await runB4Verify(['--only', 'tokens', '--project-css']);
        assert.equal(b4FullFail.status, 1, 'B4: --only tokens --project-css fails with exit 1 on undefined --mistake in linked.css');
        assert.ok(b4FullFail.data.topFindings.some(f => f.code === 'undefined-token' && f.message.includes('--mistake')), 'B4: full tokens topFindings reports --mistake');

        // Fixing --mistake -> --accent (from ../shared/tokens.css) passes both sketch and full --project-css cleanly.
        writeFileSync(b4LinkedCss, 'body{margin:0;background:var(--bg);color:var(--fg);font-family:var(--font-body);padding:24px}\nh1{color:var(--accent)}\n');
        const b4SketchOk = await runB4Verify(['--stage', 'sketch', '--project-css']);
        assert.equal(b4SketchOk.status, 0, 'B4: fixed linked.css passes --stage sketch --project-css: ' + JSON.stringify(b4SketchOk.data));
        const b4FullOk = await runB4Verify(['--only', 'tokens', '--project-css']);
        assert.equal(b4FullOk.status, 0, 'B4: fixed linked.css passes --only tokens --project-css: ' + JSON.stringify(b4FullOk.data));
      }

      // B6 regression: incremental confirmation for --only tokens on a multi-strip page:
      // 1) Full run with 1 unused-token fails tokens (exit 1) but has clean render (renderErrors=0, unresolvedReviews=0).
      // 2) Removing the unused token changes sourceSha256 while keeping visualDigest identical -> --only tokens returns
      //    exit 0, passed=true, incrementalConfirmed=true, visualVerifiedFrom=<prevFullSummary>, no full recapture required.
      // 3) Editing a visible color or copy changes visualDigest -> --only tokens returns incrementalConfirmed=false and requests full verify.
      // 4) If the prior full run had renderErrors>0 -> deleting unused-token still returns incrementalConfirmed=false.
      {
        const b6Dir = join(work, 'b6-incremental');
        mkdirSync(b6Dir, { recursive: true });
        const b6State = join(b6Dir, '.craft-guide.json');
        writeFileSync(b6State, readFileSync(state, 'utf8'));
        const b6Page = join(b6Dir, 'landing.html');
        const makeB6Html = ({ extraUnused = '', accent = '#1d4ed8', heading = 'Chess Hall', brokenImg = false } = {}) =>
          `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>/* tokens:start */
          :root { --bg: #faf9f6; --fg: #14171a; --surface: #ffffff; --accent: ${accent}; --font-body: Arial, sans-serif; --text-base: 16px; --text-hero: 36px;${extraUnused ? '\n          ' + extraUnused : ''} }
          /* tokens:end */
          *{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--fg);font-family:var(--font-body);font-size:var(--text-base);line-height:1.5}
          section{min-height:780px;padding:32px;background:var(--surface);border-bottom:1px solid var(--fg)}
          h1{color:var(--accent);font-size:var(--text-hero);margin:0 0 12px}</style></head>
          <body><main>
            <section><h1>${heading}</h1><p>Act 1 editorial spread.</p>${brokenImg ? '<img src="missing.png" width="80" height="80" alt="Missing fixture">' : ''}</section>
            <section><h2>Act 2</h2><p>Board gallery and evening tables.</p></section>
            <section><h2>Act 3</h2><p>Match schedule and archive.</p></section>
          </main></body></html>`;
        const runB6 = async (extraArgs = []) => {
          let raw = '';
          const origLog = console.log;
          console.log = v => { raw = String(v); };
          try {
            const status = await verify([b6Page, '--state', b6State, '--width', '1440,390', '--wait', '0', ...extraArgs]);
            const data = JSON.parse(raw);
            return { status, data, summary: JSON.parse(readFileSync(data.report, 'utf8')) };
          } finally { console.log = origLog; }
        };

        // Step 1: Full run with 1 unused-token (clean multi-strip render, 1 token warning).
        writeFileSync(b6Page, makeB6Html({ extraUnused: '--unused-old-gold: #b88d44;' }));
        const vdBefore = computeVisualDigest(b6Page);
        const b6Full1 = await runB6(['--stage', 'full']);
        assert.equal(b6Full1.status, 1, 'B6 step 1: full run fails only on unused-token');
        assert.equal(b6Full1.data.counts.renderErrors, 0);
        assert.equal(b6Full1.data.counts.unresolvedReviews, 0);
        assert.equal(b6Full1.data.counts.tokenWarnings, 1);
        assert.ok(b6Full1.data.frames[0].stripCount >= 2, 'B6 step 1: multi-strip page captured');
        assert.equal(b6Full1.summary.visualDigest, vdBefore);

        // Step 2: Delete ONLY the unused token -> visualDigest stays identical, sourceSha256 changes.
        writeFileSync(b6Page, makeB6Html({ extraUnused: '' }));
        assert.equal(computeVisualDigest(b6Page), vdBefore, 'B6: deleting unused-token preserves visualDigest');
        const b6Inc = await runB6(['--only', 'tokens']);
        assert.equal(b6Inc.status, 0, 'B6 step 2: --only tokens passes cleanly: ' + JSON.stringify(b6Inc.data));
        assert.equal(b6Inc.data.passed, true);
        assert.equal(b6Inc.data.incrementalConfirmed, true, 'B6 step 2: incrementalConfirmed is true after unused-token removal');
        assert.equal(b6Inc.data.visualVerifiedFrom, b6Full1.data.report, 'B6 step 2: visualVerifiedFrom points to clean full summary.json');
        assert.match(b6Inc.data.next, /no full screenshot recapture required/i, 'B6 step 2: next does not demand recapturing all PNGs');

        // Step 3: Change a visible color -> visualDigest changes -> --only tokens must NOT confirm visually.
        writeFileSync(b6Page, makeB6Html({ accent: '#0f766e' }));
        assert.notEqual(computeVisualDigest(b6Page), vdBefore, 'B6: changing visible accent color changes visualDigest');
        const b6ColorEdit = await runB6(['--only', 'tokens']);
        assert.equal(b6ColorEdit.status, 0);
        assert.equal(b6ColorEdit.data.incrementalConfirmed, false, 'B6 step 3: visible color change disables incrementalConfirmed');
        assert.equal(b6ColorEdit.data.visualVerifiedFrom, undefined);
        assert.match(b6ColorEdit.data.next, /run full verify\.mjs/i, 'B6 step 3: visible edit requires full verify.mjs');

        // Step 4: Prior full run with renderErrors > 0 must never confirm incrementally even if only unused-token is removed.
        writeFileSync(b6Page, makeB6Html({ extraUnused: '--unused-old-gold: #b88d44;', brokenImg: true }));
        const b6FullDirty = await runB6(['--stage', 'full']);
        assert.equal(b6FullDirty.status, 1);
        assert.ok(b6FullDirty.data.counts.renderErrors > 0, 'B6 step 4: dirty full run has renderErrors > 0');
        writeFileSync(b6Page, makeB6Html({ extraUnused: '', brokenImg: true }));
        const b6DirtyInc = await runB6(['--only', 'tokens']);
        assert.equal(b6DirtyInc.status, 0, 'B6 step 4: --only tokens exits 0 on tokens-only pass: ' + JSON.stringify(b6DirtyInc.data));
        assert.equal(b6DirtyInc.data.incrementalConfirmed, false, 'B6 step 4: dirty full render cannot incrementally confirm');

        // B8 regression: incrementalConfirmed MUST be false when:
        // (1) a referenced local image is deleted;
        // (2) a token whose name is assembled dynamically in JS changes value;
        // (3) a token referenced in `@container style(...)` changes value.
        {
          // B8(1): deleting a referenced local image invalidates visualDigest and blocks incrementalConfirmed.
          const b8ImgDir = join(work, 'b8-img');
          mkdirSync(join(b8ImgDir, 'img'), { recursive: true });
          const b8ImgState = join(b8ImgDir, '.craft-guide.json');
          writeFileSync(b8ImgState, readFileSync(state, 'utf8'));
          const b8ImgFile = join(b8ImgDir, 'img/hero.svg');
          writeFileSync(b8ImgFile, '<svg xmlns="http://www.w3.org/2000/svg" width="80" height="80"><rect width="80" height="80" fill="#183a2c"/></svg>');
          const b8ImgPage = join(b8ImgDir, 'index.html');
          const mkImgHtml = unused => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>/* tokens:start */
            :root { --bg: #faf9f6; --fg: #14171a; --accent: #1d4ed8; --font-body: Arial, sans-serif; --text-base: 16px;${unused ? ' ' + unused : ''} }
            /* tokens:end */
            body{margin:0;padding:24px;background:var(--bg);color:var(--fg);font-family:var(--font-body);font-size:var(--text-base)}h1{color:var(--accent)}</style></head>
            <body><main><h1>Club</h1><img src="img/hero.svg" width="80" height="80" alt="Board"></main></body></html>`;
          writeFileSync(b8ImgPage, mkImgHtml('--unused-tmp: #999999;'));
          const vdWithImg = computeVisualDigest(b8ImgPage);
          const runB8 = async (pagePath, stPath, extraArgs) => {
            let raw = '';
            const origLog = console.log;
            console.log = v => { raw = String(v); };
            try {
              const status = await verify([pagePath, '--state', stPath, '--width', '1440', '--wait', '0', ...extraArgs]);
              return { status, data: JSON.parse(raw) };
            } finally { console.log = origLog; }
          };
          const b8Full1 = await runB8(b8ImgPage, b8ImgState, ['--stage', 'full']);
          assert.equal(b8Full1.data.counts.renderErrors, 0);
          assert.equal(b8Full1.data.counts.unresolvedReviews, 0);
          writeFileSync(b8ImgPage, mkImgHtml(''));
          rmSync(b8ImgFile);
          assert.notEqual(computeVisualDigest(b8ImgPage), vdWithImg, 'B8(1): deleting local img/hero.svg changes visualDigest');
          const b8ImgInc = await runB8(b8ImgPage, b8ImgState, ['--only', 'tokens']);
          assert.equal(b8ImgInc.status, 0);
          assert.equal(b8ImgInc.data.incrementalConfirmed, false, 'B8(1): deleted local image prevents incrementalConfirmed');

          // B8(2): changing a token dynamically assembled in JS changes visualDigest and prevents incrementalConfirmed.
          const b8JsDir = join(work, 'b8-js');
          mkdirSync(b8JsDir, { recursive: true });
          const b8JsState = join(b8JsDir, '.craft-guide.json');
          writeFileSync(b8JsState, readFileSync(state, 'utf8'));
          const b8JsPage = join(b8JsDir, 'index.html');
          const mkJsHtml = (dynColor, unused = '') => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>/* tokens:start */
            :root { --bg: #faf9f6; --fg: #14171a; --accent: #1d4ed8; --tone-warm: ${dynColor}; --font-body: Arial, sans-serif; --text-base: 16px;${unused ? ' ' + unused : ''} }
            /* tokens:end */
            body{margin:0;padding:24px;background:var(--bg);color:var(--fg);font-family:var(--font-body);font-size:var(--text-base)}h1{color:var(--accent)}</style></head>
            <body><main><h1>Dynamic JS</h1><p id="out">Ready</p></main>
            <script>const k = 'warm'; const c = getComputedStyle(document.documentElement).getPropertyValue('--tone-' + k).trim(); document.getElementById('out').style.borderLeftColor = c;</script></body></html>`;
          writeFileSync(b8JsPage, mkJsHtml('#b88d44', '--unused-js-extra: #333333;'));
          const vdJsBefore = computeVisualDigest(b8JsPage);
          const b8JsFull = await runB8(b8JsPage, b8JsState, ['--stage', 'full']);
          assert.equal(b8JsFull.data.counts.renderErrors, 0);
          writeFileSync(b8JsPage, mkJsHtml('#0f766e', ''));
          assert.notEqual(computeVisualDigest(b8JsPage), vdJsBefore, 'B8(2): editing JS-assembled custom property changes visualDigest');
          const b8JsInc = await runB8(b8JsPage, b8JsState, ['--only', 'tokens']);
          assert.equal(b8JsInc.data.incrementalConfirmed, false, 'B8(2): JS-assembled token value edit prevents incrementalConfirmed');

          // B8(3): changing a token referenced inside `@container style(...)` changes visualDigest and prevents incrementalConfirmed.
          const b8ContDir = join(work, 'b8-container');
          mkdirSync(b8ContDir, { recursive: true });
          const b8ContState = join(b8ContDir, '.craft-guide.json');
          writeFileSync(b8ContState, readFileSync(state, 'utf8'));
          const b8ContPage = join(b8ContDir, 'index.html');
          const mkContHtml = (modeVal, unused = '') => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>/* tokens:start */
            :root { --bg: #faf9f6; --fg: #14171a; --accent: #1d4ed8; --band-tone: ${modeVal}; --font-body: Arial, sans-serif; --text-base: 16px;${unused ? ' ' + unused : ''} }
            /* tokens:end */
            body{margin:0;padding:24px;background:var(--bg);color:var(--fg);font-family:var(--font-body);font-size:var(--text-base)}
            .wrap{container-type:inline-size}@container style(--band-tone: warm){h1{color:var(--accent)}}</style></head>
            <body><main class="wrap"><h1>Container Style Query</h1></main></body></html>`;
          writeFileSync(b8ContPage, mkContHtml('warm', '--unused-cont-extra: #333333;'));
          const vdContBefore = computeVisualDigest(b8ContPage);
          const b8ContFull = await runB8(b8ContPage, b8ContState, ['--stage', 'full']);
          assert.equal(b8ContFull.data.counts.renderErrors, 0);
          writeFileSync(b8ContPage, mkContHtml('cool', ''));
          assert.notEqual(computeVisualDigest(b8ContPage), vdContBefore, 'B8(3): editing @container style(--band-tone) token changes visualDigest');
          const b8ContInc = await runB8(b8ContPage, b8ContState, ['--only', 'tokens']);
          assert.equal(b8ContInc.data.incrementalConfirmed, false, 'B8(3): @container style() token edit prevents incrementalConfirmed');
        }

        // B9 regression: incrementalConfirmed MUST be false when:
        // (1) render viewport height or any option differs (e.g., --height 844 vs --height 600);
        // (2) any overview PNG or strip PNG from the prior full run was deleted from disk.
        {
          const b9Dir = join(work, 'b9-artifacts');
          mkdirSync(b9Dir, { recursive: true });
          const b9State = join(b9Dir, '.craft-guide.json');
          writeFileSync(b9State, readFileSync(state, 'utf8'));
          const b9Page = join(b9Dir, 'index.html');
          const runB9 = async (extraArgs) => {
            let raw = '';
            const origLog = console.log;
            console.log = v => { raw = String(v); };
            try {
              const status = await verify([b9Page, '--state', b9State, '--wait', '0', ...extraArgs]);
              const data = JSON.parse(raw);
              return { status, data, summary: JSON.parse(readFileSync(data.report, 'utf8')) };
            } finally { console.log = origLog; }
          };

          // B9(1): height mismatch 390x844 vs 390x600.
          writeFileSync(b9Page, makeB6Html({ extraUnused: '--unused-h: #999999;' }));
          const b9FullH = await runB9(['--stage', 'full', '--width', '390', '--height', '844']);
          assert.equal(b9FullH.data.counts.renderErrors, 0);
          assert.equal(b9FullH.data.counts.unresolvedReviews, 0);
          writeFileSync(b9Page, makeB6Html({ extraUnused: '' }));
          const b9WrongHeight = await runB9(['--only', 'tokens', '--width', '390', '--height', '600']);
          assert.equal(b9WrongHeight.status, 0);
          assert.equal(b9WrongHeight.data.incrementalConfirmed, false, 'B9(1): --height 600 must NOT reuse 390x844 full run');
          const b9RightHeight = await runB9(['--only', 'tokens', '--width', '390', '--height', '844']);
          assert.equal(b9RightHeight.status, 0);
          assert.equal(b9RightHeight.data.incrementalConfirmed, true, 'B9(1): exact matching --height 844 confirms incrementally');

          // B9(2a): deleting a strip PNG invalidates incrementalConfirmed.
          const firstStripPath = b9FullH.summary.frames[0]?.strips?.[1]?.screenshot ?? b9FullH.summary.frames[0]?.strips?.[0]?.screenshot;
          assert.ok(firstStripPath && existsSync(firstStripPath), 'B9(2a): strip PNG exists before deletion');
          rmSync(firstStripPath);
          const b9MissingStrip = await runB9(['--only', 'tokens', '--width', '390', '--height', '844']);
          assert.equal(b9MissingStrip.status, 0);
          assert.equal(b9MissingStrip.data.incrementalConfirmed, false, 'B9(2a): deleted strip PNG prevents incrementalConfirmed');

          // B9(2b): deleting an overview PNG invalidates incrementalConfirmed.
          writeFileSync(b9Page, makeB6Html({ extraUnused: '--unused-ov: #777777;' }));
          const b9FullOv = await runB9(['--stage', 'full', '--width', '1440']);
          assert.equal(b9FullOv.data.counts.renderErrors, 0);
          assert.ok(b9FullOv.data.overview && existsSync(b9FullOv.data.overview), 'B9(2b): overview PNG exists before deletion');
          writeFileSync(b9Page, makeB6Html({ extraUnused: '' }));
          rmSync(b9FullOv.data.overview);
          const b9MissingOv = await runB9(['--only', 'tokens', '--width', '1440']);
          assert.equal(b9MissingOv.status, 0);
          assert.equal(b9MissingOv.data.incrementalConfirmed, false, 'B9(2b): deleted overview PNG prevents incrementalConfirmed');
        }

        // B11–B13 regression: 3 deterministic hashes (artifact directory manifest, verifyProfileDigest, artifactHashes):
        // B11: deleting img/hall.png loaded only via app.js changes visualDigest -> incrementalConfirmed=false.
        // B12: changing --wait (0 vs 1800), editing scenario.json content, or editing --contract content -> incrementalConfirmed=false.
        // B13: truncating (0 bytes) or replacing frame-1440-s1.png with different bytes -> incrementalConfirmed=false.
        {
          // B11: JS-loaded image img/hall.png deleted from artifact dir.
          const b11Dir = join(work, 'b11-js-img');
          mkdirSync(join(b11Dir, 'img'), { recursive: true });
          const b11State = join(b11Dir, '.craft-guide.json');
          writeFileSync(b11State, readFileSync(state, 'utf8'));
          const b11Img = join(b11Dir, 'img/hall.png');
          // Valid 1x1 PNG so <img> decodes cleanly without broken-image error during full run.
          const tinyPng = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64');
          writeFileSync(b11Img, tinyPng);
          writeFileSync(join(b11Dir, 'app.js'), 'const im=document.createElement("img");im.src="img/hall.png";im.width=80;im.height=80;im.alt="Hall";document.getElementById("slot").appendChild(im);\n');
          const b11Page = join(b11Dir, 'index.html');
          const mkB11Html = unused => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>/* tokens:start */
            :root { --bg: #faf9f6; --fg: #14171a; --accent: #1d4ed8; --font-body: Arial, sans-serif; --text-base: 16px;${unused ? ' ' + unused : ''} }
            /* tokens:end */
            body{margin:0;padding:24px;background:var(--bg);color:var(--fg);font-family:var(--font-body);font-size:var(--text-base)}h1{color:var(--accent)}</style></head>
            <body><main><h1>Hall</h1><div id="slot"></div></main><script src="app.js"></script></body></html>`;
          writeFileSync(b11Page, mkB11Html('--unused-b11: #555555;'));
          const vdB11Before = computeVisualDigest(b11Page);
          const runSimple = async (pagePath, stPath, extraArgs) => {
            let raw = '';
            const origLog = console.log;
            console.log = v => { raw = String(v); };
            try {
              const status = await verify([pagePath, '--state', stPath, ...extraArgs]);
              const data = JSON.parse(raw);
              return { status, data, summary: JSON.parse(readFileSync(data.report, 'utf8')) };
            } finally { console.log = origLog; }
          };
          const b11Full = await runSimple(b11Page, b11State, ['--stage', 'full', '--width', '1440', '--wait', '0']);
          assert.equal(b11Full.data.counts.renderErrors, 0);
          assert.equal(b11Full.data.counts.unresolvedReviews, 0);
          writeFileSync(b11Page, mkB11Html(''));
          rmSync(b11Img);
          assert.notEqual(computeVisualDigest(b11Page), vdB11Before, 'B11: deleting JS-loaded img/hall.png changes visualDigest');
          const b11Inc = await runSimple(b11Page, b11State, ['--only', 'tokens', '--width', '1440', '--wait', '0']);
          assert.equal(b11Inc.status, 0);
          assert.equal(b11Inc.data.incrementalConfirmed, false, 'B11: deleted JS-loaded img/hall.png blocks incrementalConfirmed');

          // B12: --wait (0 vs 1800), scenario.json content change, and --contract content change.
          const b12Dir = join(work, 'b12-profile');
          const b12CfgDir = join(work, 'b12-configs');
          mkdirSync(b12Dir, { recursive: true });
          mkdirSync(b12CfgDir, { recursive: true });
          const b12State = join(b12Dir, '.craft-guide.json');
          writeFileSync(b12State, readFileSync(state, 'utf8'));
          const b12Page = join(b12Dir, 'index.html');
          const b12Contract = join(b12CfgDir, 'contract.json');
          const b12Scenario = join(b12CfgDir, 'scenario.json');
          writeFileSync(b12Contract, JSON.stringify({ version: 1, checks: [{ selector: 'h1', textIncludes: 'Chess Hall' }] }));
          writeFileSync(b12Scenario, JSON.stringify({ version: 1, apply: 'preview.render', input: { title: 'Chess Hall' } }));
          writeFileSync(b12Page, makeB6Html({ extraUnused: '--unused-b12: #666666;' }));
          const b12FullWait = await runSimple(b12Page, b12State, ['--stage', 'full', '--width', '1440', '--wait', '0', '--contract', b12Contract]);
          assert.equal(b12FullWait.data.counts.renderErrors, 0);
          assert.equal(b12FullWait.data.counts.unresolvedReviews, 0);
          writeFileSync(b12Page, makeB6Html({ extraUnused: '' }));

          // Exact same profile confirms incrementally.
          const b12Match = await runSimple(b12Page, b12State, ['--only', 'tokens', '--width', '1440', '--wait', '0', '--contract', b12Contract]);
          assert.equal(b12Match.status, 0);
          assert.equal(b12Match.data.incrementalConfirmed, true, 'B12: matching --wait and --contract confirms incrementally');

          // Changing --wait 0 -> 1800 invalidates verifyProfileDigest.
          const b12DiffWait = await runSimple(b12Page, b12State, ['--only', 'tokens', '--width', '1440', '--wait', '1800', '--contract', b12Contract]);
          assert.equal(b12DiffWait.status, 0);
          assert.equal(b12DiffWait.data.incrementalConfirmed, false, 'B12: changing --wait 0 -> 1800 blocks incrementalConfirmed');

          // Editing contract.json content invalidates verifyProfileDigest.
          writeFileSync(b12Contract, JSON.stringify({ version: 1, checks: [{ selector: 'h1', textIncludes: 'Chess Hall' }, { selector: 'h2', textIncludes: 'Act 2' }] }));
          const b12DiffContract = await runSimple(b12Page, b12State, ['--only', 'tokens', '--width', '1440', '--wait', '0', '--contract', b12Contract]);
          assert.equal(b12DiffContract.status, 0);
          assert.equal(b12DiffContract.data.incrementalConfirmed, false, 'B12: editing contract.json content blocks incrementalConfirmed');

          // Editing scenario.json content invalidates verifyProfileDigest (verified with --scenario fixture).
          const b12ScenPage = join(b12Dir, 'scen.html');
          const mkScenHtml = unused => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>/* tokens:start */
            :root { --bg: #faf9f6; --fg: #14171a; --accent: #1d4ed8; --font-body: Arial, sans-serif; --text-base: 16px;${unused ? ' ' + unused : ''} }
            /* tokens:end */
            body{margin:0;padding:24px;background:var(--bg);color:var(--fg);font-family:var(--font-body);font-size:var(--text-base)}h1{color:var(--accent)}</style></head>
            <body><main><h1 id="t">Init</h1></main><script>window.preview={render(input){document.getElementById('t').textContent=input.title;}};</script></body></html>`;
          writeFileSync(b12ScenPage, mkScenHtml('--unused-sc: #444444;'));
          const b12FullScen = await runSimple(b12ScenPage, b12State, ['--stage', 'full', '--width', '1440', '--wait', '0', '--scenario', b12Scenario]);
          assert.equal(b12FullScen.data.counts.renderErrors, 0);
          assert.equal(b12FullScen.data.counts.checkFailures, 0);
          writeFileSync(b12ScenPage, mkScenHtml(''));
          const b12ScenOk = await runSimple(b12ScenPage, b12State, ['--only', 'tokens', '--width', '1440', '--wait', '0', '--scenario', b12Scenario]);
          assert.equal(b12ScenOk.status, 0);
          assert.equal(b12ScenOk.data.incrementalConfirmed, true, 'B12: unchanged scenario.json confirms incrementally');
          writeFileSync(b12Scenario, JSON.stringify({ version: 1, apply: 'preview.render', input: { title: 'Changed Scenario Title' } }));
          const b12DiffScen = await runSimple(b12ScenPage, b12State, ['--only', 'tokens', '--width', '1440', '--wait', '0', '--scenario', b12Scenario]);
          assert.equal(b12DiffScen.status, 0);
          assert.equal(b12DiffScen.data.incrementalConfirmed, false, 'B12: editing scenario.json content blocks incrementalConfirmed');

          // B13: truncating (0 bytes) or replacing frame-1440-s1.png with forged bytes invalidates artifactHashes.
          const b13Dir = join(work, 'b13-tamper');
          mkdirSync(b13Dir, { recursive: true });
          const b13State = join(b13Dir, '.craft-guide.json');
          writeFileSync(b13State, readFileSync(state, 'utf8'));
          const b13Page = join(b13Dir, 'index.html');
          writeFileSync(b13Page, makeB6Html({ extraUnused: '--unused-b13: #888888;' }));
          const b13Full = await runSimple(b13Page, b13State, ['--stage', 'full', '--width', '1440', '--wait', '0']);
          assert.equal(b13Full.data.counts.renderErrors, 0);
          const s1Path = b13Full.summary.frames[0]?.strips?.[0]?.screenshot;
          assert.ok(s1Path && existsSync(s1Path) && b13Full.summary.artifactHashes?.[s1Path], 'B13: frame-1440-s1.png hash recorded in summary.artifactHashes');
          const origS1Bytes = readFileSync(s1Path);
          writeFileSync(b13Page, makeB6Html({ extraUnused: '' }));

          // Truncate to 0 bytes -> must NOT confirm incrementally.
          writeFileSync(s1Path, Buffer.alloc(0));
          const b13Trunc = await runSimple(b13Page, b13State, ['--only', 'tokens', '--width', '1440', '--wait', '0']);
          assert.equal(b13Trunc.status, 0);
          assert.equal(b13Trunc.data.incrementalConfirmed, false, 'B13(a): 0-byte truncated frame-1440-s1.png blocks incrementalConfirmed');

          // Replace with different valid PNG bytes -> must NOT confirm incrementally.
          writeFileSync(s1Path, tinyPng);
          const b13Forged = await runSimple(b13Page, b13State, ['--only', 'tokens', '--width', '1440', '--wait', '0']);
          assert.equal(b13Forged.status, 0);
          assert.equal(b13Forged.data.incrementalConfirmed, false, 'B13(b): tampered/replaced frame-1440-s1.png blocks incrementalConfirmed');

          // Restoring original bytes restores incrementalConfirmed=true.
          writeFileSync(s1Path, origS1Bytes);
          const b13Restored = await runSimple(b13Page, b13State, ['--only', 'tokens', '--width', '1440', '--wait', '0']);
          assert.equal(b13Restored.status, 0);
          assert.equal(b13Restored.data.incrementalConfirmed, true, 'B13(c): intact original frame-1440-s1.png confirms incrementally');

          // B14(a): deleting .assets/hall.png inside a hidden asset directory invalidates visualDigest -> incrementalConfirmed=false.
          const b14HidDir = join(work, 'b14-hidden-assets');
          mkdirSync(join(b14HidDir, '.assets'), { recursive: true });
          const b14HidState = join(b14HidDir, '.craft-guide.json');
          writeFileSync(b14HidState, readFileSync(state, 'utf8'));
          const b14HidImg = join(b14HidDir, '.assets/hall.png');
          writeFileSync(b14HidImg, tinyPng);
          const b14HidPage = join(b14HidDir, 'index.html');
          const mkB14Html = (imgSrc, unused = '') => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>/* tokens:start */
            :root { --bg: #faf9f6; --fg: #14171a; --accent: #1d4ed8; --font-body: Arial, sans-serif; --text-base: 16px;${unused ? ' ' + unused : ''} }
            /* tokens:end */
            body{margin:0;padding:24px;background:var(--bg);color:var(--fg);font-family:var(--font-body);font-size:var(--text-base)}h1{color:var(--accent)}</style></head>
            <body><main><h1>Hall</h1><img src="${imgSrc}" width="80" height="80" alt="Hall"></main></body></html>`;
          writeFileSync(b14HidPage, mkB14Html('.assets/hall.png', '--unused-b14a: #555555;'));
          const vdB14HidBefore = computeVisualDigest(b14HidPage);
          const b14HidFull = await runSimple(b14HidPage, b14HidState, ['--stage', 'full', '--width', '1440', '--wait', '0']);
          assert.equal(b14HidFull.data.counts.renderErrors, 0);
          writeFileSync(b14HidPage, mkB14Html('.assets/hall.png', ''));
          rmSync(b14HidImg);
          assert.notEqual(computeVisualDigest(b14HidPage), vdB14HidBefore, 'B14(a): deleting .assets/hall.png changes visualDigest');
          const b14HidInc = await runSimple(b14HidPage, b14HidState, ['--only', 'tokens', '--width', '1440', '--wait', '0']);
          assert.equal(b14HidInc.status, 0);
          assert.equal(b14HidInc.data.incrementalConfirmed, false, 'B14(a): deleted .assets/hall.png blocks incrementalConfirmed');

          // B14(b): deleting directory symlink img -> assets (while assets/hall.png stays intact) invalidates visualDigest -> incrementalConfirmed=false.
          const b14SymDir = join(work, 'b14-symlink-dir');
          mkdirSync(join(b14SymDir, 'assets'), { recursive: true });
          const b14SymState = join(b14SymDir, '.craft-guide.json');
          writeFileSync(b14SymState, readFileSync(state, 'utf8'));
          writeFileSync(join(b14SymDir, 'assets/hall.png'), tinyPng);
          const b14ImgLink = join(b14SymDir, 'img');
          symlinkSync('assets', b14ImgLink);
          const b14SymPage = join(b14SymDir, 'index.html');
          writeFileSync(b14SymPage, mkB14Html('img/hall.png', '--unused-b14b: #555555;'));
          const vdB14SymBefore = computeVisualDigest(b14SymPage);
          const b14SymFull = await runSimple(b14SymPage, b14SymState, ['--stage', 'full', '--width', '1440', '--wait', '0']);
          assert.equal(b14SymFull.data.counts.renderErrors, 0);
          writeFileSync(b14SymPage, mkB14Html('img/hall.png', ''));
          rmSync(b14ImgLink);
          assert.notEqual(computeVisualDigest(b14SymPage), vdB14SymBefore, 'B14(b): deleting symlink img -> assets changes visualDigest');
          const b14SymInc = await runSimple(b14SymPage, b14SymState, ['--only', 'tokens', '--width', '1440', '--wait', '0']);
          assert.equal(b14SymInc.status, 0);
          assert.equal(b14SymInc.data.incrementalConfirmed, false, 'B14(b): deleted img -> assets symlink blocks incrementalConfirmed');

          // B15: full run with --click '#tap' --strips-near-click must NOT be reused by --only tokens --click '#tap' (without --strips-near-click).
          const b15Dir = join(work, 'b15-flags');
          mkdirSync(b15Dir, { recursive: true });
          const b15State = join(b15Dir, '.craft-guide.json');
          writeFileSync(b15State, readFileSync(state, 'utf8'));
          const b15Page = join(b15Dir, 'index.html');
          const mkB15Html = unused => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>/* tokens:start */
            :root { --bg: #faf9f6; --fg: #14171a; --surface: #ffffff; --accent: #1d4ed8; --font-body: Arial, sans-serif; --text-base: 16px; --text-hero: 36px;${unused ? ' ' + unused : ''} }
            /* tokens:end */
            *{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--fg);font-family:var(--font-body);font-size:var(--text-base);line-height:1.5}
            section{min-height:920px;padding:32px;background:var(--surface);border-bottom:1px solid var(--fg)}
            h1{color:var(--accent);font-size:var(--text-hero);margin:0 0 12px}
            button{min-height:44px;padding:8px 18px;background:var(--accent);color:var(--surface);border:0}</style></head>
            <body><main>
              <section><h1>Act 1</h1><p>Top band.</p></section>
              <section><h2>Act 2</h2><button id="tap" type="button">Reveal</button><p id="msg" hidden>Shown</p></section>
              <section><h2>Act 3</h2><p>Lower band.</p></section>
              <section><h2>Act 4</h2><p>Closing band.</p></section>
            </main><script>document.getElementById('tap').onclick=()=>{document.getElementById('msg').hidden=false;};</script></body></html>`;
          writeFileSync(b15Page, mkB15Html('--unused-b15: #777777;'));
          const b15Full = await runSimple(b15Page, b15State, ['--stage', 'full', '--width', '1440', '--wait', '0', '--click', '#tap', '--strips-near-click']);
          assert.equal(b15Full.data.counts.renderErrors, 0);
          assert.equal(b15Full.data.counts.unresolvedReviews, 0);
          writeFileSync(b15Page, mkB15Html(''));
          const b15Mismatch = await runSimple(b15Page, b15State, ['--only', 'tokens', '--width', '1440', '--wait', '0', '--click', '#tap']);
          assert.equal(b15Mismatch.status, 0);
          assert.equal(b15Mismatch.data.incrementalConfirmed, false, 'B15: dropping --strips-near-click prevents reusing partial-strip full run');
          const b15Exact = await runSimple(b15Page, b15State, ['--only', 'tokens', '--width', '1440', '--wait', '0', '--click', '#tap', '--strips-near-click']);
          assert.equal(b15Exact.status, 0);
          assert.equal(b15Exact.data.incrementalConfirmed, true, 'B15: exact matching --click #tap --strips-near-click confirms incrementally');

          // B16(a): deleting an unused custom property containing url("img/hall.png") while img/hall.png stays on disk -> incrementalConfirmed=true.
          const b16UrlDir = join(work, 'b16-unused-url-token');
          mkdirSync(join(b16UrlDir, 'img'), { recursive: true });
          const b16UrlState = join(b16UrlDir, '.craft-guide.json');
          writeFileSync(b16UrlState, readFileSync(state, 'utf8'));
          const b16UrlImg = join(b16UrlDir, 'img/hall.png');
          writeFileSync(b16UrlImg, tinyPng);
          const b16UrlPage = join(b16UrlDir, 'index.html');
          const mkB16UrlHtml = (unused = '') => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>/* tokens:start */
            :root { --bg: #faf9f6; --fg: #14171a; --accent: #1d4ed8; --font-body: Arial, sans-serif; --text-base: 16px;${unused ? ' ' + unused : ''} }
            /* tokens:end */
            body{margin:0;padding:24px;background:var(--bg);color:var(--fg);font-family:var(--font-body);font-size:var(--text-base)}h1{color:var(--accent)}</style></head>
            <body><main><h1>Hall</h1><p>Quiet reading room.</p></main></body></html>`;
          writeFileSync(b16UrlPage, mkB16UrlHtml('--hero-image: url("img/hall.png");'));
          const vdB16UrlBefore = computeVisualDigest(b16UrlPage);
          const b16UrlFull = await runSimple(b16UrlPage, b16UrlState, ['--stage', 'full', '--width', '1440', '--wait', '0']);
          assert.equal(b16UrlFull.data.counts.renderErrors, 0);
          assert.equal(b16UrlFull.data.counts.unresolvedReviews, 0);
          writeFileSync(b16UrlPage, mkB16UrlHtml(''));
          assert.equal(computeVisualDigest(b16UrlPage), vdB16UrlBefore, 'B16(a): deleting unused --hero-image: url("img/hall.png") keeps visualDigest identical when img/hall.png stays intact');
          const b16UrlInc = await runSimple(b16UrlPage, b16UrlState, ['--only', 'tokens', '--width', '1440', '--wait', '0']);
          assert.equal(b16UrlInc.status, 0);
          assert.equal(b16UrlInc.data.incrementalConfirmed, true, 'B16(a): deleting unused --hero-image: url("img/hall.png") confirms incrementally');
          // Sanity: deleting img/hall.png itself still invalidates visualDigest -> incrementalConfirmed=false.
          rmSync(b16UrlImg);
          assert.notEqual(computeVisualDigest(b16UrlPage), vdB16UrlBefore, 'B16(a): deleting img/hall.png itself still changes visualDigest');
          const b16UrlDeletedAsset = await runSimple(b16UrlPage, b16UrlState, ['--only', 'tokens', '--width', '1440', '--wait', '0']);
          assert.equal(b16UrlDeletedAsset.status, 0);
          assert.equal(b16UrlDeletedAsset.data.incrementalConfirmed, false, 'B16(a): deleting img/hall.png blocks incrementalConfirmed');

          // B16(b): deleting an unused custom property inside a symlinked CSS file (tokens.css -> shared/tokens.css) -> incrementalConfirmed=true.
          const b16SymDir = join(work, 'b16-symlink-css');
          mkdirSync(join(b16SymDir, 'shared'), { recursive: true });
          const b16SymState = join(b16SymDir, '.craft-guide.json');
          writeFileSync(b16SymState, readFileSync(state, 'utf8'));
          const b16SharedCss = join(b16SymDir, 'shared/tokens.css');
          const b16TokensLink = join(b16SymDir, 'tokens.css');
          const mkB16Css = (unused = '') => `/* tokens:start */\n:root { --bg: #faf9f6; --fg: #14171a; --accent: #1d4ed8; --font-body: Arial, sans-serif; --text-base: 16px;${unused ? ' ' + unused : ''} }\n/* tokens:end */\n`;
          writeFileSync(b16SharedCss, mkB16Css('--dead: #849363;'));
          symlinkSync('shared/tokens.css', b16TokensLink);
          const b16SymPage = join(b16SymDir, 'index.html');
          writeFileSync(b16SymPage, `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="./tokens.css"><style>
            body{margin:0;padding:24px;background:var(--bg);color:var(--fg);font-family:var(--font-body);font-size:var(--text-base)}h1{color:var(--accent)}</style></head>
            <body><main><h1>Symlinked Tokens</h1><p>Shared stylesheet via symlink.</p></main></body></html>`);
          const vdB16SymBefore = computeVisualDigest(b16SymPage);
          const b16SymFull = await runSimple(b16SymPage, b16SymState, ['--stage', 'full', '--width', '1440', '--wait', '0']);
          assert.equal(b16SymFull.data.counts.renderErrors, 0);
          assert.equal(b16SymFull.data.counts.unresolvedReviews, 0);
          writeFileSync(b16SharedCss, mkB16Css(''));
          assert.equal(computeVisualDigest(b16SymPage), vdB16SymBefore, 'B16(b): deleting unused --dead in tokens.css -> shared/tokens.css keeps visualDigest identical');
          const b16SymInc = await runSimple(b16SymPage, b16SymState, ['--only', 'tokens', '--width', '1440', '--wait', '0']);
          assert.equal(b16SymInc.status, 0);
          assert.equal(b16SymInc.data.incrementalConfirmed, true, 'B16(b): deleting unused --dead in symlinked tokens.css confirms incrementally');
          // Sanity: editing a used token value or removing the symlink still blocks incrementalConfirmed.
          writeFileSync(b16SharedCss, mkB16Css('').replace('#1d4ed8', '#b91c1c'));
          assert.notEqual(computeVisualDigest(b16SymPage), vdB16SymBefore, 'B16(b): editing a used token in shared/tokens.css changes visualDigest');
          const b16SymChanged = await runSimple(b16SymPage, b16SymState, ['--only', 'tokens', '--width', '1440', '--wait', '0']);
          assert.equal(b16SymChanged.status, 0);
          assert.equal(b16SymChanged.data.incrementalConfirmed, false, 'B16(b): editing a used token in symlinked tokens.css blocks incrementalConfirmed');
        }
      }

      // (b) --stage full: overview-1440.png, svg-colors -> advisory (non-blocking), planned-chapter-missing -> advisory (non-blocking).
      const fullChapterRes = await runChapterVerify();
      assert.equal(fullChapterRes.status, 0, 'full verify with svg-colors and planned-chapter-missing passes (both advisory): ' + fullChapterRes.stdout);
      assert.equal(fullChapterRes.data.passed, true);
      assert.equal(fullChapterRes.data.counts.tokenWarnings, 0, 'svg-colors is not counted in blocking tokenWarnings');
      assert.ok(fullChapterRes.summary.advisories.some(a => a.code === 'svg-colors' && a.severity === 'advisory'), 'svg-colors routed to advisories[]');
      assert.ok(fullChapterRes.summary.advisories.some(a => a.code === 'planned-chapter-missing' && a.severity === 'advisory'), 'planned-chapter-missing emitted as non-blocking advisory');
      assert.ok(fullChapterRes.data.overview && existsSync(fullChapterRes.data.overview), 'full verify generates overview-1440.png');
      assert.equal(fullChapterRes.data.frames[0].overview, fullChapterRes.data.overview);
      assert.ok(typeof fullChapterRes.data.compositionSummary === 'string' && fullChapterRes.data.compositionSummary.includes('1440×'));
      assert.ok(Array.isArray(fullChapterRes.data.flaggedStrips) && fullChapterRes.data.flaggedStrips.length > 0, 'large vertical gaps flag intersecting strips in flaggedStrips');

      // (c) Adding the promised .on-dark chapter clears planned-chapter-missing AND passes tokens + tokens-dark cleanly.
      const withDarkChapterHtml = flatSectionsHtml
        .replace('[data-theme="dark"]{--bg:#12211c;--fg:#f1f1ec;--surface:#1b2d27;--border:#2d453d;--accent:#60a5fa;--accent-on:#0f172a}',
          '[data-theme="dark"]{--bg:#12211c;--fg:#f1f1ec;--surface:#1b2d27;--border:#2d453d;--accent:#60a5fa;--accent-on:#0f172a}\n.on-dark{--bg:#12211c;--fg:#f1f1ec;--surface:#1b2d27;--border:#2d453d}')
        .replace('h1{font-size:var(--text-hero);margin:0 0 12px}', 'h1{font-size:var(--text-hero);margin:0 0 12px}.on-dark{background:var(--bg);color:var(--fg)}')
        .replace('<section><h2>Membership</h2>', '<section class="on-dark"><h2>Membership</h2>');
      writeFileSync(html, withDarkChapterHtml);
      const fulfilledChapterRes = await runChapterVerify();
      assert.equal(fulfilledChapterRes.status, 0, 'page with fulfilled .on-dark chapter + [data-theme=dark] passes full verify: ' + fulfilledChapterRes.stdout);
      assert.ok(!fulfilledChapterRes.summary.advisories.some(a => a.code === 'planned-chapter-missing'), 'planned-chapter-missing clears once contrasting chapter is present');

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
            const summary = latest?.report && existsSync(latest.report) ? JSON.parse(readFileSync(latest.report, 'utf8')) : null;
            return { status, data: latest, summary };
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
        assert.ok(paperMissEn.summary.advisories.some(a => a.code === 'planned-chapter-missing'), 'C1: .chapter-paper promise emits planned-chapter-missing when flat');
        const paperStateRu = makePaperState('paper-ru', 'Тёмная основа и одна бумажная глава для каталога');
        const paperMissRu = await runWithState(paperStateRu);
        assert.equal(paperMissRu.status, 0);
        assert.ok(paperMissRu.summary.advisories.some(a => a.code === 'planned-chapter-missing'), 'C1: Russian бумажная глава promise emits planned-chapter-missing when flat');
        const paperNegState = makePaperState('paper-neg', 'Dark nocturnal ground without .chapter-paper or paper spread');
        const paperNegRes = await runWithState(paperNegState);
        assert.equal(paperNegRes.status, 0);
        assert.ok(!paperNegRes.summary.advisories.some(a => a.code === 'planned-chapter-missing'), 'C1: explicit negation without .chapter-paper does not emit planned-chapter-missing');
        writeFileSync(html, flatDarkHtml.replace('h1{font-size:var(--text-hero);margin:0 0 12px}', 'h1{font-size:var(--text-hero);margin:0 0 12px}.chapter-paper{background:#f3f2ec;color:#111412}').replace('<section><h2>Manifesto</h2>', '<section class="chapter-paper"><h2>Manifesto</h2>'));
        const paperFulfilled = await runWithState(paperStateEn);
        assert.equal(paperFulfilled.status, 0);
        assert.ok(!paperFulfilled.summary.advisories.some(a => a.code === 'planned-chapter-missing'), 'C1: fulfilled .chapter-paper section clears planned-chapter-missing');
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
        const mobProf = tallMobVerify.summary.compositionProfile?.mobile;
        assert.ok(mobProf && mobProf.width === 390 && mobProf.documentHeight > 5600 && mobProf.viewportRatio > 6.5, `compositionProfile.mobile populated (${JSON.stringify(mobProf)})`);
        assert.match(tallMobVerify.data.compositionSummary ?? '', /mobile 390×\d+px \(\d+(?:\.\d+)?x vh\)/, 'compositionSummary includes mobile dimensions and vh ratio');
        assert.match(tallMobVerify.data.compositionSummary ?? '', /> 6\.5x vh/, 'compositionSummary includes soft hint when mobile viewportRatio > 6.5');
      }

      // Stress regression: 256 distinct-craftId small-target warnings + 4 unique colophon text-contrast + dark + tabs
      // -> inspect.mjs must NOT set truncated:true or drop text-contrast; verify.mjs stdout MUST stay <= 6,500 B,
      // deduplicate findings into topFindings (count: 256 for small-target), surface text-contrast, and generate
      // dark + tab overview sheets and flaggedStrips.
      {
        const boardBtns = Array.from({ length: 256 }, (_, i) => `<button id="sq-${i + 1}" data-craft-id="cell-${i + 1}" class="sq-btn" type="button">${i + 1}</button>`).join('');
        const stressHtml = wrap(
          ':root{--bg:#ffffff;--fg:#111111;--surface:#f8fafc;--faint:#e5e5e5;--border:#cbd5e1;--accent:#1d4ed8;--accent-on:#ffffff;--font-body:system-ui,sans-serif;--text-xs:12px}[data-theme="dark"]{--bg:#0f172a;--fg:#f1f5f9;--surface:#1e293b;--faint:#1e293b;--border:#334155;--accent:#60a5fa;--accent-on:#0f172a}',
          '*{box-sizing:border-box}body{margin:0;padding:16px;background:var(--bg);color:var(--fg);font-family:var(--font-body)}.board{display:flex;flex-wrap:wrap;gap:2px;max-width:340px}.sq-btn{width:20px;height:20px;padding:0;border:1px solid var(--border);background:var(--bg);color:var(--fg);font-size:var(--text-xs)}.tabs{display:flex;gap:8px;margin:20px 0}[role="tab"]{min-height:44px;min-width:88px;padding:8px 14px;border:1px solid var(--border);background:var(--surface);color:var(--fg)}[role="tab"][aria-selected="true"]{background:var(--accent);color:var(--accent-on)}[hidden]{display:none !important}.colophon-note{color:var(--faint);margin:6px 0}section{min-height:600px}',
          `<main>
             <section><h1>256-Cell Board</h1><div class="board">${boardBtns}</div></section>
             <section>
               <div role="tablist" class="tabs">
                 <button role="tab" id="st1" aria-selected="true" aria-controls="sp1">Live</button>
                 <button role="tab" id="st2" aria-selected="false" aria-controls="sp2">Archive</button>
               </div>
               <div id="sp1" role="tabpanel"><p>Live games view.</p></div>
               <div id="sp2" role="tabpanel" hidden><p>Archived games view.</p></div>
             </section>
             <section>
               <table style="width:100%;border-collapse:collapse"><thead><tr><th>Board</th><th>Result</th></tr></thead><tbody><tr><td>1</td><td>1-0</td></tr></tbody></table>
             </section>
             <footer>
               <p id="col-1" data-craft-id="colophon-1" class="colophon-note">Colophon contrast 1</p>
               <p id="col-2" data-craft-id="colophon-2" class="colophon-note">Colophon contrast 2</p>
               <p id="col-3" data-craft-id="colophon-3" class="colophon-note">Colophon contrast 3</p>
               <p id="col-4" data-craft-id="colophon-4" class="colophon-note">Colophon contrast 4</p>
             </footer>
           </main>
           <script>const ts=[...document.querySelectorAll('[role=tab]')];const act=b=>{ts.forEach(x=>{const on=x===b;x.setAttribute('aria-selected',String(on));document.getElementById(x.getAttribute('aria-controls')).hidden=!on;});};ts.forEach((b,i)=>{b.onclick=()=>act(b);b.onkeydown=e=>{if(e.key==='ArrowRight'||e.key==='ArrowLeft'){const n=ts[(i+(e.key==='ArrowRight'?1:-1)+ts.length)%ts.length];n.focus();act(n);}};});</script>`
        );
        writeFileSync(html, stressHtml);
        const stressRes = await runVerify();
        assert.equal(stressRes.status, 1, '256-cell stress page fails with needs-review');
        assert.equal(stressRes.data.status, 'needs-review', 'per-code cap avoids false incomplete/truncated status');
        assert.equal(stressRes.data.counts.checkFailures, 0, 'zero checkFailures even with 256 small-target warnings');
        assert.ok(stressRes.bytes <= VERIFY_STDOUT_BUDGET_BYTES, `stress stdout stays <= 6500 B (got ${stressRes.bytes} B)`);
        const smallGroup = stressRes.data.topFindings.find(f => f.code === 'small-target' && f.width === 390 && !f.state);
        assert.ok(smallGroup, 'topFindings groups all 256 distinct-craftId small-target warnings into one group');
        assert.equal(smallGroup.count, 256, `small-target group reports full count 256 including overflowCounts (got ${smallGroup.count})`);
        assert.equal(smallGroup.cappedInInspect, 216, 'small-target group reports cappedInInspect: 216');
        assert.ok(stressRes.data.topFindings.some(f => f.code === 'text-contrast'), 'unique text-contrast findings are NEVER buried by 256 small-target warnings');
        assert.ok(stressRes.data.overviews?.darkDesktop && existsSync(stressRes.data.overviews.darkDesktop), 'stress run generates overview-dark-1440.png');
        assert.ok(stressRes.data.overviews?.darkMobile && existsSync(stressRes.data.overviews.darkMobile), 'stress run generates overview-dark-390.png');
        assert.ok(stressRes.data.overviews?.tabs && existsSync(stressRes.data.overviews.tabs), 'stress run generates overview-tabs.png');
        assert.ok(Array.isArray(stressRes.data.flaggedStrips) && stressRes.data.flaggedStrips.length > 0, 'stress run computes non-empty flaggedStrips');
        assert.equal(new Set(stressRes.data.flaggedStrips).size, stressRes.data.flaggedStrips.length, 'flaggedStrips is deduplicated');
        assert.equal(stressRes.summary.frames.find(f => f.width === 390)?.overflowCounts?.['small-target'], 216, 'summary.json records overflowCounts on 390px frame');
      }

      // non-local-image error in verify.mjs + images.mjs import end-to-end remediation.
      {
        const leakArtDir = join(work, 'img-import-e2e');
        mkdirSync(leakArtDir, { recursive: true });
        const leakHtmlPath = join(leakArtDir, 'index.html');
        const leakCss = ':root{--bg:#ffffff;--fg:#111111;--font-body:system-ui,sans-serif}';
        const leakStyles = 'body{margin:0;padding:24px;background:var(--bg);color:var(--fg);font-family:var(--font-body)}img{display:block;max-width:100%;height:auto}';
        writeFileSync(leakHtmlPath, wrap(leakCss, leakStyles, '<main><h1>Photo</h1><img src="/Users/sandbox/.gemini/brain/generated-hero.png" width="320" height="200" alt="Leaked"></main>'));
        let rawLeak = '', leakData = null;
        const origLogLeak = console.log;
        console.log = v => { rawLeak = String(v); leakData = JSON.parse(rawLeak); };
        let leakStatus;
        try {
          leakStatus = await verify([leakHtmlPath, '--state', state, '--width', '1440', '--wait', '0']);
        } finally {
          console.log = origLogLeak;
        }
        assert.equal(leakStatus, 1, 'non-local-image fails verify.mjs');
        assert.equal(leakData.status, 'failed');
        assert.ok(leakData.topFindings.some(f => f.code === 'non-local-image' && f.severity === 'error'), 'non-local-image surfaced in verify topFindings');

        // Use a real PNG screenshot from that verify run as a generated source image, then import via images.mjs import!
        const srcPng = leakData.frames[0].screenshot;
        assert.ok(existsSync(srcPng), 'source PNG exists for images.mjs import test');
        const impCli = spawnSync(process.execPath, [join(skill, 'scripts/images.mjs'), 'import', srcPng, leakArtDir, '--name', '../../Hero Shot!', '--max', '800', '--format', 'jpg', '--source', 'generated'], { encoding: 'utf8' });
        assert.equal(impCli.status, 0, 'images.mjs import succeeds: ' + impCli.stderr);
        const relImported = impCli.stdout.trim().split('\n')[0].trim();
        assert.match(relImported, /^img\/hero-shot\.(?:jpg|png)$/, `sanitized relative path printed (got ${relImported})`);
        assert.ok(impCli.stdout.trim().split('\n').length <= 3, 'images.mjs import prints crisp 2-3 line summary');
        const importedAbs = join(leakArtDir, relImported);
        assert.ok(existsSync(importedAbs), 'imported image exists inside artifact img/');
        const creditsText = readFileSync(join(leakArtDir, 'img/CREDITS.md'), 'utf8');
        assert.ok(creditsText.includes(relImported) && creditsText.includes('generated'), 'img/CREDITS.md records provenance');

        writeFileSync(leakHtmlPath, wrap(leakCss, leakStyles, `<main><h1>Photo</h1><img src="${relImported}" width="320" height="200" alt="Imported"></main>`));
        let fixedData = null;
        console.log = v => { fixedData = JSON.parse(String(v)); };
        let fixedStatus;
        try {
          fixedStatus = await verify([leakHtmlPath, '--state', state, '--width', '1440', '--wait', '0']);
        } finally {
          console.log = origLogLeak;
        }
        assert.equal(fixedStatus, 0, 'replacing leaked path with images.mjs import relative path passes verify cleanly: ' + JSON.stringify(fixedData));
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
        assert.deepEqual(tokOnlyRes.summary.checks.map(c => c.name), ['tokens', 'tokens-dark'], '--only tokens runs tokens + tokens-dark only');
        assert.equal(tokOnlyRes.data.next, 'Token-only check passed; run full verify.mjs (--width 1440,390 --full) and view final PNGs before delivery.');
        assert.match(tokOnlyRes.data.report, /index-tokens--[^/]+\/summary\.json$/, '--only tokens uses index-tokens-- dir prefix');

        const darkBrokenHtml = darkOkHtml.replace('a{color:var(--accent)}', 'a{color:var(--accent)}[data-theme="dark"] a{color:var(--fg)}');
        writeFileSync(html, darkBrokenHtml);
        const tokOnlyFail = await runVerify(['--only', 'tokens']);
        assert.equal(tokOnlyFail.status, 1, '--only tokens catches dark-theme mutation-no-effect');
        assert.equal(tokOnlyFail.data.passed, false);
        assert.ok(tokOnlyFail.data.topFindings.some(d => d.check === 'tokens-dark' && d.code === 'mutation-no-effect'));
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
        assert.ok(shiftFail.summary.unresolvedReviews.some(r => r.code === 'tab-layout-shift' && r.width === 1440 && r.state === 'tab-1' && r.craftId === 'study-board'), 'catches paired study-board height shift on 1440');
        assert.ok(shiftFail.data.topFindings.some(r => r.code === 'tab-layout-shift' && r.width === 1440 && r.state === 'tab-1'), 'tab-layout-shift surfaced in compact topFindings');
        assert.ok(!shiftFail.summary.unresolvedReviews.some(r => r.code === 'tab-layout-shift' && r.craftId === 'below-footer'), 'does not falsely flag footer strictly below tab section');
        assert.ok(!shiftFail.summary.unresolvedReviews.some(r => r.code === 'tab-layout-shift' && r.width === 390), 'stacked 390px layout with unchanged top board has no false positive');

        // (a2) Valid --resolutions accepts tab-layout-shift cleanly.
        const shiftItem = shiftFail.summary.unresolvedReviews.find(r => r.code === 'tab-layout-shift');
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
        assert.ok(shiftWaived.summary.acceptedReviews.some(r => r.code === 'tab-layout-shift' && r.width === 1440 && r.state === 'tab-1'));

        // (b) Paired sibling WITHOUT data-craft-id is still caught via flex/grid sibling detection.
        writeFileSync(html, tabShiftBase('stretch', 'space-between', false, false));
        const noIdShift = await runVerify();
        assert.equal(noIdShift.status, 1, 'paired sibling without data-craft-id still triggers tab-layout-shift');
        assert.ok(noIdShift.summary.unresolvedReviews.some(r => r.code === 'tab-layout-shift' && r.width === 1440 && r.state === 'tab-1'), 'catches paired sibling without data-craft-id');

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
        assert.ok(tablistJump.summary.unresolvedReviews.some(r => r.code === 'tab-layout-shift' && r.craftId === 'study-tabs'), 'catches jumping tablist');

        // (e) R1-B1 regression: shorter first tab + taller second tab must NOT falsely flag a two-column card strictly below the tab section.
        const b1BelowCardHtml = wrap(
          ':root{--bg:#f5f2ea;--fg:#111412;--surface:#ffffff;--surface-2:#ece7dc;--border:#cfc8ba;--accent:#1f4f38;--accent-on:#ffffff;--font-body:system-ui,sans-serif;--text-hero:40px;--text-body:16px;--space-4:16px;--space-6:24px}',
          `*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--fg);font-family:var(--font-body);font-size:var(--text-body)}
           main{padding:32px;max-width:1200px;margin:0 auto}h1{font-size:var(--text-hero);margin:0 0 16px}
           .spread{display:grid;grid-template-columns:360px 1fr;gap:var(--space-6);align-items:start}
           @media (max-width:768px){.spread,.below-grid{grid-template-columns:1fr}}
           .board{background:var(--surface);border:1px solid var(--border);padding:var(--space-4);height:320px}
           .sheet{background:var(--surface);border:1px solid var(--border);padding:var(--space-4)}
           .tabs{display:flex;gap:8px;margin-bottom:12px}[role="tab"]{min-height:44px;min-width:96px;padding:8px 16px;border:1px solid var(--border);background:var(--surface-2);color:var(--fg)}
           [role="tab"][aria-selected="true"]{background:var(--accent);color:var(--accent-on);border-color:var(--accent)}
           .p-short{min-height:90px}.p-tall{min-height:520px}[hidden]{display:none !important}
           .below-grid{display:grid;grid-template-columns:1fr 1fr;gap:var(--space-6);margin-top:24px}
           .below-card{background:var(--surface);border:1px solid var(--border);padding:var(--space-4);min-height:180px}`,
          `<main>
             <h1>Growth Below Probe</h1>
             <section class="spread" data-craft-id="top-spread">
               <div class="board" data-craft-id="fixed-board"><p>Fixed board</p></div>
               <div class="sheet" data-craft-id="growing-sheet">
                 <div role="tablist" class="tabs"><button type="button" role="tab" id="b1-t1" aria-selected="true" aria-controls="b1-p1">Short</button><button type="button" role="tab" id="b1-t2" aria-selected="false" aria-controls="b1-p2">Tall</button></div>
                 <div id="b1-p1" role="tabpanel" class="p-short"><p>Short initial panel.</p></div>
                 <div id="b1-p2" role="tabpanel" class="p-tall" hidden><p>Tall second panel that pushes content below down.</p></div>
               </div>
             </section>
             <section class="below-grid">
               <article class="below-card" data-craft-id="below-left-card"><h2>Below Left</h2><p>Legitimately shifts down in normal flow.</p></article>
               <article class="below-card" data-craft-id="below-right-card"><h2>Below Right</h2><p>Legitimately shifts down in normal flow.</p></article>
             </section>
           </main>
           <script>const ts=[...document.querySelectorAll('[role=tab]')];const act=b=>{ts.forEach(x=>{const on=x===b;x.setAttribute('aria-selected',String(on));document.getElementById(x.getAttribute('aria-controls')).hidden=!on;});};ts.forEach((b,i)=>{b.onclick=()=>act(b);b.onkeydown=e=>{if(e.key==='ArrowRight'||e.key==='ArrowLeft'){const n=ts[(i+(e.key==='ArrowRight'?1:-1)+ts.length)%ts.length];n.focus();act(n);}};});</script>`
        );
        writeFileSync(html, b1BelowCardHtml);
        const b1Res = await runVerify();
        assert.equal(b1Res.status, 0, 'R1-B1: below-left-card strictly below expanding tab panel must not trigger tab-layout-shift: ' + b1Res.stdout);

        // (f) R1-B2 regression: outer <section class="tabs" data-tabs> wrapping both tab-bar and tabpanels must not be misclassified as tablist.
        const b2WrapperHtml = wrap(
          ':root{--bg:#f5f2ea;--fg:#111412;--surface:#ffffff;--surface-2:#ece7dc;--border:#cfc8ba;--accent:#1f4f38;--accent-on:#ffffff;--font-body:system-ui,sans-serif;--text-hero:40px;--text-body:16px;--space-4:16px}',
          `*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--fg);font-family:var(--font-body);font-size:var(--text-body)}
           main{padding:32px;max-width:960px;margin:0 auto}h1{font-size:var(--text-hero);margin:0 0 16px}
           .tabs{background:var(--surface);border:1px solid var(--border);padding:var(--space-4)}
           .tab-bar{display:flex;gap:8px;margin-bottom:12px}
           .tab-bar button{min-height:44px;min-width:96px;padding:8px 16px;border:1px solid var(--border);background:var(--surface-2);color:var(--fg)}
           .tab-bar button[aria-selected="true"]{background:var(--accent);color:var(--accent-on);border-color:var(--accent)}
           .wp1{min-height:360px}.wp2{min-height:140px}[hidden]{display:none !important}`,
          `<main>
             <h1>Wrapper Tabs Probe</h1>
             <section class="tabs" data-tabs data-craft-id="tabs-widget">
               <div class="tab-bar"><button type="button" id="w1" aria-selected="true" aria-controls="wp1">Overview</button><button type="button" id="w2" aria-selected="false" aria-controls="wp2">Specs</button></div>
               <div id="wp1" role="tabpanel" class="wp1"><p>Tall overview content.</p></div>
               <div id="wp2" role="tabpanel" class="wp2" hidden><p>Compact specs content.</p></div>
             </section>
           </main>
           <script>const bs=[...document.querySelectorAll('.tab-bar button')];bs.forEach(b=>b.onclick=()=>bs.forEach(x=>{const on=x===b;x.setAttribute('aria-selected',String(on));document.getElementById(x.getAttribute('aria-controls')).hidden=!on;}));</script>`
        );
        writeFileSync(html, b2WrapperHtml);
        const b2Res = await runVerify();
        assert.equal(b2Res.status, 0, 'R1-B2: outer .tabs/[data-tabs] wrapper containing tabpanels must not trigger tab-layout-shift: ' + b2Res.stdout);

        // (g) R1-B3 regression: full-width [role="tablist"] ABOVE a stretched 2-col board + tabpanel spread still catches board height shift.
        const b3WideTablistHtml = wrap(
          ':root{--bg:#f5f2ea;--fg:#111412;--surface:#ffffff;--surface-2:#ece7dc;--border:#cfc8ba;--accent:#1f4f38;--accent-on:#ffffff;--font-body:system-ui,sans-serif;--text-hero:40px;--text-body:16px;--space-4:16px;--space-6:24px}',
          `*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--fg);font-family:var(--font-body);font-size:var(--text-body)}
           main{padding:32px;max-width:1200px;margin:0 auto}h1{font-size:var(--text-hero);margin:0 0 16px}
           .wide-tabs{display:flex;gap:8px;width:100%;margin-bottom:16px}[role="tab"]{min-height:44px;min-width:96px;padding:8px 16px;border:1px solid var(--border);background:var(--surface-2);color:var(--fg)}
           [role="tab"][aria-selected="true"]{background:var(--accent);color:var(--accent-on);border-color:var(--accent)}
           .study-body{display:grid;grid-template-columns:360px 1fr;gap:var(--space-6);align-items:stretch}
           @media (max-width:768px){.study-body{grid-template-columns:1fr}}
           .board{background:var(--surface);border:1px solid var(--border);padding:var(--space-4);display:flex;flex-direction:column;justify-content:space-between}
           .p-a{min-height:420px;background:var(--surface);border:1px solid var(--border);padding:var(--space-4)}
           .p-b{min-height:140px;background:var(--surface);border:1px solid var(--border);padding:var(--space-4)}[hidden]{display:none !important}`,
          `<main>
             <h1>Wide Tablist Probe</h1>
             <section>
               <div role="tablist" class="wide-tabs"><button type="button" role="tab" id="b3-t1" aria-selected="true" aria-controls="b3-p1">Main</button><button type="button" role="tab" id="b3-t2" aria-selected="false" aria-controls="b3-p2">Short</button></div>
               <div class="study-body">
                 <div class="board" data-craft-id="study-board"><p>Board stage</p><p>Status</p></div>
                 <div id="b3-p1" role="tabpanel" class="p-a"><p>Tall main panel.</p></div>
                 <div id="b3-p2" role="tabpanel" class="p-b" hidden><p>Short panel.</p></div>
               </div>
             </section>
           </main>
           <script>const ts=[...document.querySelectorAll('[role=tab]')];const act=b=>{ts.forEach(x=>{const on=x===b;x.setAttribute('aria-selected',String(on));document.getElementById(x.getAttribute('aria-controls')).hidden=!on;});};ts.forEach((b,i)=>{b.onclick=()=>act(b);b.onkeydown=e=>{if(e.key==='ArrowRight'||e.key==='ArrowLeft'){const n=ts[(i+(e.key==='ArrowRight'?1:-1)+ts.length)%ts.length];n.focus();act(n);}};});</script>`
        );
        writeFileSync(html, b3WideTablistHtml);
        const b3Res = await runVerify();
        assert.equal(b3Res.status, 1, 'R1-B3: wide tablist above stretched board+tabpanel spread must catch tab-layout-shift');
        assert.ok(b3Res.summary.unresolvedReviews.some(r => r.code === 'tab-layout-shift' && r.width === 1440 && r.craftId === 'study-board'), 'R1-B3 catches study-board shift');

        // (h) R1-B4 regression: paired board WITHOUT data-craft-id is still caught when tablist shares a flex toolbar with a Reset button.
        const b4ToolbarHtml = wrap(
          ':root{--bg:#f5f2ea;--fg:#111412;--surface:#ffffff;--surface-2:#ece7dc;--border:#cfc8ba;--accent:#1f4f38;--accent-on:#ffffff;--font-body:system-ui,sans-serif;--text-hero:40px;--text-body:16px;--space-4:16px;--space-6:24px}',
          `*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--fg);font-family:var(--font-body);font-size:var(--text-body)}
           main{padding:32px;max-width:1200px;margin:0 auto}h1{font-size:var(--text-hero);margin:0 0 16px}
           .spread{display:grid;grid-template-columns:360px 1fr;gap:var(--space-6);align-items:stretch}
           @media (max-width:768px){.spread{grid-template-columns:1fr}}
           .board{background:var(--surface);border:1px solid var(--border);padding:var(--space-4);display:flex;flex-direction:column;justify-content:space-between}
           .sheet{background:var(--surface);border:1px solid var(--border);padding:var(--space-4)}
           .sheet-hdr{display:flex;justify-content:space-between;align-items:center;gap:12px;margin-bottom:12px}
           .tabs{display:flex;gap:8px}[role="tab"],.reset-btn{min-height:44px;min-width:72px;padding:8px 14px;border:1px solid var(--border);background:var(--surface-2);color:var(--fg)}
           [role="tab"][aria-selected="true"]{background:var(--accent);color:var(--accent-on);border-color:var(--accent)}
           .p-a{min-height:420px}.p-b{min-height:140px}[hidden]{display:none !important}`,
          `<main>
             <h1>Flex Toolbar Probe</h1>
             <section class="spread">
               <div class="board"><p>Unlabelled board stage</p><p>Status</p></div>
               <div class="sheet">
                 <div class="sheet-hdr">
                   <div role="tablist" class="tabs"><button type="button" role="tab" id="b4-t1" aria-selected="true" aria-controls="b4-p1">Main</button><button type="button" role="tab" id="b4-t2" aria-selected="false" aria-controls="b4-p2">Short</button></div>
                   <button type="button" class="reset-btn">Reset</button>
                 </div>
                 <div id="b4-p1" role="tabpanel" class="p-a"><p>Tall main panel.</p></div>
                 <div id="b4-p2" role="tabpanel" class="p-b" hidden><p>Short panel.</p></div>
               </div>
             </section>
           </main>
           <script>const ts=[...document.querySelectorAll('[role=tab]')];const act=b=>{ts.forEach(x=>{const on=x===b;x.setAttribute('aria-selected',String(on));document.getElementById(x.getAttribute('aria-controls')).hidden=!on;});};ts.forEach((b,i)=>{b.onclick=()=>act(b);b.onkeydown=e=>{if(e.key==='ArrowRight'||e.key==='ArrowLeft'){const n=ts[(i+(e.key==='ArrowRight'?1:-1)+ts.length)%ts.length];n.focus();act(n);}};});</script>`
        );
        writeFileSync(html, b4ToolbarHtml);
        const b4Res = await runVerify();
        assert.equal(b4Res.status, 1, 'R1-B4: paired board without data-craft-id beside flex toolbar must still catch tab-layout-shift');
        assert.ok(b4Res.summary.unresolvedReviews.some(r => r.code === 'tab-layout-shift' && r.width === 1440 && r.state === 'tab-1'), 'R1-B4 catches unlabelled .board shift');

        // (i) Pruned flaggedStrips + verifyWithRunner real spawnSync parity (dark + tabs + multi-width overviews + full tokens --out).
        const cleanTallTabsHtml = wrap(
          ':root{--bg:#f5f2ea;--fg:#111412;--surface:#ffffff;--border:#cfc8ba;--accent:#1f4f38;--accent-on:#ffffff;--font-body:system-ui,sans-serif;--text-hero:44px;--text-body:16px;--space-4:16px;--space-6:24px}[data-theme="dark"]{--bg:#121413;--fg:#f2efe8;--surface:#1b1f1d;--border:#343b37;--accent:#66c295;--accent-on:#0b130f}',
          `*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--fg);font-family:var(--font-body);font-size:var(--text-body)}
           header,section{padding:var(--space-6);max-width:1120px;margin:0 auto}
           .hero{min-height:920px;display:flex;flex-direction:column;justify-content:center;gap:var(--space-4)}
           @media (prefers-reduced-motion: no-preference){.hero h1{animation:hero-rise 720ms ease-out both}}
           @keyframes hero-rise{from{opacity:0;transform:translateY(16px)}to{opacity:1;transform:translateY(0)}}
           h1{font-size:var(--text-hero);margin:0}
           .tabs{display:flex;gap:8px;margin-bottom:var(--space-4)}
           [role="tab"]{min-height:44px;min-width:96px;padding:8px 16px;border:1px solid var(--border);background:var(--surface);color:var(--fg)}
           [role="tab"][aria-selected="true"]{background:var(--accent);color:var(--accent-on);border-color:var(--accent)}
           [role="tabpanel"]{min-height:220px;padding:var(--space-4);border:1px solid var(--border);background:var(--surface)}
           [hidden]{display:none !important}
           .specs{min-height:640px}table{width:100%;border-collapse:collapse}th,td{padding:8px;border-bottom:1px solid var(--border);text-align:left}`,
          `<main>
             <section class="hero">
               <h1>Pruned Flagged Strips & Runner Parity</h1>
               <p>Clean multi-section page with opening hero, interactive tabs, dark mode, and a lower spec table.</p>
               <svg width="240" height="90" viewBox="0 0 240 90" role="img" aria-label="Hero waveform"><rect x="4" y="4" width="232" height="82" fill="none" stroke="currentColor" stroke-width="2"/><path d="M12 45 Q60 10 120 45 T228 45" fill="none" stroke="currentColor" stroke-width="2"/></svg>
             </section>
             <section>
               <div role="tablist" class="tabs"><button type="button" role="tab" id="pt-1" aria-selected="true" aria-controls="pp-1">Acoustic</button><button type="button" role="tab" id="pt-2" aria-selected="false" aria-controls="pp-2">Materials</button></div>
               <div id="pp-1" role="tabpanel"><p>Measured RT60 across 125 Hz to 4 kHz octave bands.</p></div>
               <div id="pp-2" role="tabpanel" hidden><p>Quarter-sawn Douglas fir slats over mineral wool backing.</p></div>
             </section>
             <section class="specs">
               <h2>Specifications</h2>
               <table><thead><tr><th>Band</th><th>Target</th></tr></thead><tbody><tr><td>250 Hz</td><td>0.65 s</td></tr><tr><td>1 kHz</td><td>0.58 s</td></tr></tbody></table>
             </section>
           </main>
           <script>const ts=[...document.querySelectorAll('[role=tab]')];const act=b=>{ts.forEach(x=>{const on=x===b;x.setAttribute('aria-selected',String(on));document.getElementById(x.getAttribute('aria-controls')).hidden=!on;});};ts.forEach((b,i)=>{b.onclick=()=>act(b);b.onkeydown=e=>{if(e.key==='ArrowRight'||e.key==='ArrowLeft'){const n=ts[(i+(e.key==='ArrowRight'?1:-1)+ts.length)%ts.length];n.focus();act(n);}};});</script>`
        );
        writeFileSync(html, cleanTallTabsHtml);
        const cleanTallRes = await runVerify();
        assert.equal(cleanTallRes.status, 0, 'clean tall dark+tabs page passes: ' + cleanTallRes.stdout);
        assert.equal(cleanTallRes.data.clean, true);
        assert.ok(cleanTallRes.data.flaggedStrips.every(p => !/frame-(?:1440|390)-s1\.png$/.test(p)), `flaggedStrips excludes mandatory opening strips s1 (got ${JSON.stringify(cleanTallRes.data.flaggedStrips)})`);
        assert.ok(cleanTallRes.data.flaggedStrips.every(p => !/state-tab-/.test(p) && !/frame-dark-/.test(p)), `flaggedStrips does not re-flag clean tab/dark state strips (got ${JSON.stringify(cleanTallRes.data.flaggedStrips)})`);
        assert.ok(cleanTallRes.data.flaggedStrips.some(p => /frame-(?:1440|390)-s[2-9]\d*\.png$/.test(p)), 'flaggedStrips still flags lower primary table strip');
        assert.ok(cleanTallRes.data.overviews?.desktop && existsSync(cleanTallRes.data.overviews.desktop), 'in-process overview-1440 exists');
        assert.ok(cleanTallRes.data.overviews?.mobile && existsSync(cleanTallRes.data.overviews.mobile), 'in-process overview-390 exists');
        assert.ok(cleanTallRes.data.overviews?.darkDesktop && existsSync(cleanTallRes.data.overviews.darkDesktop), 'in-process overview-dark-1440 exists');
        assert.ok(cleanTallRes.data.overviews?.darkMobile && existsSync(cleanTallRes.data.overviews.darkMobile), 'in-process overview-dark-390 exists');
        assert.ok(cleanTallRes.data.overviews?.tabs && existsSync(cleanTallRes.data.overviews.tabs), 'in-process overview-tabs exists');

        // Real spawnSync verifyWithRunner parity: produces ALL overviews (1440, 390, dark-1440, dark-390, tabs) & full tokens.json via --out.
        let syncRaw = '', syncOut = null;
        const origLogSync = console.log;
        console.log = v => { syncRaw = String(v); syncOut = JSON.parse(syncRaw); };
        let syncStatus;
        try {
          syncStatus = verify([html, '--state', state, '--width', '1440,390', '--wait', '0'], spawnSync);
        } finally {
          console.log = origLogSync;
        }
        assert.equal(syncStatus, 0, 'verifyWithRunner(spawnSync) passes cleanly: ' + syncRaw);
        assert.ok(Buffer.byteLength(syncRaw, 'utf8') <= VERIFY_STDOUT_BUDGET_BYTES, 'verifyWithRunner stdout <= 6500 B');
        assert.ok(syncOut.overviews?.desktop && existsSync(syncOut.overviews.desktop), 'verifyWithRunner renders overview-1440.png');
        assert.ok(syncOut.overviews?.mobile && existsSync(syncOut.overviews.mobile), 'verifyWithRunner renders overview-390.png');
        assert.ok(syncOut.overviews?.darkDesktop && existsSync(syncOut.overviews.darkDesktop), 'verifyWithRunner renders overview-dark-1440.png');
        assert.ok(syncOut.overviews?.darkMobile && existsSync(syncOut.overviews.darkMobile), 'verifyWithRunner renders overview-dark-390.png');
        assert.ok(syncOut.overviews?.tabs && existsSync(syncOut.overviews.tabs), 'verifyWithRunner renders overview-tabs.png');
        const syncDiskTokens = JSON.parse(readFileSync(join(dirname(syncOut.report), 'tokens.json'), 'utf8'));
        assert.equal(syncDiskTokens.truncatedStdout, undefined, 'verifyWithRunner writes full uncapped tokens.json via --out');
        assert.ok(Array.isArray(syncDiskTokens.frames) && syncDiskTokens.frames.length === 2, 'verifyWithRunner tokens.json keeps full frames array');

        // P0: dark-first dual-theme (<html data-theme="dark">) auto-verifies opposite LIGHT polarity
        // and catches light-mode contrast regression without manual --theme light.
        const darkFirstHtml = (lightFg) =>
          `<!doctype html><html lang="en" data-theme="dark"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>/* tokens:start */\n`
          + `:root{--bg:#f8f9fa;--fg:${lightFg};--surface:#ffffff;--border:#cfd4dc;--accent:#164b35;--accent-on:#ffffff;--font-body:system-ui,sans-serif}\n`
          + `[data-theme="dark"]{--bg:#121518;--fg:#eef2f5;--surface:#1b2025;--border:#343c45;--accent:#6bd4a5;--accent-on:#0b1510}\n`
          + `/* tokens:end */\n`
          + `body{margin:0;background:var(--bg);color:var(--fg);font-family:var(--font-body);padding:24px}main{background:var(--surface);border:1px solid var(--border);padding:24px}button{min-height:44px;min-width:120px;background:var(--accent);color:var(--accent-on);border:1px solid var(--border);padding:8px 16px}</style>`
          + `<body><main><h1>Dark-First System</h1><p>Body text must pass in both polarities.</p><button type="button" data-theme-toggle id="df-toggle">Switch Theme</button></main>`
          + `<script>document.getElementById('df-toggle').onclick=()=>{const h=document.documentElement;h.setAttribute('data-theme',h.getAttribute('data-theme')==='dark'?'light':'dark');};</script></body></html>`;
        writeFileSync(html, darkFirstHtml('#cfd3d8'));
        const dfBad = await runVerify();
        assert.equal(dfBad.status, 1, 'dark-first page with broken light contrast fails verify automatically: ' + dfBad.stdout);
        assert.equal(dfBad.summary.stateCoverage.darkTheme.default, true);
        assert.equal(dfBad.summary.stateCoverage.lightTheme.checked, true);
        assert.ok(dfBad.summary.unresolvedReviews.some(r => r.code === 'text-contrast' && r.state === 'light-theme'), 'catches light-theme contrast on dark-first page');

        writeFileSync(html, darkFirstHtml('#14171b'));
        const dfGood = await runVerify();
        assert.equal(dfGood.status, 0, 'dark-first dual-theme page with valid light polarity passes cleanly: ' + dfGood.stdout);
        assert.equal(dfGood.summary.stateCoverage.darkTheme.checked, true);
        assert.equal(dfGood.summary.stateCoverage.lightTheme.checked, true);
        assert.ok(dfGood.data.overviews?.lightDesktop && existsSync(dfGood.data.overviews.lightDesktop), 'emits overview-light-1440.png');

        // P0: declared [data-theme="high-contrast"] auto-verifies WCAG AAA >= 7:1 text and >= 4.5:1 control borders.
        const hcHtml = (hcFg, hcBorder) => wrap(
          `:root{--bg:#f4f5f7;--fg:#14171b;--surface:#ffffff;--border:#868b94;--accent:#14171b;--accent-on:#ffffff;--font-body:system-ui,sans-serif}\n`
          + `[data-theme="high-contrast"]{--bg:#ffffff;--fg:${hcFg};--surface:#ffffff;--border:${hcBorder};--accent:#000000;--accent-on:#ffffff}`,
          `*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--fg);font-family:var(--font-body);padding:24px}main{background:var(--surface);border:1.5px solid var(--border);padding:24px}label{display:block;margin-bottom:6px}input{display:block;width:100%;max-width:280px;min-height:44px;padding:8px 12px;margin-bottom:12px;background:var(--surface);color:var(--fg);border:1.5px solid var(--border)}button{min-height:44px;min-width:96px;padding:8px 16px;background:var(--accent);color:var(--accent-on);border:1.5px solid var(--accent)}`,
          `<main><h1>High Contrast Spec</h1><p>AAA text contrast check.</p><label for="hc-in">Name</label><input id="hc-in" type="text" value="Ada"><button type="button">Save</button></main>`
        );
        writeFileSync(html, hcHtml('#666666', '#949494'));
        const hcBad = await runVerify();
        assert.equal(hcBad.status, 1, 'high-contrast tier catches < 7:1 text and < 4.5:1 borders: ' + hcBad.stdout);
        assert.equal(hcBad.summary.stateCoverage.highContrast.declared, true);
        assert.equal(hcBad.summary.stateCoverage.highContrast.checked, true);
        assert.ok(hcBad.summary.unresolvedReviews.some(r => r.code === 'text-contrast' && r.state === 'high-contrast'), 'flags < 7:1 text in high-contrast');
        assert.ok(hcBad.summary.unresolvedReviews.some(r => r.code === 'high-contrast-border' && r.state === 'high-contrast'), 'flags < 4.5:1 input border in high-contrast');

        writeFileSync(html, hcHtml('#000000', '#595959'));
        const hcGood = await runVerify();
        assert.equal(hcGood.status, 0, 'AAA-compliant high-contrast tier passes cleanly: ' + hcGood.stdout);
        assert.ok(hcGood.data.overviews?.highContrastDesktop && existsSync(hcGood.data.overviews.highContrastDesktop), 'emits overview-high-contrast-1440.png');

        // P0: prefers-reduced-motion: reduce CDP check catches base opacity: 0 content that vanishes when animations cancel.
        const rmBrokenHtml = wrap(
          ':root{--bg:#f8f9fa;--fg:#111315;--font-body:system-ui,sans-serif}',
          `body{margin:0;background:var(--bg);color:var(--fg);font-family:var(--font-body);padding:24px}
           .reveal{opacity:0;animation:fade-in 300ms ease forwards}
           @keyframes fade-in{to{opacity:1}}
           @media (prefers-reduced-motion: reduce){.reveal{animation:none !important}}`,
          `<main><h1 class="reveal" data-craft-id="hero-title">Hidden Under Reduced Motion</h1><p>Static copy.</p></main>`
        );
        writeFileSync(html, rmBrokenHtml);
        const rmBad = await runVerify();
        assert.equal(rmBad.status, 1, 'reduced-motion check catches content vanishing to opacity: 0: ' + rmBad.stdout);
        assert.ok(rmBad.summary.unresolvedReviews.some(r => r.code === 'reduced-motion-hidden'), 'reports reduced-motion-hidden review finding');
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

    // R1-N1: standalone button[data-tab] outside two tablists uses tabButtons zone so tablists strictly below do not false-positive.
    const n1Base = {
      regionRects: {
        scroll: { x: 0, y: 0 },
        tablists: [
          { selector: '#tl-top', craftId: 'tl-top', x: 40, y: 100, width: 300, height: 44, fixedOrSticky: false, tabSelectors: ['#a1', '#a2'], panelIds: ['pa1'] },
          { selector: '#tl-bot', craftId: 'tl-bot', x: 40, y: 700, width: 300, height: 44, fixedOrSticky: false, tabSelectors: ['#b1', '#b2'], panelIds: ['pb1'] },
        ],
        tabButtons: [
          { selector: '#standalone-tab', x: 40, y: 300, width: 120, height: 44, panelIds: ['ps1'] },
        ],
        tabpanels: [
          { id: 'ps1', selector: '#ps1', craftId: null, x: 40, y: 360, width: 400, height: 180 },
        ],
        anchors: [],
      },
    };
    const n1After = {
      regionRects: {
        scroll: { x: 0, y: 0 },
        tablists: [
          { selector: '#tl-top', craftId: 'tl-top', x: 40, y: 100, width: 300, height: 44, fixedOrSticky: false, tabSelectors: ['#a1', '#a2'], panelIds: ['pa1'] },
          { selector: '#tl-bot', craftId: 'tl-bot', x: 40, y: 820, width: 300, height: 44, fixedOrSticky: false, tabSelectors: ['#b1', '#b2'], panelIds: ['pb1'] },
        ],
        tabButtons: n1Base.regionRects.tabButtons,
        tabpanels: [
          { id: 'ps1', selector: '#ps1', craftId: null, x: 40, y: 360, width: 400, height: 300 },
        ],
        anchors: [],
      },
    };
    assert.deepEqual(detectTabLayoutShifts(n1Base, n1After, { tabSelector: '#standalone-tab', stateLabel: 'tab-1', width: 1440 }), [], 'R1-N1: lower tablist below standalone button[data-tab] is not flagged');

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
    assert.ok(runnerOut.topFindings.some(r => r.code === 'tab-layout-shift' && r.craftId === 'study-board' && r.state === 'tab-1'));
    const runnerDisk = JSON.parse(readFileSync(runnerOut.report, 'utf8'));
    assert.ok(runnerDisk.unresolvedReviews.some(r => r.code === 'tab-layout-shift' && r.craftId === 'study-board' && r.state === 'tab-1'));
  }

  // Non-browser: tokens.mjs check --out compact stdout (<= 1 KB) & uncapped stdout cap (<= 7.5 KB).
  {
    const tokScript = join(skill, 'scripts/tokens.mjs');
    const manyVars = Array.from({ length: 120 }, (_, i) => `--t-${i}: #${(0x100000 + i * 257).toString(16)};`).join('');
    const manyRules = Array.from({ length: 120 }, (_, i) => `.u${i}{color:#${(0x200000 + i * 257).toString(16)}}`).join('');
    const bigTokHtml = join(work, 'big-tokens.html');
    writeFileSync(bigTokHtml, wrap(`:root{${manyVars}}`, manyRules, '<main><h1>Big tokens</h1></main>'));
    const noBrowserEnv = { ...process.env, CHROME_PATH: join(work, 'no-browser-here') };

    const outJson = join(work, 'tokens-report.json');
    const rJsonOut = spawnSync(process.execPath, [tokScript, 'check', bigTokHtml, '--strict', '--json', '--out', outJson], { encoding: 'utf8', env: noBrowserEnv });
    assert.equal(rJsonOut.status, 1, 'tokens check --json --out exits 1 on warnings');
    assert.ok(Buffer.byteLength(rJsonOut.stdout, 'utf8') <= 1024, `tokens check --json --out stdout <= 1 KB (got ${Buffer.byteLength(rJsonOut.stdout, 'utf8')} B)`);
    const summaryJsonOut = JSON.parse(rJsonOut.stdout);
    assert.equal(summaryJsonOut.report, outJson);
    const fullDiskJson = JSON.parse(readFileSync(outJson, 'utf8'));
    assert.ok(fullDiskJson.findings.length >= 120, `full JSON on disk keeps all findings (${fullDiskJson.findings.length})`);
    assert.ok(readFileSync(outJson, 'utf8').length > 10000, 'full JSON on disk exceeds 10 KB while stdout stayed <= 1 KB');

    const outTxt = join(work, 'tokens-report.txt');
    const rTxtOut = spawnSync(process.execPath, [tokScript, 'check', bigTokHtml, '--strict', '--out', outTxt], { encoding: 'utf8', env: noBrowserEnv });
    assert.equal(rTxtOut.status, 1, 'tokens check --out exits 1 on warnings');
    assert.ok(Buffer.byteLength(rTxtOut.stdout, 'utf8') <= 1024, `tokens check --out text stdout <= 1 KB (got ${Buffer.byteLength(rTxtOut.stdout, 'utf8')} B)`);
    assert.ok(readFileSync(outTxt, 'utf8').length > 7500, 'full text report written to disk');

    const rJsonCap = spawnSync(process.execPath, [tokScript, 'check', bigTokHtml, '--strict', '--json'], { encoding: 'utf8', env: noBrowserEnv });
    assert.equal(rJsonCap.status, 1);
    assert.ok(Buffer.byteLength(rJsonCap.stdout, 'utf8') <= 7500, `uncapped tokens check --json stays <= 7500 B (got ${Buffer.byteLength(rJsonCap.stdout, 'utf8')} B)`);
    const cappedParsed = JSON.parse(rJsonCap.stdout);
    assert.equal(cappedParsed.truncatedStdout, true, 'oversized tokens check --json sets truncatedStdout: true');
    assert.ok(cappedParsed.findings.some(f => f.code === 'literal') && cappedParsed.findings.some(f => f.code === 'unused-token'), 'capped JSON keeps all unique warning codes');

    const rTxtCap = spawnSync(process.execPath, [tokScript, 'check', bigTokHtml, '--strict'], { encoding: 'utf8', env: noBrowserEnv });
    assert.equal(rTxtCap.status, 1);
    assert.ok(Buffer.byteLength(rTxtCap.stdout, 'utf8') <= 7500, `uncapped tokens check text stays <= 7500 B (got ${Buffer.byteLength(rTxtCap.stdout, 'utf8')} B)`);
    assert.match(rTxtCap.stdout, /--out/, 'capped text output hints --out');

    // Ultra-long (>260-char) --out path stays strictly <= 1024 B and valid JSON / compact text.
    const deepDir = join(work, 'a'.repeat(70), 'b'.repeat(70), 'c'.repeat(70), 'd'.repeat(70));
    mkdirSync(deepDir, { recursive: true });
    const longOutJson = join(deepDir, 'tokens-ultra-long-report.json');
    assert.ok(longOutJson.length > 280, `longOutJson length ${longOutJson.length} > 280`);
    const rLongJson = spawnSync(process.execPath, [tokScript, 'check', bigTokHtml, '--strict', '--json', '--out', longOutJson], { encoding: 'utf8', env: noBrowserEnv });
    assert.equal(rLongJson.status, 1);
    assert.ok(Buffer.byteLength(rLongJson.stdout, 'utf8') <= 1024, `ultra-long --out JSON stays <= 1024 B (got ${Buffer.byteLength(rLongJson.stdout, 'utf8')} B)`);
    assert.doesNotThrow(() => JSON.parse(rLongJson.stdout), 'ultra-long --out JSON is valid JSON');
    const longOutTxt = join(deepDir, 'tokens-ultra-long-report.txt');
    const rLongTxt = spawnSync(process.execPath, [tokScript, 'check', bigTokHtml, '--strict', '--out', longOutTxt], { encoding: 'utf8', env: noBrowserEnv });
    assert.equal(rLongTxt.status, 1);
    assert.ok(Buffer.byteLength(rLongTxt.stdout, 'utf8') <= 1024, `ultra-long --out text stays <= 1024 B (got ${Buffer.byteLength(rLongTxt.stdout, 'utf8')} B)`);

    // Extreme-path (>320-char) verify fitStdoutPayload fallback stays strictly <= 6500 B and valid JSON.
    const longBase = '/very-deep-workspace/' + 'segment-'.repeat(42);
    const extremePayload = {
      schemaVersion: 2,
      stage: 'full',
      source: `${longBase}index.html`,
      sourceSha256: 'a'.repeat(64),
      report: `${longBase}.craft-verification/index--123456/summary.json`,
      status: 'failed',
      passed: false,
      technicalPassed: false,
      reviewResolved: false,
      clean: false,
      counts: { tokenWarnings: 12, renderErrors: 5, renderReviews: 8, unresolvedReviews: 8, checkFailures: 0 },
      overview: `${longBase}overview-1440.png`,
      overviewMobile: `${longBase}overview-390.png`,
      overviews: {
        desktop: `${longBase}overview-1440.png`,
        mobile: `${longBase}overview-390.png`,
        darkDesktop: `${longBase}overview-dark-1440.png`,
        darkMobile: `${longBase}overview-dark-390.png`,
        tabs: `${longBase}overview-tabs.png`,
      },
      flaggedStrips: Array.from({ length: 14 }, (_, i) => `${longBase}frame-1440-s${i + 2}.png`),
      frames: [1440, 1280, 1024, 768, 390].map(w => ({
        width: w, height: 900, documentHeight: 6400,
        screenshot: `${longBase}frame-${w}.png`,
        overview: `${longBase}overview-${w}.png`,
        stripCount: 8, firstStrip: `${longBase}frame-${w}-s1.png`,
        errors: 1, review: 2, advisory: 1,
      })),
      topFindings: Array.from({ length: 8 }, (_, i) => ({
        severity: 'error', code: `code-${i}`, width: 1440, count: 5,
        selectors: [`${'#el-' + 'x'.repeat(80)}-${i}`],
        message: 'A'.repeat(180),
        repair: 'R'.repeat(180),
      })),
      compositionSummary: 'C'.repeat(300),
      next: 'N'.repeat(600),
      repeatCommand: `node '${longBase}verify.mjs' '${longBase}index.html' '--state' '${longBase}.craft-guide.json' '--stage' 'full'`,
    };
    const fittedExtreme = fitStdoutPayload(extremePayload, VERIFY_STDOUT_BUDGET_BYTES);
    assert.ok(Buffer.byteLength(fittedExtreme, 'utf8') <= VERIFY_STDOUT_BUDGET_BYTES, `extreme >320-char base path verify stdout stays <= 6500 B (got ${Buffer.byteLength(fittedExtreme, 'utf8')} B)`);
    const parsedExtreme = JSON.parse(fittedExtreme);
    assert.equal(parsedExtreme.status, 'failed');
    assert.equal(parsedExtreme.counts.renderErrors, 5);

    // computeFlaggedStrips: studio breathing room (180px gap) stays clean; genuine dead void (>= 240px gap) flags strip.
    const makeGapFrame = gapPx => ({
      state: 'default',
      width: 1440,
      height: 900,
      strips: [
        { index: 1, screenshot: '/tmp/frame-1440-s1.png', y: 0, height: 900 },
        { index: 2, screenshot: '/tmp/frame-1440-s2.png', y: 820, height: 900 },
      ],
      _inspectMeta: {
        scrollY: 0,
        findings: [],
        advisory: [],
        largeVerticalGaps: [{ fromY: 1100, toY: 1100 + gapPx, gapPx }],
        visualZones: {},
      },
    });
    assert.deepEqual(computeFlaggedStrips([makeGapFrame(180)]).flaggedStrips, [], '180px editorial breathing room does not flag strips');
    assert.deepEqual(computeFlaggedStrips([makeGapFrame(260)]).flaggedStrips, ['/tmp/frame-1440-s2.png'], '>= 240px dead vertical void flags intersecting strip');
  }

  // Non-browser: images.mjs --help / -h exits 0 cleanly + import unit tests.
  {
    const imgScript = join(skill, 'scripts/images.mjs');
    for (const flag of ['--help', '-h', 'help']) {
      const helpRes = spawnSync(process.execPath, [imgScript, flag], { encoding: 'utf8' });
      assert.equal(helpRes.status, 0, `images.mjs ${flag} exits 0: ${helpRes.stderr}`);
      assert.match(helpRes.stdout, /images\.mjs import/i, `images.mjs ${flag} prints usage`);
    }
    assert.equal(sanitizeImageStem('../../etc/My Hero!!.png'), 'my-hero', 'sanitizeImageStem strips traversal and punctuation');
    const unitImgDir = join(work, 'img-import-unit');
    mkdirSync(unitImgDir, { recursive: true });
    const srcSvg = join(work, 'sample-hero.svg');
    writeFileSync(srcSvg, '<svg xmlns="http://www.w3.org/2000/svg" width="400" height="300"><rect width="400" height="300" fill="#12211c"/></svg>');
    const res1 = importImage(srcSvg, unitImgDir, { nameFlag: '../Hero Banner', format: 'jpg', source: 'generated', silent: true });
    assert.equal(res1.relativePath, 'img/hero-banner.svg', 'SVG keeps .svg extension');
    assert.ok(existsSync(res1.path));
    const res2 = importImage(srcSvg, unitImgDir, { nameFlag: 'hero-banner', format: 'jpg', source: 'brand', silent: true });
    assert.equal(res2.relativePath, 'img/hero-banner.svg');
    const credits = readFileSync(join(unitImgDir, 'img/CREDITS.md'), 'utf8');
    assert.equal(credits.split('\n').filter(l => l.includes('`img/hero-banner.svg`')).length, 1, 're-importing same stem updates CREDITS.md without duplicating lines');
    assert.ok(credits.includes('(brand)'), 'updated CREDITS.md reflects latest provenance');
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

  // P0 (non-browser): multi-theme [data-theme="high-contrast"] + custom theme export/import roundtrip & capabilities.json sync.
  {
    const multiCss = [
      ':root { --bg: #f4f5f7; --fg: #14171b; --border: #868b94; --accent: #14171b; }',
      '[data-theme="dark"] { --bg: #141619; --fg: #eceef1; --border: #70757e; --accent: #eceef1; }',
      '[data-theme="high-contrast"] { --bg: #ffffff; --fg: #000000; --border: #595959; --accent: #000000; }',
    ].join('\n');
    const multiFile = join(work, 'multi-theme.css');
    writeFileSync(multiFile, multiCss);
    const expCss = exportTokens(multiFile, { format: 'css' });
    assert.ok(expCss.output.includes('[data-theme="high-contrast"]'), 'export --format css keeps high-contrast block');
    assert.equal(expCss.extraThemes?.['high-contrast'], 4);
    const expTw = exportTokens(multiFile, { format: 'tailwind-v4' });
    assert.ok(expTw.output.includes('[data-theme="high-contrast"]'), 'export --format tailwind-v4 keeps high-contrast block');
    const expDtcg = exportTokens(multiFile, { format: 'dtcg' });
    assert.deepEqual(expDtcg.json.$extensions['craft-design'].extraThemes, ['high-contrast']);
    assert.equal(expDtcg.json.color.fg.$extensions['craft-design'].modes['high-contrast'], '#000000');
    const reimp = importTokens({ sources: [{ file: 'multi.dtcg.json', json: expDtcg.json }] });
    assert.deepEqual(reimp.warnings, [], 'multi-theme DTCG roundtrip imports cleanly with 0 warnings');
    assert.ok(reimp.css.includes('[data-theme="high-contrast"]'), 'importTokens restores [data-theme="high-contrast"] block');
    assert.ok(reimp.css.includes('--fg: #000000;'));

    const caps = JSON.parse(readFileSync(join(skill, 'references/capabilities.json'), 'utf8'));
    const deliveryRec = caps.find(c => c.id === 'delivery')?.recommendation ?? '';
    const inspectRec = caps.find(c => c.id === 'inspection')?.recommendation ?? '';
    const assetsRec = caps.find(c => c.id === 'assets')?.recommendation ?? '';
    assert.ok(deliveryRec.includes('14 KB') && !deliveryRec.includes('8.5 KB'), 'capabilities.json delivery threshold matches 14 KB');
    assert.ok(!deliveryRec.includes('every final PNG') && !inspectRec.includes('view every resulting PNG'), 'capabilities.json uses tiered visual inspection');
    assert.ok(assetsRec.includes('images.mjs import'), 'capabilities.json documents images.mjs import');
  }
  console.log('Review regression checks passed' + (process.env.CI ? ' (browser cases skipped in CI)' : ''));
} finally { rmSync(work, { recursive: true, force: true }); }
