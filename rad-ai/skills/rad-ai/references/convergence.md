# Convergence, Verification and Anti-Escalation

Use this playbook on `significant` and `critical` outcomes, multi-round returns,
and hot-path or protocol-heavy work. Simple `local` fixes do not need it.

## Pre-R1 invariant and failure table

Before writing production code on a `significant` or `critical` outcome that
touches a state machine, authorization boundary, queue, persistence schema or
external protocol, add a short inline table to the contract:

| State / input | Failure, race or boundary | Expected fail-closed behavior | Banned anti-pattern | Discriminating probe |
| --- | --- | --- | --- | --- |
| `<state/input>` | `<malformed, overflow, stale, crash>` | `<exact reject / rollback / unchanged state>` | `<silent fallback, shadow queue, magic cap>` | `<real-surface command + mutation check>` |

- **Cohesive outcome budget:** limit one outcome to 1–2 tightly coupled
  mechanisms (soft trigger: ~400–600 non-test lines or multiple independent
  state machines). Keep future-stage entities and abstractions out of the
  current vertical slice.
- **Early protocol experiment:** when an outcome depends on an external wire
  protocol, database semantics, parser grammar or hot-path library behavior, run
  a short live experiment ([experiments](experiments.md)) before finalizing the
  design.
- **R1 split signal:** if `R1` reproduces 8 or more independent blocking
  defects, treat that as a contract-sizing or design signal — split or redesign
  instead of running a blind `R2`.

## Coordinator contract and return synthesis

- **Source-verified contracts:** verify every constant name, state name,
  function signature, field name, limit, file path and test assertion against
  the actual repository before dispatching work. Never state code facts from
  memory.
- **Pre-dispatch contradiction check:** before issuing `R2+` instructions,
  verify that new directives do not contradict existing tests or accepted
  contracts.
- **Return synthesis:** when `RETURN` contains more than 3 blocking defects or
  multiple findings on one shared state structure, synthesize them into 1–3
  structural root causes while preserving every original finding ID. Never
  forward a flat list of 10–18 symptoms for ad-hoc patching.
- **No lifecycle loopholes:**
  - Never downgrade a `blocking` finding into a `correction` or self-close a
    `significant`/`critical` fix without independent verification.
  - After `RETURN R2`, never create a mechanical micro-successor (`-b`, `-c`)
    that merely copies the same 1–2 open defects without changing the mechanism
    or splitting scope. If only one localized defect remains with an obvious
    deterministic check, run one targeted final `R3` pass scoped strictly to
    that defect instead of opening a redundant successor contract.

## Pre-submission self-attack and root repair

Before submitting a `significant` or `critical` candidate to `R1`:

- **Three engineering invariants:**
  1. **Fail-closed and allowlists by default:** reject malformed, unknown,
     overflowing or missing-dependency inputs explicitly. Forbid silent
     fallbacks (`ON CONFLICT DO NOTHING` on mandatory invariants, quiet `exit 0`
     or `Ok` on invalid input, silent drop on overflow).
  2. **Single source of truth in code:** avoid shadow projections, duplicated
     queues or cached promises requiring manual synchronization with canonical
     state; if a projection is strictly necessary, name its invalidation and
     fencing rule explicitly.
  3. **Compact orthogonal modularity:** separate pure domain/transition logic
     from I/O and transport adapters.
- **Self-attack before `R1`:** exercise the real consumer surface (never replace
  the transport or storage layer with a self-confirming mock) and run at least
  one controlled guard inversion or fault mutation per `critical` invariant,
  observing the check fail before trusting its pass.
- **Root-class repair on `R2+`:** list every entry and exit transition belonging
  to the reported defect class and fix the underlying state/transition model
  rather than patching only the reviewer's specific example or adding ad-hoc
  thresholds.
- **Escalate contradictory contracts:** if a coordinator contract or return
  directive contradicts real code, schemas or existing tests, stop and return
  the exact contradiction to the coordinator instead of silently coding around
  a broken directive.

## R1 clustering and R2+ delta admission gate

- **R1 thoroughness and clustering:** treat author tests as claims to audit, not
  proof. Prefer independent executable oracles, replay fixtures and destructive
  probes. On `critical` outcomes, verify test mutation sensitivity. Group
  multiple symptom reproductions of the same structural bug under **one** root
  `blocking` ID (`root_cause` + `reproductions`) instead of inflating finding
  counts.
- **R2+ delta admission gate:**
  - **No ID drift:** never reuse a previously opened or closed `blocking` ID for
    a newly invented scenario; keep `requirement` and `reproduction` immutable.
  - **No procedural returns:** formatting, lint style, test refactoring or
    wording polish are `correction` items with a deterministic check, never
    `RETURN`.
  - **Three valid `origin` classes for new `blocking` defects on `R2+`:**
    1. `prior_incomplete` (must reference earlier `parent_id`): the fix closed
       one case but left another branch of that same defect class broken.
    2. `delta_regression`: introduced by the code changed since the prior round.
    3. `r1_missed_critical`: an unambiguous contract violation or critical harm
       (data loss, money, auth/permissions, security) missed in `R1`.
  - Any newly invented exotic counterexample or extra hardening outside the
    delta belongs strictly in `note`, never blocking `ACCEPT`.

## Decorrelated review, arbitration and optimization passes

- **Decorrelated verification:** where multiple models or independent contexts
  exist, prefer a reviewer from a different session/model family than the
  implementer, or back review with an independent executable oracle so shared
  assumptions do not go unnoticed.
- **Secondary-reviewer arbitration:** treat findings from an auxiliary or less
  strict reviewer as hypotheses until confirmed by deterministic reproduction on
  the exact candidate revision. Unverified guesses never become `blocking`.
- **Measured optimization pass:** keep initial vertical slices clean and
  correct; run hot-path performance tuning or code-shrinking as a dedicated
  outcome with baseline metrics, target threshold, locked invariants and
  before/after proof.
