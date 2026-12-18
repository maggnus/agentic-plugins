# Anti-AI-slop copy, structural & visual audit

Concrete copy, placeholder, and structural checks catching default LLM habits before shipping. (The 5 AI-default aesthetic calibration traps live once in `references/charter.md`; use this checklist alongside your visual critique of `overview-1440.png`, `overview-390.png`, and opening frames.)

> Adapted from [refero_skill](https://github.com/referodesign/refero_skill) (MIT) and distilled with universal copy and structural hygiene.

## 1. Universal copy self-audit, register & CTA hygiene

Read **every visible string aloud** (headlines, subheads, labels, buttons, captions, errors, footer) before shipping:

- **Delete synthetic phrasing:**
  - Dramatic contrast tropes (*"It's not X. It's Y."*, *"Not just a tool — a platform."*)
  - Performative-craftsman headers (*"Quietly trusted by"*, *"Field notes"*, *"Currently on the bench"*, *"On our desks"*)
  - Faux-insight slogans (*"Where craft meets velocity"*) and empty filler verbs (*"Elevate"*, *"Seamless"*, *"Unleash"*, *"Revolutionize"*)
  - Broken grammar, unclear pronouns, cute-but-empty wordplay, or generic step prefixes (`Stage 1 / Stage 2` — use the verb directly: *"Install"*, *"Configure"*, *"Ship"*).
- **One register per page:** never stitch clipped telemetry mono, poetic magazine copy, and hype pitch lines into one surface without explicit brand intent.
- **One CTA intent, one label:** pick ONE label per intent across nav, hero, and footer (never mix *"Get started"*, *"Start free"*, and *"Try now"*). Keep primary CTA copy short (`1–3` words) so desktop buttons never wrap; max **one solid high-contrast CTA** per action group.
- **Zero fabricated metrics or cliché placeholder names:** never invent precision (`99.9% uptime`, `10× faster`, `Reservation 412 of 800`), fake awards/testimonials, or recycled names (**`Elena Rostova`**, `Sarah Chen`, `Alex Rivera`, `Jane Doe`, `Acme Corp`). Use ordinary local names or honest placeholders (`[YOUR PRICE]`).

## 2. Structural, chrome & media tells to fix visually

- **Refuse the Wireframe / Starter-Kit Reflex:** never settle for nested flat `1.5px` bordered boxes (`border-box-soup`), pill badges pasted atop 3 identical cards, or the default `Navbar → Split Hero → 3 Cards → Table → 2-Input Form → Footer` skeleton. Match visual richness, photography/illustration craft, and structural variety to the subject.
- **No synthetic UI chrome:** zero faux OS/browser title bars, div-drawn fake screenshots/terminals, decorative status dots on nav/lists, hero version badges (`v2.0`, `EARLY ACCESS`), scroll cues (`↓ Scroll to explore`), or gratuitous city/weather tickers (`LIS 14:23 · 18°C`).
- **Alien SaaS organs on `[editorial]` sites:** no unrequested header theme toggles, `Showing 6 of 6` filter bars, unasked calculators, 3-col `Monthly / Annual` pricing matrices, raw `<select>` cards, or scattered `(demo)` tags inside live headings/fields (use one quiet colophon line + HTML comment).
- **Emoji icons & unlocalized stock:** replace `✨🚀🎯⚡🔥` UI icons with crisp `1.5–1.8px` monoline SVG (`currentColor`); never link `picsum.photos`, hotlinked stock URLs, or non-local paths (localize into `img/` via `images.mjs` / `images.mjs import`).
- **Layout repetition & empty padding:** do not repeat one layout family back-to-back, zigzag `image/text` three times consecutively, leave blank bento cells, or invent cards to fill empty space.
- **No defensive simplification or toy SVGs:** never compress bespoke vector artwork into 4-line polygons to save lines (put rich SVGs in `assets/*.svg`), and never strip real shadows, textures, or depth merely to appease a linter.

Finish with **Thumb-Over-Name** and the **Inspiration Folder Test**: if you cover the logo and headline, does this page still carry genuine atmosphere, unmistakable subject identity, and senior-studio craft?
