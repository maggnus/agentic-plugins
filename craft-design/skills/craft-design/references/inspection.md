# Render inspection

## Complete verification and repair

Use `verify.mjs FILE --state STATE --width 1440,390 --fit` for a responsive
single-screen artifact (default heights 900 and 844). Omit `--fit` when scrolling
is intended: ordinary pages are captured in full by default, and long scrolling
pages also emit overlapping **1:1 viewport strips** (`frame-*-s1.png`,
`frame-*-s2.png`, …) with per-strip hashes and `uncoveredIntervals` so fine
typography and SVG details can be audited at true 1:1 pixel scale. Explicit `--at`
keeps a targeted capture; `--fit` keeps the viewport. `verify.mjs` runs strict
theme checks and render inspection in a shared Chromium session, then validates
source, PNG and strip hashes before reporting a pass. It returns current counts,
per-frame reports, a bounded diagnostic list and the exact `repeatCommand`.

Read the saved `summary.json` for any omitted diagnostics. Repair confirmed causes
and repeat the full command after edits; inspect **EVERY** new PNG (every width
`frame-*.png`, **ALL** 1:1 viewport strips `frame-*-s*.png`, and every state
capture `frame-dark-*.png` and `state-tab-*-<width>.png` on each width). A
previously passing width may regress after a shared style change. Never copy an
old PNG or count into the final delivery.

Findings are split into three severities:

- **`error` (blocking):** objective render, layout, accessibility-name, image,
  truncation or contract/scenario failures; fail `technicalPassed` (`status: 'failed'`, exit 1).
- **`review` (blocking until fixed or resolved):** objective visual or interaction
  defects (`text-contrast`, `possible-occlusion`, `small-target`,
  `bloated-mobile-header`, `hover-contrast-loss`, `competing-solid-actions`,
  `broken-theme-toggle`, `tab-keyboard-navigation`, `internal-horizontal-scroll`,
  `svg-label-overlap`, `svg-label-collision`, runtime errors). When
  `technicalPassed` is true but `unresolvedReviews > 0`, `verify.mjs` returns
  `passed: false`, `status: 'needs-review'`, and exit code `1`.
- **`advisory` (non-blocking):** compositional and aesthetic heuristics
  (`primitive-svg`, `card-grid-monotony`, `sunken-inner-surface`,
  `weak-surface-separation`, `canvas-bleed-through`, `flat-hierarchy`,
  `cramped-uppercase`, and `capture-truncated` when 1:1 `strips` are emitted).
  They never fail `passed`, never require `--resolutions`, and serve as
  visual-review cues alongside the PNGs.

`technicalPassed` covers mandatory technical checks (`unchanged`, zero
`checkFailures`, `tokenWarnings`, `renderErrors`, and all requested frames).
`passed` also requires zero `unresolvedReviews` (`reviewResolved: true`); `clean`
requires zero `renderReviews` altogether. Fix review defects in the layout, or
supply `--resolutions FILE` (`version: 1`, matching `sourceSha256`,
`items: [{ code, width, selector, state?, resolution: 'false-positive'|'source-exception'|'verified-after-scroll', rationale|reason (>= 15 chars), evidence? (>= 10 chars) }]`;
`state` defaults to `'default'`, set `'dark-theme'` or `'tab-N'` for non-default
states). `evidence` (`>= 10 chars`) is required for `'source-exception'` and
`'verified-after-scroll'` (and optional for `'false-positive'`, where
`rationale`/`reason` alone suffices; if provided on `false-positive`, it must
still be `>= 10 chars`). Both `width` and `selector` (for element-level
findings) are required so one entry cannot bulk-waive every element or viewport
of a code. Stale `sourceSha256` fails before browser work; targeted
`false-positive` resolutions with explicit `width`, exact `selector`, and
`rationale`/`reason` are accepted, while bulk waivers omitting `width` or
`selector` are rejected. In `--stage full` without `--at`, `verify.mjs` also
verifies declared `[data-theme="dark"]` states and up to 6 inactive tabs
(`stateCoverage`, `stateFrames`). For `state-tab-*` captures on long pages, 1:1
strips are automatically scoped to the switched tab region (`--strips-near-click`),
while baseline `frame-*` and `frame-dark-*` captures keep full-page strips. When
no visible `[data-theme-toggle]` control is found, dark mode is activated by
setting `data-theme="dark"` on `<html>`, so dynamic theme-label scripts should
observe `<html>` attribute changes (`MutationObserver`) or mark their toggle
button with `data-theme-toggle`. `status` separates `passed`, `needs-review`,
`failed` (confirmed technical findings) and `incomplete` (missing evidence or tool
failure).
A warning exit is a quality result, not a tool failure. Neither boolean proves
visual quality or content. `coverage` states the scope explicitly; each frame's
`capture` records image dimensions, document height and whether the whole document
was captured. When a full capture exceeds the image height limit,
`capture-truncated` is emitted as `advisory` if 1:1 viewport `strips` are
generated (with `uncoveredIntervals` recorded for any remaining sections) and as
a blocking `error` only when no `strips` are present; in either case, inspect
the strips and capture any uncovered sections explicitly. Never remove content
or merely switch to `--at` to claim full coverage. Preserve the incomplete full
report, take additional `--at` captures, and state that the complete page was
reviewed through multiple images rather than a single full verification. Internal
scroll regions are reported separately: a full document canvas does not capture
their offscreen contents. Capture their relevant states explicitly.

