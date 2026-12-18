---
name: saas-landing
description: |
  Single-page SaaS or product landing page with bespoke section architecture,
  strong typographic hierarchy, and self-contained HTML/CSS. Respects the
  active visual contract and DESIGN.md tokens.
  Trigger keywords: "saas landing", "marketing page", "product landing".
triggers:
  - "saas landing"
  - "marketing page"
  - "product landing"
craft:
  mode: prototype
  platform: desktop
  scenario: marketing
  preview:
    type: html
    entry: index.html
    reload: debounce-100
  design_system:
    requires: true
    sections: [color, typography, layout, components]
  craft:
    requires: [typography, color, anti-ai-slop, laws-of-ux]
  inputs:
    - name: product_name
      type: string
      required: true
    - name: tagline
      type: string
      required: true
    - name: has_pricing
      type: boolean
      default: true
    - name: proof_count
      type: integer
      default: 3
      min: 0
      max: 6
  outputs:
    primary: index.html
  capabilities_required:
    - file_write
---

> **craft-design adaptation.** Derive section grammar, pacing, polarity, and grid proportions from the chosen `regime` and visual contract rather than a canned section sequence. In `instrument` routes, lean on a clean neutral canvas with one restrained focal `--accent`; in `editorial` routes, richer material grounds, cohesive photography, or deliberate contrast chapters (`.on-dark`, `.band-chromatic`, `.chapter-paper`) are welcome when they fit the subject. Vary section silhouettes instead of repeating uniform card grids, keep copy free of synthetic AI clichés (`anti-ai-slop.md`), and bind every visual value to `:root` semantic tokens.

# SaaS Landing Skill

Produce a single-page, self-contained SaaS or product landing page (`index.html`).

## 1. Read the visual contract

Before writing HTML:
- Read the active `DESIGN.md` and `tokens.css` (or project brand / custom visual contract).
- Map palette roles, display/body/mono fonts, spacing scale, and elevation posture into `:root` tokens inside `/* tokens:start */ ... /* tokens:end */`.
- Respect any "Agent Prompt Guide" or brand posture rules in `DESIGN.md`—they take precedence over generic defaults.

## 2. Design the section architecture from the brief

Compose the section cadence around what helps a visitor decide—do not stamp out an identical 6-band template for every product:
- **Opening hero**: clear focal thesis (short headline at display scale, concise subhead, one primary CTA + optional quiet secondary action) paired with a concrete product visual, live interactive preview, or structured specification.
- **Evidence & capabilities**: vary structure across bands—asymmetric splits, comparison tables, interactive calculators/tabs, ruled specifications, or real product workflows rather than stacked uniform 3-card grids.
- **Proof & pricing** (when relevant to the brief): grounded customer quotes/logos or concrete transparent pricing tiers with interactive billing toggle if applicable.
- **Closing action & minimal footer**: repeat the primary CTA once at the end (never multiple competing primary buttons in the same viewport), followed by a crisp footer.

## 3. Apply tokens, typography, and restraint

- Bind every color, font, spacing, and radius to `:root` CSS variables—no stray hardcoded decorative hex values.
- Let whitespace, type scale, and `1px solid var(--border)` hairlines carry structure; treat `.on-dark` or tinted bands as rare dramatic contrast rather than default stripes.
- Reserve `--accent` for primary actions and key focal highlights; keep neutral canvas dominant (70–90%).
- Keep display and body voices distinct unless the contract specifies a single utilitarian family, with reachable fonts and sensible system fallbacks.

## 4. Write the self-contained file

Output a single self-contained `index.html` with:
- All CSS inline in `<style>` with `/* tokens:start */ ... /* tokens:end */`.
- Plain inline JS only for real interactive controls (tabs, pricing toggles, interactive demos, form validation)—no external JS bundles.
- Semantic HTML (`<header>`, `<nav>`, `<main>`, `<section>`, `<footer>`) and `data-craft-id="<unique-slug>"` on regions, headings, CTAs, and repeated items.
- Intrinsic responsive grids (`repeat(auto-fit, minmax(min(100%, Npx), 1fr))`, `clamp()`) so `1440px`, `768px`, and `390px` all reflow cleanly with zero horizontal overflow.

## 5. Self-check

Before running `verify.mjs`, verify:
- [ ] Every block carries concrete, subject-specific facts—no filler copy or invented vanity metrics.
- [ ] All visual values resolve through `:root` tokens; no dead links or `href="#"` primary CTAs.
- [ ] Section structures alternate cleanly; no two consecutive bands share the same card grid.
- [ ] Desktop (`1440px`) and mobile (`390px`) layouts keep readable line lengths, crisp contrast, and `>= 44×44px` mobile touch targets.

## Output contract

Write `index.html` directly to disk and verify it with `verify.mjs`.
