---
name: data-report
en_name: "Data Visualization Report"
description: "Turns CSV, spreadsheet, or JSON datasets into a self-contained analytical HTML report with KPI strip, Tufte-grade inline SVG charts, tabular breakdown, and methodology."
en_description: "Turns CSV, spreadsheet, or JSON datasets into a self-contained analytical HTML report with KPI strip, Tufte-grade inline SVG charts, tabular breakdown, and methodology."
category: data
scenario: finance
aspect_hint: "Desktop long-form report (responsive to 390px)"
tags: ["data", "report", "chart", "analytics", "table"]
craft:
  mode: prototype
  surface: web
  platform: desktop
  scenario: finance
  preview:
    type: html
    entry: index.html
    reload: debounce-100
  design_system:
    requires: false
---

# Data Visualization Report

Produce a single self-contained HTML analytical report (`index.html`) built from real user-provided CSV, JSON, or tabular data.

## Structure & engineering rules

- **Header**: report title, coverage period, data source provenance, and a two-sentence executive takeaway.
- **KPI strip**: 3–5 headline metrics showing exact current figures, period-over-period delta (encoded with text/symbol + color, never color alone), and inline SVG sparklines.
- **Primary charts (inline SVG, zero external CDN dependencies)**:
  - Render at least two domain-appropriate charts (line, bar, area, or comparison series) directly in inline SVG using CSS variables from `:root`.
  - Follow Tufte craft: hairline horizontal gridlines, direct axis and extremum labels, subtle area fills or target bands, and tabular numerals (`font-variant-numeric: tabular-nums`).
- **Structured data table**: show the underlying dataset rows with right-aligned numeric columns, sticky header on wide viewports, and clean mobile reflow (`<= 768px`) without clipping.
- **Key findings**: 3–5 crisp written insights numbered or labeled typographically (never emoji bullets).
- **Methodology disclosure**: collapsible `<details>` block explaining metric definitions, sample scope, and exclusions.
- **Strict data fidelity**: parse and visualize the user's real numbers—never invent figures or alter provided totals. Bind every visual token inside `/* tokens:start */ ... /* tokens:end */` and annotate sections with `data-craft-id`.
