# Render inspection

## Verification stages & Live Canvas Loop

`verify.mjs FILE --state STATE --width 1440,390` runs strict theme checks and render inspection in a shared Chromium session, validates source/PNG/strip hashes, writes full `summary.json` and captures into `.craft-verification` next to the state (auto-rotating older runs per `<stem><stageSuffix>--` prefix; pass `--keep-history` to retain previous runs), and prints a compact `<= 6.5 KB` stdout report (`summaryPath`, `counts`, `overviews`, `flaggedStrips`, compact `frames`, `compositionSummary`, deduplicated `topFindings`, `next`, `repeatCommand`).

Choose the stage matching the workflow phase:

- **`--only tokens` (fast token pass, ~4s):** runs `tokens` (plus `tokens-dark` whenever `[data-theme="dark"]` or `prefers-color-scheme: dark` is declared) in one Chromium instance without PNG capture or `inspect` (`stage: "tokens-only"`; cannot combine with `--stage`). When a prior clean `--stage full` run for the exact same file, render options, and preserved screenshots/overviews matches `visualDigest` and only unused `--*` declarations were deleted, `--only tokens` emits `incrementalConfirmed: true` (`visualVerifiedFrom`) without requiring full PNG recapture; any visual, asset, or token-value change sets `incrementalConfirmed: false` and still requires full `verify.mjs`.
- **`--stage sketch` (Live Canvas Stage 1):** run on the lean visual skeleton (`~250–450` lines: local `img/` assets, grounds/tonal breaks, display scale, focal centerpiece). Emits `overview-1440.png`, `frame-1440-s1.png`, `frame-390.png`, `compositionProfile`, and a fast `< 50 ms` static token/font check (`tokens-static`: blocking `undefined-token`, `token-cycle`, `google-fonts-axis`; advisory `unused-token`, `google-fonts-script`), while skipping runtime token mutations, mobile strip slicing (`overview-390.png` runs in `--stage full`), dark/tab sweeps, and review blocks (render `errors` and static broken tokens still block) so you can fix framing, voids, and broken refs early.
- **`--stage calibrate`:** fast opening-screen check (`1440×900` and `390×844` without `--full`), deferring `unused-token` and `mutation-no-effect` while keeping `literal` warnings blocking.
- **`--stage full` (default — Stage 2 delivery):** captures the full document, emits `overview-1440.png` and `overview-390.png` (4–5 column portrait grid for `width <= 500`), overlapping 1:1 `strips` (`frame-*-s1.png`, …), `flaggedStrips`, `compositionProfile` (including `mobile.viewportRatio`), runs CDP `prefers-reduced-motion: reduce` verification, and — without `--at` — tests opposite-polarity themes (`overview-dark-*.png`, or `overview-light-*.png` on dark-first `<html data-theme="dark">` pages), declared `[data-theme="high-contrast"]` / `prefers-contrast: more` (`overview-high-contrast-*.png`, WCAG AAA `>= 7:1` text + `>= 4.5:1` control borders), and up to 6 inactive tabs (`overview-tabs.png`, `stateCoverage`, `stateFrames`).

Use `--fit` only for single-screen no-scroll artifacts (default heights `900` desktop, `844` phone). Explicit `--at` keeps a targeted capture.

## Tiered visual inspection contract

Inspect renders in two tiers instead of opening 20–50 raw strips blindly:

1. **Mandatory baseline (4–7 PNGs):** always open **`overview-1440.png`**, **`overview-390.png`**, **`frame-1440-s1.png`**, and **`frame-390-s1.png`** — plus **`overview-dark-1440.png`** / **`overview-dark-390.png`** and **`overview-tabs.png`** whenever dark mode or interactive tab states were captured.
2. **Targeted 1:1 zoom (on demand):** open **only** the specific 1:1 strips listed in `flaggedStrips` from `verify.mjs` (auto-intersected against any `error`, `review`, `advisory`, large vertical gap, complex-background text, SVG, or table) PLUS any strip whose thumbnail looks suspect on an overview sheet.

