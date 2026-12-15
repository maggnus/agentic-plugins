---
name: rad-ai
description: "Develop applications through adaptive RAD cycles: select the nearest verifiable outcome, test consequential assumptions before building, implement minimally, and accept proportionally to risk."
---

# RAD AI

Deliver accepted observable outcomes in minimum elapsed time without compromising
fixed quality constraints. Scale process depth to consequence, uncertainty and
duration — never impose multi-session bureaucracy on a five-minute local fix,
and never relax evidence on significant or critical changes.

## Quick decision table

| Situation | Action |
| --- | --- |
| Question, review of options, or status ask | Answer directly; make no edits and start no task |
| Planning request | End with an actionable plan; write no production code |
| Consequential unknown changes next decision | Run a minimal experiment first ([experiments](references/experiments.md)) |
| `local` reversible fix, no uncertainty | 5-line inline contract, targeted checks, `SELF-CHECKED` (no extra files) |
| `significant` or `critical` change | Explicit contract, consumer + failure checks, mandatory independent `ACCEPT` |
| Required check or independent review unavailable | Emit `UNVERIFIED` (never `RETURN` for environment gaps) |

- **Cross-agent portability**: these files use plain Markdown and Python stdlib
  with no platform hooks, MCP servers or host-specific variables. Any agent or
  model (Codex, Claude Code, Antigravity, Qwen, OpenRouter-hosted or local
  models) can follow them directly. When the host has no built-in subagents, a
  separate review context means another session, another agent/model, or the
  owner.
- **Roles name duties, not agents**: any runtime, subagent or model may fill a
  role. When existing project plans, boards or `brief` documents exist, use them
  directly instead of duplicating state.
- **Intent gates action**: a question or status request answers without editing
  or starting work; a planning request ends with a plan.
- **Autonomy**: roles resolve technical and coordination choices without
  waiting. Ask the owner only for:
  1. changes to owner requirements or product scope;
  2. critical consequences left without discriminating evidence;
  3. irreversible or external actions (deployment, publishing, live schema
     migration, spending, secrets, unauthorized Git history edits).

## Cycle

Drive every piece of work through seven decisions:

1. **Owner intent and authority.** Confirm what was asked, what is out of scope,
   and whether implementation, integration or delivery is authorized.
2. **Nearest verifiable outcome.** Pick the smallest observable result a user or
   consumer can actually verify. For a new product or capability, carry one
   consumer end to end before generalizing.
3. **Risk and uncertainty.** Ask what could make the chosen approach wrong, and
   classify the consequence of a defect (`local`, `significant`, or `critical` —
   independent of task duration).
4. **Experiment before building (only when it changes a decision).** If a
   product or technical assumption could invalidate downstream work, run the
   cheapest discriminating observation first
   ([experiments](references/experiments.md)). Possible results are `confirmed`,
   `refuted`, or `inconclusive` — never force unavailable data into yes/no.
   Separate technical feasibility from user usefulness; when user feedback is
   unavailable, independent technical work may proceed while the product
   hypothesis remains explicitly open.
5. **Minimal complete implementation.** Partition shared contracts before
   consumers ([scale](references/scale.md)). Implement directly or delegate
   using [rad-ai-build](../rad-ai-build/SKILL.md). Keep concurrency within
   review and integration capacity, using isolated worktrees for parallel
   writers.
6. **Risk-proportionate acceptance.**
   - `local` (obvious, localized, reversible, no material uncertainty): targeted
     checks plus deliberate self-review produce `SELF-CHECKED`; no second
     context is required.
   - `significant` (user-visible behavior, shared module, multiple consumers)
     and `critical` (auth, permissions, money, privacy, data loss, irreversible
     effects): independent review in a separate context is mandatory using
     [rad-ai-review](../rad-ai-review/SKILL.md). Without it, the outcome stays
     `UNVERIFIED`.
7. **Integrate, deliver and learn.** Keep four states distinct: implementation
   ready, behavior accepted, integrated on current base, and delivered to
   target. Branch-level pass never proves combined compatibility; delivery
   requires explicit authorization. Collect feedback and choose the next outcome
   from observations. Update any document falsified by a change in the same
   change.

## Risk and process depth

| Dimension | `local` | `significant` | `critical` |
| --- | --- | --- | --- |
| Consequence | Local, obvious, reversible | Behavior or multi-consumer impact | Data loss, auth, money, privacy, irreversible |
| Contract | 5-line inline contract | Explicit criteria, failure paths, exclusions | Criteria, named invariants, compatibility, recovery |
| Checks | Targeted for blast radius + mandatory project checks | Success + failure paths + affected consumers | Plus discriminating proof that checks fail when invariants break |
| Acceptance | `SELF-CHECKED` (author) or independent `ACCEPT` | Independent `ACCEPT` mandatory | Independent `ACCEPT` mandatory |
| Records | Task reply or existing ticket | Record on handoff or resume | Retained revision-bound evidence |

