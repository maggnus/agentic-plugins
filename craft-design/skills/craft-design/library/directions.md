# Direction library

Eleven contrasting visual worlds for briefs without a fixed brand or design system. Treat these as starting atmospheres — derive actual tokens, light, and proportions from the subject. Compare two genuinely contrasting worlds before setting `inspiredBy` in `decide`.

## Editorial, brand & cultural worlds (`regime: "editorial"`)

### Nocturnal Tactile / Evening Atmosphere & Low-Light Craft  `(id: nocturnal-tactile)`

**Mood:** Intimate low-light physicality grounded in deep mineral shadows, warm directional lighting, matte natural materials, and unhurried pacing. Pull actual hues and textures from the subject's real room (smoked cedar, dark basalt, indigo lacquer, aged linen, iron, ceramic glaze — never a recycled walnut-and-brass speakeasy costume). For evening venues, hospitality, dining, acoustics, cultural salons, and craft brands.

**References:** Aesop evening retail, A24 visual essays, Japanese listening bars, architectural night photography.

```css
:root {
  --bg: oklch(15% 0.010 250); --surface: oklch(20% 0.012 248); --surface-2: oklch(25% 0.014 245);
  --fg: oklch(93% 0.010 85); --muted: oklch(69% 0.010 85);
  --border: oklch(93% 0.010 85 / 0.13); --border-strong: oklch(93% 0.010 85 / 0.30);
  --accent: oklch(75% 0.095 72); --accent-on: oklch(15% 0.010 250);
  --font-display: 'Newsreader', 'Cormorant Garamond', Georgia, serif;
  --font-body: 'IBM Plex Sans', 'Onest', -apple-system, sans-serif;
  --font-mono: 'IBM Plex Mono', ui-monospace, monospace;
}
```
- **Posture:** dark polarity acts as evening lighting (no unrequested header theme toggle); cohesive dark-throughout works strongly, with an optional archival light turn only when earned; match photo black-points to `--bg` with subtle grain (`opacity <= 0.05`).
- **Authentic vs. parody:** real shadows and restrained warm highlights vs. walnut+baize+brass cosplay or flat black with neon outlines.

### Editorial Cinema / Full-Bleed Photo-Cinema & Bold Poster  `(id: editorial-cinema)`

**Mood:** High-conviction visual theatre pairing edge-to-edge photography, monumental display typography (`64–120px+`), crisp rules, and decisive pacing. For cultural institutions, studios, exhibitions, architecture practices, and flagship consumer brands.

**References:** Pentagram cultural identities, Studio Dumbar, Leica monographs, Polestar campaigns.

```css
:root {
  --bg: oklch(96.8% 0.004 95); --surface: oklch(100% 0 0); --surface-2: oklch(93.2% 0.006 95);
  --fg: oklch(14% 0.008 95); --muted: oklch(44% 0.008 95);
  --border: oklch(14% 0.008 95 / 0.16); --border-strong: oklch(14% 0.008 95);
  --accent: oklch(50% 0.18 26); --accent-on: oklch(99% 0.002 95);
  --font-display: 'Golos Text', 'Space Grotesk', 'Helvetica Neue', sans-serif;
  --font-body: 'IBM Plex Sans', 'Onest', -apple-system, sans-serif;
  --font-mono: 'IBM Plex Mono', ui-monospace, monospace;
}
.on-dark { --bg: oklch(14% 0.008 260); --surface: oklch(19% 0.010 260); --fg: oklch(96% 0.004 95); --muted: oklch(69% 0.006 95); --border: oklch(96% 0.004 95 / 0.16); --accent: oklch(68% 0.16 28); --accent-on: oklch(14% 0.008 260); }
```
- **Posture:** open on a `100svh` photographic plate (calm type zone + directional scrim) or monumental poster headline; alternate full-bleed imagery, quiet typographic pauses, and crisp `5fr / 7fr` spreads instead of boxed cards or SaaS widgets.
- **Authentic vs. parody:** disciplined scale and breathing photography vs. patchwork color bands and screaming type everywhere.

### Chromatic Swiss / International Typographic Style  `(id: chromatic-swiss)`

**Mood:** Bold modular poster architecture using saturated brand color as structural mass, exposed vertical grid rails, flush-left neo-grotesk scale (`4×–6×`), sharp `0px` geometry, and zero shadows. For conferences, launches, monographs, and bold brands.

**References:** Josef Müller-Brockmann, Stripe Sessions, Figma Config, Swiss timetable typography.

