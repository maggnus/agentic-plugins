# Render inspection

## Verification stages & Live Canvas Loop

`verify.mjs FILE --state STATE --width 1440,390` runs strict theme checks and
render inspection in a shared Chromium session, validates source, PNG and strip
hashes, writes `summary.json` and captures into `.craft-verification` next to
the state (auto-rotating older runs for the same `<stem><stageSuffix>--` prefix
on completed runs; pass `--keep-history` to keep previous runs), and prints a
compact grouped `stdout` summary (grouping `>= 3` identical `code + craftId +
width + state + theme` findings into one entry with `count` and
`groupedSelectors`, while keeping every raw entry and strip hash in
`summary.json`).

Choose the stage matching the workflow phase:

- **`--only tokens` (fast token pass, ~4s):** runs `tokens` (plus `tokens-dark`
  whenever `[data-theme="dark"]` or `prefers-color-scheme: dark` is declared)
  in one Chromium instance without PNG capture or `inspect` (`stage:
  "tokens-only"`; cannot be combined with `--stage`). Always finish with full
  `verify.mjs` and inspect final PNGs before delivery.
- **`--stage sketch` (Live Canvas Stage 1):** run on the lean visual skeleton
  (`~300–500` lines: real photo series in `img/`, color bands, tonal breaks,
  display scale and primary focal object, before heavy JS or forms). Emits the
  full-page contact sheet **`overview-1440.png`** (plus **`overview-390.png`**
  when mobile strips exist), `frame-1440-s1.png` and `compositionProfile` while
  skipping `tokens`, `tokens-dark`, `inspect-dark` and tab-click sweeps and not
  blocking `passed` on `unresolvedReviews` (render `errors` and check failures
  still block), so you can inspect pacing, graphic mass and dead voids and recut
  early.
- **`--stage calibrate`:** fast first-screen calibration (`1440×900` and
  `390×844` without `--full`), deferring `unused-token` and `mutation-no-effect`
  while keeping `literal` warnings blocking.
- **`--stage full` (default — Stage 2 delivery):** captures the full document,
  emits **`overview-1440.png`** and mobile **`overview-390.png`** (4–5 column
  portrait grid for `width <= 500` when strips exist; recorded in `overview`,
  `overviewMobile` and `overviews`) alongside overlapping **1:1 viewport strips**
  (`frame-*-s1.png`, `frame-*-s2.png`, … with per-strip hashes and
  `uncoveredIntervals`), records `compositionProfile` (including
  `mobile.viewportRatio`), and—without `--at`—tests declared `[data-theme="dark"]`
  states and up to 6 inactive tabs (`stateCoverage`, `stateFrames`).

Use `--fit` only for single-screen no-scroll artifacts (default heights `900`
desktop, `844` phone). Explicit `--at` keeps a targeted capture.

Read `summary.json` for any omitted diagnostics. Repair confirmed causes and
repeat the full command after edits; inspect **`overview-1440.png`** and
**EVERY** new PNG (every width `frame-*.png`, **ALL** 1:1 viewport strips
`frame-*-s*.png`, and every state capture `frame-dark-*.png` and
`state-tab-*-<width>.png` on each width). A previously passing width may
regress after a shared style change. Never copy an old PNG or count into the
final delivery.

## Contact sheets (`overview-1440.png`, `overview-390.png`) & `compositionProfile`

For multi-section pages, `verify.mjs` / `inspect.mjs` emit compositional aids
designed for the Art-Director Critique Pass in `charter.md`:

- **`overview-1440.png` & `overview-390.png`:** scaled contact sheets showing
  desktop (3 columns) and mobile `<= 500px` (4–5 columns, `<= 1440px` wide)
  acts in one glance—built to expose filing-cabinet uniformity, dead `160–200px`
  blank gaps, one-legged left headers, weak tonal contrast and bloated scroll
  length that can hide when viewing isolated strips one by one.
- **`compositionProfile`** (recorded in `summary.json` and desktop frame JSON):
  - **`whitespaceStats`:** summarizes vertical inter-section voids, empty
    canvas ratios, horizontal column balance and total document height to flag
    dead-void bloat.
  - **`mobile`:** records `{ width, documentHeight, viewportRatio }` from the
    mobile capture (`390px`) and appends a non-blocking scroll-length hint to
    `compositionSummary` when `viewportRatio > 6.5`.
  - **`sectionBackgrounds`:** samples resolved background surfaces and
    lightness across major bands to detect single-tone monotony and verify
    planned `.on-dark` / `.band-chromatic` / `.chapter-paper` chapters.
  - **`images`:** counts rendered `<img>` assets, tracks hero-fold coverage,
    intrinsic-vs-rendered ratios and viewport area to spot single-postcard
    under-staging in `editorial` builds.

