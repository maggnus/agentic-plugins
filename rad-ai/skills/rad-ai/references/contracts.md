# Records, Findings and Report Validation

Keep each mutable fact in one place. Never create tracking files when a short
inline contract or the project's existing tracker already holds the truth.

## Storage modes

Choose the lightest mode that fits the task's duration and existing tooling:

### 1. One-off task (no new files)

Use a five-line inline contract in the task prompt, existing ticket or report:

```text
Outcome: <observable user or consumer result>
Must hold: <invariants, failure paths, mandatory checks>
Out of scope: <explicit exclusions>
Risk: <local | significant | critical>
Proof: <consumer-surface command or scenario>
```

See [local-fix.md](../examples/local-fix.md).

### 2. Existing project with its own records

Use the repository's existing product docs, issue tracker, board or `brief`
records directly. Map required facts to existing fields and supply only what is
missing instead of mirroring state into `docs/rad/`.

### 3. Long-running work without an existing tracker

Use a minimal `docs/rad/` layout:

```text
docs/rad/
├── PROJECT.md            # Optional: multi-stage framing, refusals, invariants, decisions
├── roadmap.json          # Optional: ordered stages, titles, notes and planned milestones
├── acceptance.json       # Stable user-observable criteria (append-only history)
└── outcomes/
    ├── T1.json           # Contract, state, checks, review record (optional title/parent/note)
    └── T2.json
```

For multi-stage work, group under `docs/rad/<stage>/`. A separate `stage.json`
is optional because `report.py status` aggregates `outcomes/*.json` directly.
Human-readable views (`STATUS.md`, `WORK.md`) are generated on demand with
`report.py view` rather than hand-edited alongside JSON records.

Authority order when sources disagree:
owner and decision records -> product requirements and invariants -> outcome
contracts -> current code. Code shows what exists today; it never weakens a
recorded promise.

## Project commands

Record in `PROJECT.md` or the repository README only what exists for the
project:
- `run` — starts an interactive application or service (omit for libraries or
  doc-only repos);
- `check` — executes the repository's mandatory check suite and exits nonzero on
  failure;
- `smoke` — runs a fast sanity subset (`smoke` equals `check` when fast).

## Risk levels and evidence

Duration and risk are independent axes: a five-line auth fix can be `critical`,
while a large mechanical rename can remain `local`.

| Risk | Criteria | Required checks | Acceptance |
| --- | --- | --- | --- |
| `local` | Localized, obvious, reversible, no material uncertainty | Targeted blast-radius checks + mandatory project checks | `SELF-CHECKED` (`reviewer: "self"`) or independent `ACCEPT` |
| `significant` | User-visible behavior, shared module, multiple consumers | Success + failure paths + affected consumers | Independent `ACCEPT` (`reviewer: "independent"`) mandatory |
| `critical` | Auth, permissions, money, privacy, data loss, irreversible | Plus discriminating evidence (check seen failing on broken invariant), compatibility and recovery | Independent `ACCEPT` mandatory; unavailable evidence blocks delivery |

- **Enumerated scope.** Require a coverage table (or generated test matrix) only
  when finite items carry real omission risk.
- **Postponed observations.** Only the contract or owner may mark an `unchecked`
  entry `required: false`, recording an explicit `contract_ref` (what is
  deferred, why, which later outcome observes it and what bounds risk). Roles
  may propose postponement, never apply it unilaterally.
- **Heuristic checks.** Any incomplete check (scanner, threshold, statistical
  bound) states residual risk and a failing threshold; heuristic bounds never
  cover `critical` consequences.
- **Documents.** Added claims in delivered docs are verified against the actual
  candidate: false claims on requirements, experimental answers or downstream
  constraints are `blocking`; other factual errors are `correction`.

## Acceptance list

`acceptance.json` lists user-observable behaviors and steps (example:
[acceptance.json](../examples/acceptance.json)):

- Items are **never deleted**.
- Only the coordinator sets `passes: true` with the exact full revision ID after
  confirming acceptance. `RETURN` sets nothing; a later observed failure reverts
  `passes: false`.
- Every wording change appends a typed amendment to `amended` (either a prefixed
  string `"step_fix: ..."` / `"owner_change: ..."` or an object
  `{"kind": "step_fix" | "owner_change", "ref": "...", "reason": "..."}`):
  - `step_fix` may adjust `steps` only when `behavior` is unchanged (for
    example, a route path correction on an already-delivered behavior).
  - `owner_change` is required whenever `behavior` changes.
