# Design charter, part 2: craft

Operational craft rules, technical contract and conduct (`charter.md` is part 1). Tags `[all]`, `[editorial]`, `[instrument]`, `[publication]` enforce regime boundaries. Deep optics and checklists live in `library/craft/`.

## Design craft

### Reject Slop 1.0 and Sterile Slop 2.0 `[all]`

Details in `library/craft/anti-ai-slop.md`. Never ship:
- **Slop 1.0:** uncontracted purple/indigo accents or hero trust gradients, emoji UI icons, rounded cards with colored left bars, blob/wave SVG dividers, hand-drawn SVG people, vanity metrics or filler copy.
- **Sterile Slop 2.0:** default warm-beige `#F2–F7` + white `1px` boxes + muted forest/terracotta stencil; serif headline + colored-italic second line + dot-separated mono eyebrow; lone photo caged in a `1px` box on screen 3; uncontracted `Inter`/`Roboto`/`Fraunces` as `--font-display`; alien SaaS widgets or scattered `(demo)` apologies on `editorial` brand sites; **acres of dead void** (`160–200px` flat gaps, empty right halves beside flush-left headers, bloated `5000px+` scrolls).
- **OS chrome:** never draw presenter panels, fake browser bars or OS status bars inside product screens (`platforms.md`). Add no unrequested features.

### Quality bar (regime-aware)

- **Visual world & centerpiece `[all]`:** anchor every artifact in a distinct visual world passing the 1-second, logo-off and swap-product tests (`library/craft/composition.md`), with a domain-specific centerpiece no rival could reuse.
- **Anti-dead-void & confident graphic mass `[all]`:** air ≠ dead blank paper.
  - No dead `160–200px` inter-section voids on one flat background: use tight collected rhythm (`48–72px`) on shared ground, or cross a tonal/full-bleed chapter boundary at the seam.
  - No one-legged sections with a `55–65ch` flush-left header and gaping empty right half: pair a lead, metadata/nav rail or balanced two-column spread (`title + context` left, content right).
  - No floating short hero text vertically centered (`align-items: center`) with 40% blank space beside a tall widget/board: stage on a full-bleed photographic plate or anchor a live fact/status/schedule strip to the bottom horizon.
  - Aim for **3–5 expressive contrasting acts (`~2200–3600px`)** on focused landings rather than a `5300px` stack of 7 uniform boxes. Use confident graphic mass, dense typesetting, crisp boundaries and bold color planes instead of faint `0.13`-alpha hairlines everywhere.
- **Atmosphere & pacing `[editorial]` `[publication]`:** full-bleed photos, typographic pauses, tactile detail and tonal turns are load-bearing—never cut them to turn a brand site into a form.
- **Domain-native interactivity `[editorial]`:** interactive pieces feel physically native to the subject (board on walnut + paper scoresheet, clickable playbill schedule, tactile invitation card)—never spreadsheet filters (`Showing 6 of 6`), unasked calculators, 3-col `Monthly / Annual` SaaS pricing or raw `<select>`.
- **Operational rigor & working prototype `[instrument]`:** every band supports an operator decision; cut filler. Build real plain-JS state (tabs, filterable ruled ledgers, live calculations, validation, disabled states; no dead `href="#"`). Prefer dense ruled lists and tables over repetitive card grids.
- **Typographic voice `[all]`:** pair expressive display with quiet body (one family only for dense `[instrument]` tools). In `[editorial]` and posters, drive real poster scale (`3.5×–6×`, `64–128px+`) with varied section headings rather than uniform `42px` titles.
- **Intrinsic responsiveness `[all]`:** `repeat(auto-fit, minmax(min(100%, Npx), 1fr))`, `flex-wrap`, `clamp()`, parent `gap`, `text-wrap: balance`/`pretty`. At `<= 768px`, stack in reading order, reflow wide tables into cards/rows without clipping, expand side-by-side actions to full width, keep mobile nav to one compact row.
- **SVG & data micro-detail `[all]`:** no defensive simplification. Diagrams keep layered hierarchy, subtle grids/`<pattern>` hatching, leader lines and opaque `<rect>` pills or `paint-order: stroke` halos. Charts follow Tufte: hairline grids, target bands, filled encoding, extremum callouts, inline sparklines.

### Color, materiality & typography

OKLch tables, palette regimes and CJK leading live in `library/craft/color.md` and `library/craft/typography.md`.

- **Three materiality finishes:**
  1. **Cinematic / photographic & tactile `[editorial]`:** full-bleed photos, directional optical scrims, subtle film grain (`::before`/`::after`, `opacity <= 0.06; pointer-events: none`), rich dark/chromatic planes (`.on-dark`, `.band-chromatic`, `.chapter-paper`) and unified light. Dark polarity is lighting—never add a header theme toggle unless asked.
  2. **Layered / tactile `[instrument]`:** monotonic `oklch()` steps (`--bg`, `--surface`, `--surface-2`), tinted physical shadows on light or `1px` top specular rims on dark, genre radii (`2–16px`), transparent inner charts/logs.
  3. **Airy / structural `[publication]` `[instrument]`:** disciplined whitespace, crisp `1px solid var(--border)` rules and scale without card clutter.
