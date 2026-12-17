# Typography craft rules

Universal typography rules that apply on top of any `DESIGN.md`. The
active design system decides *which* fonts; this file decides *how* they
behave at every size.

> Adapted from [refero_skill](https://github.com/referodesign/refero_skill)
> (MIT) — distilled and re-tuned for this library's token system.

## Type scale

Use a mathematical modular scale (`1.200` Minor Third for operational UI; `1.333–1.414` Perfect/Augmented Fourth for editorial and brand pages) and cap at 6–8 sizes per artifact.

| Role | Product UI range | Notes |
|---|---|---|
| Display (product UI) | 48–72 px | Editorial long-form uses `56–96 px` (`typography-hierarchy-editorial.md`); poster / landing heroes at 1440 px may scale higher (up to ~8× body) |
| H1 | 32–48 px | Primary screen/section title |
| H2 | 24–32 px | Section heading |
| H3 | 20–24 px | Sub-section / card heading |
| Body | 15–18 px | Reading baseline (`≥15 px` on mobile) |
| Small | 13–14 px | Secondary labels, table cells |
| Caption | 11–12 px | Metadata, eyebrows (`≥12 px` on screen) |

## Line height (leading)

| Text size | Line height |
|---|---|
| Display / H1 (≥32 px) | `1.0`–`1.2` (tight) |
| Body (15–18 px) | `1.5`–`1.6` |
| Small (≤14 px) | `1.5` |

### CJK overrides — these are not optional

The table above is Latin leading. Latin display type can go to `1.0`
because the ascender/descender slack inside the em box keeps lines
apart. **CJK glyphs fill the em box**, so the same value makes
consecutive lines touch, and multi-line Chinese headlines visibly
collide.

| Text size | Latin | CJK |
|---|---|---|
| Display / H1 (≥32 px) | `1.0`–`1.2` | **`1.3`–`1.4`** |
| Body (15–18 px) | `1.5`–`1.6` | `1.7`–`1.8` |

The CJK floor has **no upper size tier**. It applies to every heading
level, including the **poster or landing hero main title**. A Chinese hero title at 72 px,
96 px, or larger, especially one split into multiple lines with
`<br>`, is still CJK display text: set `line-height: 1.3`–`1.4` on
it, never the Latin `1.0`–`1.2`. At 96 px a `1.05` leading makes the
two lines of a Chinese cover headline visibly collide. This is the
single most common violation, so check the cover main title first.

Negative tracking is Latin-only for the same reason: CJK is already
set on a fixed em grid, so `-0.02em` on a Chinese headline crowds the
glyphs instead of tightening the word. Use `0` for CJK display text.

When one artifact mixes both — an English kicker over a Chinese
headline is the common case — set the tight Latin values on the Latin
element only. Do not inherit them onto the CJK block from a shared
parent rule.

## Letter-spacing — the rule that makes or breaks craft

This is the single most-skipped rule in AI-generated design. **No
exceptions.**

| Context | Letter-spacing |
|---|---|
| Body text (14–18 px) | `0` (default) |
| Small text (11–13 px) | `0.01em` to `0.02em` (positive) |
| UI labels and button text | `0.02em` |
| **ALL CAPS** | **`0.06em` to `0.1em` (required)** |
| Headings 32 px+ | `-0.01em` to `-0.02em` |
| Display 48 px+ | `-0.02em` to `-0.03em` |

ALL CAPS without positive tracking looks cramped and amateur. Display
text without negative tracking looks loose and weak. These two failures
are the most reliable AI-slop tells.

The `0.06em` floor is not arbitrary: it is the empirical lower bound
that print and web typographers have converged on for uppercase
tracking (cf. Bringhurst's *Elements of Typographic Style* §3.2.7,
which recommends 5–10% of the em for caps; modern screen practice
rounds the lower end to 0.06em). Anything tighter and the counters
collide on screen; the upper bound `0.1em` keeps the word from
disintegrating into letters.

## Font pairing

- Maximum 2 typefaces per artifact (display + body, or one variable face
  used at multiple weights); add a tabular monospace (`font-variant-numeric: tabular-nums`) when displaying code, IDs, or dense numeric tables.
- Always declare a coherent system fallback chain alongside any loaded webfont supporting the document's target script (e.g. Cyrillic subsets for Russian).

## Line length

Limit body copy to **50–75 characters** per line (`max-width: 65ch` is a safe default; editorial long-form tightens to `60–70ch`).

## Three-weight system (product UI vs. editorial)

Most product UIs use exactly 3 weights:
- **Read** (400 / 450) — body copy
- **Emphasize** (510 / 550) — UI text, labels, navigation
- **Announce** (590 / 600) — product UI headlines, buttons

*Editorial exception:* sustained editorial and magazine display headlines often stay light or regular (`300–400`), carrying hierarchy through scale and whitespace instead of weight (see `typography-hierarchy-editorial.md`).

Weight 700+ is rarely needed. For Cyrillic text, avoid shouting with `800/900` weights across headings, prices, and logos at once: prefer crisp `400–600` weights and add `+0.03–0.05` line-height over Latin baselines to open the dense vertical rhythm of Cyrillic stems.

## Common mistakes (check before finishing)

- ALL CAPS without `letter-spacing` ≥ `0.06em`.
- Display text (≥32 px) without negative tracking (Latin only — see the CJK overrides).
- CJK display text at Latin leading (`≤1.2`), which makes the lines overlap.
- Multi-line CJK cover / hero titles (72–96 px+, e.g. split with `<br>`) below `1.3` line-height.
- Negative tracking applied to CJK text.
- More than 3 type sizes visible above the fold.
- Mixed serif and slab on the same screen without a clear role split.
- Body copy in `text-align: justify` (creates rivers; never use on the web).
