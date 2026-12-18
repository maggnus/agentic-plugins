> **craft-design adaptation — Craft-Design Precedence & Overrides.**
> - **Core rules win over upstream bans:** whenever an upstream `taste-skill` rule conflicts with `craft-design` core (`charter.md`, `composition.md`, `color.md`), `craft-design` wins.
> - **Contrast chapters allowed (overrides §4.11 Page Theme Lock):** full-bleed `.on-dark`, `.band-chromatic`, `.chapter-paper`, and `.chapter-light` chapters are explicitly encouraged for tonal pacing in `editorial` and `publication` regimes.
> - **Target-language typography (overrides §9.G EM-DASH BAN):** Russian and other editorial scripts use proper em dashes (`&nbsp;— `) per `charter-craft.md`; avoid excessive AI-filler em-dash spam in English marketing copy without breaking proper punctuation.
> - **Display scale & deep black (overrides §9.A / §9.B where earned):** monumental poster headings (`64–128px+`) and true `#000000` (with calibrated ink lightness `L <= 0.95`) are allowed in `editorial` and `dark-precision` worlds.
> - **Localized imagery only (overrides `picsum.photos` in §4.8):** never use external placeholder CDNs (`picsum.photos`, `unsplash.com` random URLs); generate cohesive multi-shot photography into `img/` or localize verified assets via `images.mjs`.
> - **Self-contained HTML scope:** skip React/Next/npm sections (`03`, `04`, `13`, `16–18`) unless the user explicitly asks for React/Next.
> - **Recommended core sections:** `01` (Brief Inference), `02` (Three Dials), `05` (Design Engineering Directives), `10` (AI Tells).
