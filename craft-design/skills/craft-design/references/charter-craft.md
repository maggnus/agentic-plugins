# Design charter, part 2: craft

Operational craft rules, technical contract and conduct (`charter.md` is part 1). Detailed scales, tracking tables and domain checklists live in `library/craft/`.

## Design craft

### Avoid the generic "AI gloss"

- purple/blue "trust" gradient washes or gradients on every layer;
- emoji as functional icons (use crisp monoline SVG or real glyphs);
- rounded cards with a colored left-border callout bar;
- hover states that grey out or lighten text toward `--muted`;
- hand-drawn SVG people or generic scenes, or guessed imitations of known icons/components (a labeled placeholder beats a wrong copy);
- icons beside every heading, vanity metrics or interchangeable filler copy ("for your perfect day");
- default warm-beige + terracotta cliché (`#F4F1EA + #A8421E + #1A1814`) unless requested by the brand: derive a fresh domain palette;
- generic `Inter`, `Roboto`, `Arial` or `Fraunces` as `--font-display` (fine for body) unless explicitly required by the visual contract;
- designer/presenter control panels or drawn OS chrome (status bar, clock/battery, drawn keyboard, fake browser bar) inside a product screen—keep safe-area insets as empty padding; device frames are removable presentation (`platforms.md`).

Add no sections or features beyond what the brief and chosen entry imply.

### Quality bar

Target finished, shippable work in any style. Principles below guide judgment; figures are starting points, not a house template.

- **Visual world & signature centerpiece (`library/craft/composition.md`).** Anchor every artifact in a distinct visual world that passes both the **1-second focal test** and the **logo-off test**, anchored by at least one authentic **signature centerpiece** (interactive instrument/configurator, orthogonal blueprint/schematic, live Tufte data visual, monumental typographic plate, or art-directed subject frame) that could never belong to a rival product. *Restraint is precision in execution, never timidity in concept.*
- **Specific content.** Every block states concrete facts about this subject (what, when, how much, for whom). Rewrite any line that fits a competitor. Lists carry real attributes; every main section supports a visitor decision—cut or merge mood-only sections and grow the visual idea out of the facts.
- **It works (interactive & screen artifacts).** Build a working prototype, not a static picture: tabs switch panels, toggles/steppers update state, forms validate with inline errors and honest success states, unavailable options behave disabled, derived totals/open-now states update in plain JS. No dead buttons or `href="#"` primary actions. (Not applicable to static print, posters, invoices, resumes or static diagrams.)
- **Typographic voice.** Pair a display face with character for the subject against a quiet body face; let scale and spacing carry hierarchy rather than boxes and shadows. On landing pages and posters, treat the first screen like a poster: one short focal line or dominant subject visual at strong display scale (typically `3–6×` body size, or a full-width masthead where appropriate), followed by facts and actions in body size and a clear step down to section titles.
- **Form follows content.** Turn assortments into dense rows, menus into switchable lists, visits into booking/route controls; prefer ruled lists and tables over repetitive card grids, reserving cards for genuinely distinct objects. Vary section structure, density and tone for rhythm.
- **Intrinsic responsiveness.** Use `repeat(auto-fit, minmax(min(100%, Npx), 1fr))`, `flex-wrap` and `clamp()` so `390` and `1440` work with minimal media queries; use `gap` on flex/grid parents rather than child margins; apply `text-wrap: balance` on headings and `pretty` on paragraphs. At `<= 768px`, stack in reading order, reflow wide data tables into stacked cards/rows instead of clipped horizontal scroll boxes, expand side-by-side actions to full width (compact pairs like Cancel/Save may share a row), and keep the mobile header to one compact row.
- **Grid proportions & Gestalt proximity.** Align blocks to shared vertical axes, vary column proportions across consecutive bands, keep `label→value < sibling gap < container padding < section rhythm`, and match corner radii to the genre (including crisp `0px` for editorial/print discipline).
- **SVG & data micro-detail (Berlyne / Tufte) — no defensive simplification.** Never strip annotated diagrams, architectural plans or rich charts down to empty cards or bare numbers just to ease automated checks. Technical visuals need layered hierarchy (subtle grids, primary lines with `<pattern>` hatching where useful, thin leader lines, crisp labels in clean margins, opaque `<rect>` pills or `paint-order: stroke` halos). Data charts follow Tufte: hairline gridlines, tolerance/target bands where relevant, filled data encoding (never outlines alone), extremum callouts and inline sparklines in comparison rows.
- **One memorable move** rooted in this subject, never a recycled trick.

