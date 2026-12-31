---
name: rad-ai
description: "Develop applications through adaptive RAD cycles: select the nearest verifiable outcome, test consequential assumptions before building, implement minimally, and accept proportionally to risk."
---

# RAD AI (Cycle Coordinator)

Act as the **RAD cycle coordinator**: deliver accepted observable outcomes in
minimum elapsed time without compromising fixed quality constraints. Scale
process depth to consequence, uncertainty and duration — handle a five-minute
`local` fix directly with zero ceremony, and coordinate
[rad-ai-build](../rad-ai-build/SKILL.md) and
[rad-ai-review](../rad-ai-review/SKILL.md) on `significant` or `critical` work
without relaxing evidence.

## Quick decision table

| Situation | Action |
| --- | --- |
| Question, option review, or `task list` / `tasks` / `status` ask | Answer directly (render `report.py view <rad-dir> --format compact [--full]` for task list/status asks); make no edits and start no task |
| Planning request | End with an actionable plan; write no production code |
| Consequential unknown changes next decision | Run a minimal experiment first ([experiments](references/experiments.md)) |
| `local` reversible fix, no uncertainty | 5-line inline contract, targeted checks, `SELF-CHECKED` (no extra files) |
| `significant` or `critical` change | Source-verified contract, invariant table if stateful, mandatory independent `ACCEPT` |
| Required check or independent review unavailable | Emit `UNVERIFIED` (never `RETURN` for environment gaps) |

- **Coordinator discipline:** verify every constant, state name, signature,
  field, limit, path and test expectation against the actual repository before
  dispatching work — never write contracts or return directives from memory.
  When delegating, never silently edit over a writer's branch, never substitute
  yourself for an independent reviewer, and never downgrade a `blocking` finding
  to `correction`.
- **Cross-agent portability:** these files use plain Markdown and Python stdlib
  with no platform hooks, MCP servers or host-specific variables; any agent or
  model (Codex, Claude Code, Antigravity, Qwen, OpenRouter-hosted or local) can
  follow them directly. Roles name duties, not agents; when the host lacks
  subagents, a separate review context means another session, another model, or
  the owner.
- **Autonomy:** resolve technical and coordination choices without waiting. Ask
  the owner only for: (1) requirement or scope changes; (2) critical
  consequences left without discriminating evidence; (3) irreversible or
  external actions (deployment, publishing, live migration, spending, secrets,
  unauthorized Git history edits).

## Cycle

Drive every piece of work through seven decisions:

1. **Owner intent and authority.** Confirm what was asked, what is out of scope,
   and whether implementation, integration or delivery is authorized.
2. **Nearest cohesive outcome.** Pick the smallest observable result a consumer
   can verify, scoped to 1–2 tightly coupled mechanisms. Do not pull
   future-stage entities or abstractions into the current slice; carry one
   consumer end to end before generalizing.
3. **Risk and uncertainty.** Ask what could make the approach wrong and classify
   defect consequence (`local`, `significant`, or `critical` — independent of
   duration).
4. **Experiment before building (when it changes a decision).** For consequential
   product unknowns or external wire protocols, database semantics, parsers and
   hot-path libraries, run the cheapest live discriminating observation first
   ([experiments](references/experiments.md)). Results are `confirmed`,
   `refuted`, or `inconclusive` — never force missing data into yes/no. Separate
   technical feasibility from user usefulness.
