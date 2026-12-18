# Visual concepts & imagery direction

Use photography and generated imagery with genuine editorial art direction — never as generic stock decoration and **never as cheap procedural 3D/Canvas fakes**. This plugin bundles no image model or service; it uses only authorized host tools and local `img/` assets.

## Choose from actual capabilities

Authoring model, image generator, and image viewer are separate capabilities. Check exposed session tools directly; receiving a file path does not mean you can view its pixels.

| Input & session capabilities | Path |
|---|---|
| Viewable user/project photography or brand assets | Use real assets first (`visualPath: "reference"` or `"direct"`); do not regenerate needlessly. |
| Named real-world person, product, logo, artwork, or landmark | Localize verified real imagery via authorized search/fetch (`images.mjs`) — never generate substitutes. |
| `instrument` tools, fixed systems, local edits, or committed typographic/poster/diagram `editorial` work | Implement directly (`visualPath: "direct"`). |
| Open `editorial` / brand brief where authentic photography elevates the world + authorized `image-generator` + viewer | **`visualPath: "generated"`:** lock a 5-line Lighting Bible, generate cohesive editorial frames, inspect pixels critically, import/optimize via `images.mjs import` into `img/`, then build. |
| Missing generator/viewer, network/proxy refusal, or quota error | Commit cleanly to **museum-grade typographic, poster, architectural SVG, or material-plate design** (+ shot list). **NEVER** fake photography with primitive procedural WebGL/Canvas 3D cylinders or flat synthetic renders! |

Use only authorized host tools; never invent tool names or switch to unapproved APIs. If the user explicitly requires generated imagery or a raster deliverable and capability is missing, report the limit and ask.

## Editorial photography art direction (not stock, not fake 3D)

- **Earn every frame:** generate `1–4` deeply cohesive, unforgettable editorial photographs rather than peppering weak images across every section — or commit 100% to bold typography/graphics (`visualPath: "direct"`).
- **Ban procedural photo-fakes:** primitive raymarched cylinders, untextured WebGL shapes, or flat Canvas illustrations masquerading as photography instantly cheapen strong typography. An honest editorial poster or crisp architectural line drawing always outperforms fake 3D.
- **Shoot for the layout, not after it:**
  - Place focal subjects **off-center** with a calm, uncluttered **text-safe zone** (deep shadow, soft out-of-focus backdrop, or quiet plaster/wood plane) whenever display type overlays the frame, paired with a subtle directional scrim for WCAG AA contrast.
  - Match each photograph's **black-point, color temperature, and tonal curve** to `--bg`/`--fg` so images live inside the page's light rather than floating like pasted postcards.
  - **`cover` vs `contain`:** use `object-fit: cover` (with explicit `object-position`) for full-bleed/croppable photography; use `contain` or intrinsic aspect ratio for screenshots, diagrams, artworks, and cutouts so edges never clip.
  - **Prompt for physical reality, not "design render":** name real materials (hand-turned boxwood and weighted ebony Staunton pieces with subtle wear, brushed brass mechanical clock face, linen-bound scoresheet, afternoon dust motes through tall sash windows), real optics (`50mm` or `85mm` prime lens, shallow depth of field, Kodak Portra / Ilford HP5 natural film grain), and candid stillness — never "3D render, sleek, modern UI background, studio CGI".

## 5-line Lighting Bible (for multi-frame series)

Before generating `>= 2` frames, lock five lines so every frame belongs to one room, one lens, and one hour:
1. **Light & temperature:** exact key source and ambient fill (e.g., *low late-afternoon amber sun raking across dark walnut from a left window; cool slate shadow fill*).
2. **Optics & film grain:** focal length, aperture falloff, subtle analog grain (e.g., *50mm f/2.0, natural vignette, fine 35mm film grain*).
3. **Palette & materials:** echo the page's real ground and accent tones in props, wood, stone, paper, and brass.
4. **Text-safe zone:** state exactly which quadrant stays calm and low-detail for overlaid display type.
5. **Anti-CGI boundary:** explicitly ban plastic 3D renders, HDR sheen, neon rim lighting, stock smiles, and text/watermarks inside the image; favor authentic wear, quiet hands, and tactile imperfection.

- **Local import & verification (`images.mjs import`):**

> **Sandboxed `image-generator` hosts (e.g. Antigravity):** generated files often land in an artifact directory outside the workspace. **Never** reference `/Users/...` or `file://` paths — `verify.mjs` / `inspect.mjs` block them with `non-local-image`.

Import, resize, optimize, and log provenance to `img/CREDITS.md` in one command:
```sh
node <skill>/scripts/images.mjs import <source-file> <artifact-dir> [--name <stem>] [--max 1600] [--format jpg|webp|keep] [--source generated]
```
Inspect every generated image's pixels with your image viewer before coding (at most one targeted retry for CGI sheen, awkward framing, bad anatomy, or broken lighting match). Render all UI text, tables, and schematics in real HTML/CSS/SVG; verify photo-to-UI tonal integration during `--stage sketch` on `overview-1440.png` and `frame-1440-s1.png`.

## Picture slots & honest `alt` discipline

- **Missing user-specific photos or logos (`data-picture-slot`):** when a layout needs the user's own real photograph, team portrait, product screenshot, or brand logo that has not been supplied, never invent a fake stock substitute or generic clipart. Reserve a clean, sized placeholder container marked `data-picture-slot="hero-photo"` (with explicit `aspect-ratio`, subtle dashed hairline, and concise label naming what goes there; `object-fit: contain` for logos/screenshots), and list the open slots in your reply so the user can drop their real asset in.
- **Strict honest `alt` text:** write `alt` text **only** from what you have actually viewed with your image viewer, drawn yourself, or been explicitly told by the user — never fabricate descriptive `alt` text for an unseen image file. When revising an existing artifact that already contains a user-added `<img>` with no `alt`, leave it untouched, do not guess or add `alt=""`, and note once in your reply that it lacks a description.
