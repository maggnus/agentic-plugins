# Mobile app checklist

Run this before finishing and running `verify.mjs`. P0 must pass.

## P0 — must pass

- [ ] **Full-bleed responsive screen, zero fake OS chrome.** No drawn iPhone bezel, Dynamic Island, simulated status bar (clock/signal/battery), or fake home indicator inside the HTML.
- [ ] **Viewport responsiveness (`390px` and `1440px`).** Renders full-bleed at `390px` with zero horizontal overflow and adapts cleanly to desktop `1440px` (centered column, side rail, or master-detail).
- [ ] **Safe-area clearance on fixed bottom navigation.** Any fixed bottom tab bar applies `env(safe-area-inset-bottom)` to its bottom padding, and `<main>` reserves matching bottom padding so the last interactive control is never occluded.
- [ ] **Tap targets >= 44×44px.** Every `<button>`, `<a>`, `<input>`, tab, and clickable list row meets the 44px touch target floor on `<= 768px`.
- [ ] **Body text >= 15px.** Secondary captions and metadata stay >= 12px and readable at 4.5:1 contrast.
- [ ] **Economical palette bound to `:root` tokens.** Neutral canvas dominates with one restrained focal `--accent`; extra hues appear only for distinct data series or real alerts.
- [ ] **Real imagery or art-directed concepts, no remote hotlinks or bare `.ph-img` boxes.** Localize named real-world images under `img/` with intrinsic `width`/`height`; never leave broken external URLs.
- [ ] **Tab bar matches the screen kind.** Linear/focused flows (detail, onboarding, checkout) omit bottom tabs; multi-destination apps (feed, focus, profile) provide working bottom navigation.
- [ ] **Typography follows the visual contract.** Use the contract's display and body faces (sans or serif as appropriate—never default Inter/Roboto/Arial for display unless contracted).
- [ ] **No emoji as functional UI icons.** Use clean inline SVG icons.
- [ ] **`data-craft-id` on header, navigation, main views, and major controls.**

## P1 — should pass

- [ ] **Interactive controls work.** Tabs switch views, toggles and steppers update state, and forms validate inline when the brief specifies interactive flows.
- [ ] **Compact single-row header (`<= 56px`).** Keeps primary content immediately visible above the fold on `390×844`.
- [ ] **Tabular numerals** (`font-variant-numeric: tabular-nums`) for counts, prices, timers, and dates.
- [ ] **Real, specific copy.** Concrete names, figures, and states rather than generic placeholders.
- [ ] **Clean surfaces without nested grey boxes.** Use whitespace, type scale, and hairline `1px solid var(--border)` rules to separate sections.