```css
:root {
  --bg: oklch(95.2% 0.004 250); --surface: oklch(100% 0 0); --surface-2: oklch(97.5% 0.003 250);
  --fg: oklch(14% 0.010 250); --muted: oklch(44% 0.012 250);
  --border: oklch(14% 0.010 250 / 0.18); --border-strong: oklch(14% 0.010 250);
  --accent: oklch(44% 0.18 262); --accent-on: oklch(99% 0.002 262); /* alt: vermilion, pine, ochre */
  --font-display: 'Golos Text', 'Archivo', 'Helvetica Neue', sans-serif;
  --font-body: 'Golos Text', 'IBM Plex Sans', -apple-system, sans-serif;
  --font-mono: 'JetBrains Mono', 'IBM Plex Mono', ui-monospace, monospace;
}
.band-chromatic { --bg: oklch(42% 0.17 262); --surface: oklch(36% 0.15 262); --fg: oklch(99% 0.002 262); --muted: oklch(88% 0.030 262); --border: oklch(99% 0.002 262 / 0.28); --accent: oklch(96% 0.018 245); --accent-on: oklch(26% 0.12 262); }
```
- **Posture:** strict shared vertical rails, sharp `0px` corners, crisp `1–1.5px` dividers, 1–2 bold flat color planes at major turns; zero gradients, shadows, or pills.
- **Authentic vs. parody:** mathematical alignment and confident negative space vs. noisy neon slabs with misaligned micro-copy.

### Atmospheric Spatial / Flagship Product Storytelling  `(id: atmospheric-spatial)`

**Mood:** Cinematic product staging on deep obsidian or gallery-bright grounds with restrained optical depth, crisp technical typography, and calm pacing. Optical glass strictly over live imagery/canvases. For flagship hardware, optics, automotive, and spatial software.

**References:** Apple hardware narratives, Polestar, Leica Camera, Bang & Olufsen.

```css
:root {
  --bg: oklch(16% 0.006 250); --surface: oklch(21% 0.008 250); --surface-2: oklch(26% 0.010 250);
  --fg: oklch(96% 0.004 250); --muted: oklch(71% 0.008 250);
  --border: oklch(100% 0 0 / 0.12); --border-strong: oklch(100% 0 0 / 0.24);
  --accent: oklch(78% 0.10 225); --accent-on: oklch(16% 0.010 225); /* alt: Leica red, amber */
  --font-display: 'Onest', 'Golos Text', -apple-system, sans-serif;
  --font-body: 'Onest', 'Golos Text', -apple-system, sans-serif;
  --font-mono: 'IBM Plex Mono', ui-monospace, monospace;
}
.chapter-light { --bg: oklch(95.5% 0.004 250); --surface: oklch(100% 0 0); --fg: oklch(15% 0.008 250); --muted: oklch(45% 0.008 250); --border: oklch(15% 0.008 250 / 0.14); --accent: oklch(43% 0.10 232); --accent-on: oklch(99% 0.002 232); }
```
- **Posture:** one commanding hero product plate or live visual per band, concrete technical proof over hype, rare frosted HUD bars anchored strictly over imagery, optional crisp `.chapter-light` spec chapter.
- **Authentic vs. parody:** calm precision and real visuals vs. glowing purple mesh orbs and translucent cards on flat ground.

### Architectural Craft / Material Monograph  `(id: tactile-architectural)`

**Mood:** Quiet physical permanence built on cool mineral limestone, unforgiving grid geometry, deep ink, and restrained mineral accents (pine, iron blue, oxide, graphite). For architecture studios, industrial design, ateliers, ceramics, and tactile stationery.

**References:** Vitra, Dieter Rams / Braun manuals, Japanese print stationery, Kinfolk archival editions.

```css
:root {
  --bg: oklch(94.2% 0.006 105); --surface: oklch(99.2% 0.003 105); --surface-2: oklch(96.5% 0.005 105);
  --fg: oklch(17% 0.010 95); --muted: oklch(44% 0.010 95);
  --border: oklch(82% 0.008 105); --border-strong: oklch(26% 0.012 95);
  --accent: oklch(35% 0.068 158); --accent-on: oklch(99.2% 0.003 105); /* alt: cobalt, oxide */
  --font-display: 'Cormorant Garamond', 'PT Serif', Georgia, serif;
  --font-body: 'IBM Plex Sans', 'Onest', -apple-system, sans-serif;
  --font-mono: 'IBM Plex Mono', ui-monospace, monospace;
}
```
- **Posture:** razor-sharp `0–2px` corners, single shared `1px` hairlines, zero drop shadows, material photography paired with balanced two-column spreads and compressed specification rails.
- **Authentic vs. parody:** exacting geometry and mineral contrast vs. warm cream + terracotta Slop 2.0 cards with vacant right halves.

### Brutalist / Experimental Archive  `(id: brutalist-experimental)`

**Mood:** Raw graphic conviction — oversized display contrast, exposed full-ink borders (`1.5–2px`), deliberate monospace body, and stark asymmetry. For independent art spaces, archives, agencies, and manifestos.

