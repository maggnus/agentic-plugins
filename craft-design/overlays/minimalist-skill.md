> **craft-design adaptation — Anti-Slop, Chrome & Asset Overrides.**
> - **Core rules win:** `charter.md`, `charter-craft.md`, `composition.md`, `color.md`, and `anti-ai-slop.md` override conflicting directives below.
> - **No warm-beige Slop 2.0 default or dead voids (overrides §4 / §5 / §8):** do not default blindly to `#F7F6F3` warm-bone + `1px #EAEAEA` bento grids or blanket `py-24`/`py-32` section gaps; derive palette, contrast chapters, and density from the subject and `regime`.
> - **No faux OS window chrome (overrides §5):** never draw fake macOS three-dot title bars or synthetic browser chrome around product frames (`charter.md`, `platforms.md`).
> - **Local imagery only (overrides §6):** never link `https://picsum.photos/...` or external placeholder URLs; localize verified or generated assets into `img/` via `images.mjs` or `images.mjs import`.
> - **Finished-state base CSS (overrides §7):** never hide content at `opacity: 0` in base CSS for scroll reveals; keep base CSS in its finished visible state and bind all visual values to `:root` semantic tokens.
