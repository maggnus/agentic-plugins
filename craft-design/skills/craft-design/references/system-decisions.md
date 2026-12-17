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

1. **Ingest:** import W3C Design Tokens (DTCG), Style Dictionary or plain JSON into a theme (`tokens.mjs import … --out tokens.css`), or inspect/bind an existing repository stylesheet directly with `--project-css` (for both `tokens.mjs check` and `verify.mjs`).
2. **Synchronize across screens:** keep one `tokens.css` as the source of truth across related HTML artifacts via `tokens.mjs sync tokens.css screen1.html screen2.html`, render brand specs with `brand-kit.mjs`, and inspect paired frames live in `preview.mjs` (using `design.json` for multi-screen boards).
3. **Export to production:** once verified, emit production-ready artifacts directly from the verified HTML or `tokens.css` with `tokens.mjs export <source> --format <css|dtcg|tailwind-v4> [--out FILE] [--project-css]`:
   - `css` — deterministic standalone `:root` and `[data-theme="dark"]` / `[data-theme="light"]` tokens;
   - `dtcg` — W3C Design Tokens JSON (`$value`, `$type`, dark mode in `$extensions["craft-design"].modes.dark`) that round-trips cleanly back through `tokens.mjs import`;
   - `tailwind-v4` — `:root` / `[data-theme="dark"]` theme tokens plus `@theme inline { ... }` mapped to Tailwind v4 namespaces (`--color-*`, `--font-*`, `--radius-*`, `--spacing-*`, `--shadow-*`) for direct drop-in use in Tailwind v4 / Next / Nuxt / Vite projects.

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
