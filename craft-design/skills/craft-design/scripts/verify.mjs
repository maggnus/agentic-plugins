#!/usr/bin/env node
// Combined evidence for one source revision. Child success alone is insufficient.
import { readFileSync, writeFileSync, mkdtempSync, readdirSync, rmSync, mkdirSync, statSync, existsSync, unlinkSync, realpathSync } from 'node:fs';
import { basename, extname, dirname, resolve, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { requireReady } from './craft-guide.mjs';
import { launchBrowser, sha256, exitClean, computeSourceDigest, collectLocalAssets } from './cdp.mjs';
import { runTokensCheck, inspectHtml, computeVisualDigest, computeCustomPropDigestMap } from './tokens.mjs';
import { parseShotArgs, runShot, renderOverviewSheet } from './shot.mjs';

export const VERIFY_STDOUT_BUDGET_BYTES = 6500;
const hash = bytes => sha256(bytes);
const quote = value => "'" + String(value).replaceAll("'", "'\"'\"'") + "'";
const STATIC_TOKEN_CODES = new Set([
  'theme-markers', 'theme-position', 'theme-registry', 'undefined-token',
  'literal', 'token-cycle', 'unused-token', 'svg-colors', 'external-css',
  'google-fonts-axis', 'google-fonts-script',
]);
const SKETCH_STATIC_TOKEN_CODES = new Set([
  'undefined-token', 'token-cycle', 'unused-token', 'google-fonts-axis', 'google-fonts-script',
]);
const SKETCH_BLOCKING_TOKEN_CODES = new Set([
  'undefined-token', 'token-cycle', 'google-fonts-axis',
]);
const VALID_RESOLUTIONS = new Set(['false-positive', 'source-exception', 'verified-after-scroll']);

const repairs = {
  literal: 'Move the value into the existing theme and bind it with var(); font shorthand needs token-bound weight/size/leading/family, or use longhands. Preserve appearance.',
  'unused-token': 'Remove unused values from your own spec. Preserve a supplied system scale; document a genuine source-contract exception.',
  'undefined-token': 'Declare the intended value in the theme or correct the variable name.',
  'mutation-no-effect': 'Check overrides, scope and responsive visibility. Verify all required widths together; never add a fake visible use merely to satisfy the test.',
  'possible-duplicate': 'Inspect the named properties. Bind accidental copied values to the intended token; do not merge distinct semantic values merely because they coincide.',
  'text-clipped': 'Inspect the named clipping ancestor and reflow the content; do not hide text.',
  'capture-truncated': 'Inspect the 1:1 viewport strips and capture any uncovered sections explicitly; the full-page overview reached its height limit.',
  'control-clipped': 'Fit the entire control inside its clipping ancestors; a readable label does not mean the full target is visible.',
  'outside-frame': 'Rework the available space and grouping while preserving required content and readable type.',
  'vertical-overflow': 'Rework density and repeated copy; preserve all required facts and do not hide overflow.',
  'horizontal-overflow': 'Inspect the offending width and responsive layout; preserve content.',
  'bloated-mobile-header': 'Compact mobile navigation or move secondary links into a toggle so the top bar stays <= 92px on 390px.',
  'flat-hierarchy': 'Increase display-to-body heading contrast on the first screen to at least 1.75x.',
  'cramped-uppercase': 'Add at least 0.04em (>= 0.3px) letter-spacing to small uppercase labels.',
  'card-grid-monotony': 'Break up consecutive uniform card grids with tables, asymmetric splits, lists, or interactive blocks.',
  'hover-contrast-loss': 'Preserve >= 3:1 (ideally >= 4.5:1) text contrast in :hover styles.',
  'canvas-bleed-through': 'Prefer open unboxed layout (whitespace, typography, subtle horizontal rules, or contrasting full-bleed bands); if nesting inside a --surface panel, keep inner regions transparent or use a subtle tonal step --surface-2.',
  'weak-surface-separation': 'Use whitespace, typographic hierarchy, or clear tonal contrast (such as an inverse chapter or distinct OKLab lightness step) instead of near-identical stacked fills; add a crisp hairline or layered shadow only where containment is genuinely needed.',
  'sunken-inner-surface': 'Prefer open unboxed spacing or transparent inner groupings inside elevated regions; if a secondary surface is needed, keep its lightness between --bg and --surface or use an intentional tinted/contrasting band.',
  'competing-solid-actions': 'Keep at most ONE solid high-contrast button per action group (including --danger); render secondary and destructive actions beside a primary CTA as quiet outlined/transparent buttons.',
  'svg-colors': 'Decorative inline SVG colors are advisory; verify palette harmony visually or bind UI icon fills/strokes to currentColor or var(--...).',
  'planned-chapter-missing': 'Implement the contrasting chapter promised in visualContract.tonalPlan/palette (e.g., a full-bleed .on-dark or .band-chromatic section) or explicitly note why it was dropped.',
  'primitive-svg': 'Enrich large diagrams and charts with reference grids, varied stroke weights, material hatching or tolerance bands, and dimension/value callouts (>= 12 SVG primitives) and keep screen <text> >= 10px.',
  'internal-horizontal-scroll': 'Reflow wide content, tables, or grids into stacked cards/rows on mobile (<= 768px) instead of relying on internal horizontal scroll.',
  'svg-label-overlap': 'Reposition or stagger overlapping SVG <text> labels so their bounding boxes have clear separation.',
  'svg-label-collision': 'Move SVG <text> labels into clear space, add an opaque <rect> pill, or add a paint-order: stroke halo (stroke-width >= 2) behind the label so it never crosses structural <rect> borders or solid <line> paths.',
  'broken-theme-toggle': 'Wire the visible theme toggle button to update document.documentElement.dataset.theme (data-theme="dark") on real click.',
  'hidden-attribute-visible': 'Ensure elements with the HTML hidden attribute remain display: none (add [hidden] { display: none !important; } to CSS resets).',
  'fixed-bar-safe-area-clip': 'Give fixed bottom bars flexible or sufficient height alongside env(safe-area-inset-bottom) so interactive controls retain >= 44px inner height.',
  'tab-keyboard-navigation': 'Support ArrowLeft/ArrowRight keyboard navigation between visible [role="tab"] controls inside [role="tablist"] (updating focus and aria-selected).',
  'tab-layout-shift': 'Keep [role="tablist"] and adjacent paired stages (boards, previews, diagrams, configurators) steady across tab switches: use align-items: start (not stretch) on paired flex/grid spreads, avoid justify-content: space-between inside paired stages, and reserve stable min-height on variable-length tabpanels or commentary.',
  'font-load-error': 'Verify the font URL/file or bundle local fonts/system fallbacks for offline environments.',
  'small-target': 'Increase interactive target size to at least 44x44px on viewports <= 768px (inline prose links are exempt).',
  'non-local-image': 'Copy and optimize the image into this artifact\'s local img/ folder using images.mjs import <source-file> <artifact-dir> and reference it with a relative path such as img/hero.jpg (never /Users/..., /tmp/..., file://, or ../ outside the artifact directory).',
  'overview-render-failed': 'Inspect the individual viewport strip PNGs directly or check browser availability.',
  'high-contrast-border': 'Ensure controls in [data-theme="high-contrast"] / prefers-contrast: more carry a solid border or fill with >= 4.5:1 contrast against their surface (keep flat surfaces separated by --border with no shadows).',
  'reduced-motion-hidden': 'Keep finished visible state (opacity: 1; transform: none) in base CSS so prefers-reduced-motion: reduce never hides primary content.',
  'reduced-motion-animation': 'Stop or collapse non-essential animations inside @media (prefers-reduced-motion: reduce).',
  'google-fonts-axis': 'Fix the Google Fonts css2 :wght@ / :ital axis range against references/google-fonts.json so Google Fonts does not return HTTP 400.',
  'google-fonts-script': 'Pick a Google Font that covers the document script (see references/google-fonts.json) to prevent silent system-font fallback.',
  'border-box-soup': 'Replace nested uniform 4-sided borders in the opening frame with tonal surface contrast, whitespace, subtle elevation, or hairline dividers so it does not read as a flat wireframe.',
  'hero-visual-below-fold-mobile': 'Bring the primary hero visual or focal centerpiece partially or fully into the mobile 390x844 opening viewport instead of pushing it completely below the fold.',
  'flat-materiality': 'Add visual craft depth fitting the direction (art-directed imagery, bespoke SVG/illustration, subtle layered shadows, tonal gradients/patterns, or varied geometry) instead of flat single-radius boxes.',
  'cramped-multi-column': 'Promote 3–4 column schedules, pricing strips, or structured bands out of narrow sub-columns to full container width so every column breathes cleanly (>= 220px/col) with baseline-aligned metadata.',
  'lopsided-grid-void': 'Avoid leaving a tall empty void under one column of a 2-column split: move lower stacked blocks out to full width or balance the shorter rail with purposeful structured metadata.',
  'underline-focus-box': 'Style focus on borderless bottom-underline inputs by thickening/brightening the bottom rule plus a subtle translucent fill instead of drawing an outer rectangular box-shadow or outline box.',
  'focus-ring-low-contrast': 'Ensure :focus-visible rings reach >= 3:1 contrast against the actual local section background (override to crisp var(--fg) inside dark or saturated chromatic bands instead of dark-on-colored rings).',
  'excessive-section-gap': 'Cut doubled top/bottom padding between consecutive bands sharing a similar light/dark ground so vertical seams stay collected (<= 160px).',
  'mobile-scroll-bloat': 'Compact <= 768px mobile pacing (40–56px section padding, 4:3 or 16:10 mobile image aspect ratios, denser ledger/schedule rows) so landing pages stay comfortably <= 6.5x vh instead of 8–9x phone screens.',
  'duplicate-viewport-cta': 'Avoid repeating the exact same button CTA label in both the header and opening hero on the same screen; keep the primary CTA once in the hero and keep header nav quiet text links.',
};

function resolutionReason(item) {
  if (typeof item?.rationale === 'string' && item.rationale.trim().length > 0) return item.rationale.trim();
  if (typeof item?.reason === 'string' && item.reason.trim().length > 0) return item.reason.trim();
  return '';
}

function validateResolutionsFile(resolutionsPath, expectedSha256) {
  let data;
  try {
    data = JSON.parse(readFileSync(resolutionsPath, 'utf8'));
  } catch (error) {
    return { data: null, error: 'Could not read resolutions file: ' + error.message };
  }
  if (!data || typeof data !== 'object' || Array.isArray(data) || data.version !== 1 || typeof data.sourceSha256 !== 'string' || !Array.isArray(data.items)) {
    return { data: null, error: 'Invalid resolutions schema: expected version 1, sourceSha256 and items array.' };
  }
  if (data.sourceSha256 !== expectedSha256) {
    return { data: null, error: `Stale resolutions sourceSha256 (${data.sourceSha256.slice(0, 12)} !== ${expectedSha256.slice(0, 12)}).` };
  }
  for (let idx = 0; idx < data.items.length; idx++) {
    const item = data.items[idx];
    const where = `items[${idx}]`;
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      return { data: null, error: `Invalid resolutions schema: ${where} must be an object.` };
    }
    if (typeof item.code !== 'string' || !item.code.trim()) {
      return { data: null, error: `Invalid resolutions schema: ${where}.code must be a non-empty string.` };
    }
    if (!VALID_RESOLUTIONS.has(item.resolution)) {
      return { data: null, error: `Invalid resolutions schema: ${where}.resolution must be one of ${[...VALID_RESOLUTIONS].join(', ')}.` };
    }
    if (typeof item.width !== 'number' || !Number.isInteger(item.width) || item.width < 1 || item.width > 10000) {
      return { data: null, error: `Invalid resolutions schema: ${where}.width must be an explicit integer viewport width (bulk cross-width waivers are disallowed).` };
    }
    if (item.selector !== undefined && item.selector !== null && (typeof item.selector !== 'string' || !item.selector.trim())) {
      return { data: null, error: `Invalid resolutions schema: ${where}.selector must be a non-empty string or null.` };
    }
    if (item.state !== undefined && (typeof item.state !== 'string' || !item.state.trim())) {
      return { data: null, error: `Invalid resolutions schema: ${where}.state must be a non-empty string.` };
    }
    const reason = resolutionReason(item);
    if (reason.length < 15) {
      return { data: null, error: `Invalid resolutions schema: ${where} requires rationale or reason of at least 15 characters.` };
    }
    if (item.resolution === 'false-positive') {
      if (item.evidence !== undefined && (typeof item.evidence !== 'string' || item.evidence.trim().length < 10)) {
        return { data: null, error: `Invalid resolutions schema: ${where}.evidence, when provided, must be at least 10 characters.` };
      }
    } else if (typeof item.evidence !== 'string' || item.evidence.trim().length < 10) {
      return { data: null, error: `Invalid resolutions schema: ${where}.evidence must be at least 10 characters.` };
    }
  }
  return { data, error: null };
}

function matchesResolution(f, width, stateLabel, item) {
  if (!item || item.code !== f.code) return false;
  const targetState = item.state ?? 'default';
  if (targetState !== stateLabel) return false;
  if (typeof item.width !== 'number' || !Number.isInteger(item.width) || item.width !== width) return false;
  // Close bulk-waiver loophole: element-level findings require an explicit exact selector match.
  const isElementLevel = typeof f.selector === 'string' && f.selector.trim().length > 0;
  if (isElementLevel) {
    if (typeof item.selector !== 'string' || item.selector !== f.selector) return false;
  } else if (item.selector !== undefined && item.selector !== null) {
    return false;
  }
  if (!VALID_RESOLUTIONS.has(item.resolution)) return false;
  const reason = resolutionReason(item);
  if (reason.length < 15) return false;
  if (item.resolution === 'false-positive') {
    if (item.evidence !== undefined && (typeof item.evidence !== 'string' || item.evidence.trim().length < 10)) return false;
    return true;
  }
  if (typeof item.evidence !== 'string' || item.evidence.trim().length < 10) return false;
  return true;
}