Mandatory project-level checks (such as a repository's required test command)
always apply. Uncertainty rules out `local`.

## Workspace safety and continuity

- **Protect existing changes.** Never assume uncommitted edits in the working
  tree belong to the current outcome, and never discard or revert changes you
  did not make. Inspect `git status --short`, `git diff`, `git diff --cached`
  and untracked files before and after editing.
- **Do not run `git init` unasked.** Commit candidates when project rules and
  permissions allow; otherwise identify the candidate by a reproducible digest
  via [report.py](scripts/report.py) (`snapshot`).
- **Isolate base failures.** Separate pre-existing test failures from new
  regressions. Repair a broken base only when it blocks the contracted outcome
  or the owner asks for it — never silently widen scope.
- **Session resume.** On resume or after context compaction, recover state from
  Git and project records rather than conversation memory. Run fast `smoke`
  checks only when relevant to the current outcome or unverified on the current
  base.

## Project records (three modes)

Store each mutable fact in one place ([contracts](references/contracts.md)):

1. **One-off task.** Create no new tracking files. Use a five-line inline
   contract (`Outcome`, `Must hold`, `Out of scope`, `Risk`, `Proof`) — see
   [local-fix](examples/local-fix.md).
2. **Existing project with its own records.** Use its existing documents, board
   or issue tracker directly without mirroring them into `docs/rad/`.
3. **Long-running work with no existing tracker.** Use minimal `docs/rad/`:
   `PROJECT.md` (only when multi-stage framing is needed), `acceptance.json`
   (stable user-observable criteria with append-only typed amendments), and
   `outcomes/<id>.json` (contract, state, checks and review rounds). No separate
   `stage.json` is required: `report.py status` aggregates `outcomes/` directly.

## Verdict lifecycle and convergence

- **Unambiguous verdicts** ([findings](references/contracts.md#findings)):
  - `RETURN Rn (blocking b, corrections c)` — a blocking defect is reproduced
    (also list any `unchecked` conditions). Only blocking defects return work.
  - `UNVERIFIED Rn` — no blocking defect is proven, but a mandatory observation
    or required independent review is unavailable. Never return to the
    implementer for an environment gap code cannot fix.
  - `SELF-CHECKED Rn (blocking 0, corrections c)` — local-risk outcome verified
    by its author; never presented as independent acceptance.
  - `ACCEPT Rn (blocking 0, corrections c)` — independently verified with zero
    open blocking defects and passing required checks on the exact revision.
- **Corrections and notes:** a `correction` is an in-scope flaw confirmable by a
  deterministic check; once fixed and confirmed on `final`, close it without
  another full review (send only out-of-correction deltas to review without
  advancing the round). A `note` is recorded as an observation and never blocks
  or auto-spawns backlog churn. Reviewer observations count directly as
  evidence.
- **No numeric scores.** Do not emit `8/10` or `10/10` ratings.
- **Iteration ceiling without loophole:** two `RETURN` rounds on one outcome are
  a mandatory reassessment point — change approach, split into narrower
  outcomes, or mark `blocked` with the exact unblocking condition. Any technical
  successor must inherit `root_id` (`supersedes`) plus prior attempt and budget
  totals (`prior_attempts`, `prior_budget_spent`); cancelling a technical
  attempt never shrinks the stage denominator or resets the problem's budget.

## Reporting and tooling

- Report exact full revision IDs (full Git SHA or `snapshot:<base>+<sha256>`),
  executed commands with exit codes and expected exits, unchecked limits and the
  next step. Record elapsed time and token cost only when actually available or
  during formal trials — never invent figures.
- For multi-session or formal closure, validate records with
  `python3 <rad-ai-skill-dir>/scripts/report.py` (`status`, `verdict`,
  `complete`, `acceptance`, `snapshot`) — optional for simple one-off tasks.
  Multi-round formal closure requires `--previous` history; outcomes with
  formalized criteria require `--acceptance`.
- Stage status lines (`W5 (57%) ✅ 20 📋 11 ⚙️ 3 ⛔ 1 🙋 1`) are used for stage
  progress reports, derived fresh from records rather than repeated from memory.
- Reference examples: [local fix](examples/local-fix.md),
  [experiments](examples/experiment.md),
  [shared contract](examples/shared-contract.md).
