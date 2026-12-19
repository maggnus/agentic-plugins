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
- **Type in points & unified print measure:** body `>= 12pt` (`16px`), captions/footnotes `>= 9pt`, comfortable `60–75ch` reading measure. In **Flow** PDFs (especially when desktop sidenote or split grids collapse to one print column), govern that `60–72ch` measure through generous `@page` left/right margins (`0.75–0.85in` / `19–22mm`) and set `max-width: none` on the collapsed prose column so paragraphs, section rules, tables, and figures share one aligned left and right page margin — never leave a `64ch` ragged paragraph stopping mid-page beside 100%-wide rules and tables. For long-form Latin/Cyrillic print prose (`<html lang>`), use `text-align: justify; hyphens: auto; hyphenate-limit-chars: 6 3 3;` on body paragraphs while keeping headings, captions, footnotes, code blocks, and tables `text-align: start` (never justify Arabic/RTL).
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
- **Fixed vs Flow export (`export.mjs --format pdf`):** decide before authoring whether the piece is **Fixed pages** (`--print-mode fixed`: posters, flyers, résumés, brochure faces, one-pagers — each artboard is exactly one PDF page at `w×h` at 96 dpi, content past the edge clips so budget heights up front; multi-page pieces use a series of artboards in `design.json` reading order) or **Flow** (`--print-mode flow --paper letter|a4`: reports, memos, letters, guides — ONE portrait column, root `width` = `816px` Letter / `794px` A4 with fluid height and `72px` padding, no fixed/sticky bars or multi-column text runs across pages). Place `<figcaption>` **above** tall images (`> 230px`) so captions never orphan onto the next page, and for **trifolds** author 2 fixed artboards of 3 panels: outside face = `inside flap · back cover · FRONT cover (rightmost)`, inside face = one spread read left→right.
- **Verification:** `shot.mjs` captures screen CSS at page width, not print pagination or grayscale ink fills. Export the real vector PDF with `export.mjs <file|design.json> --format pdf --out <file.pdf> --grayscale-check` to inspect pagination, font fallbacks, fixed-edge overflow, and the print-emulated grayscale PNG, and state what remains physical-print unverified.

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
- **Bar charts & parallel matrices:** every bar in a bar chart (and across side-by-side small-multiple bar charts) stands on **one shared baseline** (`align-items: flex-end` inside a fixed-height track with one scale — only waterfall charts float). Build parallel comparison matrices as **one CSS Grid** (`display: grid; grid-template-columns: repeat(N, minmax(0, 1fr))`) so rows align across columns; touching cards/rows share one stroke (`border-top: none` / `border-left: none` after the first).

### Canonical diagram recipes

1. **Rows & Org charts:** size columns from the leaf count (`<= 6` leaves per row; `3–6` rows filling the canvas vertically). Join parent to children with a straight orthogonal **bus** (drop from parent bottom midpoint -> horizontal bar at `childTop - 24px` -> vertical stubs into each child; `head="none"` for org charts). When one head has **`> 6` direct reports**, switch to a **spine** (reports stacked in one indented column `40px` right, `24px` apart, joined by a shared vertical spine from `head.left + 20` with short horizontal stubs). Route dotted-line relationships via dashed orthogonal buses through gutters — never straight diagonals across boxes.
2. **Decision trees:** default to rounded question boxes; use diamonds only for 3–4 row trees holding ONE short line (`<= 12–16` chars, `text-align: center; white-space: nowrap`). With `7–10` outcomes, **fold the last binary split inside the leaf card** (both outcomes stacked in one card) rather than crushing box widths. Place `YES` / `NO` cleanly at the top inside the child card or beside vertical stubs (`>= 72px` vertical clearance), never on top of a line.
3. **Swimlanes:** each lane is a full-width background band with a dedicated left name gutter (`128–200px`) and shared column `left` coordinates across all lanes. **Hand-offs to another lane stay in the same column** (straight vertical arrow); step right one column only when continuing in the same lane. Reserve a **`60px` bottom corridor** below the last lane for loop-back returns, spacing parallel return lines `16px` apart.
4. **Tournament brackets:** split 16-team brackets **inward** (8 teams on the left playing right, 8 on the right playing left, final in the center) so labels stay legible; join each feeder pair with straight horizontal arms meeting a vertical junction (`x = midpoint`) and one short stub into the next-round center (avoid elbow connectors on tight gaps); put scores inline inside the team row (`flex: 1` name + `white-space: nowrap` score).
5. **Timelines & snake roadmaps:** place period labels inside/under the track and milestones on alternating leader lengths on the other side, reserving width for the final label. For multi-row **snake** roadmaps, join alternating row ends with a half-circle `<svg>` turn arc whose radius equals half the row pitch (inset track ends by `radius + 8px`), placing phase labels in a left gutter (`~160px`).
6. **Causal loops & tiered architecture:** arrange `<= 8` causal-loop nodes around a rectangular ring leaving generous outer margin (`>= 100px`) for curved arcs; anchor every arc at exact box edge midpoints from the Pass-1 coordinate table, place `+`/`−` polarity signs `16px` outside each arrowhead, and center loop names (`R1`, `B1`) `>= 24px` clear of lines. Keep straight links to ring neighbors so lines never slice across the center.
