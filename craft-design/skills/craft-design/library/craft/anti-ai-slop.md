# Anti-AI-slop rules

Concrete, visually checkable rules separating authored studio work from **both**
generations of default LLM output: 2024 neon gloss (**Slop 1.0**) and 2025–2026
beige bureaucracy & dead voids (**Sterile Slop 2.0**).

### Enforcement boundary (be honest about what scripts check)

- **Auto-checked by scripts (`tokens.mjs`, `inspect.mjs`, `verify.mjs`):**
  hardcoded color/font/spacing/radius literals outside `:root` (achromatic
  `rgba(0,0,0,α)` / `rgba(255,255,255,α)` shadows and scrims permitted),
  undefined/unused tokens, contrast minimums (`4.5:1` / `3:1`), hover contrast
  drops, clipped text/controls, viewport overflow, plus non-blocking
  `compositionProfile` signals (`whitespaceStats`, `sectionBackgrounds`,
  `images`, `advisory: planned-chapter-missing`).
- **Art-director visual audit (MUST catch on `overview-1440.png` + 1:1 strips):**
  every Slop 1.0 and Sterile Slop 2.0 marker below, alien SaaS organs in
  `editorial`, dead voids, template monotony and defensive simplification.

> Adapted from [refero_skill](https://github.com/referodesign/refero_skill)
> (MIT), expanded for Sterile Slop 2.0 and regime-aware art direction.

---

## Slop 1.0 — Cheap AI Gloss (P0 — never ship)

1. **Uncontracted Tailwind indigo & hero trust gradients:** `#6366f1`/`#7c3aed`
   defaults or purple→blue / blue→cyan / indigo→pink hero washes.
2. **Emoji UI icons & decorative blobs/waves:** `✨🚀🎯⚡🔥💡` inside headings,
   buttons or lists (use `1.5–1.8px` monoline SVG with `currentColor`) or
   meaningless wavy SVG dividers.
3. **Rounded tiles with colored left-border callouts & generic display sans:**
   cliché AI dashboard cards or hardcoded `Inter`/`Roboto`/`Fraunces`
   overriding a distinct display contract.
4. **Invented vanity metrics, external stock hotlinks & filler copy:** `"10×
   faster"`, `"99.9% uptime"`, `lorem ipsum`, `"Feature one/two/three"`, or
   unlocalized `unsplash.com`/`picsum.photos` URLs (localize via `images.mjs`
   or generate cohesive local `img/` frames).

---

## Sterile Wireframe Slop 2.0 — Beige Bureaucracy & Dead Voids (P0 — primary enemy)

Passing `0/0/0/0` in `verify.mjs` while shipping a lifeless corporate blank is
still a total design failure. Audit `overview-1440.png` and `frame-1440-s*.png`
against all **8 markers**:

1. **Oatmeal-box Monocle stencil:** flat warm beige `#F2–F7` background +
   white `#FFF` `1px`-bordered boxes (`2px` radius) + one muted forest-green or
   terracotta accent repeated unchanged from header to footer.
2. **Serif + colored-italic second line cliché:**
   `Headline line one,<br><em>accent italic line two.</em>` stacked beneath a
   dot-separated uppercase monospace eyebrow (`CITY · ADDRESS · EST. 19XX`).
3. **Single-postcard-in-a-box syndrome:** a site for a physical place, food,
   craft or culture has `0–1` photographs trapped inside a `1px` rectangle on
   screen 3 while screen 1 is a dry `50/50` text + office widget split.
4. **Alien SaaS organs on `editorial` brand sites:** a light/dark theme toggle
   bolted onto a club/restaurant header, Airtable-style filter bars with
   `Showing 6 of 6` counters, unasked ROI/Elo calculators built "for
   interactivity," 3-column `Monthly / Annual (save 2 months)` pricing tables,
   or native `<select>` dropdowns in white CRM cards.
5. **Filing-cabinet uniformity:** every section sits on the same background
   color, with the same vertical padding, separated by the same faint `1px`
   bottom rule—zero full-bleed frames, zero tonal turns, zero scale shifts.
6. **Apologetic `(demo)` noise inside live sections:** sprinkling `Address
   (demo)`, `Sample data shown for demonstration` or `no data leaves this
   browser` across brand sections destroys atmosphere. *(In `editorial`, put
   one quiet disclaimer line at the very bottom of the colophon + HTML comment;
   keep prototype form demo notes subtle beside submit.)*
7. **Dead flat light & blind dark-mode inversion:** zero depth, zero grain or
   light direction, and a `[data-theme="dark"]` mode that merely flips hex
   values into flat swamp-black + neon-mint buttons instead of real evening
   lighting.
8. **Acres of dead void:** `160–200px` blank flat gaps between sections,
   one-legged `64ch` left-aligned headings with a yawning empty right half, a
   short left hero paragraph floating vertically centered beside a tall widget,
   or a `5000px+` scroll of seven timid low-contrast (`0.13`-alpha) boxes where
   `3–5` tight, high-mass contrasting acts (`~2200–3600px`) hit 3× harder.

---

## Structural & craft tells (P1 — must fix)

- **Monotonous "Hero → 3-card Features → Pricing → FAQ → CTA" skeleton:**
  vary act grammar per regime—full-bleed photo plates, asymmetric diptychs,
  playbill schedules and monumental fact bands in `[editorial]`; ruled ledgers,
  annotated schematics and live workbenches in `[instrument]`/`[publication]`.
- **Patchwork multi-world bands (no through-line):** stacking 3–4 unrelated
  color worlds back-to-back where each section looks tidy on its own yet feels
  glued together. Hold one dominant home ground (`~65–80%`) with shared grid
  axes and at most 1–2 intentional contrast turns.
- **Afterthought header/footer chrome:** bolting a boilerplate wordmark-left /
  4-links-right strip or cramped leftover 3-column footer onto an authored
  piece. Omit header/footer completely when the format works cleaner without
  them; when included, design them to the same standard as the centerpiece.
- **Flat "plastic" UI beside 35mm photography:** single-color unlit buttons,
  vector widgets or identical razor `1px` rectangles jarring against real photo
  grain and depth; give key controls subtle top specular rims, soft shadows or
  material depth (`color.md`).
- **Recycled AI placeholder names in forms:** `Elena Rostova`, `Sarah Chen`,
  `Alex Rivera`, `Jane Doe`—use ordinary, believable local names fitting the
  specific place and brief.
- **Competing solid buttons:** max one solid high-contrast CTA per action group.
- **Defensive simplification:** never strip annotated schematics, plans or rich
  Tufte charts down to bare stat cards just to breeze past geometry checks.
- **Missing `data-craft-id` on key regions/items:** keeps inspection reports
  and preview targeting precise.

---

## How to add soul — split strictly by regime

One ratio cannot govern both a monitoring console and a candlelit jazz club:

- **`[instrument]` (~80% proven ergonomics + ~20% distinctive craft):**
  instant control clarity wins. Put the 20% into crisp typography, tactile
  `1px` mechanical press states, real domain units, keyboard shortcuts and
  high-signal Tufte data visuals.
- **`[editorial]` (>= 50% authored visual world):**
  being "80% predictable" is a death sentence. Commit over half the visual
  energy to unmistakable staging: full-bleed 35mm photography in a unified
  Lighting Bible, bold poster typography (`64–128px+`), confident tonal/color
  chapters, tactile domain-native objects, and tight, void-free pacing.
- **`[publication]` (40% typographic direction + 60% reading canon):**
  effortless `58–68ch` legibility paired with dramatic display scale, hanging
  numerals, margin notes and curated editorial plates.

Cover the logo and remove the main widget. If an outsider can still name the
world and want to step inside, you shipped design. If not, you shipped a
template.
