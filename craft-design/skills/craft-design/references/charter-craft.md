# Design charter, part 2: craft, voice & visual critique

Operational craft, copywriting voice, motion hygiene, media discipline, and visual critique (`charter.md` is part 1). Deep reference modules live on demand in `library/craft/`.

## 1. Opening frame & spatial drama (`1440×900` & `390×844`)

Open with the subject's defining artifact in whatever form fits best — monumental poster typography, a live interactive object or demo, a bold chromatic graphic stage, an editorial photograph, an asymmetric spread, or a working instrument — never a timid default stack (eyebrow pill + medium headline + grey lead + 2 buttons + generic spec box).

- **Desktop (`1440×900`):** lock unmistakable visual clarity and one clear focal anchor within 0.3s. Vary opening compositions across projects (poster-scale typographic lockup, interactive hero-as-instrument, bold saturated color split, full-bleed photography, structured modular grid) instead of repeating one safe formula. Keep top nav quiet and single-row (`3–5` links) or omit it completely when a pure poster or artifact opening is stronger.
- **Mobile (`390×844`):** compose the phone's opening screen intentionally so the headline, atmosphere, and focal visual/action land above the fold in one compact rhythm — never let desktop columns passively crush into awkward vertical stacks or horizontal overflow.
- **Intrinsic reflow:** build with `display: flex`/`grid` + `gap`, `repeat(auto-fit, minmax(min(100%, Npx), 1fr))`, `clamp()`, `text-wrap: balance` (headings), and `text-wrap: pretty` (body). At `<= 768px`, reflow wide tables cleanly without clipping; apply `env(safe-area-inset-bottom)` to fixed bottom bars (`>= 44px` inner height).

## 2. Typography, color & atmosphere (the distilled essentials)

- **Typography carries the room:** use **1–2 clearly distinct families** (verified for target script and exact Google Fonts `:wght@` ranges — invalid axes return HTTP 400 and fail `font-load-error`, while missing script glyphs trigger `font-script-fallback`) and **4–5 reused scale steps** emphasized via weight, italic, and tone rather than inventing sizes. Set body measure `< 80ch` (`58–68ch` in long-form), give serifs slightly taller leading, use `font-optical-sizing: auto`, `hanging-punctuation: first last`, `tabular-nums` for clocks/tables/prices, branded `::selection` tint, and NEVER use single-word color/italic headline gimmicks or decorative ALL-CAPS eyebrows.
- **Color & surface discipline:** choose the ground that actually belongs to the brief — crisp white (`#ffffff`), stark black, cool architectural grey, saturated chromatic planes, or toned mineral/paper grounds — paired with deliberate `oklch` accents. Use texture, grain, borders, or subtle shadow ONLY when the chosen visual world calls for them (never force paper grain or hairline rules onto clean modernist, bright graphic, or software UI).

## 3. Copywriting & voice as first-class craft

Words are structural material — copy makes a page feel authored or templated just as strongly as layout. Write in the user's language in one coherent, human register.

- **User mental model & active voice:** name things in plain human language (*"Notifications"*, not *"Webhook dispatch rules"*), default to sentence case, and keep verbs consistent from button to feedback (*"Reserve a table"* → *"Table reserved"*). Errors explain what happened and how to fix it without apologizing.
- **One CTA intent, one label:** never mix *"Get started"*, *"Start free"*, and *"Try now"* for one action; keep primary CTA concise (`1–3` words) with **one solid high-contrast CTA** per action group (`--danger` stays outlined beside primary CTA until confirmation).
- **Zero filler & zero data slop:** if a band feels empty, solve it with composition and scale — never invent extra cards, vanity metrics (`99.9% uptime`, `10× faster`), or fake awards. Mark missing real facts with honest visible placeholders (`[YOUR PRICE]`) or `data-demo` (listed in top HTML comment; in `editorial`, one quiet colophon line only).
- **Ban synthetic AI copy clichés:** delete on sight dramatic contrast tropes (*"It's not X. It's Y."*), performative-craftsman headers (*"Quietly trusted by"*, *"Field notes"*, *"Currently on the bench"*), faux-insight slogans (*"Where craft meets velocity"*), and hype verbs (*"Elevate"*, *"Seamless"*, *"Unleash"*).
- **Target-language & Russian typography (overrides any upstream em-dash ban):** set `<html lang>`. In Russian, use «ёлочки» („лапки“ inside), `&nbsp;— `, non-breaking spaces after 1–2 letter words and before units (`5&nbsp;мин`, `350&nbsp;₽`), `ё`, `hyphens: auto` in narrow columns, and +15–25% width budget.

## 4. Motion restraint & finished-state base CSS

One purposeful orchestrated entrance or signature interaction beats fade-and-slide-up on every section and hover-lift on every card.

