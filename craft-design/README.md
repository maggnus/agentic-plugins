# craft-design

A design studio plugin for all compatible agent platforms — including Claude Code, Codex,
Antigravity (with native `PreToolUse` hooks), and any hookless runtime via first-class
portable `--no-guard` support (OpenCode, Qwen, OpenRouter, standalone CLI agents). The agent designs any
visual artifact from brief to finished, verified result (app and product screens,
prototypes, landing and marketing pages, dashboards, documents and print, posters and
cards, brand kits, motion frames), and the user watches it in a live preview. No daemon,
desktop app, MCP server or account is needed.

## Installation

Install only the published immutable release, never this local directory.

```sh
claude plugin marketplace add "maggnus/agentic-plugins@v17.6.1"
claude plugin install craft-design@maggnus
codex plugin marketplace add maggnus/agentic-plugins --ref v17.6.1
codex plugin add craft-design@maggnus
```

## How it works

Before authoring, the agent locks one of **three art-direction regimes (`regime`)**
in `decide` so operational software rules never suffocate atmospheric brand design:

- **`editorial`** (*Brand & cultural experience*): clubs, hospitality, cultural venues,
  studios, portfolios, flagship products and brands — cohesive visual staging, intentional
  photography or typographic/specimen art direction, domain-native interaction, cohesive
  single polarity or earned contrast chapters, and zero alien SaaS widgets or unrequested
  header theme toggles.
- **`instrument`** (*Operational tool*): dashboards, B2B consoles, analytics, calculators
  and design systems — ~80% proven ergonomics, dense ruled ledgers, live operational
  surfaces above the fold, and dual-theme support.
- **`publication`** (*Long-form reading*): essays, articles, documentation, reports
  and print/PDF — effortless `58–68ch` reading measure paired with editorial plates and margin notes.

For new artifacts without a fixed brand/system, the author compares two contrasting worlds
across **11 visual directions** (`library/directions.md`) and **6 distinct spatial archetypes**
(Full-Bleed Cinema Monograph, Sculptural Poster & Exposed Grid, Dual-Track Sticky Atelier,
Daylight Print Zine, Live Artifact First, Precision Workbench), completes a **Two-Pass Adversarial
Design Plan** (4-part system draft + uniqueness self-check), and builds through a **Two-Stage
Live Canvas Loop**:

1. **Stage 1 — Canvas Sketch (`--stage sketch`):** build a lean visual skeleton (`~250–450`
   lines: real local `img/` assets, grounds/tonal breaks, display scale, focal centerpiece),
   inspect `overview-1440.png`, `frame-1440-s1.png`, and `frame-390.png`, and recut framing,
   scale, or dead voids early.
2. **Stage 2 — Full Craft & Verify (`--stage full`):** add interactivity and polished tokens,
   pass strict technical verification (including HTTP `>= 400` webfont `font-load-error` and
   resting-state finite animation checks), and run the **6-Step Art-Director Critique**
   (Inspiration Folder Test, Squint, Thumb-Over-Name, Remove 15–20%, Material/Photo cohesion,
   Read-Aloud copy) on tiered captures.

In open `editorial` briefs where photography strengthens the world and an authorized image
generator + viewer are available, **visual concepts & Lighting Bible direction**
(`visualPath: "generated"`) transfers and optimizes frames locally via `images.mjs import` —
without bundling any image model, service, or credentials.
See [visual concepts](skills/craft-design/references/visual-concepts.md).

## How it saves context

Only one skill is registered: [SKILL.md](skills/craft-design/SKILL.md), a compact router.
Before authoring a new artifact, `craft-guide.mjs` delivers the capability map, concise
charter, and craft rules (`capability-map + charter.md + charter-craft.md`) in **1 compact
base packet** (`<= 64 KB`), without duplicating base references into detail packets. The
fast 2-call startup (`begin` → `decide --ack-base <receipt>`) acknowledges the base packet,
delivers a single-page detail bundle (`<= 28 KB` inline, or via `.craft-guide-packet.md`),
and transitions directly to `READY`. Whenever a packet exceeds `14 KB` (or `--packet-file`
is active), `craft-guide.mjs` writes full rules (including `Receipt:`) to
`.craft-guide-packet.md` beside the state file by default and prints a compact card to stdout
(`--inline` opts back into full stdout), avoiding host stdout truncation. Classic multi-step
`next --receipt` delivery remains supported. Conditional guides
(`references/visual-concepts.md`, `references/conventions.md`) load after `decide` only
when the chosen route/entry requires them; split skills can pull only needed sections via
`entrySections` or `read --path skills/<id>/sections/ --pick 01,02`, and
`references/inspection.md` is read on demand via `craft-guide.mjs read --path
references/inspection.md` on `verify.mjs` failures or when using `--scenario` / `--contract`.

