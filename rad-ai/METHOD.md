# RAD AI method

Status: experimental method. Operational rules live in [the main skill](skills/rad-ai/SKILL.md);
research sources and limitations live in [foundations](research/FOUNDATIONS.md) and
[evaluation](research/EVALUATION.md).

## Objective and unit of work

The optimization target is elapsed time from an application need to an accepted
observable outcome, subject to functional, architectural and operational
constraints. Output volume, agent count and local test success are intermediate
observations. Quality is a feasibility constraint, not a weighted term that
faster implementation can offset.

A cycle covers the nearest bounded user or consumer outcome. Process depth
scales independently along two axes: **consequence of error** (`local`,
`significant`, `critical`) and **duration / existing tooling** (one-off task,
existing project tracker, or long-running work without a tracker). A five-minute
local fix creates no extra tracking files and needs no second review context; a
significant or critical change preserves strict independent acceptance and
revision-bound evidence.

## Adaptation of RAD

| RAD function | Agent development mechanism | Transition condition |
| --- | --- | --- |
| Requirements planning | Confirm owner intent, nearest verifiable outcome, consequence level and affected architecture | Outcome is observable; refusals, risk and key dependencies are explicit |
| User design & experimentation | Run the cheapest discriminating observation only when its result changes the next decision | Experiment yields `confirmed`, `refuted` or `inconclusive` with downstream constraints; unavailable user feedback stays explicitly open |
| Construction | Implement minimal changes under stable contracts; partition shared contracts before consumers | Behavior, failure paths and affected consumers pass checks on an exact revision |
| Cutover | Integrate on current base, perform authorized delivery, observe target health and learn | Combined result is verified within delivery scope; recovery and unchecked limits are recorded |

Transitions may return to earlier decisions when evidence invalidates
assumptions. Clear local fixes omit experimentation. An implementation agent's
approval is never representative user feedback. Every prototype has an explicit
disposition (`discard`, isolated reference, or full production acceptance).

## Design hypotheses and falsification

| ID | Design hypothesis | Observation that rejects its application |
| --- | --- | --- |
| H1 | Decision-changing experiments reduce dependent rework | Experiment overhead exceeds avoided rework on comparable outcomes |
| H2 | Bounded contracts support independent implementation | Nominally separate outcomes repeatedly change one semantic contract |
| H3 | Concurrency helps within integration and review capacity | Queueing, conflicts or correction cost increase elapsed time or cost |
| H4 | Revision-bound acceptance prevents reuse of stale evidence | A changed revision is accepted without checking affected evidence |
| H5 | Incremental dependency tracing can supply adequate context | A material consumer or invariant is missed by scoped investigation |
| H6 | Repeated cycles can preserve architectural changeability | Coupling, duplication and cost of comparable subsequent changes increase |
| H7 | Adaptive risk-proportionate process lowers overhead without increasing false accepts | False acceptance rate rises or net time does not improve vs uniform heavy process |
| H8 | Pre-`R1` invariant framing, builder self-attack and source-verified contracts reduce `R1` defects and multi-round spirals | `R1` blocker counts or median rounds to `ACCEPT` do not decline on comparable `significant`/`critical` outcomes |
| H9 | `R1` clustering, `R2+` delta admission (`origin`) and return synthesis curb adversarial escalation and symptom patching without masking real bugs | False accepts rise, or `R2+` round counts fail to fall compared with unconstrained re-review |

These are engineering hypotheses, not proven consequences of cited literature.
Comparative acceleration, longitudinal architectural preservation and
giant-repository capability require controlled trials.

## Consequence, workspace safety and acceptance

Risk determines verification and review rigor independently of task length:

- **`local`** (localized, obvious, reversible, no material uncertainty):
  targeted blast-radius checks plus mandatory repository checks and deliberate
  self-review yield `SELF-CHECKED` (`reviewer: "self"`). Never presented as
  independent acceptance.
- **`significant`** (user-visible behavior, shared module, multiple consumers):
  success paths, failure paths, affected consumers and mandatory independent
  review (`ACCEPT`, `reviewer: "independent"`).
- **`critical`** (auth, permissions, money, privacy, data loss, irreversible
  effects): additionally requires discriminating evidence (a check observed
  failing when the invariant breaks), compatibility and recovery evidence, plus
  mandatory independent review. Unavailable evidence leaves the outcome
  `UNVERIFIED` and blocks delivery.

Four states remain strictly distinct: implementation ready, behavior accepted,
integrated on current base, and delivered to target. Scope follows the owner
request, project rules, affected scenarios and invariants rather than only a
narrower implementer contract.

