---
name: design-system
description: |
  Author a bespoke living design system and multi-theme token architecture
  as an interactive monograph specimen with live product proof, synchronized
  CSS tokens, and clean export to CSS, W3C DTCG JSON, and Tailwind v4.
triggers:
  - "design system"
  - "design tokens"
  - "token architecture"
  - "component library"
  - "style guide"
  - "ui kit"
  - "tailwind v4"
  - "dtcg"
craft:
  mode: design
  platform: web
  scenario: design-system
  preview:
    type: html
    entry: index.html
  design_system:
    requires: false
  craft:
    requires: [composition, color, typography, typography-hierarchy, state-coverage, animation-discipline, accessibility-baseline, anti-ai-slop]
---

# Design System Skill

Design and ship a living, authored **design system and multi-screen token
architecture** — delivered as an expressive interactive monograph specimen
(`index.html`), a single source-of-truth theme (`tokens.css`), and verified
production exports (CSS, W3C DTCG JSON, and Tailwind v4 `@theme inline`).

A strong design system is **never a sterile spreadsheet of colored squares**.
It is a manifesto of the product's visual world proved on real interactive
controls and a working slice of the actual product.

## Resource map

```
design-system/
├── ENTRY.md                           ← you are reading this
└── references/
    ├── token-architecture.md          ← 3-tier token layers, dark scopes & tokens.mjs loop
    └── checklist.md                   ← P0/P1 design-system verification checklist
```

Read both files in `references/` before writing code.

## Workflow

### Step 1 — Author the design manifesto & visual world

Before defining tokens, establish the system's identity (see
`library/craft/composition.md` and `library/directions.md`):
- **Physical referent & voice:** Name the tangible world this system inhabits
  (material, instrument, publication, or architectural grammar). It must pass
  the **logo-off test** — unmistakable even with the brand name hidden.
