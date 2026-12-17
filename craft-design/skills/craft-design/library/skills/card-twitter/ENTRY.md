---
name: card-twitter
en_name: "Social Quote & Data Card"
description: "16:9 social quote or highlight data card crafted for X / Twitter posts with crisp typography, subtle architectural texture, and attribution."
en_description: "16:9 social quote or highlight data card crafted for X / Twitter posts with crisp typography, subtle architectural texture, and attribution."
category: card
scenario: marketing
aspect_hint: "1600×900 (16:9)"
tags: ["twitter", "x", "quote", "social-card", "share"]
craft:
  mode: prototype
  surface: web
  platform: desktop
  scenario: marketing
  preview:
    type: html
    entry: index.html
    reload: debounce-100
  design_system:
    requires: false
---

# Social Quote & Data Card

Produce a crisp, screenshot-ready 16:9 social share card (`1600×900` ratio) in a single self-contained HTML file.

## Composition guidelines

- **Fixed 16:9 frame**: center a responsive `aspect-ratio: 16 / 9` card (`max-width: 1200px`) with all colors, typefaces, and spacing bound to `:root` variables inside `/* tokens:start */ ... /* tokens:end */`.
- **Single focal statement**: place one sharp quote or headline metric in the visual center (2–3 lines max) using display typography with one restrained accent highlight.
- **Top metadata strip**: concise category label (`Quote`, `Insight`, `Data`, `Release`) on the left and quiet publication/brand mark on the right.
- **Author attribution footer**: author initials or real localized avatar, full name, role/handle, and publication date in tabular monospace.
- **Subtle graphic texture**: use an understated hairline grid or dot pattern derived from `var(--border)`—avoid heavy multi-color neon blurs or emoji badges.
- **Self-contained output**: inline CSS only (no external CDN scripts or Tailwind), high contrast (>= 4.5:1 body, >= 3:1 large text), and `data-craft-id` on the card, header, quote, and author regions.
