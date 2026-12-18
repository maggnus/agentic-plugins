# Direction library

Use when no design system or brand source is active. These are examples, not
mandatory palettes, fonts or layouts. Compare the open choices against the brief;
derive the artifact's theme from its own concept and record what you borrowed.
Never infer colors or fonts from a name alone. Posture cues illustrate a choice,
not a rule for every artifact. Bind exact values only when the user explicitly
selects this direction unchanged; otherwise the authored visual contract wins.

### Editorial — Monocle / FT magazine  `(id: editorial-monocle)`

**Mood:** Print-magazine feel for explicitly editorial or publishing briefs. Generous whitespace, large serif headlines, restrained palette of neutral paper + ink + a single brand-justified accent. Do not use this as the default for commerce, SaaS, dashboards, or product utilities.

**References:** Monocle, The Financial Times Weekend, NYT Magazine, It's Nice That.

**Palette example:**

```css
:root {
  --bg:      oklch(98% 0.004 95);
  --surface: oklch(100% 0.002 95);
  --fg:      oklch(20% 0.018 70);
  --muted:   oklch(48% 0.012 70);
  --border:  oklch(90% 0.006 95);
  --accent:  oklch(52% 0.10 28);

  --font-display: 'Iowan Old Style', 'Charter', Georgia, serif;
  --font-body:    -apple-system, BlinkMacSystemFont, 'Segoe UI', system-ui, sans-serif;
}
```

**Posture:**
- serif display, sans body, mono for metadata only
- no shadows, no rounded cards — borders + whitespace do the work
- one decisive image, cropped only at the bottom
- kicker / eyebrow in mono uppercase, visual scarcity with neutral paper + ink + a single restrained `--accent` used sparingly; never create peach/pink/orange-beige page washes unless the brand/reference requires them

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
- tight letter-spacing on display sizes (-0.02em)
- hairline borders only, no shadows except dropdowns/modals
- mono numerics with `font-variant-numeric: tabular-nums`
- sticky frosted nav, content-led layouts with one product illustration, device mockup, or data visualization when it clarifies the product
- economical color system: neutral canvas + one restrained `--accent` for primary actions and active states; introduce a second series hue or status colors only when real data or incidents require them, and never flood every card with gradients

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
- comfortable radii (12–18px) paired with crisp grid alignment
- restrained `--accent` for primary actions and active states; introduce a secondary/series color or status hues only when real data or system states require them
- subtle elevation only on interactive cards; tasteful gradients/glows are allowed for hero/device/product moments, never as a full-page beige/pastel wash
- avoid generic pastel/beige gradients; use real product screenshots, data, or labelled placeholders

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

### Brutalist / experimental — Are.na / Yale  `(id: brutalist-experimental)`

**Mood:** Loud type. Visible grid. System sans + a single oversized serif. Deliberate ugliness as confidence. Great for art, indie, agency, manifesto pages.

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
- display = serif at extreme sizes (clamp(80px, 12vw, 200px))
- body = monospace — yes, monospace as body, deliberately
- borders are full-strength fg (1.5–2px), not muted greys
- asymmetric layouts: one column 70%, the other 30%
- almost no border-radius (0–2px). No shadows. No gradients.
- underline links, no hover decoration — let the typography carry it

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
- generous structural pauses around objects, schematics, or localized studio photography; compressed specification rails beside them
- never slip into generic pastel-peach washes or decorative terracotta blobs — keep ink crisp (`L <= 20%`) and geometry unforgivingly aligned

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
- 1–2 full-bleed chromatic or deep-ink chapters carrying major narrative turns (schedule peaks, manifesto plates, pricing/system breaks) with fully re-declared high-contrast tokens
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
- one commanding full-bleed product photograph, interactive stage, or high-detail technical visual per chapter with unhurried vertical breathing room
- clean, confident display headlines (`3.5×–5×` body, `-0.025em` tracking) paired with short, concrete technical proof rather than marketing fluff
- rare optical frosted-glass bars (`backdrop-filter: blur(18px)`) used only for floating HUD controls or captions anchored directly over real photography or interactive canvases
- alternate deep cinema chapters with crisp light technical-specification chapters (`.chapter-light`) for dramatic pacing

## Compositional proportions & section alternation

Avoid stacking three or more uniform card grids in a row. Alternate structural grammar across consecutive bands:

- **Asymmetric split (`0.8fr / 1.2fr` or `5fr / 7fr`):** anchor narrative, index, or visual proof on the narrower track while giving dense interactive or media content the wider track.
- **Monograph centerpiece + spec rail (`0.38fr / 0.62fr` or `280px / 1fr`):** pair a pinned index, metadata column, or technical specification ledger beside a large signature visual, architectural plate, or interactive specimen.
- **Operational ledger:** hairline-bordered tabular rows with `tabular-nums`, inline status pills, and monospace IDs instead of boxed stat cards.
- **Editorial dossier (`7fr / 3fr`):** numbered or Roman-numeral chapters with sticky margin metadata, pull quotes, and Tufte-style sidenotes in the outer track.
- **Chromatic chapter break:** full-bleed dark (`.on-dark`) or saturated brand-color band (`.band-chromatic`) with re-declared high-contrast tokens marking a decisive narrative turn, manifesto, or centerpiece showcase.
- **Live workbench / instrument panel (`1.15fr / 0.85fr`):** primary interactive canvas, real-time chart, or live preview stage paired directly with a tight control inspector, token matrix, or preset bar.
- **Engineering configurator:** live interactive controls (toggles, sliders, range filters, preset switches) paired directly with computed output.