Workspace safety rules protect existing work: uncommitted changes in a shared
tree are never assumed to belong to the active outcome and are never silently
discarded; `git init` is never run unasked; unrelated pre-existing base failures
are separated from new regressions instead of expanding task scope. Candidates
are identified by full Git commit SHA when committing is permitted, or by a
canonical workspace snapshot digest (`snapshot:<base|nogit>+<sha256>`) covering
staged index blobs, worktree bytes, untracked, deleted and binary files.

### Findings and verdicts

Review separates three finding kinds and four unambiguous verdicts (no numeric
scores):

- **Blocking defect (`blocking`)**: failed required behavior, stubbed control,
  violated owner requirement/project rule/invariant/critical consequence,
  consumer regression, or missing discriminating proof on a mandatory invariant.
  Only a reproduced blocking defect emits `RETURN`.
- **Correction (`correction`)**: any other in-scope flaw confirmable by a
  deterministic check. Fixed and closed on `final` without another full review
  (out-of-correction deltas go to review without advancing the round).
- **Note (`note`)**: out-of-scope observation or optional refinement; never blocks
  and never auto-expands the backlog.

Verdict selection is unambiguous:
- any reproduced open `blocking` defect → `RETURN` (also listing any `unchecked`
  conditions);
- zero open `blocking` defects, but required observation or independent review
  is unavailable → `UNVERIFIED` (never return to the implementer for an
  environment gap);
- `local` risk verified by its author → `SELF-CHECKED`;
- independently verified with passing checks on exact revision → `ACCEPT`.

Two `RETURN` rounds trigger mandatory reassessment (change mechanism, split, or
mark `blocked`); mechanical micro-successors that merely copy 1–2 unchanged
defects without a new approach are forbidden (a single localized defect with an
obvious check uses one targeted final `R3` pass instead). On `R2+`, existing
`blocking` definitions stay immutable and any newly opened `blocking` defect
requires an explicit `origin` (`prior_incomplete`, `delta_regression`, or
`r1_missed_critical`). Technical successors inherit `root_id` and accumulated
budget via `supersedes` so cancelling an attempt neither shrinks the stage
denominator nor resets iteration limits.

### Why numeric scores were removed

Two score forms failed in practice. A non-gating score encouraged stopping at
`8/10` with known defects open. A strict `10/10` gate caused a `v13.7.0`
experiment (whose answer reproduced in 24 minutes) to be returned three times
over report wording and close after 4 hours 43 minutes. Counts of open findings
by kind state exact remaining work without gradual gaming.

## Scale and continuity

Scale is described by authored code, module boundaries, affected consumers,
dependency complexity and check duration. Investigation expands outward from the
entry point and stops once direct callers, shared contracts and consumer suites
are mapped; unresolved external or persistent consumers widen checks or block
critical delivery.

State for multi-session work lives in the repository, reusing existing project
records first. When none exist, `docs/rad/` holds minimal `PROJECT.md` (if
multi-stage), `acceptance.json` and `outcomes/<id>.json`. Acceptance items are
never deleted; wording changes require typed amendments (`step_fix` for step
paths only; `owner_change` for behavior changes) and invalidate stale passing
revisions.

## Reporting protocol and operational limits

Stateless validation and deterministic roadmap rendering are provided by
`skills/rad-ai/scripts/report.py` (`status`, `view`, `verdict`, `complete`,
`acceptance`, `snapshot`) using Python stdlib only. Multi-round formal
completion requires `--previous` history across earlier rounds; outcomes
declaring `required_criteria` require `--acceptance`; newly opened `R2+`
`blocking` findings require `origin`. `report.py view` generates indented
(`STATUS.md`) or tabular (`WORK.md`) stage views directly from `docs/rad/`
records and an optional `roadmap.json` without duplicating mutable state.

Stage status is derived on demand as `<index> (p%) ✅ D 📋 W ⚙️ A [⛔ K] 🙋 B`
(rounding halves up; `0%` when empty; `D + W + A + K = N`), aggregating either a
stage snapshot or `outcomes/*.json` directly.

All operational material is English and self-contained under `skills/`. Skill
entry files stay concise under explicit engineering word ceilings (`rad-ai`:
1,500 words; `rad-ai-build`: 900 words; `rad-ai-review`: 900 words), while
references and validated examples load on demand without arbitrary ceilings.
Package checks validate strict YAML metadata, manifests, links, `report.py`
syntax and all packaged JSON examples.
