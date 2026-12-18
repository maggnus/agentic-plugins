# Composition, art direction & spatial choreography

Universal compositional rules separating authored studio work from sterile
templates. While `typography.md` governs letterforms and `color.md` governs
palette optics, this guide governs **what holds the frame together**: visual
world, regime-aware first-screen anatomy, active space vs. dead void, graphic
mass, photo rhythm, tonal choreography, and contact-sheet critique.

> Delivered automatically in the core craft stack by `scripts/craft-guide.mjs`.
> Scripts verify contrast, overflow and token bindings; real art-direction
> judgment happens on `overview-1440.png` and 1:1 PNG strips before shipping.

---

## 1. Art-direction thesis & visual world

Strong artifacts inhabit a specific **visual world** rooted in the subject's
physical reality, light and ritual—never a generic "modern SaaS" or "oatmeal
Monocle" default.

Before writing CSS, lock the four-part visual thesis inside your 5-line
Director's Treatment:

| Step | Question to answer | Concrete example |
|---|---|---|
| **Subject & sensation** | What physical room, object or operation is this, and how does it feel in 1 second? | Evening walnut chess club after 18:00; substation battery dispatch console; Swiss cinema festival |
| **Physical referent** | What real-world space, instrument or print artifact shares its rigor? | Walnut table under a brass banker lamp + paper scoresheet; mimic control panel; Müller-Brockmann playbill |
| **Material grammar** | Which surfaces, ink mass, lighting and edges belong to that referent? | Deep charcoal + bottle-green baize + 35mm tungsten photography; matte obsidian chassis + 1px amber ticks |
| **Structural rule** | What spatial law unifies every act without monotony? | Full-bleed photo thresholds alternating with balanced 2-col spreads and 1 archival paper break; pinned 280px rail + live canvas |

### The logo-off & widget-off test

Cover the brand name **and** remove the single interactive widget (board,
calculator, chart). Show the screenshot for two seconds:
- **Pass:** Lighting, material temperature, scale, photography and layout
  unmistakably belong to this exact place or instrument.
- **Fail:** Swapping three nouns turns the page into any AI startup, SaaS
  portal or generic brochure. Rebuild the visual world and staging—never rescue
  a dead shell with extra pills or borders.

---

## 2. First-screen anatomy by regime (1-second focal test)

At `1440×900` (and `390×844` on phone), the eye must lock onto **one
unambiguous focal anchor within one second**—with zero dead empty space.

### `[editorial]` Brand, hospitality, culture & flagship product
- **Open with atmosphere and scale, not a dry 50/50 split:** lead with a
  `100svh` full-bleed photographic plate (`<img>` + directional optical scrim)
  or a bold poster composition at true display scale (`3.5×–6×`, `64–128px+`).
- **Transparent or weightless top bar:** 3–5 links, zero heavy boxed chrome,
  **NO light/dark theme toggle** unless explicitly requested.
- **Zero-void hero grounding:** never leave a short left headline/paragraph
  floating vertically centered (`align-items: center`) with 40% blank space
  above and below beside a tall widget or board. Either set type across the
  quiet shadow zone of a full-bleed frame, or anchor the lower horizon with a
  crisp live strip of concrete facts (hours, address, capacity, next event).

### `[instrument]` Dashboards, consoles, tools & design systems
- **Skip marketing banners:** make the **live operational surface** the
  1-second dominant—primary chart, dispatch schematic, active ledger or
  interactive workbench—framed by compact `48–56px` command chrome and tabular
  KPIs.
- **Balanced operational density:** keep high-signal readouts and primary
  controls immediately reachable above the fold.

### `[publication]` Essays, magazines, reports & print
- **Commanding masthead or title plate:** decisive display-to-body jump
  (`3.5×–6×`), tight dateline/byline metadata, opening editorial plate or
  strong 2-column print deck leading cleanly into `58–68ch` prose.

### Rejecting the "polite centered stack" and "timid 50/50"
Never default to a centered pill badge + 38px headline + grey paragraph + two
buttons + three peeking white cards, OR a beige `50/50` split with a white
`1px` widget box on the right. Commit to a full-bleed photographic stage, a
flush-edge poster lockup, or a sharply weighted asymmetric split (`0.38fr /
0.62fr` or `5fr / 7fr`) grounded to the bottom horizon.

---

## 3. Active Negative Space vs. Dead Void (Anti-Empty-Space Rule)

**Air is not dead blank paper.** Architectural whitespace (`Ma`) creates
tension around a commanding focal object; dead void is leftover emptiness where
a layout ran out of ideas.