**References:** Are.na, Yale Center for British Art, mschf, Swiss punk print.

```css
:root {
  --bg: oklch(98% 0.003 240); --surface: oklch(100% 0 0);
  --fg: oklch(14% 0.015 100); --muted: oklch(42% 0.015 100);
  --border: oklch(14% 0.015 100); --accent: oklch(55% 0.21 25); --accent-on: oklch(99% 0.002 240);
  --font-display: 'Times New Roman', 'PT Serif', Georgia, serif;
  --font-body: ui-monospace, 'IBM Plex Mono', 'JetBrains Mono', Menlo, monospace;
}
```
- **Posture:** extreme scale (`clamp(64px, 11vw, 180px)`), full-ink borders, `0–2px` radii, asymmetric `70/30` splits, zero shadows/gradients, underlined links carrying interaction.
- **Authentic vs. parody:** disciplined rawness with crisp legibility vs. unreadable chaos pretending to be brutalist.

## Operational & software instrument worlds (`regime: "instrument"`)

### Dark Precision / Studio Instrument  `(id: dark-precision)`

**Mood:** Dark-by-default precision hardware and software instrument: deep anthracite elevation (`L: 17% → 21% → 26%`), `1px` translucent hairlines, dense tabular telemetry, tactile controls, and one high-visibility signal accent. For engineering consoles, audio/video tools, developer platforms, and live telemetry.

**References:** Teenage Engineering dark hardware, Ableton Live, Raycast, Linear dark.

```css
:root {
  --bg: oklch(17% 0.008 255); --surface: oklch(21% 0.010 255); --surface-2: oklch(26% 0.012 255);
  --fg: oklch(94% 0.006 255); --muted: oklch(70% 0.010 255);
  --border: oklch(100% 0 0 / 0.11); --border-strong: oklch(100% 0 0 / 0.24);
  --accent: oklch(78% 0.15 68); --accent-on: oklch(17% 0.012 68); /* alt: lime, signal red, cyan */
  --font-display: 'IBM Plex Sans', 'Golos Text', -apple-system, sans-serif;
  --font-body: 'IBM Plex Sans', 'Golos Text', -apple-system, sans-serif;
  --font-mono: 'JetBrains Mono', 'IBM Plex Mono', ui-monospace, monospace;
}
```
- **Posture:** monotonic elevation with fine `inset 0 1px 0 rgba(255,255,255,0.06)` top rims, crisp `2–6px` radii, `tabular-nums`, dense interactive controls, single signal accent for active telemetry — zero neon glow.
- **Authentic vs. parody:** machined instrument clarity vs. glowing sci-fi HUDs with dim grey labels.

### Modern Minimal / Quiet Precision Software  `(id: modern-minimal)`

**Mood:** Quiet, software-native clarity on crisp lightly toned neutral grounds with 1-step hairline borders, tight sans typography, and one restrained focal accent. For productivity tools, developer platforms, and SaaS workspaces.

**References:** Linear, Vercel, Stripe Docs, Notion.

```css
:root {
  --bg: oklch(98.8% 0.002 245); --surface: oklch(100% 0 0); --surface-2: oklch(96.6% 0.003 245);
  --fg: oklch(18% 0.012 250); --muted: oklch(46% 0.012 250); --border: oklch(91% 0.005 250);
  --accent: oklch(52% 0.17 258); --accent-on: oklch(99% 0.002 258);
  --font-display: 'Geist', 'Space Grotesk', 'IBM Plex Sans', sans-serif;
  --font-body: -apple-system, BlinkMacSystemFont, 'IBM Plex Sans', system-ui, sans-serif;
}
```
- **Posture:** tight `-0.02em` headings, hairline borders, shadows only on popovers/overlays, `tabular-nums`, product-led clarity without decorative gradients.
- **Authentic vs. parody:** effortless precision vs. barren white pages with faint `#999` micro-labels.

### Human Approachable / Warm Consumer Product  `(id: human-approachable)`

**Mood:** Clear, welcoming consumer product surfaces using clean neutral grounds, comfortable radii (`12–16px`), strong weight hierarchy, and purposeful color. For marketplaces, education, finance, consumer apps, and everyday tools.

**References:** Airbnb, Mercury, Wise, Miro.