For **local revisions of an existing artifact**, `craft-guide.mjs begin --state FILE --mode refine`
delivers **1 compact refinement and verification briefing** and transitions immediately to
`READY` without replaying the full charter.

Supporting resources:

- `references/charter.md` and `charter-craft.md` — studio posture, 6 spatial archetypes,
  regime taxonomy, Two-Pass Adversarial Design Plan, copywriting/motion discipline, and
  6-step art-director critique, packed with the capability map into **1 compact base packet**;
- `references/visual-concepts.md` and `references/conventions.md` — loaded conditionally
  after `decide` (`visual-concepts.md` when `visualPath !== "direct"` or `editorial` with
  generation available; `conventions.md` when the chosen entry needs it or `components` is
  selected);
- `references/brief.md`, `platforms.md`, `print-and-diagrams.md`, `system-decisions.md`,
  `inspection.md` — loaded only when selected in `decide` or read on demand (`craft-guide.mjs
  read --path references/inspection.md`);
- `library/catalog.tsv` — one row per curated skill, template, design system, craft rule,
  direction and device frame, queried with `craft-guide.mjs catalog --query WORDS`, never
  read whole;
- `library/skills/<id>/ENTRY.md` and `library/design-systems/<id>/{DESIGN.md,tokens.css}` —
  loaded on demand only for the chosen route.

## Preview and verification

`craft-guide.mjs begin --state /absolute/artifact/.craft-guide.json [--query WORDS] [--mode full|refine]`
starts instruction delivery. Use one packet per model-visible tool call, never a shell
loop. `status` repeats a pending packet or safely resumes an existing state file after
context compression; `next --receipt TOKEN` acknowledges a packet; `decide --json 'JSON'`
records `regime`, `visualPath`, `visualContract` and route capabilities. Changed
instruction editions invalidate saved receipts. Use absolute `--state` and `--plan` paths.

### Host guard, portability (`--no-guard`) and limits

On hosts with `PreToolUse` hook support (Claude Code, Codex with trusted `/hooks`,
Antigravity), the bundled hook runs before guide commands. It rejects shortened, piped or
compound guide calls, blocks premature authoring while packets are pending, permits
read/discovery tools plus safe single read-only file inspection during route selection,
and clears its session registry once `ready` or `cancelled`. If a session registry
becomes corrupted, `cancel --state FILE --reason TEXT` clears it.

On generic runtimes without `PreToolUse` hooks (OpenCode, Qwen, OpenRouter or standalone
CLI harnesses), pass `--no-guard` on `craft-guide.mjs` commands for identical receipts,
route recording and `verify.mjs` checks.

In Codex, installing a plugin does **not** trust its hooks: review this plugin's hook in
`/hooks`. The guard is a workflow check for cooperative authors, not a security sandbox.

### Live Canvas `verify.mjs`, `overview-1440.png` / `overview-390.png` and inspection tiers

`verify.mjs FILE --state STATE [--stage sketch|calibrate|full | --only tokens] [--keep-history]`
refuses an incomplete guide (accepting both full and `--mode refine` `READY` states), runs
strict token and render checks in a shared Chromium session, and saves logs, PNGs and
`summary.json` in `.craft-verification` next to the state (auto-rotating older runs for the
same stage unless `--keep-history` is passed). It validates source, PNG and strip hashes,
checks responsive widths together (default `1440,390` at heights `900,844`), emits tiered
contact sheets (**`overview-1440.png`**, **`overview-390.png`**, plus `overview-dark-*.png`
and `overview-tabs.png` when dark mode or tabs are tested), 1:1 `strips` (`frame-*-s*.png`),
`flaggedStrips`, `compositionProfile` (`whitespaceStats`, `mobile.viewportRatio`,
`sectionBackgrounds`, `images`), a compact `<= 6.5 KB` stdout summary (with full details in
`summary.json`), and `repeatCommand`. Pass `--only tokens` for a fast token + dark-token
check without PNG capture or `inspect`.

Findings are separated into three tiers:

