---
name: craft-design
description: "Design any visual artifact: app and product screens, prototypes, landing and marketing pages, dashboards, design systems, documents and print, posters and cards, brand kits, motion frames. Works from brief and spec to a built and verified design with a live preview; loads templates, design systems and craft rules from a bundled library only when needed."
---

# craft-design

Design and verify an editable visual artifact. Follow the user's scope and real
brand/component sources. `<skill>` is the directory containing this file.

## Before authoring

First study the user's brief and existing project/brand files in the workspace
(tokens, components, attached references), then start `craft-guide.mjs begin`:
between `begin` and `READY`, an active host guard blocks arbitrary shell
commands (safe single read-only file inspection is still permitted during route
selection).

**New artifact or full redesign** (2 compact base packets, <= 24 KB each):

```sh
node <skill>/scripts/craft-guide.mjs begin --state <absolute-artifact-directory>/.craft-guide.json --query "WORDS"
```

**Local refinement of an existing artifact** (1 compact verification briefing,
reaches `READY` immediately without replaying the full charter):

```sh
node <skill>/scripts/craft-guide.mjs begin --state <absolute-artifact-directory>/.craft-guide.json --mode refine
```

Run guide calls as one standalone literal command with the actual absolute skill
path (no path variable, `cd &&`, wrapper, pipe or redirection) and absolute
`--state` / `--plan` paths.

- **Hosts with bundled `PreToolUse` hooks** (Claude Code, Codex with trusted
  `/hooks`, Antigravity): run the plain command above; if a call fails as
  unobserved, retry the printed literal command once in the same directory.
- **Generic runtimes without `PreToolUse` hooks** (OpenCode, Qwen, OpenRouter,
  standalone CLI agents): pass `--no-guard` as a first-class portable mode on
  `craft-guide.mjs` commands—the full curriculum, receipts, route recording and
  `verify.mjs` checks still run identically.

For full mode, acknowledge each base packet with the printed `next --state FILE
--receipt TOKEN` command (retain at least 4500 output tokens per packet) until
`BASE COMPLETE`. At `BASE COMPLETE`, preview at most two candidates with
`entry --id ID --page N` or `read --path skills/ID/`, then submit the route:

```sh
node <skill>/scripts/craft-guide.mjs decide --state <abs>/.craft-guide.json --json '{"visualPath":"direct","reason":"...","tools":{"generation":{"status":"...","evidence":"..."},"viewing":{"status":"...","evidence":"..."}},"visualContract":{"source":"library-system","systemId":"...","adaptation":"..."},"entryId":"...","use":["library","tokens","inspection","preview"]}'
```

`visualContract` modes: `{"source":"library-system","systemId":"...","adaptation":"..."}`,
`{"source":"custom-spec","palette":"...","tonalPlan":"...","typography":"...","inspiredBy":"directions.md#..."}`,
or `{"source":"project-brand","brandSource":"..."}`.

Compact `use: [...]` (or full `capabilities`) compiles selected references, the
chosen `ENTRY.md` and its `craft` files into 24 KB packets. Single-packet
details return `READY` immediately; larger routes finish via `next`. Use
`status --state FILE` to repeat an interrupted packet or resume after context
compression.

## Find and reuse

Every new artifact selects a catalog entry, craft rules and one visual contract:

1. Search with `catalog --query`; never read `library/catalog.tsv` whole.
   Preview at most two candidates with `entry` and pick the fitting
   mode/platform. Skip entries only when no row matches; record the searches.
2. `READY` delivers the chosen `ENTRY.md` and its catalog `craft` files (plus
   `<skill>/references/conventions.md` when `library` is selected). Read
   entry-specific `sections/`, checklists or templates yourself via
   `read --path` (or a file-read tool after `READY`). Reuse working template
   code; the brief decides sections and behavior. Read files over 30 KB by
   ranges; copy large templates before targeted edits. In entries, `SKILL.md`
   means `ENTRY.md`.
3. Core `craft` files from `<skill>/library/craft/` arrive automatically
   (`composition`, `typography`, `typography-hierarchy`, `color`,
   `anti-ai-slop`, plus `typography-hierarchy-editorial` for landing/editorial
   entries). Read `form-validation` for forms; ignore missing frontmatter slugs.
4. Bind one `visualContract` in `decide`—it overrides template aesthetics. For
   `library-system`, the guide automatically delivers `DESIGN.md` and
   `tokens.css` (and `USAGE.md` only if present; do not expect `USAGE.md`).
   For original specs, sketch two contrasting concepts across the 9 worlds in
   `<skill>/library/directions.md` (`inspiredBy`) and lock the stronger one.

## Build, preview and verify

Use the user-named directory, otherwise `design/<slug>/index.html`. Keep scratch
files out of product source, never edit bundled `library/` files, and do not
stage, commit or publish without authorization.

Serve only the intended artifact directory:

```sh
node <skill>/scripts/preview.mjs design/<slug> --port 4178
```

Use the printed URL. `/` opens a read-only multi-frame preview board (paired
widths or optional `design.json`, pan/zoom, `8px` grid, live reload),
`/view/<path>` shows a single file, and `/raw/<path>` serves the raw document.

For multi-section pages, build the first screen and calibrate early with
`--stage calibrate` (`1440×900` and `390×844` 1:1 without `--full`), then build
remaining sections and run full verification:

```sh
node <skill>/scripts/verify.mjs design/<slug>/index.html --state design/<slug>/.craft-guide.json --width 1440,390
```

Check responsive widths together (default heights `900` desktop, `844` phone).
Add `--height` for another height, `--fit` only for no-scroll frames, and
`--mode desktop` for narrow fixed artboards. `verify.mjs` owns output paths in
`.craft-verification` next to the state and returns current counts, source-bound
PNGs, 1:1 viewport `strips` (`frame-*-s*.png`) for long pages, dark/tab state
captures, diagnostics and a `repeatCommand`.

- **Blocking vs. advisory:** `errors`, `tokenWarnings` and `unresolvedReviews`
  (`status: needs-review`) fail with exit 1; non-blocking `advisory` cues do not
  block `passed` and need no `--resolutions`.
- **Resolutions:** repair confirmed defects and repeat; for verified review
  exceptions, pass `--resolutions FILE` with matching `sourceSha256` and
  explicit `selector` (for element-level findings) and `width` (no bulk waivers).
- **Evidence:** read `summary.json` if `remainingDiagnostics > 0`. Never weaken
  checks or hide required content to pass. Keep `.craft-verification` alongside
  the deliverable, then view **EVERY** final PNG (all widths, all 1:1 `strips`
  `frame-*-s*.png`, `frame-dark-*.png`, `state-tab-*.png`) for both QA defects
  and art-director critique (1-second & logo-off tests, centerpiece). Any edit
  after the final PNG requires fresh verification.
- **Limits:** no browser means `incomplete`, never a pass; a technical pass does
  not prove taste, facts or complete accessibility.

Use `inspect.mjs` / `tokens.mjs` for focused diagnosis, `inspection.md` for
`--contract`/`--scenario`, `shot.mjs` for raw captures, and `images.mjs` for
licensed photos + credits.

Closed-loop design-system workflow: ingest token JSON (`tokens.mjs import`) or
link repository stylesheets (`--project-css`), synchronize themes across screens
(`tokens.mjs sync`, `brand-kit.mjs`, `preview.mjs`), and export verified themes
to production (`tokens.mjs export <src> --format css|dtcg|tailwind-v4 [--out FILE] [--project-css]`).
