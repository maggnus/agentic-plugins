# Direction library

Eleven contrasting visual worlds for briefs without an active design system or
brand source. These are artistic anchors, not mandatory templates: derive each
artifact's tokens, light and proportions from its own subject and record what
you borrowed. Never infer colors or fonts from a business name alone. Bind exact
values only when the user explicitly picks a direction unchanged; otherwise the
authored visual contract wins.

## Editorial, hospitality & cultural worlds (`regime: "editorial"`)

### Nocturnal Tactile / Evening Hospitality & Craft Salon  `(id: nocturnal-tactile)`

**Mood:** Intimate after-hours materiality built on warm shadows, dark walnut, bottle-green baize, brushed brass and rare uncoated paper spreads. Warm tungsten lighting and a cohesive 35mm photographic series replace sterile white boxes and SaaS chrome. Ideal for private clubs, restaurants, wine bars, boutique hotels, cultural salons, roasteries and heritage craft brands.

**References:** A24 editorial experiences, Aesop evening architecture, Balthazar & Bemelmans atmosphere, Cereal dark spreads, tactile Japanese jazz kissaten.

**Palette example:**

```css
:root {
  --bg:            oklch(15% 0.012 55);    /* warm espresso-charcoal */
  --surface:       oklch(20% 0.024 158);   /* deep bottle-green baize */
  --surface-2:     oklch(24% 0.016 58);    /* smoked walnut */
  --fg:            oklch(93% 0.014 82);    /* warm ivory parchment */
  --fg-2:          oklch(80% 0.015 80);
  --muted:         oklch(68% 0.014 78);
  --border:        oklch(93% 0.014 82 / 0.14);
  --border-strong: oklch(93% 0.014 82 / 0.34);
  --accent:        oklch(74% 0.105 82);    /* aged brushed brass */
  --accent-on:     oklch(15% 0.012 55);

  --font-display: 'Cormorant Garamond', 'Iowan Old Style', Georgia, serif;
  --font-body:    'IBM Plex Sans', 'Onest', -apple-system, BlinkMacSystemFont, sans-serif;
  --font-mono:    'IBM Plex Mono', ui-monospace, Menlo, monospace;
}

.chapter-paper {
  --bg:            oklch(92% 0.018 82);    /* archival scoresheet / menu paper */
  --surface:       oklch(96% 0.012 82);
  --surface-2:     oklch(88% 0.020 80);
  --fg:            oklch(17% 0.016 55);
  --fg-2:          oklch(32% 0.016 58);
  --muted:         oklch(45% 0.014 60);
  --border:        oklch(17% 0.016 55 / 0.16);
  --border-strong: oklch(17% 0.016 55 / 0.42);
  --accent:        oklch(31% 0.068 158);   /* deep bottle green */
  --accent-on:     oklch(96% 0.012 82);
}
```

**Posture:**
- full-bleed evening photography (`3–5` cohesive tungsten-lit frames, subtle film grain `opacity <= 0.06`) with directional optical scrims supporting monumental display type—never trap the hero image in a `1px` card below the fold
- dark polarity is atmospheric lighting, not a mode toggle: omit any light/dark switch in the header; build dramatic pacing by breaking into one archival `.chapter-paper` photo/schedule spread
- tactile physical centerpieces (tables, boards, score sheets, tasting cards, playbill schedules) resting directly on dark baize or walnut rather than white office boxes
- avoid dot-separated mono eyebrows paired with colored-italic serif cliches; let scale, lighting and warm material depth carry the voice

### Editorial Cinema / Full-Bleed Photo-Cinema & Bold Poster  `(id: editorial-cinema)`

**Mood:** High-conviction visual theatre combining edge-to-edge photography, monumental poster typography (`64–128px+`), decisive saturated or deep-ink chapter breaks and bold graphic mass. Replaces cautious cards and spreadsheet tables with playbill schedules, full-bleed diptychs and architectural pacing. Built for cultural venues, creative studios, exhibitions, architecture practices and flagship consumer brands.

**References:** Pentagram cultural identities, Studio Dumbar, Cereal Magazine, Leica editorial monographs, Polestar campaign storytelling.

**Palette example:**