- **System principles (3–4 concrete laws):** Actionable trade-offs, not platitudes
  (e.g., *"Hairlines over drop-shadows; monotonic OKLch steps carry depth;
  numeric telemetry always uses tabular mono"* — never *"Clean and modern"*).
- **Theme polarity:** Decide the primary polarity (light-first, dark-first with
  light support, or dark-only) using the script-compatible dual-theme contract:
  - **Dual-theme (light-first or dark-first):** Always declare the light base
    tokens in `:root` and dark overrides in `[data-theme="dark"]` so
    `verify.mjs`, `shot.mjs --theme dark`, `tokens.mjs export --format dtcg` →
    `import`, and `--format tailwind-v4` roundtrip losslessly via `modes.dark`.
    For **dark-first** products that also support light mode, initialize the
    document with `<html data-theme="dark">` and let `[data-theme-toggle]`
    toggle `data-theme` between `"dark"` and `"light"` (removing the dark
    override so `:root` light tokens take effect). Never place the light mode in
    `[data-theme="light"]` over a dark `:root` when DTCG roundtrip is in scope.
  - **Dark-only (no light mode):** Declare dark tokens directly in `:root` and
    omit `[data-theme-toggle]`.
  - **High-contrast tier (recommended for accessible systems):** Support
    `@media (prefers-contrast: more)` and `[data-theme="high-contrast"]` as an
    **added flat theme (not a re-tint)**: `>= 7:1` body ink, `>= 4.5:1` control
    borders (keep decorative `--line` strictly distinct from interactive
    `--border`), `box-shadow: none` (borders carry elevation), forced-colors-safe
    double focus ring (`outline: 2px solid transparent; outline-offset: 2px;
    box-shadow: var(--focus-ring, 0 0 0 3px currentColor)`), and colorblind-safe
    Okabe-Ito status fills ringed by `*-ink` with unique stroke shapes (`check`,
    `triangle`, `cross`, `i`) alongside text.
  - Plus any intentional local contrast bands (`.on-dark`, `.band-chromatic`,
    `.chapter-light`) with all dependent tokens re-declared inside the scope.

### Step 2 — Architect the 3-tier token registry (keep V1 sharp)

Keep a first-version design system crisp and shippable rather than bloating into
a 140-token spreadsheet: aim for **`6–10` semantic color roles, `5–7` type styles,
`4` spacing steps, and `3` radii**, expanding only where real screens require it.
Document an explicit **usage ground** for every color role (which background it
is valid on — preventing light/dark misuse), and declare a separate `--*-ink`
token only when a fill hue fails `4.5:1` as text (reuse `var(--accent)` directly
when it already passes `4.5:1` as text).

Follow `references/token-architecture.md` to build the canonical theme inside
`/* tokens:start */ ... /* tokens:end */` (or a linked shared `tokens.css`
checked with `--project-css`):
1. **Tier 1 — Primitives & scales:** Controlled OKLch ramp steps, type stacks
   (loaded webfonts supporting the target script), modular type sizes, spacing
   steps, radii, elevation layers, and motion curves.
2. **Tier 2 — Semantic roles:** `--bg`, `--surface`, `--surface-2`, `--fg`,
   `--fg-2`, `--muted`, `--border`, `--border-strong`, `--accent`,
   `--accent-on`, plus semantic status roles (`--success`, `--warn`, `--danger`).
3. **Tier 3 — Interactive & component states:** Paired foreground/background/
   border tokens for `hover`, `focus-visible`, `active`, `disabled`, `selected`,
   and `error` — re-declared cleanly inside `[data-theme="dark"]` so every
   `var()` chain resolves with `>= 4.5:1` / `>= 3:1` contrast in both themes.

### Step 3 — Compose an interactive monograph (not a card dump)

Structure the specimen (`index.html`) with varied band grammar and real
interactivity in plain JS:
1. **Manifesto plate (first screen):** Monumental display title (`3.5×–6×` body),
   version/revision metadata, 1-line thesis, live **Light / Dark theme toggle**
   (`[data-theme-toggle]` toggling `data-theme` between `"dark"` and `"light"`
   on `<html>`; initialize `<html data-theme="dark">` for dark-first dual-theme
   systems), and an immediate visual signature (live token readout, typographic
   specimen plate, or interactive system preview).
2. **Color & surface architecture:** Live surface-plane stack (`--bg` →
   `--surface` → `--surface-2`), semantic role ledger with real contrast ratios
   computed or verified for the active theme, and interactive click-to-copy CSS
   variable names. Avoid uniform 4×4 color-chip card grids — pair an asymmetric
   rationale column (`0.38fr / 0.62fr`) with stepped physical planes and a ruled
   token table.
3. **Typographic scale & rhythm:** Live rendered scale from `--text-4xl` down to
   `--text-xs` displaying real product headlines, body measure (`58–68ch`), and
   `tabular-nums` data rows — showing exact font family, size, leading, and
   tracking tokens.
4. **Interactive component & state matrix:** Real, focusable, working controls
   (primary/secondary/ghost/danger buttons, text & select inputs with live
   validation, segmented tabs with keyboard arrow support, switches/toggles,
   status badges, ruled table rows) displayed across **`default`, `hover`,
   `focus-visible`, `active`, `disabled`, `error`, and `loading`** states.
   Enforce behavioral posture in both the live controls and their concise docs:
   - **Quiet is default:** neutral/outlined controls carry secondary work; solid
     Primary fill appears **at most once per view or action group**.
   - **No mystery disabled controls:** prefer omitting unavailable actions, or
     explain why inline rather than showing dead greyed-out buttons without context.
   - **Document behavior, not CSS:** state what each control *does* (press,
     keyboard navigation, error recovery) in 1–2 crisp sentences instead of
     repeating token values.
5. **Signature centerpiece — Live Product Proof:** Embed a real, working
   product micro-screen inside the specimen (e.g., an operational inspector
   panel, checkout/configurator flow, or dispatch ledger) built 100% from the
   exact same `:root` tokens. Toggling Light/Dark or density in the header
   must immediately transform this live product screen, proving the system works
   under realistic density and hierarchy pressure.
6. **Usage discipline, optional Cover & token handoff:** Concise Do / Don't
   pairings (showing structural contrast, CTA discipline, and anti-slop rules)
   plus a live preview of the exported CSS / DTCG / `ds-json` / Tailwind v4
   contract. When shipping a standalone Design System Package, author a clean
   `components/Cover/preview.html` (`<!-- @dsCard height=288 -->` — 3–5 solid
   identity color blocks + 1 geometric pattern derived from the scales + brand
   name at `64–120px`, with a 4-line token derivation comment atop the SVG,
   working identically in Light, Dark, and High Contrast); `export.mjs --format
   package` mounts it automatically above `preview.html`.

### Step 4 — Synchronize across screens, audit & export package

Use `scripts/tokens.mjs` and `scripts/export.mjs` to close the loop between the
specimen, additional product screens, and production codebases:

```sh
# 1. Validate token bindings, literals, themes & live mutations + WCAG/CVD audit
node <skill>/scripts/tokens.mjs check design/<slug>/index.html --width 1440,390 --strict
node <skill>/scripts/tokens.mjs audit design/<slug>/index.html

# 2. Extract the canonical tokens.css and sync sibling screens
node <skill>/scripts/tokens.mjs extract design/<slug>/index.html --out design/<slug>/tokens.css
node <skill>/scripts/tokens.mjs sync design/<slug>/tokens.css design/<slug>/screens/*.html

# 3. Export a standalone Design System Package (tokens.css, tokens.json, tokens.dtcg.json,
#    theme.tailwind.css, README.md with WCAG contrast tables, manifest.json, interactive preview.html)
node <skill>/scripts/export.mjs design/<slug>/tokens.css --format package --out design/<slug>/dist --name "<Brand>"

# 4. Prove DTCG and ds-json roundtrip integrity (0 warnings)
node <skill>/scripts/tokens.mjs import design/<slug>/dist/tokens.dtcg.json --out design/<slug>/dist/roundtrip-dtcg.css
node <skill>/scripts/tokens.mjs import design/<slug>/dist/tokens.json --out design/<slug>/dist/roundtrip-ds.css
```

For multi-screen workspaces that link `<link rel="stylesheet" href="./tokens.css">`,
pass `--project-css` to `tokens.mjs check` and `tokens.mjs export`.

### Step 5 — Verify & art-director review

1. Walk through `references/checklist.md` (every P0 item must pass).
2. Run `verify.mjs` at `1440,390` — confirm zero `errors`, zero `tokenWarnings`,
   and zero `unresolvedReviews` across **default, opposite polarity (`dark` or
   `light` on dark-first pages), declared `[data-theme="high-contrast"]`, and
   interactive tab states**. `verify.mjs` automatically tests the opposite
   polarity on both light-first and dark-first (`<html data-theme="dark">`)
   dual-theme pages as well as declared `[data-theme="high-contrast"]` tiers.
3. Apply **tiered visual inspection** on the rendered captures (`overview-1440.png`,
   `overview-390.png`, `frame-1440-s1.png`, `frame-390-s1.png`, plus
   `overview-dark-*.png` / `overview-light-*.png` / `overview-high-contrast-*.png` /
   `overview-tabs.png` if generated, and `flaggedStrips` at 1:1): confirm the
   specimen reads like a studio monograph, passes the logo-off test, and proves
   the system in its live product slice.

## Output contract

Deliver the self-contained monograph specimen (`index.html`), canonical
`tokens.css`, any requested sibling screens synced to it, and verified export
files (`tokens.dtcg.json`, `theme.tailwind.css`) when token handoff is in scope.
