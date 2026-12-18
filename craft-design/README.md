# craft-design

A design studio plugin for Codex and Claude Code (plus native Antigravity `PreToolUse`
hooks and first-class portable `--no-guard` support for generic runtimes without hooks
such as OpenCode, Qwen, OpenRouter or standalone CLI agents). The agent designs any
visual artifact from brief to finished, verified result (app and product screens,
prototypes, landing and marketing pages, dashboards, documents and print, posters and
cards, brand kits, motion frames), and the user watches it in a live preview. No daemon,
desktop app, MCP server or account is needed.

## Installation

Install only the published immutable release, never this local directory.

```sh
claude plugin marketplace add "maggnus/agentic-plugins@v17.2.0"
claude plugin install craft-design@maggnus
codex plugin marketplace add maggnus/agentic-plugins --ref v17.2.0
codex plugin add craft-design@maggnus
```

## How it works

Before authoring, the agent receives a compact capability overview and follows a design
charter: brief, spec, **divergent concept sketch** (comparing two contrasting artistic
concepts for open briefs before locking `visualContract`), direction, plan, build,
technical verification, **art-director critique pass** on rendered 1:1 PNGs (1-second
focal test, logo-off test, signature centerpiece, and a targeted creative-elevation pass
when needed), and refinement. Each result is a self-contained HTML file (or linked local
project artifact) that opens in a browser, so it can be previewed, screenshotted and
checked like any web page.

An optional **visual concept → editable artifact** path can use an image proposal before
implementation. The author checks actual image-generation and image-viewing capabilities
separately: it can use an available host generator, work from an existing reference
without generating again, or build directly when these tools are missing or the proposal
is unsuitable. No image model, service or credentials are bundled. Small changes and
established product components keep the direct path.
See [visual concepts](skills/craft-design/references/visual-concepts.md).

## How it saves context

Only one skill is registered: [SKILL.md](skills/craft-design/SKILL.md), a compact router.
Before authoring a new artifact, `craft-guide.mjs` delivers the capability map, charter,
craft rules and visual-concepts guidance in **2 balanced packets** (`<= 24 KB` each),
without duplicating base references into detail packets. Each `next` call acknowledges the
receipt at the end of the previous packet. The author records a route and a reason for
selected capabilities; applicable reference details follow before `READY`.

For **local revisions of an existing artifact**, `craft-guide.mjs begin --state FILE --mode refine`
delivers **1 compact refinement and verification briefing** and transitions immediately to
`READY` (creating a refine state or resuming an existing `READY` state) without replaying
the full charter.

Supporting resources:

- `references/charter.md` and `charter-craft.md` — concise operational design method and
  craft rules (deep tables and scales live in `library/craft/`), delivered in 2 base
  packets before a new artifact;
- `references/brief.md`, `conventions.md`, `platforms.md`, `print-and-diagrams.md`,
  `system-decisions.md`, `inspection.md`, `visual-concepts.md` — visual-concepts is part
  of the base briefing; `conventions.md` loads with `library`/`components`; remaining
  references load only when selected;
- `library/catalog.tsv` — one row per curated skill, template, design system, craft rule,
  direction and device frame, queried with `craft-guide.mjs catalog --query WORDS`, never
  read whole;
- `library/skills/<id>/ENTRY.md` and `library/design-systems/<id>/{DESIGN.md,tokens.css}` —
  loaded on demand only for the chosen route.

## Preview and verification

`craft-guide.mjs begin --state /absolute/artifact/.craft-guide.json [--query WORDS] [--mode full|refine]`
starts instruction delivery. Use one packet per model-visible tool call, never a shell
loop. `status` repeats a pending packet or safely inspects/resumes an existing state file
in a new session (e.g. after context compression); `next --receipt TOKEN` acknowledges a
packet; `decide --json 'JSON'` records the route. Changed instruction editions invalidate
saved receipts. Use absolute `--state` and `--plan` paths (leading `~/` is normalized
consistently): Codex may report the session directory to hooks while `exec_command` uses
another workdir, and invocation evidence binds exact arguments and resolved paths.

### Host guard, portability (`--no-guard`) and limits

On hosts with `PreToolUse` hook support (Claude Code, Codex with trusted `/hooks`,
Antigravity), the bundled hook runs before guide commands. It rejects shortened, piped or
compound guide calls, blocks premature authoring while packets are pending, permits
read/discovery tools plus safe single read-only file-inspection commands (`cat`, `head`,
`tail`, `ls`, `rg`, `grep`, `wc`, `sed -n` on project files) during route selection, and
automatically clears its session registry once the guide reaches `ready` or `cancelled`.
If a session registry becomes corrupted, `cancel --state FILE --reason TEXT` clears it.

On generic agent runtimes that do not support `PreToolUse` hooks (such as OpenCode, Qwen,
OpenRouter or standalone CLI harnesses), pass `--no-guard` on `craft-guide.mjs` commands.
This first-class portable mode runs the same curriculum, packet receipts, route recording
and `verify.mjs` checks without requiring a host hook (an active host guard still rejects
`--no-guard` so guarded hosts stay consistent).