During inspection, run the **Inspiration Folder Test**, **Squint** check (does 1-2-3 hierarchy separate cleanly at a glance on opening frames and overviews?), and **Thumb-Over-Name** check (cover logo and headline — do palette, type, atmosphere, spacing, and imagery still unmistakably belong to *this* subject?) alongside the rest of the 6-step art-director critique in `charter-craft.md`.

Read `summary.json` for unfiltered diagnostics. After any edit, repeat the full `verify.mjs` command and inspect fresh tiered PNGs (a shared CSS fix can regress another width). Never report stale PNGs or counts.

## Contact sheets & `compositionProfile`

- **`overview-1440.png` & `overview-390.png`:** full-page desktop (3-column) and mobile `<= 500px` (4–5 column) contact sheets exposing pacing uniformity, dead vertical gaps, unbalanced headers, weak tonal contrast, and scroll bloat in one view.
- **`overview-dark-*.png` & `overview-tabs.png`:** contact sheets summarizing dark-mode captures and switched tab states without requiring individual opens for every clean tab strip.
- **`compositionProfile`** (in `summary.json` and desktop frame JSON):
  - **`whitespaceStats`:** vertical inter-section gaps, empty canvas ratios, horizontal balance, and total height.
  - **`mobile`:** `{ width, documentHeight, viewportRatio }` at `390px` (appends a non-blocking scroll-length cue to `compositionSummary` when `viewportRatio > 6.5`).
  - **`sectionBackgrounds`:** resolved band surfaces/lightness checking contrast turns and planned scopes.
  - **`images`:** rendered `<img>` count, hero-fold coverage, and intrinsic-vs-rendered ratios.

## Findings: blocking vs. advisory

Findings split into three severities:

- **`error` (blocking):** objective render, layout, accessibility-name, broken/non-local image, truncation, or contract/scenario failures (`status: 'failed'`, exit 1).
- **`review` (blocking until fixed or resolved):** objective visual or interaction defects (`text-contrast`, `high-contrast-border`, `reduced-motion-hidden`, `possible-occlusion`, `small-target`, `bloated-mobile-header`, `hover-contrast-loss`, `broken-theme-toggle`, `tab-keyboard-navigation`, `tab-layout-shift`, `internal-horizontal-scroll`, `svg-label-overlap`, `svg-label-collision`, `font-load-error`, `cramped-multi-column`, `lopsided-grid-void`, `underline-focus-box`, `focus-ring-low-contrast`, extreme `mobile-scroll-bloat`, runtime errors). When `technicalPassed` is true with `unresolvedReviews > 0`, `verify.mjs` returns `passed: false`, `status: 'needs-review'`, exit `1`.
- **`advisory` (non-blocking):** compositional and aesthetic cues (`planned-chapter-missing`, `svg-colors`, `font-script-fallback`, `reduced-motion-animation`, `competing-solid-actions`, `duplicate-viewport-cta`, `excessive-section-gap`, `mobile-scroll-bloat`, `primitive-svg`, `card-grid-monotony`, `sunken-inner-surface`, `weak-surface-separation`, `canvas-bleed-through`, `flat-hierarchy`, `cramped-uppercase`, and `capture-truncated` when 1:1 `strips` exist). Never fail `passed` or require `--resolutions`; judge them visually on overviews and flagged strips.

Fix review defects in code, or supply `--resolutions FILE` (`version: 1`, matching `sourceSha256`, `items: [{ code, width, selector, state?, resolution: 'false-positive'|'source-exception'|'verified-after-scroll', rationale|reason (>= 15 chars), evidence? (>= 10 chars) }]`; `state` defaults to `'default'`, set `'dark-theme'` or `'tab-N'` for non-default states). `evidence` (`>= 10 chars`) is required for `'source-exception'` and `'verified-after-scroll'` (optional for `'false-positive'`). Element-level resolutions require both `width` and `selector`; stale `sourceSha256` fails before browser work.

