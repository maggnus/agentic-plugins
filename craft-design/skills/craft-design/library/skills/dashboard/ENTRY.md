---
name: dashboard
description: |
  Admin, operations, or analytics dashboard (modular sibling files or self-contained HTML).
  Adaptive topology (top bar, sidebar, or master-detail) with KPI summaries,
  Tufte-grade inline SVG charts, and structured data tables. Use when the brief
  asks for a "dashboard", "admin", "analytics", "monitoring", or "control panel" screen.
triggers:
  - "dashboard"
  - "admin panel"
  - "analytics"
  - "control panel"
  - "monitoring"
  - "operations console"
craft:
  mode: prototype
  platform: desktop
  scenario: operations
  preview:
    type: html
    entry: index.html
  design_system:
    requires: true
    sections: [color, typography, layout, components]
  craft:
    requires: [state-coverage, accessibility-baseline, laws-of-ux]
---

> **craft-design adaptation.** Prefer modular sibling files (`tokens.css`, `styles.css`, `data.js`, `app.js`, `index.html`) for rich operational consoles — or a compact self-contained HTML file when concise — with zero wrapper tags. Choose the topology that fits the task (compact top bar when sections are few; split master-detail or ledger + inspector for operational consoles). Keep chart and summary regions transparent inside `--surface` containers with hairline `1px solid var(--border)` dividers, use compact horizontal action rows with at most one solid button (`--danger` stays outlined beside primary CTAs), apply an economical palette (neutral base + one restrained focal `--accent`, adding series or status colors only for distinct data series or real system incidents), and render Tufte-grade inline SVG charts (hairline reference grid, tolerance band, >= 12 data points, extremum callouts, inline sparklines in rows).

# Dashboard Skill

Produce a self-contained admin, operations, or analytics dashboard as `index.html`.

## Workflow

1. **Read the active visual contract** (`DESIGN.md` / `tokens.css` or project brand tokens). Bind every color, font, spacing step, and radius to `:root` CSS variables inside `/* tokens:start */ ... /* tokens:end */`.
2. **Classify the operational domain** (revenue, telemetry, incidents, energy, inventory, fleet, etc.) from the brief. Author domain-specific metrics, labels, and realistic values—no "Metric A / Metric B" placeholders.
3. **Choose the right layout topology**:
   - **Compact top bar + main grid** when navigation has 3–5 views and horizontal canvas space matters more than a persistent left rail.
   - **Collapsible left rail + main workspace** only when deep multi-section navigation justifies a persistent sidebar; collapse cleanly on narrow screens.
   - **Master-detail / ledger + inspector** for operational consoles, triage queues, or live dispatch boards.
   - Vary band structure across the viewport: summary metrics with inline sparklines, a primary analytical chart, and a scannable table or event ledger.
4. **Render Tufte-grade inline SVG charts** (no external CDN charting libraries):
   - Draw hairline horizontal gridlines, target or tolerance bands where relevant, and >= 12 real data points with a subtle area fill and extremum callouts.
   - Pair comparison tables with inline SVG sparklines and tabular numerals (`font-variant-numeric: tabular-nums`).
   - Keep chart and summary regions transparent inside `--surface` containers with `1px solid var(--border)` dividers rather than stacked grey-on-grey boxes.
5. **Write clean modular HTML/CSS/JS (or one compact HTML file)**:
   - Keep `/* tokens:start */ ... /* tokens:end */` at the top of `tokens.css` (or the first `<style>`), with plain JS for interactive filters, timeframe switches, sorting, or inspector selection.
   - Semantic landmarks (`<header>`, `<nav>`, `<main>`, `<section>`, `<aside>`) and `data-craft-id="slug"` on major regions, controls, and repeated panels.
   - Responsive behavior across `1440px` and `390px` (reflow tables into readable rows/cards on narrow widths; keep `>= 44×44px` touch targets on `<= 768px`).
6. **Self-check**:
   - All visual values trace to `:root` tokens; neutral canvas dominates (70–90%) with one focal `--accent` and conditional status/series hues only where data requires them.
   - At most one solid primary CTA per action group; destructive `--danger` actions stay outlined until confirmation.
   - Interactive filters, tabs, and state transitions work without dead controls.
   - Density matches the domain mood—airy for executive overview, tighter for real-time telemetry.

## Output contract

Write clean dashboard files (`tokens.css`, `styles.css`, `data.js`, `app.js`, `index.html`, or standalone `index.html`) directly to disk and verify with `verify.mjs`.
