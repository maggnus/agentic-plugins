# Color craft & surface optics

Universal color, materiality, surface stepping, and contrast rules applied on top of any visual contract or `DESIGN.md`.

> Adapted from [refero_skill](https://github.com/referodesign/refero_skill) (MIT) and calibrated for OKLch optics across regimes.

## 1. Deliberate grounds + OKLch harmony

- **Choose the ground that fits the subject:** crisp pure `#fff` or `#000`, cool neutral greys, saturated chromatic fields, and lightly tinted mineral/paper grounds (`oklch` chroma `C < 0.02`) are all first-class when paired with calibrated contrast (`15–18:1` comfortable reading ink on white/black, or `>= 4.5:1` AA floor across all surfaces). Never default automatically to warm cream paper unless the brief calls for it.
- **0–2 OKLch-harmonic accents:** dominant color mass with sharp accents outperforms timid, evenly-distributed palettes; when a second accent or data series is needed, match OKLch **lightness and chroma** while varying **hue** so accents balance naturally.
- **Atmosphere & surface richness where earned:** flat planes shine in strict Swiss/minimalist work; expressive `editorial` work may freely use atmospheric gradient meshes, SVG geometric patterns, layered transparencies, sculptural shadows, or subtle grain when they deepen the subject's world — never generic purple-to-cyan SaaS washes.
- **Cohesive single-polarity is first-class:** never force chapter flips when a unified light or dark palette reads stronger. In `[editorial]`, polarity is lighting (omit unrequested header theme toggles; `[instrument]` welcomes dual themes). Add 1–2 contrast chapters (`.on-dark`, `.band-chromatic`, `.chapter-paper`) only at genuine narrative turns, re-declaring every dependent token.

## 2. Semantic tokens: `on-*` & fill-vs-ink separation

Name tokens inside `/* tokens:start */ ... /* tokens:end */` by purpose (`--accent`, `--danger`), never raw hue (`--blue-500`):
- **Explicit `on-*` pairs:** every filled surface/accent gets a contrast-safe foreground token (`--on-accent`/`--accent-on`).
- **Separate `fill` vs `ink` only when needed:** light chip/bar fills or bright accents (`--warn-fill`, `--accent-soft`, yellow/amber/bright hues) fail `4.5:1` as text — declare a dedicated `--*-ink` token (`>= 4.5:1` against ground, including **11–13px muted labels** and form helpers). When `--accent` itself already passes `>= 4.5:1` as text on the ground, reuse `var(--accent)` directly rather than adding a duplicate hex alias (which trips `tokens.mjs` `possible-duplicate`).
- **Explicit usage ground:** treat every semantic color token as bound to its intended ground (`--fg`, `--muted`, `--accent` on `--bg`/`--surface`; `--on-accent` on `--accent`), and re-declare every dependent role inside contrast chapters (`.on-dark`, `.band-chromatic`, `[data-theme="dark"]`).
- **Clean CSS consumption:** consume `var(--...)` or `color-mix()`/`oklch(from ...)`. Achromatic `rgba(0,0,0,α)`/`rgba(255,255,255,α)` values are allowed directly in `box-shadow`, `text-shadow`, `filter`, and scrim gradients; borders bind to `var(--border)`.

## 3. Hairlines, surface steps, shadows & focus

- **1-step hairlines & shared single borders:** keep `1px` rules one tonal step off ground (`#e3e6e4` light / `rgba(255,255,255,0.12)` dark) obeying **double-contrast borders** (darker than both planes on light; lighter on dark). Adjacent boxes share **one border** (`border-top: none`/`border-left: none`) — never doubled seams or Tufte's `1 + 1 = 3` (stacking fill + heavy border + shadow).
- **Monotonic surfaces (`[instrument]`):** step light surfaces cleanly (`--bg` → `--surface-2` → `--surface`, or recessed panels `ΔL = -0.02..-0.05` on white) and dark surfaces monotonically upward (`L: 0.14 → 0.19 → 0.23`) with subtle `inset 0 1px 0 rgba(255,255,255,0.08)` top rims. Keep inner charts/logs `transparent` with hairline dividers.
- **Purposeful elevation & shadows:** use crisp shadows and layered elevation intentionally — subtle ambient depth on clean UI (`0 4px 24px rgba(0,0,0,0.06)`), dramatic sculptural or colored-ambient shadows when an editorial/graphic aesthetic earns depth, or zero shadow on flat Swiss/brutalist work. Share a consistent light direction and never slap identical grey drop shadows onto uniform card grids. Restrict optical glass (`backdrop-filter: blur(18px)`) to overlays directly over imagery or layered backgrounds.
- **Double-ring focus & colorblind-safe status:** style `:focus-visible` with a two-tone double ring (ground halo + contrasting outer ring) so focus stays visible across light, dark, and photo zones. Pair every status hue with text, shape, or icon.

### Material Finish beside Photography

When controls sit beside real photography, match the room's finish instead of pasting uncalibrated defaults:
- Calibrate primary action contrast, edges, and subtle grounding shadow to the lighting of the photograph.
- Apply subtle surface grain (`::before`, `opacity <= 0.05`, `pointer-events: none`) only when a tactile analog aesthetic genuinely earns it — keep crisp modernist, graphic, and technical interfaces clean and grain-free.

## 4. Perceptual physics & contrast floors

- **Helmholtz–Kohlrausch:** high-chroma hues read brighter than grey at equal `L` — slightly lower `L` or `C` on large saturated planes.
- **Albers simultaneous contrast & Bezold–Brücke:** tint muted text slightly toward ground hue rather than sterile grey; verify hover lightness shifts for hue drift.
- **WCAG hard gates:** **`>= 4.5:1`** normal text (`< 24px` regular / `< 18.66px` bold, including 11–13px muted labels); **`>= 3:1`** large text and UI graphics.

## 5. High-contrast accessible tier (`[data-theme="high-contrast"]` / `prefers-contrast: more`)

When shipping a design system, operational workbench, or accessibility-critical interface, support a dedicated high-contrast layer alongside light/dark:
- **7:1 text & 3:1 borders:** target **`>= 7:1`** normal text (`#000`/`#fff` or deepest ink/paper pairs) and **`>= 3:1`** solid borders on every input, card, and button.
- **Borders replace elevation:** set soft shadows to `none` (`box-shadow: none`) and use crisp `1.5–2px` borders + double-ring focus outlines so structure reads unambiguously at any zoom.
- **Colorblind-safe status (Okabe-Ito discipline):** separate status hues perceptually (vermilion danger, sky/cobalt info, warm amber warning, deep blue-green success) and **always** pair hue with text, shape, or icon.
