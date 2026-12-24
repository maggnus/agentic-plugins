# Direction library (art-direction poles, references & compositional grammar)

Eleven contrasting visual worlds for briefs without an active design system or brand source. **No hardcoded CSS token blocks live here** — derive each artifact's palette, typography, light, and proportions freshly from its own subject, while using the cultural references, lighting/photography direction, saturation bounds, and spatial grammar below so work achieves genuine studio taste instead of collapsing into either flat wireframes or garish over-saturated posters.

## Editorial, hospitality & cultural worlds (`regime: "editorial"`)

### Nocturnal Tactile `(id: nocturnal-tactile)`

**Mood:** Intimate after-hours materiality built on warm low-light shadows, dark wood, baize or deep stone, aged metallic accents, and rare uncoated paper spreads for evening venues, private clubs, restaurants, wine bars, boutique hotels, acoustics, cultural salons, and heritage craft brands.

**References:** A24 editorial experiences, Aesop evening architecture, Balthazar & Bemelmans atmosphere, Cereal dark spreads, tactile Japanese jazz kissaten.

**Photography, light & scrims:** Direct a cohesive 35mm photographic series (`3–5` frames) lit by warm directional tungsten or raking side-light; match photo black-points to the dark canvas (`L ~ 12–18%`), keep subtle film grain `<= 0.05`, and anchor overlaid display type over a quiet shadow zone backed by a directional optical scrim (`linear-gradient` holding WCAG AA). Never trap the hero photograph inside a bordered card below the fold, and never replace real venue/object photography with crude primitive SVG illustrations.

**Color & saturation discipline:** Keep grounds deep and warm-neutral (`chroma <= 0.03`), reserving warm metallic or mineral accents (brushed brass, amber, oxblood, bottle green, `chroma <= 0.11`) for focal marks and active states. Dark polarity is atmospheric lighting, not a mode toggle — omit unrequested header light/dark switches and build dramatic pacing by breaking into one archival `.chapter-paper` photo or schedule spread.

**Spatial geometry & posture:** Full-bleed atmospheric opening plate (`100svh`) → staggered diptych or tactile physical centerpiece resting directly on the dark ground (boards, tasting sheets, playbill schedules) → one warm `.chapter-paper` narrative/schedule turn → quiet recessed colophon. Avoid dot-separated mono eyebrows and colored-italic serif gimmicks; let scale, lighting, and material depth carry the voice.

### Editorial Cinema `(id: editorial-cinema)`

**Mood:** High-conviction visual theatre pairing edge-to-edge photography, monumental poster typography (`64–128px+`), decisive tonal or deep-ink chapter breaks, and bold graphic mass for cultural venues, creative studios, exhibitions, architecture practices, and flagship stories.

**References:** Pentagram cultural identities, Studio Dumbar, Cereal Magazine, Leica editorial monographs, Polestar campaign storytelling.

**Photography, light & scrims:** Lead with one commanding `100svh` full-bleed photographic plate or asymmetric photo diptych (`7fr / 5fr`) with crisp edge alignment, directional daylight or gallery key light, and clean negative space for display type (supported by a calibrated directional gradient scrim only where text meets imagery). No boxed postcard thumbnails or primitive SVG stand-ins.

**Color & saturation discipline:** Pair a decisive neutral ground (crisp gallery paper or deep cinema ink) with at most one high-conviction brand accent (`chroma <= 0.18`) used in one deliberate chapter break (`.on-dark` or `.band-chromatic`) and primary action — never smear neon saturation across repeated widgets or consecutive sections.

**Spatial geometry & posture:** Compose `3–5` tight, contrasting acts (`~2200–3600px` desktop height, `<= 6.5× vh` mobile): full-bleed frame → dark or chromatic fact/playbill band → asymmetric diptych → decisive closing threshold. Replace SaaS filter tables with poster playbills and clean typographic indexes; never leave empty right-hand header voids.

### Chromatic Swiss `(id: chromatic-swiss)`

**Mood:** Bold modernist poster architecture built on mathematical vertical grid rails, sharp `0–2px` geometry, commanding neo-grotesk display scale, and disciplined flat color planes for conferences, flagship launches, design-system monographs, exhibitions, and contemporary graphic brands.

