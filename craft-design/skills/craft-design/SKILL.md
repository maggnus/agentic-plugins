---
name: craft-design
description: "Design any visual artifact: app and product screens, prototypes, landing and marketing pages, dashboards, design systems, documents and print, posters and cards, brand kits, motion frames. Works from brief and spec to a built and verified design with a live preview; loads templates, design systems and craft rules from a bundled library only when needed."
---

# craft-design

Design and verify an editable visual artifact. Follow the user's scope and real
brand/component sources. `<skill>` is the directory containing this file.

## Before authoring

Study the brief and workspace/brand files (tokens, components, references),
then start `craft-guide.mjs begin`. Between `begin` and `READY`, an active host
guard blocks arbitrary shell commands (safe single read-only file inspection is
permitted during route selection).

**New artifact or full redesign** (1 compact base packet, <= 36 KB: capability map + `charter.md` + `charter-craft.md`):

```sh
node <skill>/scripts/craft-guide.mjs begin --state <absolute-artifact-directory>/.craft-guide.json --query "WORDS"
```

**Local refinement of an existing artifact** (1 compact briefing → `READY` immediately):

```sh
node <skill>/scripts/craft-guide.mjs begin --state <absolute-artifact-directory>/.craft-guide.json --mode refine
```

Run guide calls as one standalone literal command with the absolute skill path
(no path variable, `cd &&`, wrapper, pipe or redirection) and absolute `--state`
/ `--plan` paths.

- **Guarded hosts** (Claude Code, Codex with trusted `/hooks`, Antigravity): run
  the plain command; if unobserved, retry the printed literal command once in
  the same directory.
- **Generic runtimes without hooks** (OpenCode, Qwen, OpenRouter, standalone CLI):
  pass `--no-guard` on `craft-guide.mjs` commands—identical receipts and checks.

For full mode, ack each base packet via `next --state FILE --receipt TOKEN`
(>= 4500 output tokens/packet; full text also saved to `.craft-guide-packet.md`
beside state) until `BASE COMPLETE`. Preview at most two candidates via
`entry --id ID --page N` or `read --path skills/ID/`, then submit the route:

```sh
node <skill>/scripts/craft-guide.mjs decide --state <abs>/.craft-guide.json --json '{"regime":"editorial|instrument|publication","visualPath":"direct|reference|generated","reason":"...","tools":{"generation":{"status":"...","evidence":"..."},"viewing":{"status":"...","evidence":"..."}},"visualContract":{"source":"custom-spec","palette":"...","tonalPlan":"...","typography":"...","inspiredBy":"directions.md#..."},"entryId":"...","entrySections":["01","02"],"use":["library","tokens","preview"]}'
```

- **`regime`:** `editorial` (brand, hospitality, culture, flagship products),
  `instrument` (dashboards, SaaS tools, consoles, design systems), or
  `publication` (essays, reports, print).
- **`visualPath`:** `generated` by default for open `editorial` briefs when
  generation + image viewing exist; `reference` for supplied references; `direct`
  for fixed systems, local edits or missing image tools.
- **`visualContract`:** `{"source":"library-system","systemId":"...","adaptation":"..."}`,
  `{"source":"custom-spec","palette":"...","tonalPlan":"...","typography":"...","inspiredBy":"directions.md#..."}`,
  or `{"source":"project-brand","brandSource":"..."}`.
- **`entrySections`** (optional): preload selected `sections/` for split skills,
  or fetch selectively via `read --path skills/<id>/sections/ --pick 01,02`.
- **`use: [...]`** packs selected references, `ENTRY.md`, `craft` files, plus
  conditional `visual-concepts.md` and `conventions.md` into `<= 36 KB`
  packets. Keep `use` lean: read `references/inspection.md` on demand via
  `craft-guide.mjs read --path references/inspection.md` on `verify.mjs`
  failures or `--scenario`/`--contract`. Use `status --state FILE` to resume.

## Find and reuse

1. Search via `catalog --query`; never read `library/catalog.tsv` whole. Preview
   at most two entries; skip entries only when none match.
