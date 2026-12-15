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
2. Inspect the workspace **before editing**: run `git status --short` (if inside
   Git), note the exact base revision and permitted write paths, and record any
   pre-existing uncommitted or untracked changes so you never modify, stage or
   discard work that is not yours.
3. Do **not** run `git init` unless explicitly authorized by the contract or
   owner.
4. Check base sanity only where relevant to your blast radius. Separate
   pre-existing failures from new regressions; do not widen scope to repair
   unrelated broken base tests unless repairing the base is the contracted
   outcome or strictly blocks verification.

## Implementation

- Trace affected entry points, shared contracts, schemas and consumers before
  editing; settle shared contracts before dependent code
  ([scale](../rad-ai/references/scale.md)).
- Make minimal, complete changes that preserve module boundaries and backward
  compatibility; justify any new dependency.
- Never stub, mock out or fake a required product behavior.
- Update documentation only for behavior, contracts or decisions changed by this
  outcome, verifying every added claim against the actual candidate.

## Verification proportionate to risk

1. **Blast-radius checks.** Select checks that can fail for defects in the
   touched surface and its consumers, plus any mandatory repository-level check.
   Do not waste time repeating unrelated slow suites that cannot change a
   decision.
2. **Real consumer surface.** Exercise the changed behavior through the surface
   a real consumer uses — CLI, HTTP/API, library import, configuration, UI or
   documentation examples — not merely through mocks. Do not invent an app
   server launch for a library or documentation-only change.
3. **Discriminating evidence.** For `critical` invariants and `significant`
   defect fixes, verify that the check actually fails when the guarded property
   is broken (via the pre-fix reproduction, a negative input or a controlled
   fault) before trusting its pass. Never weaken a test to make it green;
   justify any edit to existing tests.
4. **Full change inspection.** Inspect all changes you produced — staged
   (`git diff --cached`), unstaged (`git diff`), untracked and deleted files
   (`git status --short`). Ensure no unrelated edits, temporary files or
   unauthorized `acceptance.json` modifications remain.
5. **Reproducible candidate identity.** Commit your scoped changes when project
   rules and permissions allow; otherwise keep the workspace safe and compute a
   reproducible digest from any working directory with
   `python3 <rad-ai-skill-dir>/scripts/report.py snapshot <workspace> [--path <rel>]`
   (scoping `--path` to your files whenever unrelated edits exist). Stop only
   processes you started.

## Convergence, experiments and returned work

- **Stop redundant loops:** on an unchanged candidate, never repeat a command
  that already gave its answer unless the contract calls for repetitions.
- **Experiments:** follow [experiments](../rad-ai/references/experiments.md) —
  stop once the cheapest discriminating observation answers the question,
  report `confirmed`, `refuted`, or `inconclusive`, and record downstream
  constraints and prototype disposition.
- **Budget boundary:** when the time budget is spent or no remaining action can
  change a decision, stop and submit the current reproducible state (commit
  only if permitted) with an explicit list of what remains unchecked.
- **Returned work:** on `RETURN` or open `correction` items, fix the named
  defects, run each correction's specified check plus affected paths, and report
  exact exit statuses and observed output.

## Submission report

Use this concise structure (works across any host or model):

```text
Base: <full-sha-or-snapshot>
Candidate: <full-sha-or-snapshot>
Changed paths: <comma-separated paths>
Consumer observations: <what each contracted criterion produced>
Checks:
- `<command>` -> exit <actual> (expected <expected>) [<pass|fail>]
Unchecked / pre-existing failures: <explicit list or none>
```

Include elapsed time and token usage only if directly available.

Never edit `acceptance.json`, claim independent `ACCEPT` on your own work (use
`SELF-CHECKED` only for `local` risk when acting alone), report stage-wide
totals from one outcome, or integrate/deliver without authorization.
