# Visual concepts & photo-series direction

Use generated imagery as an upfront **composition proposal** and, in `editorial` projects, as a **unified 3–5 frame photo series** shot before writing HTML/CSS. This method bundles no image model or service; it uses only authorized host tools.

- **Default for `regime: "editorial"`** (clubs, hospitality, culture, studios, flagship products, brand sites) whenever an authorized image generator and image viewer are both available and no documentary photography of a real existing person/product is required: lock `visualPath: "generated"`, write the 5-line Lighting Bible below, shoot the photo series (plus an optional flat hero `concept.png` when layout is open), inspect every image, then build Stage 1 (`--stage sketch`).
- **Direct path (`visualPath: "direct"`)** stays normal for `instrument` tools, local refinements, existing product component systems, code-only edits or runs without generation/viewing tools.

## Choose from actual capabilities

Authoring model, image generator and image viewer are separate capabilities. Check exposed session tools directly; never infer availability from model name, subscription or host client. Screenshot capture, image search and image generation do different jobs, and receiving a file path does not mean you can inspect its pixels.

| Available input and capabilities | Path |
| --- | --- |
| Existing product components, `instrument` tool or code-only request | Implement directly (`visualPath: "direct"`). |
| Suitable supplied/project image + author can view it | Inspect and build from that reference (`visualPath: "reference"`); do not regenerate needlessly. |
| `editorial` brief (or open composition) + authorized generator + image viewer | **`visualPath: "generated"` (default):** write Lighting Bible, shoot 3–5 cohesive frames (plus hero `concept.png` if layout is open), inspect pixels, then build. |
| No usable generator, quota/error or unsuitable output | Continue directly from brief, contract and localized assets/plates; note fallback briefly. |
| Generator exists, but no image viewer available | Implement directly; never ship uninspected generated assets or claim visual fidelity. |

Use only authorized host tools; never invent tool names, add providers, install services or switch to separately billed APIs. If the user explicitly requires generated imagery, exact reference matching or a raster deliverable and the capability is missing, report the limit and ask—never silently substitute.

## 5-line Photo Series Lighting Bible (`editorial` default)

Before generating any image, lock a **5-line Lighting Bible** so every frame looks shot by one photographer on one evening—never mismatched stock postcards:

1. **Light source & temperature:** exact key light and ambient fill (e.g., *2700K warm brass banker lamps pooling on dark walnut against cool dusk windows*).
2. **Optics & grain:** focal length, depth of field and texture (e.g., *35mm f/2.0, natural falloff, fine 35mm film grain, crisp tactile foreground*).
3. **Palette & materials:** tie surface colors directly to the visual contract tokens (e.g., *deep walnut, bottle-green baize, aged brass, matte cream paper*).
4. **Planned negative space for type:** prompt a calm dark/uncluttered zone into hero/banner frames (e.g., *lower-left third falls into soft deep shadow*) so overlaid display type reads cleanly over a directional scrim.
5. **Anti-stock boundary:** ban advertising clichés (*no smiling models looking at camera, no synthetic HDR glow, no plastic 3D renders; favor candid hands, architectural stillness and over-the-shoulder presence*).

### 3–5 frame editorial storyboard (saved locally in `img/`, `<= 1600px` wide)

1. **Establishing Hero (`16:9` / `3:2`, full-bleed):** atmospheric anchor with built-in negative-space zone for headline and bottom horizon facts.
2. **Tactile Macro (`4:5` / `4:3`):** intimate craft detail—wood grain, hands on a dial, steam, fabric weave, paper ink or brushed metal.
3. **Living Presence (`3:2` / `16:9`):** people inside the real ritual from behind, over the shoulder or in silhouette—never posing.
4. **Architectural Threshold / Diptych Partner (`16:9` / `4:5`, optional 4th–5th frame):** doorway at dusk, quiet room after hours or material pairing.

> **Sandboxed `image-generator` hosts (e.g., Antigravity):** when generated `.jpg`/`.png` files land in an external artifact directory instead of the workspace, copy each approved frame into the project's local `img/` directory and verify pixel dimensions (`<= 1600px` wide) before referencing it in HTML.

## Produce, inspect and transfer

For an optional flat layout proposal (`concept.png`), request a flat view (no device mockup/perspective), record tool/provider identity, and treat rendered text as layout inspiration only—the brief governs facts, labels and real referents (never replace real people/products/landmarks with generated imagery).

Inspect every frame visually before coding: confirm unified light temperature/grain/contrast and a clean type zone on the hero. Reject broken hands, synthetic HDR sheen or mismatched light (at most one focused retry per frame).

Save any layout proposal as `concept.png` beside the artifact with a brief transfer note in the design spec comment. Build all UI text, controls, tables and schematics in real HTML/CSS/SVG bound to the theme—never ship raster UI text.

## Verify against the canvas

Run Stage 1 (`verify.mjs --stage sketch`) to inspect `overview-1440.png` and `frame-1440-s1.png` with the real photo series in place, recut pacing or dead voids early, then finish Stage 2 (`--stage full`) and compare final PNGs against the brief, Lighting Bible and `concept.png`. Report path used, assets and any fallback in delivery.
