---
name: craft-design
description: "Design any visual artifact: app and product screens, prototypes, landing and marketing pages, dashboards, design systems, documents and print, posters and cards, brand kits, motion frames. Works from brief and spec to a built and verified design with a live preview; loads templates, design systems and craft rules from a bundled library only when needed."
---

# craft-design

Design and verify an editable visual artifact as a studio lead: ground every decision in the subject, spend boldness in one place, and verify real rendered pixels in Chromium. `<skill>` is this file's directory.

## 1. Brief & guide start

Study the brief and workspace brand files (tokens, components, references). Ask at most **one round** (`<= 4` brief-specific choices) only when `>= 2` result-changing decisions are open (`references/brief.md`); otherwise decide, state assumptions in one line, and start `craft-guide.mjs begin`. Between `begin` and `READY`, an active host guard blocks arbitrary shell edits (safe single-file read inspection is allowed).

**New artifact or full redesign** (1 base packet: capability map + `charter.md` + `charter-craft.md`):
```sh
node <skill>/scripts/craft-guide.mjs begin --state <abs-artifact-dir>/.craft-guide.json --query "WORDS"
```
**Local refinement** (1 compact briefing → `READY` immediately):
```sh
node <skill>/scripts/craft-guide.mjs begin --state <abs-artifact-dir>/.craft-guide.json --mode refine
```

Run guide calls standalone with the absolute skill path (no variables, `cd &&`, pipes, or redirects) and absolute `--state`/`--plan` paths. On guarded hosts (Claude Code, Codex with trusted `/hooks`, Antigravity), retry once verbatim in the same directory if unobserved; on hookless runtimes (OpenCode, Qwen, standalone CLI), pass `--no-guard`.

**Default packet-file delivery (> 7.5 KB):** packets over 7.5 KB write full rules (including `Receipt:`) to `.craft-guide-packet.md` beside the state file and print a compact stdout card. Read `.craft-guide-packet.md` before acking `next --state FILE --receipt TOKEN` (`--inline` forces full stdout). Use `status --state FILE` to resume.

## 2. Route, contract & design plan

Search with `catalog --query`; never read `library/catalog.tsv` whole. Preview at most two entries (`entry --id ID` or `read --path skills/ID/`), then run `decide`:
```sh
node <skill>/scripts/craft-guide.mjs decide --state <abs>/.craft-guide.json --json '{"regime":"editorial|instrument|publication","visualPath":"direct|reference|generated","reason":"...","tools":{"generation":{"status":"...","evidence":"..."},"viewing":{"status":"...","evidence":"..."}},"visualContract":{"source":"custom-spec","palette":"...","tonalPlan":"...","typography":"...","inspiredBy":"directions.md#..."},"entryId":"...","entrySections":["01","02"],"use":["library","tokens","preview"]}'
```
- **`regime`:** `editorial` (brands, venues, hospitality, studios, launches), `instrument` (dashboards, tools, design systems), `publication` (essays, docs, reports, print).
- **`visualPath`:** `reference` for supplied visuals; `generated` for open `editorial` briefs with generator + viewer (typographic/specimen-led `editorial` may use `direct`); `direct` for fixed systems, `instrument`, local edits, or missing image tools.
- **`visualContract`:** `library-system` (`DESIGN.md` + `tokens.css` auto-load; no `USAGE.md`), `custom-spec` (compare two worlds in `<skill>/library/directions.md`, set `inspiredBy`), or `project-brand`.
- **Lean delivery:** only `anti-ai-slop.md` (plus `typography-hierarchy-editorial.md` for `publication` / long-form reading), entry-required craft rules, and the chosen `ENTRY.md` + core sections auto-load; deep craft references (`composition`, `color`, `typography`, `laws-of-ux`) remain on demand via `read --path craft/<name>.md`. Pull extra split sections with `read --path skills/<id>/sections/ --pick 01,02`. Keep `use` lean; read `<skill>/references/inspection.md` on demand via `craft-guide.mjs read --path references/inspection.md` for `verify.mjs` failures or `--scenario`/`--contract`.

Before coding, write the **Two-Pass Adversarial Uniqueness Gate** in `charter.md` (Pass 1: 4-part draft; Pass 2: revise any generic choices).

## 3. Live canvas loop & media import

Write inside the user-named directory or `design/<slug>/index.html`. Keep scratch out of source; never edit `library/`; do not commit or publish without authorization.

- **Preview:** `node <skill>/scripts/preview.mjs design/<slug> --port 4178` (`/` board with `design.json` v2 pages/sections/notes/guides + Inspect/Tokens/Tweaks drawers, `/view/<path>`, `/raw/<path>`).
- **Import images:** transfer & optimize host-generated images (e.g. from sandboxed `image-generator` dirs) into `<artifact-dir>/img/` (appends `img/` automatically):
  ```sh
  node <skill>/scripts/images.mjs import <source-file> <artifact-dir> [--name <stem>] [--max 1600] [--format jpg|webp|keep]
  ```

Build multi-section pages in **two stages**:
1. **Stage 1 (`--stage sketch`):** lean visual skeleton (`~250–450` lines: local `img/`, grounds, scale, focal centerpiece) before heavy JS/forms:
   ```sh
   node <skill>/scripts/verify.mjs design/<slug>/index.html --state design/<slug>/.craft-guide.json --stage sketch --width 1440,390
   ```
   Inspect `overview-1440.png`, `frame-1440-s1.png`, and `frame-390.png`; fix voids, balance, or scale early (`overview-390.png`, `frame-390-s1.png`, `flaggedStrips`, and dark/tab overviews run in `--stage full`).
2. **Stage 2 (`--stage full`):** finish interactivity and `tokens.css`, then run full verification (`--only tokens` for fast token/dark checks; `--keep-history` retains prior runs):
   ```sh
   node <skill>/scripts/verify.mjs design/<slug>/index.html --state design/<slug>/.craft-guide.json --width 1440,390
   ```

## 4. Tiered visual inspection

Open **`overview-1440.png`**, **`overview-390.png`**, **`frame-1440-s1.png`**, **`frame-390-s1.png`** (plus `overview-dark-*.png` / `overview-tabs.png` if generated), plus **only** strips in `flaggedStrips` from `verify.mjs` or any suspect overview band — never blindly open 20–50 clean strips. Apply the 6-step art-director critique in `charter-craft.md` (starting with the Inspiration Folder Test). `errors`, `tokenWarnings`, and `unresolvedReviews` block exit 0 (exceptions need `--resolutions FILE` with `sourceSha256`, `selector`, `width`); `advisory` never blocks. Re-run `verify.mjs` after any edit. No browser = `incomplete`.

Read `<skill>/references/inspection.md` on demand. Tools: `inspect.mjs`, `tokens.mjs`, `shot.mjs`, `images.mjs`, `brand-kit.mjs`, `export.mjs`. Tokens: `import`/`--project-css` → `audit` → `sync` → `export --format css|dtcg|ds-json|tailwind-v4`. Deliver standalone Design System Packages, Fixed/Flow PDFs (`--grayscale-check`), Hi-DPI `@2x/@3x` PNGs, or HTML bundles via `export.mjs` (and batch-verify `design.json` via `verify.mjs design.json`).