function parseVerifyContext(argv) {
  const args = [...argv], file = args.shift();
  const i = args.indexOf('--state');
  if (!file || file.startsWith('-') || i < 0 || !args[i + 1]) throw new Error('verify.mjs FILE --state STATE [inspection options]; local HTML only.');
  const statePath = resolve(args.splice(i, 2)[1]), state = requireReady(statePath);
  const [, rawFile, suffix = ''] = file.match(/^([^?#]*)(.*)$/);
  const source = resolve(rawFile), targetSpec = source + suffix;
  if (!statSync(source).isFile()) throw new Error('Expected a local HTML file.');
  if (args.some(a => a === '--out' || a.startsWith('--out='))) throw new Error('verify owns --out; use inspect.mjs for a custom output path.');

  const stageIndex = args.indexOf('--stage');
  let stage = 'full';
  if (stageIndex >= 0) {
    if (args[stageIndex + 1] === undefined || args[stageIndex + 1].startsWith('--')) throw new Error('Missing value for --stage.');
    stage = args[stageIndex + 1];
    if (!['calibrate', 'sketch', 'full'].includes(stage)) throw new Error('Invalid --stage; expected calibrate, sketch or full.');
    args.splice(stageIndex, 2);
  }

  const onlyIndex = args.indexOf('--only');
  let only = null;
  if (onlyIndex >= 0) {
    if (args[onlyIndex + 1] === undefined || args[onlyIndex + 1].startsWith('--')) throw new Error('Missing value for --only.');
    only = args[onlyIndex + 1];
    if (only !== 'tokens') throw new Error('Invalid --only; expected tokens.');
    args.splice(onlyIndex, 2);
    if (stageIndex >= 0) throw new Error('--only tokens cannot be combined with --stage.');
    stage = 'tokens-only';
  }

  let keepHistory = false;
  for (let kh = args.indexOf('--keep-history'); kh >= 0; kh = args.indexOf('--keep-history')) {
    keepHistory = true;
    args.splice(kh, 1);
  }

  const modeIndex = args.indexOf('--mode');
  let modeVal = 'auto';
  let modeArgs = [];
  if (modeIndex >= 0) {
    modeVal = args[modeIndex + 1];
    if (!['auto', 'desktop', 'mobile'].includes(modeVal)) throw new Error('Invalid --mode; expected auto, desktop or mobile.');
    modeArgs = ['--mode', modeVal];
  }

  const widthIndex = args.indexOf('--width'), widths = widthIndex >= 0 ? args[widthIndex + 1] : '1440,390';
  if (!/^\d+(,\d+)*$/.test(widths ?? '')) throw new Error('Invalid --width.');
  const widthList = widths.split(',').map(Number);
  if (widthList.some(w => w < 1 || w > 10000) || new Set(widthList).size !== widthList.length) throw new Error('Widths must be distinct integers from 1 to 10000.');
  if (widthIndex < 0) args.push('--width', widths);
  const autoFull = stage === 'full' && !args.includes('--fit') && !args.includes('--at') && !args.includes('--full');
  for (let n = args.indexOf('--strict'); n >= 0; n = args.indexOf('--strict')) args.splice(n, 1);

  const VALUE_FLAGS = new Set(['--height', '--wait', '--at', '--mode', '--theme', '--contract', '--scenario', '--click', '--width', '--resolutions']);
  const BOOL_FLAGS = new Set(['--full', '--strips', '--strips-near-click', '--fit', '--inspect', '--project-css', '--high-contrast', '--reduced-motion']);
  for (let idx = 0; idx < args.length; idx++) {
    const a = args[idx];
    if (VALUE_FLAGS.has(a)) {
      if (args[idx + 1] === undefined || args[idx + 1].startsWith('--')) throw new Error(`Missing value for ${a}.`);
      idx++;
    } else if (!BOOL_FLAGS.has(a)) {
      throw new Error(a.startsWith('-') ? `Unknown option: ${a}` : `Unexpected argument: ${a}`);
    }
  }

  let resolutionsPath = null;
  const inspectArgs = [];
  for (let idx = 0; idx < args.length; idx++) {
    if (args[idx] === '--resolutions') {
      resolutionsPath = resolve(args[idx + 1]);
      idx++;
    } else {
      inspectArgs.push(args[idx]);
    }
  }
  if (autoFull) inspectArgs.push('--full');

  const projectCss = inspectArgs.includes('--project-css');
  const projectCssArgs = projectCss ? ['--project-css'] : [];
  const themeIndex = inspectArgs.indexOf('--theme');
  const explicitTheme = themeIndex >= 0 ? inspectArgs[themeIndex + 1] : null;
  if (explicitTheme !== null && !/^[a-z0-9][a-z0-9_-]{0,63}$/i.test(explicitTheme)) throw new Error('Invalid --theme; expected a valid theme id (e.g. dark, light, high-contrast).');
  const themeArgs = explicitTheme ? ['--theme', explicitTheme] : [];

  const startedAtMs = Date.now();
  const rawKey = basename(source, extname(source)).replace(/[^\w.]+/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '') || 'artifact';
  const baseKey = rawKey + (suffix ? '-' + hash(suffix).slice(0, 6) : '');
  const stageSuffix = stage === 'full' ? '' : stage === 'tokens-only' ? '-tokens' : `-${stage}`;
  const safeKey = baseKey + stageSuffix;
  const verifyRoot = join(dirname(statePath), '.craft-verification');
  mkdirSync(verifyRoot, { recursive: true });
  const preExistingDirs = new Set(
    readdirSync(verifyRoot, { withFileTypes: true })
      .filter(entry => entry.isDirectory() && entry.name.startsWith(safeKey + '--') && !entry.name.slice(safeKey.length + 2).includes('--'))
      .map(entry => entry.name)
  );
  const directory = mkdtempSync(join(verifyRoot, safeKey + '--'));
  const scriptRoot = dirname(fileURLToPath(import.meta.url));
  const initialDigest = computeSourceDigest(source, { projectCss });
  const before = initialDigest.sourceSha256;
  const visualDigest = computeVisualDigest(source, { projectCss });
  const customPropDigests = computeCustomPropDigestMap(source, { projectCss });

  const collectFlagValues = (list, flag) => {
    const vals = [];
    for (let i = 0; i < list.length; i++) {
      if (list[i] === flag && list[i + 1] !== undefined) { vals.push(list[i + 1]); i++; }
    }
    return vals;
  };
  const firstFlagValue = (list, flag) => collectFlagValues(list, flag)[0] ?? null;
  const hashFileIfPresent = filePath => {
    if (!filePath) return null;
    try { return sha256(readFileSync(filePath)); } catch { return 'missing'; }
  };
  const contractVal = firstFlagValue(inspectArgs, '--contract');
  const scenarioVal = firstFlagValue(inspectArgs, '--scenario');
  const resolvedContract = contractVal ? resolve(contractVal) : null;
  const resolvedScenario = scenarioVal ? resolve(scenarioVal) : null;
  // B12 + B15: Canonical profile covering EVERY BOOL_FLAGS & VALUE_FLAGS option plus suffix and content hashes of scenario/contract/resolutions.
  const verifyProfile = {
    suffix: suffix || null,
    widths: widthList,
    height: firstFlagValue(inspectArgs, '--height'),
    wait: firstFlagValue(inspectArgs, '--wait'),
    mode: modeVal,
    theme: explicitTheme ?? null,
    highContrast: inspectArgs.includes('--high-contrast'),
    reducedMotion: inspectArgs.includes('--reduced-motion'),
    fit: inspectArgs.includes('--fit'),
    at: firstFlagValue(inspectArgs, '--at'),
    full: inspectArgs.includes('--full') || (!inspectArgs.includes('--fit') && !inspectArgs.includes('--at')),
    strips: inspectArgs.includes('--strips'),
    stripsNearClick: inspectArgs.includes('--strips-near-click'),
    inspect: inspectArgs.includes('--inspect'),
    projectCss: Boolean(projectCss),
    clicks: collectFlagValues(inspectArgs, '--click'),
    contract: resolvedContract,
    contractSha256: hashFileIfPresent(resolvedContract),
    scenario: resolvedScenario,
    scenarioSha256: hashFileIfPresent(resolvedScenario),
    resolutions: resolutionsPath ?? null,
    resolutionsSha256: hashFileIfPresent(resolutionsPath),
  };
  const verifyProfileDigest = sha256(JSON.stringify(verifyProfile));

  let resolutionsData = null, resolutionsError = null;
  if (resolutionsPath) {
    const checked = validateResolutionsFile(resolutionsPath, before);
    resolutionsData = checked.data;
    resolutionsError = checked.error;
  }

  const regime = ['editorial', 'instrument', 'publication'].includes(state?.plan?.regime) ? state.plan.regime : 'instrument';
  const regimeArgs = regime !== 'instrument' ? ['--regime', regime] : [];

  return {
    args, statePath, state, regime, regimeArgs, source, suffix, targetSpec, stage, only, keepHistory, modeVal, modeArgs,
    widths, widthList, inspectArgs, projectCss, projectCssArgs, explicitTheme, themeArgs,
    startedAtMs, baseKey, safeKey, verifyRoot, preExistingDirs, directory, scriptRoot, initialDigest, before, visualDigest, customPropDigests, verifyProfile, verifyProfileDigest,
    resolutionsPath, resolutionsData, resolutionsError,
  };
}

function tokenFindingKey(f) {
  return `${f.code}|${f.line ?? ''}|${f.selector ?? ''}|${f.message ?? ''}`;
}

function isStaticTokenFinding(f) {
  return f.phase === 'static' || STATIC_TOKEN_CODES.has(f.code);
}

function validateInspectFrame(reportPath, png, width, expectedSha256) {
  const report = JSON.parse(readFileSync(reportPath, 'utf8'));
  if (
    report.schemaVersion !== 1 || report.sourceSha256 !== expectedSha256 || report.viewport?.width !== width ||
    report.screenshot !== png || hash(readFileSync(png)) !== report.screenshotSha256 ||
    !Array.isArray(report.findings) || report.truncated ||
    report.capture?.width !== width || !(report.capture?.height > 0) || !Number.isFinite(report.capture?.height) ||
    !(report.capture?.documentHeight > 0) || !Number.isFinite(report.capture?.documentHeight) ||
    typeof report.capture?.limited !== 'boolean' || typeof report.capture?.fullDocument !== 'boolean'
  ) {
    throw new Error('Missing, truncated or mismatched render evidence for ' + width + 'px.');
  }
  const strips = Array.isArray(report.strips) ? report.strips : [];
  for (const strip of strips) {
    if (!strip?.screenshot || !existsSync(strip.screenshot) || hash(readFileSync(strip.screenshot)) !== strip.screenshotSha256) {
      throw new Error('Missing or mismatched strip evidence for ' + width + 'px.');
    }
  }
  return report;
}

function mergeDiscoveredStates(reportsByWidth) {
  let hasDarkTheme = false;
  let hasHighContrastTheme = false;
  let hasHighContrastAttr = false;
  let initialTheme = null;
  const declaredThemes = new Set();
  const tabsMap = new Map();
  for (const r of reportsByWidth.values()) {
    const ds = r?.discoveredStates;
    if (!ds) continue;
    if (ds.hasDarkTheme) hasDarkTheme = true;
    if (ds.hasHighContrastTheme) hasHighContrastTheme = true;
    if (ds.hasHighContrastAttr) hasHighContrastAttr = true;
    if (!initialTheme && ds.initialTheme) initialTheme = ds.initialTheme;
    for (const tid of ds.declaredThemes ?? []) declaredThemes.add(tid);
    for (const t of ds.tabs ?? []) {
      const key = t.selector || `${t.index}|${t.text}`;
      if (!tabsMap.has(key)) tabsMap.set(key, t);
    }
  }
  return {
    hasDarkTheme,
    hasHighContrastTheme,
    hasHighContrastAttr,
    initialTheme,
    declaredThemes: [...declaredThemes].sort(),
    tabs: [...tabsMap.values()],
  };
}

const DARK_THEME_DECL_RE = /\[data-theme\s*=\s*["']?dark["']?\]|prefers-color-scheme\s*:\s*dark/i;
const HIGH_CONTRAST_DECL_RE = /\[data-theme\s*=\s*["']?high-contrast["']?\]|prefers-contrast\s*:\s*more/i;
const HIGH_CONTRAST_ATTR_RE = /\[data-theme\s*=\s*["']?high-contrast["']?\]/i;
const INITIAL_DARK_HTML_RE = /<html\b[^>]*\bdata-theme\s*=\s*["']?dark["']?/i;

function hasDeclaredDarkThemeInSource(source, projectCss) {
  try {
    const html = readFileSync(source, 'utf8');
    if (DARK_THEME_DECL_RE.test(html)) return true;
    const assets = collectLocalAssets(source, html, { projectCss });
    return assets.cssFiles.some(f => DARK_THEME_DECL_RE.test(f.content));
  } catch {
    return false;
  }
}

function hasDeclaredHighContrastInSource(source, projectCss) {
  try {
    const html = readFileSync(source, 'utf8');
    let any = HIGH_CONTRAST_DECL_RE.test(html);
    let attr = HIGH_CONTRAST_ATTR_RE.test(html);
    if (!any || !attr) {
      const assets = collectLocalAssets(source, html, { projectCss });
      if (!any) any = assets.cssFiles.some(f => HIGH_CONTRAST_DECL_RE.test(f.content));
      if (!attr) attr = assets.cssFiles.some(f => HIGH_CONTRAST_ATTR_RE.test(f.content));
    }
    return { any, attr };
  } catch {
    return { any: false, attr: false };
  }
}

function isDarkFirstHtmlSource(source) {
  try {
    return INITIAL_DARK_HTML_RE.test(readFileSync(source, 'utf8').slice(0, 4096));
  } catch {
    return false;
  }
}

function hasPngMagic(filePath) {
  try {
    const buf = readFileSync(filePath);
    return buf.length >= 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47 && buf[4] === 0x0d && buf[5] === 0x0a && buf[6] === 0x1a && buf[7] === 0x0a;
  } catch {
    return false;
  }
}

function buildTabOverviewSpec(stateFrames, source) {
  const tabFrames = stateFrames.filter(f => f.state?.startsWith('tab-'));
  const tabTiles = [];
  for (const tf of tabFrames) {
    if (Array.isArray(tf.strips) && tf.strips.length > 0) {
      for (const st of tf.strips) {
        if (st?.screenshot && existsSync(st.screenshot)) {
          tabTiles.push({
            ...st,
            label: `${tf.state} · ${tf.width}px · S${st.index}`,
          });
        }
      }
    } else if (tf.screenshot && existsSync(tf.screenshot)) {
      tabTiles.push({
        index: 1,
        y: 0,
        width: tf.width,
        height: tf.height,
        screenshot: tf.screenshot,
        label: `${tf.state} · ${tf.width}px`,
        meta: `${tf.width}×${tf.capture?.documentHeight ?? tf.height}`,
      });
    }
    if (tabTiles.length >= 24) break;
  }
  if (!tabTiles.length) return null;
  const tiles = tabTiles.slice(0, 24);
  return {
    tiles,
    meta: {
      width: 1440,
      height: 900,
      sourceName: basename(source),
      title: `OVERVIEW TABS · ${basename(source)}`,
      statsLabel: `${tabFrames.length} tab state${tabFrames.length === 1 ? '' : 's'} · ${tiles.length} tile${tiles.length === 1 ? '' : 's'}`,
      columns: tiles.length === 1 ? 1 : tiles.length === 2 ? 2 : 3,
    },
  };
}

export function computeFlaggedStrips(allFrames) {
  const flaggedStrips = [];
  const flaggedStripDetails = [];
  const seen = new Set();
  for (const fr of allFrames) {
    const strips = Array.isArray(fr.strips) ? fr.strips : [];
    const meta = fr._inspectMeta;
    if (!strips.length || !meta) continue;
    const isStateFrame = Boolean(fr.state && fr.state !== 'default');
    const scrollY = Number.isFinite(meta.scrollY) ? meta.scrollY : 0;
    const zones = [];
    const pushRect = (r, reason, alreadyDocSpace = false) => {
      if (!r || typeof r !== 'object') return;
      const rawY = Number.isFinite(r.y) ? r.y : (Number.isFinite(r.top) ? r.top : null);
      if (rawY === null) return;
      const y0 = alreadyDocSpace ? rawY : rawY + scrollY;
      const h = Math.max(1, Number.isFinite(r.height) ? r.height : 1);
      zones.push({ y0, y1: y0 + h, reason });
    };
    for (const f of meta.findings ?? []) {
      pushRect(f.rect ?? f.box, f.code || f.severity || 'finding', f.code === 'tab-layout-shift');
    }
    for (const a of meta.advisory ?? []) {
      if (isStateFrame && (a.code === 'excessive-section-gap' || a.code === 'duplicate-viewport-cta' || a.code === 'mobile-scroll-bloat')) continue;
      pushRect(a.rect ?? a.box, a.code || 'advisory', false);
    }
    // State captures (dark-theme / tab-*) already have dedicated overview sheets (overview-dark-*.png,
    // overview-tabs.png). Only flag state strips when they intersect an actual finding/advisory so
    // static baseline SVGs/tables/scrims are never re-flagged across every tab or dark-mode pass.
    if (!isStateFrame) {
      for (const g of meta.largeVerticalGaps ?? []) {
        if (Number.isFinite(g?.fromY) && Number.isFinite(g?.toY) && Number(g?.gapPx ?? (g.toY - g.fromY)) >= 240) {
          zones.push({ y0: g.fromY, y1: g.toY, reason: 'large-vertical-gap' });
        }
      }
      const vz = meta.visualZones;
      if (vz && typeof vz === 'object') {
        for (const [key, label] of [['complexText', 'complex-background-text'], ['svgs', 'svg'], ['tables', 'table']]) {
          for (const iv of vz[key] ?? []) {
            if (Array.isArray(iv) && iv.length === 2 && Number.isFinite(iv[0]) && Number.isFinite(iv[1])) {
              zones.push({ y0: iv[0], y1: iv[1], reason: label });
            }
          }
        }
      }
    }
    if (!zones.length) continue;
    for (const st of strips) {
      if (!st?.screenshot) continue;
      // Primary opening strips (frame-1440-s1.png, frame-390-s1.png) are already mandatory in the
      // Tiered Visual Inspection baseline; flaggedStrips lists ONLY additional 1:1 strips to open.
      if (!isStateFrame && st.index === 1) continue;
      const yStart = Number(st.y ?? 0);
      const yEnd = yStart + Math.max(1, Number(st.height ?? fr.height ?? 900));
      const reasons = [];
      for (const z of zones) {
        const hits = z.y1 > z.y0 ? (z.y1 > yStart && z.y0 < yEnd) : (z.y0 >= yStart && z.y0 <= yEnd);
        if (hits && !reasons.includes(z.reason)) reasons.push(z.reason);
      }
      if (reasons.length && !seen.has(st.screenshot)) {
        seen.add(st.screenshot);
        flaggedStrips.push(st.screenshot);
        flaggedStripDetails.push({
          screenshot: st.screenshot,
          width: fr.width,
          state: fr.state ?? 'default',
          index: st.index,
          y: yStart,
          height: yEnd - yStart,
          reasons,
        });
      }
    }
  }
  return { flaggedStrips, flaggedStripDetails };
}

function buildGroupedTopFindings(diagnostics, unresolvedReviews, overflowByFrame) {
  const sevRank = s => (s === 'error' ? 0 : s === 'warning' ? 1 : 2);
  const reviewDiagMeta = new Map();
  for (const d of diagnostics) {
    if (d.severity !== 'review') continue;
    const k = `${d.code ?? ''}|${d.width ?? ''}|${d.state ?? 'default'}|${d.selector ?? ''}`;
    if (!reviewDiagMeta.has(k)) reviewDiagMeta.set(k, d);
  }
  const activeItems = [];
  for (const d of diagnostics) {
    if (d.severity === 'review') continue;
    activeItems.push({
      severity: d.severity || 'warning',
      code: d.code,
      check: d.check,
      width: d.width ?? null,
      state: d.state ?? 'default',
      theme: d.theme ?? null,
      craftId: d.craftId ?? null,
      selector: d.selector ?? null,
      line: d.line ?? null,
      message: d.message,
      repair: d.repair ?? repairs[d.code] ?? null,
    });
  }
  for (const r of unresolvedReviews) {
    const k = `${r.code ?? ''}|${r.width ?? ''}|${r.state ?? 'default'}|${r.selector ?? ''}`;
    const match = reviewDiagMeta.get(k);
    activeItems.push({
      severity: 'review',
      code: r.code,
      check: match?.check ?? 'inspect',
      width: r.width ?? null,
      state: r.state ?? 'default',
      theme: match?.theme ?? null,
      craftId: r.craftId ?? match?.craftId ?? null,
      selector: r.selector ?? null,
      line: null,
      message: r.message,
      repair: match?.repair ?? repairs[r.code] ?? null,
    });
  }

  const groups = new Map();
  for (const item of activeItems) {
    const key = [
      item.severity,
      item.code ?? '',
      item.width ?? '',
      item.state ?? 'default',
      item.theme ?? '',
    ].join('|');
    let list = groups.get(key);
    if (!list) { list = []; groups.set(key, list); }
    list.push(item);
  }

  const consumedOverflow = new Set();
  const grouped = [];
  for (const list of groups.values()) {
    const first = list[0];
    const frameKey = `${first.width ?? ''}|${first.state ?? 'default'}|${first.code ?? ''}`;
    let overflowAdded = 0;
    if (!consumedOverflow.has(frameKey)) {
      consumedOverflow.add(frameKey);
      overflowAdded = overflowByFrame.get(`${first.width ?? ''}|${first.state ?? 'default'}`)?.[first.code] ?? 0;
    }
    const totalCount = list.length + overflowAdded;
    const sampleCraftIds = [];
    const sampleSelectors = [];
    for (const it of list) {
      if (it.craftId && !sampleCraftIds.includes(it.craftId) && sampleCraftIds.length < 3) sampleCraftIds.push(it.craftId);
      if (it.selector && !sampleSelectors.includes(it.selector) && sampleSelectors.length < 3) sampleSelectors.push(it.selector);
    }
    if (totalCount === 1) {
      grouped.push({
        severity: first.severity,
        code: first.code,
        ...(first.check ? { check: first.check } : {}),
        ...(first.width != null ? { width: first.width } : {}),
        ...(first.state && first.state !== 'default' ? { state: first.state } : {}),
        ...(first.theme ? { theme: first.theme } : {}),
        count: 1,
        ...(first.craftId ? { craftId: first.craftId } : {}),
        ...(first.selector ? { selector: first.selector } : {}),
        ...(first.line != null ? { line: first.line } : {}),
        message: first.message,
        ...(first.repair ? { repair: first.repair } : {}),
      });
    } else {
      grouped.push({
        severity: first.severity,
        code: first.code,
        ...(first.check ? { check: first.check } : {}),
        ...(first.width != null ? { width: first.width } : {}),
        ...(first.state && first.state !== 'default' ? { state: first.state } : {}),
        ...(first.theme ? { theme: first.theme } : {}),
        count: totalCount,
        ...(overflowAdded > 0 ? { cappedInInspect: overflowAdded } : {}),
        ...(sampleCraftIds.length ? { craftIds: sampleCraftIds } : {}),
        ...(sampleSelectors.length ? { selectors: sampleSelectors } : {}),
        message: first.message,
        ...(first.repair ? { repair: first.repair } : {}),
      });
    }
  }

  // Sort errors first, then warnings, then reviews; within each severity, put 1 representative
  // per unique code first so repeated multi-state/multi-width groups never bury a unique code.
  grouped.sort((a, b) => sevRank(a.severity) - sevRank(b.severity));
  const seenCode = new Set();
  const primary = [];
  const secondary = [];
  for (const g of grouped) {
    const ck = `${g.severity}|${g.code}`;
    if (!seenCode.has(ck)) { seenCode.add(ck); primary.push(g); }
    else secondary.push(g);
  }
  return [...primary, ...secondary];
}

function compactFrameForStdout(fr) {
  const strips = Array.isArray(fr.strips) ? fr.strips : [];
  return {
    width: fr.width,
    height: fr.height,
    documentHeight: fr.capture?.documentHeight ?? fr.height,
    screenshot: fr.screenshot,
    ...(fr.overview ? { overview: fr.overview } : {}),
    stripCount: strips.length,
    ...(strips[0]?.screenshot ? { firstStrip: strips[0].screenshot } : {}),
    errors: fr.errors,
    review: fr.review,
    advisory: fr.advisory,
  };
}

export function fitStdoutPayload(rawPayload, budget = VERIFY_STDOUT_BUDGET_BYTES) {
  const payload = structuredClone(rawPayload);
  const measure = (pretty) => {
    const txt = pretty ? JSON.stringify(payload, null, 2) : JSON.stringify(payload);
    return { txt, bytes: Buffer.byteLength(txt, 'utf8') };
  };
  let cur = measure(true);
  if (cur.bytes <= budget) return cur.txt;

  // 1. Switch from 2-space pretty JSON to compact single-line JSON FIRST (~30% savings without losing advisories or repairs).
  cur = measure(false);
  if (cur.bytes <= budget) return cur.txt;

  // 2. Trim verbose advisories in stdout (advisorySummary keeps top codes visible; full advisories remain in summary.json).
  if (Array.isArray(payload.advisories) && payload.advisories.length > 3) {
    const totalAdv = payload.advisories.length + (payload.remainingAdvisories ?? 0);
    payload.advisories = payload.advisories.slice(0, 3);
    payload.remainingAdvisories = totalAdv - payload.advisories.length;
    cur = measure(false);
    if (cur.bytes <= budget) return cur.txt;
  }
  if (Array.isArray(payload.advisories) && payload.advisories.length) {
    const totalAdv = payload.advisories.length + (payload.remainingAdvisories ?? 0);
    delete payload.advisories;
    payload.remainingAdvisories = totalAdv;
    cur = measure(false);
    if (cur.bytes <= budget) return cur.txt;
  }

  // 3. Drop verbose repair hints from stdout topFindings (full repair hints live in summary.json).
  if (Array.isArray(payload.topFindings)) {
    for (const f of payload.topFindings) delete f.repair;
    cur = measure(false);
    if (cur.bytes <= budget) return cur.txt;
  }

  // 4. Trim flaggedStrips list in stdout if very long.
  if (Array.isArray(payload.flaggedStrips) && payload.flaggedStrips.length > 6) {
    const totalFlagged = payload.flaggedStrips.length + (payload.remainingFlaggedStrips ?? 0);
    payload.flaggedStrips = payload.flaggedStrips.slice(0, 6);
    payload.remainingFlaggedStrips = totalFlagged - payload.flaggedStrips.length;
    cur = measure(false);
    if (cur.bytes <= budget) return cur.txt;
  }

  // 5. Shorten finding messages & sample lists while keeping unique codes visible.
  if (Array.isArray(payload.topFindings)) {
    for (const f of payload.topFindings) {
      if (typeof f.message === 'string' && f.message.length > 100) f.message = f.message.slice(0, 97) + '...';
      if (Array.isArray(f.selectors) && f.selectors.length > 2) f.selectors = f.selectors.slice(0, 2);
      if (Array.isArray(f.craftIds) && f.craftIds.length > 2) f.craftIds = f.craftIds.slice(0, 2);
    }
    cur = measure(false);
    if (cur.bytes <= budget) return cur.txt;

    let droppedCount = payload.remainingFindings ?? 0;
    while (payload.topFindings.length > 1 && cur.bytes > budget) {
      const removed = payload.topFindings.pop();
      droppedCount += removed.count ?? 1;
      payload.remainingFindings = droppedCount;
      cur = measure(false);
    }
    if (cur.bytes <= budget) return cur.txt;
  }

  // 6. Final safety trims for pathologically long (>250-char) base paths/commands.
  if (Array.isArray(payload.flaggedStrips) && payload.flaggedStrips.length > 2) {
    const totalFlagged = payload.flaggedStrips.length + (payload.remainingFlaggedStrips ?? 0);
    payload.flaggedStrips = payload.flaggedStrips.slice(0, 2);
    payload.remainingFlaggedStrips = totalFlagged - payload.flaggedStrips.length;
    cur = measure(false);
    if (cur.bytes <= budget) return cur.txt;
  }
  if (typeof payload.compositionSummary === 'string' && payload.compositionSummary.length > 160) {
    payload.compositionSummary = payload.compositionSummary.slice(0, 157) + '...';
    cur = measure(false);
    if (cur.bytes <= budget) return cur.txt;
  }
  if (typeof payload.next === 'string' && payload.next.length > 360) {
    payload.next = payload.next.slice(0, 357) + '...';
    cur = measure(false);
    if (cur.bytes <= budget) return cur.txt;
  }
  if (typeof payload.repeatCommand === 'string' && cur.bytes > budget) {
    delete payload.repeatCommand;
    cur = measure(false);
    if (cur.bytes <= budget) return cur.txt;
  }
  // 7. Extreme-path floor: clear flaggedStrips, topFindings, bulky paths, and shrink frames while staying valid JSON <= budget.
  if (Array.isArray(payload.flaggedStrips) && payload.flaggedStrips.length > 0) {
    const totalFlagged = payload.flaggedStrips.length + (payload.remainingFlaggedStrips ?? 0);
    payload.flaggedStrips = [];
    payload.remainingFlaggedStrips = totalFlagged;
    cur = measure(false);
    if (cur.bytes <= budget) return cur.txt;
  }
  if (Array.isArray(payload.topFindings) && payload.topFindings.length > 0) {
    const dropped = payload.topFindings.reduce((n, f) => n + (f.count ?? 1), payload.remainingFindings ?? 0);
    payload.topFindings = [];
    payload.remainingFindings = dropped;
    cur = measure(false);
    if (cur.bytes <= budget) return cur.txt;
  }
  if (Array.isArray(payload.frames) && payload.frames.length > 0) {
    payload.frames = payload.frames.map(fr => ({ width: fr.width, errors: fr.errors, review: fr.review }));
    cur = measure(false);
    if (cur.bytes <= budget) return cur.txt;
  }
  for (const key of ['compositionSummary', 'stateSummary', 'overviews', 'overview', 'overviewMobile', 'source', 'sourceSha256', 'assetsSha256']) {
    if (key in payload) {
      delete payload[key];
      cur = measure(false);
      if (cur.bytes <= budget) return cur.txt;
    }
  }
  if (typeof payload.next === 'string' && payload.next.length > 160) {
    payload.next = payload.next.slice(0, 157) + '...';
    cur = measure(false);
    if (cur.bytes <= budget) return cur.txt;
  }
  if (cur.bytes > budget) {
    const minimal = {
      schemaVersion: payload.schemaVersion ?? 2,
      stage: payload.stage ?? 'full',
      status: payload.status,
      passed: payload.passed,
      report: payload.report,
      counts: payload.counts,
      truncatedStdout: true,
    };
    let minTxt = JSON.stringify(minimal);
    if (Buffer.byteLength(minTxt, 'utf8') > budget && typeof minimal.report === 'string') {
      const overhead = Buffer.byteLength(JSON.stringify({ ...minimal, report: '', truncatedPath: true }), 'utf8');
      const allow = Math.max(24, budget - overhead - 4);
      minimal.report = '...' + minimal.report.slice(-allow);
      minimal.truncatedPath = true;
      minTxt = JSON.stringify(minimal);
    }
    return minTxt;
  }
  return cur.txt;
}

async function tryRenderOverview(browser, strips, meta, targetPath, { advisories, width = null, stateLabel = null }) {
  try {
    return await renderOverviewSheet(browser, strips, meta, targetPath);
  } catch (err) {
    advisories.push({
      code: 'overview-render-failed',
      severity: 'advisory',
      check: 'verify',
      width,
      ...(stateLabel ? { state: stateLabel } : {}),
      selector: null,
      craftId: null,
      rect: null,
      message: `Could not render overview contact sheet ${basename(targetPath)}: ${err.message}`,
      evidence: { target: targetPath, error: err.message },
      repair: repairs['overview-render-failed'],
    });
    return null;
  }
}

function isAdvisoryTokenFinding(f) {
  return f?.severity === 'advisory' || f?.code === 'svg-colors';
}

function runSketchStaticTokens(ctx, { results, diagnostics, advisories }) {
  const logPath = join(ctx.directory, 'tokens-static.log');
  const check = { name: 'tokens-static', exitCode: 0, error: null, signal: null, log: logPath, hasFindings: false };
  results.push(check);
  try {
    const html = readFileSync(ctx.source, 'utf8');
    const staticRes = inspectHtml(html, {
      sourceFile: ctx.source,
      projectCss: ctx.projectCss,
      regime: ctx.regime,
    });
    const findings = [];
    const logLines = [];
    let blockingCount = 0;
    for (const w of staticRes.warnings) {
      if (!SKETCH_STATIC_TOKEN_CODES.has(w.code)) continue;
      const isBlocking = SKETCH_BLOCKING_TOKEN_CODES.has(w.code);
      const severity = isBlocking ? 'warning' : 'advisory';
      const item = { code: w.code, severity, message: w.message, line: w.line ?? null, selector: w.selector ?? null, phase: 'static' };
      findings.push(item);
      logLines.push(`${severity} ${w.code}: ${ctx.source}${w.line ? ':' + w.line : ''}${w.selector ? ' [' + w.selector + ']' : ''}: ${w.message}`);
      if (isBlocking) {
        blockingCount++;
        diagnostics.push({ ...item, check: 'tokens-static', severity: 'warning', repair: repairs[w.code] ?? 'Fix the broken token or Google Fonts axis reference.' });
      } else {
        advisories.push({ ...item, check: 'tokens-static', severity: 'advisory', repair: repairs[w.code] ?? 'Advisory static token notice; clean up before full verify.' });
      }
    }
    logLines.push(`tokens-static: ${blockingCount} warning(s), ${findings.length - blockingCount} advisory (sketch fast static check)`);
    writeFileSync(logPath, logLines.join('\n') + '\n');
    const staticReport = {
      schemaVersion: 1,
      source: ctx.source,
      sourceSha256: ctx.before,
      widths: ctx.widthList,
      browserAvailable: false,
      staticOnly: true,
      findings,
      exceptions: staticRes.exceptions,
      summary: { warnings: blockingCount, advisory: findings.length - blockingCount },
    };
    writeFileSync(join(ctx.directory, 'tokens-static.json'), JSON.stringify(staticReport, null, 2) + '\n');
    check.hasFindings = blockingCount > 0;
    check.exitCode = blockingCount > 0 ? 1 : 0;
    return { tokenReport: staticReport, activeTokenWarnings: blockingCount };
  } catch (error) {
    check.exitCode = 1;
    check.evidenceError = error.message;
    writeFileSync(logPath, error.message + '\n');
    return { tokenReport: null, activeTokenWarnings: 0 };
  }
}

function buildCompositionProfile(reportsByWidth, frames, guideState) {
  const desktopFrame = frames.find(f => f.width === 1440) ?? frames.find(f => f.width >= 768) ?? frames[0];
  if (!desktopFrame) return { compositionProfile: null, compositionSummary: null, desktopWidth: null };
  const desktopReport = reportsByWidth.get(desktopFrame.width);
  const raw = desktopReport?.compositionProfile;
  if (!raw || typeof raw !== 'object') return { compositionProfile: null, compositionSummary: null, desktopWidth: desktopFrame.width };

  const vc = guideState?.plan?.visualContract;
  const declaredFonts = typeof vc?.typography === 'string' && vc.typography.trim()
    ? vc.typography.trim()
    : vc?.source === 'library-system' && vc.systemId
      ? `system:${vc.systemId}`
      : vc?.source === 'project-brand' && vc.brandSource
        ? `brand:${vc.brandSource}`
        : null;
  const renderedFonts = [];
  const seenFont = new Set();
  for (const sample of desktopReport?.fonts ?? []) {
    for (const actual of sample?.actual ?? []) {
      if (actual?.glyphCount > 0 && actual.familyName && !seenFont.has(actual.familyName)) {
        seenFont.add(actual.familyName);
        renderedFonts.push(actual.familyName);
      }
    }
  }
  const genStatus = guideState?.plan?.tools?.generation?.status ?? 'unknown';
  const mobileFrame = frames.find(f => f.width <= 500);
  let mobileProfile = null;
  if (mobileFrame) {
    const mobileReport = reportsByWidth.get(mobileFrame.width);
    const mobRaw = mobileReport?.compositionProfile;
    const mobDocH = mobRaw?.documentHeight ?? mobileFrame.capture?.documentHeight ?? null;
    const mobVpH = mobileReport?.viewport?.height ?? mobileFrame.height ?? 844;
    if (Number.isFinite(mobDocH) && mobDocH > 0) {
      const mobRatio = mobRaw?.viewportRatio ?? Math.round((mobDocH / Math.max(1, mobVpH)) * 10) / 10;
      mobileProfile = {
        width: mobileFrame.width,
        documentHeight: mobDocH,
        viewportRatio: mobRatio,
      };
    }
  }
  const profile = {
    ...raw,
    images: {
      ...(raw.images ?? { count: 0, areaShare: 0, inFirstScreen: false }),
      generationTool: genStatus,
    },
    declaredFonts,
    ...(renderedFonts.length ? { renderedFonts } : {}),
    ...(mobileProfile ? { mobile: mobileProfile } : {}),
  };
  const topBg = Array.isArray(profile.sectionBackgrounds) && profile.sectionBackgrounds[0]
    ? `${profile.sectionBackgrounds[0].bg} (${Math.round(profile.sectionBackgrounds[0].heightShare * 100)}%, L=${profile.sectionBackgrounds[0].oklabL})`
    : 'n/a';
  const ws = profile.whitespaceStats;
  const typePart = profile.typographyScale?.h1Px
    ? `${profile.typographyScale.h1Px}/${profile.typographyScale.bodyPx}px (${profile.typographyScale.ratio}x)`
    : `body ${profile.typographyScale?.bodyPx ?? '?'}px`;
  const wsPart = ws
    ? `, coverage ${ws.contentCoverageRatio}, maxGap ${ws.maxVerticalGapPx}px, emptyMargins ${ws.emptyMarginShare}`
    : '';
  const mobilePart = mobileProfile
    ? `, mobile ${mobileProfile.width}×${mobileProfile.documentHeight}px (${mobileProfile.viewportRatio}x vh)${mobileProfile.viewportRatio > 6.5 ? ' [hint: tall mobile scroll > 6.5x vh — consider tighter section pacing or compact multi-column rows where fitting]' : ''}`
    : '';
  const summaryLine = `${desktopFrame.width}×${profile.documentHeight}px (${profile.viewportRatio}x vh), ${profile.topSections} sections, top bg ${topBg}, boxed ${profile.boxedCardSections}/${profile.topSections}, images ${profile.images.count} (area ${Math.round((profile.images.areaShare ?? 0) * 100)}%, firstScreen: ${profile.images.inFirstScreen ? 'yes' : 'no'}, gen: ${genStatus}), type ${typePart}${wsPart}${mobilePart}`;
  return { compositionProfile: profile, compositionSummary: summaryLine, desktopWidth: desktopFrame.width };
}

function checkPlannedChapterDrift(guideState, compositionProfile, desktopWidth, advisories) {
  if (!compositionProfile || !Array.isArray(compositionProfile.sectionBackgrounds) || !compositionProfile.sectionBackgrounds.length) return;
  if ((compositionProfile.topSections ?? 0) < 2) return;
  const vc = guideState?.plan?.visualContract;
  const rawText = [vc?.tonalPlan, vc?.palette].filter(s => typeof s === 'string').join(' ');
  if (!rawText) return;
  // Strip explicit negations like "without dark slabs" or "no dark chapter" before testing promises.
  const cleanedText = rawText.replace(/\b(?:no|without|avoid(?:ing)?)\s+(?:a\s+|any\s+)?(?:dark\s+(?:chapters?|bands?|sections?|slabs?)|paper\s+(?:chapters?|spreads?|bands?)|\.?on-dark|\.?band-chromatic|\.?chapter-light|\.?chapter-paper|full-bleed\s+dark|contrasting\s+(?:chapters?|bands?))(?:\s+or\s+(?:dark\s+(?:chapters?|bands?|sections?|slabs?)|paper\s+(?:chapters?|spreads?|bands?)|\.?chapter-paper|a\s+second\s+accent))?|без\s+(?:т[её]мн\S*\s+(?:глав\S*|секц\S*|полос\S*)|бумажн\S*\s+(?:глав\S*|разворот\S*|полос\S*)|контрастн\S*\s+(?:глав\S*|секц\S*))/gi, ' ');
  const PROMISED_CHAPTER_RE = /(?:^|[\s(,;:])(?:\.?on-dark|\.?band-chromatic|\.?chapter-light|\.?chapter-paper)(?=$|[\s),;:.])|\b(?:dark\s+(?:chapter|band|section)|full-bleed\s+dark|contrasting\s+(?:chapter|band)|paper\s+(?:chapter|spread|band))\b|(?:т[её]мн\S*\s+(?:глав|секц|полос)|бумажн\S*\s+(?:глав|разворот|полос))/i;
  if (!PROMISED_CHAPTER_RE.test(cleanedText)) return;
  const dominant = compositionProfile.sectionBackgrounds[0];
  const dominantL = dominant.oklabL;
  const flatShare = compositionProfile.sectionBackgrounds
    .filter(b => Math.abs((b.oklabL ?? dominantL) - dominantL) < 0.08)
    .reduce((sum, b) => sum + (b.heightShare ?? 0), 0);
  if (flatShare >= 0.95) {
    advisories.push({
      code: 'planned-chapter-missing',
      severity: 'advisory',
      check: 'verify',
      width: desktopWidth,
      selector: null,
      craftId: null,
      rect: null,
      message: `visualContract promised a contrasting chapter, but ${Math.round(flatShare * 100)}% of section height stays within ΔL < 0.08 around L=${dominantL.toFixed(2)} (${dominant.bg}). Implement the planned chapter or explicitly note why it was dropped.`,
      evidence: {
        dominantBg: dominant.bg,
        dominantOklabL: dominantL,
        flatHeightShare: Math.round(flatShare * 1000) / 1000,
        topSections: compositionProfile.topSections,
        sectionBackgrounds: compositionProfile.sectionBackgrounds,
      },
      repair: repairs['planned-chapter-missing'],
    });
  }
}

function collectReportArtifactPaths(rep) {
  const paths = new Set();
  if (rep.overview) paths.add(rep.overview);
  if (rep.overviewMobile) paths.add(rep.overviewMobile);
  if (rep.overviews && typeof rep.overviews === 'object') {
    for (const p of Object.values(rep.overviews)) if (typeof p === 'string' && p) paths.add(p);
  }
  for (const fr of [...(Array.isArray(rep.frames) ? rep.frames : []), ...(Array.isArray(rep.stateFrames) ? rep.stateFrames : [])]) {
    if (fr.screenshot) paths.add(fr.screenshot);
    if (fr.report) paths.add(fr.report);
    if (fr.overview) paths.add(fr.overview);
    for (const st of Array.isArray(fr.strips) ? fr.strips : []) {
      if (st?.screenshot) paths.add(st.screenshot);
    }
  }
  return [...paths].sort();
}

function buildArtifactHashes(rep) {
  const hashes = {};
  for (const p of collectReportArtifactPaths(rep)) {
    try { hashes[p] = sha256(readFileSync(p)); } catch { hashes[p] = null; }
  }
  return hashes;
}

function findCleanFullRunForIncremental(ctx, guideState, visualDigest) {
  if (ctx.stage !== 'tokens-only' || !visualDigest || !existsSync(ctx.verifyRoot)) return null;
  const fullPrefix = `${ctx.baseKey}--`;
  const curProps = ctx.customPropDigests ?? {};
  const candidates = [];
  for (const entry of readdirSync(ctx.verifyRoot, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    if (!entry.name.startsWith(fullPrefix)) continue;
    if (entry.name.slice(fullPrefix.length).includes('--')) continue;
    const summaryPath = join(ctx.verifyRoot, entry.name, 'summary.json');
    if (!existsSync(summaryPath)) continue;
    try {
      const mtimeMs = statSync(summaryPath).mtimeMs;
      candidates.push({ summaryPath, runDir: join(ctx.verifyRoot, entry.name), mtimeMs });
    } catch {}
  }
  candidates.sort((a, b) => b.mtimeMs - a.mtimeMs);
  for (const cand of candidates) {
    let prev;
    try { prev = JSON.parse(readFileSync(cand.summaryPath, 'utf8')); } catch { continue; }
    if (prev?.schemaVersion !== 2) continue;
    if (prev.stage !== 'full') continue;
    if (prev.source !== ctx.source) continue;
    if (prev.sourceUnchanged !== true) continue;
    if (prev.guideEdition !== guideState.edition) continue;
    // Hash 1 (B11): Visual digest of normalized HTML/CSS + full artifact directory manifest.
    if (!prev.visualDigest || prev.visualDigest !== visualDigest) continue;
    // Hash 2 (B12): Exact verification profile digest (all CLI flags + wait + scenario/contract/resolutions SHA-256).
    if (!prev.verifyProfileDigest || prev.verifyProfileDigest !== ctx.verifyProfileDigest) continue;
    // Only deletions of unused `--*` declarations are allowed; never silent value edits or new tokens.
    if (!prev.customPropDigests || typeof prev.customPropDigests !== 'object') continue;
    const onlyUnusedDeleted = Object.entries(curProps).every(([name, digest]) => prev.customPropDigests[name] === digest);
    if (!onlyUnusedDeleted) continue;
    if (prev.counts?.renderErrors !== 0 || prev.counts?.unresolvedReviews !== 0 || prev.counts?.checkFailures !== 0) continue;
    if (!Array.isArray(prev.frames) || !prev.frames.length) continue;
    const allWidthsCovered = ctx.widthList.every(w => {
      const fr = prev.frames.find(f => f.width === w);
      return Boolean(fr && fr.errors === 0 && fr.screenshot);
    });
    if (!allWidthsCovered) continue;
    // Hash 3 (B13): Verify real SHA-256 integrity of EVERY recorded overview PNG, frame PNG, strip PNG, and JSON report on disk.
    if (!prev.artifactHashes || typeof prev.artifactHashes !== 'object') continue;
    const requiredPaths = collectReportArtifactPaths(prev);
    if (!requiredPaths.length) continue;
    let artifactsIntact = true;
    for (const p of requiredPaths) {
      const expected = prev.artifactHashes[p];
      if (typeof expected !== 'string' || !/^[a-f0-9]{64}$/.test(expected)) { artifactsIntact = false; break; }
      try {
        if (sha256(readFileSync(p)) !== expected) { artifactsIntact = false; break; }
      } catch {
        artifactsIntact = false;
        break;
      }
    }
    if (!artifactsIntact) continue;
    return { summaryPath: cand.summaryPath, runDir: cand.runDir, prev };
  }
  return null;
}

function finalizeReport(ctx, state, { captureOutput = false } = {}) {
  const {
    args, statePath, state: guideState, source, targetSpec, stage, keepHistory, widthList,
    safeKey, verifyRoot, preExistingDirs, directory, scriptRoot, initialDigest, before, visualDigest, customPropDigests, verifyProfile, verifyProfileDigest,
    resolutionsData, resolutionsError, projectCss,
  } = ctx;
  const {
    results, diagnostics, advisories, frames, stateFrames, deferredInCalibrate,
    skippedInSketch = [], tokenReport, activeTokenWarnings, stateCoverage,
    reportsByWidth = new Map(), overview = null, overviewMobile = null,
    overviewDarkDesktop = null, overviewDarkMobile = null,
    overviewLightDesktop = null, overviewLightMobile = null,
    overviewHighContrastDesktop = null, overviewHighContrastMobile = null,
    overviewTabs = null,
  } = state;

  const { compositionProfile, compositionSummary, desktopWidth } = buildCompositionProfile(reportsByWidth, frames, guideState);
  checkPlannedChapterDrift(guideState, compositionProfile, desktopWidth, advisories);
  if (guideState?.plan?.regime === 'publication') {
    for (let i = advisories.length - 1; i >= 0; i--) {
      if (advisories[i].code === 'mobile-scroll-bloat') advisories.splice(i, 1);
    }
    for (const fr of [...frames, ...stateFrames]) {
      if (fr.width <= 480 && fr._inspectMeta?.advisory) {
        const beforeLen = fr._inspectMeta.advisory.length;
        fr._inspectMeta.advisory = fr._inspectMeta.advisory.filter(a => a.code !== 'mobile-scroll-bloat');
        const removed = beforeLen - fr._inspectMeta.advisory.length;
        if (removed > 0) fr.advisory = Math.max(0, (fr.advisory || 0) - removed);
      }
    }
  } else if (compositionProfile?.mobile && compositionProfile.documentHeight >= 1600) {
    const mob = compositionProfile.mobile;
    const expansion = mob.documentHeight / Math.max(1, compositionProfile.documentHeight);
    if (mob.viewportRatio >= 8.2 && expansion >= 1.55) {
      const idx = advisories.findIndex(a => a.code === 'mobile-scroll-bloat');
      if (idx >= 0) advisories.splice(idx, 1);
      const mobFrame = frames.find(f => f.width === mob.width) || frames[frames.length - 1];
      if (mobFrame) {
        const bloatMsg = `Mobile page ballooned to ${mob.viewportRatio}x vh (${mob.documentHeight}px, ${expansion.toFixed(2)}x desktop height); compact <= 768px padding, crop tall mobile imagery to 4:3/16:10, and tighten stacked rows.`;
        mobFrame.reviewFindings = mobFrame.reviewFindings ?? [];
        mobFrame.reviewFindings.push({
          code: 'mobile-scroll-bloat',
          severity: 'review',
          selector: 'main',
          craftId: null,
          rect: null,
          message: bloatMsg,
          evidence: { mobileHeight: mob.documentHeight, desktopHeight: compositionProfile.documentHeight, viewportRatio: mob.viewportRatio, expansion: Number(expansion.toFixed(2)) },
          repair: repairs['mobile-scroll-bloat'],
        });
        diagnostics.push({
          severity: 'review',
          code: 'mobile-scroll-bloat',
          check: 'inspect',
          width: mob.width,
          count: 1,
          selector: 'main',
          message: bloatMsg,
          repair: repairs['mobile-scroll-bloat'],
        });
        mobFrame.review = (mobFrame.review || 0) + 1;
        if (idx >= 0) mobFrame.advisory = Math.max(0, (mobFrame.advisory || 0) - 1);
      }
    }
  }

  const allFrames = [...frames, ...stateFrames];
  const { flaggedStrips, flaggedStripDetails } = computeFlaggedStrips(allFrames);
  const overflowByFrame = new Map();
  let cappedFindingsTotal = 0;
  for (const fr of allFrames) {
    const oc = fr._inspectMeta?.overflowCounts;
    if (oc && typeof oc === 'object' && Object.keys(oc).length) {
      overflowByFrame.set(`${fr.width}|${fr.state ?? 'default'}`, oc);
      for (const n of Object.values(oc)) {
        if (Number.isFinite(n) && n > 0) cappedFindingsTotal += n;
      }
    }
    delete fr._inspectMeta;
  }

  const validResolutions = !resolutionsError && resolutionsData ? resolutionsData.items : [];
  const acceptedReviews = [], unresolvedReviews = [];
  for (const fr of allFrames) {
    for (const f of fr.reviewFindings ?? []) {
      const matched = validResolutions.find(item => matchesResolution(f, fr.width, fr.state ?? 'default', item));
      if (matched) {
        const reason = resolutionReason(matched);
        acceptedReviews.push({
          code: f.code,
          width: fr.width,
          state: fr.state ?? 'default',
          selector: f.selector ?? null,
          ...(f.craftId ? { craftId: f.craftId } : {}),
          resolution: matched.resolution,
          rationale: reason,
          ...(matched.reason ? { reason: matched.reason } : {}),
          evidence: matched.evidence ?? null,
        });
      } else {
        unresolvedReviews.push({
          code: f.code,
          width: fr.width,
          state: fr.state ?? 'default',
          selector: f.selector ?? null,
          ...(f.craftId ? { craftId: f.craftId } : {}),
          message: f.message,
        });
      }
    }
    delete fr.reviewFindings;
  }

  const unchanged = computeSourceDigest(source, { projectCss }).sourceSha256 === before;
  const validationExit = r => r.exitCode === 1 && (
    r.name === 'tokens' ? tokenReport?.findings?.some(f => !isAdvisoryTokenFinding(f)) :
    r.name.startsWith('tokens-') ? r.hasFindings :
    r.name === 'inspect' ? frames.some(f => f.errors > 0) :
    r.hasErrors
  );
  const counts = {
    tokenWarnings: tokenReport ? activeTokenWarnings : null,
    renderErrors: allFrames.reduce((n, f) => n + f.errors, 0),
    renderReviews: allFrames.reduce((n, f) => n + f.review, 0),
    unresolvedReviews: unresolvedReviews.length,
    checkFailures: results.filter(r => r.error || r.evidenceError || (r.exitCode !== 0 && !validationExit(r))).length,
    ...(cappedFindingsTotal > 0 ? { cappedFindings: cappedFindingsTotal } : {}),
  };
  const tokensOk = counts.tokenWarnings === 0;
  const framesOk = stage === 'tokens-only' ? true : frames.length === widthList.length;
  const technicalPassed = unchanged && counts.checkFailures === 0 && tokensOk && counts.renderErrors === 0 && framesOk;
  const reviewResolved = stage === 'sketch' ? true : counts.unresolvedReviews === 0;
  const passed = technicalPassed && reviewResolved;

  if (!keepHistory && counts.checkFailures === 0) {
    for (const oldName of preExistingDirs ?? []) {
      if (oldName === basename(directory)) continue;
      const oldDir = join(verifyRoot, oldName);
      try {
        rmSync(oldDir, { recursive: true, force: true });
      } catch {}
    }
  }

  const extraVerifyFlags = [
    ...(stage === 'tokens-only' ? ['--only', 'tokens'] : ['--stage', stage]),
    ...(keepHistory ? ['--keep-history'] : []),
  ];
  const repeat = ['node', join(scriptRoot, 'verify.mjs'), targetSpec, '--state', statePath, ...extraVerifyFlags, ...args].map(quote).join(' ');
  const status = counts.checkFailures ? 'incomplete' : !technicalPassed ? 'failed' : !reviewResolved ? 'needs-review' : 'passed';
  const uncoveredIntervals = allFrames.flatMap(f => (f.uncoveredIntervals ?? []).map(u => ({ width: f.width, state: f.state ?? 'default', ...u })));
  const noGuardFlag = guideState?.unguarded ? ' --no-guard' : '';
  const inspectionReadHint = ` For troubleshooting, flags, and --resolutions schema, read references/inspection.md via: node ${quote(join(scriptRoot, 'craft-guide.mjs'))}${noGuardFlag} read --path references/inspection.md`;

  const incrementalMatch = stage === 'tokens-only' && passed
    ? findCleanFullRunForIncremental(ctx, guideState, visualDigest)
    : null;
  const incrementalConfirmed = Boolean(incrementalMatch);
  const visualVerifiedFrom = incrementalMatch?.summaryPath ?? null;
  const effectiveOverview = overview ?? (incrementalMatch?.prev?.overview && existsSync(incrementalMatch.prev.overview) ? incrementalMatch.prev.overview : null);
  const effectiveOverviewMobile = overviewMobile ?? (incrementalMatch?.prev?.overviewMobile && existsSync(incrementalMatch.prev.overviewMobile) ? incrementalMatch.prev.overviewMobile : null);

  const desktopOverview = effectiveOverview && effectiveOverview !== effectiveOverviewMobile ? effectiveOverview : (effectiveOverview && !effectiveOverviewMobile ? effectiveOverview : null);
  const overviewsMap = {
    ...(desktopOverview ? { desktop: desktopOverview } : {}),
    ...(effectiveOverviewMobile ? { mobile: effectiveOverviewMobile } : {}),
    ...(overviewDarkDesktop ? { darkDesktop: overviewDarkDesktop } : {}),
    ...(overviewDarkMobile ? { darkMobile: overviewDarkMobile } : {}),
    ...(overviewLightDesktop ? { lightDesktop: overviewLightDesktop } : {}),
    ...(overviewLightMobile ? { lightMobile: overviewLightMobile } : {}),
    ...(overviewHighContrastDesktop ? { highContrastDesktop: overviewHighContrastDesktop } : {}),
    ...(overviewHighContrastMobile ? { highContrastMobile: overviewHighContrastMobile } : {}),
    ...(overviewTabs ? { tabs: overviewTabs } : {}),
  };
  const overviews = Object.keys(overviewsMap).length ? overviewsMap : null;

  const baselineOpenNames = [];
  if (desktopOverview) baselineOpenNames.push(basename(desktopOverview));
  if (effectiveOverviewMobile) baselineOpenNames.push(basename(effectiveOverviewMobile));
  for (const fr of frames) {
    const firstPng = fr.strips?.[0]?.screenshot ?? fr.screenshot;
    if (firstPng) {
      const name = basename(firstPng);
      if (!baselineOpenNames.includes(name)) baselineOpenNames.push(name);
    }
  }
  const extraOverviewNames = [overviewDarkDesktop, overviewDarkMobile, overviewLightDesktop, overviewLightMobile, overviewHighContrastDesktop, overviewHighContrastMobile, overviewTabs].filter(Boolean).map(p => basename(p));
  const baselineLabel = baselineOpenNames.length ? baselineOpenNames.join(', ') : 'the rendered PNGs';
  const extraOverviewNote = extraOverviewNames.length ? ` + ${extraOverviewNames.join(', ')}` : '';
  const flaggedNote = flaggedStrips.length
    ? ` plus flaggedStrips (${flaggedStrips.length <= 4 ? flaggedStrips.map(p => basename(p)).join(', ') : `${flaggedStrips.length} strips — see flaggedStrips`}) at 1:1`
    : ' plus any band that looks suspect on an overview at 1:1';

  const reportPath = join(directory, 'summary.json');
  const nextMessage = status === 'needs-review'
    ? `Unresolved review findings block acceptance (passed: false, exit 1). Open ${baselineLabel}${extraOverviewNote}${flaggedNote}, fix confirmed defects or supply valid --resolutions FILE, then re-run.` + inspectionReadHint
    : passed
      ? (stage === 'tokens-only'
        ? (incrementalConfirmed
          ? `Incremental token-only check confirmed: only unused custom-property declarations changed since the clean full render (${basename(incrementalMatch.runDir)}/summary.json); no full screenshot recapture required.`
          : 'Token-only check passed; run full verify.mjs (--width 1440,390 --full) and view final PNGs before delivery.')
        : stage === 'sketch'
          ? `Sketch pass complete. Open ${baselineLabel} to critique composition, chapter rhythm, imagery, and whitespaceStats before detailing, then run full verify.mjs without --stage sketch.`
          : stage === 'calibrate'
            ? 'Calibration passed. Open the 1:1 first-screen PNGs, build remaining sections, and run full verify.mjs without --stage calibrate.'
            : `Tiered visual inspection: open ${baselineLabel}${extraOverviewNote}${flaggedNote}. Reconcile required facts with the brief; full report in ${basename(reportPath)}.`)
      : 'Work remains. Read topFindings and summary.json, fix confirmed causes without removing required content or weakening checks, then repeat this full command. An environment failure must be reported as incomplete, not passed.' + (status === 'failed' ? inspectionReadHint : '');

  const report = {
    schemaVersion: 2,
    stage,
    source,
    sourceSha256: before,
    visualDigest,
    customPropDigests,
    verifyProfile,
    verifyProfileDigest,
    explicitTheme: ctx.explicitTheme ?? null,
    fitMode: ctx.inspectArgs.includes('--fit'),
    ...(initialDigest.assetsSha256 ? { assetsSha256: initialDigest.assetsSha256 } : {}),
    guideEdition: guideState.edition,
    route: guideState.plan.visualPath,
    ...(stage === 'tokens-only' ? { incrementalConfirmed } : {}),
    ...(visualVerifiedFrom ? { visualVerifiedFrom } : {}),
    ...(effectiveOverview ? { overview: effectiveOverview } : {}),
    ...(effectiveOverviewMobile ? { overviewMobile: effectiveOverviewMobile } : {}),
    ...(overviews ? { overviews } : {}),
    flaggedStrips,
    ...(flaggedStripDetails.length ? { flaggedStripDetails } : {}),
    ...(compositionProfile ? { compositionProfile } : {}),
    ...(compositionSummary ? { compositionSummary } : {}),
    checks: results,
    sourceUnchanged: unchanged,
    counts,
    advisoryCount: advisories.length,
    technicalPassed,
    reviewResolved,
    passed,
    clean: passed && counts.renderReviews === 0,
    status,
    acceptedExceptions: tokenReport?.exceptions ?? [],
    acceptedReviews,
    unresolvedReviews,
    ...(resolutionsError && { resolutionsError }),
    stateCoverage,
    ...(uncoveredIntervals.length && { uncoveredIntervals }),
    ...(stage === 'calibrate' && { deferredInCalibrate }),
    ...(stage === 'sketch' && { skippedInSketch }),
    coverage: {
      content: args.includes('--contract') ? 'explicit expectations only' : 'not checked: compare required facts across every frame',
      screenshots: stage === 'tokens-only'
        ? (incrementalConfirmed
          ? `incrementally confirmed from clean full render (${basename(incrementalMatch.runDir)}/summary.json; visualDigest unchanged)`
          : 'not captured (--only tokens mode)')
        : frames.some(f => f.capture.internalScrollRegions > 0)
          ? 'document canvas only; internal scroll regions require separate captures'
          : frames.length === widthList.length && frames.every(f => f.capture.fullDocument)
            ? 'full documents'
            : 'requested frames or regions; not all page content',
    },
    frames,
    ...(stateFrames.length && { stateFrames }),
    diagnostics,
    advisories,
    repeatCommand: repeat,
    next: nextMessage,
    visualReview: 'Not verified by this command. A technical pass is not evidence of visual quality, correct facts or complete accessibility.',
  };
  if (stage !== 'tokens-only') {
    report.artifactHashes = buildArtifactHashes(report);
  }
  writeFileSync(reportPath, JSON.stringify(report, null, 2) + '\n');

  const topFindingsAll = buildGroupedTopFindings(diagnostics, unresolvedReviews, overflowByFrame);
  const compactTopFindings = [];
  let findingsBudget = 0;
  let coveredFindings = 0;
  const totalActiveFindings = topFindingsAll.reduce((sum, g) => sum + (g.count ?? 1), 0);
  for (const item of topFindingsAll) {
    const bytes = Buffer.byteLength(JSON.stringify(item), 'utf8');
    if (findingsBudget + bytes > 2800 && compactTopFindings.length > 0) break;
    compactTopFindings.push(item);
    findingsBudget += bytes;
    coveredFindings += item.count ?? 1;
  }

  const advCodeCounts = new Map();
  for (const f of advisories) {
    if (!f?.code) continue;
    advCodeCounts.set(f.code, (advCodeCounts.get(f.code) ?? 0) + 1);
  }
  const advisorySummary = [...advCodeCounts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 5)
    .map(([code, count]) => ({ code, count }));

  const compactAdvisories = [];
  let advBudget = 0;
  for (const f of advisories) {
    const item = {
      code: f.code,
      width: f.width ?? null,
      ...(f.state ? { state: f.state } : {}),
      ...(f.selector ? { selector: f.selector } : {}),
      ...(f.offlineNetwork !== undefined ? { offlineNetwork: f.offlineNetwork } : {}),
      message: f.message,
    };
    const bytes = Buffer.byteLength(JSON.stringify(item), 'utf8');
    if (advBudget + bytes > 800 && compactAdvisories.length > 0) break;
    compactAdvisories.push(item);
    advBudget += bytes;
  }

  const stateSummary = (stateCoverage.darkTheme.declared || stateCoverage.lightTheme?.declared || stateCoverage.highContrast?.declared || stateCoverage.tabs.total > 0)
    ? {
        darkTheme: stateCoverage.darkTheme.checked ? (stateCoverage.darkTheme.default ? 'default' : 'checked') : (stateCoverage.darkTheme.declared ? 'declared' : false),
        ...(stateCoverage.lightTheme?.declared ? { lightTheme: stateCoverage.lightTheme.checked ? 'checked' : 'declared' } : {}),
        ...(stateCoverage.highContrast?.declared ? { highContrast: stateCoverage.highContrast.checked ? 'checked' : 'declared' } : {}),
        tabsTotal: stateCoverage.tabs.total,
        tabsChecked: stateCoverage.tabs.checked,
        ...(stateCoverage.tabs.keyboard?.applicable ? { tabKeyboardPassed: stateCoverage.tabs.keyboard.passed } : {}),
      }
    : null;

  const compactFrames = frames.map(compactFrameForStdout);
  const stdoutPayload = {
    schemaVersion: 2,
    status,
    passed,
    technicalPassed,
    reviewResolved,
    clean: passed && counts.renderReviews === 0,
    stage,
    source,
    sourceSha256: before,
    report: reportPath,
    counts,
    advisoryCount: advisories.length,
    ...(acceptedReviews.length ? { acceptedReviewCount: acceptedReviews.length } : {}),
    ...(tokenReport?.exceptions?.length ? { acceptedExceptionCount: tokenReport.exceptions.length } : {}),
    ...(resolutionsError ? { resolutionsError } : {}),
    ...(stage === 'calibrate' && deferredInCalibrate.length ? { deferredInCalibrateCount: deferredInCalibrate.length } : {}),
    ...(stage === 'sketch' && skippedInSketch.length ? { skippedInSketch } : {}),
    ...(stage === 'tokens-only' ? { incrementalConfirmed } : {}),
    ...(visualVerifiedFrom ? { visualVerifiedFrom } : {}),
    ...(effectiveOverview ? { overview: effectiveOverview } : {}),
    ...(effectiveOverviewMobile ? { overviewMobile: effectiveOverviewMobile } : {}),
    ...(overviews ? { overviews } : {}),
    flaggedStrips,
    ...(compositionSummary ? { compositionSummary } : {}),
    ...(stateSummary ? { stateSummary } : {}),
    frames: compactFrames,
    topFindings: compactTopFindings,
    ...(totalActiveFindings > coveredFindings ? { remainingFindings: totalActiveFindings - coveredFindings } : {}),
    ...(compactAdvisories.length ? { advisories: compactAdvisories } : {}),
    ...(advisorySummary.length ? { advisorySummary } : {}),
    ...(advisories.length > compactAdvisories.length ? { remainingAdvisories: advisories.length - compactAdvisories.length } : {}),
    next: nextMessage,
    repeatCommand: repeat,
  };

  if (captureOutput) {
    return { exitCode: passed ? 0 : 1, payload: stdoutPayload, report };
  }
  console.log(fitStdoutPayload(stdoutPayload, VERIFY_STDOUT_BUDGET_BYTES));
  return passed ? 0 : 1;
}

function emptyStateCoverage() {
  return {
    darkTheme: { declared: false, checked: false, frames: [] },
    lightTheme: { declared: false, checked: false, frames: [] },
    highContrast: { declared: false, checked: false, frames: [] },
    tabs: { total: 0, totalChecks: 0, checked: 0, keyboard: { applicable: false, tested: false, passed: null }, perWidth: [], frames: [] },
  };
}

function populateKeyboardCoverage(stateCoverage, reportsByWidth) {
  const keyboardReports = [...reportsByWidth.values()].map(r => r?.discoveredStates?.tabKeyboard).filter(Boolean);
  const applicableKb = keyboardReports.filter(k => k.applicable);
  if (applicableKb.length) {
    const tested = applicableKb.every(k => k.tested);
    const anyFailed = applicableKb.some(k => k.passed === false);
    stateCoverage.tabs.keyboard = {
      applicable: true,
      tested,
      passed: tested ? !anyFailed : (anyFailed ? false : null),
    };
  }
}

function collectAdvisoriesFromReport(report, check, width, stateLabel, advisories) {
  for (const f of report.advisory ?? []) {
    advisories.push({
      ...f,
      severity: 'advisory',
      check,
      width,
      ...(stateLabel && { state: stateLabel }),
      repair: repairs[f.code] ?? 'Advisory notice; review visually if relevant.',
    });
  }
}

export function detectTabLayoutShifts(baseReport, tabReport, { tabSelector = null, stateLabel = 'tab', width = null } = {}) {
  const bRects = baseReport?.regionRects;
  const tRects = tabReport?.regionRects;
  if (!bRects || !tRects) return [];
  const SHIFT_TOLERANCE = 2;
  const round1 = n => Math.round(n * 10) / 10;
  const bTablists = Array.isArray(bRects.tablists) ? bRects.tablists : [];
  const tTablists = Array.isArray(tRects.tablists) ? tRects.tablists : [];
  const bTabButtons = Array.isArray(bRects.tabButtons) ? bRects.tabButtons : [];
  const bPanels = Array.isArray(bRects.tabpanels) ? bRects.tabpanels : [];
  const tPanels = Array.isArray(tRects.tabpanels) ? tRects.tabpanels : [];
  const bAnchors = Array.isArray(bRects.anchors) ? bRects.anchors : [];
  const tAnchors = Array.isArray(tRects.anchors) ? tRects.anchors : [];
  const scrollChanged =
    Math.abs((tRects.scroll?.y ?? 0) - (bRects.scroll?.y ?? 0)) > 1 ||
    Math.abs((tRects.scroll?.x ?? 0) - (bRects.scroll?.x ?? 0)) > 1;

  const tTablistBySel = new Map(tTablists.map(tl => [tl.selector, tl]));
  const baseTablist =
    (tabSelector ? bTablists.find(tl => Array.isArray(tl.tabSelectors) && tl.tabSelectors.includes(tabSelector)) : null) ??
    (bTablists.length === 1 ? bTablists[0] : null);
  const clickedButton = !baseTablist && tabSelector ? bTabButtons.find(b => b.selector === tabSelector) ?? null : null;

  let baseZoneTop = Infinity, baseZoneBottom = -Infinity;
  const baseZoneBoxes = [];
  const includeBaseBox = r => {
    if (!r || !(r.width > 0) || !(r.height > 0)) return;
    baseZoneTop = Math.min(baseZoneTop, r.y);
    baseZoneBottom = Math.max(baseZoneBottom, r.y + r.height);
    baseZoneBoxes.push(r);
  };
  if (baseTablist) {
    includeBaseBox(baseTablist);
    const panelIdSet = new Set(Array.isArray(baseTablist.panelIds) ? baseTablist.panelIds : []);
    if (panelIdSet.size > 0) {
      for (const p of bPanels) if (p.id && panelIdSet.has(p.id)) includeBaseBox(p);
    } else if (bTablists.length === 1) {
      for (const p of bPanels) includeBaseBox(p);
    }
  } else if (clickedButton) {
    includeBaseBox(clickedButton);
    const btnPanelIds = new Set(Array.isArray(clickedButton.panelIds) ? clickedButton.panelIds : []);
    for (const p of bPanels) if (p.id && btnPanelIds.has(p.id)) includeBaseBox(p);
  }
  const hasZone = Number.isFinite(baseZoneTop) && Number.isFinite(baseZoneBottom);

  const findings = [];
  const seenSelectors = new Set();
  const formatDeltas = (dx, dy, dw, dh) => {
    const parts = [];
    if (Math.abs(dx) > SHIFT_TOLERANCE) parts.push(`dx=${dx > 0 ? '+' : ''}${dx}px`);
    if (Math.abs(dy) > SHIFT_TOLERANCE) parts.push(`dy=${dy > 0 ? '+' : ''}${dy}px`);
    if (Math.abs(dw) > SHIFT_TOLERANCE) parts.push(`dWidth=${dw > 0 ? '+' : ''}${dw}px`);
    if (Math.abs(dh) > SHIFT_TOLERANCE) parts.push(`dHeight=${dh > 0 ? '+' : ''}${dh}px`);
    return parts.join(', ');
  };

  // 1. Check [role="tablist"] stability (the clicked tablist plus any tablist not strictly below the active tab zone).
  for (const bTl of bTablists) {
    const tTl = tTablistBySel.get(bTl.selector);
    if (!tTl) continue;
    const isClicked = baseTablist && bTl.selector === baseTablist.selector;
    if (!isClicked && hasZone) {
      const strictlyBelow = bTl.y >= baseZoneBottom - 2;
      if (strictlyBelow) continue;
    }
    const dx = round1(tTl.x - bTl.x);
    const dy = round1(tTl.y - bTl.y);
    const dw = round1(tTl.width - bTl.width);
    const dh = round1(tTl.height - bTl.height);
    const posUnreliable = (bTl.fixedOrSticky || tTl.fixedOrSticky) && scrollChanged;
    const shifted = posUnreliable
      ? Math.abs(dh) > SHIFT_TOLERANCE
      : (Math.abs(dx) > SHIFT_TOLERANCE || Math.abs(dy) > SHIFT_TOLERANCE || Math.abs(dh) > SHIFT_TOLERANCE);
    if (shifted && !seenSelectors.has(bTl.selector)) {
      seenSelectors.add(bTl.selector);
      const deltaText = formatDeltas(posUnreliable ? 0 : dx, posUnreliable ? 0 : dy, 0, dh);
      findings.push({
        code: 'tab-layout-shift',
        severity: 'review',
        selector: bTl.selector,
        craftId: bTl.craftId ?? null,
        rect: { x: tTl.x, y: tTl.y, width: tTl.width, height: tTl.height },
        message: `Tablist shifted on switching to ${tabSelector ?? stateLabel} (${deltaText}).`,
        evidence: {
          targetKind: 'tablist',
          tabSelector,
          state: stateLabel,
          ...(width != null ? { width } : {}),
          dx: posUnreliable ? 0 : dx,
          dy: posUnreliable ? 0 : dy,
          dWidth: dw,
          dHeight: dh,
          before: { x: bTl.x, y: bTl.y, width: bTl.width, height: bTl.height },
          after: { x: tTl.x, y: tTl.y, width: tTl.width, height: tTl.height },
        },
      });
    }
  }

  // 2. Check paired side-by-side stages and regions above the active tab zone (excluding elements strictly below in flow).
  const tAnchorBySel = new Map(tAnchors.map(a => [a.selector, a]));
  for (const bA of bAnchors) {
    if (seenSelectors.has(bA.selector)) continue;
    if (bA.isTabList || bA.isTabPanel || bA.insideTabPanel || bA.containsTabList || bA.containsTabPanel) continue;
    const tA = tAnchorBySel.get(bA.selector);
    if (!tA) continue;
    if (tA.isTabList || tA.isTabPanel || tA.insideTabPanel || tA.containsTabList || tA.containsTabPanel) continue;

    const isPairedSibling = Boolean(
      baseTablist && (
        (Array.isArray(bA.pairedWithTablists) && bA.pairedWithTablists.includes(baseTablist.selector)) ||
        (Array.isArray(tA.pairedWithTablists) && tA.pairedWithTablists.includes(baseTablist.selector))
      )
    );
    if (!isPairedSibling && hasZone && bA.y >= baseZoneBottom - 2) continue;
    const isAboveZone = Boolean(hasZone && bA.y + bA.height <= baseZoneTop + 2);
    let isSideBySideRegion = false;
    if (hasZone && !isPairedSibling && !isAboveZone) {
      for (const box of baseZoneBoxes) {
        const overlapY = Math.min(bA.y + bA.height, box.y + box.height) - Math.max(bA.y, box.y);
        const overlapX = Math.min(bA.x + bA.width, box.x + box.width) - Math.max(bA.x, box.x);
        if (overlapY >= Math.min(20, bA.height * 0.5, box.height * 0.5) && overlapX < Math.min(bA.width, box.width) * 0.25) {
          isSideBySideRegion = true;
          break;
        }
      }
    }
    if (!isPairedSibling && !isAboveZone && !isSideBySideRegion) continue;

    const dx = round1(tA.x - bA.x);
    const dy = round1(tA.y - bA.y);
    const dw = round1(tA.width - bA.width);
    const dh = round1(tA.height - bA.height);
    const posUnreliable = (bA.fixedOrSticky || tA.fixedOrSticky) && scrollChanged;
    const shifted = posUnreliable
      ? (Math.abs(dw) > SHIFT_TOLERANCE || Math.abs(dh) > SHIFT_TOLERANCE)
      : (Math.abs(dx) > SHIFT_TOLERANCE || Math.abs(dy) > SHIFT_TOLERANCE || Math.abs(dw) > SHIFT_TOLERANCE || Math.abs(dh) > SHIFT_TOLERANCE);
    if (shifted) {
      seenSelectors.add(bA.selector);
      const label = bA.craftId ? `${bA.craftId} (${bA.selector})` : bA.selector;
      const targetKind = isPairedSibling || isSideBySideRegion ? 'paired-stage' : 'region-above';
      const deltaText = formatDeltas(posUnreliable ? 0 : dx, posUnreliable ? 0 : dy, dw, dh);
      findings.push({
        code: 'tab-layout-shift',
        severity: 'review',
        selector: bA.selector,
        craftId: bA.craftId ?? null,
        rect: { x: tA.x, y: tA.y, width: tA.width, height: tA.height },
        message: `Adjacent ${targetKind === 'paired-stage' ? 'paired stage' : 'region'} ${label} shifted or resized on switching to ${tabSelector ?? stateLabel} (${deltaText}).`,
        evidence: {
          targetKind,
          tabSelector,
          state: stateLabel,
          ...(width != null ? { width } : {}),
          dx: posUnreliable ? 0 : dx,
          dy: posUnreliable ? 0 : dy,
          dWidth: dw,
          dHeight: dh,
          before: { x: bA.x, y: bA.y, width: bA.width, height: bA.height },
          after: { x: tA.x, y: tA.y, width: tA.width, height: tA.height },
        },
      });
    }
  }
  return findings;
}

// In-process orchestration over a SINGLE reusable Chromium instance.
export async function verifyInProcess(argv, externalBrowser = null, { captureOutput = false } = {}) {
  const ctx = parseVerifyContext(argv);
  const results = [], diagnostics = [], advisories = [], frames = [], stateFrames = [], deferredInCalibrate = [];
  const stateCoverage = emptyStateCoverage();

  // Fail-fast: reject invalid or stale --resolutions BEFORE launching Chromium.
  if (ctx.resolutionsError) {
    results.push({ name: 'resolutions', exitCode: 1, error: ctx.resolutionsError, evidenceError: ctx.resolutionsError });
    return finalizeReport(ctx, {
      results, diagnostics, advisories, frames, stateFrames, deferredInCalibrate,
      tokenReport: null, activeTokenWarnings: 0, stateCoverage,
    }, { captureOutput });
  }

  let browser = externalBrowser;
  const ownsBrowser = !externalBrowser;
  let browserLaunchErr = null;
  if (ownsBrowser) {
    try {
      browser = await launchBrowser({ prefix: 'craft-design-verify-' });
    } catch (err) {
      browserLaunchErr = err;
    }
  }

  let tokenReport = null;
  let activeTokenWarnings = 0;
  let overviewPath = null;
  let overviewMobilePath = null;
  let overviewDarkDesktopPath = null;
  let overviewDarkMobilePath = null;
  let overviewLightDesktopPath = null;
  let overviewLightMobilePath = null;
  let overviewHighContrastDesktopPath = null;
  let overviewHighContrastMobilePath = null;
  let overviewTabsPath = null;
  const skippedInSketch = ctx.stage === 'sketch' ? ['tokens-runtime', 'tokens-dark', 'inspect-dark', 'tabs'] : [];
  const primaryStaticKeys = new Set();
  const reportsByWidth = new Map();

  const runTokensThemeInProcess = async (themeName) => {
    const checkName = `tokens-${themeName}`;
    const tokThemeLog = join(ctx.directory, `${checkName}.log`);
    const tokThemeCheck = { name: checkName, exitCode: null, error: null, signal: null, log: tokThemeLog };
    results.push(tokThemeCheck);
    try {
      const themeRes = await runTokensCheck({
        file: ctx.targetSpec,
        widths: ctx.widthList,
        mode: ctx.modeVal,
        theme: themeName,
        regime: ctx.regime,
        strict: true,
        json: true,
        projectCss: ctx.projectCss,
        logger: { log: () => {} },
      }, browser);
      tokThemeCheck.exitCode = themeRes.exitCode;
      writeFileSync(tokThemeLog, themeRes.logText);
      const themeTok = themeRes.report;
      if (themeTok.schemaVersion !== 1 || themeTok.sourceSha256 !== ctx.before || !themeTok.browserAvailable) {
        throw new Error(`Missing or mismatched ${themeName} token evidence.`);
      }
      writeFileSync(join(ctx.directory, `${checkName}.json`), JSON.stringify(themeTok, null, 2) + '\n');
      tokThemeCheck.hasFindings = themeTok.findings.some(f => !isAdvisoryTokenFinding(f));
      for (const f of themeTok.findings) {
        // Do not double-count static warnings already reported in the primary tokens check.
        if (isStaticTokenFinding(f) && primaryStaticKeys.has(tokenFindingKey(f))) continue;
        if (isAdvisoryTokenFinding(f)) {
          advisories.push({ ...f, severity: 'advisory', check: checkName, theme: themeName, repair: repairs[f.code] ?? 'Advisory notice; review visually if relevant.' });
        } else {
          activeTokenWarnings++;
          diagnostics.push({ ...f, check: checkName, theme: themeName, severity: 'warning', repair: repairs[f.code] ?? 'Read the linked report and correct the confirmed cause.' });
        }
      }
    } catch (error) {
      if (tokThemeCheck.exitCode === null) tokThemeCheck.exitCode = error?.exitCode ?? 1;
      if (!existsSync(tokThemeLog)) writeFileSync(tokThemeLog, error.message + '\n');
      tokThemeCheck.evidenceError = error.message;
    }
  };

  try {
    // 1. Primary tokens check (in --stage sketch: fast <50ms static-only check without browser mutations).
    if (ctx.stage === 'sketch') {
      const skTok = runSketchStaticTokens(ctx, { results, diagnostics, advisories });
      tokenReport = skTok.tokenReport;
      activeTokenWarnings = skTok.activeTokenWarnings;
    } else {
      const logPath = join(ctx.directory, 'tokens.log');
      const check = { name: 'tokens', exitCode: null, error: null, signal: null, log: logPath };
      results.push(check);
      try {
        const res = await runTokensCheck({
          file: ctx.targetSpec,
          widths: ctx.widthList,
          mode: ctx.modeVal,
          theme: ctx.explicitTheme,
          regime: ctx.regime,
          strict: true,
          json: true,
          projectCss: ctx.projectCss,
          logger: { log: () => {} },
        }, browser);
        check.exitCode = res.exitCode;
        writeFileSync(logPath, res.logText);
        tokenReport = res.report;
        if (
          tokenReport.schemaVersion !== 1 || tokenReport.source !== ctx.source ||
          tokenReport.sourceSha256 !== ctx.before || !Array.isArray(tokenReport.findings) ||
          JSON.stringify(tokenReport.widths) !== JSON.stringify(ctx.widthList) ||
          typeof tokenReport.browserAvailable !== 'boolean'
        ) {
          throw new Error('Missing or mismatched token evidence.');
        }
        writeFileSync(join(ctx.directory, 'tokens.json'), JSON.stringify(tokenReport, null, 2) + '\n');
        for (const f of tokenReport.findings) {
          if (isStaticTokenFinding(f)) primaryStaticKeys.add(tokenFindingKey(f));
          if (isAdvisoryTokenFinding(f)) {
            advisories.push({ ...f, severity: 'advisory', check: 'tokens', repair: repairs[f.code] ?? 'Advisory notice; review visually if relevant.' });
          } else if (ctx.stage === 'calibrate' && (f.code === 'unused-token' || f.code === 'mutation-no-effect')) {
            deferredInCalibrate.push({ ...f, check: 'tokens' });
          } else {
            activeTokenWarnings++;
            diagnostics.push({ ...f, check: 'tokens', severity: 'warning', repair: repairs[f.code] ?? 'Read the linked report and correct the confirmed cause.' });
          }
        }
        if (!tokenReport.browserAvailable) {
          throw new Error(browserLaunchErr ? `Token browser checks are incomplete: ${browserLaunchErr.message}` : 'Token browser checks are incomplete.');
        }
      } catch (error) {
        if (check.exitCode === null) check.exitCode = error?.exitCode ?? 1;
        if (!existsSync(logPath)) writeFileSync(logPath, error.message + '\n');
        check.evidenceError = error.message;
      }
    }

    // Fast --only tokens mode: run tokens (+ opposite polarity / high-contrast if declared) without PNG/inspect.
    if (ctx.stage === 'tokens-only') {
      const darkDeclared = Boolean(tokenReport?.hasDarkTheme) || hasDeclaredDarkThemeInSource(ctx.source, ctx.projectCss);
      const darkFirst = isDarkFirstHtmlSource(ctx.source);
      const hc = hasDeclaredHighContrastInSource(ctx.source, ctx.projectCss);
      stateCoverage.darkTheme.declared = darkDeclared;
      if (darkDeclared && !ctx.explicitTheme) {
        if (darkFirst) {
          stateCoverage.darkTheme.checked = true;
          stateCoverage.darkTheme.default = true;
          stateCoverage.lightTheme.declared = true;
          await runTokensThemeInProcess('light');
          stateCoverage.lightTheme.checked = true;
        } else {
          await runTokensThemeInProcess('dark');
        }
      }
      if (hc.any && !ctx.explicitTheme) {
        stateCoverage.highContrast.declared = true;
        if (hc.attr) await runTokensThemeInProcess('high-contrast');
      }
    } else {
    // Helper to run an in-process inspect step against the shared browser.
    const runInProcessShot = async (name, shotArgv, logPath, extraShotOpts = {}) => {
      const lines = [];
      const logger = {
        log: (...a) => lines.push(a.join(' ')),
        error: (...a) => lines.push(a.join(' ')),
      };
      const check = { name, exitCode: null, error: null, signal: null, log: logPath };
      results.push(check);
      try {
        if (!browser) {
          const msg = browserLaunchErr?.message ?? 'no Chrome, Chromium, Edge or Brave found; set CHROME_PATH or review statically';
          lines.push(msg);
          check.exitCode = 3;
          check.error = msg;
          writeFileSync(logPath, lines.join('\n') + '\n');
          return check;
        }
        const opts = parseShotArgs([...shotArgv, '--inspect']);
        const res = await runShot({ ...opts, ...extraShotOpts, logger }, browser);
        check.exitCode = res.exitCode;
      } catch (error) {
        check.exitCode = error?.exitCode ?? (error?.code === 'NO_BROWSER' || error?.code === 'NO_WEBSOCKET' ? 3 : 1);
        check.error = error.message;
        lines.push(error.message);
      }
      writeFileSync(logPath, lines.join('\n') + (lines.length ? '\n' : ''));
      return check;
    };

    // 2. Primary inspect step across all requested widths.
    if (ctx.stage === 'sketch') {
      const hasDesktopWidth = ctx.widthList.some(w => w >= 600);
      for (const width of ctx.widthList) {
        const isFullWidth = hasDesktopWidth ? width >= 600 : width === ctx.widthList[0];
        const wArgs = [];
        for (let idx = 0; idx < ctx.inspectArgs.length; idx++) {
          if (ctx.inspectArgs[idx] === '--width') { wArgs.push('--width', String(width)); idx++; }
          else if (ctx.inspectArgs[idx] === '--full' && !isFullWidth) { continue; }
          else wArgs.push(ctx.inspectArgs[idx]);
        }
        if (isFullWidth && !wArgs.includes('--fit') && !wArgs.includes('--at') && !wArgs.includes('--full')) wArgs.push('--full');
        const png = join(ctx.directory, ctx.widthList.length > 1 ? `frame-${width}.png` : 'frame.png');
        const logPath = join(ctx.directory, ctx.widthList.length > 1 ? `inspect-${width}.log` : 'inspect.log');
        const checkName = ctx.widthList.length > 1 ? `inspect-${width}` : 'inspect';
        const check = await runInProcessShot(checkName, [ctx.targetSpec, ...wArgs, '--out', png, '--strict'], logPath, { skipHoverContrast: true, skipTabKeyboard: true, skipReducedMotion: true });
        try {
          const reportPath = png.replace(/\.png$/, '.json');
          const report = validateInspectFrame(reportPath, png, width, ctx.before);
          reportsByWidth.set(width, report);
          const strips = Array.isArray(report.strips) ? report.strips : [];
          const errCount = report.findings.filter(f => f.severity === 'error').length;
          const revFindings = report.findings.filter(f => f.severity === 'review');
          const advCount = (report.advisory ?? []).length;
          check.hasErrors = errCount > 0;
          frames.push({
            width, height: report.viewport.height, capture: report.capture, screenshot: png,
            strips, uncoveredIntervals: report.uncoveredIntervals ?? [], report: reportPath,
            sourceSha256: report.sourceSha256, screenshotSha256: report.screenshotSha256,
            ...(Object.keys(report.overflowCounts ?? {}).length ? { overflowCounts: report.overflowCounts } : {}),
            errors: errCount, review: revFindings.length, advisory: advCount, reviewFindings: revFindings,
            _inspectMeta: {
              findings: report.findings,
              advisory: report.advisory ?? [],
              scrollY: report.regionRects?.scroll?.y ?? 0,
              largeVerticalGaps: report.compositionProfile?.whitespaceStats?.largeVerticalGaps ?? [],
              visualZones: report.visualZones ?? null,
              overflowCounts: report.overflowCounts ?? {},
            },
          });
          for (const f of report.findings) {
            diagnostics.push({ ...f, check: checkName, width, repair: repairs[f.code] ?? 'Inspect this finding in the final PNG and correct confirmed defects.' });
          }
          collectAdvisoriesFromReport(report, checkName, width, null, advisories);
        } catch (error) {
          check.evidenceError = error.message;
        }
      }
    } else {
      const logPath = join(ctx.directory, 'inspect.log');
      const check = await runInProcessShot('inspect', [ctx.targetSpec, ...ctx.inspectArgs, '--out', join(ctx.directory, 'frame.png'), '--strict'], logPath);
      try {
        for (const width of ctx.widthList) {
          const png = join(ctx.directory, ctx.widthList.length > 1 ? `frame-${width}.png` : 'frame.png');
          const reportPath = png.replace(/\.png$/, '.json');
          const report = validateInspectFrame(reportPath, png, width, ctx.before);
          reportsByWidth.set(width, report);
          const strips = Array.isArray(report.strips) ? report.strips : [];
          const errCount = report.findings.filter(f => f.severity === 'error').length;
          const revFindings = report.findings.filter(f => f.severity === 'review');
          const advCount = (report.advisory ?? []).length;
          frames.push({
            width, height: report.viewport.height, capture: report.capture, screenshot: png,
            strips, uncoveredIntervals: report.uncoveredIntervals ?? [], report: reportPath,
            sourceSha256: report.sourceSha256, screenshotSha256: report.screenshotSha256,
            ...(Object.keys(report.overflowCounts ?? {}).length ? { overflowCounts: report.overflowCounts } : {}),
            errors: errCount, review: revFindings.length, advisory: advCount, reviewFindings: revFindings,
            _inspectMeta: {
              findings: report.findings,
              advisory: report.advisory ?? [],
              scrollY: report.regionRects?.scroll?.y ?? 0,
              largeVerticalGaps: report.compositionProfile?.whitespaceStats?.largeVerticalGaps ?? [],
              visualZones: report.visualZones ?? null,
              overflowCounts: report.overflowCounts ?? {},
            },
          });
          for (const f of report.findings) {
            diagnostics.push({ ...f, check: 'inspect', width, repair: repairs[f.code] ?? 'Inspect this finding in the final PNG and correct confirmed defects.' });
          }
          collectAdvisoriesFromReport(report, 'inspect', width, null, advisories);
        }
      } catch (error) {
        check.evidenceError = error.message;
      }
    }

    // Generate compact overview-1440.png and overview-390.png contact sheets in full and sketch stages.
    if ((ctx.stage === 'full' || ctx.stage === 'sketch') && browser && frames.length > 0) {
      const desktopFrame = frames.find(f => f.width === 1440) ?? frames.find(f => f.width >= 768) ?? frames[0];
      if (desktopFrame && existsSync(desktopFrame.screenshot)) {
        const targetOverview = join(ctx.directory, `overview-${desktopFrame.width}.png`);
        const ov = await tryRenderOverview(
          browser,
          desktopFrame.strips ?? [],
          {
            width: desktopFrame.width,
            height: desktopFrame.height,
            documentHeight: desktopFrame.capture?.documentHeight ?? desktopFrame.height,
            sourceName: basename(ctx.source),
            fallbackScreenshot: desktopFrame.screenshot,
          },
          targetOverview,
          { advisories, width: desktopFrame.width },
        );
        if (ov) {
          desktopFrame.overview = ov.path;
          overviewPath = ov.path;
          if (desktopFrame.width <= 500 && (desktopFrame.strips?.length ?? 0) > 0) {
            overviewMobilePath = ov.path;
          }
        }
      }
      const mobileFrame = frames.find(f => f.width <= 500 && f !== desktopFrame);
      if (mobileFrame && (mobileFrame.strips?.length ?? 0) > 0 && existsSync(mobileFrame.screenshot)) {
        const targetMobileOverview = join(ctx.directory, `overview-${mobileFrame.width}.png`);
        const ovMob = await tryRenderOverview(
          browser,
          mobileFrame.strips,
          {
            width: mobileFrame.width,
            height: mobileFrame.height,
            documentHeight: mobileFrame.capture?.documentHeight ?? mobileFrame.height,
            sourceName: basename(ctx.source),
            fallbackScreenshot: mobileFrame.screenshot,
          },
          targetMobileOverview,
          { advisories, width: mobileFrame.width },
        );
        if (ovMob) {
          mobileFrame.overview = ovMob.path;
          overviewMobilePath = ovMob.path;
        }
      }
    }

    // Union discoveredStates across ALL checked widths (not only firstReport).
    const discovered = mergeDiscoveredStates(reportsByWidth);
    const isDarkFirst = discovered.initialTheme === 'dark';
    stateCoverage.darkTheme.declared = Boolean(discovered.hasDarkTheme);
    stateCoverage.highContrast.declared = Boolean(discovered.hasHighContrastTheme);
    stateCoverage.tabs.total = discovered.tabs.length;
    populateKeyboardCoverage(stateCoverage, reportsByWidth);

    const hasAt = ctx.inspectArgs.includes('--at');
    const hasThemeFlag = ctx.inspectArgs.includes('--theme');
    const hasClickFlag = ctx.inspectArgs.includes('--click');

    if (ctx.stage === 'full' && !hasAt && reportsByWidth.size > 0) {
      const runThemeInspectInProcess = async ({ themeName, stateLabel, coverageBucket, extraArgs = [], titlePrefix, runTokens = true }) => {
        if (runTokens) await runTokensThemeInProcess(themeName);
        const checkName = `inspect-${themeName}`;
        const outBase = join(ctx.directory, ctx.widthList.length > 1 ? `frame-${themeName}.png` : `frame-${themeName}-${ctx.widthList[0]}.png`);
        const themeLog = join(ctx.directory, `${checkName}.log`);
        const themeCheck = await runInProcessShot(checkName, [ctx.targetSpec, ...ctx.inspectArgs, '--theme', themeName, ...extraArgs, '--out', outBase, '--strict'], themeLog);
        let ovDesktop = null, ovMobile = null;
        try {
          let themeErrors = 0;
          for (const width of ctx.widthList) {
            const png = join(ctx.directory, `frame-${themeName}-${width}.png`);
            const reportPath = png.replace(/\.png$/, '.json');
            const report = validateInspectFrame(reportPath, png, width, ctx.before);
            const errCount = report.findings.filter(f => f.severity === 'error').length;
            const revFindings = report.findings.filter(f => f.severity === 'review');
            const advCount = (report.advisory ?? []).length;
            themeErrors += errCount;
            stateFrames.push({
              state: stateLabel, width, height: report.viewport.height, capture: report.capture,
              screenshot: png, strips: report.strips ?? [], uncoveredIntervals: report.uncoveredIntervals ?? [],
              report: reportPath, sourceSha256: report.sourceSha256, screenshotSha256: report.screenshotSha256,
              ...(Object.keys(report.overflowCounts ?? {}).length ? { overflowCounts: report.overflowCounts } : {}),
              errors: errCount, review: revFindings.length, advisory: advCount, reviewFindings: revFindings,
              _inspectMeta: {
                findings: report.findings,
                advisory: report.advisory ?? [],
                scrollY: report.regionRects?.scroll?.y ?? 0,
                largeVerticalGaps: report.compositionProfile?.whitespaceStats?.largeVerticalGaps ?? [],
                visualZones: report.visualZones ?? null,
                overflowCounts: report.overflowCounts ?? {},
              },
            });
            coverageBucket.frames.push({ width, screenshot: png, report: reportPath, errors: errCount, review: revFindings.length });
            for (const f of report.findings) {
              diagnostics.push({ ...f, check: checkName, state: stateLabel, width, repair: repairs[f.code] ?? `Inspect this finding in the ${stateLabel} PNG and correct confirmed defects.` });
            }
            collectAdvisoriesFromReport(report, checkName, width, stateLabel, advisories);
          }
          themeCheck.hasErrors = themeErrors > 0;
          coverageBucket.checked = coverageBucket.frames.length === ctx.widthList.length;
          if (browser) {
            const themeFrames = stateFrames.filter(f => f.state === stateLabel);
            const tDesk = themeFrames.find(f => f.width === 1440) ?? themeFrames.find(f => f.width >= 768) ?? themeFrames[0];
            if (tDesk && existsSync(tDesk.screenshot)) {
              const ovD = await tryRenderOverview(
                browser,
                tDesk.strips ?? [],
                {
                  width: tDesk.width,
                  height: tDesk.height,
                  documentHeight: tDesk.capture?.documentHeight ?? tDesk.height,
                  sourceName: basename(ctx.source),
                  title: `OVERVIEW ${titlePrefix} · ${basename(ctx.source)}`,
                  fallbackScreenshot: tDesk.screenshot,
                },
                join(ctx.directory, `overview-${themeName}-${tDesk.width}.png`),
                { advisories, width: tDesk.width, stateLabel },
              );
              if (ovD) {
                tDesk.overview = ovD.path;
                if (tDesk.width <= 500) ovMobile = ovD.path;
                else ovDesktop = ovD.path;
              }
            }
            const tMob = themeFrames.find(f => f.width <= 500 && f !== tDesk);
            if (tMob && existsSync(tMob.screenshot)) {
              const ovM = await tryRenderOverview(
                browser,
                tMob.strips ?? [],
                {
                  width: tMob.width,
                  height: tMob.height,
                  documentHeight: tMob.capture?.documentHeight ?? tMob.height,
                  sourceName: basename(ctx.source),
                  title: `OVERVIEW ${titlePrefix} MOBILE · ${basename(ctx.source)}`,
                  fallbackScreenshot: tMob.screenshot,
                },
                join(ctx.directory, `overview-${themeName}-${tMob.width}.png`),
                { advisories, width: tMob.width, stateLabel },
              );
              if (ovM) {
                tMob.overview = ovM.path;
                ovMobile = ovM.path;
              }
            }
          }
        } catch (error) {
          themeCheck.evidenceError = error.message;
        }
        return { ovDesktop, ovMobile };
      };

      // 3. Opposite-polarity dual-theme verification (dark for light-first; light for dark-first <html data-theme="dark">).
      if (discovered.hasDarkTheme && !hasThemeFlag) {
        if (isDarkFirst) {
          stateCoverage.darkTheme.checked = frames.length === ctx.widthList.length;
          stateCoverage.darkTheme.default = true;
          stateCoverage.darkTheme.frames = frames.map(f => ({ width: f.width, screenshot: f.screenshot, report: f.report, errors: f.errors, review: f.review }));
          stateCoverage.lightTheme.declared = true;
          const ov = await runThemeInspectInProcess({
            themeName: 'light',
            stateLabel: 'light-theme',
            coverageBucket: stateCoverage.lightTheme,
            titlePrefix: 'LIGHT',
          });
          overviewLightDesktopPath = ov.ovDesktop;
          overviewLightMobilePath = ov.ovMobile;
        } else {
          const ov = await runThemeInspectInProcess({
            themeName: 'dark',
            stateLabel: 'dark-theme',
            coverageBucket: stateCoverage.darkTheme,
            titlePrefix: 'DARK',
          });
          overviewDarkDesktopPath = ov.ovDesktop;
          overviewDarkMobilePath = ov.ovMobile;
        }
      }

      // 3b. Declared High-Contrast tier ([data-theme="high-contrast"] or @media (prefers-contrast: more)).
      if (discovered.hasHighContrastTheme && !hasThemeFlag) {
        const ov = await runThemeInspectInProcess({
          themeName: 'high-contrast',
          stateLabel: 'high-contrast',
          coverageBucket: stateCoverage.highContrast,
          extraArgs: ['--high-contrast'],
          titlePrefix: 'HIGH CONTRAST',
          runTokens: Boolean(discovered.hasHighContrastAttr),
        });
        overviewHighContrastDesktopPath = ov.ovDesktop;
        overviewHighContrastMobilePath = ov.ovMobile;
      }

      // 4. Inactive tabs across all checked widths reusing the SAME browser.
      if (!hasClickFlag) {
        for (const tabWidth of ctx.widthList) {
          const widthTabs = reportsByWidth.get(tabWidth)?.discoveredStates?.tabs;
          if (!Array.isArray(widthTabs) || !widthTabs.length) continue;
          const inactiveTabs = [], seenTabSel = new Set();
          for (const t of widthTabs) {
            if (!t.selected && t.visible !== false && t.selector && !seenTabSel.has(t.selector)) {
              seenTabSel.add(t.selector);
              inactiveTabs.push(t);
              if (inactiveTabs.length >= 6) break;
            }
          }
          if (!inactiveTabs.length) {
            stateCoverage.tabs.perWidth.push({ width: tabWidth, total: widthTabs.length, inactive: 0, checked: 0 });
            continue;
          }
          stateCoverage.tabs.totalChecks += inactiveTabs.length;
          const widthStat = { width: tabWidth, total: widthTabs.length, inactive: inactiveTabs.length, checked: 0 };
          stateCoverage.tabs.perWidth.push(widthStat);
          const tabInspectArgs = [];
          for (let idx = 0; idx < ctx.inspectArgs.length; idx++) {
            if (ctx.inspectArgs[idx] === '--width') { tabInspectArgs.push('--width', String(tabWidth)); idx++; }
            else if (ctx.inspectArgs[idx] === '--contract') { idx++; }
            else tabInspectArgs.push(ctx.inspectArgs[idx]);
          }
          if (!tabInspectArgs.includes('--strips-near-click')) tabInspectArgs.push('--strips-near-click');
          for (let tIdx = 0; tIdx < inactiveTabs.length; tIdx++) {
            const tab = inactiveTabs[tIdx], n = tIdx + 1;
            const tabPng = join(ctx.directory, `state-tab-${n}-${tabWidth}.png`);
            const tabLog = join(ctx.directory, `inspect-tab-${n}-${tabWidth}.log`);
            const tabCheck = await runInProcessShot(`inspect-tab-${n}-${tabWidth}`, [ctx.targetSpec, ...tabInspectArgs, '--click', tab.selector, '--out', tabPng, '--strict'], tabLog);
            try {
              const reportPath = tabPng.replace(/\.png$/, '.json');
              const report = validateInspectFrame(reportPath, tabPng, tabWidth, ctx.before);
              const shiftFindings = detectTabLayoutShifts(reportsByWidth.get(tabWidth), report, { tabSelector: tab.selector, stateLabel: `tab-${n}`, width: tabWidth });
              const combinedFindings = [...report.findings, ...shiftFindings];
              const errCount = combinedFindings.filter(f => f.severity === 'error').length;
              const revFindings = combinedFindings.filter(f => f.severity === 'review');
              const advCount = (report.advisory ?? []).length;
              tabCheck.hasErrors = errCount > 0;
              stateFrames.push({
                state: `tab-${n}`, tabIndex: tab.index, selector: tab.selector, width: tabWidth,
                height: report.viewport.height, capture: report.capture, screenshot: tabPng,
                strips: report.strips ?? [], ...(report.stripScope ? { stripScope: report.stripScope } : {}),
                uncoveredIntervals: report.uncoveredIntervals ?? [],
                report: reportPath, sourceSha256: report.sourceSha256, screenshotSha256: report.screenshotSha256,
                ...(Object.keys(report.overflowCounts ?? {}).length ? { overflowCounts: report.overflowCounts } : {}),
                errors: errCount, review: revFindings.length, advisory: advCount, reviewFindings: revFindings,
                _inspectMeta: {
                  findings: combinedFindings,
                  advisory: report.advisory ?? [],
                  scrollY: report.regionRects?.scroll?.y ?? 0,
                  largeVerticalGaps: report.compositionProfile?.whitespaceStats?.largeVerticalGaps ?? [],
                  visualZones: report.visualZones ?? null,
                  overflowCounts: report.overflowCounts ?? {},
                },
              });
              stateCoverage.tabs.frames.push({ index: n, tabIndex: tab.index, selector: tab.selector, text: tab.text, width: tabWidth, screenshot: tabPng, report: reportPath, errors: errCount, review: revFindings.length });
              stateCoverage.tabs.checked++;
              widthStat.checked++;
              for (const f of combinedFindings) {
                diagnostics.push({ ...f, check: `inspect-tab-${n}-${tabWidth}`, state: `tab-${n}`, width: tabWidth, repair: repairs[f.code] ?? 'Inspect this finding in the tab state PNG and correct confirmed defects.' });
              }
              collectAdvisoriesFromReport(report, `inspect-tab-${n}-${tabWidth}`, tabWidth, `tab-${n}`, advisories);
            } catch (error) {
              tabCheck.evidenceError = error.message;
            }
          }
        }
        if (browser) {
          const tabSpec = buildTabOverviewSpec(stateFrames, ctx.source);
          if (tabSpec) {
            const ovTabs = await tryRenderOverview(
              browser,
              tabSpec.tiles,
              tabSpec.meta,
              join(ctx.directory, 'overview-tabs.png'),
              { advisories, width: null, stateLabel: 'tabs' },
            );
            if (ovTabs) overviewTabsPath = ovTabs.path;
          }
        }
      }
    }
    }
  } finally {
    if (ownsBrowser && browser) await browser.close();
  }

  return finalizeReport(ctx, {
    results, diagnostics, advisories, frames, stateFrames, deferredInCalibrate,
    skippedInSketch, tokenReport, activeTokenWarnings, stateCoverage,
    reportsByWidth, overview: overviewPath, overviewMobile: overviewMobilePath,
    overviewDarkDesktop: overviewDarkDesktopPath, overviewDarkMobile: overviewDarkMobilePath,
    overviewLightDesktop: overviewLightDesktopPath, overviewLightMobile: overviewLightMobilePath,
    overviewHighContrastDesktop: overviewHighContrastDesktopPath, overviewHighContrastMobile: overviewHighContrastMobilePath,
    overviewTabs: overviewTabsPath,
  }, { captureOutput });
}

// Synchronous custom-runner path for mocked/injected unit-test runners.
function verifyWithRunner(argv, run) {
  const ctx = parseVerifyContext(argv);
  const results = [], diagnostics = [], advisories = [], frames = [], stateFrames = [], deferredInCalibrate = [];
  const skippedInSketch = ctx.stage === 'sketch' ? ['tokens-runtime', 'tokens-dark', 'inspect-dark', 'tabs'] : [];
  const stateCoverage = emptyStateCoverage();

  // Fail-fast: reject invalid or stale --resolutions BEFORE invoking any runner.
  if (ctx.resolutionsError) {
    results.push({ name: 'resolutions', exitCode: 1, error: ctx.resolutionsError, evidenceError: ctx.resolutionsError });
    return finalizeReport(ctx, {
      results, diagnostics, advisories, frames, stateFrames, deferredInCalibrate,
      skippedInSketch, tokenReport: null, activeTokenWarnings: 0, stateCoverage,
    });
  }

  const primaryOverviewWidth = ctx.widthList.includes(1440) ? 1440 : ctx.widthList[0];
  const primaryOverviewArgs = ctx.stage === 'full'
    ? ['--overview-prefix', join(ctx.directory, 'overview')]
    : ctx.stage === 'sketch'
      ? ['--overview', join(ctx.directory, `overview-${primaryOverviewWidth}.png`)]
      : [];
  const tokensJsonPath = join(ctx.directory, 'tokens.json');
  const steps = ctx.stage === 'sketch'
    ? [['inspect', [ctx.targetSpec, ...ctx.inspectArgs, ...primaryOverviewArgs, '--out', join(ctx.directory, 'frame.png'), '--strict']]]
    : ctx.stage === 'tokens-only'
      ? [['tokens', ['check', ctx.targetSpec, '--width', ctx.widths, ...ctx.modeArgs, ...ctx.themeArgs, ...ctx.regimeArgs, ...ctx.projectCssArgs, '--strict', '--json', '--out', tokensJsonPath]]]
      : [
          ['tokens', ['check', ctx.targetSpec, '--width', ctx.widths, ...ctx.modeArgs, ...ctx.themeArgs, ...ctx.regimeArgs, ...ctx.projectCssArgs, '--strict', '--json', '--out', tokensJsonPath]],
          ['inspect', [ctx.targetSpec, ...ctx.inspectArgs, ...primaryOverviewArgs, '--out', join(ctx.directory, 'frame.png'), '--strict']],
        ];
  let tokenReport = null;
  let activeTokenWarnings = 0;
  if (ctx.stage === 'sketch') {
    const skTok = runSketchStaticTokens(ctx, { results, diagnostics, advisories });
    tokenReport = skTok.tokenReport;
    activeTokenWarnings = skTok.activeTokenWarnings;
  }
  let overviewPath = null;
  let overviewMobilePath = null;
  let overviewDarkDesktopPath = null;
  let overviewDarkMobilePath = null;
  let overviewLightDesktopPath = null;
  let overviewLightMobilePath = null;
  let overviewHighContrastDesktopPath = null;
  let overviewHighContrastMobilePath = null;
  let overviewTabsPath = null;
  const primaryStaticKeys = new Set();
  const reportsByWidth = new Map();

  const runTokensThemeSync = (themeName) => {
    const checkName = `tokens-${themeName}`;
    const tokThemeJsonPath = join(ctx.directory, `${checkName}.json`);
    const tokThemeRes = run(process.execPath, [join(ctx.scriptRoot, 'tokens.mjs'), 'check', ctx.targetSpec, '--width', ctx.widths, ...ctx.modeArgs, '--theme', themeName, ...ctx.regimeArgs, ...ctx.projectCssArgs, '--strict', '--json', '--out', tokThemeJsonPath], { encoding: 'utf8', maxBuffer: 8 * 1024 * 1024, timeout: 180000 });
    const tokThemeLog = join(ctx.directory, `${checkName}.log`);
    writeFileSync(tokThemeLog, (tokThemeRes.stdout ?? '') + (tokThemeRes.stderr ?? '') + (tokThemeRes.error ? '\n' + tokThemeRes.error.message : ''));
    const tokThemeCheck = { name: checkName, exitCode: tokThemeRes.status ?? null, error: tokThemeRes.error?.message ?? null, signal: tokThemeRes.signal ?? null, log: tokThemeLog };
    results.push(tokThemeCheck);
    try {
      const fromDisk = existsSync(tokThemeJsonPath);
      const themeTok = JSON.parse(fromDisk ? readFileSync(tokThemeJsonPath, 'utf8') : tokThemeRes.stdout);
      if (themeTok.schemaVersion !== 1 || themeTok.sourceSha256 !== ctx.before || !themeTok.browserAvailable) throw new Error(`Missing or mismatched ${themeName} token evidence.`);
      if (!fromDisk) writeFileSync(tokThemeJsonPath, JSON.stringify(themeTok, null, 2) + '\n');
      tokThemeCheck.hasFindings = themeTok.findings.some(f => !isAdvisoryTokenFinding(f));
      for (const f of themeTok.findings) {
        if (isStaticTokenFinding(f) && primaryStaticKeys.has(tokenFindingKey(f))) continue;
        if (isAdvisoryTokenFinding(f)) {
          advisories.push({ ...f, severity: 'advisory', check: checkName, theme: themeName, repair: repairs[f.code] ?? 'Advisory notice; review visually if relevant.' });
        } else {
          activeTokenWarnings++;
          diagnostics.push({ ...f, check: checkName, theme: themeName, severity: 'warning', repair: repairs[f.code] ?? 'Read the linked report and correct the confirmed cause.' });
        }
      }
    } catch (error) { tokThemeCheck.evidenceError = error.message; }
  };

  for (const [name, options] of steps) {
    const result = run(process.execPath, [join(ctx.scriptRoot, name + '.mjs'), ...options], { encoding: 'utf8', maxBuffer: 8 * 1024 * 1024, timeout: 180000 });
    const logPath = join(ctx.directory, name + '.log');
    writeFileSync(logPath, (result.stdout ?? '') + (result.stderr ?? '') + (result.error ? '\n' + result.error.message : ''));
    const check = { name, exitCode: result.status ?? null, error: result.error?.message ?? null, signal: result.signal ?? null, log: logPath };
    results.push(check);
    try {
      if (name === 'tokens') {
        const tokFromDisk = existsSync(tokensJsonPath);
        tokenReport = JSON.parse(tokFromDisk ? readFileSync(tokensJsonPath, 'utf8') : result.stdout);
        if (tokenReport.schemaVersion !== 1 || tokenReport.source !== ctx.source || tokenReport.sourceSha256 !== ctx.before || !Array.isArray(tokenReport.findings) || JSON.stringify(tokenReport.widths) !== JSON.stringify(ctx.widthList) || typeof tokenReport.browserAvailable !== 'boolean') {
          throw new Error('Missing or mismatched token evidence.');
        }
        if (!tokFromDisk) writeFileSync(tokensJsonPath, JSON.stringify(tokenReport, null, 2) + '\n');
        for (const f of tokenReport.findings) {
          if (isStaticTokenFinding(f)) primaryStaticKeys.add(tokenFindingKey(f));
          if (isAdvisoryTokenFinding(f)) {
            advisories.push({ ...f, severity: 'advisory', check: name, repair: repairs[f.code] ?? 'Advisory notice; review visually if relevant.' });
          } else if (ctx.stage === 'calibrate' && (f.code === 'unused-token' || f.code === 'mutation-no-effect')) {
            deferredInCalibrate.push({ ...f, check: name });
          } else {
            activeTokenWarnings++;
            diagnostics.push({ ...f, check: name, severity: 'warning', repair: repairs[f.code] ?? 'Read the linked report and correct the confirmed cause.' });
          }
        }
        if (!tokenReport.browserAvailable) throw new Error('Token browser checks are incomplete.');
      } else {
        for (const width of ctx.widthList) {
          const png = join(ctx.directory, ctx.widthList.length > 1 ? 'frame-' + width + '.png' : 'frame.png');
          const reportPath = png.replace(/\.png$/, '.json'), report = validateInspectFrame(reportPath, png, width, ctx.before);
          reportsByWidth.set(width, report);
          if (report.overview) {
            if (width <= 500 && !overviewMobilePath) overviewMobilePath = report.overview;
            else if (width > 500 && !overviewPath) overviewPath = report.overview;
          }
          if (report.overviewError) {
            advisories.push({
              code: 'overview-render-failed',
              severity: 'advisory',
              check: name,
              width,
              selector: null,
              craftId: null,
              rect: null,
              message: `Could not render overview contact sheet: ${report.overviewError}`,
              evidence: { error: report.overviewError },
              repair: repairs['overview-render-failed'],
            });
          }
          const strips = Array.isArray(report.strips) ? report.strips : [];
          frames.push({
            width, height: report.viewport.height, capture: report.capture, screenshot: png,
            ...(report.overview ? { overview: report.overview } : {}),
            strips, uncoveredIntervals: report.uncoveredIntervals ?? [], report: reportPath,
            sourceSha256: report.sourceSha256, screenshotSha256: report.screenshotSha256,
            ...(Object.keys(report.overflowCounts ?? {}).length ? { overflowCounts: report.overflowCounts } : {}),
            errors: report.findings.filter(f => f.severity === 'error').length,
            review: report.findings.filter(f => f.severity === 'review').length,
            advisory: (report.advisory ?? []).length,
            reviewFindings: report.findings.filter(f => f.severity === 'review'),
            _inspectMeta: {
              findings: report.findings,
              advisory: report.advisory ?? [],
              scrollY: report.regionRects?.scroll?.y ?? 0,
              largeVerticalGaps: report.compositionProfile?.whitespaceStats?.largeVerticalGaps ?? [],
              visualZones: report.visualZones ?? null,
              overflowCounts: report.overflowCounts ?? {},
            },
          });
          for (const f of report.findings) diagnostics.push({ ...f, check: name, width, repair: repairs[f.code] ?? 'Inspect this finding in the final PNG and correct confirmed defects.' });
          collectAdvisoriesFromReport(report, name, width, null, advisories);
        }
        if (!overviewPath && overviewMobilePath) overviewPath = overviewMobilePath;
      }
    } catch (error) { check.evidenceError = error.message; }
  }

  if (ctx.stage === 'tokens-only') {
    const darkDeclared = Boolean(tokenReport?.hasDarkTheme) || hasDeclaredDarkThemeInSource(ctx.source, ctx.projectCss);
    const darkFirst = isDarkFirstHtmlSource(ctx.source);
    const hc = hasDeclaredHighContrastInSource(ctx.source, ctx.projectCss);
    stateCoverage.darkTheme.declared = darkDeclared;
    if (darkDeclared && !ctx.explicitTheme) {
      if (darkFirst) {
        stateCoverage.darkTheme.checked = true;
        stateCoverage.darkTheme.default = true;
        stateCoverage.lightTheme.declared = true;
        runTokensThemeSync('light');
        stateCoverage.lightTheme.checked = true;
      } else {
        runTokensThemeSync('dark');
      }
    }
    if (hc.any && !ctx.explicitTheme) {
      stateCoverage.highContrast.declared = true;
      if (hc.attr) runTokensThemeSync('high-contrast');
    }
    return finalizeReport(ctx, {
      results, diagnostics, advisories, frames, stateFrames, deferredInCalibrate,
      skippedInSketch, tokenReport, activeTokenWarnings, stateCoverage,
      reportsByWidth, overview: overviewPath, overviewMobile: overviewMobilePath,
    });
  }

  const discovered = mergeDiscoveredStates(reportsByWidth);
  const isDarkFirst = discovered.initialTheme === 'dark';
  stateCoverage.darkTheme.declared = Boolean(discovered.hasDarkTheme);
  stateCoverage.highContrast.declared = Boolean(discovered.hasHighContrastTheme);
  stateCoverage.tabs.total = discovered.tabs.length;
  populateKeyboardCoverage(stateCoverage, reportsByWidth);

  const hasAt = ctx.inspectArgs.includes('--at'), hasThemeFlag = ctx.inspectArgs.includes('--theme'), hasClickFlag = ctx.inspectArgs.includes('--click');
  if (ctx.stage === 'full' && !hasAt && reportsByWidth.size > 0) {
    const runThemeInspectSync = ({ themeName, stateLabel, coverageBucket, extraArgs = [], runTokens = true }) => {
      if (runTokens) runTokensThemeSync(themeName);
      const checkName = `inspect-${themeName}`;
      const outBase = join(ctx.directory, ctx.widthList.length > 1 ? `frame-${themeName}.png` : `frame-${themeName}-${ctx.widthList[0]}.png`);
      const ovArgs = ['--overview-prefix', join(ctx.directory, `overview-${themeName}`)];
      const themeRes = run(process.execPath, [join(ctx.scriptRoot, 'inspect.mjs'), ctx.targetSpec, ...ctx.inspectArgs, ...ovArgs, '--theme', themeName, ...extraArgs, '--out', outBase, '--strict'], { encoding: 'utf8', maxBuffer: 8 * 1024 * 1024, timeout: 180000 });
      const themeLog = join(ctx.directory, `${checkName}.log`);
      writeFileSync(themeLog, (themeRes.stdout ?? '') + (themeRes.stderr ?? '') + (themeRes.error ? '\n' + themeRes.error.message : ''));
      const themeCheck = { name: checkName, exitCode: themeRes.status ?? null, error: themeRes.error?.message ?? null, signal: themeRes.signal ?? null, log: themeLog };
      results.push(themeCheck);
      let ovDesk = null, ovMob = null;
      try {
        let themeErrors = 0;
        for (const width of ctx.widthList) {
          const png = join(ctx.directory, `frame-${themeName}-${width}.png`);
          const reportPath = png.replace(/\.png$/, '.json'), report = validateInspectFrame(reportPath, png, width, ctx.before);
          if (report.overview) {
            if (width <= 500 && !ovMob) ovMob = report.overview;
            else if (width > 500 && !ovDesk) ovDesk = report.overview;
          }
          if (report.overviewError) {
            advisories.push({
              code: 'overview-render-failed',
              severity: 'advisory',
              check: checkName,
              state: stateLabel,
              width,
              selector: null,
              craftId: null,
              rect: null,
              message: `Could not render ${stateLabel} overview contact sheet: ${report.overviewError}`,
              evidence: { error: report.overviewError },
              repair: repairs['overview-render-failed'],
            });
          }
          const errCount = report.findings.filter(f => f.severity === 'error').length;
          const revFindings = report.findings.filter(f => f.severity === 'review');
          themeErrors += errCount;
          stateFrames.push({
            state: stateLabel, width, height: report.viewport.height, capture: report.capture,
            screenshot: png, ...(report.overview ? { overview: report.overview } : {}),
            strips: report.strips ?? [], uncoveredIntervals: report.uncoveredIntervals ?? [],
            report: reportPath, sourceSha256: report.sourceSha256, screenshotSha256: report.screenshotSha256,
            ...(Object.keys(report.overflowCounts ?? {}).length ? { overflowCounts: report.overflowCounts } : {}),
            errors: errCount, review: revFindings.length, advisory: (report.advisory ?? []).length, reviewFindings: revFindings,
            _inspectMeta: {
              findings: report.findings,
              advisory: report.advisory ?? [],
              scrollY: report.regionRects?.scroll?.y ?? 0,
              largeVerticalGaps: report.compositionProfile?.whitespaceStats?.largeVerticalGaps ?? [],
              visualZones: report.visualZones ?? null,
              overflowCounts: report.overflowCounts ?? {},
            },
          });
          coverageBucket.frames.push({ width, screenshot: png, report: reportPath, errors: errCount, review: revFindings.length });
          for (const f of report.findings) diagnostics.push({ ...f, check: checkName, state: stateLabel, width, repair: repairs[f.code] ?? `Inspect this finding in the ${stateLabel} PNG and correct confirmed defects.` });
          collectAdvisoriesFromReport(report, checkName, width, stateLabel, advisories);
        }
        themeCheck.hasErrors = themeErrors > 0;
        coverageBucket.checked = coverageBucket.frames.length === ctx.widthList.length;
      } catch (error) { themeCheck.evidenceError = error.message; }
      return { ovDesk, ovMob };
    };

    if (discovered.hasDarkTheme && !hasThemeFlag) {
      if (isDarkFirst) {
        stateCoverage.darkTheme.checked = frames.length === ctx.widthList.length;
        stateCoverage.darkTheme.default = true;
        stateCoverage.darkTheme.frames = frames.map(f => ({ width: f.width, screenshot: f.screenshot, report: f.report, errors: f.errors, review: f.review }));
        stateCoverage.lightTheme.declared = true;
        const ov = runThemeInspectSync({ themeName: 'light', stateLabel: 'light-theme', coverageBucket: stateCoverage.lightTheme });
        overviewLightDesktopPath = ov.ovDesk;
        overviewLightMobilePath = ov.ovMob;
      } else {
        const ov = runThemeInspectSync({ themeName: 'dark', stateLabel: 'dark-theme', coverageBucket: stateCoverage.darkTheme });
        overviewDarkDesktopPath = ov.ovDesk;
        overviewDarkMobilePath = ov.ovMob;
      }
    }
    if (discovered.hasHighContrastTheme && !hasThemeFlag) {
      const ov = runThemeInspectSync({
        themeName: 'high-contrast',
        stateLabel: 'high-contrast',
        coverageBucket: stateCoverage.highContrast,
        extraArgs: ['--high-contrast'],
        runTokens: Boolean(discovered.hasHighContrastAttr),
      });
      overviewHighContrastDesktopPath = ov.ovDesk;
      overviewHighContrastMobilePath = ov.ovMob;
    }

    if (!hasClickFlag) {
      for (const tabWidth of ctx.widthList) {
        const widthTabs = reportsByWidth.get(tabWidth)?.discoveredStates?.tabs;
        if (!Array.isArray(widthTabs) || !widthTabs.length) continue;
        const inactiveTabs = [], seenTabSel = new Set();
        for (const t of widthTabs) {
          if (!t.selected && t.visible !== false && t.selector && !seenTabSel.has(t.selector)) {
            seenTabSel.add(t.selector);
            inactiveTabs.push(t);
            if (inactiveTabs.length >= 6) break;
          }
        }
        if (!inactiveTabs.length) {
          stateCoverage.tabs.perWidth.push({ width: tabWidth, total: widthTabs.length, inactive: 0, checked: 0 });
          continue;
        }
        stateCoverage.tabs.totalChecks += inactiveTabs.length;
        const widthStat = { width: tabWidth, total: widthTabs.length, inactive: inactiveTabs.length, checked: 0 };
        stateCoverage.tabs.perWidth.push(widthStat);
        const tabInspectArgs = [];
        for (let idx = 0; idx < ctx.inspectArgs.length; idx++) {
          if (ctx.inspectArgs[idx] === '--width') { tabInspectArgs.push('--width', String(tabWidth)); idx++; }
          else if (ctx.inspectArgs[idx] === '--contract') { idx++; }
          else tabInspectArgs.push(ctx.inspectArgs[idx]);
        }
        if (!tabInspectArgs.includes('--strips-near-click')) tabInspectArgs.push('--strips-near-click');
        for (let tIdx = 0; tIdx < inactiveTabs.length; tIdx++) {
          const tab = inactiveTabs[tIdx], n = tIdx + 1;
          const tabPng = join(ctx.directory, `state-tab-${n}-${tabWidth}.png`);
          const tabRes = run(process.execPath, [join(ctx.scriptRoot, 'inspect.mjs'), ctx.targetSpec, ...tabInspectArgs, '--click', tab.selector, '--out', tabPng, '--strict'], { encoding: 'utf8', maxBuffer: 8 * 1024 * 1024, timeout: 180000 });
          const tabLog = join(ctx.directory, `inspect-tab-${n}-${tabWidth}.log`);
          writeFileSync(tabLog, (tabRes.stdout ?? '') + (tabRes.stderr ?? '') + (tabRes.error ? '\n' + tabRes.error.message : ''));
          const tabCheck = { name: `inspect-tab-${n}-${tabWidth}`, exitCode: tabRes.status ?? null, error: tabRes.error?.message ?? null, signal: tabRes.signal ?? null, log: tabLog };
          results.push(tabCheck);
          try {
            const reportPath = tabPng.replace(/\.png$/, '.json'), report = validateInspectFrame(reportPath, tabPng, tabWidth, ctx.before);
            const shiftFindings = detectTabLayoutShifts(reportsByWidth.get(tabWidth), report, { tabSelector: tab.selector, stateLabel: `tab-${n}`, width: tabWidth });
            const combinedFindings = [...report.findings, ...shiftFindings];
            const errCount = combinedFindings.filter(f => f.severity === 'error').length;
            const revFindings = combinedFindings.filter(f => f.severity === 'review');
            tabCheck.hasErrors = errCount > 0;
            stateFrames.push({
              state: `tab-${n}`, tabIndex: tab.index, selector: tab.selector, width: tabWidth,
              height: report.viewport.height, capture: report.capture, screenshot: tabPng,
              strips: report.strips ?? [], ...(report.stripScope ? { stripScope: report.stripScope } : {}),
              uncoveredIntervals: report.uncoveredIntervals ?? [],
              report: reportPath, sourceSha256: report.sourceSha256, screenshotSha256: report.screenshotSha256,
              ...(Object.keys(report.overflowCounts ?? {}).length ? { overflowCounts: report.overflowCounts } : {}),
              errors: errCount, review: revFindings.length, advisory: (report.advisory ?? []).length, reviewFindings: revFindings,
              _inspectMeta: {
                findings: combinedFindings,
                advisory: report.advisory ?? [],
                scrollY: report.regionRects?.scroll?.y ?? 0,
                largeVerticalGaps: report.compositionProfile?.whitespaceStats?.largeVerticalGaps ?? [],
                visualZones: report.visualZones ?? null,
                overflowCounts: report.overflowCounts ?? {},
              },
            });
            stateCoverage.tabs.frames.push({ index: n, tabIndex: tab.index, selector: tab.selector, text: tab.text, width: tabWidth, screenshot: tabPng, report: reportPath, errors: errCount, review: revFindings.length });
            stateCoverage.tabs.checked++;
            widthStat.checked++;
            for (const f of combinedFindings) diagnostics.push({ ...f, check: `inspect-tab-${n}-${tabWidth}`, state: `tab-${n}`, width: tabWidth, repair: repairs[f.code] ?? 'Inspect this finding in the tab state PNG and correct confirmed defects.' });
            collectAdvisoriesFromReport(report, `inspect-tab-${n}-${tabWidth}`, tabWidth, `tab-${n}`, advisories);
          } catch (error) { tabCheck.evidenceError = error.message; }
        }
      }
      const tabSpec = buildTabOverviewSpec(stateFrames, ctx.source);
      if (tabSpec && tabSpec.tiles.every(t => hasPngMagic(t.screenshot))) {
        const specPath = join(ctx.directory, '.overview-tabs-spec.json');
        const tabOvPath = join(ctx.directory, 'overview-tabs.png');
        writeFileSync(specPath, JSON.stringify(tabSpec));
        try {
          const ovRes = run(process.execPath, [join(ctx.scriptRoot, 'shot.mjs'), '--overview-sheet', specPath, '--out', tabOvPath], { encoding: 'utf8', maxBuffer: 4 * 1024 * 1024, timeout: 60000 });
          if (ovRes.status === 0 && existsSync(tabOvPath)) {
            overviewTabsPath = tabOvPath;
          } else {
            const errMsg = (ovRes.stderr || ovRes.error?.message || `exit ${ovRes.status}`).trim();
            advisories.push({
              code: 'overview-render-failed',
              severity: 'advisory',
              check: 'verify',
              state: 'tabs',
              width: null,
              selector: null,
              craftId: null,
              rect: null,
              message: `Could not render overview contact sheet overview-tabs.png: ${errMsg}`,
              evidence: { target: tabOvPath, error: errMsg },
              repair: repairs['overview-render-failed'],
            });
          }
        } finally {
          try { unlinkSync(specPath); } catch {}
        }
      }
    }
  }

  return finalizeReport(ctx, {
    results, diagnostics, advisories, frames, stateFrames, deferredInCalibrate,
    skippedInSketch, tokenReport, activeTokenWarnings, stateCoverage,
    reportsByWidth, overview: overviewPath, overviewMobile: overviewMobilePath,
    overviewDarkDesktop: overviewDarkDesktopPath, overviewDarkMobile: overviewDarkMobilePath,
    overviewLightDesktop: overviewLightDesktopPath, overviewLightMobile: overviewLightMobilePath,
    overviewHighContrastDesktop: overviewHighContrastDesktopPath, overviewHighContrastMobile: overviewHighContrastMobilePath,
    overviewTabs: overviewTabsPath,
  });
}

function isDesignManifestTarget(fileArg) {
  if (!fileArg || fileArg.startsWith('-')) return false;
  const raw = String(fileArg).replace(/[?#].*$/, '');
  if (!/\.json$/i.test(raw)) return false;
  try {
    const abs = resolve(raw);
    if (!existsSync(abs) || !statSync(abs).isFile()) return false;
    const data = JSON.parse(readFileSync(abs, 'utf8'));
    return Boolean(data && typeof data === 'object' && Array.isArray(data.artboards));
  } catch {
    return false;
  }
}

async function verifyManifestBatch(argv) {
  const args = [...argv];
  const manifestArg = args.shift();
  const stateIdx = args.indexOf('--state');
  if (!manifestArg || stateIdx < 0 || !args[stateIdx + 1]) {
    throw new Error('verify.mjs design.json --state STATE [inspection options]');
  }
  const statePath = resolve(args[stateIdx + 1]);
  const guideState = requireReady(statePath);
  const manifestPath = resolve(manifestArg);
  const root = realpathSync(dirname(manifestPath));
  const data = JSON.parse(readFileSync(manifestPath, 'utf8'));
  if (!Array.isArray(data.artboards) || !data.artboards.length) {
    throw new Error('design.json contains no artboards to verify.');
  }

  // Group artboards by unique HTML file (collecting declared widths per file unless --width is explicitly overridden).
  const hasExplicitWidth = args.includes('--width');
  const byFile = new Map();
  for (const item of data.artboards) {
    if (!item || typeof item.file !== 'string' || !item.file.trim()) continue;
    const clean = item.file.replace(/^\/+/, '');
    const candidate = resolve(root, clean);
    if (candidate !== root && !candidate.startsWith(root + sep)) {
      throw new Error(`design.json artboard escapes manifest directory: ${item.file}`);
    }
    const real = realpathSync(candidate);
    if ((real !== root && !real.startsWith(root + sep)) || !statSync(real).isFile()) {
      throw new Error(`design.json artboard file not found inside root: ${item.file}`);
    }
    const rel = relative(root, real).split(sep).join('/');
    let entry = byFile.get(real);
    if (!entry) {
      entry = { absFile: real, relFile: rel, widths: new Set(), ids: [] };
      byFile.set(real, entry);
    }
    entry.ids.push(item.id || rel);
    const w = Number(item.width);
    if (Number.isInteger(w) && w >= 1 && w <= 10000) entry.widths.add(w);
  }
  if (!byFile.size) throw new Error('design.json contains no valid HTML artboards.');

  const verifyRoot = join(dirname(statePath), '.craft-verification');
  mkdirSync(verifyRoot, { recursive: true });
  const batchDir = mkdtempSync(join(verifyRoot, 'design-batch--'));

  let browser = null;
  try {
    browser = await launchBrowser({ prefix: 'craft-design-verify-' });
  } catch {}

  const boardSummaries = [];
  try {
    for (const entry of byFile.values()) {
      const boardArgs = [entry.absFile, ...args];
      if (!hasExplicitWidth) {
        const wList = [...entry.widths].sort((a, b) => b - a);
        boardArgs.push('--width', (wList.length ? wList : [1440, 390]).join(','));
      }
      const res = await verifyInProcess(boardArgs, browser, { captureOutput: true });
      boardSummaries.push({
        file: entry.relFile,
        ids: entry.ids,
        widths: res.payload.frames?.map(f => f.width) ?? [...entry.widths],
        status: res.payload.status,
        passed: res.payload.passed,
        clean: res.payload.clean,
        counts: res.payload.counts,
        report: res.payload.report,
        ...(res.payload.overviews ? { overviews: res.payload.overviews } : {}),
        flaggedStrips: res.payload.flaggedStrips ?? [],
      });
    }
  } finally {
    if (browser) await browser.close();
  }

  const counts = {
    artboards: boardSummaries.length,
    passedArtboards: boardSummaries.filter(b => b.passed).length,
    tokenWarnings: boardSummaries.reduce((n, b) => n + (b.counts?.tokenWarnings ?? 0), 0),
    renderErrors: boardSummaries.reduce((n, b) => n + (b.counts?.renderErrors ?? 0), 0),
    renderReviews: boardSummaries.reduce((n, b) => n + (b.counts?.renderReviews ?? 0), 0),
    unresolvedReviews: boardSummaries.reduce((n, b) => n + (b.counts?.unresolvedReviews ?? 0), 0),
    checkFailures: boardSummaries.reduce((n, b) => n + (b.counts?.checkFailures ?? 0), 0),
  };
  const passed = boardSummaries.every(b => b.passed);
  const clean = boardSummaries.every(b => b.clean);
  const status = counts.checkFailures > 0 ? 'incomplete'
    : boardSummaries.some(b => b.status === 'failed') ? 'failed'
    : boardSummaries.some(b => b.status === 'needs-review') ? 'needs-review'
    : 'passed';

  const summaryPath = join(batchDir, 'summary.json');
  const fullBatch = {
    schemaVersion: 2,
    mode: 'batch',
    manifest: manifestPath,
    title: data.title || basename(root),
    guideEdition: guideState.edition,
    status,
    passed,
    clean,
    counts,
    artboards: boardSummaries,
  };
  writeFileSync(summaryPath, JSON.stringify(fullBatch, null, 2) + '\n');

  const compact = {
    schemaVersion: 2,
    mode: 'batch',
    status,
    passed,
    clean,
    manifest: manifestPath,
    report: summaryPath,
    counts,
    artboards: boardSummaries.map(b => ({
      file: b.file,
      widths: b.widths,
      status: b.status,
      passed: b.passed,
      counts: b.counts,
      report: b.report,
      ...(b.overviews ? { overviews: b.overviews } : {}),
      ...(b.flaggedStrips.length ? { flaggedStrips: b.flaggedStrips.slice(0, 4) } : {}),
    })),
    next: passed
      ? 'Batch verification passed across all design.json artboards. Open each artboard\'s overviews and opening frames for tiered visual inspection.'
      : 'One or more design.json artboards failed or need review; inspect each failing artboard report and re-run verify.mjs design.json.',
  };
  console.log(fitStdoutPayload(compact, VERIFY_STDOUT_BUDGET_BYTES));
  return passed ? 0 : 1;
}

// Default (no `run` injected): in-process orchestration over 1 shared Chromium instance (returns Promise<number>).
// With custom `run` mock (e.g. unit tests): synchronous execution (returns number).
export function verify(argv, run) {
  if (typeof run === 'function') return verifyWithRunner(argv, run);
  if (isDesignManifestTarget(argv?.[0])) return verifyManifestBatch(argv);
  return verifyInProcess(argv);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  void (async () => {
    try { exitClean(await verify(process.argv.slice(2))); }
    catch (error) { console.error('verify: ' + error.message); exitClean(2); }
  })();
}