## Findings: blocking vs. advisory

Findings are split into three severities:

- **`error` (blocking):** objective render, layout, accessibility-name, image,
  truncation or contract/scenario failures; fail `technicalPassed`
  (`status: 'failed'`, exit 1).
- **`review` (blocking until fixed or resolved):** objective visual or
  interaction defects (`text-contrast`, `possible-occlusion`, `small-target`,
  `bloated-mobile-header`, `hover-contrast-loss`,
  `broken-theme-toggle`, `tab-keyboard-navigation`,
  `internal-horizontal-scroll`, `svg-label-overlap`, `svg-label-collision`,
  runtime errors). When `technicalPassed` is true but `unresolvedReviews > 0`,
  `verify.mjs` returns `passed: false`, `status: 'needs-review'`, exit `1`.
- **`advisory` (non-blocking):** compositional, media and aesthetic cues
  (`planned-chapter-missing`, `svg-colors`, `competing-solid-actions`,
  `primitive-svg`, `card-grid-monotony`, `sunken-inner-surface`,
  `weak-surface-separation`, `canvas-bleed-through`, `flat-hierarchy`,
  `cramped-uppercase`, and `capture-truncated` when 1:1 `strips` are emitted).
  They never fail `passed`
  and never require `--resolutions`; use them alongside `overview-1440.png`
  and 1:1 strips during art-director review:
  - **`planned-chapter-missing`:** `visualContract.tonalPlan` promised a dark,
    paper or chromatic contrast chapter that was not observed in
    `compositionProfile.sectionBackgrounds`. Verify visually and restore the
    missing tonal turn rather than flattening the page.
  - **`svg-colors`:** literal fill/stroke colors inside inline SVG artwork or
    diagrams are reported as non-blocking `advisory` rather than blocking
    `tokenWarnings` (structural CSS color literals outside `:root` remain
    blocking).

`technicalPassed` covers mandatory technical checks (`unchanged`, zero
`checkFailures`, `tokenWarnings`, `renderErrors`, and all requested frames).
`passed` also requires zero `unresolvedReviews` (`reviewResolved: true`);
`clean` requires zero `renderReviews` altogether. Fix review defects in the
layout, or supply `--resolutions FILE` (`version: 1`, matching `sourceSha256`,
`items: [{ code, width, selector, state?, resolution: 'false-positive'|'source-exception'|'verified-after-scroll', rationale|reason (>= 15 chars), evidence? (>= 10 chars) }]`;
`state` defaults to `'default'`, set `'dark-theme'` or `'tab-N'` for
non-default states). `evidence` (`>= 10 chars`) is required for
`'source-exception'` and `'verified-after-scroll'` (optional for
`'false-positive'`, where `rationale`/`reason` suffices; if present it must
still be `>= 10 chars`). Both `width` and `selector` (for element-level
findings) are required so one entry cannot bulk-waive a code. Stale
`sourceSha256` fails before browser work.

For `state-tab-*` captures on long pages, 1:1 strips are automatically scoped
to the switched tab region (`--strips-near-click`), while baseline `frame-*`
and `frame-dark-*` captures keep full-page strips. Scoped contrast chapters
(`.on-dark`, `.band-chromatic`, `.chapter-paper`, `.chapter-light`) are
evaluated directly in place without requiring a `[data-theme="dark"]` header
toggle. When a `[data-theme="dark"]` scope is declared without a visible
`[data-theme-toggle]` control, dark mode is activated on `<html>`, so dynamic
toggle-label scripts should observe `<html>` via `MutationObserver` or mark
their toggle with `data-theme-toggle`.

`status` separates `passed`, `needs-review`, `failed` (confirmed technical
findings) and `incomplete` (missing evidence or tool failure). A warning exit
is a quality result, not a tool failure. Neither boolean proves taste or
content accuracy. `coverage` records scope explicitly; when a full capture
exceeds the image height limit, `capture-truncated` is `advisory` if 1:1
`strips` exist (with `uncoveredIntervals` logged) and blocking `error` only
without `strips`. Never delete content or switch to `--at` to claim full
coverage; capture uncovered sections explicitly. Internal scroll regions are
reported separately—capture their offscreen states explicitly.

## Theme checks (`tokens.mjs`)

`tokens.mjs check FILE --width 1440,390 --strict --json` returns structured
theme evidence for self-contained HTML themes (`/* tokens:start */ ... /*
tokens:end */`) and linked **local project CSS** (`<link rel="stylesheet"
href="...">`, distinct from untrusted external CSS CDNs flagged by
`external-css`; only allowlisted font CDNs are permitted).

