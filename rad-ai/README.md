# `rad-ai`

An experimental, self-contained adaptation of Rapid Application Development for
AI agents. It helps an agent choose the nearest verifiable outcome, surface
wrong assumptions early through decision-oriented experiments, implement
minimally, and accept changes proportionally to risk.

The method is independent of model provider, external services and platform
hooks. Both Codex and Claude Code share the same `skills/` directory. Existing
project records (`brief`, boards, issue trackers) take precedence without
duplication.

## Adaptive workflow (risk × duration)

Process depth scales along two independent axes:

1. **Consequence of error (`local`, `significant`, `critical`):**
   - `local` (localized, obvious, reversible, no material uncertainty): targeted
     checks plus deliberate self-review produce `SELF-CHECKED`; no second review
     context is needed.
   - `significant` (user-visible behavior, shared module, multiple consumers)
     and `critical` (auth, permissions, money, privacy, data loss, irreversible
     effects): independent review in a separate context (`ACCEPT`) is mandatory,
     and `critical` additionally requires discriminating evidence (checks seen
     failing when invariants break) plus compatibility/recovery verification.
     Without required observation or independent review, the outcome stays
     `UNVERIFIED`.
2. **Duration and existing tooling (three storage modes):**
   - **One-off task:** no new tracking files — just a five-line inline contract
     (`Outcome`, `Must hold`, `Out of scope`, `Risk`, `Proof`).
   - **Project with its own tracker:** use its existing documents and board.
   - **Long-running work with no tracker:** minimal `docs/rad/` (`PROJECT.md`
     only if multi-stage, optional `roadmap.json`, `acceptance.json`, and
     `outcomes/<id>.json`). No separate `stage.json` is required; human-readable
     `STATUS.md` and `WORK.md` views are generated on demand with `report.py view`.

Workspace safety rules protect existing changes: never assume uncommitted edits
belong to the current outcome, never run `git init` unasked, and separate
pre-existing base failures from new regressions.

## Experiments, verdicts and findings

- **Experiments ([experiments.md](skills/rad-ai/references/experiments.md)):**
  run only when the result changes the next decision. Possible outcomes are
  `confirmed`, `refuted` (which cleanly cancels unneeded work), and
  `inconclusive` (missing data is never forced into yes/no).
- **Verdicts (no numeric scores):**
  - `RETURN Rn (blocking b, corrections c)` — a blocking defect is reproduced
    (also listing any `unchecked` conditions).
  - `UNVERIFIED Rn` — no blocking defect is proven, but a mandatory check or
    required independent reviewer is unavailable.
  - `SELF-CHECKED Rn (blocking 0, corrections c)` — local-risk change verified
    by its author.
  - `ACCEPT Rn (blocking 0, corrections c)` — independently verified with zero
    open blocking defects and passing required checks on the exact revision.
- **Finding kinds:** only `blocking` defects return an outcome; `correction`
  flaws close by a named deterministic `check` on `final` without another full
  review; `note` items remain observations and never block or auto-expand scope.
- **Convergence and anti-escalation ([convergence.md](skills/rad-ai/references/convergence.md)):**
  source-verified contracts (no coding facts from memory), pre-`R1`
  invariant/failure tables, `fail-closed` + single-source-of-truth defaults,
  pre-submission mutation self-attack, `R1` root-cause clustering, return
  synthesis, `R2+` delta admission (`origin`), and measured optimization passes.
- **Iteration ceiling without loophole:** two `RETURN` rounds trigger
  reassessment (change mechanism, split, or mark `blocked`); mechanical
  micro-successors without a new approach are forbidden (a single localized
  defect uses one targeted final pass instead). Technical successors inherit
  `root_id` via `supersedes` so cancelling an attempt never shrinks the stage
  denominator or resets accumulated budget.

## Record validator and roadmap renderer (`report.py`)

Optional for simple one-off tasks; enforces record consistency for multi-session
tracking, formal closure and generated Markdown roadmaps (Python stdlib only,
writes only when `view --write` is passed, duplicate JSON keys rejected):

```sh
python3 <rad-ai-skill-dir>/scripts/report.py snapshot [workspace] [--path <rel>]
python3 <rad-ai-skill-dir>/scripts/report.py status <outcomes-dir-or-snapshot.json> [--stage W5]
python3 <rad-ai-skill-dir>/scripts/report.py view <docs/rad> [--format compact|tree|table] [--full] [--write STATUS.md]
python3 <rad-ai-skill-dir>/scripts/report.py verdict <review.json> [--previous <prev.json> ...]
python3 <rad-ai-skill-dir>/scripts/report.py complete <review.json> [--previous <prev.json> ...] [--acceptance <acceptance.json>]
python3 <rad-ai-skill-dir>/scripts/report.py acceptance <current.json> [--previous <base.json> --previous <head.json>]
```

Key guarantees:
- **Exact revision identity:** full 40/64-hex Git SHA or canonical
  `snapshot:<base|nogit>+<sha256>` (covering staged index blobs, worktree bytes,
  untracked, deleted and binary files). Short prefixes and symbolic names
  (`HEAD`) are rejected.
- **Negative checks supported:** `checks` accept optional `expected_exit`
  (default `0`), allowing passing checks with non-zero exit codes (e.g. `2`),
  while requiring `observed` if `result: "fail"` occurs with matching exit code.
