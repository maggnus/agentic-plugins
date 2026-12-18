# Anti-AI-slop & authentic craft audit

Concrete visual, structural, and copy checks catching default LLM habits before shipping. Scripts (`tokens.mjs`, `inspect.mjs`, `verify.mjs`) catch technical errors (literals, contrast, clipping, overflow, `non-local-image`); **your eye on `overview-1440.png`, `overview-390.png`, opening frames, and flagged strips** must catch every aesthetic, layout, and copy failure below.

> Adapted from [refero_skill](https://github.com/referodesign/refero_skill) (MIT) and distilled with universal copy, anti-convergence, and layout hygiene.

## 1. Six Named AI Calibration Traps

Suppress all six automatic model reflexes unless the user's brief or real brand guidelines explicitly request one:

1. **Warm cream + high-contrast serif + clay/terracotta default:** `#F4F1EA`/`#F7F5F1` paper + `Fraunces`/`Instrument Serif` (especially with a colored-italic second line) + terracotta/clay/brass (`#D97757`, `#B08947`) + espresso text.
2. **Near-black + single neon/indigo accent:** `#050505`/`#0B0B0B` void + uncontracted Tailwind indigo (`#6366f1`) or acid-green accent + glowing radial mesh orbs behind glass cards.
3. **Zero-radius dense broadsheet mimicry:** newspaper hairline grids, `0px` corners, and filing-cabinet columns forced onto non-broadsheet subjects.
4. **Uniform rounded SaaS-card kit:** identical 3-col rounded cards sharing one `border-radius` across all hierarchy levels, uniform grey shadows, colored left-bar callouts, purple→cyan hero trust gradients, and `Hero → 3 Cards → Pricing → FAQ → CTA` monotony.
5. **Template chrome & synthetic UI artifacts:**
   - Tracked ALL-CAPS eyebrows above every heading (`max 1 per 3 sections`, better zero).
   - Multi-dot meta chains (`A · B · C · D` — max 1 `·` per strip) and `WORD — fragment` spaced dash labels.
   - Non-sequential `01 / 02 / 03` numbering on unrelated cards, `01 / 4` tile counters, monospace micro-labels for non-code copy, or `→` appended to every link/button.
   - Decorative colored status dots on nav/lists, hero beta/version badges (`v2.0`, `EARLY ACCESS`), scroll cues (`↓ Scroll to explore`), and gratuitous city/weather strips (`LIS 14:23 · 18°C`).
   - **Faux OS/browser chrome** (fake macOS 3-dot title bars), **div-drawn fake screenshots/terminals**, and **primitive procedural 3D/WebGL renders** masquerading as real photography.
6. **The Polite Minimalist Brochure (over-corrected safe template):** cautious 4-link top bar → timid split hero with one safe cobalt button and a 2×2 spec box → 2-column interactive widget → one colored schedule band → photo + 4-row list → 2-column form, all at polite medium scale with zero atmosphere, grain, or visual surprise. Clean does not mean memorable — commit to bold, subject-specific art direction.

## 2. Universal copy self-audit, register & CTA hygiene

Read **every visible string aloud** (headlines, subheads, labels, buttons, captions, errors, footer) before shipping:

- **Delete synthetic phrasing:**
  - Dramatic contrast tropes (*"It's not X. It's Y."*, *"Not just a tool — a platform."*)
  - Performative-craftsman headers (*"Quietly trusted by"*, *"Field notes"*, *"Currently on the bench"*, *"On our desks"*)
  - Faux-insight slogans (*"Where craft meets velocity"*) and empty filler verbs (*"Elevate"*, *"Seamless"*, *"Unleash"*, *"Revolutionize"*)
  - Broken grammar, unclear pronouns, cute-but-empty wordplay, or generic step prefixes (`Stage 1 / Stage 2` — use the verb directly: *"Install"*, *"Configure"*, *"Ship"*).
- **One register per page:** never stitch clipped telemetry mono, poetic magazine copy, and hype pitch lines into one surface without explicit brand intent.
- **One CTA intent, one label:** pick ONE label per intent across nav, hero, and footer (never mix *"Get started"*, *"Start free"*, and *"Try now"*). Keep primary CTA copy short (`1–3` words) so desktop buttons never wrap; max **one solid high-contrast CTA** per action group.
- **Zero fabricated metrics or cliché placeholder names:** never invent precision (`99.9% uptime`, `10× faster`, `Reservation 412 of 800`), fake awards/testimonials, or recycled names (**`Elena Rostova`**, `Sarah Chen`, `Alex Rivera`, `Jane Doe`, `Acme Corp`). Use ordinary local names or honest placeholders (`[YOUR PRICE]`).

## 3. Structural & media tells to fix visually

- **Alien SaaS organs on `[editorial]` sites:** no unrequested header theme toggles, `Showing 6 of 6` filter bars, unasked calculators, 3-col `Monthly / Annual` pricing matrices, raw `<select>` cards, or scattered `(demo)` tags inside live headings/fields (use one quiet colophon line + HTML comment).
- **Emoji icons & unlocalized stock:** replace `✨🚀🎯⚡🔥` UI icons with crisp `1.5–1.8px` monoline SVG (`currentColor`); never link `picsum.photos`, hotlinked stock URLs, or non-local paths (localize into `img/` via `images.mjs` / `images.mjs import`).
- **Layout repetition & empty padding:** do not repeat one layout family twice on a landing page, zigzag `image/text` three times consecutively, leave blank bento cells, or invent cards to fill empty space.
- **No defensive simplification or plastic controls:** preserve genuine diagram/chart detail, and give controls beside real photography subtle tactile finish (`color.md`).

Finish with **Thumb-Over-Name** and the **Inspiration Folder Test**: if you cover the logo and headline, does this page still carry genuine atmosphere, unmistakable subject identity, and senior-studio craft?
