# Publication & long-form typography hierarchy

Extends `typography.md` strictly for **`regime: "publication"`** and sustained long-form reading surfaces: articles, essays, technical documentation, magazines, case reports, and print monographs (`blog-post`, `docs-page`, `clinical-case-report`, `pm-spec`, `eng-runbook`, `meeting-notes`, `data-report`, `finance-report`, `release-notes-one-pager`, `writing-guidelines`). Do not apply long-form magazine rules mechanically to `editorial` brand landings or `instrument` dashboards.

> Opt in via `craft.craft.requires: [typography, typography-hierarchy, typography-hierarchy-editorial]`.

## 1. Publication pacing & scale jump

Long-form typography guides sustained attention like a print spread: entry point, sustained reading cadence, typographic pause, and resolution.

| Element | Typical scale | Weight | Tracking (Latin) | Leading | Role |
|---|---|---|---|---|---|
| **Display title** | `56–96px` | Light or regular (`300–400`) | `-0.02em..-0.05em` wide; `0..+0.015em` narrow | `1.0–1.1` (`1.3–1.4` CJK) | Visual event — `>= 2×` line-height space around it |
| **Deck / standfirst** | `18–24px` | Regular (`400`) | `0` | `1.4–1.5` | Sharp step down (`>= 1.5×` or `>= 24px` gap from title) |
| **Byline / dateline** | `12–14px` | Regular / medium | `0.02em..0.04em` | `1.5` | Recedes — tight cluster above or beside deck |
| **Body prose** | `16–18px` | Regular (`400`) | `0` | `1.6–1.7` serif (`1.5–1.6` sans; `1.7–1.8` CJK) | Baseline reading carrier (`60–70ch` measure, `text-align: start`) |
| **Pull quote** | `28–40px` | Light or regular (`300–400`) | `-0.01em` (`0` joining scripts) | `1.2–1.3` | Rhythm interrupt — breaks column, no box/border |
| **Caption / footnote** | `12–13px` | Regular | `0.01em` | `1.5` | Tight to figure, generous clearance from body |

## 2. Five publication discipline rules

1. **Whitespace and scale carry hierarchy, not bold weight:** set long-form article titles in light or regular weight (`300–400`) unless the design system specifies heavy display. Reserve inline **bold** inside prose strictly for genuine emphasis (`<= 2` phrases per 400 words).
2. **Sustained reading measure (`60–70ch`):** tighter than UI widths so the eye tracks back effortlessly across long paragraphs. Use ragged end alignment (`text-align: start`), never justified text.
3. **Pull quotes are typographic, never callout boxes:** use at most 1–2 per long article, breaking out of the body column (full width or offset inline-start/end) with generous vertical clearance and zero background tint, card frame, or thick left border. Use readable `var(--fg)` (or `var(--accent)` only at `>= 4.5:1`).
4. **Asymmetrical rhythm over uniform padding:** alternate compression and release (e.g., tight figure+caption cluster after an airy prose section; tighten slightly before a pull quote and release after). Not every thought shift needs a subheading — whitespace can mark transitions on its own; use hairline rules or folios only when they match publication identity (mirror logically in RTL).
5. **Keep reading columns clear of UI chrome:** move decorative tags, chips, and promo widgets out of the prose column; keep functional code/API controls (copy button, anchor link) strictly scoped to code/reference blocks.

## 3. Script exceptions & quick lint

- **Arabic / Persian / Urdu:** `letter-spacing: 0` everywhere (never break cursive joining); Hebrew uses logical inline directions (`rtl-and-bidi`).
- **CJK:** never drop title leading below `1.3` or body below `1.7`; keep tracking at `0`.

**Pre-ship check:**
- [ ] Display/deck gap is `>= 1.5×` (or `>= 24px`) so the headline reads as an event.
- [ ] Body sits at `60–70ch` with `1.6–1.7` serif leading (or script-appropriate override) and `<= 2` bold phrases per 400 words.
- [ ] Pull quotes (max 2) have no card/border-left container and break column alignment cleanly.
- [ ] Section spacing alternates deliberately (at least one pause `>= 1.5×` baseline rhythm) rather than repeating uniform margins.