**References:** Josef Müller-Brockmann concert posters, Stripe Sessions, Figma Config, Pentagram typographic identities, Swiss railway timetables.

**Photography, light & scrims:** Either stay purely typographic/geometric with one exact graphic mark or pair high-contrast monochrome/editorial photography cropped flush to grid rails with zero rounded card frames. Never draw complex scenes, interiors, or figurines out of primitive SVG polygons.

**Color & saturation discipline:** **Strict saturation and surface-area cap:** `65–80%` of the page must breathe on crisp neutral paper/chalk or deep architectural ink. Use saturated color mass (calibrated cobalt, vermilion, ochre, or deep forest — never garish acid cobalt `#1739B8` / `#1E3FAE` flooded across interactive boards, game grids, or multiple consecutive bands) in **at most 1–2 deliberate `.band-chromatic` narrative turns** or restrained graphic anchors. Never repeat the same saturated widget or board multiple times on one page.

**Spatial geometry & posture:** Flush-left monumental headlines (`4×–6×` body scale, `-0.03em` tracking, never horizontally squashed), strict shared vertical grid rails across bands, sharp `1px–1.5px` structural rules, zero drop shadows, zero gradients, and zero rounded pill clutter.

### Atmospheric Spatial `(id: atmospheric-spatial)`

**Mood:** Cinematic flagship product staging combining deep obsidian or gallery-bright rooms, optical depth, calm architectural pacing, and crisp technical typography for hardware, optics, automotive, mobility, audio, and spatial software.

**References:** Apple flagship product narratives, Polestar, Leica Camera, Teenage Engineering flagship launches, Bang & Olufsen.

**Photography, light & scrims:** Stage one commanding full-bleed product photograph, studio macro, or live interactive hardware canvas spanning `60–75%` of the opening frame with controlled studio rim lighting and soft volumetric radial falloff behind the object. Use optical frosted glass (`backdrop-filter: blur(18px)`) strictly for floating HUD controls or captions anchored directly over real photography or live canvases — never over flat empty backgrounds.

**Color & saturation discipline:** Keep grounds pure obsidian (`L ~ 14–18%`) or gallery cool-light (`L ~ 95–98%`, `chroma <= 0.008`), pairing one disciplined optical accent (ice blue, Leica red, Polestar amber, `chroma <= 0.14`) strictly for primary signals and key states. Alternate deep cinema chapters with crisp `.chapter-light` specification spreads.

**Spatial geometry & posture:** Commanding focal plate → wide unboxed technical proof bands (`3.5×–5×` display headlines, `-0.025em` tracking, concrete measurements instead of hype) → calm `.chapter-light` specification spread. Never use foggy purple/cyan SaaS glow blobs.

### Architectural Craft `(id: tactile-architectural)`

**Mood:** Quiet physical permanence built on warm mineral stone or uncoated daylight paper, disciplined architectural grid geometry, crisp espresso-charcoal ink, and grounded mineral accents for architecture practices, modern studios, member spaces, industrial design, and physical craft brands.

**References:** Aesop retail & digital monographs, Vitra, Dieter Rams / Braun industrial manuals, Japanese print stationery, Kinfolk archival editions.

**Photography, light & scrims:** Use natural daylight architectural or material photography (stone, timber, linen, concrete, workshop light) with honest exposure, uncropped edge discipline, and plate captions (`FIG. 01`, dimensions, material codes). Pair photography with balanced two-column spreads rather than boxed card carousels.

**Color & saturation discipline:** Ground the surface in mineral limestone or uncoated stone (`L ~ 92–96%`, `chroma <= 0.012`), crisp deep ink (`L <= 20%`), and one understated mineral accent (forest pine, oxblood, dark brass, slate blue, `chroma <= 0.09`). Never slip into generic pastel-peach washes or decorative terracotta blobs.

**Spatial geometry & posture:** Tall anchor column + staggered visual satellites, razor-sharp `1px` architectural hairlines (shared dividers, never doubled box outlines), `0–2px` corners, zero soft drop shadows, and balanced spreads with zero dead right-hand voids.

### Brutalist / Experimental `(id: brutalist-experimental)`

**Mood:** Raw graphic conviction — extreme display scale, stark contrast, visible grid mechanics, deliberate asymmetry, and unvarnished structure for independent art spaces, urban collectives, archives, zines, and cultural manifestos.