- **`errors` & `tokenWarnings` (blocking):** objective render, layout, theme, image or
  contract/scenario failures (`status: failed`, exit 1). Achromatic `rgba(0,0,0,α)` /
  `rgba(255,255,255,α)` shadows and photographic scrims are permitted without bloating `:root`.
- **`reviews` (blocking until fixed or resolved):** objective visual/interaction defects
  (`status: needs-review`, exit 1). Verified exceptions require `--resolutions FILE` with
  matching `sourceSha256` plus explicit `selector` (element-level) and `width`.
- **`advisory` (non-blocking):** compositional and aesthetic cues (`planned-chapter-missing`,
  `svg-colors`, `card-grid-monotony`, `weak-surface-separation`, etc.) reported alongside
  PNGs without blocking `passed` or requiring `--resolutions`.

`small-target` (`< 44×44px` on `<= 768px`) follows WCAG 2.5.8 for flowing inline links;
photo-hero scrims, scoped `.on-dark` chapters and decorative `aria-hidden="true"` bleed
typography are handled cleanly without false blocks. `passed` and `clean` never replace
tiered visual inspection (`overview-1440.png`, `overview-390.png`, opening frames,
dark/tab overviews, and `flaggedStrips`).

`scripts/preview.mjs` serves a dependency-free read-only live preview board bound to
`127.0.0.1` (paired widths or `design.json` v2 with `pages`, `sections`, `notes`, and per-artboard
layout `guides`, pan/zoom, `8px` grid, High Contrast & Reduce Motion toggles, Click Inspector with
one-click "Copy for agent", live Tokens & Contrast drawer, declarative Tweaks drawer, live reload,
and `/view/<file>`). `scripts/shot.mjs` captures exact viewports; `scripts/inspect.mjs` adds
structured render findings (`--fit`, `--strict`, `--contract`, `--scenario`, `--theme`,
`--high-contrast`, `--reduced-motion`, `--mode desktop`; see
[render inspection](skills/craft-design/references/inspection.md)). `scripts/tokens.mjs` closes
the design-system loop (`import` DTCG / portable `ds-json` v1 / Style Dictionary / plain JSON,
`check --project-css --out`, `audit` WCAG AA/AAA + colorblind CVD check, `extract`, `sync`,
`export --format css|dtcg|ds-json|tailwind-v4`). `scripts/export.mjs` emits standalone Design
System Packages (`--format package` with interactive `preview.html` and optional `Cover`),
Chromium vector PDFs (`--format pdf` Fixed or Flow + `--grayscale-check`), Hi-DPI `@1x/@2x/@3x`
PNGs (`--format png`), standalone HTML bundles (`--format html-bundle`), or batch `design.json`
`exports[]` runs. `verify.mjs` also accepts `design.json` to batch-verify all artboards in one
shared Chromium session. `scripts/images.mjs` localizes licensed Wikimedia/Openverse photos and
imports/optimizes host-generated images (`images.mjs import`) into `img/` with `img/CREDITS.md`;
`scripts/brand-kit.mjs` renders a brand-kit page from `brand.json`.

Requirements: Node.js 22 or newer; a Chromium-family browser for screenshots; network
access for image search.

## Library

The bundled library is a curated, lightweight collection: 41 focused design skills and
templates (including `design-system` for multi-theme token monographs and DTCG/Tailwind v4
export), 12 craft rule files (`library/craft/`, led by `composition.md`, `anti-ai-slop.md`
covering the 5 AI calibration traps + copy/CTA hygiene, `color.md`, and typography/optics craft),
35 curated design systems (`DESIGN.md` and `tokens.css`), **11 contrasting visual
directions** (`library/directions.md`, led by `nocturnal-tactile` and `editorial-cinema`,
plus `chromatic-swiss`, `atmospheric-spatial`, `tactile-architectural`, `dark-precision`,
and publication/product worlds), and 5 device frames, indexed in `library/catalog.tsv`.
Hand-curated local sources (`library/craft/`, `library/directions.md`,
`library/skills/design-system/`) are protected in `sync.config.json` (`preservedPaths`).

Maintainers rebuild it from a source checkout:

```sh
node craft-design/scripts/sync-library.mjs <source checkout>
```

Entry-specific adaptations live in `overlays/<id>.md` and are applied on every sync.
Provenance is recorded in [library-source.json](library-source.json).

## Verification

Run `npm test` from the repository root. It checks packaging, guard/guide protocols,
library integrity, tokens, inspection and the preview server. Visual quality of generated
designs is judged per task against `overview-1440.png` and 1:1 PNGs, not by tests alone.
