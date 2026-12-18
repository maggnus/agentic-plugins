# Composition, art direction & spatial choreography

Universal compositional rules that separate authored studio work from generic
template output. While `typography.md` governs letterforms and `color.md`
governs palette mechanics, this guide governs **what holds the frame together**:
visual world, focal tension, signature centerpiece, grid choreography,
tonal pacing, and tactile finish.

> Delivered automatically in the core craft stack by `scripts/craft-guide.mjs`
> for every library entry. Scripts verify contrast, overflow, and token
> bindings; art-direction judgment happens on rendered 1:1 PNGs before shipping.

---

## 1. Art-direction thesis & visual world

Strong interfaces inhabit a specific **visual world** derived from the subject's
real physics, culture, or ritual of use — never from a generic "modern SaaS"
default.

Before choosing tokens or grid tracks, derive a four-part visual thesis:

| Step | Question to answer | Concrete example |
|---|---|---|
| **Subject** | What does this product actually do or measure? | Battery storage dispatch console; specialty coffee roastery; Swiss audio synthesizer |
| **Physical referent** | What real-world object, publication, instrument, or space shares its rigor? | Substation mimic panel; Japanese field-notes monograph; anodized hardware faceplate |
| **Material grammar** | Which surfaces, edges, dividers, and ink density belong to that referent? | Matte obsidian chassis, 1px tick rules, amber LED signal; uncoated limestone paper, hairline folio rules, oxblood ink |
| **Structural rule** | What recurring spatial law makes every band feel from the same hand? | Left 280px pinned spec rail + live canvas; strict 12-column Swiss poster grid with full-bleed chromatic chapter breaks |

### The logo-off test

Cover the wordmark, logo, and brand name in the rendered screenshot. Show the
image to a colleague for two seconds. Can they immediately name the domain,
audience, and emotional register?

- **Pass:** The palette temperature, type voice, density, and focal object
  unmistakably belong to this domain (e.g., an acoustic studio tool cannot be
  mistaken for an insurance form).
- **Fail:** Replacing three nouns turns the screen into any AI startup, agency,
  or generic admin template. If it fails, sharpen the physical referent and
  rebuild the focal centerpiece — never try to rescue a generic shell with
  decorative badges or extra gradients.

---

## 2. The 1-second focal test & first-screen anatomy

At `1440×900` (and `390×844` on mobile), the viewer's eye must lock onto
**one unambiguous entry point within one second**, then travel cleanly to
context and action without scanning across competing boxes.

### First-screen anatomy by genre

- **Editorial, marketing, brand, monograph:** Establish decisive **scale
  tension** — typically **`3.5×–6×`** between the primary display headline or
  focal numeral and body copy (e.g., `64–96px` display over `16–18px` body),
  or pair a tight display thesis with one commanding full-bleed subject visual.
  Anchor the opening screen around three elements at most: dominant focal
  anchor → crisp factual proof/subhead (`<= 2` sentences, `<= 56ch`) → one
  primary action.
- **Operational tools, dashboards, workbenches:** Skip marketing banners. Make
  the **live operational surface** the 1-second dominant — primary time-series
  instrument, dispatch schematic, active table/ledger, or interactive
  workspace — framed by a compact, quiet command chrome (`48–56px` bar or
  narrow rail) and high-contrast tabular KPIs.

### Rejecting the "polite centered stack"

Default layouts often fall into the **polite centered trap**: a centered pill
badge, centered 2-line medium headline (`36–40px`), centered 3-line grey
paragraph, two side-by-side centered buttons, and three identical white cards
peeking from the bottom fold.

Break this inertia deliberately:
1. **Commit to a strong anchor edge or asymmetric split** (flush-left monumental
   headline against a right-hand live instrument or cropped frame; or a bottom-
   anchored headline over a full-bleed visual plate).
2. **Eliminate pre-headline badge clutter.** Only use an eyebrow/kicker when it
   carries concrete metadata (issue number, model revision, live system status,
   location/date) — never a floating pill saying `"New • AI-Powered Platform"`.
3. **Earn the bottom fold.** Let the primary artifact, schematic, or first row
   of real data occupy the first screen rather than three vague feature tiles.

---

## 3. The signature centerpiece

Every serious design artifact needs **at least one signature centerpiece** — a
dominant, domain-specific visual or interactive object that could not physically
exist on a competitor's page.