### Four strict anti-void rules
1. **No dead `160–200px` inter-section chasms on one flat background:** stacking
   huge uniform top/bottom padding (`96–112px` each side = `192–224px` of flat
   beige) between sections makes a page feel hollow and endless. On a shared
   surface, use a **tight, collected rhythm (`48–72px`)**; when you want a
   dramatic breath, mark the seam with a **tonal shift, chromatic plane or
   full-bleed photographic chapter**.
2. **No one-legged sections with a gaping empty right half:** whenever a
   section heading is flush-left (`max-width: 55–65ch`), **never leave the
   right 45% of that header row yawning blank**. Populate the counterweight
   deliberately—a paired lead paragraph, section metadata/action, compact
   factual strip—or compose the band as a **balanced two-column spread** where
   the left track carries title + context and the right track carries the
   schedule, list or media.
3. **Zero-void first screen beside tall objects:** if a tall interactive
   object, board or schematic occupies one column, the opposite column must NOT
   dangle as four short lines in `align-items: center` surrounded by 40% empty
   canvas top and bottom. Anchor the copy to top and bottom rails (headline +
   lead above; concrete schedule/fact/status bar pinned along the lower
   horizon) or stage the hero on a full-bleed visual ground.
4. **Collected length & confident graphic mass:** for a focused landing or
   brand page, target **3–5 expressive, contrasting acts (`~2200–3600px`
   desktop height)**—never a bloated `5300px` scroll of seven repetitive filing
   drawers. Never crop a `100svh` cinematic hero down to `840px` merely to shave
   `60px` toward a `3600px` target if that leaks a pale sliver of the next act
   into the bottom of `1440×900`—an unbroken first frame beats `60px` saved.
   On mobile (`390px`), keep compact 4-item stat/fact bands in a **`2×2` grid**
   rather than stacking `1×4`, keeping mobile scroll collected (`~5.5–6.5× vh`
   unless content truly requires more). Stop whispering everywhere in timid
   `0.13`-opacity hairlines when the genre needs **confident graphic mass**:
   solid dark or chromatic color planes, bold `1.5–2px` structural rules where
   appropriate, dense editorial typesetting, and assertive contrast.

### Perceptual balance & optical alignment
- **Arnheim's visual weight:** balance *mass* (area × contrast × chroma ×
  isolation), not mirror symmetry. Optical center sits **`3–5%` above geometric
  center**; right edges read heavier in LTR.
- **Logarithmic spacing (Weber–Fechner):** step gaps non-linearly (`4, 8, 12,
  16, 24, 32, 48, 64`) so inner vs. outer hierarchy reads immediately.
- **Optical alignment:** align large numerals beside uppercase labels by
  baseline or optical cap-height (`padding-top: 0.25em`), outdent hanging
  chapter numerals (`01`, `02`), scale circles/diamonds `+8–12%` beside square
  marks, and nudge triangular play/arrow glyphs `1–2px` right of center.

---

## 4. The signature centerpiece

Every artifact requires **at least one domain-specific centerpiece** that
passes the **swap-product test** (*if you changed only the text labels, could
this exact UI sell an unrelated product?* If yes, rebuild it):

| Centerpiece archetype | Best suited for | What makes it authentic |
|---|---|---|
| **Tactile physical object / ritual stage** | `[editorial]` Clubs, hospitality, culture, craft | Domain-native interactive object integrated into the scene's material (e.g., chess board directly on dark walnut with mechanical clock + inked scoresheet—not trapped in a white office card) |
| **Art-directed full-bleed photo series** | `[editorial]` Venues, studios, flagship hardware, lifestyle | 3–5 frames shot in one Lighting Bible (`visual-concepts.md`), staged full-bleed and in asymmetric diptychs with optical scrims |
| **Monumental typographic / playbill plate** | `[editorial]` `[publication]` Culture, events, manifestos | Extreme poster scale (`64–128px+`), playbill schedules, giant unboxed fact bands, exposed Swiss grid planes |
| **Interactive instrument / workbench** | `[instrument]` SaaS tools, design systems, calculators | Real plain-JS state updates: live sliders, filterable ledgers, token contrast matrices, computed outputs |
| **Orthogonal schematic / Tufte data visual** | `[instrument]` `[publication]` Infrastructure, finance, telemetry | Layered inline SVG with hairline grids, `<pattern>` hatching, leader lines, target bands, filled encoding and extremum callouts |

---

## 5. Photo Rhythm (Frame ↔ Breath ↔ Tactile Object) `[editorial]` `[publication]`

Photography is structural architecture, not postage stamps dropped into grey
boxes.

- **Shoot a series, never one lonely postcard:** when `image-generator` is
  available for `editorial`, generate `3–5` cohesive frames under one Lighting
  Bible (`visual-concepts.md`)—establishing hero, tactile macro, living
  presence, closing threshold.