Scoped chapters (`.on-dark`, `.band-chromatic`, `.chapter-paper`, `.chapter-light`) are evaluated in place without needing a `[data-theme="dark"]` toggle. When `[data-theme="dark"]` is declared without a visible `[data-theme-toggle]`, dark mode activates on `<html>` (observe `<html>` via `MutationObserver` or mark the toggle with `data-theme-toggle`).

`status` separates `passed`, `needs-review`, `failed`, and `incomplete` (missing evidence/browser). Never delete content or narrow `--at` to fake full coverage; capture uncovered or internally scrollable states explicitly.

## Theme checks (`tokens.mjs`)

`tokens.mjs check FILE --width 1440,390 --strict --json [--out report.json]` validates self-contained `/* tokens:start */ ... /* tokens:end */` themes and linked **local project CSS** (`external-css` flags untrusted external stylesheets; allowlisted font CDNs are permitted). Use `--out <file>` on large design systems to write the full JSON report to disk while keeping stdout compact (`<= 1 KB`).

- Achromatic translucent `rgba(0,0,0,α)` / `rgba(255,255,255,α)` / `oklch(0|1 0 0 / α)` values are allowed directly in `box-shadow`, `text-shadow`, `filter`, and gradients (photographic scrims); borders still consume `var(--border)`.
- Inline `<svg>` literal colors emit non-blocking `advisory` (`svg-colors`); structural CSS color literals outside `:root` stay blocking.
- Scoped chapters (`.on-dark`, `.band-chromatic`, `.chapter-paper`, `.chapter-light`) and `[data-theme="dark"]` are verified alongside `:root`.
- Tokens bound at another requested width, inside conditional selectors (`:hover`, `:focus-visible`, `:active`, `:disabled`, `:invalid`, `[data-*]` except `data-craft-id`, dynamic `[aria-*]`, `.is-*`/`.has-*` whose base exists, inactive `@media`), or inside dynamically revealed `display: none` blocks are deferred cleanly; dead blocks and broken bindings fail. Bundled design-system scales stay protected in `exceptions`.

## Direct inspection (`inspect.mjs`)

```sh
node <skill>/scripts/inspect.mjs <file-or-url> --width 1440,390
```

Each capture emits a JSON report with source/HTML/PNG hashes, `compositionProfile`, findings, and coverage limits (never modifies source). Flags: `--height`, `--out` (PNG path, not dir), `--full`, `--at`, repeated `--click`, `--theme <id>` (`dark`, `light`, `high-contrast`, or custom `[data-theme="<id>"]`), `--high-contrast` (emulates `prefers-contrast: more`, enforces WCAG AAA `>= 7:1` / `>= 4.5:1` borders), `--reduced-motion` (emulates `prefers-reduced-motion: reduce`), `--mode auto|desktop|mobile` (`auto` emulates phone `< 600px`; use `--mode desktop` for narrow fixed artboards), `--fit` (strictly zero-scroll frames), `--strict` (exit 1 on errors/truncation; exit 2 bad args; exit 3 no browser).

## Explicit expectations (`--contract`)

When readiness or required content is uncertain, pass `--contract expectations.json` derived from the brief before inspecting:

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

`ready` awaits load/clicks before capture; both `ready` and `checks` re-run at capture (`timeoutMs` `0–15000`, default `5000`). Supports `count` or `min`/`max`, `visible: false`, `textIncludes`, `box` (`tolerance` default `1px`), and same-origin `frame: "#id"`. Uncaught JS errors and `console.error` / failed `console.assert` are `review` (`noRuntimeErrors: true` upgrades them to `error`).

## Apply a design scenario (`--scenario`)

For variable-data prototypes, `--scenario fixture.json` invokes the artifact's preview adapter with JSON before capture (reuse existing project adapters):