`tokens.mjs check FILE --width 1440,390 --strict --json` returns structured theme
evidence. Check responsive widths together. It supports both self-contained HTML
themes (`/* tokens:start */ ... /* tokens:end */`) and **local project CSS**
linked via relative `<link rel="stylesheet" href="...">` inside the artifact or
project directory (distinct from untrusted external CSS CDNs flagged by
`external-css`; only allowlisted font CDNs are permitted). A token with no visible
matched consumer at one width, and an observed binding at another requested width,
is recorded as inactive there rather than broken; tokens bound exclusively to
dynamic pseudo-class states (`:hover`, `:focus-visible`, `:active`, `:disabled`,
`:invalid`) or inactive media blocks are deferred rather than flagged as
`mutation-no-effect`, and zero-width invisible borders (`border: 0`) do not trigger
`possible-duplicate`. An overridden visible consumer, unknown stylesheet
applicability, or no observed effect anywhere still warns. This is a conservative
heuristic; it does not prove every consumer follows a token. Matching values alone
do not make distinct semantic tokens duplicates; browser defaults are not copied
author values. Bundled design-system scales remain protected in `exceptions` even
when key brand tokens (such as `--accent` or `--font-*`) are adapted for the brief;
custom author tokens still undergo the ordinary checks. Preserve project/imported
scales and report unresolved source-contract exceptions explicitly.

`node <skill>/scripts/inspect.mjs <file-or-url> --width 1440,390`

This uses shot.mjs's browser, viewport, clicks and capture. Each PNG has a JSON
report with the input, frame/state, source hash (local files), rendered-HTML hash,
PNG hash, findings and coverage limits. It does not modify the source. For local
HTML files, `sourceSha256` (`computeSourceDigest`) includes both the entry file
and its linked local relative CSS/JS assets (bounded by project root; remote
URLs are excluded). Non-file URLs have no local source hash. Dynamic content may
change during a capture; this is not an atomic export.

Use `--height`, `--out`, `--full`, `--at` and repeated `--click` as with shot.mjs.
`--out` is a PNG filename, not a directory. `--mode auto` preserves the default:
widths below 600 emulate a phone. Use `--mode desktop` for a narrow fixed artboard
that must lay out at its exact CSS width without mobile scaling; use `--mode mobile`
for phone behavior regardless of width. A phone webpage still needs its viewport
meta tag. Record the actual mode; a desktop artboard is not a mobile-browser test.
`--fit` applies only when the whole document must fit the viewport and no internal
scrolling is allowed. Do not use it for normal long pages or legitimate scroll
regions. Use a frame's own file or fragment/state, not a scaled presentation board.

`--strict` exits 1 on errors or a truncated report; review findings do not fail
it. Exit 2 means bad arguments; exit 3 means no browser/runtime support. Without
`--strict`, findings are reported without failing the capture. A missing report
or failed capture is not a pass.

