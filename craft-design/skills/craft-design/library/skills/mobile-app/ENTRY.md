---
name: mobile-app
description: |
  Full-bleed responsive mobile web interface designed first for 390px phone
  viewports and adapting cleanly to desktop widths. Covers feeds, detail views,
  onboarding, profiles, checkout/forms, and focused single-tool screens. Use
  when the brief asks for "mobile app", "iOS app", "Android app", "phone screen",
  or "app UI".
triggers:
  - "mobile app"
  - "ios app"
  - "android app"
  - "phone screen"
  - "app ui"
  - "app mockup"
craft:
  mode: prototype
  platform: mobile
  scenario: design
  preview:
    type: html
    entry: index.html
  design_system:
    requires: true
    sections: [color, typography, layout, components]
  craft:
    requires: [state-coverage, animation-discipline]
---

> **craft-design adaptation.** Deliver a full-bleed responsive mobile web interface at `390px` (compact header `<= 56px`, thumb-zone bottom navigation with `env(safe-area-inset-bottom)` clearance when top-level sections warrant tabs, all touch targets `>= 44×44px`) that adapts cleanly to `1440px`. Do not draw fake phone bezels, Dynamic Island, or OS status-bar chrome inside the screen, do not freeze multi-view briefs into a single static screen when interactive views or tabs are requested, and write a normal self-contained HTML file (no wrapper tags). Follow the subject's visual contract for typography and an economical palette (neutral base + one restrained focal `--accent`, adding extra hues only for distinct data or real alerts), with whitespace, type scale, and hairline rules carrying structure.

# Mobile App Skill

Produce a self-contained, full-bleed responsive mobile web interface (`index.html`) crafted for `390px` viewports and adapting cleanly to desktop (`1440px`).

## Resource map

```
mobile-app/
├── ENTRY.md                 ← you're reading this
└── references/
    ├── layouts.md           ← 6 screen archetypes (Feed / Detail / Onboarding / Profile / Checkout / Focus)
    └── checklist.md         ← P0/P1/P2 self-review
```

## Workflow

### Step 1 — Ground in the visual contract

Read the active `DESIGN.md` / `tokens.css` (or project brand contract). Bind every palette color, display/body/mono font stack, spacing step, and corner radius to `:root` CSS variables inside `/* tokens:start */ ... /* tokens:end */`. Follow the contract's display typography—do not force serif headings on utilitarian or sans-led apps.

### Step 2 — Choose screen archetype(s) and navigation

Select the archetype(s) in `references/layouts.md` that fit the brief:

| Brief language | Archetype |
|---|---|
| feed, inbox, timeline, list, messages, notifications | A — Feed |
| article, post, item, recipe, song, product, detail view | B — Detail |
| sign-up, welcome, intro, walkthrough, tour | C — Onboarding |
| profile, account, user page, bio | D — Profile |
| checkout, payment, order, form, settings step | E — Checkout / form |
| timer, map, tracker, focused single tool | F — Focus / hero card |

- If the brief asks for a single focused screen, keep one clear job per screen.
- If the brief requests multiple views, tabs, or interactive flows, wire real tab/view switching in plain JS instead of freezing into one static screen.
- Show a thumb-zone bottom navigation bar (`padding-bottom: max(12px, env(safe-area-inset-bottom))`) for multi-destination apps (Feed, Focus, Profile); omit bottom tabs on focused modal/linear tasks (Detail, Onboarding, Checkout) and pad main content so fixed bars never overlap the last interactive control.

### Step 3 — Build full-bleed and responsive

- Render directly in the viewport—never draw fake iPhone bezels, Dynamic Island notches, simulated status bars (clock/signal/battery), or home indicators inside the artifact. If a presentation device frame is ever needed externally, `library/frames/` handles framing outside the screen HTML.
- Keep the mobile header compact (`<= 56px`, one row), body copy `>= 15px`, and every interactive control (`button`, `a`, `input`, tab, list row) at least `44×44px` on `<= 768px`.
- Adapt cleanly to `1440px` (e.g., centered readable column, side navigation rail, or master-detail layout) with zero horizontal overflow at both `390px` and `1440px`.
- Use real localized images or concept-driven art-directed compositions—never generic grey `.ph-img` boxes or remote hotlinks.
- Tag major landmarks, headers, controls, and views with `data-craft-id="slug"`.

### Step 4 — Self-check

Run through `references/checklist.md` and then verify with `verify.mjs` at `390,1440`:
- Full-bleed responsive screen with zero simulated OS chrome or device bezels
- Every touch target `>= 44×44px`, body text `>= 15px`, safe-area clearance on fixed bottom bars
- Economical palette from `:root` tokens (one restrained focal `--accent`, clean surfaces without nested grey boxes)
- Interactive tabs, toggles, forms, and primary actions work cleanly

## Output contract

Write a standalone self-contained HTML file (normally `index.html`) directly to disk and verify it with `verify.mjs`.
