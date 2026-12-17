---
name: poster-hero
en_name: "Marketing Poster"
description: "Vertical 9:16 or 3:4 display poster for product launches, cultural events, or announcements with high-impact typography and geometric graphic composition."
en_description: "Vertical 9:16 or 3:4 display poster for product launches, cultural events, or announcements with high-impact typography and geometric graphic composition."
category: poster
scenario: marketing
aspect_hint: "900×1200 or 1080×1920 vertical"
tags: ["poster", "launch", "event", "print", "billboard"]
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

# Marketing Poster

Produce a single self-contained HTML vertical poster (`900×1200` or `1080×1920`) with decisive poster typography, a strong focal graphic, and concrete factual metadata.

## Composition guidelines

- **Fixed-frame canvas**: center the poster frame (`aspect-ratio: 3 / 4` or `9 / 16`, bounded cleanly for `--fit` inspection) with all colors, fonts, spacing, and radii declared in `:root` inside `/* tokens:start */ ... /* tokens:end */`.
- **Focal hero mass**: pair one oversized display headline (short, 2–5 words at poster scale) or a bespoke domain-specific inline SVG / localized artwork with generous negative space.
- **Concrete metadata band**: present 3–4 essential facts (date, venue, highlights, or release facts) in a crisp ruled grid or column—never decorative emoji icons or vague filler copy.
- **Footer anchor**: place the brand mark, URL or event schedule, and optional crisp inline SVG QR mark in a clean footer strip separated by a hairline rule.
- **Economical palette**: derive colors from the subject's visual contract—a bold neutral/paper or deep ink ground plus one focal `--accent` (no purple/indigo AI-slop gradient washes).
- **Self-contained output**: inline CSS and SVG only (no Tailwind CDN or external JS), semantic markup, and `data-craft-id` on headline, visual, details, and footer regions.