- **Finished-state base CSS (non-negotiable):** base CSS ALWAYS holds the **finished visible state** (`opacity: 1; transform: none`). Entrance offsets belong strictly inside `@starting-style`, `@keyframes` `from`, or JS-guarded enhancement under `@media (prefers-reduced-motion: no-preference)`, so static captures and reduced-motion users never see blank `opacity: 0` areas.
- **Compositor-only, flash-safe & layout-stable:** animate only `transform`/`opacity` (for numeric count-ups, use `@property --n { syntax: '<integer>'; inherits: false; initial-value: 0 }` with the final value in text); **never flash any element more than 3 times per second** (WCAG 2.3.1 seizure safety, even if asked); prevent `tab-layout-shift` on tab/panel switches (`align-items: start`, stable panel `min-height`).

## 5. Media honesty, states & accessibility floor

- **Real imagery or committed typographic/graphic craft — NEVER fake 3D photo substitutes:**
  - Source priority: (1) user/brand assets → (2) localized verified real imagery for named real people/products/logos/landmarks → (3) cohesive art-directed photography via host `image-generator` (inspected + imported via `images.mjs import` into `img/`, `<= 1600px`) or verified open-license photos (`images.mjs` + `img/CREDITS.md`) → (4) **committed typographic, poster, engraving/architectural SVG, or specimen design** (never synthesize primitive procedural WebGL/Canvas 3D cylinders or flat plastic scenes pretending to be real photos!).
  - When type overlays photography, pair a quiet image zone with a directional optical scrim (`rgba(0,0,0,α)`) meeting WCAG AA contrast. Keep rich detail in diagrams/charts (HTML overlay labels or `paint-order: stroke` halos).
- **Accessible & tactile as built:** real interactive elements with paired fg/bg hover (`±0.06–0.12` OKLch L or crisp border shift; never grey text toward `--muted`), forced-colors-safe double `:focus-visible` ring (`outline: 2px solid transparent; outline-offset: 2px; box-shadow: 0 0 0 2px var(--bg), 0 0 0 4px var(--accent)`), active press, and clear disabled/recovery semantics (omit unavailable controls or explain inline rather than scattering mystery disabled buttons). When a domain centerpiece is interactive (interactive specimen, configurator, calculator, live filter, or game/tool surface), wire real state feedback (live counter/readout, reset, keyboard support) and craft clean geometric SVG emblems (`viewBox`, crisp strokes) instead of raw emoji or generic icon boilerplate. Build bar charts on one shared baseline (`align-items: flex-end`) and comparison matrices as one CSS Grid. Maintain `>= 4.5:1` normal text (including 11–13px muted labels/placeholders) and `>= 3:1` large text (`>= 24px` / `>= 18.7px` bold) & UI graphics (`>= 7:1` text / `>= 4.5:1` control borders in `[data-theme="high-contrast"]`); screen text `>= 12px`, mobile body `>= 15px`, print `>= 12pt`; touch targets `>= 44×44px` on `<= 768px` (WCAG 2.5.8 inline links exempt); real keyboard tabs (`role="tablist"/"tab"/"tabpanel"`, `ArrowLeft`/`ArrowRight`), `aria-hidden="true"` on decorative SVG/bleed type; never signal status by hue alone.

## 6. Six-step art-director visual critique

Run on Stage 2 tiered captures (`overview-1440.png`, `overview-390.png`, `frame-1440-s1.png`, `frame-390-s1.png`, dark/tab overviews, and `flaggedStrips`). Recut boldly and re-verify if any step falls flat:

1. **The Inspiration Folder Test (gut check):** *Would a senior design director save this to their inspiration folder, or scroll past it as a clean, polite template?* If it merely "passes verification cleanly" without atmosphere, dramatic scale tension, tactile richness, or visual surprise — push the art direction further before shipping.
2. **Squint & 0.3s / 1.5s / 4s Eye-Path:** squint at opening frames and overviews — do focal anchor (0.3s), structure (1.5s), and detail (4s) read cleanly in 1-2-3 order with zero accidental voids?
3. **Thumb-Over-Name Test:** cover logo and headline — do palette, type, atmosphere, spacing, and imagery still unmistakably belong to *this* subject rather than a generic studio site?
4. **Subtractive "Remove 15–20%" Pass:** strip redundant borders, eyebrow pills, micro-badges, shadows, and decorative chrome until every remaining mark encodes real structure.
5. **Material, Line-Break & Photo Cohesion:** fix single-word heading orphans, verify adjacent containers share single borders (`border-top: none`), and check photo black-points/grading/realism against `--bg`.
6. **Read-Aloud Copy Check:** read every visible headline, label, CTA, and caption aloud; rewrite in direct, human speech anything sounding like a pitch deck.