## Explicit expectations

Geometry cannot distinguish a complete design from an empty or loading page.
When readiness or required content is uncertain, pass `--contract expectations.json`.
Derive a few observable checks from the brief before inspecting; do not weaken them
to match an incomplete result. This is optional for simple static work, not another
required planning document. For responsive frames with shared required facts,
identify those facts per frame from the brief and check stable selectors/text with
`--contract` at every required width. An intentionally shorter mobile overview
need not repeat every desktop detail; an obligatory price or constraint must not
silently disappear. This tool checks explicit expectations, not semantic equality
between arbitrary page text. Reconcile the final images with the brief as well.
Example for a three-card view:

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

`ready` conditions are awaited after navigation and requested clicks, before capture;
they and `checks` are checked again in the final state. Timeout is 0–15000 ms,
default 5000; zero means one immediate probe without polling. A positive deadline
includes evaluation time. A timeout remains a failure even if content appears later. Every check
requires a CSS `selector`; `count` is exact, or use `min` (default 1) and `max`.
By default only displayed elements count. `visible:false` counts all DOM matches
(use it with `count:0` to require removal, rather than merely hiding an element).
`textIncludes` compares normalized whitespace, case sensitively, on every matching
element's displayed DOM text; transparent/hidden subtrees are excluded. With
`visible:false` it uses all DOM text instead. CSS-generated/transformed text and
form values are not checked. `box` compares rendered
CSS dimensions, with default tolerance 1 px. Text/box conditions require a match
even with `count:0`. These checks do not prove viewport visibility, lack of clipping
or occlusion, semantic correctness or good composition.

For a component/editor harness, add `frame:"#artboard"` to a check to address a
unique same-origin iframe. Unavailable or cross-origin frame content fails explicitly;
it is never silently accepted. This targeted check does not extend the geometric
audit to the iframe. Shadow roots and nested frame chains are not traversed.
Use the host's real renderer, dependencies and design-system bindings when available;
assert its expected output, rather than accepting a substitute shell as equivalent.

Uncaught JavaScript exceptions and `console.error`/failed `console.assert` messages
from navigation through inspection appear as review findings. `noRuntimeErrors:true`
makes them errors. This is not exhaustive: caught exceptions, private framework
error channels, workers and out-of-process frames need host-specific checks.
Readiness, contract results and the contract file hash are recorded in the JSON.
Unknown fields, invalid schema or output paths that overwrite the source/contract
exit 2; failed checks exit 1 only with `--strict`.

## Apply a design scenario

For an isolated prototype with variable data, `--scenario fixture.json` calls its
own preview function with explicit JSON input before capture. It does not rewrite
HTML, invent data, choose a design, or judge whether the result makes sense.
Use an existing project preview adapter when available; do not create a parallel
state system. This is for a known, authorized design harness, not a production
payment, publication or account action.

```json
{
  "version": 1,
  "apply": "renderScenario",
  "input": { "limit": 500, "completed": 325, "reserved": 50, "requested": 126 },
  "timeoutMs": 5000
}
```

The example artifact exposes `window.renderScenario(input)`. A dotted path such as
`preview.render` is also supported; every segment must be an own data property,
the final property an artifact-defined JavaScript function. Accessors, native or
bound functions (including eval/Function) and prototype traversal are rejected.
This is not a sandbox for hostile page code: an authored adapter remains responsible
for how it uses its input and which services it calls.
The function receives a fresh JSON value and its owning object as `this`. It may
return a promise for its update. Application happens once in each fresh viewport,
after page load and `--wait`, before `--click`, contract readiness, scrolling and
capture. A function registered later must be made ready by the harness; a missing
adapter fails explicitly. The timeout is 1–15000 ms, default 5000, and includes
evaluation/transport time. Missing, throwing, rejected or timed-out application
fails the command even without `--strict`; no default-state screenshot is accepted.

Use `--contract` separately for expected displayed results and readiness after an
asynchronous update. A fulfilled adapter promise is not evidence of correct data,
action availability, completion of all network work or good composition. Both `inspect.mjs` and plain `shot.mjs --scenario` save a JSON sidecar. The latter
is marked `kind: "capture-evidence", inspected: false` and contains no inspection
verdict. The report records the scenario file hash, adapter and application result, not its
entire input. Output paths cannot overwrite the source, contract or scenario file.
The source files are unchanged; the called function can affect the live page and
any services it invokes, so the harness must keep side effects isolated.

