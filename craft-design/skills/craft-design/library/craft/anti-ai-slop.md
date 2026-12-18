# Anti-AI-slop rules

Concrete, checkable rules that distinguish "designed by a human who has
shipped product" from "default LLM output."

### Enforcement boundary (be honest about what scripts check)

- **Auto-checked by scripts (`tokens.mjs`, `inspect.mjs`, `verify.mjs`):** hardcoded color/font/spacing/radius literals outside `:root`, undefined or unused tokens, broken variable mutations, WCAG contrast minimums (`4.5:1` / `3:1`), hover contrast drops, clipped text/controls, and viewport overflow.
- **Author & visual-review audit (NOT auto-checked by scripts):** the seven aesthetic/content red flags below, placeholder CDNs, layout template monotony, and defensive simplification of diagrams. Catch these during visual review of rendered 1:1 PNGs before shipping.

> Adapted from [refero_skill](https://github.com/referodesign/refero_skill)
> (MIT), calibrated to match craft-design's actual verification surface.

## Seven visual & content red flags (P0 manual audit — must fix)

1. **Default Tailwind indigo as uncontracted accent** — `#6366f1`, `#4f46e5`,
   `#4338ca`, `#3730a3`, `#8b5cf6`, `#7c3aed`, `#a855f7`. Use `--accent` from
   the active `DESIGN.md` or visual contract. (Note: `tokens.mjs` catches
   hardcoded hex outside `:root`, not an indigo value placed inside `:root`.)
2. **Two-stop "trust" gradient on the hero** — purple→blue, blue→cyan,
   indigo→pink. A clean surface + decisive typography beats it every time.
3. **Emoji as functional icons** — `✨`, `🚀`, `🎯`, `⚡`, `🔥`, `💡` inside
   headings, buttons, lists, or icon slots. Use 1.6–1.8px-stroke monoline SVG
   with `currentColor`.
4. **Generic sans-serif overriding a serif display contract** — `h1`/`h2` must
   honour `var(--font-display)`, never falling back to hardcoded Inter, Roboto,
   or `system-ui` when the contract calls for serif or a distinct display face.
5. **Rounded card with a colored left-border accent** — the canonical
   "AI dashboard tile" cliché. Drop either the radius or the left accent bar.
6. **Invented metrics** — "10× faster", "99.9% uptime", "3× more productive"
   without a real source. Use real figures or an explicitly labelled placeholder.
7. **Filler copy** — `lorem ipsum`, `feature one / two / three`,
   `placeholder text`, `sample content`. Cut empty sections instead of padding.

## Soft tells (P1 — should fix)

- **Monotonous "Hero → 3-card Features → Pricing → FAQ → CTA" skeleton** *(manual review)*. Vary section grammar: full-bleed pull quote, structured comparison table, ruled ledger, an inline interactive tool, or an intentional contrast chapter (`.on-dark`, `.band-chromatic`, or `.chapter-light` with fully re-declared tokens).
- **External placeholder image CDNs** (`unsplash.com`, `placehold.co`, `placekitten.com`, `picsum.photos`) *(manual review)*. Localize verified real images via `scripts/images.mjs` into `img/`, or compose deliberate art-directed placeholders.
- **Hardcoded literals outside `:root` / theme scopes** *(auto-checked by `scripts/tokens.mjs`)*. Keep all raw values inside `/* tokens:start */ ... /* tokens:end */`, including `[data-theme="dark"]`, `.on-dark`, `.band-chromatic`, and `.chapter-light` token overrides.
- **Competing solid buttons or unmotivated multi-color scatter** *(manual review; hover/contrast auto-checked)*. Keep at most one solid CTA per action group; let neutral surfaces carry 70–90% of the canvas and reserve `--accent-2` / status hues for real data series or live incidents.
- **Defensive simplification** *(manual review)*. Never replace informative annotated diagrams, architectural plans, or rich data charts with empty cards or bare numbers just to pass geometry checks easily.

## Polish tells (P2 — nice to fix)

- **Sections without `data-craft-id`** — inspection reports and preview overlays rely on `data-craft-id` to target regions and repeated items.
- **Decorative blob / wave SVG backgrounds** *(manual review)* — meaningless geometry.
- **Uniform density across every section** *(manual review)* — alternating tight and breathing bands reads as authored rather than assembled.

## How to add soul without breaking the rules

Aim for **~80% proven patterns + ~20% distinctive choice**. The 20%
should live in:

- One bold visual move — a typography choice, a single color decision,
  an unexpected proportion.
- Voice and microcopy — a button that says "Start tracking" beats one
  that says "Get started".
- One micro-interaction the user will remember — a button press that
  moves 2px, a live filter or calculated output that responds crisply.
- One detail that could only belong to this product (a domain shortcut hint,
  real operational units, or a status readout with product-specific phrasing).

If a reviewer screenshots the artifact and someone outside the project
can identify which product it's from — you have soul. If not, you
shipped a template.
