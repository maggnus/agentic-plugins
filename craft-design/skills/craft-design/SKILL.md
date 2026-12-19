---
name: craft-design
description: "Design any visual artifact: app and product screens, prototypes, landing and marketing pages, dashboards, design systems, documents and print, posters and cards, brand kits, motion frames. Works from brief and spec to a built and verified design with a live preview; loads templates, design systems and craft rules from a bundled library only when needed."
---

# craft-design

Design and verify an editable visual artifact as a studio lead: ground every decision in the subject, invest real atmosphere and craft depth, and verify rendered pixels in Chromium. `<skill>` is this file's directory.

## 1. Brief & guide start

Study the brief and workspace brand files (tokens, components, references). On **interactive** open briefs with no aesthetic direction, audience, or brand, prefer asking **one crisp round** (`<= 4` orthogonal aesthetic worlds, `references/brief.md`) OR sketching **2–3 orthogonal low-fi directions** (`directions.html` / `design.json`) before full build so the result never collapses into a single generic cliché; commit directly in one shot when autonomous or when the brief already specifies audience, brand, or mood, stating your angle in one line before `craft-guide.mjs begin`. Between `begin` and `READY`, an active host guard blocks arbitrary shell edits (safe single-file read inspection is allowed).

**New artifact or full redesign** (1 lean base packet: capability map + `charter.md` + `charter-craft.md`):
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
- **`regime`:** `editorial` (brands, venues, clubs, studios, launches — `tokens.mjs` keeps broken refs/fonts blocking while decorative CSS, shadows, gradients, and display sizes stay non-blocking `advisory`), `instrument` (dashboards, tools, design systems — strict token binding), `publication` (essays, docs, reports, print).
- **`visualPath`:** `reference` for supplied assets; `generated` when bespoke art-directed photography or editorial illustration elevates the world (with generator + viewer); `direct` for monumental typography, bespoke vector/SVG art, live interactive centerpieces, fixed systems, `instrument`, or local edits.
- **`visualContract`:** `library-system` (`DESIGN.md` + `tokens.css` auto-load; no `USAGE.md`), `custom-spec` (derive colors, type, and spatial geometry freshly from the brief; `directions.md#<id>` optional for compositional geometry), or `project-brand`.
- **Lean delivery:** `anti-ai-slop.md` + `composition.md` (on `editorial`) or `typography-hierarchy-editorial.md` (on `publication`), entry-required craft rules, and the chosen `ENTRY.md` + core sections auto-load; extra craft docs (`color`, `typography`, `laws-of-ux`) remain on demand via `read --path craft/<name>.md`. Pull extra split sections with `read --path skills/<id>/sections/ --pick 01,02`. Read `<skill>/references/inspection.md` on demand for `verify.mjs` failures or `--scenario`/`--contract`.

Before coding, write the **Two-Pass Design Plan** in `charter.md` (Pass 1: brief-specific plan; Pass 2: anti-default + rejected-skeleton review).

## 3. Modular live canvas loop & media import

Write inside the user-named directory or `design/<slug>/`. **For rich multi-section artifacts, prefer modular sibling files** (`tokens.css`, `styles.css`, `assets/*.svg`, `app.js`, `index.html`, each `< 500` lines so host `read_file` caps and single-turn output compression never degrade CSS or SVG craft); `verify.mjs`, `tokens.mjs`, and `preview.mjs` handle local linked CSS/JS automatically. Keep scratch out of source; never edit `library/`; do not commit or publish without authorization.

- **Preview:** `node <skill>/scripts/preview.mjs design/<slug> --port 4178` (`/` board with `design.json` v2 pages/sections/notes/guides + Inspect/Tokens/Tweaks drawers, `/view/<path>`, `/raw/<path>`).
- **Import images:** transfer & optimize host-generated images (e.g. from sandboxed `image-generator` dirs) into `<artifact-dir>/img/` (appends `img/` automatically):
  ```sh
  node <skill>/scripts/images.mjs import <source-file> <artifact-dir> [--name <stem>] [--max 1600] [--format jpg|webp|keep]
  ```

Build multi-section pages in **two stages**:
1. **Stage 1 (`--stage sketch`):** craft `tokens.css` + `styles.css` + `index.html` with full opening composition, local `img/` or bespoke `assets/*.svg`, atmosphere, typography scale, and band rhythm before heavy JS:
   ```sh
   node <skill>/scripts/verify.mjs design/<slug>/index.html --state design/<slug>/.craft-guide.json --stage sketch --width 1440,390
   ```
   Inspect `overview-1440.png`, `frame-1440-s1.png`, and `frame-390.png`; fix composition, visual depth, mobile above-the-fold framing, or scale early.
2. **Stage 2 (`--stage full`):** enrich remaining sections, wire real interactivity (`app.js`), and polish every surface, then run full verification (`--only tokens` for fast token checks; `--keep-history` retains prior runs):
   ```sh
   node <skill>/scripts/verify.mjs design/<slug>/index.html --state design/<slug>/.craft-guide.json --width 1440,390
   ```

## 4. Tiered visual inspection & export

Open **`overview-1440.png`**, **`overview-390.png`**, **`frame-1440-s1.png`**, **`frame-390-s1.png`** (plus state overviews if generated), plus **only** strips in `flaggedStrips` or any suspect overview band — never blindly open 20–50 clean strips. Apply the **6-step art-director critique** in `charter-craft.md` (passing `verify.mjs` with 0 warnings is only the technical floor — recut boldly if the page reads as a flat wireframe). `errors`, blocking `tokenWarnings`, and `unresolvedReviews` block exit 0 (exceptions need `--resolutions FILE` with `sourceSha256`, `selector`, `width`); `advisory` (including `advisorySummary`) never blocks. Re-run `verify.mjs` after any edit. No browser = `incomplete`.

Read `<skill>/references/inspection.md` on demand. Tools: `inspect.mjs`, `tokens.mjs`, `shot.mjs`, `images.mjs`, `brand-kit.mjs`, `export.mjs`. Tokens: `import`/`--project-css` → `audit` → `sync` → `export --format css|dtcg|ds-json|tailwind-v4`. Deliver standalone Design System Packages, Fixed/Flow PDFs (`--grayscale-check`), Hi-DPI `@2x/@3x` PNGs, or HTML bundles (`--format html-bundle [--inline]`) via `export.mjs` (and batch-verify `design.json` via `verify.mjs design.json`).
