# Discriminating Experiments

Experiments are the core mechanism that makes RAD faster than building blind:
surface a wrong assumption before dependent code pays for it.

## When to run an experiment

Run an experiment **only** when its outcome will change the next decision —
whether to build, which architecture to choose, or which constraint downstream
outcomes must obey.

Skip experimentation when:
- existing documentation, benchmarks or repository evidence already answers the
  question;
- the change is a clear local fix with low rework cost if adjusted later;
- no decision would change regardless of the result.

## Experiment contract

Keep the contract short and decision-oriented:

```text
Question: <one concrete product or technical question>
Decision affected: <what changes depending on the answer>
Cheapest discriminating observation: <minimal check, probe or spike that separates outcomes>
Success / failure condition: <what confirms vs refutes the assumption>
Budget: <time or step ceiling>
Observed result: <measurements, commands, outputs>
Decision and downstream constraints: <what work is enabled, cancelled or constrained>
Prototype disposition: <discard | keep as isolated reference | promote via full acceptance>
```

See concrete examples in [experiment.md](../examples/experiment.md).

## Three valid outcomes

Every experiment ends in exactly one of three states:

1. **`confirmed`** — the assumption held under the tested conditions. Record the
   tested bounds and constraints that later outcomes must preserve.
2. **`refuted`** — the assumption failed. This is a full, successful
   experimental outcome: cancel or redirect dependent work instead of building
   on a broken premise.
3. **`inconclusive`** — required data or environment conditions were
   unavailable, or observations did not separate the hypotheses within budget.
   Never fabricate a `confirmed` or `refuted` answer from missing evidence;
   state what observation would resolve it and what decision is blocked or
   deferred.

## Execution and stopping rules

- **Reuse existing evidence first.** Check logs, existing tests, specs and
  installed dependencies before writing throwaway code.
- **Stop as soon as the decision is settled.** Do not polish prototype code,
  refactor throwaway scripts or keep collecting redundant measurements once the
  question is answered.
- **Allow one targeted follow-up inside budget.** If the initial probe exposes
  an unexpected failure mode that directly affects the decision, run one
  focused follow-up within the remaining budget rather than blindly following a
  stale script.
- **Separate technical feasibility from user usefulness.** An agent can test
  latency, API behavior, schema compatibility or parser correctness; an agent's
  agreement is never representative user feedback. When representative user
  feedback is unavailable, independent technical work may proceed while the
  product-usefulness assumption remains explicitly open.
- **Explicit prototype disposition.** A prototype never slips silently into
  production. Either delete it, isolate it as a non-production reference, or
  pass it through full risk-proportionate acceptance before integration.
- **Reviewing an experiment.** Review reproduces the key observation once and
  checks whether the conclusion and downstream constraints hold. Do not grade
  prototype style or prose polish; a false statement blocks only if it alters
  the conclusion or a constraint that later outcomes depend on.
