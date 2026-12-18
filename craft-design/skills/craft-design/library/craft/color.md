# Color craft rules

Universal color rules applied on top of the active `DESIGN.md`. The
design system supplies the palette tokens; this file enforces how to
*use* them.

> Adapted from [refero_skill](https://github.com/referodesign/refero_skill)
> (MIT). All examples reference the standard tokens
> (`--bg`, `--surface`, `--surface-2`, `--fg`, `--muted`, `--border`, `--border-strong`, `--accent`).

## Palette structure

Plan only the palette layers that the artifact actually needs before writing any CSS (quiet neutral or contract canvas + 0–10% of one focal `--accent`; `--accent-2` and semantic status hues only when real data series or live states require them; pure monochrome/print with 0% chromatic accent is equally valid):

| Layer | Share of pixels | Tokens |
|---|---|---|
| **Neutrals / base** | Dominant (70–90% or contract canvas) | `--bg`, `--surface`, `--surface-2`, `--fg`, `--muted`, `--border`, `--border-strong` |
| **Focal accent** (one) | 0–10% | `--accent`, `--accent-on`, optional quiet tint `--accent-soft` (`color-mix(in oklch, var(--accent) 12%, transparent)`, never for body text) |
| **Conditional secondary** | Only if distinct data series/poles require | `--accent-2` |
| **Conditional semantic** | Only for live states/incidents | `--success`, `--warn`, `--danger` |
| **Effect** | <1% | gradients, glows; rarely justified |

## Surface planes & separation

Choose the surface organization that fits the genre and medium:

1. **Airy / structural:** whitespace, typographic scale, and hairline dividers (`1px solid var(--border)`) carry hierarchy without boxes, fills, or drop shadows.
2. **Layered / tactile:** stepped `oklch()` surfaces without **contour congestion** ("box inside a box"):
   - **Light — elevated on tinted canvas (`L_bg <= L_surface2 <= L_surface`):** `--bg` (`oklch(0.968 0.004 H)`) → `--surface-2` (`0.980`) → `--surface` (`0.998`) with `1px solid oklch(0.20 0.01 H / 0.10)` and a color-harmonized layered shadow.
   - **Light — recessed on pure white:** `#ffffff` canvas → `#f8fafd` / `#e5edf5` panels (`ΔL = -0.015..-0.055`) + `1px` line without shadows (Stripe, Emil Kowalski). Subtle pairs (`#f8fafd` on `#ffffff` with a soft border and no shadow) may emit non-blocking `advisory/weak-surface-separation` in `inspect.mjs` — keep it consciously when chosen (`advisory/sunken-inner-surface` applies instead to a recessed panel nested inside an elevated card on a tinted canvas).
   - **Dark (monotonic step-up & white-alpha):** solid steps (`0.14 → 0.19 → 0.23` or precision `ΔL = +0.025..+0.040`) or composited `rgba(255,255,255, 0.02 / 0.05 / 0.08)` layers (Linear, Raycast, Mercury) preserving canvas hue, with `oklch(1 0 0 / 0.08)` borders and top specular rims — declare every translucent surface, rim, and border as a `:root` token inside `/* tokens:start */ ... /* tokens:end */` and consume via `var(--...)` in component CSS to avoid `literal` warnings in `tokens.mjs check`.
   - **Transparent inner regions:** charts, KPIs, logs, and footers inside `--surface` stay `transparent` with `1px solid var(--border)` hairlines; reserve `--surface-2` for functional wells (`thead`, switch tracks, code blocks), never repainting nested blocks to `--bg`.
   - **Neutral chroma (`C`) & CTA regimes:** pick one neutral strategy — *achromatic* (`C = 0`, galleries/terminals), *micro-tinted* (`C_bg = 0.002–0.005`, `C_muted = 0.008–0.015` — 3–5× higher on mid-greys against simultaneous contrast), or *atmospheric* (`C = 0.020–0.055`, Stripe/Mercury). On dark tools, a **light-achromatic primary CTA** (`#e5e5e6`–`#ededed` + dark ink, Linear/Vercel/Raycast) is valid alongside chromatic CTAs; for vivid hardware/consumer brands, progressively enhance via `Display P3` / `oklch` `C > 0.25`.
   - **Alternate contrast chapters (`.on-dark`, `.band-chromatic`, `.chapter-light`):** 1–2 decisive chapters per page, re-declaring every dependent token inside the scope (`>= 4.5:1` / `>= 3:1`).

## Perceptual color & light physics

- **Helmholtz–Kohlrausch:** high-chroma hues read brighter than grey at identical `L`; slightly lower `L` or `C` on large saturated blocks/badges.
- **Simultaneous contrast (Albers) & Bezold–Brücke:** tint text on colored planes with the base hue instead of `rgba(0,0,0,α)`; check extreme hover/lightness steps for hue drift and compensate `H` slightly.
- **Unified light, shadows & borders (Comeau / Hobday / Tufte):** keep one overhead `x:y` light angle. On light themes, use color-harmonized 2–4-layer shadows (contact umbra + tinted penumbra, not muddy black blur). On dark themes, use lightness steps + top specular rim (`inset 0 0.5px 0` / `0 1px 0`) + `box-shadow: 0 0 0 1px` rings instead of `border`. Pair optical glass with chroma lift (`backdrop-filter: blur(20–24px) saturate(1.4–1.6)`) and subtle grain (`mix-blend-mode: overlay`) to prevent dark 8-bit banding. Obey **double-contrast borders** (darker than both planes on light; lighter than both on dark), add `inset 0 0 0 1px oklch(0 0 0 / 0.08)` on light-edge photos/avatars, and apply **Tufte's `1 + 1 = 3` / smallest effective difference** (never stack fill + heavy border + shadow). Declare every multi-layer shadow, specular rim, and `inset` edge (`oklch(0 0 0 / 0.08)`, `rgba(255,255,255,0.08)`, etc.) as a `:root` token inside `/* tokens:start */ ... /* tokens:end */` and reference it via `var(--...)` in component styles so `tokens.mjs check` emits zero `literal` warnings.

## Contrast minimums

Run these as gates, not goals:

| Pair | Minimum |
|---|---|
| Normal text (<24 px regular, or <18.66 px bold) on background | **4.5:1** |
| Large text (≥24 px regular or ≥18.66 px bold, per WCAG 2.1/2.2) | **3:1** |
| UI components and graphical objects against adjacent surfaces | **3:1** |

When the brand color clashes (low-contrast indigo on light background is
common), darken the accent to a `600`-level shade for text use; reserve
the brand-bright variant for fills only.

## Canvas polarity & contrast ceiling

Fatigue comes from **21:1 body-text contrast**, not `#000`/`#fff` alone. Soft defaults (`#0f0f0f`/`#fafafa`) remain safe; pure `#000000` or `#ffffff` canvases are equally valid (Vercel, Stripe, Pentagram, Teenage Engineering) **when body text stays around `15–18:1`** (`L <= 0.95` on black, e.g. `#ededed`; `L >= 0.20` on white, e.g. `#1a1a1a` / `#061b31`).

On dark surfaces, prefer semi-transparent white borders (`rgba(255,255,255,0.08)`) or `box-shadow` hairline rings — declared as `:root` tokens inside `/* tokens:start */ ... /* tokens:end */` and applied via `var(--...)` — over solid dark lines.

## Semantic color naming

Always name tokens by **purpose**, never by hue:

```css
/* good */
--accent: #2f6feb;
--success: #17a34a;

/* bad — locks you out of theming */
--blue-500: #2f6feb;
--green-500: #17a34a;
```

## Anti-defaults

- **Indigo `#6366f1`** (Tailwind `indigo-500`) is the most reliable
  AI-slop tell. The active `DESIGN.md` provides `--accent`; use it. If
  the brief truly needs indigo, make the user say so explicitly. If
  your `DESIGN.md` encodes indigo as `--accent`, that is intentional —
  `scripts/tokens.mjs` only flags hardcoded literals outside `:root`, so
  `var(--accent)` passes cleanly.
- **Two-stop "trust" gradient** (purple → blue, blue → cyan, etc.) on a
  hero is the second most reliable tell. A flat surface + one
  type-driven hierarchy beats it every time.
- **Decorative gradients with no functional purpose**. Gradients should
  separate hierarchies (header → body, primary CTA → secondary), not
  decorate empty space.
