---
name: web-prototype
description: |
  General-purpose desktop web prototype in a single self-contained HTML file.
  Optional engineering primitives live in `assets/template.html` and
  `references/layouts.md`. Default for any landing, marketing, docs, or SaaS
  web page when no more specific skill matches.
triggers:
  - "prototype"
  - "mockup"
  - "landing"
  - "single page"
  - "marketing page"
  - "homepage"
craft:
  mode: prototype
  platform: desktop
  scenario: design
  preview:
    type: html
    entry: index.html
  design_system:
    requires: true
    sections: [color, typography, layout, components]
  craft:
    requires: [animation-discipline]
---

> **craft-design adaptation.** Reuse engineering primitives (reset, responsive tokens, accessible controls) from `assets/template.html` or `references/layouts.md` only as optional building blocks — never copy a canned section sequence or freeze global classes for a bespoke subject. Derive palette and surface staging from the chosen `regime` and visual contract (do not enforce a neutral-canvas cap on `editorial` briefs). **Media framing override (`references/checklist.md`):** `object-fit: cover` (with explicit `object-position`) is encouraged for full-bleed and croppable photography; reserve `contain` or natural intrinsic aspect ratio for UI screenshots, technical diagrams, and artworks. Vary section structures instead of uniform card grids, and bind every visual value to `:root` tokens.

# Web Prototype Skill

Produce a single, self-contained HTML web prototype (`index.html`) tailored to the brief and active visual contract.

## Resource map

```
web-prototype/
├── ENTRY.md                 ← you're reading this
├── assets/
│   └── template.html        ← optional starter primitives (reset, responsive tokens, accessible controls)
└── references/
    ├── layouts.md           ← optional section building blocks for reference
    └── checklist.md         ← P0/P1/P2 self-review
```

## Workflow

### Step 1 — Ground in the visual contract

Read the active `DESIGN.md` / `tokens.css` (or project brand / custom visual contract). Define the full `:root` token block inside `/* tokens:start */ ... /* tokens:end */` (palette, typography, scale, spacing, radii). You may borrow low-level reset or responsive utility primitives from `assets/template.html`, but adapt classes, typography, and layout geometry to the subject rather than freezing the starter's house style.

### Step 2 — Plan a bespoke section rhythm

Derive sections directly from the user's brief and content structure. Alternate structures across consecutive bands (hero, asymmetric split, ruled log list, comparison table, interactive configurator/tabs, pull quote, closing CTA)—avoid repeating identical card grids back to back. `references/layouts.md` provides optional markup sketches for common section types.

### Step 3 — Author concrete content & real imagery

- Replace every placeholder with concrete, subject-specific copy and real data; omit any section that has nothing specific to say.
- **Real imagery, never remote hotlinks.** For named real-world referents, fetch/verify the real image into local `img/` and reference it relatively with matching intrinsic `width` and `height` (`object-fit: contain` or natural flow; `cover` only for intentionally croppable decoration). Never leave unlabeled `.ph-img` boxes as final imagery.
- Wire real interactivity in plain JS (tabs, filters, toggles, forms with inline validation) wherever the prototype represents an interactive surface.
- Add `data-craft-id="<unique-slug>"` to top-level sections, headings, primary controls, and repeated items.

### Step 4 — Self-check & verify

Run through `references/checklist.md` (P0 items must pass), then run `verify.mjs` at `1440,390`:
- Every decorative color, font, and spacing value resolves from `:root` tokens.
- Display typography matches the subject's visual contract (serif, geometric sans, or engineered grotesk as appropriate—never default Inter/Roboto/Arial for display unless contracted).
- Economical palette: quiet neutral canvas + one focal `--accent` (no purple/indigo AI-slop gradients or emoji feature icons).
- Clean responsive reflow at `390px` and `1440px` with zero horizontal overflow and no `scrollIntoView()` calls.

## Output contract

Write the completed self-contained HTML directly to the canonical project file (normally `index.html`) and verify it with `verify.mjs`.
