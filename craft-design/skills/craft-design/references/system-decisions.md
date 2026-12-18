# Related screens and design decisions

Use for several screens of one product, component work or an explicitly requested
update to design guidance. An existing product's code, rules and components win;
extend their records rather than creating a competing system.

## Components carry meaning

Reuse the active system's component inventory. For a repeated component or a
decision whose consistency matters, record only what the existing system leaves
open: purpose, when to use it, relevant states and transitions, action placement,
phone adaptation and which properties stay invariant. Identify the source as
product code, a library example or an authored decision. Static presentation
frames show their requested states and do not need synthetic loading spinners;
the five-state matrix in `state-coverage.md` applies to interactive data-fetching,
search, and list surfaces by contract.

Keep a small frame list alongside the artifact (or in its existing spec): stable
id, entry URL/fragment, viewport, theme and state. Capture those states at their
real sizes. After changing a shared component, check its affected frames and
themes. A shared palette alone does not prove component consistency. Do not
add machinery or a separate file for a single simple screen.

For a shared-component change, connect its source to the affected frame ids in
that existing list. Record the starting revision and the properties that must
change or remain invariant, including instance overrides. Change the shared source
once, then check every affected instance in the requested themes/states against
those expectations. Similar screenshots alone do not prove shared implementation;
a source diff alone does not prove propagation. `inspection.md` describes explicit
content/size checks for rendered frames; use the project's own tests for properties
and states they do not cover. Report which dependencies or states remain unchecked.

## Data-dependent meaning

For a variable prototype or a system expected to survive data changes, connect
the visible decision to the condition that makes it true: amount and sign,
status label and glyph, warning treatment and available action. Correct arithmetic
alone does not make a positive check mark correct. Keep a preference mismatch
distinct from a rule that actually prohibits an action; do not invent eligibility
restrictions to simplify the interface.

Use the existing model and components. A small derived decision object can help
when those meanings otherwise drift, but a new architecture, framework or file
format is not required. Before refinement, identify a consequential boundary from
the brief: before/after a deadline, below/at/above a limit, known/unknown data, or
selected/confirmed/unavailable. State the expected meaning independently of the
current rendering, then apply contrasting inputs to the same implementation and
inspect the actual views. Verify labels, signs and actions as well as numbers.
Keep current facts separate from hypothetical consequences. Unknown is not zero.

`inspection.md` describes `--scenario` for calling an artifact-owned preview
adapter, together with `--contract` for explicit displayed expectations. Existing
component stories or project tests are equally valid. Preserve the baseline and
input-to-frame evidence. A scenario explores capacity beyond a static brief only
when that exploration is requested or useful to an authorized system task; do not
silently expand a one-off static deliverable into an application.

When the uncertainty is what a reader understands, an independent readback can
provide different evidence from the author's self-check. If independent review is
available and authorized, give the reader the rendered frames and a neutral user
task, without the intended answers or author's explanation. Compare the response
with the brief, then confirm any ambiguity in the image itself. A model reader is
a proxy, not a user study or an objective taste judge. Do not add this step to
every simple artifact or equate a clean scenario report with visual quality.

## Closed-loop design-system workflow

`craft-design` bridges exploration and production code through one shared token contract—no hand conversion or guessed token names:

1. **Ingest:** import W3C Design Tokens (DTCG), portable `ds-json` v1 (`tokens.json`), Style Dictionary or plain JSON into a theme (`tokens.mjs import … --out tokens.css`), or inspect/bind an existing repository stylesheet directly with `--project-css` (for `tokens.mjs check`, `tokens.mjs audit`, and `verify.mjs`).
2. **Synchronize & inspect across screens:** keep one `tokens.css` as the source of truth across related HTML artifacts via `tokens.mjs sync tokens.css screen1.html screen2.html`, verify WCAG AA/AAA + colorblind (CVD) status separation via `tokens.mjs audit`, render brand specs with `brand-kit.mjs`, inspect multi-screen `design.json` v2 canvases live in `preview.mjs` (`pages`, `sections`, `notes`, layout `guides`, Click Inspector, live Tokens & Contrast drawer, declarative Tweaks), and batch-verify all artboards in one Chromium session via `verify.mjs design.json --state STATE`.
3. **Export to production & deliverables:** once verified, emit production token artifacts with `tokens.mjs export <source> --format <css|dtcg|ds-json|tailwind-v4> [--out FILE] [--project-css]` OR build complete deliverables with `export.mjs`:
   - `tokens.mjs export`: `css` (`:root` + `[data-theme="*"]`), `dtcg` (W3C DTCG JSON with `modes.*`, roundtrip-compatible with `import`), `ds-json` (portable `version: 1` list-based `tokens.json`), and `tailwind-v4` (`@theme` / `@theme inline`).
   - `export.mjs --format package --out <dir>`: standalone Design System Package (`tokens.css`, `tokens.json`, `tokens.dtcg.json`, `theme.tailwind.css`, `README.md` with computed contrast matrix, `manifest.json`, and deterministic interactive `preview.html` with live theme switcher + colorblind simulator, automatically mounting `components/Cover/preview.html` and authored component previews when present).
   - `export.mjs --format pdf|png|html-bundle`: real Chromium vector PDF (Fixed or Flow + optional `--grayscale-check` PNG), Hi-DPI `@1x/@2x/@3x` PNGs, standalone HTML bundles, or batch `design.json` `exports[]` execution.

## Learn from confirmed changes

Specific element feedback fixes that artifact, not the global design system. A conversation is not authorization to
change rules. When the user asks to retain a preference or improve guidance,
record a compact before/after example in the project's existing design records:

- task and context;
- source images or revisions;
- what the user actually preferred;
- the proposed reason, explicitly separated from confirmed feedback;
- scope, exceptions and system version.

Retrieve only a few relevant examples for a later task. Do not convert "too
plastic" into "never use shadows" without identifying and confirming the cause.
Keep experiment outputs out of other independent runs; training examples and
evaluation tasks must remain separate. A hypothesis becomes a reusable rule only
when supported beyond its original example and authorized for that scope.