| Centerpiece archetype | Best suited for | What makes it authentic |
|---|---|---|
| **Interactive instrument / configurator** | Product tools, pricing, engineering SaaS, design systems | Real state updates in JS: sliders, live calculators, theme/density switches, or filterable outputs with immediate computed feedback |
| **Orthogonal schematic / blueprint plate** | Infrastructure, hardware, energy, architecture, developer systems | Layered inline SVG with crisp 1px grid or `<pattern>` hatching, orthogonal signal/flow lines, calibrated node ticks, and margin callout labels |
| **Live Tufte data visual** | Dashboards, reports, finance, telemetry, clinical docs | Hairline reference grid, target/tolerance bands, `>= 12` real plotted points, filled encoding, extremum annotations, and tabular figures |
| **Monumental typographic plate** | Editorial, monographs, manifestos, posters, cultural brands | Extreme display scale, deliberate weight/italic contrast, hairline folio rules, hanging numerals, and architectural whitespace |
| **Art-directed subject frame** | Flagship products, hospitality, architecture, consumer brands | Real localized photography or studio product visual with disciplined aspect ratio, honest cropping, and unified lighting/tone |

### The swap-product test

Ask: *If I kept the exact layout and SVG/UI structure of this centerpiece and
swapped only the text labels, could it sell a completely unrelated product?*
If yes, it is decorative scaffolding, not a centerpiece. Replace it with real
domain mechanics: an actual acoustic curve, real grid load dispatch bars, a live
token contrast matrix, or real architectural elevations.

---

## 4. Spatial tension, asymmetry & grid choreography

Symmetric `50/50` splits and uniform `repeat(3, 1fr)` grids create visual
stasis. Tension comes from **measured asymmetry anchored to shared rails**.

### Live asymmetric proportions

Prefer ratios with clear primary/secondary dominance over equal halves:

| Track ratio | Spatial effect | Ideal pairing |
|---|---|---|
| `0.38fr / 0.62fr` (Asymmetric editorial split, ~2:3) | Editorial authority + generous proof canvas (clean asymmetry, no `φ` mystique) | Thesis / chapter index on left; schematic, specimen, or live workbench on right |
| `5fr / 7fr` | Balanced tension without starving the narrow track | Sticky specification column + scrolling case narrative or component showcase |
| `1.15fr / 0.85fr` | Subtle forward lean for high-density views | Primary chart / main feed + secondary inspector or alert rail |
| `280px / 1fr` (or `240px / 1fr`) | Fixed instrumental anchor + fluid canvas | Sidebar metadata, filter stack, or pinned TOC + elastic main workspace |
| `7fr / 3fr` (Margin-note rail) | Print monograph / Tufte sidenote choreography | Flowing body column (`58–68ch`) + right-margin captions, citations, or mini-charts |

### Shared vertical guide rails

Even when adjacent bands change column counts (`1` → `2` → `4` → asymmetric),
their **key vertical edges must align on a shared underlying grid** (e.g., a
12-column rail or consistent container max-width and gutter). When a hairline
divider, headline start, and table left edge snap to the same vertical axis
across three bands, the page reads as engineered architecture rather than
stacked blocks.

### Whitespace, visual field & perceptual rhythm

Negative space is **load-bearing material** governed by visual perception:
- **Positive Space (Alexander) & *Ma* (Kenya Hara):** empty gaps must hold clean intentional shapes — never ragged leftover scraps. Pair `96–160px` architectural pauses (`--space-10`–`--space-12`) with tight operational zones (`8–12px` gaps, `36–40px` rows) and `35–45%` open counterweights.
- **Local Symmetries, Echoes & Roughness (Alexander):** build asymmetric pages from locally symmetric modules, echo consistent radii/proportions across bands, and let real copy shape rhythm (*Roughness*) instead of identical stamped cells.
- **Arnheim's field of forces & anisotropy:** balance *visual weight* (area × contrast × chroma × isolation), not mirror symmetry. Vertical gravity weights the top and demands bottom support — place the **optical center `3–5%` above geometric center**; in LTR, the **right edge feels heavier** than the left.
- **Logarithmic spacing (Weber–Fechner):** use non-linear steps (`4, 8, 12, 16, 24, 32, 48, 64, 96`) so intra- and inter-group gaps remain perceptibly distinct.
- **Information reduction (Tufte / *Refactoring UI*):** *Labels are a last resort* (let formatting and units speak); *Emphasize by de-emphasizing* neighbors first; use *Small Multiples* on one shared scale instead of an overcrowded multi-series chart.

