# Token Architecture & `tokens.mjs` Pipeline

Practical rules for structuring a multi-theme token system that validates
cleanly under `tokens.mjs check`, syncs across screens, and exports losslessly
to CSS, W3C DTCG JSON, and Tailwind v4. (Color contrast floors and typography
scale math live in `library/craft/color.md` and `library/craft/typography.md`.)

---

## 1. Three-tier token hierarchy

Separate raw values from meaning and interaction state so changing a brand
accent or flipping polarity touches only the registry, never component CSS.

| Tier | Purpose | Naming pattern | Example |
|---|---|---|---|
| **1. Primitives & scales** | Raw palette ramps, font stacks, modular sizes, spacing, radii, curves | `--ink-*`, `--font-*`, `--text-*`, `--leading-*`, `--tracking-*`, `--space-*`, `--radius-*`, `--motion-*`, `--ease-*` | `--ink-950: oklch(14% 0.01 250);`<br>`--space-4: 16px;` |
| **2. Semantic roles** | Surface planes, ink hierarchy, borders, brand accent, status cues | `--bg`, `--surface`, `--surface-2`, `--fg`, `--fg-2`, `--muted`, `--border`, `--border-strong`, `--accent`, `--accent-on`, `--success`, `--warn`, `--danger` | `--bg: var(--ink-50);`<br>`--fg: var(--ink-950);` |
| **3. State & component tokens** | Paired interactive states and focus/feedback contracts | `--accent-hover`, `--accent-active`, `--focus-ring`, `--disabled-bg`, `--disabled-fg`, `--danger-soft`, `--shadow-*` / `--elev-*` | `--accent-hover: oklch(42% 0.19 258);`<br>`--focus-ring: oklch(55% 0.18 258);` |

**Rule of thumb:** Components only reference Tier 2 and Tier 3 tokens (plus
scale tokens like `--space-*`, `--text-*`, `--radius-*`). Never hardcode raw
primitives directly into component color rules.

---

## 2. Prefix conventions for automatic `tokens.mjs export` grouping

`tokens.mjs export --format dtcg` and `--format tailwind-v4` infer token groups
and DTCG `$type` directly from CSS custom-property prefixes:

| CSS token prefix | DTCG JSON group (`$type`) | Tailwind v4 `@theme` target |
|---|---|---|
| `--bg`, `--surface*`, `--fg*`, `--muted`, `--border*`, `--accent*`, `--success*`, `--warn*`, `--danger*`, `--ink*`, `--color-*` | `color.*` (`color`) | `--color-*` |
| `--font-display`, `--font-body`, `--font-mono` | `font.*` (`fontFamily`) | `--font-*` |
| `--text-*`, `--font-size-*`, `--leading-*`, `--line-height-*`, `--tracking-*`, `--letter-spacing-*`, `--weight-*`, `--font-weight-*` | `typography.*` (`dimension` / `number`) | `--text-*`, `--leading-*`, `--tracking-*`, `--font-weight-*` |
| `--space-*` | `spacing.*` (`dimension`) | `--spacing-*` |
| `--radius-*` | `radius.*` (`dimension`) | `--radius-*` |
| `--shadow-*`, `--elev-*` | `shadow.*` (`shadow` / `string`) | `--shadow-*` |
| `--motion-*`, `--ease-*` | `motion.*` (`duration` / `cubicBezier`) | `--ease-*` / motion vars |

Keep dimensions explicit with CSS units (`16px`, `0.5rem`, `150ms` — never
unitless lengths for spacing/radii/font-size) so DTCG export and re-import stay
strictly valid.

> **Tailwind v4 typography naming note:** `tokens.mjs` maps `--text-*` /
> `--font-size-*` → `--text-*`, `--leading-*` / `--line-height-*` → `--leading-*`,
> `--tracking-*` / `--letter-spacing-*` → `--tracking-*`, and `--weight-*` /
> `--font-weight-*` → `--font-weight-*` inside `@theme`. Custom names such as
> `--font-display-size` or `--font-heading-weight` export to DTCG `typography.*`
> as `dimension` / `number`, but do **not** auto-map into Tailwind v4 `@theme` —
> use `--text-*` / `--font-size-*` and `--weight-*` / `--font-weight-*` whenever
> Tailwind v4 export is in scope.

---

## 3. Dual-theme schema & alternate surface scopes

Always declare dual-theme systems on the **canonical `:root` + `[data-theme="dark"]`
schema** so `verify.mjs`, `shot.mjs --theme dark`, `tokens.mjs export --format dtcg`
→ `tokens.mjs import`, and `--format tailwind-v4` work with zero token loss:

- **Light-first dual-theme:** Keep light base tokens in `:root` and dark
  overrides in `[data-theme="dark"]`. Start on `<html>` (or `data-theme="light"`),
  and wire `[data-theme-toggle]` to switch `data-theme` between `"dark"` and `"light"`.
- **Dark-first dual-theme:** Still keep light base tokens in `:root` and dark
  overrides in `[data-theme="dark"]`, and initialize the document with
  `<html data-theme="dark">`. Clicking `[data-theme-toggle]` switches
  `data-theme` between `"dark"` and `"light"` (removing the dark override so
  `:root` light tokens apply). `verify.mjs` detects dark-first automatically and
  verifies the opposite `light` polarity (`tokens-light` + `inspect-light` +
  `overview-light-*.png`).
- **High-contrast & custom themes (`[data-theme="high-contrast"]` / `[data-theme="<id>"]`):**
  Declare additional named themes inside `/* tokens:start */ ... /* tokens:end */`.
  `tokens.mjs export` preserves all `[data-theme="<id>"]` scopes across `css`,
  `dtcg` (`$extensions["craft-design"].modes.<id>`), and `tailwind-v4`, and
  `tokens.mjs import` roundtrips them cleanly. `verify.mjs` automatically tests
  declared `[data-theme="high-contrast"]` and `@media (prefers-contrast: more)`
  tiers against WCAG AAA (`>= 7:1` normal / `>= 4.5:1` large text / `>= 3:1` borders).
