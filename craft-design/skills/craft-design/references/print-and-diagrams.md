# Paper, PDF and diagrams

Read for documents meant to be printed or saved as PDF (letters, invoices,
reports, resumes, one-pagers, flyers, posters) and for diagrams (flows,
architecture, org charts). The charter still applies; the Pages rules replace
its screen assumptions, the Diagrams rules add to them.

## Pages

- **Fixed page boxes at 96 dpi:** Letter `816×1056px`, A4 `794×1123px`, or a
  poster at real size. Each page is one `.page` (`box-sizing: border-box`,
  `break-after: page`) with internal margins (`40px` on a one-pager, `64–72px`
  on sustained documents) holding only running headers or page numbers. Long
  flowing documents (reports, contracts) may instead flow in one page-width
  column and let the browser paginate: keep headings with their first paragraph
  (`break-after: avoid`) and repeat `<thead>` across pages.
- **Print stylesheet:** declare `@page { size: A4; margin: 0 }` (or `letter`)
  and an `@media print` block that strips screen chrome, shadows, and decorative
  washes. Set `print-color-adjust: exact` only on elements whose fill carries
  structural meaning (table header band, brand rule).
- **Grayscale legibility floor:** dark ink on light paper by default; accents
  are welcome, but every rule must stay **`>= 1px`** and **no text may sit
  lighter than `#767676` on white** so documents survive black-and-white laser
  printing and photocopying. Carry hierarchy by size, weight, and rules — never
  color alone.
- **Type in points:** body `>= 12pt` (`16px`), captions/footnotes `>= 9pt`,
  comfortable `60–75ch` reading measure.
- **Tables (print & rounded screen tables):** rules `>= 1px`, header row
  distinct without relying on fill color, numbers right-aligned with
  `tabular-nums`, rows and captioned figures kept intact (`break-inside: avoid`).
  For **rounded tables** on screen or print, avoid broken corner borders from
  `border-collapse: collapse` — use:
  ```css
  table { border-collapse: separate; border-spacing: 0; border-radius: var(--radius-md); overflow: clip; border: 1px solid var(--border); }
  th, td { border-bottom: 1px solid var(--border); border-right: 1px solid var(--border); }
  tr:last-child td { border-bottom: 0; }
  th:last-child, td:last-child { border-right: 0; }
  ```
- **Posters & flyers:** pass a 3-second read from across the room (what, when,
  where in one dominant element). No hover-only states or link-only actions —
  print the URL, QR, or contact visibly.
- **Verification:** `shot.mjs` captures screen CSS at page width, not print
  pagination or CMYK/grayscale ink fills. Verify page breaks, running headers,
  and fills in browser Print Preview / Save as PDF, and state what you checked.

## Diagrams

Diagrams are screen artifacts: theme tokens and screen rules apply, and
`shot.mjs --full` at the diagram's natural width verifies them (no clipped
labels, no connector cutting across a node).

### Two-pass coordinate discipline

Avoid eyeballed SVG geometry where connectors drift or slice diagonally across
nodes. Author every node-and-edge diagram in two explicit passes:

1. **Pass 1 — Regular Grid & Coordinate Table:** align nodes onto a regular
   column/row grid with `~48px` gutters between cards so orthogonal connectors
   have clean corridors. Size each card to its longest label (wrapping to 2 lines
   rather than stretching a whole row) and equalize card sizes per row. Write a
   short coordinate comment table in the HTML/SVG (`id: x, y, w, h, N/E/S/W
   midpoints`) before drawing any paths.
2. **Pass 2 — Orthogonal Connectors from Edge Midpoints:** route connectors
   strictly horizontally/vertically from exact box edge midpoints through the
   gutters using one consistent arrowhead style. Never draw diagonal lines
   crossing through another box; route feedback loops around the outside
   perimeter. Label decision diamonds (`clip-path: polygon(50% 0, 100% 50%, 50%
   100%, 0 50%)`, ~25% inner padding) and every outgoing branch (`~8px` clear
   margin from lines).

### Labels, clarity & responsiveness

- **HTML overlay labels vs `<svg><text>`:** prefer positioned HTML text layers
  inside/over the diagram container whenever webfont rendering, multi-line
  wrapping, or CJK/Cyrillic/RTL text shaping matters — text stays selectable
  and never silently clips. Use `<svg><text>` mainly for tight coordinate ticks
  or callouts, placed in clean margins, on opaque `<rect>` pills, or with a
  `paint-order: stroke` halo (`stroke-width >= 2` in `--bg`) so text never
  collides with borders or lines.
- **Direction & encoding:** commit to one reading axis (left-to-right or
  top-to-bottom), reserve one accent for the primary path, and encode status by
  shape/label rather than hue alone.
- **Preserve rich vector detail (no defensive simplification):** keep coordinate
  grids, `<pattern>` material hatching, leader lines, and annotated callouts
  rather than stripping schematics down to bare rectangles.
- **Mobile SVG legibility & math integrity:** at `390px`, never scale a
  `viewBox` down so far that any rendered `<text>` drops below `10px` (provide a
  mobile `viewBox` or reflow). Keep axes, ticks, units, and extrema strictly
  consistent with adjacent KPIs and text, and prevent rightmost scale end-labels
  from wrapping (`white-space: nowrap` with sufficient right clearance).
