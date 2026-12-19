# Design charter, part 2: craft, materiality, voice & visual critique

Operational craft, visual depth, copywriting voice, motion hygiene, media discipline, and visual critique (`charter.md` is part 1). Deep craft modules live in `library/craft/`.

## 1. Opening frame, spatial drama & positive materiality (`1440×900` & `390×844`)

Open with the subject's defining artifact in its boldest, most memorable form — a monumental typographic poster, an edge-to-edge editorial photograph, a rich interactive centerpiece, an overlapping graphic spread, or a working instrument — never a timid split stack with 2 buttons, a 3-stat strip, and a grey bordered box.

- **Desktop (`1440×900`):** lock unmistakable emotional gravity and one clear focal anchor within 0.3s. Vary compositions radically across projects: **asymmetry, controlled overlap (never obscuring text), diagonal rhythm, grid-breaking scale (`72–160px+` display), generous negative space OR controlled high-density editorial richness**. Keep top nav quiet (`3–5` links) or omit it completely when a pure poster/artifact opening hits harder.
- **Atmosphere & surface depth (match complexity to vision):** never default to flat solid rectangles wrapped in uniform `1.5px` borders (`border-box-soup`). Build real visual craft fitting the aesthetic:
  - **Rich expressive / editorial work:** layered atmospheric gradients or meshes, subtle SVG geometric patterns, fine paper/film grain (`opacity <= 0.05`) when tactile, dramatic or softly tinted layered shadows (`box-shadow`), full-bleed photography or bespoke multi-path SVG art (`assets/*.svg`), optical glass (`backdrop-filter`) over imagery, and distinct visual cadence across sections.
  - **Minimalist / modernist work:** extreme typographic scale tension, razor-sharp grid alignment, pure tonal contrast planes (`#fff`/`#000`/saturated mass) with zero unnecessary boxes, and disciplined spacing.
- **Mobile (`390×844`):** compose the phone's opening screen intentionally so the headline, atmosphere, AND primary visual or interactive focal object land above the fold (never push the hero visual completely below `y = 844`). Reflow wide tables cleanly without clipping (`<= 768px`); apply `env(safe-area-inset-bottom)` to fixed bottom bars (`>= 44px`).
- **Intrinsic reflow:** `display: flex`/`grid` + `gap`, `repeat(auto-fit, minmax(min(100%, Npx), 1fr))`, `clamp()`, `text-wrap: balance` (headings), `text-wrap: pretty` (body).

## 2. Typography & color essentials

- **Typography carries the room:** use **1–2 clearly distinct families** (verified against `references/google-fonts.json` for exact `:wght@`/`:ital` axes and target script — invalid axes return HTTP 400 and fail `font-load-error`) with strong scale contrast (`>= 3–6×` on expressive work; `4–5` reused body/UI roles plus bespoke display sizes where composition earns them). Set body measure `< 80ch` (`58–68ch` long-form), taller leading for serifs, `font-optical-sizing: auto`, `hanging-punctuation: first last`, `tabular-nums` strictly for clocks/tables/ratings/prices, branded `::selection`, and avoid single-word headline color/italic gimmicks or decorative ALL-CAPS eyebrows.
- **Color & contrast:** dominant ground + sharp deliberate `oklch` accents outperform timid evenly-distributed palettes. Crisp `#ffffff`, deep `#000000`, saturated chromatic fields, cool architectural greys, and tinted mineral grounds are all first-class when earned by the brief. Maintain `>= 4.5:1` normal text (including 11–13px muted labels/placeholders) and `>= 3:1` large text (`>= 24px` / `>= 18.7px` bold) & UI graphics (`>= 7:1` text / `>= 4.5:1` borders when `[data-theme="high-contrast"]` is present).

## 3. Copywriting & voice as first-class craft

Words shape perception as strongly as layout. Write in the user's language in one coherent, human voice.

- **User mental model & active voice:** name things in plain language (*"Notifications"*, not *"Webhook dispatch rules"*), sentence case by default, consistent verbs from button to feedback (*"Reserve a table"* → *"Table reserved"*). Errors state what happened and how to fix it without apologizing.
- **One CTA intent, one label:** concise (`1–3` words), max **one solid high-contrast CTA** per action group (`--danger` outlined beside primary CTA until confirmation), and **do not duplicate the exact same button CTA label** in both the top header and opening hero of the same first screen (`duplicate-viewport-cta` — keep top nav as quiet text links when the hero already leads with the primary button).
- **Zero filler & zero data slop:** solve empty bands with composition, imagery, or scale — never invent extra cards, vanity metrics (`99.9% uptime`, `10× faster`), or fake awards. Mark missing facts with honest placeholders (`[YOUR PRICE]`) or one quiet colophon line (+ HTML comment).
- **Ban synthetic AI copy clichés:** cut dramatic contrast tropes (*"It's not X. It's Y."*), performative headers (*"Quietly trusted by"*, *"Field notes"*), faux slogans (*"Where craft meets velocity"*), and hype verbs (*"Elevate"*, *"Seamless"*, *"Unleash"*).
- **Target-language & Russian typography:** set `<html lang>`. In Russian, use «ёлочки» („лапки“ inside), `&nbsp;— `, non-breaking spaces after 1–2 letter words and before units (`5&nbsp;мин`, `350&nbsp;₽`), `ё`, `hyphens: auto` in narrow columns, and +15–25% width budget.

