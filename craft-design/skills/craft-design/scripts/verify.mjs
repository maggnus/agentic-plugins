#!/usr/bin/env node
// Combined evidence for one source revision. Child success alone is insufficient.
import { readFileSync, writeFileSync, mkdtempSync, readdirSync, rmSync, mkdirSync, statSync, existsSync } from 'node:fs';
import { basename, extname, dirname, resolve, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { requireReady } from './craft-guide.mjs';
import { launchBrowser, sha256, exitClean, computeSourceDigest, collectLocalAssets } from './cdp.mjs';
import { runTokensCheck } from './tokens.mjs';
import { parseShotArgs, runShot, renderOverviewSheet } from './shot.mjs';

const hash = bytes => sha256(bytes);
const quote = value => "'" + String(value).replaceAll("'", "'\"'\"'") + "'";
const STATIC_TOKEN_CODES = new Set([
  'theme-markers', 'theme-position', 'theme-registry', 'undefined-token',
  'literal', 'token-cycle', 'unused-token', 'svg-colors', 'external-css',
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
  if (stage === 'full' && !args.includes('--fit') && !args.includes('--at') && !args.includes('--full')) args.push('--full');
  for (let n = args.indexOf('--strict'); n >= 0; n = args.indexOf('--strict')) args.splice(n, 1);

  const VALUE_FLAGS = new Set(['--height', '--wait', '--at', '--mode', '--theme', '--contract', '--scenario', '--click', '--width', '--resolutions']);
  const BOOL_FLAGS = new Set(['--full', '--strips', '--strips-near-click', '--fit', '--inspect', '--project-css']);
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

  const projectCss = inspectArgs.includes('--project-css');
  const projectCssArgs = projectCss ? ['--project-css'] : [];
  const themeIndex = inspectArgs.indexOf('--theme');
  const explicitTheme = themeIndex >= 0 ? inspectArgs[themeIndex + 1] : null;
  if (explicitTheme !== null && !['dark', 'light'].includes(explicitTheme)) throw new Error('Invalid --theme; expected dark or light.');
  const themeArgs = explicitTheme ? ['--theme', explicitTheme] : [];

  const startedAtMs = Date.now();
  const rawKey = basename(source, extname(source)).replace(/[^\w.]+/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '') || 'artifact';
  const stageSuffix = stage === 'full' ? '' : stage === 'tokens-only' ? '-tokens' : `-${stage}`;
  const safeKey = rawKey + (suffix ? '-' + hash(suffix).slice(0, 6) : '') + stageSuffix;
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

  let resolutionsData = null, resolutionsError = null;
  if (resolutionsPath) {
    const checked = validateResolutionsFile(resolutionsPath, before);
    resolutionsData = checked.data;
    resolutionsError = checked.error;
  }

  return {
    args, statePath, state, source, suffix, targetSpec, stage, only, keepHistory, modeVal, modeArgs,
    widths, widthList, inspectArgs, projectCss, projectCssArgs, explicitTheme, themeArgs,
    startedAtMs, safeKey, verifyRoot, preExistingDirs, directory, scriptRoot, initialDigest, before,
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
  const tabsMap = new Map();
  for (const r of reportsByWidth.values()) {
    const ds = r?.discoveredStates;
    if (!ds) continue;
    if (ds.hasDarkTheme) hasDarkTheme = true;
    for (const t of ds.tabs ?? []) {
      const key = t.selector || `${t.index}|${t.text}`;
      if (!tabsMap.has(key)) tabsMap.set(key, t);
    }
  }
  return { hasDarkTheme, tabs: [...tabsMap.values()] };
}

const DARK_THEME_DECL_RE = /\[data-theme\s*=\s*["']?dark["']?\]|prefers-color-scheme\s*:\s*dark/i;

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

function groupRepeatedFindings(items, projectItem) {
  const groups = new Map();
  for (const item of items) {
    const key = [
      item.code ?? '',
      item.craftId ?? '',
      item.width ?? '',
      item.state ?? 'default',
      item.theme ?? '',
    ].join('|');
    let list = groups.get(key);
    if (!list) { list = []; groups.set(key, list); }
    list.push(item);
  }
  const out = [];
  for (const group of groups.values()) {
    if (group.length < 3) {
      for (const item of group) out.push(projectItem(item));
      continue;
    }
    const sample = projectItem(group[0]);
    const uniqueSelectors = [];
    for (const item of group) {
      if (item.selector && !uniqueSelectors.includes(item.selector)) uniqueSelectors.push(item.selector);
    }
    const groupedSelectors = uniqueSelectors.length > 2
      ? [uniqueSelectors[0], uniqueSelectors[1], '...']
      : uniqueSelectors;
    out.push({
      ...sample,
      count: group.length,
      groupedSelectors,
    });
  }
  return out;
}

function compactFrameForStdout(fr) {
  const strips = Array.isArray(fr.strips) ? fr.strips : [];
  return {
    ...(fr.state ? { state: fr.state } : {}),
    ...(fr.tabIndex !== undefined ? { tabIndex: fr.tabIndex } : {}),
    ...(fr.selector ? { selector: fr.selector } : {}),
    width: fr.width,
    height: fr.height,
    capture: fr.capture,
    screenshot: fr.screenshot,
    ...(fr.overview ? { overview: fr.overview } : {}),
    stripCount: strips.length,
    strips: strips.map(st => ({ index: st.index, screenshot: st.screenshot })),
    ...(fr.stripScope ? { stripScope: fr.stripScope } : {}),
    uncoveredIntervals: fr.uncoveredIntervals ?? [],
    report: fr.report,
    errors: fr.errors,
    review: fr.review,
    advisory: fr.advisory,
  };
}

function isAdvisoryTokenFinding(f) {
  return f?.severity === 'advisory' || f?.code === 'svg-colors';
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
    ? `, mobile ${mobileProfile.width}×${mobileProfile.documentHeight}px (${mobileProfile.viewportRatio}x vh)${mobileProfile.viewportRatio > 6.5 ? ' [hint: tall mobile scroll > 6.5x vh — consider 2×2 compact grids]' : ''}`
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

function finalizeReport(ctx, state) {
  const {
    args, statePath, state: guideState, source, targetSpec, stage, keepHistory, widthList,
    safeKey, verifyRoot, preExistingDirs, directory, scriptRoot, initialDigest, before,
    resolutionsData, resolutionsError, projectCss,
  } = ctx;
  const {
    results, diagnostics, advisories, frames, stateFrames, deferredInCalibrate,
    skippedInSketch = [], tokenReport, activeTokenWarnings, stateCoverage,
    reportsByWidth = new Map(), overview = null, overviewMobile = null,
  } = state;

  const { compositionProfile, compositionSummary, desktopWidth } = buildCompositionProfile(reportsByWidth, frames, guideState);
  checkPlannedChapterDrift(guideState, compositionProfile, desktopWidth, advisories);

  const allFrames = [...frames, ...stateFrames];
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
    r.name === 'tokens-dark' ? r.hasFindings :
    r.name === 'inspect' ? frames.some(f => f.errors > 0) :
    r.hasErrors
  );
  const counts = {
    tokenWarnings: tokenReport ? activeTokenWarnings : null,
    renderErrors: allFrames.reduce((n, f) => n + f.errors, 0),
    renderReviews: allFrames.reduce((n, f) => n + f.review, 0),
    unresolvedReviews: unresolvedReviews.length,
    checkFailures: results.filter(r => r.error || r.evidenceError || (r.exitCode !== 0 && !validationExit(r))).length,
  };
  const tokensOk = stage === 'sketch' ? true : counts.tokenWarnings === 0;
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
    ...(stage === 'tokens-only' ? ['--only', 'tokens'] : stage !== 'full' ? ['--stage', stage] : []),
    ...(keepHistory ? ['--keep-history'] : []),
  ];
  const repeat = ['node', join(scriptRoot, 'verify.mjs'), targetSpec, '--state', statePath, ...extraVerifyFlags, ...args].map(quote).join(' ');
  const status = counts.checkFailures ? 'incomplete' : !technicalPassed ? 'failed' : !reviewResolved ? 'needs-review' : 'passed';
  const hasStrips = allFrames.some(f => f.strips?.length > 0);
  const hasMobileTabs = stateFrames.some(f => f.state?.startsWith('tab-') && f.width <= 768);
  const uncoveredIntervals = allFrames.flatMap(f => (f.uncoveredIntervals ?? []).map(u => ({ width: f.width, state: f.state ?? 'default', ...u })));
  const inspectionReadHint = ` For troubleshooting, flags, and --resolutions schema, read references/inspection.md via: node ${quote(join(scriptRoot, 'craft-guide.mjs'))} read --path references/inspection.md`;
  const overviewBasename = overview ? basename(overview) : 'overview-1440.png';
  const overviewMobileBasename = overviewMobile && overviewMobile !== overview ? basename(overviewMobile) : null;
  const overviewPairLabel = overviewMobileBasename ? `${overviewBasename} + ${overviewMobileBasename}` : overviewBasename;
  const firstDesktopStrip = frames.find(f => f.width === 1440)?.strips?.[0]?.screenshot
    ? basename(frames.find(f => f.width === 1440).strips[0].screenshot)
    : (frames[0]?.screenshot ? basename(frames[0].screenshot) : 'frame-1440-s1.png');
  const nextMessage = status === 'needs-review'
    ? 'Unresolved review findings block acceptance (passed: false, exit 1). Inspect each in the final PNGs' + (overview ? ` (${overviewPairLabel})` : '') + (hasStrips ? ' and ALL 1:1 viewport strips (frame-*-s*.png)' : '') + (hasMobileTabs ? ' as well as mobile tab captures (state-tab-*-390.png)' : '') + ' and fix the layout or supply valid --resolutions FILE before delivery.' + inspectionReadHint
    : passed
      ? (stage === 'tokens-only'
        ? 'Token-only check passed; run full verify.mjs (--width 1440,390 --full) and view final PNGs before delivery.'
        : stage === 'sketch'
          ? `Sketch pass complete. View ${overviewPairLabel} and ${firstDesktopStrip} to critique overall composition, chapter rhythm, imagery, and whitespaceStats before detailing, then run full verify.mjs without --stage sketch.`
          : stage === 'calibrate'
            ? 'Calibration passed. View the 1:1 first-screen PNGs, build remaining sections, and run full verify.mjs without --stage calibrate.'
            : 'View EVERY final PNG' + (overview ? ` (start with ${overviewPairLabel}` + (hasStrips ? ' plus ALL 1:1 viewport strips frame-*-s*.png)' : ')') : (hasStrips ? ' (including ALL 1:1 viewport strips frame-*-s*.png)' : '')) + (hasMobileTabs ? ' and mobile tab captures (state-tab-*.png)' : '') + ' and reconcile required facts for each width/state with the brief; deliver these exact files.')
      : 'Work remains. Read diagnostics and logs, fix confirmed causes without removing required content or weakening checks, then repeat this full command. An environment failure must be reported as incomplete, not passed.' + (status === 'failed' ? inspectionReadHint : '');

  const desktopOverview = overview && overview !== overviewMobile ? overview : (overview && !overviewMobile ? overview : null);
  const overviews = (desktopOverview || overviewMobile)
    ? { ...(desktopOverview ? { desktop: desktopOverview } : {}), ...(overviewMobile ? { mobile: overviewMobile } : {}) }
    : null;

  const report = {
    schemaVersion: 2,
    stage,
    source,
    sourceSha256: before,
    ...(initialDigest.assetsSha256 ? { assetsSha256: initialDigest.assetsSha256 } : {}),
    guideEdition: guideState.edition,
    route: guideState.plan.visualPath,
    ...(overview ? { overview } : {}),
    ...(overviewMobile ? { overviewMobile } : {}),
    ...(overviews ? { overviews } : {}),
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
        ? 'not captured (--only tokens mode)'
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
  const reportPath = join(directory, 'summary.json');
  writeFileSync(reportPath, JSON.stringify(report, null, 2) + '\n');

  const groupedDiagnostics = groupRepeatedFindings(diagnostics, f => ({
    check: f.check,
    severity: f.severity,
    code: f.code,
    width: f.width,
    ...(f.state && { state: f.state }),
    ...(f.theme && { theme: f.theme }),
    ...(f.craftId && { craftId: f.craftId }),
    line: f.line,
    selector: f.selector,
    message: f.message,
    repair: f.repair,
  }));
  const compact = []; let budget = 0; let coveredDiagnostics = 0;
  for (const item of groupedDiagnostics) {
    const bytes = Buffer.byteLength(JSON.stringify(item));
    if (budget + bytes > 6000 && compact.length > 0) break;
    compact.push(item);
    budget += bytes;
    coveredDiagnostics += item.count ?? 1;
  }

  const groupedUnresolved = groupRepeatedFindings(unresolvedReviews, r => ({
    code: r.code,
    width: r.width,
    state: r.state,
    selector: r.selector,
    ...(r.craftId && { craftId: r.craftId }),
    message: r.message,
  }));
  const compactUnresolved = []; let unresolvedBudget = 0; let coveredUnresolved = 0;
  for (const item of groupedUnresolved) {
    const bytes = Buffer.byteLength(JSON.stringify(item));
    if (unresolvedBudget + bytes > 6000 && compactUnresolved.length > 0) break;
    compactUnresolved.push(item);
    unresolvedBudget += bytes;
    coveredUnresolved += item.count ?? 1;
  }

  const compactAdvisories = []; let advBudget = 0;
  for (const f of advisories) {
    const item = { check: f.check, severity: 'advisory', code: f.code, width: f.width, ...(f.state && { state: f.state }), selector: f.selector, ...(f.offlineNetwork !== undefined && { offlineNetwork: f.offlineNetwork }), message: f.message };
    const bytes = Buffer.byteLength(JSON.stringify(item));
    if (advBudget + bytes > 2500 && compactAdvisories.length > 0) break;
    compactAdvisories.push(item); advBudget += bytes;
  }

  const compactFrames = frames.map(compactFrameForStdout);
  const compactStateFrames = stateFrames.map(compactFrameForStdout);

  console.log(JSON.stringify({
    ...report,
    report: reportPath,
    frames: compactFrames,
    ...(compactStateFrames.length && { stateFrames: compactStateFrames }),
    unresolvedReviews: compactUnresolved,
    ...(unresolvedReviews.length > coveredUnresolved ? { remainingUnresolvedReviews: unresolvedReviews.length - coveredUnresolved } : {}),
    diagnostics: compact,
    remainingDiagnostics: Math.max(0, diagnostics.length - coveredDiagnostics),
    advisories: compactAdvisories,
    ...(advisories.length > compactAdvisories.length ? { remainingAdvisories: advisories.length - compactAdvisories.length } : {}),
  }, null, 2));
  return passed ? 0 : 1;
}

function emptyStateCoverage() {
  return {
    darkTheme: { declared: false, checked: false, frames: [] },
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

  let baseZoneTop = Infinity, baseZoneBottom = -Infinity;
  let unionZoneTop = Infinity, unionZoneBottom = -Infinity;
  let zoneLeft = Infinity, zoneRight = -Infinity;
  const includeBaseBox = r => {
    if (!r || !(r.width > 0) || !(r.height > 0)) return;
    baseZoneTop = Math.min(baseZoneTop, r.y);
    baseZoneBottom = Math.max(baseZoneBottom, r.y + r.height);
    unionZoneTop = Math.min(unionZoneTop, r.y);
    unionZoneBottom = Math.max(unionZoneBottom, r.y + r.height);
    zoneLeft = Math.min(zoneLeft, r.x);
    zoneRight = Math.max(zoneRight, r.x + r.width);
  };
  const includeAfterBox = r => {
    if (!r || !(r.width > 0) || !(r.height > 0)) return;
    unionZoneTop = Math.min(unionZoneTop, r.y);
    unionZoneBottom = Math.max(unionZoneBottom, r.y + r.height);
    zoneLeft = Math.min(zoneLeft, r.x);
    zoneRight = Math.max(zoneRight, r.x + r.width);
  };
  if (baseTablist) {
    includeBaseBox(baseTablist);
    const afterTl = tTablistBySel.get(baseTablist.selector);
    if (afterTl) includeAfterBox(afterTl);
    const panelIdSet = new Set(Array.isArray(baseTablist.panelIds) ? baseTablist.panelIds : []);
    if (panelIdSet.size > 0) {
      for (const p of bPanels) if (p.id && panelIdSet.has(p.id)) includeBaseBox(p);
      for (const p of tPanels) if (p.id && panelIdSet.has(p.id)) includeAfterBox(p);
    } else if (bTablists.length === 1) {
      for (const p of bPanels) includeBaseBox(p);
      for (const p of tPanels) includeAfterBox(p);
    }
  }
  const hasZone = Number.isFinite(baseZoneTop) && Number.isFinite(baseZoneBottom);
  const zoneWidth = hasZone ? Math.max(1, zoneRight - zoneLeft) : 0;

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
    const isAboveZone = Boolean(hasZone && bA.y + bA.height <= baseZoneTop + 2);
    let isSideBySideRegion = false;
    if (hasZone && !isPairedSibling && !isAboveZone) {
      const overlapY = Math.min(bA.y + bA.height, unionZoneBottom) - Math.max(bA.y, unionZoneTop);
      const overlapX = Math.min(bA.x + bA.width, zoneRight) - Math.max(bA.x, zoneLeft);
      if (overlapY >= Math.min(20, bA.height * 0.5) && overlapX < Math.min(bA.width, zoneWidth) * 0.25) {
        isSideBySideRegion = true;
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
export async function verifyInProcess(argv) {
  const ctx = parseVerifyContext(argv);
  const results = [], diagnostics = [], advisories = [], frames = [], stateFrames = [], deferredInCalibrate = [];
  const stateCoverage = emptyStateCoverage();

  // Fail-fast: reject invalid or stale --resolutions BEFORE launching Chromium.
  if (ctx.resolutionsError) {
    results.push({ name: 'resolutions', exitCode: 1, error: ctx.resolutionsError, evidenceError: ctx.resolutionsError });
    return finalizeReport(ctx, {
      results, diagnostics, advisories, frames, stateFrames, deferredInCalibrate,
      tokenReport: null, activeTokenWarnings: 0, stateCoverage,
    });
  }

  let browser = null;
  let browserLaunchErr = null;
  try {
    browser = await launchBrowser({ prefix: 'craft-design-verify-' });
  } catch (err) {
    browserLaunchErr = err;
  }

  let tokenReport = null;
  let activeTokenWarnings = 0;
  let overviewPath = null;
  let overviewMobilePath = null;
  const skippedInSketch = ctx.stage === 'sketch' ? ['tokens', 'tokens-dark', 'inspect-dark', 'tabs'] : [];
  const primaryStaticKeys = new Set();
  const reportsByWidth = new Map();

  const runTokensDarkInProcess = async () => {
    const tokDarkLog = join(ctx.directory, 'tokens-dark.log');
    const tokDarkCheck = { name: 'tokens-dark', exitCode: null, error: null, signal: null, log: tokDarkLog };
    results.push(tokDarkCheck);
    try {
      const darkRes = await runTokensCheck({
        file: ctx.targetSpec,
        widths: ctx.widthList,
        mode: ctx.modeVal,
        theme: 'dark',
        strict: true,
        json: true,
        projectCss: ctx.projectCss,
        logger: { log: () => {} },
      }, browser);
      tokDarkCheck.exitCode = darkRes.exitCode;
      writeFileSync(tokDarkLog, darkRes.logText);
      const darkTok = darkRes.report;
      if (darkTok.schemaVersion !== 1 || darkTok.sourceSha256 !== ctx.before || !darkTok.browserAvailable) {
        throw new Error('Missing or mismatched dark token evidence.');
      }
      writeFileSync(join(ctx.directory, 'tokens-dark.json'), JSON.stringify(darkTok, null, 2) + '\n');
      tokDarkCheck.hasFindings = darkTok.findings.some(f => !isAdvisoryTokenFinding(f));
      for (const f of darkTok.findings) {
        // Do not double-count static warnings already reported in the primary tokens check.
        if (isStaticTokenFinding(f) && primaryStaticKeys.has(tokenFindingKey(f))) continue;
        if (isAdvisoryTokenFinding(f)) {
          advisories.push({ ...f, severity: 'advisory', check: 'tokens-dark', theme: 'dark', repair: repairs[f.code] ?? 'Advisory notice; review visually if relevant.' });
        } else {
          activeTokenWarnings++;
          diagnostics.push({ ...f, check: 'tokens-dark', theme: 'dark', severity: 'warning', repair: repairs[f.code] ?? 'Read the linked report and correct the confirmed cause.' });
        }
      }
    } catch (error) {
      if (tokDarkCheck.exitCode === null) tokDarkCheck.exitCode = error?.exitCode ?? 1;
      if (!existsSync(tokDarkLog)) writeFileSync(tokDarkLog, error.message + '\n');
      tokDarkCheck.evidenceError = error.message;
    }
  };

  try {
    // 1. Primary tokens check (reusing browser if available; skipped in --stage sketch for fast canvas feedback).
    if (ctx.stage !== 'sketch') {
      const logPath = join(ctx.directory, 'tokens.log');
      const check = { name: 'tokens', exitCode: null, error: null, signal: null, log: logPath };
      results.push(check);
      try {
        const res = await runTokensCheck({
          file: ctx.targetSpec,
          widths: ctx.widthList,
          mode: ctx.modeVal,
          theme: ctx.explicitTheme,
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

    // Fast --only tokens mode: run tokens (+ tokens-dark if dark theme is declared) without PNG/inspect.
    if (ctx.stage === 'tokens-only') {
      const darkDeclared = Boolean(tokenReport?.hasDarkTheme) || hasDeclaredDarkThemeInSource(ctx.source, ctx.projectCss);
      stateCoverage.darkTheme.declared = darkDeclared;
      if (darkDeclared && !ctx.explicitTheme) {
        await runTokensDarkInProcess();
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
        const check = await runInProcessShot(checkName, [ctx.targetSpec, ...wArgs, '--out', png, '--strict'], logPath, { skipHoverContrast: true, skipTabKeyboard: true });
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
            errors: errCount, review: revFindings.length, advisory: advCount, reviewFindings: revFindings,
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
            errors: errCount, review: revFindings.length, advisory: advCount, reviewFindings: revFindings,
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
        try {
          const ov = await renderOverviewSheet(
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
          );
          desktopFrame.overview = ov.path;
          overviewPath = ov.path;
          if (desktopFrame.width <= 500 && (desktopFrame.strips?.length ?? 0) > 0) {
            overviewMobilePath = ov.path;
          }
        } catch {}
      }
      const mobileFrame = frames.find(f => f.width <= 500 && f !== desktopFrame);
      if (mobileFrame && (mobileFrame.strips?.length ?? 0) > 0 && existsSync(mobileFrame.screenshot)) {
        const targetMobileOverview = join(ctx.directory, `overview-${mobileFrame.width}.png`);
        try {
          const ovMob = await renderOverviewSheet(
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
          );
          mobileFrame.overview = ovMob.path;
          overviewMobilePath = ovMob.path;
        } catch {}
      }
    }

    // Union discoveredStates across ALL checked widths (not only firstReport).
    const discovered = mergeDiscoveredStates(reportsByWidth);
    stateCoverage.darkTheme.declared = Boolean(discovered.hasDarkTheme);
    stateCoverage.tabs.total = discovered.tabs.length;
    populateKeyboardCoverage(stateCoverage, reportsByWidth);

    const hasAt = ctx.inspectArgs.includes('--at');
    const hasThemeFlag = ctx.inspectArgs.includes('--theme');
    const hasClickFlag = ctx.inspectArgs.includes('--click');

    if (ctx.stage === 'full' && !hasAt && reportsByWidth.size > 0) {
      // 3. Dark theme verification (tokens-dark + inspect-dark) reusing the SAME browser.
      if (discovered.hasDarkTheme && !hasThemeFlag) {
        await runTokensDarkInProcess();

        {
          const darkOutBase = join(ctx.directory, ctx.widthList.length > 1 ? 'frame-dark.png' : `frame-dark-${ctx.widthList[0]}.png`);
          const darkLog = join(ctx.directory, 'inspect-dark.log');
          const darkCheck = await runInProcessShot('inspect-dark', [ctx.targetSpec, ...ctx.inspectArgs, '--theme', 'dark', '--out', darkOutBase, '--strict'], darkLog);
          try {
            let darkErrors = 0;
            for (const width of ctx.widthList) {
              const png = join(ctx.directory, `frame-dark-${width}.png`);
              const reportPath = png.replace(/\.png$/, '.json');
              const report = validateInspectFrame(reportPath, png, width, ctx.before);
              const errCount = report.findings.filter(f => f.severity === 'error').length;
              const revFindings = report.findings.filter(f => f.severity === 'review');
              const advCount = (report.advisory ?? []).length;
              darkErrors += errCount;
              stateFrames.push({
                state: 'dark-theme', width, height: report.viewport.height, capture: report.capture,
                screenshot: png, strips: report.strips ?? [], uncoveredIntervals: report.uncoveredIntervals ?? [],
                report: reportPath, sourceSha256: report.sourceSha256, screenshotSha256: report.screenshotSha256,
                errors: errCount, review: revFindings.length, advisory: advCount, reviewFindings: revFindings,
              });
              stateCoverage.darkTheme.frames.push({ width, screenshot: png, report: reportPath, errors: errCount, review: revFindings.length });
              for (const f of report.findings) {
                diagnostics.push({ ...f, check: 'inspect-dark', state: 'dark-theme', width, repair: repairs[f.code] ?? 'Inspect this finding in the dark-theme PNG and correct confirmed defects.' });
              }
              collectAdvisoriesFromReport(report, 'inspect-dark', width, 'dark-theme', advisories);
            }
            darkCheck.hasErrors = darkErrors > 0;
            stateCoverage.darkTheme.checked = stateCoverage.darkTheme.frames.length === ctx.widthList.length;
          } catch (error) {
            darkCheck.evidenceError = error.message;
          }
        }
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
                errors: errCount, review: revFindings.length, advisory: advCount, reviewFindings: revFindings,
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
      }
    }
    }
  } finally {
    if (browser) await browser.close();
  }

  return finalizeReport(ctx, {
    results, diagnostics, advisories, frames, stateFrames, deferredInCalibrate,
    skippedInSketch, tokenReport, activeTokenWarnings, stateCoverage,
    reportsByWidth, overview: overviewPath, overviewMobile: overviewMobilePath,
  });
}

// Synchronous custom-runner path for mocked/injected unit-test runners.
function verifyWithRunner(argv, run) {
  const ctx = parseVerifyContext(argv);
  const results = [], diagnostics = [], advisories = [], frames = [], stateFrames = [], deferredInCalibrate = [];
  const skippedInSketch = ctx.stage === 'sketch' ? ['tokens', 'tokens-dark', 'inspect-dark', 'tabs'] : [];
  const stateCoverage = emptyStateCoverage();

  // Fail-fast: reject invalid or stale --resolutions BEFORE invoking any runner.
  if (ctx.resolutionsError) {
    results.push({ name: 'resolutions', exitCode: 1, error: ctx.resolutionsError, evidenceError: ctx.resolutionsError });
    return finalizeReport(ctx, {
      results, diagnostics, advisories, frames, stateFrames, deferredInCalibrate,
      skippedInSketch, tokenReport: null, activeTokenWarnings: 0, stateCoverage,
    });
  }

  const steps = ctx.stage === 'sketch'
    ? [['inspect', [ctx.targetSpec, ...ctx.inspectArgs, '--out', join(ctx.directory, 'frame.png'), '--strict']]]
    : ctx.stage === 'tokens-only'
      ? [['tokens', ['check', ctx.targetSpec, '--width', ctx.widths, ...ctx.modeArgs, ...ctx.themeArgs, ...ctx.projectCssArgs, '--strict', '--json']]]
      : [
          ['tokens', ['check', ctx.targetSpec, '--width', ctx.widths, ...ctx.modeArgs, ...ctx.themeArgs, ...ctx.projectCssArgs, '--strict', '--json']],
          ['inspect', [ctx.targetSpec, ...ctx.inspectArgs, '--out', join(ctx.directory, 'frame.png'), '--strict']],
        ];
  let tokenReport = null;
  let activeTokenWarnings = 0;
  let overviewPath = null;
  let overviewMobilePath = null;
  const primaryStaticKeys = new Set();
  const reportsByWidth = new Map();

  const runTokensDarkSync = () => {
    const tokDarkRes = run(process.execPath, [join(ctx.scriptRoot, 'tokens.mjs'), 'check', ctx.targetSpec, '--width', ctx.widths, ...ctx.modeArgs, '--theme', 'dark', ...ctx.projectCssArgs, '--strict', '--json'], { encoding: 'utf8', maxBuffer: 8 * 1024 * 1024, timeout: 180000 });
    const tokDarkLog = join(ctx.directory, 'tokens-dark.log');
    writeFileSync(tokDarkLog, (tokDarkRes.stdout ?? '') + (tokDarkRes.stderr ?? '') + (tokDarkRes.error ? '\n' + tokDarkRes.error.message : ''));
    const tokDarkCheck = { name: 'tokens-dark', exitCode: tokDarkRes.status ?? null, error: tokDarkRes.error?.message ?? null, signal: tokDarkRes.signal ?? null, log: tokDarkLog };
    results.push(tokDarkCheck);
    try {
      const darkTok = JSON.parse(tokDarkRes.stdout);
      if (darkTok.schemaVersion !== 1 || darkTok.sourceSha256 !== ctx.before || !darkTok.browserAvailable) throw new Error('Missing or mismatched dark token evidence.');
      writeFileSync(join(ctx.directory, 'tokens-dark.json'), JSON.stringify(darkTok, null, 2) + '\n');
      tokDarkCheck.hasFindings = darkTok.findings.some(f => !isAdvisoryTokenFinding(f));
      for (const f of darkTok.findings) {
        if (isStaticTokenFinding(f) && primaryStaticKeys.has(tokenFindingKey(f))) continue;
        if (isAdvisoryTokenFinding(f)) {
          advisories.push({ ...f, severity: 'advisory', check: 'tokens-dark', theme: 'dark', repair: repairs[f.code] ?? 'Advisory notice; review visually if relevant.' });
        } else {
          activeTokenWarnings++;
          diagnostics.push({ ...f, check: 'tokens-dark', theme: 'dark', severity: 'warning', repair: repairs[f.code] ?? 'Read the linked report and correct the confirmed cause.' });
        }
      }
    } catch (error) { tokDarkCheck.evidenceError = error.message; }
  };

  for (const [name, options] of steps) {
    const result = run(process.execPath, [join(ctx.scriptRoot, name + '.mjs'), ...options], { encoding: 'utf8', maxBuffer: 8 * 1024 * 1024, timeout: 180000 });
    const logPath = join(ctx.directory, name + '.log');
    writeFileSync(logPath, (result.stdout ?? '') + (result.stderr ?? '') + (result.error ? '\n' + result.error.message : ''));
    const check = { name, exitCode: result.status ?? null, error: result.error?.message ?? null, signal: result.signal ?? null, log: logPath };
    results.push(check);
    try {
      if (name === 'tokens') {
        tokenReport = JSON.parse(result.stdout);
        if (tokenReport.schemaVersion !== 1 || tokenReport.source !== ctx.source || tokenReport.sourceSha256 !== ctx.before || !Array.isArray(tokenReport.findings) || JSON.stringify(tokenReport.widths) !== JSON.stringify(ctx.widthList) || typeof tokenReport.browserAvailable !== 'boolean') {
          throw new Error('Missing or mismatched token evidence.');
        }
        writeFileSync(join(ctx.directory, 'tokens.json'), JSON.stringify(tokenReport, null, 2) + '\n');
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
            if (!overviewPath) overviewPath = report.overview;
          }
          const strips = Array.isArray(report.strips) ? report.strips : [];
          frames.push({
            width, height: report.viewport.height, capture: report.capture, screenshot: png,
            ...(report.overview ? { overview: report.overview } : {}),
            strips, uncoveredIntervals: report.uncoveredIntervals ?? [], report: reportPath,
            sourceSha256: report.sourceSha256, screenshotSha256: report.screenshotSha256,
            errors: report.findings.filter(f => f.severity === 'error').length,
            review: report.findings.filter(f => f.severity === 'review').length,
            advisory: (report.advisory ?? []).length,
            reviewFindings: report.findings.filter(f => f.severity === 'review'),
          });
          for (const f of report.findings) diagnostics.push({ ...f, check: name, width, repair: repairs[f.code] ?? 'Inspect this finding in the final PNG and correct confirmed defects.' });
          collectAdvisoriesFromReport(report, name, width, null, advisories);
        }
      }
    } catch (error) { check.evidenceError = error.message; }
  }

  if (ctx.stage === 'tokens-only') {
    const darkDeclared = Boolean(tokenReport?.hasDarkTheme) || hasDeclaredDarkThemeInSource(ctx.source, ctx.projectCss);
    stateCoverage.darkTheme.declared = darkDeclared;
    if (darkDeclared && !ctx.explicitTheme) runTokensDarkSync();
    return finalizeReport(ctx, {
      results, diagnostics, advisories, frames, stateFrames, deferredInCalibrate,
      skippedInSketch, tokenReport, activeTokenWarnings, stateCoverage,
      reportsByWidth, overview: overviewPath, overviewMobile: overviewMobilePath,
    });
  }

  const discovered = mergeDiscoveredStates(reportsByWidth);
  stateCoverage.darkTheme.declared = Boolean(discovered.hasDarkTheme);
  stateCoverage.tabs.total = discovered.tabs.length;
  populateKeyboardCoverage(stateCoverage, reportsByWidth);

  const hasAt = ctx.inspectArgs.includes('--at'), hasThemeFlag = ctx.inspectArgs.includes('--theme'), hasClickFlag = ctx.inspectArgs.includes('--click');
  if (ctx.stage === 'full' && !hasAt && reportsByWidth.size > 0) {
    if (discovered.hasDarkTheme && !hasThemeFlag) {
      runTokensDarkSync();

      const darkOutBase = join(ctx.directory, ctx.widthList.length > 1 ? 'frame-dark.png' : `frame-dark-${ctx.widthList[0]}.png`);
      const darkRes = run(process.execPath, [join(ctx.scriptRoot, 'inspect.mjs'), ctx.targetSpec, ...ctx.inspectArgs, '--theme', 'dark', '--out', darkOutBase, '--strict'], { encoding: 'utf8', maxBuffer: 8 * 1024 * 1024, timeout: 180000 });
      const darkLog = join(ctx.directory, 'inspect-dark.log');
      writeFileSync(darkLog, (darkRes.stdout ?? '') + (darkRes.stderr ?? '') + (darkRes.error ? '\n' + darkRes.error.message : ''));
      const darkCheck = { name: 'inspect-dark', exitCode: darkRes.status ?? null, error: darkRes.error?.message ?? null, signal: darkRes.signal ?? null, log: darkLog };
      results.push(darkCheck);
      try {
        let darkErrors = 0;
        for (const width of ctx.widthList) {
          const png = join(ctx.directory, `frame-dark-${width}.png`);
          const reportPath = png.replace(/\.png$/, '.json'), report = validateInspectFrame(reportPath, png, width, ctx.before);
          const errCount = report.findings.filter(f => f.severity === 'error').length;
          const revFindings = report.findings.filter(f => f.severity === 'review');
          darkErrors += errCount;
          stateFrames.push({
            state: 'dark-theme', width, height: report.viewport.height, capture: report.capture,
            screenshot: png, strips: report.strips ?? [], uncoveredIntervals: report.uncoveredIntervals ?? [],
            report: reportPath, sourceSha256: report.sourceSha256, screenshotSha256: report.screenshotSha256,
            errors: errCount, review: revFindings.length, advisory: (report.advisory ?? []).length, reviewFindings: revFindings,
          });
          stateCoverage.darkTheme.frames.push({ width, screenshot: png, report: reportPath, errors: errCount, review: revFindings.length });
          for (const f of report.findings) diagnostics.push({ ...f, check: 'inspect-dark', state: 'dark-theme', width, repair: repairs[f.code] ?? 'Inspect this finding in the dark-theme PNG and correct confirmed defects.' });
          collectAdvisoriesFromReport(report, 'inspect-dark', width, 'dark-theme', advisories);
        }
        darkCheck.hasErrors = darkErrors > 0;
        stateCoverage.darkTheme.checked = stateCoverage.darkTheme.frames.length === ctx.widthList.length;
      } catch (error) { darkCheck.evidenceError = error.message; }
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
              errors: errCount, review: revFindings.length, advisory: (report.advisory ?? []).length, reviewFindings: revFindings,
            });
            stateCoverage.tabs.frames.push({ index: n, tabIndex: tab.index, selector: tab.selector, text: tab.text, width: tabWidth, screenshot: tabPng, report: reportPath, errors: errCount, review: revFindings.length });
            stateCoverage.tabs.checked++;
            widthStat.checked++;
            for (const f of combinedFindings) diagnostics.push({ ...f, check: `inspect-tab-${n}-${tabWidth}`, state: `tab-${n}`, width: tabWidth, repair: repairs[f.code] ?? 'Inspect this finding in the tab state PNG and correct confirmed defects.' });
            collectAdvisoriesFromReport(report, `inspect-tab-${n}-${tabWidth}`, tabWidth, `tab-${n}`, advisories);
          } catch (error) { tabCheck.evidenceError = error.message; }
        }
      }
    }
  }

  return finalizeReport(ctx, {
    results, diagnostics, advisories, frames, stateFrames, deferredInCalibrate,
    skippedInSketch, tokenReport, activeTokenWarnings, stateCoverage,
    reportsByWidth, overview: overviewPath, overviewMobile: overviewMobilePath,
  });
}

// Default (no `run` injected): in-process orchestration over 1 shared Chromium instance (returns Promise<number>).
// With custom `run` mock (e.g. unit tests): synchronous execution (returns number).
export function verify(argv, run) {
  if (typeof run === 'function') return verifyWithRunner(argv, run);
  return verifyInProcess(argv);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  void (async () => {
    try { exitClean(await verify(process.argv.slice(2))); }
    catch (error) { console.error('verify: ' + error.message); exitClean(2); }
  })();
}