- **Pure dark-only (no light mode):** Declare dark tokens directly in `:root`
  and omit `[data-theme-toggle]`.
- **Do not use `[data-theme="light"]` as a second mode over a dark `:root`:**
  `tokens.mjs import` roundtrips `:root` + `modes.dark` (`[data-theme="dark"]`),
  so `[data-theme="light"]` overrides would be dropped on DTCG re-import.

CSS custom property `var()` chains resolve **where they are declared**. Inside
`[data-theme="dark"]` and local contrast chapters (`.on-dark`, `.band-chromatic`,
`.chapter-light`), re-declare every semantic or derived token that depends on
an overridden value:

```css
/* tokens:start */
:root {
  --bg:            oklch(94.5% 0.005 240);
  --surface:       oklch(100% 0 0);
  --surface-2:     oklch(97.3% 0.003 240);
  --fg:            oklch(16% 0.012 250);
  --fg-2:          oklch(32% 0.012 250);
  --muted:         oklch(46% 0.012 250);
  --line:          oklch(16% 0.012 250 / 0.14); /* decorative hairline divider */
  --border:        oklch(55% 0.012 250);        /* interactive control border >= 3:1 */
  --border-strong: oklch(40% 0.012 250);
  --accent:        oklch(46% 0.15 258);
  --accent-on:     oklch(99% 0.002 258);
  --accent-hover:  oklch(40% 0.15 258);
  --focus-ring:    oklch(50% 0.16 258);
}

[data-theme="dark"] {
  --bg:            oklch(17% 0.010 250);
  --surface:       oklch(21% 0.012 250);
  --surface-2:     oklch(26% 0.014 250);
  --fg:            oklch(94% 0.006 250);
  --fg-2:          oklch(82% 0.008 250);
  --muted:         oklch(71% 0.010 250);
  --line:          oklch(100% 0 0 / 0.11);      /* decorative hairline divider */
  --border:        oklch(56% 0.010 250);        /* interactive control border >= 3:1 */
  --border-strong: oklch(72% 0.010 250);
  --accent:        oklch(76% 0.12 258);
  --accent-on:     oklch(17% 0.012 258);
  --accent-hover:  oklch(82% 0.10 258);
  --focus-ring:    oklch(78% 0.12 258);
}
/* tokens:end */
```

### Critical theme-scope rules

1. **No dark-only orphan tokens:** Every custom property overridden inside
   `[data-theme="dark"]` must first exist in `:root` so both themes share the
   exact same contract and `tokens.mjs export --format dtcg` → `import`
   roundtrips cleanly with 0 warnings and zero lost tokens.
2. **Monotonic surface elevation:**
   - In **light mode**, obey `L_bg <= L_surface-2 <= L_surface` (`94.5% → 97.3% → 100%`,
     with `deltaL >= 0.026` between planes so containers pass without
     `sunken-inner-surface` or `weak-surface-separation`).
   - In **dark mode**, `--bg` typically sits at or above `#0f0f0f`
     (`oklch(16%–17% ...)`) — pure `#000000` is also valid when body text
     contrast stays within `15–18:1` (`L <= 0.95`, e.g. `#ededed`, per
     `color.md`) — stepping lightness upward (`--bg` < `--surface` <
     `--surface-2`, e.g., `17% → 21% → 26%`) with translucent white hairlines
     rather than dark drop shadows.
3. **Tailwind v4 dark overrides:** `tokens.mjs export --format tailwind-v4`
   automatically maps unprefixed tokens (`--bg`) into `@theme inline { --color-bg: var(--bg); }`
   and dark-overridden already-prefixed tokens (`--color-brand`) into plain
   `@theme` so runtime `[data-theme="dark"]` switching keeps working without
   baking light literals into utilities.

---

## 4. End-to-end `tokens.mjs` workflow

| Goal | Command |
|---|---|
| Validate inline theme + mutations | `node <skill>/scripts/tokens.mjs check design/<slug>/index.html --width 1440,390 --strict` |
| Validate linked stylesheet in multi-screen repo | `node <skill>/scripts/tokens.mjs check design/<slug>/index.html --project-css --width 1440,390 --strict` |
| Check dark polarity explicitly | `node <skill>/scripts/tokens.mjs check design/<slug>/index.html --theme dark --width 1440,390 --strict` |
| Check light polarity explicitly (dark-first dual-theme) | `node <skill>/scripts/tokens.mjs check design/<slug>/index.html --theme light --width 1440,390 --strict` |
| Extract shared `tokens.css` from specimen | `node <skill>/scripts/tokens.mjs extract design/<slug>/index.html --out design/<slug>/tokens.css` |
| Propagate `tokens.css` to sibling screens | `node <skill>/scripts/tokens.mjs sync design/<slug>/tokens.css design/<slug>/screen-*.html` |
| Import external W3C DTCG / Style Dictionary JSON | `node <skill>/scripts/tokens.mjs import tokens.json [--dark dark.json] --map map.json --out design/<slug>/tokens.css` |
| Export standalone CSS / DTCG / Tailwind v4 | `node <skill>/scripts/tokens.mjs export design/<slug>/tokens.css --format css\|dtcg\|tailwind-v4 --out <file>` |

**Verification discipline:** Keep `tokens.mjs check --strict` at **0 warnings**
(no unused custom tokens, no raw literals outside the theme, no alias cycles)
and confirm that exported `tokens.dtcg.json` re-imports cleanly via
`tokens.mjs import` with `0 warning(s)`.