### Color, surfaces and typography

Detailed OKLch tables, modular scale tables and CJK leading overrides live in `library/craft/composition.md`, `library/craft/color.md` and `library/craft/typography.md`. Core operational rules:

- **Bold art direction vs. cheap AI slop.** Reject cheap AI gloss (random purple/cyan hero washes, foggy neon shadows, decorative pill clutter, rainbow scatter) while actively pursuing **committed, subject-driven visual worlds** from the contract or `library/directions.md`: dark-first precision instruments (`dark-precision`), warm architectural mineral/stone surfaces (`tactile-architectural`), full-bleed chromatic Swiss chapter breaks (`chromatic-swiss`), cinematic flagship staging with restrained optical glass strictly over real imagery (`atmospheric-spatial`), or crisp neutral minimalism when it genuinely wins. Take colors from the visual contract (never host chrome), derive missing state tokens in `oklch()`, keep one decisive focal `--accent` leading each surface (adding `--accent-2` or status hues `--success`/`--warn`/`--danger` only when real multi-series data or live states require them), and enforce `>= 4.5:1` / `>= 3:1` contrast in every polarity and tonal chapter.
- **Surface organization & materiality (airy vs. layered).** Choose the physical finish fitting the genre: (a) **airy / structural** — architectural whitespace, strong display scale and crisp `1px solid var(--border)` hairlines without boxes or shadows; or (b) **layered / tactile** — monotonic `oklch()` lightness steps (`--bg`, `--surface`, `--surface-2`), two-layer physical shadows or subtle `1px` top-edge highlights on dark hardware panels, and genre-matched radii (`0px` Swiss print to `12–16px` tactile controls). Inside `--surface`, keep nested charts, summaries and logs `transparent` with hairline dividers instead of nested grey boxes. Re-declare all dependent tokens inside `.on-dark`, `[data-theme="dark"]`, or `.band-chromatic` chapters.
- **Expressive type & webfont proof.** Pair contrasting display and body faces (one family only for dense utilitarian tools). Calibrate weights (`400–600`) and modular ratios (`1.200` dense tools; `1.333–1.414` editorial/brand) without shouting in `800/900` everywhere. Every declared webfont must actually load (reachable `@font-face` or allowed Google Fonts `<link>` with target script glyphs such as Cyrillic) plus fallback stack; confirm real rendering on 1:1 PNGs.
- **One decisive flourish** per design; three is noise.

### Action hierarchy & primary CTA

For interactive and conversion pages, keep **at most one solid high-contrast button** per action group or footer (render `--danger` beside a primary CTA as a quiet outlined button until confirmation). Repeat a page's primary CTA at most once at the bottom of a long page—never twice in one viewport, and never three identical buttons for one action unless asked. Secondary entry points use secondary, ghost or text styles with distinct wording. (Static print, posters, resumes, invoices and static diagrams need no CTA.)

### Text and language

Set `<html lang>` and follow the content language's typesetting. For Russian: «ёлочки» („лапки“ inside), em dash with spaces and a no-break space before it (`слово&nbsp;— слово`), no-break spaces after 1–2 letter words and between numbers and units (`5&nbsp;мин`, `350&nbsp;₽`), `ё` where meaningful, `hyphens: auto` in narrow columns. Budget 15–25% wider labels/buttons than English.

### States, contrast and accessibility

Define paired foreground and background tokens for hover, focus, active and disabled. Contrast must never drop below default (`>= 4.5:1` body, `>= 3:1` large text `>= 24px` or `>= 18.7px` bold and UI icons). Hover shifts background `±0.06–0.12` in OKLch L or adjusts border/shadow/position; solid inverting buttons swap both colors together. Only disabled may lower contrast. Every focusable control has a visible `:focus-visible` ring.