```css
:root {
  --bg:            oklch(96.5% 0.004 95);
  --surface:       oklch(100% 0 0);
  --surface-2:     oklch(93.0% 0.006 95);
  --fg:            oklch(13% 0.008 95);
  --fg-2:          oklch(28% 0.010 95);
  --muted:         oklch(44% 0.008 95);
  --border:        oklch(13% 0.008 95 / 0.18);
  --border-strong: oklch(13% 0.008 95);
  --accent:        oklch(50% 0.19 26);     /* poster vermilion; alt: deep cobalt, forest, oxblood */
  --accent-on:     oklch(99% 0.002 95);

  --font-display: 'Golos Text', 'Space Grotesk', 'Helvetica Neue', sans-serif;
  --font-body:    'IBM Plex Sans', 'Onest', -apple-system, BlinkMacSystemFont, sans-serif;
  --font-mono:    'IBM Plex Mono', ui-monospace, Menlo, monospace;
}

.on-dark {
  --bg:            oklch(13% 0.008 260);
  --surface:       oklch(19% 0.010 260);
  --surface-2:     oklch(24% 0.012 260);
  --fg:            oklch(96% 0.004 95);
  --fg-2:          oklch(82% 0.006 95);
  --muted:         oklch(68% 0.006 95);
  --border:        oklch(96% 0.004 95 / 0.18);
  --border-strong: oklch(96% 0.004 95);
  --accent:        oklch(68% 0.17 28);
  --accent-on:     oklch(13% 0.008 260);
}

.band-chromatic {
  --bg:            oklch(46% 0.18 26);
  --surface:       oklch(40% 0.16 26);
  --surface-2:     oklch(52% 0.18 26);
  --fg:            oklch(99% 0.003 95);
  --fg-2:          oklch(93% 0.014 85);
  --muted:         oklch(88% 0.022 80);
  --border:        oklch(99% 0.003 95 / 0.30);
  --border-strong: oklch(99% 0.003 95);
  --accent:        oklch(99% 0.003 95);
  --accent-on:     oklch(32% 0.14 26);
}
```

**Posture:**
- open on a `100svh` full-bleed photographic plate or monumental poster headline (`clamp(56px, 7.5vw, 124px)`, tight `-0.03em` tracking) anchored to a live horizon bar—never a polite centered stack or timid 50/50 split
- compose the page in `3–5` tight, contrasting acts (`~2200–3600px` total desktop height): full-bleed frame → dark or chromatic fact/playbill band → asymmetric photo diptych → decisive closing threshold
- confident graphic mass: crisp `1.5px` structural rules, bold flat color planes, full-bleed edge crops and balanced two-column spreads with zero empty right-hand voids
- replace SaaS tables and filter bars with poster playbills and clean typographic indexes

### Chromatic Swiss / International Typographic Style — Müller-Brockmann / Stripe Sessions / Figma Config  `(id: chromatic-swiss)`

**Mood:** Bold modular poster architecture where saturated brand color acts as structural mass rather than timid decoration. Full-bleed chromatic chapters (signal cobalt, vermilion, ochre, or deep forest paired with crisp black and white), monumental neo-grotesk typography, and exposed mathematical grid divisions. Ideal for conferences, flagship launches, design-system monographs, and bold cultural or brand sites.

**References:** Josef Müller-Brockmann posters, Stripe Sessions, Figma Config, Pentagram editorial identities, Swiss railway timetables.

**Palette example:**

```css
:root {
  --bg:            oklch(94.6% 0.004 250);
  --surface:       oklch(100% 0 0);
  --surface-2:     oklch(97.3% 0.003 250);
  --fg:            oklch(14% 0.010 250);
  --fg-2:          oklch(30% 0.012 250);
  --muted:         oklch(44% 0.012 250);
  --border:        oklch(14% 0.010 250 / 0.16);
  --border-strong: oklch(14% 0.010 250);
  --accent:        oklch(44% 0.18 262);  /* signal cobalt; alt: vermilion (28), deep forest (152), ochre (82) */
  --accent-on:     oklch(99% 0.002 262);

  --font-display: 'Golos Text', 'IBM Plex Sans', 'Helvetica Neue', Arial, sans-serif;
  --font-body:    'Golos Text', 'IBM Plex Sans', -apple-system, BlinkMacSystemFont, sans-serif;
  --font-mono:    'JetBrains Mono', 'IBM Plex Mono', ui-monospace, Menlo, monospace;
}

.band-chromatic {
  --bg:            oklch(41% 0.17 262);
  --surface:       oklch(35% 0.15 262);
  --surface-2:     oklch(46% 0.17 262);
  --fg:            oklch(99% 0.002 262);
  --fg-2:          oklch(93% 0.020 262);
  --muted:         oklch(88% 0.035 262);
  --border:        oklch(99% 0.002 262 / 0.28);
  --border-strong: oklch(99% 0.002 262);
  --accent:        oklch(95% 0.022 245);
  --accent-on:     oklch(28% 0.12 262);
}
```