In Codex, installing a plugin does **not** trust its hooks: review this plugin's hook in
`/hooks`. Hook changes may require review again. Claude Code also requires a configuration
where plugin hooks run. The guard is a workflow check for cooperative authors, not a
sandbox: it cannot prove comprehension or replace an external security boundary.

### Accelerated `verify.mjs` and inspection tiers

`verify.mjs FILE --state STATE [inspection options]` refuses an incomplete guide (both
full and `--mode refine` `READY` states are accepted), runs strict token and render checks
in a shared Chromium session, and saves logs plus `summary.json` in `.craft-verification`
next to the state. It validates source, PNG and strip hashes, checks responsive widths
together (default `1440,390` at heights `900,844`), captures 1:1 viewport `strips`
(`frame-*-s*.png`) for long pages as well as declared dark themes and inactive tabs in
`--stage full`, and returns `repeatCommand`.

Findings are separated into three tiers:

- **`errors` & `tokenWarnings` (blocking):** objective render, layout, theme, image or
  contract/scenario failures (`status: failed`, exit 1).
- **`reviews` (blocking until fixed or resolved):** objective visual/interaction defects
  (`status: needs-review`, exit 1). Verified exceptions require `--resolutions FILE` with
  matching `sourceSha256` plus explicit `selector` (for element-level findings) and
  `width` (bulk waivers without selector/width are rejected).
- **`advisory` (non-blocking):** compositional and aesthetic heuristics reported as
  visual-review cues without blocking `passed` or requiring `--resolutions`.

`small-target` (`< 44×44px` on `<= 768px`) follows the WCAG 2.5.8 Inline exception for
flowing inline text links. `passed` covers mandatory technical checks and resolved
reviews; `clean` also requires zero `renderReviews`. Neither replaces viewing every final
PNG and reconciling facts against the brief.

`scripts/preview.mjs` is a dependency-free read-only Node viewing board bound to
`127.0.0.1`: an infinite canvas with paired widths (`1440` + `390`) or optional
`design.json` layout, pan/zoom, `8px` grid, live reload on save, and a single-file view at
`/view/<file>`, without comment writing. `scripts/shot.mjs` renders exact viewport widths
with an installed Chrome, Chromium, Edge or Brave (`--click`, `?query`, `#fragment`,
`--full`, `--strips`). `scripts/inspect.mjs` adds structured render findings (`--fit`,
`--strict`, `--contract`, `--scenario`, `--mode desktop`). See
[render inspection](skills/craft-design/references/inspection.md) for the schema and
limits. `scripts/tokens.mjs` closes the design-system loop across exploration and production:
`import` converts W3C DTCG, Style Dictionary and plain JSON into theme CSS; `check`
validates self-contained HTML themes and linked local project stylesheets (`--project-css`);
`extract` / `sync` share one theme across multiple screens (alongside `brand-kit.mjs` and
`preview.mjs`); and `export --format css|dtcg|tailwind-v4 [--out FILE] [--project-css]`
emits clean standalone CSS, roundtrip-valid W3C DTCG JSON, or Tailwind v4 `@theme inline`
for direct use in Next, Nuxt, Vite or Tailwind v4 codebases. `scripts/images.mjs` searches
Wikimedia Commons and Openverse for commercially reusable photos, localizes them into
`img/` and maintains `img/CREDITS.md`. `scripts/brand-kit.mjs` renders a brand-kit page
from `brand.json`.

Requirements: Node.js 22 or newer; a Chromium-family browser for screenshots; network access
for image search.

## Library

The bundled library is a curated, lightweight collection: 41 focused design skills and
templates (including the dedicated `design-system` skill for multi-theme token systems,
interactive monograph specimens, live product proof, and DTCG/Tailwind v4 export), 12 craft
rule files (`library/craft/`, led by `composition.md` in the automatic core stack, covering
empirical optical and perceptual craft — color psychophysics, micro-typography, visual-field
composition, and opt-in interaction physics), 35
curated design systems (keeping only runtime `DESIGN.md` and `tokens.css`), 9 contrasting
visual directions (`library/directions.md`, including `dark-precision`,
`tactile-architectural`, `chromatic-swiss`, and `atmospheric-spatial`), and 5 device
frames, all indexed in `library/catalog.tsv` under one naming scheme. Hand-curated local
sources (`library/craft/`, `library/directions.md`, `library/skills/design-system/`) are
protected in `sync.config.json` (`preservedPaths`) across upstream syncs.

Maintainers rebuild it from a source checkout: edit `sync.config.json` (selection and
rebrand rules) if needed and run:

```sh
node craft-design/scripts/sync-library.mjs <source checkout>
```

Entry-specific adaptations live in `overlays/<id>.md` and are applied on every sync.
Provenance is recorded in [library-source.json](library-source.json).

## Verification

Run `npm test` from the repository root. It checks packaging, guard/guide protocols,
library integrity, tokens, inspection and the preview server. Visual quality of generated
designs is judged per task, not by the tests.