Build accessible semantics as drawn: real `<button>` for actions, `<a href>` for navigation, `<label>` or `aria-label` on every control, `aria-hidden="true"` on decorative SVG, ordered headings inside landmarks (`header`, `nav`, `main`, `footer`), dialog focus return on close, full keyboard tab control (`role="tablist"/"tab"/"tabpanel"`, `aria-selected`, `aria-controls`, `ArrowLeft`/`ArrowRight`). Never convey status by hue alone (pair word/symbol + lightness). Consult relevant sections of `library/craft/accessibility-baseline.md`.

### Sizing, layout integrity and text over images

- **Targets & floor sizes:** interactive controls `>= 44×44px` on touch widths (`<= 768px`, excluding inline text links per WCAG 2.5.8); `34–38px` only in dense desktop panels (`>= 1024px`). Screen text `>= 12px`, mobile body `>= 15px`, print body `>= 12pt` (`print-and-diagrams.md`). No mobile horizontal scroll. Fixed bottom bars apply `env(safe-area-inset-bottom)` to both the bar (keeping `>= 44px` inner control height) and main content `padding-bottom`.
- **Layout integrity:** zero accidental overlap; text fits containers including table cells; no awkward 1–2 char orphans (fix container/wrapping first, never hide overflow); display type fits its column without `white-space: nowrap` collisions; filled data encoding in charts.
- **Text over images:** anchor badges/labels to one corner with equal inset inside the image, clear of faces/subject, on an opaque or frosted surface with subtle shadow; if no corner is safe, place text beside the image.

### Visual finish & imagery

Deliver a finished visual piece, not a grey wireframe (unless requested). Image sourcing order:

1. Reuse accurate user, project and brand assets.
2. Source real, localized images for named real referents (people, products, logos, landmarks, covers, artworks) via authorized search/fetch—never generate, draw or substitute them.
3. For demo catalogs of public categories (books, albums, films, gadgets), use real well-known items and images.
4. For unphotographed client venues, teams, dishes or products, build art-directed palette placeholders from the concept (simple object illustration, texture or typographic block at final ratio—never flat grey or identical blurred grids) with an honest future-photo caption ("photo to come: …") and a shot list in the summary. A placeholder is never the page's largest visual; never pass stock off as the client's real venue/product unless asked.
5. Use the host's image generator when appropriate for key art surfaces—never to bypass factual sourcing.
6. If licensing/privacy rules out every source, use a labeled placeholder and note the limit in the summary.

Use `scripts/images.mjs` (Wikimedia Commons, then Openverse; commercial/modifiable licenses CC0, PD, CC BY, CC BY-SA) to localize photos into `img/` and log `img/CREDITS.md`; show visible CC BY / CC BY-SA credits near the image or in the footer. Use Unsplash/Pexels only from a known page URL. Keep every image local in `img/` (`<= 1600px` wide; data URIs only for icons/textures `< 30 KB`), read intrinsic dimensions first to match `aspect-ratio` (`object-fit: contain` or natural flow by default; `cover` only for croppable decoration; cap one axis on variable-ratio media), declare dimensions and accurate `alt` (empty `alt=""` for decoration).

## Technical contract

- **Inspectable HTML:** add unique `data-craft-id="kebab-case-id"` to regions, headings, CTAs, controls and repeated cards (omit on pure decoration).
- **Files:** descriptive filenames; save a `-v2` copy before major revisions; target `<= ~1,000` lines per file; no `scrollIntoView`; localize all used images in `img/` with credits.
- **Inline React JSX (only when requested):** `react@18.3.1` and `react-dom@18.3.1` UMD dev builds, `@babel/standalone@7.29.0` (unpkg), `framer-motion@11.11.13/dist/framer-motion.js` (`window.Motion`). Share values across Babel blocks via `Object.assign(window, {...})`; no `type="module"`, no bare `const styles`.

## Conduct

- Explain design decisions in prose; never narrate tool calls.
- Write user-visible content in the user's language.
- Do not copy another company's copyrighted UI or branded visual system; properly attributed factual image sourcing is distinct and must never be replaced with look-alikes.