```css
:root {
  --bg: oklch(98.4% 0.003 240); --surface: oklch(100% 0 0); --surface-2: oklch(96.2% 0.005 240);
  --fg: oklch(20% 0.018 240); --muted: oklch(46% 0.016 240); --border: oklch(89% 0.006 240);
  --accent: oklch(50% 0.12 172); --accent-on: oklch(99% 0.002 172);
  --font-display: 'Manrope', 'Plus Jakarta Sans', -apple-system, system-ui, sans-serif;
  --font-body: -apple-system, BlinkMacSystemFont, 'Manrope', system-ui, sans-serif;
}
```
- **Posture:** crisp grid alignment beneath friendly rounded geometry, subtle tinted elevation only on interactive cards, real visuals or honest placeholders, economical accenting.
- **Authentic vs. parody:** warm utility vs. pastel gradient soup and smiling-stock-photo SaaS boxes.

### Tech Utility / High-Density Operations  `(id: tech-utility)`

**Mood:** Information-dense, utilitarian, monospace-friendly grids built for engineers and operators who value signal per square inch over decoration.

**References:** Datadog, GitHub, Cloudflare, Sentry.

```css
:root {
  --bg: oklch(98.2% 0.004 250); --surface: oklch(100% 0 0); --surface-2: oklch(95.8% 0.006 250);
  --fg: oklch(20% 0.018 245); --muted: oklch(46% 0.016 245); --border: oklch(89% 0.008 250);
  --accent: oklch(49% 0.14 148); --accent-on: oklch(99% 0.002 148);
  --font-display: 'IBM Plex Sans', 'Golos Text', sans-serif;
  --font-body: 'IBM Plex Sans', -apple-system, system-ui, sans-serif;
  --font-mono: 'JetBrains Mono', 'IBM Plex Mono', ui-monospace, monospace;
}
```
- **Posture:** single sans family + tabular mono, ruled tables without zebra striping, compact `48–56px` headers, paired status fills/inks (`color.md`), zero marketing fluff.
- **Authentic vs. parody:** scannable operational density vs. cramped walls of misaligned grey boxes.

## Publication & long-form print worlds (`regime: "publication"`)

### Periodical Monograph / Long-Form Print  `(id: editorial-monocle)`

**Mood:** Sustained print-inspired reading for essays, journals, investigative reports, and archival monographs (`regime: "publication"`). Crisp paper-and-ink legibility (`58–68ch`), refined serif display, hanging numerals, margin notes, and paced editorial plates. Not a default landing template for venues, clubs, or software products.

**References:** FT Weekend, NYT Magazine, Kinfolk, Edward Tufte print layouts.

```css
:root {
  --bg: oklch(98.2% 0.004 95); --surface: oklch(100% 0.002 95); --surface-2: oklch(95.5% 0.006 95);
  --fg: oklch(17% 0.016 70); --muted: oklch(45% 0.012 70); --border: oklch(86% 0.008 95);
  --accent: oklch(47% 0.12 28); --accent-on: oklch(99% 0.002 95);
  --font-display: 'Literata', 'Iowan Old Style', Georgia, serif;
  --font-body: 'IBM Plex Sans', -apple-system, system-ui, sans-serif;
  --font-mono: 'IBM Plex Mono', ui-monospace, monospace;
}
```
- **Posture:** clear display-to-deck scale jump, unboxed typographic pull quotes, margin annotations, `2–4` curated photographic plates/diagrams, mono restricted to datelines/folios/captions.
- **Authentic vs. parody:** effortless print cadence vs. beige `1px`-bordered card stacks masquerading as a magazine.

## Section alternation patterns & spatial archetypes

Vary both whole-page spatial archetypes (Full-Bleed Cinema, Sculptural Poster, Dual-Track Sticky Index, Daylight Print Zine, Live Artifact First, Precision Workbench) and section silhouettes along shared vertical rails instead of repeating uniform card grids or 3× zigzag splits:
- **Full-bleed plate (`[editorial]`):** edge-to-edge photo or graphic stage + quiet type zone + directional scrim.
- **Sticky index rail + scrolling gallery (`320px / 1fr`, `[editorial]` `[publication]`):** anchored left masthead, table of contents, or live status paired with generous scrolling plates, monographs, and interactive objects on the right.
- **Live artifact opening (`[editorial]` `[instrument]`):** place the real playable board, specimen, map, or interactive tool straight inside the opening viewport so visitors experience the craft in the first second.
- **Asymmetric spread (`5fr / 7fr`, `[all]`):** thesis/index on the narrow track; centerpiece visual, list, or object on the wide track.
- **Photo diptych (`7fr / 5fr`, `[editorial]` `[publication]`):** two contrasting crops (macro + wide) without uniform borders.
- **Unboxed playbill / ledger band (`[editorial]` `[publication]`):** clean typographic schedule or catalog on ground or an earned contrast plane.
- **Dossier + margin track (`7fr / 3fr`, `[publication]`):** prose paired with sticky sidenotes, folios, and figures.
- **Workbench / ruled ledger (`[instrument]`):** live interactive canvas or hairline tabular rows (`tabular-nums`) paired with a compact control rail (`280px / 1fr`).