- **Alternate three rhythmic modes across acts:**
  1. **Frame (Immersion):** full-bleed `100svh` hero, viewport-bleeding edge
     crop, or asymmetric `7fr / 5fr` photo diptych—no identical `1px` frames
     around every image.
  2. **Breath (Typographic / Tonal Pause):** a tight contrasting dark, paper or
     chromatic band carrying 3–4 monumental facts, a manifesto line, or a bold
     playbill schedule.
  3. **Tactile Object (Action):** the interactive centerpiece or concise
     invitation card seated directly in the artifact's material world.
- **Text over photography (structural contrast, zero timidity):**
  - Prompt a calm/dark negative-space zone directly into the generated image.
  - Place a directional optical gradient scrim (`linear-gradient(to top,
    rgba(0,0,0,0.78) 0%, rgba(0,0,0,0.34) 45%, rgba(0,0,0,0) 78%)`) between
    `<img>` and overlaid text so the photograph breathes while contrast holds
    `>= 4.5:1` / `>= 3:1` everywhere—never retreat to a timid `50/50` split out
    of fear of overlaying type.

---

## 6. Scroll arc, grid choreography & tonal chapters

Never repeat the same column grammar, background tone and `1px` divider across
every band. Align varying column structures (`1` → `2` → asymmetric `5fr / 7fr`
→ full-bleed) to **shared vertical guide rails**.

### Scroll arc by regime

- **`[editorial]` (3–5 collected dramatic acts, `~2200–3600px`):**
  1. **Threshold (Full-bleed hero / poster):** `100svh` atmospheric plate or
     monumental headline anchored to a live bottom horizon fact strip.
  2. **Tactile centerpiece or balanced 2-col story:** domain-native object or
     narrative spread (`5fr / 7fr`) on deep or contrasting ground—zero blank
     right half.
  3. **Tonal turn / Photo essay & monumental facts:** switch polarity
     (`.chapter-paper` or `.on-dark` or `.band-chromatic`) for an asymmetric
     photo diptych + giant unboxed numbers (`24` · `1,420` · `0`).
  4. **Playbill / Poster schedule or clear entry options:** full-width bold
     typographic schedule or tactile club cards—never Airtable filters or 3-col
     `Monthly / Annual` pricing.
  5. **Threshold closing (and intentional finale, if a footer fits):** invitation
     card / decisive single CTA paired with closing architectural plate—omit
     chrome if the piece ends cleanly on its own, or close with a deliberate
     colophon aligned to the page's grid (one quiet demo line at the bottom if
     applicable).

- **`[instrument]` (task-first operational flow):**
  1. **Live operational surface above the fold:** primary instrument, active
     ledger or workspace with compact `48–56px` command chrome.
  2. **Compressed spec / KPI rail:** hairline-ruled metrics with `tabular-nums`
     and zero box clutter.
  3. **Interactive proof / configurator (`0.38fr / 0.62fr` or `280px / 1fr`):**
     live controls paired directly with computed state or annotated SVG plate.
  4. **Structured comparison / ruled ledger:** dense filterable rows, inline
     sparklines and status badges (word + lightness, never hue alone).
  5. **Focused footer / export bar:** clean primary action or token export.

### Through-line cohesion, tonal chapters & optional chrome
- **One authored world, never a patchwork quilt:** commit `~65–80%` of the piece
  to one unmistakable primary ground and material family (with subtle tonal
  steps inside that family), stitched top-to-bottom by continuous vertical grid
  axes and shared rule/type DNA. Use **at most 1–2 deliberate contrast pivots**
  (`.on-dark`, `.chapter-paper`, `.band-chromatic`) at genuine narrative turns—
  never stack 3–4 competing hue worlds edge-to-edge so sections feel like
  separate mini-sites glued together.
- **No afterthought header or footer (omit freely when unneeded):** not every
  artifact needs a top nav bar or bottom footer—posters, focused interactive
  pieces, single-screen tools and immersive galleries are often strongest
  without them. Whenever a header or footer IS warranted, design it with the
  same grid alignment, typographic conviction and material craft as the main
  stage—never bolt on a boilerplate text-left / 4-tiny-links-right strip or a
  cramped leftover 3-column text band.
- Re-declare every dependent surface, ink, muted, border and accent token
  inside each alternate scope (`>= 4.5:1` / `>= 3:1`).
- **Tonal transition asymmetry:** dark chapters on light pages feel effortless;
  inside `dark-precision` tools, avoid blinding full-width `#ffffff` slabs—use
  elevated dark slate (`oklch(21–28%)`) or archival warm paper
  (`oklch(88–92%)`) for deliberate editorial relief.