### Optical alignment & typographic finish

Correct where Euclidean math disagrees with the eye:
- **Baseline / cap-height alignment:** align display numerals beside small uppercase labels by baseline or optical cap-height (`padding-top: 0.25em`), not naive vertical centering.
- **Hanging punctuation & chapter numbers:** outdent opening quotes or section numerals (`01`, `02`) into the left margin so the text stem stays straight.
- **Optical area compensation & glyph center:** circles/diamonds fill less area than squares — scale them **`+8–12%` larger** beside square marks; outlined shapes read lighter than solid fills. Nudge triangular play/arrow glyphs `1–2px` right of geometric center.

---

## 5. Section rhythm & tonal choreography

Monotony kills attention faster than density. **Never place three uniform card
grids in a row** — and rarely even two. Alternate structural grammar, density,
and visual temperature between consecutive bands.

### Band grammar alternation

Compose multi-section pages as a sequence of contrasting architectural chapters:

1. **Opening plate (Hero / Live Instrument):** Asymmetric split or full-bleed
   focal centerpiece with immediate 1-second hierarchy.
2. **Compressed factual strip:** Hairline-ruled specification rail, live metrics
   ledger, or numbered index — zero boxes, pure typographic precision.
3. **Interactive proof or schematic band:** Live configurator, filterable matrix,
   or annotated SVG system plate (`0.38fr / 0.62fr`).
4. **Tonal climax / chapter break:** Full-bleed dark (`.on-dark`) or bold
   chromatic chapter band (when justified by the visual world) hosting a
   manifesto quote, flagship visual, or decisive comparison.
5. **Structured detail / comparison:** Ruled table with `tabular-nums`, inline
   sparklines, or editorial sidenote spread (`7fr / 3fr`).
6. **Quiet, decisive closing:** Single focused action or colophon — never a
   bloated four-column link farm unless the domain truly requires it.

### Intentional tonal chapters

Light pages do not have to stay pale top to bottom, and dark tools do not have
to be uniformly black. Use **tonal shifts for narrative turns**:
- Switch surface lightness (`--bg` → stepped `--surface` → deep `.on-dark` or
  brand-chromatic plate) at genuine chapter boundaries: problem → system proof,
  overview → flagship showcase, or editorial narrative → interactive studio.
- Re-declare every dependent surface, ink, muted, border, and accent token
  inside the alternate scope so contrast stays `>= 4.5:1` / `>= 3:1` everywhere.
- Avoid random zebra-striping (`light / dark / light / dark` every section);
  one or two high-conviction tonal chapters carry far more weight than five.
- **Tonal transition asymmetry:** dark chapters on light pages feel comfortable, whereas abrupt full-width `#ffffff` slabs inside `dark-precision` tools cause visual flash. On dark instruments, prefer elevated dark slate (`oklch(21–28%)`) or framed muted paper (`oklch(86–91%)`), reserving full-width `.chapter-light` for deliberate daylight editorial turns.

---

## 6. Materiality & craft finish (distinct from AI slop)

Restraint does not mean sterile flatness, and richness does not mean neon
ornament. Distinguish **cheap AI gloss** from **authentic materiality**:

| Dimension | Cheap AI gloss (avoid) | Authentic craft finish (pursue) |
|---|---|---|
| **Dividers & grids** | Heavy grey drop-shadows around every box; thick colored left borders on rounded cards | Crisp `1px` hairline rules (`var(--border)`), calibrated scale ticks, subtle drafting/dot grids strictly inside technical schematics |
| **Depth & shadow** | Colored neon glows (`box-shadow: 0 0 32px purple`), foggy single-layer grey blurs | Monotonic `oklch()` lightness steps (`--bg` → `--surface` → `--surface-2`) + physical two-layer shadow (tight contact occlusion + soft ambient penumbra) |
| **Surface light** | Arbitrary two-stop purple/cyan hero washes | Directional top-edge `1px inset` specular highlight on dark hardware panels (`oklch(1 0 0 / 0.08)`), tactile uncoated paper warmth, or crisp architectural stone |
| **Corner radii & buttons** | Default `12px` everywhere, mismatched nested curves, off-center button labels | Genre radii `0px` (Swiss) / `4–6px` (modular) / `12–16px` (tactile); concentricity (`R_outer = R_inner + pad`) matters at `R >= 12px`, `pad <= 16px`, not small `4–6px` corners with `24–36px` padding; two radius classes (`6px` header + `pill` hero) are valid. Button heights — dense desktop (`>= 1024px`): `34–38px` compact chrome/header, `36–40px` standard CTA, `48px` flagship hero CTA; touch widths (`<= 768px`): strictly `>= 44×44px` (never trigger blocking `review/small-target`); `padX/padY = 1.5–1.9×` |
| **Micro-interactions** | Bouncy `scale(1.08)` hover jumps, floating animations on static cards, greyed-out hover text | Honest mechanical response: `1px` active press travel, crisp border/surface lightness shift (`±0.06–0.12` in OKLch `L`), instant stateful feedback |
| **Data & graphics** | Floating decorative blobs, generic wavy dividers, emoji icons (`✨🚀`) | Information-bearing geometry: monoline `1.5–1.75px` SVG marks, calibrated gauges, filled Tufte charts, real localized photography |

