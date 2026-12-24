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

**Default packet-file delivery (> 14 KB):** oversized packets write full rules (including `Receipt:`) to `.craft-guide-packet.md` beside the state file and print a compact card. Read `.craft-guide-packet.md`, then run the **2-call start** (`decide --state FILE --ack-base <receipt> --json ...` — single-page detail `<= 28 KB` goes inline to `READY`; `> 28 KB` or `--packet-file` writes `.craft-guide-packet.md` and still reaches `READY`) or step via `next --state FILE --receipt TOKEN` (`--inline` forces full stdout). Use `status --state FILE` to resume.

## 2. Route, contract & design plan

Search with `catalog --query`; never read `library/catalog.tsv` whole. Preview at most two entries (`entry --id ID` supports both skills and directions, or `read --path skills/ID/`), then run `decide`:
```sh
node <skill>/scripts/craft-guide.mjs decide --state <abs>/.craft-guide.json --ack-base <receipt> --json '{"regime":"editorial|instrument|publication","visualPath":"generated|reference|direct","reason":"...","tools":{"generation":{"status":"...","evidence":"..."},"viewing":{"status":"...","evidence":"..."}},"visualContract":{"source":"custom-spec","palette":"...","tonalPlan":"...","typography":"...","inspiredBy":"directions.md#..."},"entryId":"editorial-landing","use":["library","tokens","preview"]}'
```
- **`regime`:** `editorial` (brands, venues, clubs, studios, launches — `tokens.mjs` keeps broken refs/fonts blocking; decorative CSS/shadows/gradients stay `advisory`), `instrument` (dashboards, tools, design systems — strict tokens), `publication` (essays, docs, reports, print).
- **`visualPath`:** `reference` for supplied assets; `generated` for art-directed imagery (with generator + viewer); `direct` for monumental type, bespoke SVG, live interactive stages, fixed systems, `instrument`, or local edits.
- **`visualContract`:** `library-system` (`DESIGN.md` + `tokens.css`), `custom-spec` (subject-grounded palette/type/geometry; `directions.md#<id>` optional), or `project-brand`.
- **Lean delivery:** `anti-ai-slop.md` + `composition.md` (`editorial`) or `typography-hierarchy-editorial.md` (`publication`), entry craft rules, and `ENTRY.md` pack into 1 detail packet (`64 KB` page; `<= 28 KB` inline on `decide --ack-base`, `<= 14 KB` on classic `decide`). Extra craft docs (`color`, `typography`, `laws-of-ux`), split sections (`read --path skills/<id>/sections/ --pick 01,02`), and `<skill>/references/inspection.md` load on demand.

Before coding, write the **Two-Pass Design Plan** in `charter.md` (Pass 1: brief-specific plan + content policy; Pass 2: subject truth, anti-AI-slop, rejected skeletons).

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