## 4. Motion restraint & finished-state base CSS

One purposeful orchestrated entrance or signature interactive moment beats scattered fade-ups on every section.

- **Finished-state base CSS (non-negotiable):** base CSS ALWAYS holds the **finished visible state** (`opacity: 1; transform: none`). Entrance offsets belong strictly inside `@starting-style`, `@keyframes` `from`, or JS-guarded enhancement under `@media (prefers-reduced-motion: no-preference)`.
- **Compositor-only, flash-safe & layout-stable:** animate `transform`/`opacity` (for numeric count-ups, use `@property --n { syntax: '<integer>'; inherits: false; initial-value: 0 }` with final value in text); **never flash > 3 times/sec** (WCAG 2.3.1); prevent `tab-layout-shift` (`align-items: start`, stable panel `min-height`).

## 5. Media craft, states & accessibility floor

- **Real imagery or genuine visual craft — NEVER toy primitives or fake 3D:**
  - Priority: (1) user/brand assets → (2) localized real imagery for named people/products/logos/landmarks → (3) cohesive art-directed photography/editorial illustration via host `image-generator` (inspected + imported via `images.mjs import` into `img/`, `<= 1600px`) or verified open-license photos (`images.mjs` + `img/CREDITS.md`) → (4) **committed monumental poster typography, rich multi-path architectural/editorial SVG art (authored in `assets/*.svg` so output caps never crush it into 4-line polygons), or interactive craft** (never primitive procedural WebGL/Canvas 3D cylinders masquerading as photos!).
  - Overlaid type over photography pairs a quiet image zone with a directional optical scrim meeting WCAG AA. Build bar charts on one shared baseline (`align-items: flex-end`) and comparison matrices as one CSS Grid.
- **Accessible, tactile & control-matched states as built:** real interactive elements with paired fg/bg hover (`±0.06–0.12` OKLch L or border shift), active press, touch targets `>= 44×44px` on `<= 768px` (inline prose links exempt), screen text `>= 12px`, mobile body `>= 15px`, print `>= 12pt`, real keyboard tabs (`role="tablist"/"tab"/"tabpanel"`, `ArrowLeft`/`ArrowRight`), `aria-hidden="true"` on decorative SVG; never signal status by hue alone.
  - **Match `:focus-visible` to control anatomy & local ground (`>= 3:1` contrast):** keep `outline: 2px solid transparent` for Windows Forced Colors, then craft focus per control type — buttons/links get a clean ring using a color with `>= 3:1` contrast against the **local section background** (`var(--accent)` on neutral grounds, crisp `var(--fg)` / light ring inside dark or saturated chromatic bands — NEVER a dark ring on a dark or saturated red/blue ground). Choose form input anatomy (boxed, tinted, or bottom-underline) natively from the design's own visual language; **whenever a form uses borderless bottom-underline inputs**, focus them by thickening/brightening the bottom rule plus a subtle translucent fill (`border-bottom-color: var(--fg); box-shadow: inset 0 -2px 0 var(--fg); background: color-mix(in srgb, var(--fg) 12%, transparent)`), NEVER by wrapping a rectangular outer `box-shadow` box around an underline field.

## 6. Six-step art-director visual critique

Run on Stage 2 tiered captures (`overview-1440.png`, `overview-390.png`, `frame-1440-s1.png`, `frame-390-s1.png`, state overviews, `flaggedStrips`). Passing `verify.mjs` with 0 warnings is ONLY the technical floor — recut boldly if any aesthetic step falls flat:

1. **The Inspiration Folder Test (gut check):** *Would a senior creative director save this screenshot to their inspiration folder, or scroll past it as a clean, primitive wireframe?* Check for `border-box-soup`, `flat-materiality`, or recycled 4-section skeletons (`Nav → Split Hero → 3 Cards → Table → 2-Input Form`).
2. **Squint & 0.3s / 1.5s / 4s Eye-Path:** squint at opening frames — do focal anchor (0.3s), spatial architecture (1.5s), and detail (4s) read effortlessly with zero dead vertical gaps (`maxGap > 140px`) or mobile visuals dropped below `844px`?
3. **Thumb-Over-Name Test:** cover logo and headline — do color, typography, atmosphere, imagery/SVG craft, and layout still unmistakably belong to *this* specific subject?
4. **Surface, Focus & Craft Depth Check:** inspect buttons, borders, focus rings, photography grading, and SVG detail at 1:1 — replace clumsy 4-sided grey box borders, fuzzy colored SaaS button glows, unneeded grey subcopy scrim boxes, and rival pill badges beside the primary CTA with tonal contrast, grounded contact shadows, or crisp typographic hierarchy; confirm borderless underline inputs focus cleanly without outer boxes and chromatic/dark sections use high-contrast light focus rings; remove 15–20% redundant chrome.
5. **Column Balance, Line-Break & Rhythm Cohesion:** verify zero cramped multi-column strips (`cramped-multi-column`), zero `380px+` lopsided dead column voids (`lopsided-grid-void`), aligned bottom baselines across multi-column rows, clean cap-height clearance from decorative numerals, no single-word heading orphans, and varied stacked section silhouettes.
6. **Read-Aloud Copy Check:** read every visible headline, label, CTA, and caption aloud; cut anything sounding like filler or a pitch deck.
