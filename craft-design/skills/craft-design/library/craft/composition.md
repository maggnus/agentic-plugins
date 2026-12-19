# Composition, spatial balance & visual cadence

Governs what holds the frame together: desktop & mobile opening screens, intentional negative space vs. dead voids, optical balance, section cadence, and photo-to-UI integration. (`typography.md` governs type; `color.md` governs surface light; `charter.md` holds regimes and the design plan.)

> Deep spatial craft reference (read on demand via `craft-guide.mjs read --path craft/composition.md`). Automated checks verify geometry and contrast; compositional judgment happens on `overview-1440.png`, `overview-390.png`, `frame-1440-s1.png`, and `frame-390-s1.png`.

## 1. First-viewport framing (`1440×900` & `390×844`)

Lock **one unambiguous focal anchor** immediately, opening with the subject's characteristic artifact rather than a generic template stack or safe brochure formula.

- **`[editorial]`:** open with the most characteristic thing in the subject's world — a commanding typographic poster (`80–160px+` display), a live interactive artifact right in the first viewport, a bold saturated color plane, a crisp modular layout, or an edge-to-edge photograph when imagery genuinely leads. Keep top nav quiet and single-line or omit it when a pure poster/artifact opening hits harder; never add an unrequested header theme toggle. Reject both the generic SaaS stack and recycled monochrome editorial formulas.
- **`[instrument]`:** skip marketing banners — lead with the **live operational surface** (chart, schematic, active ledger, or workbench) framed by compact command chrome and tabular readouts.
- **`[publication]`:** open with a commanding masthead/title plate (strong display-to-deck jump, tight byline/dateline, opening plate or two-column deck) leading into `58–68ch` prose.

### Deliberate mobile framing (`390×844`)
Compose mobile's opening screen intentionally instead of passively stacking desktop columns:
- Single compact top row (`<= 56px`); primary headline, atmosphere, primary visual/control, AND any opening metadata rail stay cleanly inside `y <= 844px` without splitting a bottom strip across the fold.
- **Mobile vertical pacing (`<= 6.5× vh` on landing pages):** tighten `<= 768px` section padding (`40–56px` vertical instead of `96–112px` desktop padding), switch tall portrait photographs (`3/4`, `2/3`) to `4/3` or `16/10` crops on mobile, and keep stacked ledger/schedule rows compact so mobile does not balloon `>= 1.55×` taller than desktop (`mobile-scroll-bloat`).
- When a page genuinely carries a compact 4-item stat/fact strip, collapse it into a **`2×2` grid** (not a tall `1×4` stack) so `overview-390.png` stays collected — never invent a `2×2` fact box just to fill space!
- Expand side-by-side actions cleanly, reflow wide tables without clipping, and remove desktop rotations or negative-margin overlaps below `768px`.

## 2. Asymmetric negative space vs. dead voids

Architectural whitespace (`Ma`) frames a commanding anchor with tension; a dead void is leftover emptiness where composition stalled.

- **Never pad empty space with junk:** open margins and intentional asymmetry are craft. Never stuff an empty quadrant with synthetic KPI bars, micro-stats, or filler cards.
- **Fix accidental voids & cramped columns in layout:**
  - Never trap a 3–4 column horizontal strip (schedule, pricing, programme, specs) inside a narrow sub-column of an asymmetric split (`cramped-multi-column`): promote wide multi-column bands to full container width (`>= 220px/col` on desktop) and pin bottom metadata (`hours`, `price`, `CTA`) onto one shared horizontal baseline (`display: flex; flex-direction: column; justify-content: space-between`).
  - Never leave a `380px+` dead blank column trailing under a short rail beside stacked multi-block content (`lopsided-grid-void`): move lower stacked bands out to full width or anchor compact structured metadata at the rail's base.
  - Do not stack `96–120px` padding on both sides of consecutive bands sharing one flat ground (`190–240px` blank seams); keep a collected rhythm (`48–72px`) on shared ground and save dramatic breath for genuine tonal or structural turns.
  - Avoid one-legged left headers leaving half the row awkwardly vacant without counterweight — pair a concise lead, aligned action/index, or deliberate visual anchor across the grid.
  - Avoid short hero copy floating in `align-items: center` with empty canvas top and bottom beside a tall object; anchor copy to crisp top/bottom rails or stage on a unified visual ground, and keep hero chrome disciplined (one primary CTA, grounded contact shadow rather than fuzzy colored glow, plain typographic status readouts instead of rival pill buttons, no translucent box behind body copy sitting on clean ground).

### Optical balance & alignment
- **Arnheim visual weight:** balance perceptual mass (area × contrast × chroma × isolation), not mirror symmetry. Optical center sits **`3–5%` above geometric center**; right edges carry slightly heavier pull in LTR.
- **Non-linear spacing:** step gaps logarithmically (`4, 8, 12, 16, 24, 32, 48, 64px`) so inner groups separate cleanly from outer sections without extra borders.
- **Optical nudges:** align large numerals beside labels by baseline or optical cap-height (`padding-top: 0.2em`), scale circular/diamond marks `+8–12%` beside squares, and nudge triangular play/arrow icons `1–2px` right of geometric center.

## 3. Section cadence, shared rails & structure-encoding marks

- **Vary silhouettes along shared vertical rails:** vary section structures across the page (single-column focal statement, bold chromatic band, interactive canvas, structured grid, ruled table, graphic split) aligned to shared vertical axes so `overview-1440.png` and `overview-390.png` read as one cohesive whole. Never repeat the same layout family back-to-back or zigzag `image/text` three times consecutively.
- **Borders & numbering encode real structure:** every rule, box, or numeral (`01`, `02`, `03`) must represent actual grouping or sequence. **Never number non-sequential items**; use spacing or single shared dividers (`border-top: none` between touching containers) instead of wrapping every section in identical hairline boxes.
- **Through-line polarity:** commit `~65–85%` to one primary ground family. Cohesive single-polarity pages are first-class; add 1–2 earned contrast turns (`.on-dark`, `.band-chromatic`, `.chapter-paper`) only when the narrative shifts — never glue 4 unrelated color worlds together.
- **Optional header & footer:** omit top/bottom chrome freely on posters, focused interactive artifacts, or single-screen tools; when included, hold the exact grid and craft standard of the main stage.
- **Zero `tab-layout-shift`:** keep `[role="tablist"]` and paired stages steady when switching tabs/states (`align-items: start`, no `justify-content: space-between` in paired stages, stable panel `min-height`).

## 4. Photo-to-UI material integration

Treat photography as structural architecture, not boxed postcards:
- Mix full-bleed plates, edge-anchored crops, and asymmetric `7fr / 5fr` diptychs rather than trapping every photo in an identical bordered rectangle.
- Match photo black-points and grading to `--bg` (`visual-concepts.md`); pair overlaid display type with a quiet image zone + directional optical scrim (`rgba(0,0,0,α)`) holding WCAG AA contrast.
- Either weave photography into the opening rhythm and palette, or commit fully to typography/specimens/diagrams — never drop one isolated boxed photo onto screen 3.
