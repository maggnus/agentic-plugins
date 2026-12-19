# Typography craft rules

Universal typography, webfont hygiene, pairing, and visual-hierarchy rules applied on top of any visual contract or `DESIGN.md`.

> Adapted and extended from [refero_skill](https://github.com/referodesign/refero_skill) (MIT).

## 1. Restraint: families, reused scale & measure

- **1–2 distinct families max:** pair an expressive display face with a quiet body face, or use one strong variable family across calibrated weights. Add tabular mono (`font-variant-numeric: tabular-nums`) only for code, IDs, coordinates, clocks, or numeric tables — **never set `tabular-nums` clocks, scores, prices, or schedule times in ultra-wide/eccentric display faces** (`Syne`, `Fraunces`, high-contrast display serifs); bind numeric readouts cleanly to `--font-body` or `--font-mono`. Never mix two similar sans faces or clash serif and slab without clear roles.
- **4–5 reused scale steps (Bringhurst):** pick 4–5 distinct sizes (Display, H2, Subhead, Body, Small) and reuse them strictly. Differentiate secondary levels through **weight, italic, color, and spacing** rather than inventing new sizes. Keep `<= 3` type levels competing above the fold.
- **Measure `< 80ch`:** hold body copy at **`50–75ch`** (`60–68ch` sustained reading; serifs slightly wider with taller leading). Never use `text-align: justify` on web; in `@media print` Flow PDFs (books, monographs, reports with `<html lang>` and `hyphens: auto`), justified body prose aligned to unified `@page` margins is welcome (keep headings, captions, code, callouts, and narrow tables `text-align: start`; never justify Arabic/RTL).
- **Wrapping & real punctuation:** `text-wrap: balance` on headings, `text-wrap: pretty` on body/cards, `font-optical-sizing: auto`, and real typographic quotes/dashes (`“ ”`, `‘ ’`, `« »`, `’`, `—`).

| Role | Typical range | Notes |
|---|---|---|
| Display / Hero | `44–72px` UI; `56–120px+` `editorial` | Balance scale and line count (`<= 2–3` lines desktop) |
| Section H2 | `24–36px` | Clear jump down from display and above body |
| Subhead / H3 | `18–22px` | Differentiate by weight/spacing as well as size |
| Body | `15–18px` | Mobile body `>= 15px`; print `>= 12pt` |
| Small / Caption | `12–14px` | Screen floor `>= 12px`; `>= 4.5:1` contrast even muted |

## 2. Hierarchy vectors & anti-tells

Combine at least **two vectors** on the dominant element so hierarchy holds without shouting:
- **Scale:** clean steps (`>= 1.25×`); avoid flat ladders (`18 / 20 / 22px`).
- **Weight:** 3 calibrated weights (`360–450` Read, `480–550` Emphasize, `560–600` Announce; `300–400` light display works when scale/space lead). Avoid graduated `400→500→600→700→800` stairs.
- **Spacing:** asymmetric breathing room (`>= 1.5×` above major breaks vs. tight internal groups).
- **Tracking & Alignment:** tight wide-display tracking, open caps, or deliberate grid breaks/hanging numerals.
- *Controlled inversion:* semantic tag ≠ visual size (e.g., `1.0×` mono-scale craft essays at `16px` using weight `500/400`, `ΔL >= 0.21`, inline serif italic `+4–6%`, generous pauses) is valid whenever reading order stays unmistakable.

**Ban three generated-page tells:**
1. **Single-word headline gimmicks:** no random colored/italicized word in every headline. When genuine emphasis belongs, use italic/weight of the **same family** (never a stray serif word inside a sans headline) and keep `line-height >= 1.1` for italic descenders (`g j p q y`).
2. **Gratuitous ALL-CAPS eyebrows:** max 1 per 3 sections (ideally zero) — let headings and layout carry structure.
3. **Decorative mixed meta strips:** no `CITY · EST. 1998 · CRAFT` mono headers over serif titles.

## 3. Leading, tracking & optical polarity

| Context | Leading (Latin) | Tracking (Latin) |
|---|---|---|
| Display / H1 (`>= 32px`) | `1.0–1.2` (`>= 1.1` italic descenders) | Wide neo-grotesk/serif: `-0.02em..-0.05em`; narrow/geometric: `0..+0.015em` |
| Narrow cards (`30–45ch`) | `1.25–1.40` | `0` |
| Body (`50–75ch`) | `1.45–1.60` (`1.60–1.70` serif long-form) | `0` |
| Small UI (`12–14px`) | `1.40–1.50` | `+0.01em..+0.02em` (`0` on standard buttons) |
| **Proportional ALL CAPS** | `1.35–1.50` | **`+0.06em..+0.10em`** (exempt fixed-pitch mono & short acronyms `API`, `VAT`) |

- **Dark-mode halation:** light text on dark blooms ~10–15% thicker — compensate via `GRAD`, half-step lighter weight, or `+0.01em` tracking / `+0.04` leading.
- **Optical polish:** match `x-height` across mixed faces (`+4–7%` on inline serif italic/mono); keep underlines crisp (`1px` thickness, `2.5–3px` offset); offset high button baselines with `+0.5–1px` extra `padding-bottom` or `text-box-trim`.

## 4. Script hygiene: CJK, Cyrillic & RTL (non-negotiable)

- **CJK:** glyphs fill the em box, so Latin leading makes lines collide. At **every size** (including `72–120px` hero titles), enforce **`line-height: 1.3–1.4`** for CJK display, **`1.7–1.8`** for CJK body, and **`letter-spacing: 0`** (never negative tracking). Scope tight Latin rules strictly to Latin kickers so CJK never inherits them.
- **Cyrillic:** avoid `800/900` weight stacking across headings/prices/marks; prefer `400–600` weights and add **`+0.03–0.05` line-height** over Latin baselines.
- **Arabic / Persian / Urdu:** keep `letter-spacing: 0` everywhere so cursive joining never breaks; carry hierarchy via size, weight, and space.

## 5. Webfont hygiene & multi-mood pairing reference

- **Google Fonts safety & offline registry (`references/google-fonts.json`):** requesting an unsupported weight or italic axis in `:wght@` returns HTTP 400 and silently breaks the **entire** stylesheet — `tokens.mjs check` statically validates linked Google Fonts `css2` URLs against `references/google-fonts.json` (`google-fonts-axis` and `google-fonts-script`). Check the registry before requesting weights (e.g., `Space Grotesk` stops at `700` with no italic; `Instrument Serif` is `400` only; `Libre Baskerville` is static `400;700`).
- **Verify script coverage & portability (`reserved` RFN / CJK):** confirm Cyrillic, Greek, Arabic, or CJK support before choosing a face (`Cormorant Garamond`, `Golos Text`, `IBM Plex Sans/Serif/Mono`, `Manrope`, `Onest`, `PT Serif`, `Inter`, `JetBrains Mono`, `Literata`, `Playfair Display` cover Cyrillic; double-check Latin-only faces like `Newsreader` or `Space Grotesk`). Note that faces flagged `"reserved": true` (Reserved Font Name, e.g. `IBM Plex Sans`, `Libre Baskerville`, `Playfair Display`, `Lora`, `Source Serif 4`, `PT Serif`) and CJK families cannot be freely repackaged/subset into standalone binary exports — keep them linked or pair metric-close system fallbacks.

**Multi-mood pairing starting points** *(match subject & script — never default automatically to row 1)*:

| Mood / domain | Display | Body | Mono |
|---|---|---|---|
| **Contemporary studio / brand** | `Golos Text` *(Cyr)* / `Space Grotesk` | `Onest` *(Cyr)* / `IBM Plex Sans` | `IBM Plex Mono` |
| **Editorial / literary** | `Newsreader` / `Literata` *(Cyr)* | `Source Sans 3` / `IBM Plex Sans` | `JetBrains Mono` |
| **Refined luxury / culture** | `Cormorant Garamond` *(Cyr)* / `Bodoni Moda` | `Plus Jakarta Sans` / `Onest` | — |
| **Civic / institutional / docs** | `IBM Plex Serif` *(Cyr)* | `IBM Plex Sans` *(Cyr)* | `IBM Plex Mono` |
| **Developer / precision tool** | `Geist` / `IBM Plex Sans` | `IBM Plex Sans` / system UI | `JetBrains Mono` |
| **Poster / architectural Swiss** | `Archivo` / `Golos Text` *(Cyr)* | `IBM Plex Sans` | `IBM Plex Mono` |
| **Quiet minimal / monograph** | `Instrument Sans` / `Manrope` *(Cyr)* | `Manrope` / system UI | `IBM Plex Mono` |
| **Heritage / craft print** | `PT Serif` *(Cyr)* / `Libre Baskerville` | `PT Sans` / `Source Sans 3` | `IBM Plex Mono` |
