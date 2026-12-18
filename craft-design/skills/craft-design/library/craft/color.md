# Color craft rules

Universal color and light-optics rules applied on top of the active visual
contract or `DESIGN.md`. The contract supplies the tokens; this file governs
how color, polarity and surface light behave across regimes.

> Adapted from [refero_skill](https://github.com/referodesign/refero_skill)
> (MIT), calibrated for OKLch optics and `instrument` vs. `editorial` regimes.

## Palette structure by regime

### 1. Neutral UI Framework `[instrument]` `[publication]`
For operational software, dashboards, documentation and long-form reading,
neutral grounds carry cognitive calm while one accent signals state:

| Layer | Share of pixels | Tokens |
|---|---|---|
| **Neutrals / base** | Dominant (`70–90%` or contract canvas) | `--bg`, `--surface`, `--surface-2`, `--fg`, `--muted`, `--border`, `--border-strong` |
| **Focal accent** (one) | `0–10%` | `--accent`, `--accent-on`, optional `--accent-soft` (`color-mix(in oklch, var(--accent) 12%, transparent)`, never for body text) |
| **Conditional secondary** | Only for distinct data series/poles | `--accent-2` |
| **Conditional semantic** | Only for live states/incidents | `--success`, `--warn`, `--danger` |
| **Effect** | `< 1%` | rarely justified |

### 2. Material & Atmospheric Light Palette `[editorial]`
Do **not** choke a cultural venue, restaurant, studio or flagship brand under a
`70–90%` sterile neutral cap. Paint with **material mass and temperature**:
- **Rich ground planes:** deep espresso-charcoal, bottle-green baize, saturated
  Swiss cobalt/vermilion, mineral limestone or archival cream paper—chosen from
  the subject's real materials, not default `#F4F1EA` oatmeal.
- **Full-bleed photographic color fields:** let a cohesive `3–5` frame photo
  series carry tonal richness, tying UI tokens directly to the Lighting Bible's
  shadows, highlights and accents.
- **Temperature contrast & intentional chapters:** pair warm key accents (aged
  brass, ochre, vermilion) against cool dusk or deep ink grounds, and mark 1–2
  narrative turns with full-bleed contrast chapters (`.on-dark`,
  `.band-chromatic`, `.chapter-paper`) re-declaring every dependent token at
  `>= 4.5:1` / `>= 3:1` contrast.

## Dark Mode as Lighting, Not Toggle `[editorial]`

In `[editorial]`, **polarity is part of the art direction**:
- **Do NOT bolt a light/dark theme switcher into the header** of a club,
  restaurant, exhibition, portfolio or flagship launch unless the user
  explicitly requested dual themes.
- Commit to the primary polarity that embodies the subject's lighting (e.g.,
  deep evening darkness for an after-hours salon; daylight gallery or bold
  chromatic planes for a studio), then build visual drama with 1–2 full-bleed
  contrast chapters rather than a redundant dark-mode clone.
- Never build dark polarity by blindly inverting light hexes into flat swamp
  black + neon buttons—stage real dark surfaces, warm highlights and calibrated
  contrast.
- Dual light/dark toggles remain native and welcome in `[instrument]` apps,
  developer docs and design systems.

## Surface planes, materiality & token hygiene

Choose the surface system fitting the regime:
1. **Cinematic / photographic & tactile `[editorial]`:** edge-to-edge imagery,
   directional gradient scrims over `<img>`, confident flat color planes, and
   subtle film-grain texture (`::before` / `::after` overlay with inline noise
   SVG `< 30 KB`, `opacity <= 0.06`, `mix-blend-mode: overlay`,
   `pointer-events: none`) to eliminate sterile digital flatness and 8-bit
   banding.
2. **Airy / structural `[publication]` `[instrument]`:** whitespace, scale and
   crisp `1px solid var(--border)` hairlines without heavy boxes or shadows.