- Achromatic translucent `rgba(0,0,0,α)` / `rgba(255,255,255,α)` /
  `oklch(0|1 0 0 / α)` values are permitted directly inside `box-shadow`,
  `text-shadow`, `filter`, and `linear-gradient` / `radial-gradient` (e.g.,
  directional photographic scrims) without forcing `:root` bloat; borders and
  hairline rules still use `var(--border)`.
- Literal colors inside inline `<svg>` illustrations emit non-blocking
  `advisory` (`svg-colors`) rather than blocking `tokenWarnings`.
- Scoped alternate chapters (`.on-dark`, `.band-chromatic`, `.chapter-paper`,
  `.chapter-light`) re-declare dependent tokens inside the theme block and are
  verified cleanly alongside `:root` and `[data-theme="dark"]`.
- Tokens inactive at one width but bound at another requested width, bound to
  conditional state selectors (`:hover`, `:focus-visible`, `:active`,
  `:disabled`, `:invalid`, any `[data-*]` except `data-craft-id`, dynamic
  `[aria-*]`, `.is-*`/`.has-*` whose base exists in DOM, or inactive `@media`),
  or bound inside `display: none` containers with a dynamic/media reveal rule
  (e.g., `.mobile-drawer` + `.mobile-drawer.is-open`) are deferred rather than
  flagged as `mutation-no-effect`; dead `display: none` blocks and broken
  visible bindings still fail. `border: 0` does not trigger
  `possible-duplicate`.
- Bundled design-system scales remain protected in `exceptions` even when key
  brand tokens (`--accent`, `--font-*`) are adapted; custom author tokens still
  undergo ordinary checks.

## Direct inspection (`inspect.mjs`)

```sh
node <skill>/scripts/inspect.mjs <file-or-url> --width 1440,390
```

Uses `shot.mjs`'s browser, viewport, clicks and capture. Each PNG gets a JSON
report with input, frame/state, source hash (local HTML plus linked local
relative CSS/JS bounded by project root), rendered-HTML hash, PNG hash,
`compositionProfile`, findings and coverage limits. Does not modify source.

Use `--height`, `--out` (a PNG filename, not a directory), `--full`, `--at`
and repeated `--click`. `--mode auto` emulates a phone below `600px`; use
`--mode desktop` for narrow fixed artboards without mobile scaling, and
`--mode mobile` for phone behavior at any width. `--fit` applies only when the
entire document must fit the viewport with zero scrolling.

`--strict` exits 1 on errors or truncated reports; review findings do not fail
`inspect.mjs` directly (they block `verify.mjs`). Exit 2 = bad arguments;
exit 3 = no browser/runtime support.

## Explicit expectations (`--contract`)

Geometry cannot distinguish a complete design from an empty or loading page.
When readiness or required content is uncertain, pass `--contract
expectations.json`. Derive a few observable checks from the brief before
inspecting; do not weaken them to fit an incomplete build. Optional for simple
static work. Example:

```json
{
  "version": 1,
  "timeoutMs": 5000,
  "ready": [{ "selector": "[data-render-ready]", "count": 1 }],
  "checks": [
    { "selector": "[data-craft-id=card]", "count": 3 },
    { "selector": "h1", "textIncludes": "Devices" },
    { "selector": ".loading", "count": 0 },
    { "selector": ".frame", "box": { "width": 720, "height": 640, "tolerance": 1 } }
  ],
  "noRuntimeErrors": true
}
```

`ready` conditions are awaited after navigation and requested clicks before
capture; `ready` and `checks` re-run in the final state. Timeout is `0–15000`
ms (default `5000`; `0` = single immediate probe). Every check needs a CSS
`selector`; `count` is exact, or use `min` (default `1`) and `max`. Only
displayed elements count by default; `visible: false` counts all DOM matches.
`textIncludes` compares case-sensitive normalized whitespace on displayed DOM
text (or all DOM text with `visible: false`); CSS-generated text and form
values are excluded. `box` compares CSS dimensions (default tolerance `1px`).
Add `frame: "#artboard"` to target a unique same-origin iframe (unavailable or
cross-origin frames fail explicitly; shadow roots and nested chains are not
traversed).

Uncaught JS exceptions and `console.error` / failed `console.assert` appear as
review findings (`noRuntimeErrors: true` upgrades them to errors). Unknown
fields, invalid schema or overwriting source/contract exit 2; failed checks
exit 1 with `--strict`.

## Apply a design scenario (`--scenario`)

For an isolated prototype with variable data, `--scenario fixture.json` calls
the artifact's preview adapter with explicit JSON before capture. Reuse an
existing project preview adapter when available; do not invent a parallel state
system.

