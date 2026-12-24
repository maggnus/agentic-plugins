---
name: design-taste-frontend
description: |
  React, Next.js, and Tailwind anti-slop frontend skill for interactive web apps, component redesigns, and design-taste audits. Use when React/Next.js/Tailwind or explicit design-taste dials are requested (for standalone HTML/CSS/JS landings, use editorial-landing).
triggers:
  - "react tailwind landing"
  - "react landing"
  - "nextjs frontend"
  - "tailwind ui"
  - "design taste"
  - "anti slop frontend"
  - "portfolio redesign"
  - "visual taste"
craft:
  mode: prototype
  surface: web
  platform: desktop
  scenario: marketing
  category: creative-direction
  upstream: "https://github.com/Leonxlnx/taste-skill"
  preview:
    type: html
  design_system:
    requires: true
  craft:
    requires:
      - typography
      - color
      - anti-ai-slop
      - animation-discipline
  example_prompt: |
    Create a premium landing page that follows design-taste-frontend: infer the design read, set the dials, avoid AI-slop patterns, and output a polished responsive HTML artifact.
  core_sections: ["01", "02"]
---

> **craft-design adaptation — Craft-Design Precedence & Overrides.**
> - **Core rules win over upstream bans:** whenever an upstream `taste-skill` rule conflicts with `craft-design` core (`charter.md`, `charter-craft.md`, `composition.md`, `typography.md`, `color.md`, `anti-ai-slop.md`), `craft-design` wins.
> - **Polarity & contrast chapters (overrides §4.11 Page Theme Lock):** both cohesive single-polarity pages and earned `.on-dark`, `.band-chromatic`, `.chapter-paper`, or `.chapter-light` contrast chapters are valid in `editorial` and `publication` regimes.
> - **Balanced headers & horizon strips (overrides §4.7 SPLIT-HEADER BAN & §9.F bottom strip ban):** two-column balanced headers (`5fr / 7fr`) and bottom horizon strips carrying real facts, navigation, or status are permitted when compositionally justified (never as meaningless decorative buzzword tickers).
> - **Subject-grounded type & color (overrides §4.1 / §4.2 / §9.A / §9.B bans where earned):** purposeful serifs, bespoke warm/material palettes, monumental display scale (`64–120px+`), and calibrated `#000000` (with `L <= 0.95` ink) are allowed whenever grounded in the brief or visual contract.
> - **Target-language punctuation (overrides §9.G EM-DASH BAN):** use real typographic punctuation (`“ ”`, `« »`, proper dashes, and Russian `&nbsp;— `) per `charter-craft.md`.
> - **Localized imagery only (overrides `picsum.photos` in §4.8):** never link `picsum.photos` or external stock hotlinks; localize assets into `img/` via `images.mjs` or `images.mjs import`.
> - **React/Next.js/Tailwind scope & core sections:** reserve `taste-skill` for explicit React/Next.js/Tailwind frontend requests (for standalone HTML/CSS/JS landing pages, clubs, hospitality venues, and studios, prefer `editorial-landing`). Skip React/Next/npm sections (`03`, `04`, `13`, `16–18`) unless React/Next is explicitly requested. Auto-delivered core sections are `01` (Brief Inference) and `02` (Three Dials) — universal copy, register, CTA, and AI-tell rules live conflict-free in `library/craft/anti-ai-slop.md`.

# tasteskill: Anti-Slop Frontend Skill

> Landing pages, portfolios, and redesigns. Not dashboards, not data tables, not multi-step product UI.
> Every rule below is **contextual**. None of it fires automatically. First read the brief, then pull only what fits.

---

## Sections

This entry was split by craft-design so that only the needed parts are read.
Read every section the task depends on before building; the list keeps the
original order, and the final checks are part of the contract.

| Section | Size |
|---|---|
| [0. BRIEF INFERENCE (Read the Room Before Anything Else)](sections/01-0-brief-inference-read-the-room-before-anything-.md) | 3 KB |
| [1. THE THREE DIALS (Core Configuration)](sections/02-1-the-three-dials-core-configuration.md) | 2 KB |
| [2. BRIEF → DESIGN SYSTEM MAP](sections/03-2-brief-design-system-map.md) | 4 KB |
| [3. DEFAULT ARCHITECTURE & CONVENTIONS](sections/04-3-default-architecture-conventions.md) | 4 KB |
| [4. DESIGN ENGINEERING DIRECTIVES (Bias Correction)](sections/05-4-design-engineering-directives-bias-correction.md) | 25 KB |
| [5. CONTEXT-AWARE PROACTIVITY](sections/06-5-context-aware-proactivity.md) | 9 KB |
| [6. PERFORMANCE & ACCESSIBILITY GUARDRAILS](sections/07-6-performance-accessibility-guardrails.md) | 3 KB |
| [7. DIAL DEFINITIONS (Technical Reference)](sections/08-7-dial-definitions-technical-reference.md) | 2 KB |
| [8. DARK MODE PROTOCOL](sections/09-8-dark-mode-protocol.md) | 2 KB |
| [9. AI TELLS (Forbidden Patterns)](sections/10-9-ai-tells-forbidden-patterns.md) | 12 KB |
| [10. REFERENCE VOCABULARY (Pattern Names the Agent Should Know)](sections/11-10-reference-vocabulary-pattern-names-the-agent-.md) | 5 KB |
| [11. REDESIGN PROTOCOL](sections/12-11-redesign-protocol.md) | 4 KB |
| [12. THE BLOCK LIBRARY (Contract - Implementations Land Here Iteratively)](sections/13-12-the-block-library-contract-implementations-la.md) | 3 KB |
| [13. OUT OF SCOPE](sections/14-13-out-of-scope.md) | 1 KB |
| [14. FINAL PRE-FLIGHT CHECK](sections/15-14-final-pre-flight-check.md) | 8 KB |
| [Appendix A - Install Commands per Design System](sections/16-appendix-a-install-commands-per-design-system.md) | 2 KB |
| [Appendix B - Canonical Sources (read these before reinventing)](sections/17-appendix-b-canonical-sources-read-these-before-r.md) | 3 KB |
| [Appendix C - Apple Liquid Glass: Honest Web Approximation](sections/18-appendix-c-apple-liquid-glass-honest-web-approxi.md) | 3 KB |