2. `READY` delivers `ENTRY.md`, auto-selected core sections (split skills),
   catalog `craft` files, plus conditional `visual-concepts.md` and
   `conventions.md` after `decide`. Fetch extra sections with
   `read --path skills/<id>/sections/ --pick 01,02`. Reuse mechanics; the brief
   and contract own aesthetics. In entries, `SKILL.md` means `ENTRY.md`.
3. Core `craft` files arrive automatically (`composition`, `typography`,
   `typography-hierarchy`, `color`, `anti-ai-slop`, plus
   `typography-hierarchy-editorial` for landing/editorial). Read
   `form-validation` for forms; ignore missing frontmatter slugs.
4. Bind one `visualContract` in `decide`. For `library-system`, `DESIGN.md` and
   `tokens.css` load automatically (do not expect `USAGE.md`). For original
   specs, compare two contrasting worlds across the 11 worlds in
   `<skill>/library/directions.md` (`inspiredBy`) and lock the bolder one.

## Live canvas loop: sketch, craft, verify

Use the user-named directory, otherwise `design/<slug>/index.html`. Keep scratch
files out of source, never edit bundled `library/` files, and do not stage,
commit or publish without authorization.

Preview only the artifact directory:

```sh
node <skill>/scripts/preview.mjs design/<slug> --port 4178
```

`/` opens a read-only multi-frame board (paired widths or `design.json`,
pan/zoom, `8px` grid, live reload); `/view/<path>` shows one file; `/raw/<path>`
serves raw HTML.

Build multi-section pages in **two canvas stages**—never write a blind monolith:

1. **Stage 1 — Canvas Sketch (`--stage sketch`):** before heavy JS or full forms,
   build a lean visual skeleton of all acts (`~300–500` lines: generated photo
   series in `img/`, real color bands/tonal breaks, scale, proportions, primary
   visual focal object) and run:

   ```sh
   node <skill>/scripts/verify.mjs design/<slug>/index.html --state design/<slug>/.craft-guide.json --stage sketch --width 1440,390
   ```

   Inspect **`overview-1440.png`** (full-page contact sheet) and
   `frame-1440-s1.png` immediately. Recut dead voids, one-legged headers, timid
   scale and monotony while the code is still small.

2. **Stage 2 — Full Craft & Verify (`--stage full`):** once `overview-1440.png`
   genuinely lands, add domain interactivity, polish `tokens.css` (DTCG /
   Tailwind v4 ready) and verify fully:

   ```sh
   node <skill>/scripts/verify.mjs design/<slug>/index.html --state design/<slug>/.craft-guide.json --width 1440,390
   ```

Check responsive widths together (default heights `900` desktop, `844` phone;
`--height`, `--fit`, `--mode desktop`). `verify.mjs` writes `.craft-verification`
next to state (auto-rotating older runs per stage; `--keep-history` keeps them),
emits `overview-1440.png` + `overview-390.png`, 1:1 `strips` (`frame-*-s*.png`),
dark/tab captures, `compositionProfile` (`mobile.viewportRatio`), grouped `stdout`
(full log in `summary.json`) and `repeatCommand`; `--only tokens` runs fast
token/dark checks without PNGs.

- **Blocking vs. advisory:** `errors`, `tokenWarnings` and `unresolvedReviews`
  (`needs-review`) fail with exit 1; non-blocking `advisory` cues
  (`planned-chapter-missing`, `svg-colors`) never block `passed` or need
  `--resolutions`.
- **Resolutions:** fix confirmed defects; verified exceptions need
  `--resolutions FILE` with matching `sourceSha256`, `selector` and `width`.
- **Critique:** view `overview-1440.png`, **EVERY** final PNG and
  `compositionProfile` through the 5 binary kill tests in `charter.md`. Any edit
  after final PNGs requires fresh verification. No browser = `incomplete`.

Read `<skill>/references/inspection.md` on demand for `verify.mjs` failures or
`--contract`/`--scenario`. Tools: `inspect.mjs`, `tokens.mjs`, `shot.mjs`,
`images.mjs`, `brand-kit.mjs`. Closed-loop tokens: `import`/`--project-css` →
`sync` → `export --format css|dtcg|tailwind-v4`.
