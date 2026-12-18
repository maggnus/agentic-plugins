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

Leading couples to **measure** (line length):

| Context / measure | Line height |
|---|---|
| Display / H1 (≥32 px) | `1.0`–`1.2` (tight) |
| Narrow columns / cards (`30–45ch`) | `1.25`–`1.40` |
| Standard body (`45–60ch`, 15–18 px) | `1.45`–`1.60` |
| Long-form reading (`50–65ch`) | `1.55`–`1.75` |
| Small UI (≤14 px) | `1.4`–`1.5` |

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

| Context | Letter-spacing |
|---|---|
| Body text (14–18 px) | `0` (default) |
| Small text (11–13 px) | `0.01em` to `0.02em` |
| UI labels and button text | `0` default (`+0.01–0.015em` only on small 13–14 px dark UI) |
| **Proportional ALL CAPS** | **`0.06em`–`0.1em`** (exempt monospace caps & short technical acronyms: `API`, `MCP`, `VAT`, `ENG-893`) |
| Headings 32 px+ (Latin) | `-0.01em` to `-0.02em` |
| Display 48–64 px+ (Latin) | Wide neo-grotesks (`Geist`, `Inter`, `Sohne`): `-0.02em` to `-0.06em`; narrow/geometric (`Arcadia`, `Roobert`): `0` to `+0.015em` |

Calibrate display tracking to the typeface's sidebearings instead of one fixed constant. The `0.06em` uppercase floor (Bringhurst §3.2.7: 5–10% of em) applies to proportional caps, not fixed-pitch mono (`Berkeley Mono`, `Geist Mono`) or short technical acronyms; for longer (`> 6` letters) `<= 14px` monospace `uppercase` labels at `letter-spacing: 0`, `inspect.mjs` may emit non-blocking `advisory/cramped-uppercase`.

## Optical micro-typography & polarity

- **Dark-mode irradiation (halation):** light glyphs on dark grounds bloom ~10–15% thicker. Compensate in dark themes via variable `GRAD`, a half-step lighter `wght`, or `+0.01em` tracking / `+0.04` leading.
- **Anatomical pairing (Bringhurst) & `x-height`:** pair faces by skeletal kinship (axis, aperture, proportions) with contrast on one dimension; match `x-height` across mixed faces (`+4–7%` on inline serif italic or mono, or `font-size-adjust`).
- **OpenType, wrapping & underlines:** use `text-wrap: pretty` broadly on paragraphs/cards and `text-wrap: balance` on short headings; set `font-optical-sizing: auto`; apply targeted OpenType features (`"cv01", "ss03"`, `"case"` on caps/nav, `"liga" 0` on large display when needed); style underlines with `text-decoration-thickness: 1px`, `text-underline-offset: 2.5–3px`, muted decoration color.
- **Optical button centering:** offset high baselines with `+0.5–1px` extra `padding-bottom` or `text-box-trim`.

## Font pairing

- Maximum 2 typefaces per artifact (display + body, or one variable face
  used at multiple weights); add a tabular monospace (`font-variant-numeric: tabular-nums`) when displaying code, IDs, or dense numeric tables.
- Always declare a coherent system fallback chain alongside any loaded webfont supporting the document's target script (e.g. Cyrillic subsets for Russian).

## Line length

Limit body copy to **50–75 characters** per line (`max-width: 65ch` is a safe default; editorial long-form tightens to `60–70ch`).

## Three-weight system & variable calibration

Use 3 calibrated weights — variable fonts often land on fractional steps (`360/420/480`, `400/510/590`):
- **Read** (`360–450`) — body copy
- **Emphasize** (`480–550`) — UI text, labels, navigation, buttons
- **Announce** (`560–600`) — product UI headlines

*Light/regular display (`300–400`):* valid across both editorial (`typography-hierarchy-editorial.md`) and modern software/fintech (Vercel, Stripe, Linear, Mercury) when scale and whitespace lead.

Weight 700+ is rarely needed. For Cyrillic text, avoid shouting with `800/900` weights across headings, prices, and logos at once: prefer crisp `400–600` weights and add `+0.03–0.05` line-height over Latin baselines to open the dense vertical rhythm of Cyrillic stems.

## Common mistakes (check before finishing)

- Proportional ALL CAPS without `letter-spacing` ≥ `0.06em` (exempt mono caps and short acronyms like `API`, `VAT`).
- Wide neo-grotesk display text (≥32 px, Latin) left at `0` tracking (never apply negative tracking to CJK or narrow/geometric display faces).
- CJK display text at Latin leading (`≤1.2`), which makes the lines overlap.
- Multi-line CJK cover / hero titles (72–96 px+, e.g. split with `<br>`) below `1.3` line-height.
- Negative tracking applied to CJK text.
- More than 3 type sizes visible above the fold.
- Mixed serif and slab on the same screen without a clear role split.
- Body copy in `text-align: justify` (creates rivers; never use on the web).