**References:** Are.na, Yale Center for British Art, MSCHF, Read.cv, independent Swiss/Dutch print zines.

**Photography, light & scrims:** When imagery appears, use stark high-contrast monochrome, halftone, or unvarnished documentary 35mm plates cropped tight to structural rules — never polished stock lifestyle photos or crude vector clip-art.

**Color & saturation discipline:** High-contrast ink-on-ground (`>= 12:1`) with at most one raw signal accent used sparingly for emphasis or active states; never scatter five competing neon hues or soft grey wireframe shadows.

**Spatial geometry & posture:** Oversized display typography (`clamp(72px, 11vw, 180px)`), deliberate `70/30` asymmetric splits, full-strength `1.5–2px` ink dividers, `0–2px` corners, underlined links carrying interaction, and zero decorative polish while preserving crisp legibility and mobile reflow.

## Operational, product & software instrument worlds (`regime: "instrument"`)

### Dark Precision `(id: dark-precision)`

**Mood:** Dark-by-default studio hardware and precision software instrument built on monotonic anthracite elevation, calibrated hairline rules, dense tabular telemetry, tactile controls, and one high-visibility signal color for consoles, audio/video tools, developer platforms, and real-time operational workspaces.

**References:** Teenage Engineering dark hardware, Ableton Live, Raycast, Pro Audio DSP plugins, Linear dark.

**Color & saturation discipline:** Step dark surfaces monotonically (`L ~ 16% → 21% → 26%`, keeping ground `>= #0f0f0f`) separated by crisp `1px` translucent hairlines and subtle top-rim highlights (`inset 0 1px 0`), reserving a single calibrated signal accent (amber, acid lime, signal red, or ice cyan — never default purple/indigo glows) strictly for active telemetry and primary control state.

**Spatial geometry & posture:** Compact command bar → immediate full-viewport interactive workbench + tight side inspector rail (skip marketing banners). Use `tabular-nums` everywhere, mechanical `2–6px` radii, dense interactive controls (segmented switches, faders, toggle matrices), and crisp `1px` press feedback.

### Modern Minimal `(id: modern-minimal)`

**Mood:** Quiet, software-native clarity on crisp neutral grounds with tight typographic hierarchy, compact chrome, hairline separation, and product-led interaction for productivity tools, SaaS workbenches, and developer platforms.

**References:** Linear, Vercel, Notion, Stripe documentation.

**Color & saturation discipline:** Economical neutral canvas (`L ~ 98–100%` light or deep neutral dark) + single restrained `--accent` strictly for primary actions and active states; introduce secondary or status hues only when real data or states demand them.

**Spatial geometry & posture:** Compact sticky command header → content-led workspace or focused product showcase with tight display tracking (`-0.02em`), `tabular-nums`, hairline borders, and shadows reserved strictly for floating menus or modals.

### Human Approachable `(id: human-approachable)`

**Mood:** Welcoming, tactile consumer product design with clean neutral foundations, candid daylight photography, generous radii, clear visual grouping, and purposeful product-led color for marketplaces, education, community tools, wellness, and consumer apps.

**References:** Airbnb, Duolingo product surfaces, Miro, Mercury.

**Photography, light & scrims:** Prefer candid daylight photography or genuine product screenshots with clear aspect ratios and honest labeling — never synthetic glossy 3D stock mascots or full-page pastel gradient washes.

**Color & saturation discipline:** Crisp neutral canvas paired with one clear, friendly brand accent (`chroma <= 0.14`) and status colors only where functional states require them.

**Spatial geometry & posture:** Warm visual focal opening + inviting modular flow with varied band scales (avoid rigid identical 3-up rows), comfortable `12–18px` radii, crisp grid alignment, and subtle ambient elevation only on interactive cards.

### Tech Utility `(id: tech-utility)`

**Mood:** High-density utilitarian interfaces prioritizing signal per square inch, scannable tables, monospace identifiers, and unmistakable functional states for engineers, monitoring dashboards, and operational consoles.

**References:** Datadog, GitHub, Cloudflare dashboard, Sentry.

**Color & saturation discipline:** Clean high-legibility neutral surfaces with restrained tinted status pills pairing color with explicit text labels and shape; never decorate dashboards with marketing hero gradients.