**Posture:**
- flush-left monumental headlines with tight tracking (`-0.03em`) and strong display-to-body tension (`4×–6×`)
- strict shared vertical grid rails across bands; `0px` corners and sharp `1px–1.5px` structural rules
- 1–2 full-bleed chromatic or deep-ink chapters carrying major narrative turns (schedule peaks, manifesto plates, system breaks) with fully re-declared high-contrast tokens
- zero gradients, zero drop shadows, zero rounded pill clutter — color planes and scale carry the entire drama

### Atmospheric Editorial / Flagship Product — Apple / Polestar / Leica  `(id: atmospheric-spatial)`

**Mood:** Cinematic product storytelling with commanding focal frames, deep obsidian or gallery-bright staging, slow architectural pacing, and crisp typography. Uses controlled depth and rare optical glass strictly over live imagery or interactive scenes — never as floating translucent cards over plain flat backgrounds. Built for flagship hardware, automotive, optics, spatial software, and high-craft product launches.

**References:** Apple flagship product narratives, Polestar, Leica Camera, Teenage Engineering flagship launches, Bang & Olufsen.

**Palette example:**

```css
:root {
  --bg:            oklch(17% 0.006 250);
  --surface:       oklch(21% 0.008 250);
  --surface-2:     oklch(26% 0.010 250);
  --fg:            oklch(96% 0.004 250);
  --fg-2:          oklch(83% 0.006 250);
  --muted:         oklch(71% 0.008 250);
  --border:        oklch(100% 0 0 / 0.12);
  --border-strong: oklch(100% 0 0 / 0.24);
  --accent:        oklch(78% 0.10 225);  /* cool optical ice-blue; alt: Leica red, Polestar amber */
  --accent-on:     oklch(17% 0.010 225);

  --font-display: 'Onest', 'Golos Text', -apple-system, BlinkMacSystemFont, sans-serif;
  --font-body:    'Onest', 'Golos Text', -apple-system, BlinkMacSystemFont, sans-serif;
  --font-mono:    'IBM Plex Mono', 'JetBrains Mono', ui-monospace, Menlo, monospace;
}

.chapter-light {
  --bg:            oklch(94.6% 0.004 250);
  --surface:       oklch(100% 0 0);
  --surface-2:     oklch(97.3% 0.003 250);
  --fg:            oklch(15% 0.008 250);
  --fg-2:          oklch(31% 0.010 250);
  --muted:         oklch(45% 0.008 250);
  --border:        oklch(15% 0.008 250 / 0.14);
  --border-strong: oklch(15% 0.008 250 / 0.36);
  --accent:        oklch(43% 0.10 232);
  --accent-on:     oklch(99% 0.002 232);
}
```

**Posture:**
- one commanding full-bleed product photograph, interactive stage, or high-detail technical visual per chapter with collected vertical pacing
- clean, confident display headlines (`3.5×–5×` body, `-0.025em` tracking) paired with short, concrete technical proof rather than marketing fluff
- rare optical frosted-glass bars (`backdrop-filter: blur(18px)`) used only for floating HUD controls or captions anchored directly over real photography or interactive canvases
- alternate deep cinema chapters with crisp light technical-specification chapters (`.chapter-light`) for dramatic pacing

### Architectural Craft / Material Monograph — Aesop / Vitra / Dieter Rams  `(id: tactile-architectural)`

**Mood:** Quiet physical materiality and architectural permanence. Warm mineral limestone or uncoated stone canvas (`oklch(93.5% 0.008 85)`), disciplined architectural grid, deep espresso-charcoal ink, and grounded mineral accents (forest pine, oxblood, brushed brass, or deep cobalt). Strictly separated from generic beige-terracotta templates by rigid structural geometry, razor-sharp hairlines, and authentic material contrast.

**References:** Aesop retail & digital monographs, Vitra, Dieter Rams / Braun industrial manuals, Japanese print stationery, Kinfolk archival editions.

**Palette example:**

