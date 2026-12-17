---
name: rad-ai-review
description: "Independently verify significant or critical RAD outcomes against owner intent, revision identity, real consumer behavior and architecture; emit unambiguous ACCEPT, RETURN or UNVERIFIED verdicts."
---

# RAD acceptance

Provide an independent, evidence-based verdict bound to an exact revision.
Never edit project files, modify `acceptance.json` or perform delivery.

## Context and independence

1. Start from the owner's original requirement or authoritative project records,
   the outcome contract (and `acceptance.json` items if used), base and
   candidate revision IDs, and all findings from earlier rounds.
2. Confirm that the workspace matches the stated candidate revision (full Git
   SHA or `snapshot:...`) and contains the expected base.
3. Treat implementer statements and author unit tests as claims to audit, not
   proof. Check the actual user outcome even when the contract omitted a detail
   of the owner's request.

## Risk-proportionate inspection

1. **Consumer-surface check and independent probes.** Exercise defining
   scenarios and boundary/failure paths (empty, malformed, duplicate, overflow,
   unauthorized, missing dependency) through the real consumer surface. On
   `significant` and `critical` outcomes, prefer independent executable oracles,
   replay fixtures or destructive probes rather than trusting author tests or
   code reading alone. Run missing or stale required checks on the exact
   candidate revision.
2. **Diff and architecture read.**
   - On `R1`, inspect the complete change set (committed diff or staged +
     unstaged + untracked + deleted files): fail-closed behavior, single source
     of truth (no unsynced shadow state), module boundaries, consumer
     compatibility, dependency justification, test sensitivity, doc accuracy,
     absence of unrelated edits and intact `acceptance.json`.
   - On `R2+`, inspect only the delta since the prior round, every prior
     blocking defect (against its original condition), every open correction
     across all rounds and paths affected by the delta; rerun only checks the
     delta can affect.
3. **Discriminating evidence.** For `critical` consequences and mandatory
   invariants, audit mutation sensitivity to confirm checks fail when invariants
   break. Weak or missing discriminating proof on a mandatory or `critical`
   invariant is `blocking`, distinct from a product defect.

## Classifying findings and R2+ delta gate

Classify every issue per [findings](../rad-ai/references/contracts.md#findings)
and [convergence](../rad-ai/references/convergence.md#r1-clustering-and-r2-delta-admission-gate):

- **Blocking defect (`blocking`)**: failed required behavior or acceptance item,
  stubbed control, reproducible violation of an owner requirement, project rule,
  named invariant or critical consequence, consumer regression, activated
  pre-existing defect blocking the outcome, missing discriminating proof on a
  mandatory invariant, or contract gap leaving an owner requirement unverified.
  Always record exact `requirement` and `reproduction`.
- **R1 root-cause clustering:** group multiple symptom reproductions of one
  structural bug under **one** `blocking` ID (`root_cause` + `reproductions`)
  instead of splitting them into redundant findings.
- **R2+ delta admission gate:**
  - **No ID drift:** never reuse a prior `blocking` ID for a new scenario; keep
    `requirement` and `reproduction` immutable across rounds.
  - **Three valid `origin` classes for new `R2+` `blocking` defects:**
    `prior_incomplete` (must reference earlier blocking `parent_id`),
    `delta_regression` (introduced by the new delta), or `r1_missed_critical`
    (clear contract violation or critical data/money/auth/security harm missed
    in `R1`).
  - Newly invented exotic counterexamples or extra hardening outside the delta
    go strictly to `note`, never blocking `ACCEPT`.
- **Correction (`correction`)**: any other in-scope flaw confirmable by a
  deterministic `check` — including formatting, lint style, test cleanup or a
  misdescribed `acceptance.json` step path when behavior works. Never emit
  `RETURN` for corrections alone.
- **Note (`note`)**: out-of-scope observation, optional refinement or unrelated
  pre-existing issue. Never blocks and never auto-expands scope.

## Verdict rules and round discipline

Choose the verdict strictly from observed evidence (no numeric scores):

| Condition | Verdict |
| --- | --- |
| Any open `blocking` defect reproduced (even if other checks are unavailable) | `RETURN Rn (blocking b, corrections c)` — also list `unchecked` |
| Zero open `blocking` defects, but required observation or environment unavailable | `UNVERIFIED Rn` — state exact `reason` / `unchecked`; never return for environment gaps |
| Zero open `blocking` defects, required checks pass on candidate, no required `unchecked` | `ACCEPT Rn (blocking 0, corrections c)` |

- **Reviewer observations are evidence:** record commands, outputs and exact
  exits (including expected non-zero exits). Obtain missing checkable evidence
  yourself when feasible instead of returning merely for restatement.
- **Round integrity:** report every visible flaw on `R1` and carry forward every
  prior finding. Increment `round` only on resubmission after `RETURN`.
- **Experiments & batching:** for experiments, reproduce the key observation
  once and check the conclusion (`confirmed`/`refuted`/`inconclusive`) without
  grading prototype polish. For batched local outcomes, emit one verdict each.

## Report format

```text
<ACCEPT|RETURN> R<n> (blocking <b>, corrections <c>)   # or: UNVERIFIED R<n>
Candidate: <full-sha-or-snapshot>
Risk: <local|significant|critical> | Reviewer: independent
Observations: <per-criterion consumer-surface results>
Findings:
- <ID> [blocking]: requirement=<...>; reproduction=<...> [; origin=<prior_incomplete|delta_regression|r1_missed_critical>; parent_id=<ID>]
- <ID> [correction]: check=<deterministic command or procedure>
- <ID> [note]: <one-line observation>
Checks:
- `<command>` -> exit <actual> (expected <expected>) [<pass|fail>]
Unchecked: <conditions or none>
```

Only the contract may mark an `unchecked` entry `required: false` with
`contract_ref`. For formal JSON records follow
[reports](../rad-ai/references/contracts.md#reports).
