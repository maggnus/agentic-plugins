# Craft references

Brand-agnostic craft knowledge. Each file is a small, dense rulebook on one
dimension of professional UI craft (composition, typography, color, motion,
accessibility, forms, states, RTL, UX laws). Skills opt into the references they
need, and `scripts/craft-guide.mjs` delivers the core craft stack plus any
entry-specific requirements into the preparation packets.

## How library axes fit together

| Axis | Scope | Example |
|---|---|---|
| `skills/` | Artifact templates, functional workflows, and craft methodologies | `saas-landing`, `dashboard`, `mobile-app`, `brand-extract` |
| `design-systems/` | Curated brand packages (`DESIGN.md` + `tokens.css`) | `linear-app`, `apple`, `stripe`, `atelier-zero` |
| `frames/` | Optional outer device-chrome wrappers (`?screen=...`) | `iphone-15-pro.html`, `macbook.html` |
| `craft/` | **Universal** craft knowledge — true regardless of brand | art direction, composition, letter-spacing rules, contrast floors, WCAG baseline, anti-AI-slop |

`DESIGN.md` tells the agent which colors and fonts a brand uses. `craft/`
tells the agent the universal rules a competent designer applies on top —
e.g. ALL CAPS always needs ≥0.06em tracking, regardless of the brand.

## How a skill opts in

Add a `craft.craft.requires` array to the skill's front-matter (`ENTRY.md`).
`scripts/craft-guide.mjs` resolves these names from `catalog.tsv` (falling back
to `ENTRY.md` front-matter) and delivers the matching `library/craft/<slug>.md`
files alongside the core stack.

```yaml
craft:
  craft:
    requires: [state-coverage, accessibility-baseline, laws-of-ux]
```

Use the layered stack for editorial skills that require authored hierarchy
and sustained reading behavior:

```yaml
craft:
  craft:
    requires: [typography, typography-hierarchy, typography-hierarchy-editorial]
```

Allowed values match the file names in this directory minus the `.md`
extension. `scripts/check-package.mjs` verifies that every craft slug listed in
`catalog.tsv` resolves to an existing `library/craft/<slug>.md` file.

Note for authors arriving from older drafts: `motion` was renamed to
`animation-discipline`.

### Enforcement levels

Craft files mix auto-checked rules and author/reviewer guidance:

- **Auto-checked.** Rules enforced by `scripts/tokens.mjs`, `scripts/inspect.mjs`, and `scripts/verify.mjs` (token bindings, contrast floors, hover contrast loss, clipped text/controls, overflow, SVG label checks). `verify.mjs` blocks `passed: true` when technical checks fail or unresolved review findings remain.
- **Guidance (manual audit).** Aesthetic, structural, and behavioral rules (composition, anti-AI-slop, state-coverage, animation-discipline, laws-of-ux). The agent applies them during authoring and verifies them visually on 1:1 PNGs.

## Files

| File | Section name | When to require |
|---|---|---|
| `composition.md` | `composition` | Universal core — art-direction thesis, 1-second focal test, signature centerpiece, asymmetric grid choreography, section rhythm, materiality, and escaping safe-SaaS defaults (delivered first in the core stack for every entry) |
| `typography.md` | `typography` | Any skill that emits typed content (~all skills) |
| `typography-hierarchy.md` | `typography-hierarchy` | Any skill that emits typed content where hierarchy must feel authored, not assembled. Compose with `typography`. |
| `typography-hierarchy-editorial.md` | `typography-hierarchy-editorial` | Skills whose primary artifact is a sustained reading or editorial surface: `blog-post`, `docs-page`, `magazine-poster`. Requires `typography` + `typography-hierarchy`. |
| `color.md` | `color` | Any skill that emits styled output (~all skills) |
| `anti-ai-slop.md` | `anti-ai-slop` | Marketing pages, landing pages, posters, product prototypes |
| `state-coverage.md` | `state-coverage` | Any skill with stateful UI (dashboards, mobile apps, forms, list/table views) |
| `animation-discipline.md` | `animation-discipline` | Any skill that ships motion: mobile apps, multi-screen flows, transitions, microinteractions |
| `accessibility-baseline.md` | `accessibility-baseline` | Any skill that ships interactive UI: dashboards, forms, mobile flows, anything with focus/labels/keyboard paths |
| `rtl-and-bidi.md` | `rtl-and-bidi` | Any skill that ships localized text or layout that may render Arabic, Hebrew, Persian, or Urdu |
| `form-validation.md` | `form-validation` | Any skill whose primary artifact contains an interactive form: lead capture, sign-in, signup, settings, multi-step intake |
| `laws-of-ux.md` | `laws-of-ux` | Any skill whose composition decisions hit named cognitive limits: pricing pages, dashboards, onboarding, modals |

**Partial-stateful skills.** A skill that's mostly static but contains an embedded form, data table, or query surface should opt in. State-coverage rules apply to the stateful component, not the whole page.

## Attribution

Craft content is adapted from the MIT-licensed
[refero_skill](https://github.com/referodesign/refero_skill) project
(© Refero Design), curated and maintained directly inside `craft-design`
with bindings to standard `:root` tokens (`var(--accent)` etc.).