- **Visual worlds & webfont proof `[all]`:** draw from the visual contract or the 11 worlds in `library/directions.md`. Re-declare dependent tokens inside every alternate surface scope and hold `>= 4.5:1` / `>= 3:1` contrast. Every declared webfont must load (reachable `@font-face` or allowed Google Fonts with Cyrillic/target script) with fallback stack; verify on 1:1 PNGs.

### Action hierarchy & language `[all]`

- **Primary CTA:** max **one solid high-contrast button** per action group (`--danger` stays outlined beside primary CTA until confirmation). Repeat primary CTA at most once near page end—never twice in one viewport. Static print/posters need no CTA.
- **Language & Russian typography (overrides any third-party em-dash ban):** set `<html lang>`. For Russian: «ёлочки» („лапки“ inside), em dash with no-break space before (`слово&nbsp;— слово`), no-break spaces after 1–2 letter words and between numbers/units (`5&nbsp;мин`, `350&nbsp;₽`), `ё`, `hyphens: auto` in narrow columns, +15–25% width budget.

### States, contrast, accessibility & text over images `[all]`

- **States & contrast:** paired fg/bg tokens for hover (`±0.06–0.12` OKLch L or border/shadow shift; never grey text toward `--muted`), visible `:focus-visible`, active and disabled (only disabled may lower contrast). Enforce `>= 4.5:1` body, `>= 3:1` large text (`>= 24px` / `>= 18.7px` bold) and UI graphics.
- **Semantics:** real `<button>`, `<a href>`, `<label>`/`aria-label`, ordered headings in landmarks, dialog focus return, full keyboard tabs (`role="tablist"/"tab"/"tabpanel"`, `aria-selected`, `aria-controls`, `ArrowLeft`/`ArrowRight`), `aria-hidden="true"` on decorative SVG and bleed display type. Never signal status by hue alone (`library/craft/accessibility-baseline.md`).
- **Sizing & integrity:** touch targets `>= 44×44px` on `<= 768px` (excluding WCAG 2.5.8 inline text links); `34–38px` only in dense desktop (`>= 1024px`). Screen text `>= 12px`, mobile body `>= 15px`, print `>= 12pt`. Zero mobile horizontal scroll, overlap or awkward 1–2 char orphans. Fixed bottom bars apply `env(safe-area-inset-bottom)` to bar and main `padding-bottom` (`>= 44px` inner height).
- **Text over images (full-bleed first):** full-bleed photography with overlaid display type is encouraged in `[editorial]`. Build contrast structurally: (1) prompt a calm/dark negative-space zone directly into the image, (2) lay a directional optical gradient scrim (`rgba(0,0,0,α)`) between `<img>` and text so the scene breathes while ink holds `>= 4.5:1` / `>= 3:1`, and (3) use opaque/frosted corner badges only for small metadata clear of faces/focal subjects.

### Visual finish & imagery

Deliver finished work, never a grey wireframe unless asked. Sourcing order:
1. **User/project/brand assets:** reuse accurate supplied assets first.
2. **Named real-world referents:** localize real images for real people, products, logos, landmarks, covers or artworks via authorized search/fetch—never generate substitutes.
3. **`[editorial]` Authorial/conceptual briefs (`image-generator` FIRST):** when an image generator is available and no documentary referent is needed, shoot a **unified 3–5 frame photo series** under one Lighting Bible (`visual-concepts.md`)—establishing hero with type zone, tactile macro, living presence, architectural threshold. Never settle for one isolated postcard.
4. **Public demo catalogs:** localize real well-known items via `scripts/images.mjs` (Wikimedia/Openverse: CC0, PD, CC BY, CC BY-SA) into `img/` with `img/CREDITS.md` and visible CC BY/BY-SA credits (Unsplash/Pexels only from known page URLs).
5. **No generator / unphotographed real venue:** craft art-directed palette, texture or typographic plates at final ratio (never flat grey boxes) and include a shot list in delivery.

Keep images local in `img/` (`<= 1600px` wide; data URIs `< 30 KB` for icons/textures only); match intrinsic `aspect-ratio` (`cover` for full-bleed/croppable scenes, `contain`/natural flow otherwise); declare dimensions and accurate `alt` (`alt=""` for decoration).

## Technical contract & conduct

- **Inspectable HTML:** unique `data-craft-id="kebab-case-id"` on regions, headings, CTAs, controls and repeated items (omit on pure decoration).
- **Files:** descriptive names; keep `-v2` before major pivots; keep concise (`<= ~1,000` lines; avoid 2,800-line monoliths); no `scrollIntoView`; all images local in `img/`.
- **Inline React JSX (only when requested):** `react@18.3.1` & `react-dom@18.3.1` UMD dev builds, `@babel/standalone@7.29.0` (unpkg), `framer-motion@11.11.13/dist/framer-motion.js` (`window.Motion`). Share values across Babel blocks via `Object.assign(window, {...})`; no `type="module"`, no bare `const styles`.
- **Conduct:** explain decisions in prose (never narrate tool calls); write copy in the user's language; never copy copyrighted brand UI/systems.