**Spatial geometry & posture:** Compact operational header → dense scannable ledger/table (`tabular-nums`, hairline row dividers, no zebra striping) and direct filter/keyboard controls — show the working product immediately rather than marketing copy.

## Publication & long-form print worlds (`regime: "publication"`)

### Periodical Monograph `(id: editorial-monocle)`

**Mood:** Sustained long-form reading cadence for essays, literary magazines, investigative reports, technical monographs, and archival documentation (`regime: "publication"`). Do NOT use this as a generic landing template for clubs, hospitality, SaaS, commerce, or product sites.

**References:** Monocle print spreads, The Financial Times Weekend, NYT Magazine, It's Nice That.

**Photography, light & scrims:** Pace prose with `2–4` curated photographic plates or crisp analytical diagrams carrying consistent figure captions (`FIG. 01`), breaking long reading columns with unboxed pull quotes or one dark/tonal editorial insert.

**Color & saturation discipline:** Crisp archival paper (`L ~ 96–99%`), decisive dark ink (`L <= 20%`), and one understated editorial accent (`chroma <= 0.12`) reserved for links, datelines, or pull-quote rules — never lifeless oatmeal cards or colored-italic headline clichés.

**Spatial geometry & posture:** Dramatic title plate → `7fr / 3fr` prose-plus-sidenotes spread (`58–68ch` reading measure, taller serif leading, mono strictly for datelines, folio numbers, and captions) → paced full-bleed plates or comparative tables.

## Compositional proportions & section alternation

Never stack three uniform card grids — or six identical boxed sections — in a row. Alternate structural grammar across consecutive acts along shared vertical grid rails:

- **Full-Bleed Hero Plate (`100svh`, `[editorial]`):** edge-to-edge 35mm photograph with built-in negative-space zone, directional optical gradient scrim, monumental bottom- or edge-anchored display type, and a compact horizon fact strip pinned to the base.
- **Photo Diptych / Triptych (`7fr / 5fr` or asymmetric spread, `[editorial]` `[publication]`):** pair contrasting crops (tactile macro beside vertical architectural detail) with crisp edge alignment and zero uniform `1px` card borders.
- **Playbill / Poster Schedule (`[editorial]`):** full-width typographic schedule with oversized days/times and interactive contextual notes — replacing spreadsheet filter bars, `Showing N of N` counters, and pastel status pills.
- **Balanced Two-Column Split (`5fr / 7fr` or `0.42fr / 0.58fr`, `[all]`):** left column anchors the section title, narrative context, or pinned schedule rail while right column carries the primary visual, object, or list — eliminating one-legged flush-left headers with gaping empty right halves.
- **Monumental Fact Band (`[editorial]` `[publication]`):** 3–4 giant unboxed numerals/facts on a contrasting dark or chromatic plane (`48–72px` tight vertical padding, high graphic mass) acting as rhythmic breath between scenes.
- **Chromatic / Dark / Paper Chapter Break (`[all]`):** full-bleed dark (`.on-dark`), archival paper (`.chapter-paper`), light spec (`.chapter-light`), or calibrated brand-color band (`.band-chromatic`) with locally re-declared high-contrast tokens marking a decisive narrative turn.
- **Asymmetric Split (`0.38fr / 0.62fr` or `5fr / 7fr`, `[all]`):** anchor thesis, index, or narrative on the narrower track while giving dense interactive or photographic content the wider track.
- **Monograph Centerpiece + Spec Rail (`280px / 1fr`, `[publication]` `[instrument]`):** pair a pinned index, metadata column, or specification ledger beside a signature visual, architectural plate, or specimen.
- **Editorial Dossier (`7fr / 3fr`, `[publication]`):** numbered chapters with sticky margin metadata, pull quotes, and Tufte sidenotes in the outer track.
- **Operational Ledger (`[instrument]` `[publication]`):** hairline-bordered tabular rows with `tabular-nums`, inline status labels, and monospace IDs instead of boxed stat cards.
- **Live Workbench / Instrument Panel (`1.15fr / 0.85fr`, `[instrument]`):** primary interactive canvas, real-time chart, or live preview stage paired directly with a tight control inspector, token matrix, or preset bar.
- **Engineering Configurator (`[instrument]`):** live interactive controls (toggles, sliders, range filters, presets) paired directly with computed output.