```css
:root {
  --bg:            oklch(93.5% 0.008 85);
  --surface:       oklch(99.0% 0.004 85);
  --surface-2:     oklch(96.3% 0.006 85);
  --fg:            oklch(19% 0.014 75);
  --muted:         oklch(44% 0.012 75);
  --border:        oklch(81% 0.010 85);
  --border-strong: oklch(28% 0.014 75);
  --accent:        oklch(34% 0.065 155); /* deep forest; alt: oxblood, dark brass, cobalt */
  --accent-on:     oklch(99.0% 0.004 85);

  --font-display: 'Cormorant Garamond', 'PT Serif', 'Iowan Old Style', Georgia, serif;
  --font-body:    'IBM Plex Sans', 'Onest', -apple-system, BlinkMacSystemFont, sans-serif;
  --font-mono:    'IBM Plex Mono', 'JetBrains Mono', ui-monospace, Menlo, monospace;
}
```

**Posture:**
- architectural hairline grid (`1px solid var(--border)`), crisp `0–2px` corners, zero soft drop shadows
- deliberate contrast between refined serif or neo-grotesk headings, quiet sans prose, and uppercase mono plate captions (`FIG. 01`, dimensions, material codes)
- pair cohesive material photography or architectural plates with balanced two-column spreads and compressed specification rails — never leave empty right-hand paper voids
- never slip into generic pastel-peach washes or decorative terracotta blobs — keep ink crisp (`L <= 20%`) and geometry unforgivingly aligned

### Brutalist / experimental — Are.na / Yale  `(id: brutalist-experimental)`

**Mood:** Loud type. Visible grid. System sans + a single oversized serif. Deliberate rawness as confidence. Great for art, indie, agency, manifesto pages.

**References:** Are.na, Yale Center for British Art, mschf, Read.cv.

**Palette example:**

```css
:root {
  --bg:      oklch(98% 0.004 240);
  --surface: oklch(100% 0 0);
  --fg:      oklch(15% 0.02 100);
  --muted:   oklch(40% 0.02 100);
  --border:  oklch(15% 0.02 100);
  --accent:  oklch(60% 0.22 25);

  --font-display: 'Times New Roman', 'Iowan Old Style', Georgia, serif;
  --font-body:    ui-monospace, 'IBM Plex Mono', 'JetBrains Mono', Menlo, monospace;
}
```

**Posture:**
- display = serif at extreme sizes (`clamp(80px, 12vw, 200px)`)
- body = monospace — deliberately
- borders are full-strength ink (`1.5–2px`), not muted greys
- asymmetric layouts: one column 70%, the other 30%
- almost no border-radius (`0–2px`), no shadows, no gradients; underlined links carry interaction

## Operational, product & software instrument worlds (`regime: "instrument"`)

### Dark Precision / Studio Instrument — Teenage Engineering / Ableton / Raycast  `(id: dark-precision)`

**Mood:** Dark-by-default studio hardware and precision software instrument. Deep anthracite and obsidian surfaces (`oklch(17%–26%)`), calibrated 1px hairline rules, dense tabular telemetry, tactile rotary/slider controls, and a single high-visibility signal accent (amber, signal red, acid lime, or ice cyan — never default purple/indigo). Built for engineering consoles, audio/video tools, developer platforms, and real-time operational instruments.

**References:** Teenage Engineering dark hardware, Ableton Live, Raycast, Pro Audio DSP plugins, Linear dark.

**Palette example:**

```css
:root {
  --bg:            oklch(17% 0.008 255);
  --surface:       oklch(21% 0.010 255);
  --surface-2:     oklch(26% 0.012 255);
  --fg:            oklch(94% 0.006 255);
  --muted:         oklch(70% 0.010 255);
  --border:        oklch(100% 0 0 / 0.11);
  --border-strong: oklch(100% 0 0 / 0.24);
  --accent:        oklch(78% 0.15 68);   /* amber signal; alt: acid lime, signal red, ice cyan */
  --accent-on:     oklch(17% 0.012 68);

  --font-display: 'IBM Plex Sans', 'Golos Text', -apple-system, BlinkMacSystemFont, sans-serif;
  --font-body:    'IBM Plex Sans', 'Golos Text', -apple-system, BlinkMacSystemFont, sans-serif;
  --font-mono:    'JetBrains Mono', 'IBM Plex Mono', ui-monospace, Menlo, monospace;
}
```

**Posture:**
- monotonic dark surface elevation (`L: 17% → 21% → 26%`, keeping `--bg >= #0f0f0f`) with `1px` translucent white hairlines (`oklch(100% 0 0 / 0.11)`) and a subtle `inset 0 1px 0 oklch(100% 0 0 / 0.06)` top edge on hardware panels
- crisp mechanical radii (`2–6px`), zero foggy neon blurs or purple glow washes
- mono tabular readouts (`font-variant-numeric: tabular-nums`), calibrated scale ticks, LED-style live status dots paired with text labels
- dense interactive controls (segmented switches, faders, toggle matrices, filter rails) with crisp `1px` active press response
- single signal `--accent` reserved strictly for active telemetry, primary control state, and key peaks