- Rewording an already-passing item invalidates its old `passes: true` on the
  prior revision: reset `passes: false` or re-verify on a new revision.
- An owner-withdrawn item sets `"removed": "<owner decision>"` with
  `passes: false` and cannot be silently restored. If the owner withdraws every
  item in a stage, `report.py acceptance` prints `<stage> acceptance 0/0 (all removed)`
  (which does not mean the stage succeeded).

## Findings

Scope follows the owner's request, project rules, affected consumers and
invariants — not merely a narrower implementer contract.

- **Blocking defect (`blocking`)**:
  - an acceptance item or required behavior fails (not merely a misdescribed
    step path to working behavior);
  - stubbed or decorative-only functionality;
  - reproducible violation of an owner requirement, project rule, named
    invariant or critical consequence;
  - consumer regression or pre-existing defect activated by / blocking the
    outcome;
  - weak or missing discriminating proof on a mandatory or `critical` invariant
    (distinguished from a product bug, yet still blocking);
  - a contract gap leaving an owner requirement unverified (amend the contract
    with traceable provenance rather than hiding the gap).
  Only `blocking` defects return an outcome (`RETURN`). Group symptom variants
  of one root bug under a single `blocking` ID (`root_cause`, `reproductions`).
  On `R2+`, keep prior `requirement` and `reproduction` immutable (never reuse
  an existing ID for a new scenario); every newly opened `R2+` `blocking` defect
  must declare `origin` (`prior_incomplete` with earlier `parent_id`,
  `delta_regression`, or `r1_missed_critical`) — see
  [convergence](convergence.md#r1-clustering-and-r2-delta-admission-gate).
- **Correction (`correction`)**: any other in-scope flaw whose fix a
  deterministic command or procedure (`check`) confirms — including formatting,
  lint style, test cleanup or misdescribed `acceptance.json` paths where
  behavior works. Closed without a new review round once `check` passes on
  `final`. If the fix modifies code outside the correction, send that delta to
  review without incrementing the round.
- **Note (`note`)**: out-of-scope observation, optional refinement or unrelated
  pre-existing issue. Recorded as an observation without auto-creating backlog
  tasks; never blocks.

## Revisions and snapshots

Formal JSON records forbid short prefixes and symbolic names (`HEAD`, `main`,
`r42`). Every `commit`, `final` or `revision` must be one of:
- a full 40-hex (SHA-1) or 64-hex (SHA-256) Git commit hash;
- a deterministic workspace snapshot digest:
  `snapshot:<40-or-64-hex-base>+<64-hex-sha256>` (in Git with uncommitted
  changes) or `snapshot:nogit+<64-hex-sha256>` (outside Git).

Compute snapshots with `python3 <rad-ai-skill-dir>/scripts/report.py snapshot [dir] [--path <rel>]`.
The canonical algorithm hashes sorted relative paths covering staged index blobs
(`git ls-files -s`), unstaged worktree bytes, untracked files, symlinks,
executable bits, deleted files and binary payloads.

## Reports

`scripts/report.py` is a Python stdlib validator and roadmap renderer (optional
for simple one-off tasks; used for multi-session tracking and formal closure).
It writes to disk only when `view --write` is passed. Duplicate JSON keys and
non-finite constants (`NaN`, `Infinity`, `-Infinity`) are rejected at every
level. Run `python3 <rad-ai-skill-dir>/scripts/report.py --help` for command
usage.

- **`status [snapshot.json | outcomes_dir | file1 file2 ...] [--stage W5]`**:
  Computes `<stage> (p%) ✅ D 📋 W ▶️ A [⛔ K] 🙋 B` with exact half-up integer
  rounding. Cancelled tasks require either `cancelled_by: "owner"` (excluded
  from denominator) or a technical successor referencing them via `supersedes`
  with the same `root_id`, inheriting accumulated `prior_attempts` and
  `prior_budget_spent` (so replacing an approach never shrinks the denominator
  or resets retries). A task marked `state: "done"` with an embedded `RETURN` /
  `UNVERIFIED` verdict or open `blocking`/`correction` findings is rejected.
  Outcome JSONs may carry optional display and timing fields `title`, `parent`,
  `note`, `started_at` (ISO-8601 with timezone), `merged_at` (ISO-8601 with
  timezone), `duration_secs` (nonnegative int), `blocked_by` (`"human"` renders
  `🙋` and counts toward `human`, only valid when `state == "blocked"`), and
  `depends_on` (or `contract.depends_on`, used for topological ordering).
- **`view [docs/rad | roadmap.json | stage_dir] [--format compact|tree|table] [--full] [--write <file>]`**:
  Validates every stage with the same integrity checks as `status` (plus
  `acceptance.json` when present) and renders one of:
  - `--format compact`: concise one-line status icons (`✅`/`▶️`/`📋`/`⛔`/`🙋`),
    topological `depends_on` ordering without `roadmap.json`, stage headers with
    count/percent/duration, collapsed single-line completed stages and completed
    parent outcomes (expanded with `--full`), completed round/merge timestamp/
    duration `— R2, 31/12 09:23 (3h18m)`, active round/elapsed time
    `— R1 (18m)` computed from `started_at`, and a trailing one-line
    `Project status (p%) ✅ D 📋 W ▶️ A [⛔ K] 🙋 B` footer;
  - `--format tree` (default, suitable for `STATUS.md`) or `--format table`
    (suitable for `WORK.md`). Supports an optional `roadmap.json` (ordered stages,
    titles, notes, planned `items` and `kind: "milestone"` entries) or
    auto-discovers single/multi-stage directories without it.
- **`verdict review.json [--previous prev.json ...]`**:
  Validates `ACCEPT`, `SELF-CHECKED`, `RETURN` or `UNVERIFIED` (rejects `score`).
  - `ACCEPT` requires `reviewer: "independent"`; `SELF-CHECKED` requires
    `risk: "local"` and `reviewer: "self"`.
  - `UNVERIFIED` requires a nonempty `reason` or required `unchecked` condition
    and forbids open `blocking` defects.
  - Each `check` records `command`, `revision`, `result` (`pass | fail`),
    optional `exit` + `expected_exit` (default `0`, supporting negative tests
    like exit `2`; `result: "fail"` with matching exit requires `observed`),
    optional `required` (default `true`), optional `covers` and `observed`.
  - `unchecked` entries with `required: false` require `contract_ref`.
  - Open `correction` findings must not carry `result`, `revision` or
    `closed_round`.
  - Blocking findings support optional `root_cause` and `reproductions` (nonempty
    list). Carry-forward findings must keep their original `round` across
    rounds. Any `blocking` defect opened in `R2+` must carry `origin` in
    `prior_incomplete` (requiring earlier blocking `parent_id`),
    `delta_regression`, or `r1_missed_critical`; `R1` findings must not set
    `origin`.
  - With `--previous`, requires matching `outcome` (and `stage` if present),
    forbids risk downgrades, forbids accepting or changing commits on the same
    round after `RETURN`, retains all earlier `required_criteria`, forbids
    backdating new `R2+` findings to earlier rounds, and forbids dropping or
    altering `kind`, `round`, `requirement`, `reproduction`, `reproductions`,
    `origin`, `parent_id`, `root_cause` or `check` of prior findings.
- **`complete review.json [--previous prev.json ...] [--acceptance acceptance.json]`**:
  Prints `COMPLETE Rn` (for `ACCEPT`) or `COMPLETE Rn [self]` (for
  `SELF-CHECKED`).
  - When `round > 1`, `--previous` covering all earlier rounds `1..round-1` is
    **mandatory**.
  - Only corrections resolved in strictly earlier rounds (`p_round < round`)
    retain their earlier revision; all corrections open at entry to the final
    round must close on one unified `final` revision.
  - When `required_criteria` or check `covers` are present, `--acceptance` is
    **mandatory** (matching `stage` if recorded) and verifies every covered
    criterion is active, `passes: true`, and bound to `commit` or `final`.
- **`acceptance current.json [--previous base.json --previous head.json ...]`**:
  Validates ordered chronological transitions across all snapshots, typed
  `amended` records (object or prefixed string), permanent invalidation of
  revisions seen prior to any wording edit, and owner removals (`0/0 (all removed)`
  when every item is withdrawn).
- **`snapshot [workspace] [--path <rel> ...]`**:
  Prints the clean full Git `HEAD` SHA or canonical `snapshot:...` digest
  (resolving subdirectories against the Git top-level and normalizing
  `core.quotepath=false`).

Validated examples live in [examples/](../examples/review-r2.json):
[review-r1.json](../examples/review-r1.json),
[review-r2.json](../examples/review-r2.json),
[acceptance-base.json](../examples/acceptance-base.json),
[acceptance.json](../examples/acceptance.json), and
[outcomes/T1a.json](../examples/outcomes/T1a.json).
