# Design System Checklist

Run this audit before running `verify.mjs` and again during tiered visual
inspection (`overview-1440.png`, `overview-390.png`, opening frames, state
overviews, and `flaggedStrips`). **P0 = must pass before delivery; P1 = should pass for studio finish.**

## P0 — Must pass

- [ ] **Single source of truth (`tokens.css`).** Every color, font family, font
  size, line-height, radius, shadow, and motion token lives inside
  `/* tokens:start */ ... /* tokens:end */` (or a single linked `tokens.css`
  verified with `--project-css`). Zero raw hex/rgb/oklch color literals or
  magic font/radius literals outside the theme block.
- [ ] **Both themes pass WCAG contrast.** Dual-theme systems declare light base
  tokens in `:root` and dark overrides in `[data-theme="dark"]` (dark-first
  dual-theme products start on `<html data-theme="dark">` with `[data-theme-toggle]`
  switching between `"dark"` and `"light"`; single-polarity dark-only systems
  keep dark tokens in `:root` without `[data-theme-toggle]`). Both polarities
  must satisfy `>= 4.5:1` for normal text and `>= 3:1` for large text (`>= 24px`
  or `>= 18.66px` bold) and UI components/borders (and `>= 7:1` / `>= 4.5:1` /
  `>= 3:1` borders in `[data-theme="high-contrast"]`). `verify.mjs` checks both
  polarities automatically (including light polarity on dark-first pages) plus
  any declared `[data-theme="high-contrast"]` tier.
- [ ] **Complete live state matrix.** Interactive controls demonstrate real,
  accessible states: `default`, `hover`, `focus-visible`, `active`, `disabled`,
  `error`, and `loading`. Hover never dims text below contrast minimums;
  `:focus-visible` ring is crisp in both light and dark modes; only `disabled`
  may reduce contrast.
- [ ] **Real live product proof inside the specimen.** The monograph includes
  at least one realistic, interactive product micro-screen (panel, form flow,
  or operational ledger) consuming the exact same `:root` tokens — reacting live
  when Light/Dark or system controls change.
- [ ] **Clean export & DTCG roundtrip.** Dual-theme tokens stay on the canonical
  `:root` (light base) + `[data-theme="dark"]` (`modes.dark`) schema rather than
  putting a second mode in `[data-theme="light"]`. When exporting tokens,
  `tokens.mjs export --format css`, `--format dtcg`, and `--format tailwind-v4`
  all exit `0`, and `tokens.mjs import <tokens.dtcg.json>` roundtrips back to
  CSS with **0 warnings** and zero lost tokens (no dark-only orphan tokens, no
  alias cycles, no unitless dimensions).
- [ ] **Multi-screen synchronization.** If the deliverable includes multiple
  HTML screens alongside the specimen, all screens share identical theme blocks
  synced via `tokens.mjs sync` (or link the same `tokens.css` with
  `--project-css`).
- [ ] **Passes the logo-off test.** Cover the system name in the rendered PNG:
  typography, surface materiality, grid discipline, and accent restraint still
  identify a distinct, authored visual world — never a generic white-and-indigo
  component cheat sheet.
- [ ] **Inspectable & responsive.** Major regions, specimens, and repeated
  items carry unique `data-craft-id` attributes; `1440px` and `390px` render
  with zero horizontal overflow, zero clipped labels, and `>= 44×44px` touch
  targets on `<= 768px`.

## P1 — Should pass

- [ ] **Monograph composition, not card monotony.** Consecutive sections vary
  structural grammar (manifesto plate → stepped surface planes → ruled token
  ledger → interactive state matrix → asymmetric live product proof → Do/Don't
  rules). Never three uniform card grids in a row.
- [ ] **Three-tier token clarity.** Primitives, semantic roles, and state
  overrides are clearly separated; components consume semantic/state tokens
  (`var(--surface)`, `var(--accent-hover)`), never raw primitive scales
  directly where theme polarity matters.
- [ ] **Real loaded typography for the target script.** Display, body, and mono
  fonts load cleanly (verified visually on 1:1 PNGs) and support all required
  glyphs (Latin, Cyrillic, etc.) with `tabular-nums` on every specimen metric
  and token readout.
- [ ] **Live interactive utility.** Theme switcher (Light/Dark), keyboard-
  accessible tabs, live form error/success states, and click-to-copy token
  helpers actually work in plain JS without dead buttons or `scrollIntoView()`.
- [ ] **Strict CTA & accent discipline.** One solid primary CTA per action
  group; `--danger` remains outlined beside primary actions until confirmation;
  neutral surfaces anchor the composition while `--accent` leads decisively.