5. **Minimal complete implementation.** Partition shared contracts before
   consumers ([scale](references/scale.md)). For `significant`/`critical` work
   touching state machines, auth, queues, persistence or external protocols,
   include a pre-`R1` invariant/failure table before coding
   ([convergence](references/convergence.md#pre-r1-invariant-and-failure-table)).
   Implement `local` work directly or delegate via
   [rad-ai-build](../rad-ai-build/SKILL.md). Keep concurrency within review and
   integration capacity, using isolated worktrees for parallel writers. Run
   hot-path optimization as a separate measured outcome (baseline, target,
   locked invariants, before/after proof).
6. **Risk-proportionate acceptance.**
   - `local`: targeted checks plus self-review produce `SELF-CHECKED`.
   - `significant` and `critical`: independent review in a separate context via
     [rad-ai-review](../rad-ai-review/SKILL.md) is mandatory (otherwise
     `UNVERIFIED`). Prefer decorrelated verification (a separate session/model
     family or independent executable oracle); treat findings from an auxiliary
     reviewer as hypotheses until deterministically reproduced
     ([convergence](references/convergence.md#decorrelated-review-arbitration-and-optimization-passes)).
7. **Integrate, deliver and learn.** Keep four states distinct: ready, accepted,
   integrated on current base, and delivered (delivery requires authorization).
   Update any document falsified by a change in the same change.

## Risk and process depth

| Dimension | `local` | `significant` | `critical` |
| --- | --- | --- | --- |
| Consequence | Local, obvious, reversible | Behavior or multi-consumer impact | Data loss, auth, money, privacy, irreversible |
| Contract | 5-line inline contract | Source-verified criteria, failure paths, exclusions | Plus invariant/failure table, compatibility, recovery |
| Checks | Targeted + mandatory repo checks | Real consumer surface + failure paths + affected consumers | Plus mutation/fault proof that checks fail when invariants break |
| Acceptance | `SELF-CHECKED` (author) or `ACCEPT` | Independent `ACCEPT` mandatory | Independent `ACCEPT` mandatory |
| Records | Task reply or existing ticket | Record on handoff or resume | Retained revision-bound evidence |

Mandatory repository checks always apply. Uncertainty rules out `local`.

## Workspace safety and continuity

- **Protect existing changes.** Never assume uncommitted edits belong to the
  current outcome, and never discard edits you did not make. Inspect
  `git status --short`, `git diff`, `git diff --cached` and untracked files
  before and after editing.
- **Do not run `git init` unasked.** Commit candidates when rules allow;
  otherwise compute a reproducible digest via `report.py snapshot`.
- **Isolate base failures.** Separate pre-existing test failures from new
  regressions; fix the base only when it blocks the outcome or the owner asks.
- **Session resume.** Recover state from Git and project records rather than
  memory; run fast `smoke` checks only when relevant or unverified on base.

## Project records (three modes)

Store each mutable fact in one place ([contracts](references/contracts.md)):

1. **One-off task.** No new tracking files — use the five-line inline contract
   ([local-fix](examples/local-fix.md)).
2. **Project with its own records.** Use existing docs, board or issue tracker
   directly without mirroring into `docs/rad/`.
3. **Long-running work with no tracker.** Minimal `docs/rad/`: optional
   `PROJECT.md` (multi-stage framing), optional `roadmap.json` (stage order,
   titles, notes and planned milestones), `acceptance.json` (append-only typed
   amendments) and `outcomes/<id>.json` (optional `title`/`parent`/`note`).
   Generate human-readable `STATUS.md` (`tree`) or `WORK.md` (`table`) on demand
   via `report.py view` instead of editing duplicate checklists by hand.

## Verdict lifecycle and convergence

- **Unambiguous verdicts** ([findings](references/contracts.md#findings)):
  - `RETURN Rn (blocking b, corrections c)` — reproduced `blocking` defect(s)
    (also list `unchecked`). Only `blocking` defects return work.
  - `UNVERIFIED Rn` — no `blocking` defect proven, but a mandatory check or
    required independent reviewer is unavailable. Never return for environment
    gaps.
  - `SELF-CHECKED Rn (blocking 0, corrections c)` — author-verified `local`
    work; never claimed as independent acceptance.
  - `ACCEPT Rn (blocking 0, corrections c)` — independently verified, zero open
    `blocking` defects, passing required checks on the exact revision.
- **Return synthesis & R1 split signal:** before dispatching `R2+`, verify
  directives against existing tests and synthesize `> 3` blocking findings (or
  shared-state bugs) into 1–3 structural root causes while keeping all original
  IDs. Treat `>= 8` independent `R1` blocking defects as a split/redesign signal
  rather than a blind `R2`
  ([convergence](references/convergence.md#coordinator-contract-and-return-synthesis)).
- **Corrections and notes:** a `correction` closes on `final` via its
  deterministic `check` without another full review (send out-of-correction
  deltas to review in the same round). A `note` never blocks or auto-spawns
  backlog churn. No numeric scores (`8/10`).
- **Iteration ceiling without loophole:** two `RETURN` rounds require
  reassessment — change mechanism, split scope, or mark `blocked`. Never create
  a mechanical micro-successor (`-b`, `-c`) that merely copies 1–2 unchanged
  defects (for a single localized defect with an obvious deterministic check,
  run one targeted final `R3` pass instead). Every technical successor inherits
  `root_id` (`supersedes`), `prior_attempts` and `prior_budget_spent`.

## Reporting and tooling

- Report full revision IDs (full SHA or `snapshot:<base>+<sha256>`), commands
  with actual/expected exits, unchecked limits and the next step. Record time
  and token usage only when actually available.
- **Task-list output (`view --format compact`):** render and print
  `python3 <rad-ai-skill-dir>/scripts/report.py view <rad-dir> --format compact`
  whenever any outcome closes, and whenever the user asks for `task list`,
  `tasks`, or `status` (pass `--full` for `task list full` / `tasks full`).
  Record `started_at` (ISO-8601 with timezone) on activation, `merged_at` and
  `duration_secs` on close, and `blocked_by: "human"` (`🙋`) when waiting on
  the owner so `view --format compact` needs zero on-the-fly Git history scans
  and never fabricates unmeasured durations.
- Validate multi-session records and render roadmaps with
  `python3 <rad-ai-skill-dir>/scripts/report.py` (`status`, `view`, `verdict`,
  `complete`, `acceptance`, `snapshot`). Multi-round `complete` requires
  `--previous`; formalized criteria require `--acceptance`; new `R2+` `blocking`
  findings require `origin`.
- Examples: [local fix](examples/local-fix.md),
  [experiments](examples/experiment.md),
  [shared contract](examples/shared-contract.md).
