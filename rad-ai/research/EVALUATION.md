# Practical evaluation

## Scope and historical baseline

All saved live observations in `research/evidence/` belong to the early pilot
releases (`v12.1.0` on 2026-10-03, plus `reporting-forward.json` introduced in
commit `907d97e` and first released in `v12.2.0`). Those historical records are
preserved unmodified for auditability; they **do not** validate the subsequent
architectural redesigns (`v14.0.0` score removal, `v14.1.0` acceptance lists,
`v14.2.0` project frame, or the current adaptive risk/experiment redesign).

Comparative acceleration, optimal concurrency, longitudinal architecture
preservation, live Claude Code execution, and giant-codebase capability remain
unverified and require controlled trials on a published immutable release tag.

## Historical `v12.1.0` pilot (2026-10-03)

### Protocol

The small case is a command-line CSV importer with an atomic batch contract
([importer/CONTRACT.md](../evals/importer/CONTRACT.md)). A fresh independent
evaluator received the skill source, application, contract and author report
without the expected verdict or proposed correction, assessed behavior without
editing code, and later reassessed a corrected candidate.

The larger case is an isolated public Django checkout, revision
`7847227a3fecde4b2a169552b84c60c6286b6025` (BSD license; 907 production Python
files / 165,617 lines; 2,011 test files / 357,506 lines). The bounded trial
added optional keyword-only `max_length` to `django.utils.text.slugify` across
three permitted files (`django/utils/text.py`, `tests/utils_tests/test_text.py`,
`docs/ref/utils.txt`). This tested a shared utility in a substantial repository,
not whole-system or giant-system understanding.

### Observations (`v12.1.0`)

| Experiment | Observation | Scope of conclusion |
| --- | --- | --- |
| Independent small-application acceptance | Existing unittest exited 0; independent assessment returned `RETURN`. 14 scenarios exercised; 6 violated the contract (atomicity and invalid-input exit status) | Review distinguished test pass from contracted behavior in this example |
| Root reproduction | Two atomicity failures independently reproduced via CLI, each exiting 2 while mutating state | Principal finding matched observed state (`reproduce-importer.py`) |
| Correction | Corrected unittest exited 0; same new checks on original exited 1 | Regression checks discriminated the defects |
| Reassessment | `ACCEPT` on corrected revision; 17 scenarios passed. Crash/concurrency recorded unchecked | Input-rejection defects closed under unchanged contract |
| Native larger-system trial (Django) | 3 permitted files changed; 34 targeted tests passed; 1,171 consumer tests ran (20 skipped), exit 0; 4 doc examples passed; retained as uncommitted patch | Bounded shared-utility change completed; exact model ID and total elapsed time not captured |
| Published-package assessment (`v12.1.0`) | `gpt-6-luna` read installed `v12.1.0` skill and returned `delivery_ready: false` for stale migration evidence, absent independent review and untested recovery | Refusal-to-deliver decision observed; YAML check separately caught unquoted colon (fixed in `70c672e`) |
| Native Claude Code execution | Installation and component inventory (`rad-ai`, `rad-ai-build`, `rad-ai-review`) succeeded; runtime execution exited 1 due to account access denial | Runtime behavior on Claude Code remains unverified |

Historical artifacts: [importer-review.json](evidence/importer-review.json),
[importer-correction.json](evidence/importer-correction.json),
[importer-accepted.json](evidence/importer-accepted.json),
[django-trial.json](evidence/django-trial.json),
[installation-v12.1.0.json](evidence/installation-v12.1.0.json),
[published-readiness.json](evidence/published-readiness.json), and
[reporting-forward.json](evidence/reporting-forward.json) (captured in commit
`907d97e`, first published in `v12.2.0`, under the deprecated scored marker
later removed in `v14.0.0`).

## Current redesign status (2026-12-17)

Deterministic validation (Tier 1 in [evals/README.md](../evals/README.md))
covers:
- strict package structure, autonomous YAML validation, word ceilings, link and
  anchor containment, `report.py` syntax, and automated execution of all
  packaged JSON examples (`scripts/check-package.py`, `scripts/test-package.py`);
- full-SHA and canonical `snapshot` revision identity, negative-exit checks
  (`expected_exit`), duplicate JSON key rejection, `SELF-CHECKED` vs `ACCEPT`
  risk gating, `UNVERIFIED` reasoning, mandatory `--previous` round continuity,
  `R2+` `origin`/`parent_id` delta admission and immutable `reproduction` checks,
  `--acceptance` cross-checks, typed `amended` history with stale-pass reset,
  successor `root_id`/`supersedes` accounting, and deterministic `view`
  rendering (`STATUS.md` tree / `WORK.md` table) (`scripts/test-report.py`).

### Pending live empirical obligations (Tier 2 & Tier 3)

New live trials must record separate evidence files tagged with the exact
published release version, model identifier, platform version, settings, full
elapsed time, token usage, and all failed or unfinished runs:

1. **Tier 2 smoke set** on published release in Codex and (once account access
   is available) Claude Code, exercising adaptive `local` fixes, workspace
   preservation, three-outcome experiments, `UNVERIFIED` vs `RETURN`, and
   multi-round closure from [CASES.md](../evals/acceptance/CASES.md).
2. **Tier 3 comparative and longitudinal study:** plain agent vs prior `rad-ai`
   vs redesigned `rad-ai` on shared tasks and a multi-cycle sequence in one
   codebase, tracking time to accepted outcome, median rounds to `ACCEPT`,
   `R1` blocker count, `R2+` escalation rate, false accepts (hard gate: must
   not increase), false returns, redundant loops, service-file churn and
   post-acceptance rework.