3. **Layered / tactile `[instrument]`:** monotonic `oklch()` steps without
   contour congestion ("box inside a box"):
   - **Light — elevated on tinted canvas (`L_bg <= L_surface2 <= L_surface`):**
     `--bg` (`0.968`) → `--surface-2` (`0.980`) → `--surface` (`0.998`) +
     subtle border and tinted two-layer shadow.
   - **Light — recessed on pure white:** `#ffffff` canvas → `#f8fafd`/`#e5edf5`
     panels (`ΔL = -0.015..-0.055`) + `1px` line without shadows (non-blocking
     `advisory/weak-surface-separation` is acceptable when chosen deliberately).
   - **Dark (monotonic step-up & white-alpha):** solid steps (`0.14 → 0.19 →
     0.23` or `ΔL = +0.025..+0.040`) or subtle white-alpha overlays preserving
     canvas hue, with crisp top specular rims (`inset 0 1px 0`).
   - **Transparent inner regions:** charts, KPIs and logs inside `--surface`
     stay `transparent` with `1px` dividers; reserve `--surface-2` for
     functional wells (`thead`, tracks, code blocks).
   - **Neutral chroma (`C`) & CTA regimes:** pick *achromatic* (`C = 0`),
     *micro-tinted* (`C_bg = 0.002–0.005`, `C_muted = 0.008–0.015`) or
     *atmospheric* (`C = 0.020–0.055`). On dark tools, a light-achromatic CTA
     (`#ededed` + dark ink) is valid; for vivid hardware/consumer brands,
     progressively enhance via `Display P3` / `oklch` `C > 0.25`.

**Token hygiene (one rule):** declare semantic palette, surface, typography,
radius and elevation tokens inside `/* tokens:start */ ... /* tokens:end */`
(including `.on-dark`, `.band-chromatic`, `.chapter-paper` and
`[data-theme="dark"]` overrides) and consume via `var(--...)` in CSS.
Achromatic translucent `rgba(0,0,0,α)` / `rgba(255,255,255,α)` /
`oklch(0|1 0 0 / α)` values are permitted directly inside `box-shadow`,
`text-shadow`, `filter`, and `linear-gradient` / `radial-gradient`
(photographic scrims) without bloating `:root`; borders and hairlines still
use `var(--border)`.

### Material Finish beside Photography

When buttons, cards, forms or interactive widgets sit next to real 35mm
photography, avoid flat single-color rectangles and identical razor `1px` boxes:
- Give primary buttons subtle physical edge and lift—a delicate top specular
  highlight (`inset 0 1px 0 rgba(255,255,255,0.18)`), soft grounding shadow or
  slight tonal gradient instead of a dead flat fill.
- Unify large flat surfaces with barely perceptible paper/film grain
  (`::before`, `opacity <= 0.05`, `pointer-events: none`) and give tactile
  interactive objects genuine depth (recessed trays, beveled rims, layered
  tonal shading) so UI and photography belong to the same physical room.

## Perceptual color & light physics

- **Helmholtz–Kohlrausch:** high-chroma hues read brighter than grey at equal
  `L`; slightly lower `L` or `C` on large saturated planes.
- **Simultaneous contrast (Albers) & Bezold–Brücke:** tint text on colored
  planes with the base hue instead of grey; check strong hover/lightness shifts
  for hue drift and compensate `H` slightly.
- **Unified light, shadows & borders:** share one overhead light angle. Use
  tinted multi-layer shadows on light themes (contact umbra + soft penumbra),
  top specular rims + `box-shadow` hairline rings on dark themes, and optical
  glass (`backdrop-filter: blur(20px) saturate(1.5)`) strictly over live
  photography/canvases. Obey **double-contrast borders** (darker than both
  planes on light; lighter than both on dark) and **Tufte's `1 + 1 = 3`**
  (never stack fill + heavy border + shadow).

## Contrast minimums & canvas ceiling

Run these as hard gates, never as goals:

| Pair | Minimum |
|---|---|
| Normal text (`< 24px` regular, or `< 18.66px` bold) on background | **4.5:1** |
| Large text (`>= 24px` regular or `>= 18.66px` bold, WCAG 2.1/2.2) | **3:1** |
| UI components and graphical objects against adjacent surfaces | **3:1** |

- **Canvas polarity & ceiling:** fatigue comes from `21:1` body contrast, not
  pure `#000`/`#fff` alone. Both soft canvases (`#0f0f0f`/`#fafafa`) and pure
  `#000000`/`#ffffff` are valid **when body text sits around `15–18:1`**
  (`L <= 0.95` on black; `L >= 0.20` on white).
- **Semantic naming:** name tokens by purpose (`--accent`, `--success`), never
  by raw hue (`--blue-500`), so chapter overrides stay clean.
- **Anti-defaults:** never ship uncontracted Tailwind indigo (`#6366f1`),
  two-stop purple/cyan hero trust gradients, or default `#F4F1EA` oatmeal +
  terracotta unless genuinely commanded by the brand.
