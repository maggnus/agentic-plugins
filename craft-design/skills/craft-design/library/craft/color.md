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
2. **Layered / tactile:** stepped surfaces and subtle elevation separate interactive controls, panels, and overlays. When using layered surfaces in `oklch()`, obey monotonic lightness and avoid **contour congestion** ("box inside a box"):
   - **Light mode (`L_bg <= L_surface2 <= L_surface`):** `--bg` (`oklch(0.968 0.004 H)`) → elevated `--surface` (`oklch(0.998 0.002 H)`) with `1px solid oklch(0.20 0.01 H / 0.10)` and a two-layer physical shadow (contact occlusion + soft penumbra). Never make `--surface-2` darker than `--bg` (keep it `oklch(0.980 0.003 H)`).
   - **Dark mode (monotonic step-up):** `--bg` (`oklch(0.14 0.015 H)`) → `--surface` (`oklch(0.19 0.016 H)`) → `--surface-2` (`oklch(0.23 0.018 H)`) with `oklch(1 0 0 / 0.08)` border and `inset 0 1px 0 oklch(1 0 0 / 0.06)` top highlight.
   - **Transparent inner regions:** charts, KPI summaries, logs, specs, and button footers inside `--surface` use `background: transparent` with hairline `1px solid var(--border)` dividers. Reserve `--surface-2` strictly for functional wells (`thead`, switch tracks, code blocks); never paint nested blocks back to `--bg`.
   - **Alternate contrast chapters (`.on-dark`, `.band-chromatic`, `.chapter-light`):** reserve full-width inverted, saturated-brand, or gallery-light chapter bands for decisive narrative emphasis (1–2 per page, not as a mandatory default), and re-declare every dependent surface, ink, muted, border, and accent token inside the scope so contrast stays `>= 4.5:1` / `>= 3:1`.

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

## Dark themes

Avoid pure black and pure white — both cause vibration and eye strain.

| Token | Dark theme | Light theme |
|---|---|---|
| Background | `#0f0f0f` (not `#000`) | `#fafafa` (not `#fff`) |
| Foreground | `#f0f0f0` (not `#fff`) | `#111111` (not `#000`) |

On dark surfaces, prefer **semi-transparent white borders** over solid
dark borders — a 1px `rgba(255,255,255,0.08)` reads as structure
without adding visual noise.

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