```json
{
  "version": 1,
  "apply": "renderScenario",
  "input": { "limit": 500, "completed": 325, "reserved": 50, "requested": 126 },
  "timeoutMs": 5000
}
```

Supports `window.renderScenario(input)` or dotted own-data paths such as
`preview.render` ending in an artifact-defined JS function (accessors, native
or bound functions, `eval`/`Function` and prototype traversal are rejected).
Applied once per fresh viewport after load and `--wait`, before `--click`,
contract readiness, scrolling and capture (timeout `1–15000` ms, default
`5000`). Missing, throwing, rejected or timed-out application fails even
without `--strict`. Both `inspect.mjs` and `shot.mjs --scenario` write a JSON
sidecar (`shot.mjs` marks `kind: "capture-evidence", inspected: false`).

```sh
node <skill>/scripts/inspect.mjs design/export/index.html --width 390 --height 844 \
  --scenario design/export/over-limit-input.json --contract design/export/over-limit-checks.json \
  --fit --strict --out design/export/over-limit.png
```

## Geometric & visual findings

- **text-clipped:** text-range bounds exceed a clipping ancestor. Small
  vertical leading excess is tolerated; decorative **`aria-hidden="true"`
  bleed typography** intentionally cropped by an overflow-clipping stage is
  excluded from false clipping/overflow blocks.
- **possible-occlusion:** another hit target covers sampled points; check the
  PNG and intended state (nested children alone are not occlusion; decorative
  `aria-hidden="true"` elements are excluded).
- **outside-frame / scroll-region / overflow:** compare against the brief;
  never fix fit by hiding required content or disabling useful scroll.
- **broken-image:** a displayed image failed to decode.
- **control-name:** no common accessible-name source found; verify real
  semantics.
- **control-clipped:** a clipping ancestor cuts off part of a control's box;
  fit the whole target.
- **hidden-attribute-visible:** element with HTML `hidden` still computes
  `display !== 'none'` with non-zero box (e.g., `svg { display: block }`
  without `[hidden] { display: none !important }`).
- **fixed-bar-safe-area-clip:** `position: fixed` bottom bar with interactive
  controls leaves `< 44px` inner height after padding/borders.
- **tab-keyboard-navigation:** `[role="tablist"]` with `>= 2` visible tabs did
  not move focus/`aria-selected` on `ArrowRight`/`ArrowLeft` in Chromium.
- **tab-layout-shift:** clicking a tab shifted `[role="tablist"]` or stretched/
  moved an adjacent paired stage or region above the tab zone by `> 2px`
  (fix with `align-items: start` instead of `stretch`, remove
  `justify-content: space-between` inside paired stages, and reserve stable
  `min-height` for variable-length panels/commentary; elements strictly below
  the tab zone in normal vertical flow are excluded).
- **svg-label-collision:** SVG `<text>` crosses a visible `<rect>` border or
  `<line>` without an opaque `<rect>` pill or `paint-order: stroke` halo
  (`stroke-width >= 2`).
- **text-contrast / small-target:** review findings. Contrast checks resolve
  computed solid backgrounds and scoped chapters (`.on-dark`,
  `.band-chromatic`, `.chapter-paper`), handle **photo-hero + optical gradient
  scrim** overlays without blindly flagging real imagery against an underlying
  page canvas, skip elements with ancestor/self `opacity < 1`, and exclude
  decorative `aria-hidden="true"` text (also excluded from `text-clipped` and
  `possible-occlusion`); overlaid text over photographs, gradients and
  hover/focus states still require visual verification on 1:1 PNGs.
  `small-target` checks interactive controls (`< 44×44px` on `<= 768px`) and
  excludes flowing inline text links (WCAG 2.5.8).
- **advisory findings:** non-blocking compositional and aesthetic cues
  (`planned-chapter-missing`, `svg-colors`, `card-grid-monotony`,
  `weak-surface-separation`, `primitive-svg`, `flat-hierarchy`, etc.) reported
  separately from blocking `errors` and `reviews`; judge them visually on
  `overview-1440.png` and 1:1 strips.
- **fonts:** requested CSS families vs. actual Chromium font usage (up to 48
  samples). Failed declared font loads are reported separately.

Findings carry viewport-relative bounds and `data-craft-id` where present.
Limitations: no claims about unexamined iframes, shadow roots, pseudo-elements,
canvas or full SVG/ARIA semantics; pointer-transparent overlays and fine glyph
clipping can escape geometric checks. Never claim "everything verified" from a
clean JSON report—state what was measured, what PNGs were viewed, and what
remains unverified.
