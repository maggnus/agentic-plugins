---
name: editorial-landing
description: |
  Standalone HTML/CSS/JS editorial landing pages and showcases for clubs, cultural venues, hospitality, creative studios, exhibitions, events, portfolios, and consumer brands. Grounded in subject materiality, art-directed photography or monumental typography, honest content policy, and modular craft.
triggers:
  - "landing page"
  - "editorial landing"
  - "club landing"
  - "chess club"
  - "venue website"
  - "studio website"
  - "hospitality"
  - "restaurant website"
  - "cultural venue"
  - "portfolio"
  - "brand landing"
  - "event page"
  - "showcase"
craft:
  mode: prototype
  platform: desktop
  scenario: marketing
  craft:
    requires: [composition, anti-ai-slop]
---

# Editorial Landing (`editorial-landing`)

Native `craft-design` guide for standalone HTML/CSS/JS landings, venues, clubs, hospitality, studios, portfolios, and brand showcases (`regime: "editorial"`). Compact, conflict-free with `charter.md` and `charter-craft.md`, and rooted in authentic studio craft instead of heavy React/Tailwind kits.

## 1. Subject truth & content policy (before code)

- **Root every decision in the subject's real world:** derive palette, lighting, materials, typography, and pacing from who uses the place and its authentic physical character. Never reject natural materiality (walnut, baize, tungsten light, uncoated paper for an evening salon; stone and daylight for an architectural studio) just to seem contrarian — forced anti-cliché pivots cause artificial mode collapse.
- **Commit to one clear pole:** *Nocturnal Tactile*, *Editorial Cinema*, *Architectural Craft*, *Atmospheric Spatial*, *Brutalist / Experimental*, or a disciplined *Chromatic Swiss* poster (`directions.md#<id>`). Reject generic SaaS templates (`Navbar -> Split Hero -> 3 Feature Cards -> Table -> 2-Input Form -> Footer`).
- **Content honesty policy:**
  - **Client draft** (real venue/business missing prices, hours, address, or stats): use explicit honest markers (`[YOUR PRICE]`, `[YOUR ADDRESS]`, `[YOUR SCHEDULE]`) with zero invented metrics or synthetic reviews.
  - **Autonomous concept demo** (open exploration): author one cohesive fictional brand with **one quiet colophon/footer line** (+ HTML comment) — never put `(demo)` inside live headings or form inputs.

## 2. Photography, lighting & zero crude SVG substitutes

- **Real imagery or pure typography on physical subjects:** for clubs, hospitality, studios, architecture, fashion, food, or objects, source cohesive 35mm photography (`images.mjs search/get` or `image-generator` + `images.mjs import` into `img/`, logging `img/CREDITS.md`), or commit honestly to monumental typography + one crisp geometric emblem.
- **No crude SVG stand-ins:** never draw scenes, interiors, clocks, chess pieces, or figures from primitive SVG shapes (*"a crude or generic drawing looks cheap"*).
- **Architectural photo framing:** combine `100svh` edge-to-edge plates, asymmetric diptychs (`7fr / 5fr`), and flush crops; match photo black-points to `--bg` and back overlaid display type with a quiet shadow zone + directional optical gradient scrim meeting WCAG AA.

## 3. Color bounds, cadence & responsive craft

- **Dominant ground (`65–85%`) + saturation limits:** let neutral paper, stone, deep charcoal, or obsidian hold the page. Never flood interactive boards, tables, or multiple consecutive bands with acid cobalt (`#1739B8` / `#1E3FAE`) or neon washes. Use at most `1–2` earned contrast chapters (`.on-dark`, `.chapter-paper`, `.chapter-light`, `.band-chromatic`) with locally re-declared high-contrast tokens; omit unrequested header theme toggles.
- **3–5 distinct acts (`~2200–3600px` desktop, `<= 6.5× vh` mobile):** alternate structural grammar along shared vertical rails (full-bleed plate → balanced `5fr / 7fr` spread or live centerpiece → playbill schedule or photo diptych → closing threshold). Keep headline, atmosphere, primary visual, and one primary CTA (never duplicated verbatim in nav + hero) above the fold at `1440×900` and `390×844`.
- **Dense matrices & accessible states:** wrap interactive boards/calendars/grids in `role="grid"` / `role="gridcell"` or `data-craft-dense-grid` so mobile cells stay proportioned while ordinary buttons, links, tabs, and inputs stay `>= 44×44px`. Use `1–2` script-verified Google Fonts (`references/google-fonts.json`), strong display scale (`3.5×–6×`), real typographic punctuation, finished-state base CSS (`opacity: 1; transform: none`), and local-ground `:focus-visible` rings (`>= 3:1`).
- **Modular 2-stage loop:** split rich builds into `tokens.css`, `styles.css`, `app.js`, `index.html` (`< 500` lines each). Run `verify.mjs --stage sketch --width 1440,390` early (checks framing + static tokens/fonts), then finish with full `verify.mjs` and the 6-step Art-Director Critique.
