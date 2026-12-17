# Visual concept → editable artifact

Use an image as a composition proposal, then implement it in the requested editable format. This optional design method bundles no image model or service. It helps new posters, pages or screens with an open visual direction; local edits and screens governed by existing product components normally go straight to direct implementation. Run it after locking content and constraints, before fixing open fonts, palette and layout—existing brand rules stay fixed throughout.

## Choose from actual capabilities

The authoring model, image generator and image viewer are separate capabilities. Check exposed session tools directly (discovering tools when supported); never infer availability from the model name, subscription or host client. A screenshot renderer, image search and an image generator do different jobs, and receiving a file path does not mean the author can see its pixels.

| Available input and capabilities | Path |
| --- | --- |
| Change determined by existing components, or code-only request | Implement directly, preserving the established system. |
| Suitable supplied/project image and author can view it | Inspect and implement from that reference; do not regenerate merely to enter this mode. |
| No suitable image; authorized generator + visual inspection available; open composition | Generate one proposal, inspect it, then translate into editable code. |
| No usable generator, quota/error, or unsuitable proposal | Continue directly from brief and visual contract; note the fallback briefly if relevant. |
| Generator exists, but no visual inspection available | Implement directly; never generate an uninspected proposal or claim visual fidelity. |

Use only the host's authorized image tools; the generator need not be the authoring model, and delegation to a separate visual reader/builder is allowed only when already authorized and the image can actually be passed (never assume capabilities transfer). Never invent tool names, add providers, install services, obtain credentials or switch to separately billed APIs to keep an optional mode alive. If the user explicitly requires generation, exact visual reference matching or a raster deliverable and the capability is missing, report the limitation and ask—never silently substitute.

## Produce, assess and transfer

Prompt the generator with the brief's content, audience, aspect ratio, main task and locked brand constraints while leaving open choices open. Request a flat view of the artifact itself (no device mockup or perspective). For related screens, start with the primary composition and generate extra states only when they resolve a real design question. Record the prompt and tool/provider identity (no secrets, never assert undisclosed models) and reserve budget for implementation and final verification.

The brief stays authoritative for facts, labels, ordering and states: treat rendered image text as layout inspiration, never as a data source, and never replace real referents with generated imagery. Mark proposals clearly and never present them as verified deliverables.

Inspect the proposal visually before coding:
- Is the main reading/decision path clear, with mandatory content fitting at readable scale?
- Do composition, typography, density and emphasis serve the job and honor the visual contract?
- Which visual decisions carry into code, and which omissions or impossible controls must be fixed?

Reject a proposal whose layout fails the task; allow at most one focused revision if within budget (unless the user asked for multiple candidates), otherwise continue directly.

Save the chosen concept as `concept.png` beside the artifact with a brief transfer note in the design spec (composition, hierarchy, type character, color roles, density to preserve, plus brief-driven corrections). Implement native text, controls, tables, charts and layout in HTML/CSS/SVG or the requested editor's components, bound to the real theme and available fonts—never put a full-screen bitmap behind transparent controls or ship raster text as editable UI. Separate illustrations/textures may be reused with recorded provenance.

## Verify the implementation

Run ordinary token, render and content checks (`verify.mjs`) at required widths, then view the final PNGs alongside both the brief and `concept.png`. Preserve strong visual decisions while fixing content, accessibility and layout defects (matching a flawed pixel is not acceptance). In the delivery note, state the path used, any fallback, reused image assets and any unperformed visual checks; technical checks do not replace owner judgment.