### Modern minimal — Linear / Vercel  `(id: modern-minimal)`

**Mood:** Quiet, precise, software-native. System fonts, crisp neutral foundations, and a single focal `--accent` used with restraint (adding status or series colors only when real data or states demand them). The chrome stays quiet while interaction states, focused illustrations, charts, and product moments carry clarity.

**References:** Linear, Vercel, Notion 2024, Stripe docs.

**Palette example:**

```css
:root {
  --bg:      oklch(99% 0.002 240);
  --surface: oklch(100% 0 0);
  --fg:      oklch(18% 0.012 250);
  --muted:   oklch(54% 0.012 250);
  --border:  oklch(92% 0.005 250);
  --accent:  oklch(58% 0.18 255);

  --font-display: 'Space Grotesk', 'IBM Plex Sans', 'Onest', sans-serif;
  --font-body:    -apple-system, BlinkMacSystemFont, 'SF Pro Text', system-ui, sans-serif;
}
```

**Posture:**
- tight letter-spacing on display sizes (`-0.02em`)
- hairline borders only, no shadows except dropdowns/modals
- mono numerics with `font-variant-numeric: tabular-nums`
- sticky frosted nav, content-led layouts with one product illustration, device mockup, or data visualization when it clarifies the product
- economical color system: neutral canvas + one restrained `--accent` for primary actions and active states; introduce a second series hue or status colors only when real data or incidents require them

### Human / approachable — Airbnb / Duolingo systems  `(id: human-approachable)`

**Mood:** Friendly and tactile without the generic cozy canvas. Uses a clean neutral background, product-led color system, generous radii, and clear hierarchy. Good for consumer tools, marketplaces, wellness, education, translation, AI assistants, and indie SaaS when the brand has not supplied a palette.

**References:** Airbnb, Duolingo product surfaces, Miro, Mercury.

**Palette example:**

```css
:root {
  --bg:      oklch(98% 0.004 240);
  --surface: oklch(100% 0 0);
  --fg:      oklch(20% 0.02 240);
  --muted:   oklch(50% 0.018 240);
  --border:  oklch(90% 0.006 240);
  --accent:  oklch(56% 0.12 170);

  --font-display: 'Söhne', 'Avenir Next', -apple-system, BlinkMacSystemFont, system-ui, sans-serif;
  --font-body:    -apple-system, BlinkMacSystemFont, 'SF Pro Text', system-ui, sans-serif;
}
```

**Posture:**
- sans display with strong weight contrast, system body for readability
- comfortable radii (`12–18px`) paired with crisp grid alignment
- restrained `--accent` for primary actions and active states; introduce a secondary/series color or status hues only when real data or system states require them
- subtle elevation only on interactive cards; tasteful gradients/glows allowed for product moments, never as a full-page beige/pastel wash
- use real product screenshots, data, or labelled placeholders

### Tech / utility — Datadog / GitHub  `(id: tech-utility)`

**Mood:** Data-dense, monospace-friendly, dark or light + grid. Made for engineers and operators who want information per square inch, not vibes.

**References:** Datadog, GitHub, Cloudflare dashboard, Sentry.

**Palette example:**

```css
:root {
  --bg:      oklch(98% 0.005 250);
  --surface: oklch(100% 0 0);
  --fg:      oklch(22% 0.02 240);
  --muted:   oklch(50% 0.018 240);
  --border:  oklch(90% 0.008 240);
  --accent:  oklch(58% 0.16 145);

  --font-display: 'IBM Plex Sans', 'Golos Text', 'Onest', sans-serif;
  --font-body:    -apple-system, BlinkMacSystemFont, 'IBM Plex Sans', 'Segoe UI', system-ui, sans-serif;
  --font-mono:    'JetBrains Mono', 'IBM Plex Mono', ui-monospace, Menlo, monospace;
}
```

**Posture:**
- sans display + sans body (one family) is OK here — utility trumps editorial
- tabular numerics everywhere, mono for code / IDs / hashes
- dense tables with hairline borders, no row striping
- inline status pills (success / warn / danger) with restrained tinted backgrounds
- avoid: hero images, oversized headlines, marketing copy — show the product instead

