# Broad Dependency Surfaces

When a repository exceeds single-session context or an outcome touches shared
modules, schemas, events or external consumers, expand investigation outward
from the scenario instead of reading the repository blindly.

## Scoped investigation

1. **Entry-to-boundary trace:** start from the user or consumer entry point and
   trace direct call paths, module interfaces, configuration flags, data schemas
   and existing checks.
2. **Indirect coupling:** search for dynamic dispatch, reflection, registries,
   background jobs, event subscribers, templates, CLI wrappers and external
   consumers; record unresolved dependencies explicitly in the contract before
   editing.
3. **Bounded implementer context:** keep cross-module tradeoffs at coordination
   level and hand each implementer only the files, contracts, invariants and
   consumer checks relevant to its write zone.

## Stopping criteria and unresolved consumers

Expand only until the next decision is safe — do not read unrelated subsystems
out of habit.

- **When investigation is sufficient to start:**
  - every direct caller and contract boundary touched by the change is mapped;
  - existing tests for affected consumers are identified;
  - no unresolved semantic contract, persistent schema or shared runtime
    resource remains hidden in the write zone.
- **When an unknown or external consumer changes the plan:**
  - *Reversible internal ambiguity* — widen blast-radius checks (integration or
    consumer suite) and record the unchecked boundary in the report.
  - *External, versioned or persistent consumer with unknown contract* — keep
    changes strictly additive/backward-compatible (expand -> migrate/dual-read
    -> contract) or stop before delivery until compatibility is verified. For
    `critical` consequences, an unverified consumer blocks acceptance
    (`UNVERIFIED`).

## Partitioning and ordering

- **Semantic over file isolation:** separate files can share one semantic
  contract, lock, port, queue or table. Land shared contract, protocol and
  schema changes as their own outcome **before** consumer outcomes.
- **Workspace discipline:** run concurrent writers only in isolated Git
  worktrees with disjoint write zones and non-overlapping runtime resources;
  serialize writes in a shared checkout. Cap concurrency by review and
  integration capacity: if review queues or merge conflicts grow, reduce
  parallel outcomes.
- **Mixed-version transitions:** for persistent data, public APIs or rolling
  deployments, state the compatibility window, invariant checks on live or
  fixture data, and an explicit recovery path when code rollback cannot undo
  state changes.

## Cross-cycle architecture health

- Verify local behavior, identified consumers and the integrated revision
  separately; branch-level pass never proves combined compatibility.
- Keep uncontracted refactoring out of feature or fix diffs; open a dedicated
  outcome when coupling or duplication raises change cost, and run hot-path
  tuning as a measured optimization pass
  ([convergence](convergence.md#decorrelated-review-arbitration-and-optimization-passes)).
- Maintain a single source of truth across module boundaries rather than shadow
  caches or mirrored queues without explicit invalidation rules.
- Record measured scope per trial or stage (touched modules, consumer count,
  check runtime); one bounded change validates only the exercised dependency
  surface, never the entire system.