- **Zero layout shift on interactive states (`tab-layout-shift`):** never let
  switching tabs, stepping playback or varying commentary length shift
  `[role="tablist"]` or stretch/jump an adjacent paired stage (board, preview,
  diagram, configurator). Use `align-items: start` (not `stretch`) on paired
  flex/grid spreads, avoid `justify-content: space-between` inside paired
  stages, and reserve `min-height` matching the tallest panel/commentary state
  so surrounding geometry stays locked.

---

## 7. Materiality & escaping Slop 1.0 + Slop 2.0 gravity

Left unguided, layouts collapse into one of **two lowest-common-denominator
attractors**: white `#fff` + blue pill SaaS cards (Slop 1.0) OR flat oatmeal
beige `#F3F2EC` + white `1px` boxes + colored-italic serif + `200px` empty gaps
(Sterile Slop 2.0).

Before accepting either habit, test a committed world from
`library/directions.md`:
- **Hospitality, clubs, dining, bars, evening culture, heritage craft:**
  `nocturnal-tactile` (deep walnut/charcoal, bottle-green baize, warm brass,
  35mm tungsten photo series, rare `.chapter-paper` spread).
- **Culture, exhibitions, studios, architecture, bold consumer brands:**
  `editorial-cinema` (full-bleed photo-cinema, `64–128px+` poster type,
  playbill schedules, strong chromatic/dark bands).
- **Conferences, design systems, bold launches:** `chromatic-swiss` (full-bleed
  saturated brand planes, exposed grid, zero shadows).
- **Flagship hardware, automotive, optics, spatial software:**
  `atmospheric-spatial` (dark cinema frames, restrained optical glass strictly
  over live imagery, crisp `.chapter-light` spec turns).
- **Precision consoles, audio/video tools, developer telemetry:**
  `dark-precision` (obsidian `17%–26%` elevation, `1px` top specular rims,
  amber/lime/red signal accent, tabular readouts).
- **Architectural objects, ateliers, stationery:** `tactile-architectural`
  (limestone ground, crisp `0–2px` geometry, espresso ink, balanced spreads).
- **Indie art, experimental archives, manifestos:** `brutalist-experimental`
  (full-ink `1.5–2px` rules, extreme scale, monospace body).

Choose `modern-minimal`, `human-approachable`, `tech-utility` or
`editorial-monocle` only when that exact restraint beats the bolder world for
the brief.

---

## 8. Pre-ship art-director audit (`overview-1440.png`, `overview-390.png` + `compositionProfile`)

Inspect **`overview-1440.png`** and **`overview-390.png`** (whole desktop &
mobile pacing at a glance), every 1:1 strip (`frame-1440-s*.png`,
`frame-390-s*.png`) and `compositionProfile` (`whitespaceStats`, `mobile`,
`sectionBackgrounds`, `images`) in `summary.json`:

1. **Cold-Blood Test:** Place `frame-1440-s1.png` mentally next to Aesop, A24,
   Stripe, Teenage Engineering or Pentagram. Does it pull you inside in 1
   second? *(In `editorial`, "neat and tidy" = FAIL → recut.)*
2. **Contact-Sheet Test (`overview-1440.png`):** At thumbnail scale, does the
   whole site show deliberate pacing—full-bleed frames, dark/light/color turns,
   shifting column rhythm and scale—or uniform filing drawers?
3. **Dead-Void & Graphic-Mass Test (`overview-1440.png` + `whitespaceStats`):**
   Zero `160–200px` blank flat gaps, zero one-legged `64ch` headers with empty
   right halves, zero lonely floating hero columns beside tall widgets, and
   collected length (`~2200–3600px` for focused landings) with confident mass.
4. **Logo-Off, Widget-Off & Alien-Organ Test:** Hide logo + remove the main
   widget—does the visual world still stand? Confirm zero alien SaaS organs in
   `editorial` (no header theme toggle, `Showing N of N` filters, unasked
   calculators, 3-col Monthly/Annual pricing, raw `<select>`, inline `(demo)`
   stamps).
5. **Photo-Greed & Tonal-Fidelity Test (`images` / `sectionBackgrounds` + `advisory: planned-chapter-missing`):**
   In `editorial` with a generator, `>= 3` cohesive frames in one light, hero
   image never trapped in a small box below fold, and every contrast chapter
   promised in `tonalPlan` visibly delivered.
6. **Squint & optics check:** Squint at 1:1 PNGs—do three hierarchy masses
   separate cleanly, do shadows share one light angle (or crisp top rims on
   dark) without dark-mode halation, and do borders avoid `1 + 1 = 3` stacking?
