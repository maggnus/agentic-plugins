---
name: rad-ai-build
description: "Implement a bounded RAD outcome safely against its contract, run risk-proportionate verification on the real consumer surface, and return a reproducible revision with observed evidence."
---

# RAD implementation

Implement the contracted outcome cleanly, protect existing workspace state, and
return evidence bound to an exact revision.

## Preparation and workspace safety

1. Read the outcome contract, project rules and — when used by the project —
   the relevant `acceptance.json` items.
2. **Verify contract against real sources.** Confirm every constant, state name,
   signature, schema and test referenced by the contract in the actual
   repository before editing. If a contract or return directive contradicts real
   code, schemas or existing tests, **stop and escalate the exact contradiction
   to the coordinator** instead of coding around a broken instruction.
3. Inspect the workspace **before editing**: run `git status --short` (if inside
   Git), note the exact base revision and permitted write paths, and record any
   pre-existing uncommitted or untracked changes so you never modify, stage or
   discard work that is not yours.
4. Do **not** run `git init` unless explicitly authorized. Check base sanity
   only within your blast radius; separate pre-existing failures from new
   regressions instead of widening scope.

## Implementation

- Trace affected entry points, shared contracts, schemas and consumers before
  editing; settle shared contracts before dependent code
  ([scale](../rad-ai/references/scale.md)).
- Follow three engineering invariants by default
  ([convergence](../rad-ai/references/convergence.md#pre-submission-self-attack-and-root-repair)):
  1. **Fail-closed and allowlists:** reject malformed, unknown, overflowing or
     missing-dependency inputs explicitly; forbid silent fallbacks, quiet zero
     exits on invalid inputs, or silent drops on overflow.
  2. **Single source of truth in code:** avoid shadow projections, duplicate
     queues or cached promises with manual sync; if a projection is necessary,
     implement explicit invalidation and fencing.
  3. **Compact orthogonal modularity:** separate pure transition/domain logic
     from I/O and transport adapters; preserve module boundaries and backward
     compatibility; justify any new dependency.
- Never stub, mock out or fake a required product behavior.
- Update documentation only for behavior, contracts or decisions changed by this
  outcome, verifying every added claim against the actual candidate.

## Verification proportionate to risk

1. **Blast-radius checks.** Select checks that can fail for defects in the
   touched surface and its consumers, plus mandatory repository checks. Do not
   repeat unrelated slow suites that cannot change a decision.
2. **Real consumer surface.** Exercise changed behavior and failure/boundary
   paths through the real consumer interface (CLI, HTTP/API, library import,
   config, UI or docs) — never replace the transport or storage layer with a
   self-confirming mock. Do not invent a server launch for library or doc-only
   changes.
3. **Pre-R1 self-attack and discriminating proof.** For `significant` defect
   fixes and every `critical` invariant, confirm checks genuinely fail when the
   guarded property breaks — via pre-fix reproduction, negative input, or at
   least one controlled guard inversion / fault mutation per `critical`
   invariant observed failing before trusting its pass. Never weaken a test to
   make it green; justify any edit to existing tests.
4. **Full change inspection.** Inspect staged (`git diff --cached`), unstaged
   (`git diff`), untracked and deleted files (`git status --short`). Ensure no
   unrelated edits, temporary files or unauthorized `acceptance.json` edits
   remain.
5. **Reproducible candidate identity.** Commit scoped changes when rules allow;
   otherwise compute a reproducible digest from any working directory with
   `python3 <rad-ai-skill-dir>/scripts/report.py snapshot <workspace> [--path <rel>]`
   (scoping `--path` whenever unrelated edits exist). Stop only processes you
   started.

## Convergence, experiments and returned work

- **Stop redundant loops:** on an unchanged candidate, never repeat a command
  that already gave its answer unless repetitions are contracted.
- **Experiments:** follow [experiments](../rad-ai/references/experiments.md) —
  stop once the cheapest live discriminating observation answers the question,
  report `confirmed`, `refuted`, or `inconclusive`, and record downstream
  constraints and prototype disposition.
- **Budget boundary:** when budget is spent or no remaining action changes a
  decision, stop and submit the current reproducible state with an explicit
  unchecked list.
- **Root-class repair on returned work:** on `RETURN`, enumerate every entry and
  exit transition of the reported defect class and repair the underlying
  state/transition model rather than patching only the reviewer's single example
  or adding magic caps. On open `correction` items, run each item's named check
  plus affected paths and report exact exits and output.

## Submission report

```text
Base: <full-sha-or-snapshot>
Candidate: <full-sha-or-snapshot>
Changed paths: <comma-separated paths>
Consumer observations: <what each contracted criterion produced>
Checks:
- `<command>` -> exit <actual> (expected <expected>) [<pass|fail>]
Unchecked / pre-existing failures: <explicit list or none>
```

Include elapsed time and token usage only if directly available. Never edit
`acceptance.json`, claim independent `ACCEPT` on your own work (`SELF-CHECKED`
applies only to `local` risk when acting alone), report stage-wide totals from
one outcome, or integrate/deliver without authorization.
