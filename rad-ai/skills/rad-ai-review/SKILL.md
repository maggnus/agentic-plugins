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
3. Treat implementer statements as claims to verify independently. Check the
   actual user outcome even when the implementer's contract omitted a detail of
   the owner's request.

## Risk-proportionate inspection

1. **Consumer-surface check.** Exercise the defining contracted scenarios and
   edge/failure paths (empty, malformed, duplicate, unauthorized, missing
   dependency) through the real consumer interface (CLI, API, library, UI or
   docs). Run missing or stale required checks on the exact candidate revision.
   For `significant` and `critical` changes, independently confirm key behavior
   rather than trusting unit tests or code reading alone.
2. **Diff and architecture read.**
   - On `R1`, inspect the complete change set (committed diff or staged +
     unstaged + untracked + deleted files): module boundaries, consumer
     compatibility, dependency justification, test sensitivity, accuracy of
     changed docs, absence of unrelated edits and intact `acceptance.json`.
   - On `R2+`, inspect the delta since the prior round, every prior blocking
     defect, every open correction across all rounds and paths affected by the
     delta; rerun only checks the delta can affect.
3. **Discriminating evidence.** For `critical` consequences and required
   invariants, confirm that checks genuinely detect violations. Distinguish a
   product defect from weak test sensitivity: a weak check on a mandatory or
   critical invariant is `blocking`, not a minor note.

## Classifying findings

Classify every issue per [findings](../rad-ai/references/contracts.md#findings):

- **Blocking defect (`blocking`)**: failed required behavior or acceptance item,
  stubbed/decorative control, reproducible violation of an owner requirement,
  project rule, named invariant or critical consequence, consumer regression,
  pre-existing defect activated by the change or blocking the outcome, missing
  discriminating proof for a mandatory invariant, or a contract gap leaving an
  owner requirement unverified. Always record exact `requirement` and
  `reproduction`.
- **Correction (`correction`)**: any other in-scope flaw confirmable by a
  deterministic command or observable procedure (`check`), including a
  misdescribed `acceptance.json` step path where the underlying behavior works.
  Never return an outcome for corrections alone.
- **Note (`note`)**: out-of-scope observation, optional refinement or unrelated
  pre-existing issue. Never investigated further, never blocking, never used to
  expand scope.

## Verdict rules and round discipline

Choose the verdict strictly from observed evidence (no numeric score):

| Condition | Verdict |
| --- | --- |
| Any open `blocking` defect is reproduced (even if other checks are unavailable) | `RETURN Rn (blocking b, corrections c)` — also list `unchecked` |
| Zero open `blocking` defects, but a required observation or environment is unavailable | `UNVERIFIED Rn` — state exact `reason` / `unchecked`; never return for environment gaps |
| Zero open `blocking` defects, all required checks pass on candidate, no required `unchecked` | `ACCEPT Rn (blocking 0, corrections c)` |

- **Reviewer observations are evidence:** record commands, outputs and exit
  codes (including expected non-zero exits for negative cases). Obtain missing
  checkable evidence yourself when feasible instead of returning work merely for
  restatement.
- **Complete pass & round integrity:** report every visible flaw on `R1` and
  preserve every open `correction` from earlier rounds. Increment `round` only
  on resubmission after `RETURN`.
- **Experiments:** reproduce the key observation once and judge whether the
  stated conclusion (`confirmed`, `refuted`, `inconclusive`) and downstream
  constraints hold; do not grade prototype polish.
- **Batching local work:** if asked to review multiple local reversible outcomes
  in one pass, emit a separate verdict per outcome.

## Report format

Begin with the exact verdict header using this structure (works across any host
or model):

```text
<ACCEPT|RETURN> R<n> (blocking <b>, corrections <c>)   # or: UNVERIFIED R<n>
Candidate: <full-sha-or-snapshot>
Risk: <local|significant|critical> | Reviewer: independent
Observations: <per-criterion consumer-surface results>
Findings:
- <ID> [blocking]: requirement=<...>; reproduction=<...>
- <ID> [correction]: check=<deterministic command or procedure>
- <ID> [note]: <one-line observation>
Checks:
- `<command>` -> exit <actual> (expected <expected>) [<pass|fail>]
Unchecked: <conditions or none>
```

Only the contract may mark an `unchecked` entry `required: false` with
`contract_ref`. For formal JSON records follow
[reports](../rad-ai/references/contracts.md#reports).