```json
{
  "version": 1,
  "apply": "renderScenario",
  "input": { "limit": 500, "completed": 325, "reserved": 50, "requested": 126 },
  "timeoutMs": 5000
}
```

Supports `window.renderScenario(input)` or dotted own-data paths (`preview.render`) pointing to an artifact-defined function (native/bound/`eval`/prototype traversal rejected). Applied after load/`--wait`, before `--click`/contract/capture. Missing or throwing adapters fail even without `--strict`.

```sh
node <skill>/scripts/inspect.mjs design/export/index.html --width 390 --height 844 \
  --scenario design/export/over-limit-input.json --contract design/export/over-limit-checks.json \
  --fit --strict --out design/export/over-limit.png
```

## Geometric & visual findings

- **`non-local-image` (error):** an `<img src>` or CSS `url(...)` points to `file://` or an absolute filesystem path (`/Users/...`, `C:\...`) instead of a local relative `img/...` asset. Transfer generated/external images into `img/` via `images.mjs import`.
- **`broken-image` (error):** displayed image failed to decode.
- **`text-clipped` / `control-clipped`:** bounds exceed a clipping ancestor (decorative `aria-hidden="true"` bleed type is excluded from false clipping/overflow blocks).
- **`possible-occlusion`:** another hit target covers sampled points (decorative `aria-hidden="true"` elements excluded).
- **`outside-frame` / `horizontal-overflow` / `scroll-region`:** fix real reflow; never hide required content.
- **`control-name` / `hidden-attribute-visible` / `fixed-bar-safe-area-clip`:** missing accessible name; HTML `[hidden]` still visible (`[hidden] { display: none !important }`); fixed bottom bar `< 44px` inner height.
- **`tab-keyboard-navigation`:** `[role="tablist"]` (`>= 2` tabs) did not move focus/`aria-selected` on `ArrowLeft`/`ArrowRight`.
- **`tab-layout-shift`:** clicking a tab shifted `[role="tablist"]` or stretched/moved an adjacent paired stage or region above the tab zone by `> 2px` (fix with `align-items: start`, remove `justify-content: space-between` on paired stages, reserve stable `min-height` on variable-length panels; elements strictly below the tab zone in vertical flow are excluded). `shot.mjs` settles finite CSS entrance animations (`Animation.prototype.finish()`) before capture and inspection so resting layout states are measured accurately.
- **`svg-label-collision`:** SVG `<text>` crosses a visible `<rect>` border or `<line>` without an opaque `<rect>` pill or `paint-order: stroke` halo (`stroke-width >= 2`).
- **`text-contrast` / `small-target`:** contrast checks resolve computed backgrounds, scoped chapters, and photo-hero scrims, skip `opacity < 1` and `aria-hidden="true"`, while overlaid text over photos/gradients and hover/focus states still require visual verification. `small-target` checks `< 44×44px` controls at `<= 768px` (excluding WCAG 2.5.8 flowing inline links and off-screen `.skip-link` / `sr-only` links; dense matrix cells inside `[role="grid"]`, `[role="gridcell"]`, or `[data-craft-dense-grid]` emit non-blocking `advisory` while ordinary buttons, links, tabs, and inputs stay blocking `review`).
- **`fonts` (`font-load-error` / `font-script-fallback`):** compares requested CSS families against rendered Chromium fonts, blocks HTTP `>= 400` webfont/stylesheet loads (`font-load-error`, e.g. invalid Google Fonts `:wght@` axes), and surfaces non-Latin fallback to system fonts (`font-script-fallback`).

Limitations: no claims about unexamined iframes, shadow roots, pseudo-elements, canvas, or full ARIA/SVG semantics; pointer-transparent overlays and fine glyph clipping can escape geometry checks. Never claim "everything verified" from clean JSON — state what was measured, which PNGs were viewed, and what remains unverified.