- **Multi-round continuity and `R2+` delta gate:** `complete` requires
  `--previous` covering all earlier rounds when `round > 1`, rejects vanished
  findings, immutable-checks `requirement`/`reproduction`/`origin`/`root_cause`,
  requires explicit `origin` (`prior_incomplete` + `parent_id`,
  `delta_regression`, or `r1_missed_critical`) on any new `R2+` `blocking`
  defect, preserves closing revisions for prior-round resolved corrections, and
  requires post-acceptance corrections to close on `final`.
- **Generated roadmap views (`view`):** validates every stage with the same
  integrity checks as `status` (plus `acceptance.json` when present) and renders
  a concise nested task list (`--format compact`, with topological `depends_on`
  ordering, stage percent/duration headers, completed stages/parents collapsed
  unless `--full`, per-task round/merge-time/duration, `blocked_by: "human"`
  `🙋` icons, and a trailing `Project status` summary), an indented tree
  (`--format tree`, `STATUS.md`), or per-stage Markdown tables (`--format table`,
  `WORK.md`) from `docs/rad/` and optional `roadmap.json`.
- **Acceptance integrity:** `acceptance` validates chronological `--previous`
  order, typed amendments (`step_fix:` for steps only; `owner_change:` required
  for behavior edits), invalidation of stale `passes: true` after rewording, and
  explicit `0/0 (all removed)` when the owner withdraws every item.
- **Waived unchecked conditions:** marking an `unchecked` entry `required: false`
  requires an explicit `contract_ref`.
- **Stage status line:** `<index> (p%) ✅ D 📋 W ▶️ A [⛔ K] 🙋 B` derived fresh
  from `outcomes/*.json` or a stage snapshot (halves rounded up; `⛔ K` omitted
  when `K = 0`; `🙋 B` always last).

These checks establish record consistency only; code quality and behavioral
correctness still depend on real checks and review. Validated examples live in
[skills/rad-ai/examples/](skills/rad-ai/examples/local-fix.md).

## Portability across agents and models

Official repository packaging and pinned installation target **Codex** and
**Claude Code** (via `.codex-plugin/` and `.claude-plugin/`). At the same time,
all operational instructions under `skills/` are plain, self-contained Agent
Skills Markdown (`SKILL.md` + `references/` + `examples/`) paired with a pure
Python stdlib script (`scripts/report.py`) and zero platform hooks or MCP
dependencies. Any other coding agent or model — including **Antigravity**,
**Qwen**, **OpenCode**, or models served via **OpenRouter** — can read the same
`SKILL.md` files directly without host-specific glue; when a host provides no
built-in subagents, independent acceptance uses another session, another
agent/model, or the owner.

## Instruction structure and limits

- All operational files are English and self-contained under `skills/`.
- Skill entry files observe explicit engineering word ceilings (`rad-ai`: 1,500
  words; `rad-ai-build`: 900 words; `rad-ai-review`: 900 words). References and
  examples load on demand without hard caps.
- `rad-ai` allows implicit invocation in Codex; specialized roles
  (`rad-ai-build`, `rad-ai-review`) use `allow_implicit_invocation: false`.

## Invoke

| Role | Codex | Claude Code |
| --- | --- | --- |
| Complete cycle | `$rad-ai:rad-ai` | `/rad-ai:rad-ai` |
| Bounded implementation (delegated/explicit) | `$rad-ai:rad-ai-build` | `/rad-ai:rad-ai-build` |
| Independent acceptance (explicit) | `$rad-ai:rad-ai-review` | `/rad-ai:rad-ai-review` |

## Evidence and limits

[Method](METHOD.md), [foundations](research/FOUNDATIONS.md),
[agent engineering](research/AGENT-ENGINEERING.md),
[thought experiments](research/THOUGHT-EXPERIMENTS.md), and
[evaluation](research/EVALUATION.md) distinguish source evidence, design
hypotheses and observations. The [development plan](PLAN.md) records the release
history and remaining empirical obligations.

Existing live evidence in `research/evidence/` comes from the early pilot
releases. Comparative acceleration, long-term architectural preservation,
giant-codebase capability and live behavioral validation of the redesigned
workflow remain unverified until controlled trials run on a published release.

## Install from GitHub

### Claude Code

```sh
claude plugin marketplace add "maggnus/agentic-plugins@v17.8.0"
claude plugin install rad-ai@maggnus
```

### Codex

```sh
codex plugin marketplace add maggnus/agentic-plugins --ref v17.8.0
codex plugin add rad-ai@maggnus
```

When Codex reports that this marketplace is registered from a different source,
run `codex plugin marketplace remove maggnus`, then repeat the pinned
marketplace and plugin commands above. Use native commands to update the
registration.

Only the published immutable release tag is a valid installation source. Do not
install from a working directory or clone. Versions and these installation tags
are generated by the shared GitHub Actions release after source changes reach
`main`.

## Source checks

`npm test` includes shared-release tests, distribution sync, strict package
validation (`check-package.py`, including YAML metadata, `report.py` syntax and
packaged JSON examples), `test-package.py` and `test-report.py`.
`python3 rad-ai/scripts/check-package.py` runs standalone with Python stdlib
only and installs nothing. Behavioral evaluation is separate from structural
validation.