For example:

```sh
node <skill>/scripts/inspect.mjs design/export/index.html --width 390 --height 844 \
  --scenario design/export/over-limit-input.json --contract design/export/over-limit-checks.json \
  --fit --strict --out design/export/over-limit.png
```

## Geometric findings

- **text-clipped:** text-range bounds exceed an ancestor that clips. Inspect the
  named element and ancestor. Range rectangles include leading: small vertical
  excess is tolerated, and transformed or unusual type may need judgment.
- **possible-occlusion:** another hit target covers sampled points. Check the
  screenshot and intended state; nested children alone are not occlusion.
- **outside-frame / scroll-region / overflow:** compare against the brief before
  changing layout. Never repair fit by hiding content or disabling useful scroll.
- **broken-image:** a displayed image failed to decode.
- **control-name:** no common accessible-name source was found; inspect real
  semantics. This is not a complete accessibility-tree audit.
- **control-clipped:** a clipping ancestor cuts off part of a control's box,
  even when its label is readable. Fit the whole target; do not merely move its
  text upward. Ordinary scroll regions remain governed by the brief and --fit.
- **hidden-attribute-visible:** an element with the HTML `hidden` attribute
  still has computed `display !== 'none'` and non-zero layout dimensions (e.g.
  `svg { display: block }` without `[hidden] { display: none !important }`).
- **fixed-bar-safe-area-clip:** a `position: fixed` bottom bar with interactive
  controls leaves less than 44px of inner height after padding/borders, risking
  clipped touch targets on mobile/safe-area layouts.
- **tab-keyboard-navigation:** a `[role="tablist"]` with two or more visible
  `[role="tab"]` buttons did not move focus or `aria-selected` on
  `ArrowRight`/`ArrowLeft` in Chromium; also recorded in `stateCoverage.tabs.keyboard`.
- **svg-label-collision:** an SVG `<text>` label crosses a visible structural
  `<rect>` border or solid `<line>` (accounting for ancestor `<g opacity>`)
  without an opaque `<rect>` pill or a `paint-order: stroke` halo
  (`stroke-width >= 2` with opaque stroke).
- **text-contrast / small-target:** review findings. Contrast uses computed solid
  backgrounds; images, gradients, effects, interaction states and intended target
  spacing need visual/platform review. `small-target` checks interactive controls
  (`< 44×44px` on `<= 768px`) and excludes inline text links (`<a href>` with
  `display: inline` inside flowing paragraphs/text blocks, matching the WCAG 2.5.8
  Inline exception).
- **advisory findings:** non-blocking compositional cues (such as surface
  separation, card-grid repetition, SVG primitive density, or hierarchy heuristics)
  recorded separately from blocking `errors` and `reviews`; inspect them visually
  on the PNGs without chasing synthetic metrics.
- **fonts:** requested CSS families and the actual Chromium font usage for up to
  48 distinct family/weight/style/script samples. Compare these with the contract.
  Family aliases and fallback glyphs are legitimate, so differing names alone
  are not an error. Failed declared font loads are reported separately.

Findings include viewport-relative bounds and stable `data-craft-id` where present;
use them to inspect the affected area. Full-page captures still measure the
original viewport, while long pages emit 1:1 viewport `strips` (`frame-*-s*.png`)
for full-resolution visual review. Read the report's limitations: no claims about
unexamined iframes, shadow roots, pseudo-elements, canvas, or SVG text
semantics/contrast (geometric checks inspect SVG `<text>` label overlap and
border/line collisions only). Pointer-transparent overlays and small glyph
clipping can escape geometric checks. Content correctness, hierarchy, suitability
and all relevant interaction states still need review.

Do not announce "everything verified" from a clean JSON report. State what was
measured, what was viewed, and what remains unverified. Fix evidence-backed issues,
then recapture the changed states; do not chase a zero-warning score by deleting
content, reducing all text or hiding overflow.