---

## 7. Escaping safe-SaaS gravity

Left unguided, design generation gravitates toward a single lowest-common-
denominator attractor: **white `#ffffff` canvas + slate grey text + teal/blue
pill button + rounded shadow cards**. That palette is appropriate for a narrow
slice of clean software, yet actively weakens dozens of stronger domains.

Before accepting a pale white-and-blue canvas, test whether a stronger visual
world from `library/directions.md` unlocks the subject better:

- **Precision instruments, developer consoles, audio/video tools, pro telemetry:**
  Test **`dark-precision`** — obsidian/anthracite chassis (`oklch(17%–26%)`),
  1px hairline rules, monospace readouts, and a single high-visibility signal
  accent (amber, signal red, acid lime, or ice cyan — never default indigo).
- **Architecture, industrial objects, ateliers, stationery, craft goods:**
  Test **`tactile-architectural`** — mineral limestone/stone canvas
  (`oklch(93.5% 0.008 85)`), disciplined architectural grid, ink-deep typography,
  and grounded material accents (brass, oxblood, forest, cobalt) distinct from
  generic pastel-beige templates.
- **Conferences, brand launches, design systems, bold editorial manifestos:**
  Test **`chromatic-swiss`** — modular International Typographic grid where full-
  bleed saturated brand chapters (cobalt, vermilion, ochre, forest) act as
  structural architecture alongside monumental sans typography.
- **Flagship hardware, automotive, optics, spatial product narratives:**
  Test **`atmospheric-spatial`** — cinematic pacing, commanding full-bleed
  product frames, restrained optical glass strictly over live imagery/canvas,
  and deliberate typographic pauses.
- **Art platforms, independent studios, experimental archives:**
  Test **`brutalist-experimental`** — exposed `1.5–2px` full-ink rules, extreme
  scale contrast, and unapologetic structural honesty.

Choose white/light minimalism (`modern-minimal`, `editorial-monocle`,
`human-approachable`, `tech-utility`) **only when it genuinely beats the bolder
alternative for the brief** — never out of habit.

---

## 8. Pre-ship art-director audit (on 1:1 PNGs)

After `verify.mjs` confirms zero technical errors, inspect every rendered PNG
with an art director's eye:

1. **1-second test:** Does one single focal anchor claim the eye immediately at
   `1440×900` and `390×844`?
2. **Logo-off test:** Hide the brand name — is the subject's visual world still
   unmistakable?
3. **Centerpiece check:** Is there at least one authentic, domain-specific
   visual or interactive centerpiece that passes the swap-product test?
4. **Scale & rhythm check:** Is there genuine display-to-body tension and varied
   band grammar (no consecutive uniform card grids)?
5. **Alignment & air check:** Do major sections lock onto shared vertical rails,
   and does whitespace read as intentional structure rather than empty leftover?
6. **Safe-SaaS check:** If the render looks merely "neat and polite," execute
   one targeted creative-elevation pass (sharper typography scale, stronger
   centerpiece, bolder tonal break, or tighter optical alignment) and re-run
   `verify.mjs`.
7. **Squint / blur test & Positive Space *(visual judgment, not auto-check)*:**
   Squint at the 1:1 PNG — do three hierarchy masses separate cleanly, do
   circles/squares balance in optical area, and do gaps hold clean shapes
   (*Positive Space*/*Ma*)?
8. **Light, polarity & irradiation optics *(visual judgment, not auto-check)*:**
   Do shadows share one light angle with tinted penumbras (or crisp top rims on
   dark), avoid dark-mode halation bloom, and obey double-contrast without
   `1 + 1 = 3`?