## Publication & long-form print worlds (`regime: "publication"`)

### Periodical Monograph — Monocle / FT Weekend  `(id: editorial-monocle)`

**Mood:** Long-form print periodical for essays, literary magazines, investigative reports and archival publications (`regime: "publication"`). Disciplined paper-and-ink reading rhythm, commanding serif headlines, hanging numerals and curated editorial plates. Do NOT use this as a generic landing template for clubs, hospitality, SaaS, commerce or product sites (use `nocturnal-tactile`, `editorial-cinema`, `chromatic-swiss` or `atmospheric-spatial` instead).

**References:** Monocle print spreads, The Financial Times Weekend, NYT Magazine, It's Nice That.

**Palette example:**

```css
:root {
  --bg:      oklch(98% 0.004 95);
  --surface: oklch(100% 0.002 95);
  --fg:      oklch(18% 0.018 70);
  --muted:   oklch(46% 0.012 70);
  --border:  oklch(86% 0.008 95);
  --accent:  oklch(48% 0.12 28);

  --font-display: 'Iowan Old Style', 'Charter', Georgia, serif;
  --font-body:    -apple-system, BlinkMacSystemFont, 'Segoe UI', system-ui, sans-serif;
}
```

**Posture:**
- serif display, clean sans or book-serif body (`58–68ch` reading measure), mono strictly for datelines, folio numbers and figure captions
- let typographic hierarchy, margin notes and hairline folio rules structure the essay — never turn a periodical into stacked white `1px` dashboard boxes
- pair prose with `2–4` purposeful photographic plates or diagrams paced across spreads, breaking monotony with pull quotes or one dark/tonal editorial insert
- keep ink crisp and contrast decisive; never default to lifeless oatmeal cards or colored-italic headline cliches

## Compositional proportions & section alternation

Never stack three uniform card grids—or six identical boxed sections—in a row. Alternate structural grammar across consecutive acts:

- **Full-Bleed Hero Plate (`100svh`, `[editorial]`):** edge-to-edge photograph with built-in negative-space zone, directional optical gradient scrim, monumental bottom- or edge-anchored display type, and a compact horizon fact strip pinned to the base.
- **Photo Diptych / Triptych (`7fr / 5fr` or asymmetric spread, `[editorial]` `[publication]`):** pair contrasting crops (tactile macro beside vertical architectural detail) with crisp edge alignment and zero uniform `1px` card borders.
- **Playbill / Poster Schedule (`[editorial]`):** full-width typographic schedule with oversized days/times and interactive contextual notes—replacing spreadsheet filter bars, `Showing N of N` counters and pastel status pills.
- **Balanced Two-Column Split (`5fr / 7fr` or `0.42fr / 0.58fr`, `[all]`):** left column anchors the section title, narrative context or pinned schedule rail while right column carries the primary visual, object or list—eliminating one-legged flush-left headers with gaping empty right halves.
- **Monumental Fact Band (`[editorial]` `[publication]`):** 3–4 giant unboxed numerals/facts on a contrasting dark or chromatic plane (`48–72px` tight vertical padding, high graphic mass) acting as rhythmic breath between scenes.
- **Chromatic / Dark Chapter Break (`[all]`):** full-bleed dark (`.on-dark`), paper (`.chapter-paper`) or saturated brand-color band (`.band-chromatic`) with fully re-declared high-contrast tokens marking a decisive narrative turn or centerpiece showcase.
- **Asymmetric Split (`0.38fr / 0.62fr` or `5fr / 7fr`, `[all]`):** anchor thesis, index or narrative on the narrower track while giving dense interactive or photographic content the wider track.
- **Monograph Centerpiece + Spec Rail (`280px / 1fr`, `[publication]` `[instrument]`):** pair a pinned index, metadata column or specification ledger beside a signature visual, architectural plate or specimen.
- **Editorial Dossier (`7fr / 3fr`, `[publication]`):** numbered chapters with sticky margin metadata, pull quotes and Tufte sidenotes in the outer track.
- **Operational Ledger (`[instrument]` `[publication]`):** hairline-bordered tabular rows with `tabular-nums`, inline status labels and monospace IDs instead of boxed stat cards.
- **Live Workbench / Instrument Panel (`1.15fr / 0.85fr`, `[instrument]`):** primary interactive canvas, real-time chart or live preview stage paired directly with a tight control inspector, token matrix or preset bar.
- **Engineering Configurator (`[instrument]`):** live interactive controls (toggles, sliders, range filters, presets) paired directly with computed output.
