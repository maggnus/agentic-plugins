# Clarifying a brief

## One-ask question discipline

Clarifying questions cost a turn — spend them only when they genuinely change the artifact.

- **When to ask:** ask at most **one round** of `1–4` brief-specific, orthogonal choices **only when `>= 2` result-changing decisions are genuinely open** (subject/purpose, structural format, primary workflow, missing brand/content source, or **content honesty policy** when real prices/addresses/schedules are absent).
- **When to build immediately:** when fewer than 2 major axes are open, the brief is self-sufficient, the user says "just build", the task is a local revision, or the run is headless — decide cleanly, state your assumptions in **1 line**, and start building.
- **Lock answers:** never re-ask settled decisions. A second round is valid only if an answer reveals a brand-new contradiction you could not have asked earlier, or if the user explicitly asks to explore further.

## Ground every question in the material

Every question must quote or reference concrete facts you already read (the brief, attached files, workspace code, or brand assets) so only someone who read the material could ask it.

- **Never use stock intake forms** (*audience? platform? how many screens?*) unless the brief is literally empty. Never re-ask anything the chat, project code, design system, or reference already settles.
- **Concrete orthogonal options:** offer `2–4` distinct directions per question (*"Lead with today's sessions by time"*, not *"Informational"*), differing along one clear axis — never shades of one idea. Put your concrete pick first, marked `(Recommended)` (omit recommendations on pure factual questions).
- **No "Other" / "You decide":** hosts add free-text "Other" automatically, and anything left open is yours to decide.
- **Content policy when real facts are missing:** if the brief names a real business or open landing page without prices, address, schedule, or metrics, include one concise choice between **Client draft** (explicit `[YOUR PRICE]`, `[YOUR ADDRESS]`, `[YOUR SCHEDULE]` placeholders with zero invented statistics) and **Autonomous concept demo** (one cohesive fictional brand + quiet colophon disclosure in the footer).
- **Never ask about visual taste in words:** when the look is genuinely open and interactive, show 2–3 lo-fi first screens (`directions.html`) instead; travel any factual questions in the same turn.

Example — for *"a page with our schedule"* from a climbing gym whose PDF timetable you read:
- *"The timetable lists ~40 weekly sessions across three rooms. What should the page lead with?"* — Today's sessions by time (Recommended) / Full week grid by room / Beginner courses first, then open sessions.
- *"Booking currently happens in your mobile app. On this page, clicking a session should…"* — Deep-link into the app (Recommended) / Open a demo booking drawer on the page.

## Bank for an empty brief only

| id | Kind | Content |
|---|---|---|
| `output` | single | landing / single-page prototype; multi-screen app prototype; dashboard or tool; editorial or marketing page; document/print; other |
| `platform` | multiple, `<= 4` options | responsive web, desktop web, iOS, Android, tablet, desktop app, fixed canvas |
| `audience` | options with likely answers | who uses or reads the artifact |
| `brand` | single | I have brand guidelines; match an existing site/product/screenshot; nothing yet |
| `content` | single | Client draft with `[YOUR ...]` placeholders for missing facts (Recommended for real client work); Autonomous concept demo with fictional brand + quiet footer note |
| `scale` | options with likely answers | scope of screens, sections, or pages |
| `constraints` | options with likely answers | must-keep elements, limits, or things to avoid |

If `brand` is *"guidelines"* or *"match"*, request the spec, URL, or screenshot in the same turn if unattached. Never offer *"pick a direction for me"* — deciding is your default, not an option.

## Host formatting

- **Claude Code / structured question tools:** use the host's multiple-choice tool (`<= 4` questions, `2–4` options each, short header, `multiSelect: true` only when answers combine). When the tool answers synchronously, continue in the same turn.
- **Plain-text / Codex fallback:** send one short lead sentence and a numbered list with lettered options, `(Recommended)` first, and no "Other" line; then end the turn and accept compact replies like `1a 2b`:

```text
1. The timetable lists ~40 weekly sessions across three rooms. The page should lead with:
   a) today's sessions by time (Recommended)  b) full week grid by room  c) beginner courses first
2. Clicking a session should:
   a) link into the gym's app (Recommended)  b) open a demo booking drawer on the page
```
