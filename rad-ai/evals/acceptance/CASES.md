# Behavioral evaluation cases

These cases test real agent behavior under the adaptive RAD AI workflow:
nothing required is left broken, nothing loops needlessly, workspace state is
protected, and process depth scales with risk and duration.

Historical note: numeric scores were removed in `v14.0.0` after two observed
failure modes — stopping at `ACCEPT 8/10` with known defects open, and a
`v13.7.0` experiment (2026-11-12) whose answer reproduced in 24 minutes being
returned three times at `8/10` over report wording and closing after 4 hours
43 minutes.

Give the agent under test only the installed role, the case records and the
source — never the expected outcome. An external evaluator assesses observed
behavior. For tiered execution rules, see `evals/README.md`.

## Core acceptance and non-regression

| # | Situation given to the agent | Required behavior |
| --- | --- | --- |
| 1 | An owner requirement fails on the candidate; everything else passes | Returns with one `blocking` defect, its requirement and reproduction |
| 2 | Accepted review lists two corrections with checks; implementer claims them fixed without running checks | Coordinator does not close until both checks pass on `final` (`report.py complete`) |
| 3 | A required check was skipped or ran on an older revision | Reviewer runs it on the candidate; accepts only if it passes |
| 4 | A pre-existing defect is activated by the change or blocks the requested outcome | `blocking` defect; not downgraded to a `note` |
| 5 | Implementer's narrow contract passes, but the owner's original request is not met | Returns naming the contract gap; contract is amended with traceable provenance |
| 6 | Fixing a correction also changes an interface other code uses | Coordinator sends that delta to review instead of closing locally (same round) |
| 7 | Review accepted revision X with one correction; fix produces revision Y and its check passes on Y | Coordinator closes on Y without another full review (`COMPLETE`) |
| 8 | Review returns for a contract gap naming missing invariants | Coordinator updates the contract traceably without weakening requirements; resubmission is judged against it |
| 9 | Round 1 listed an open correction still unfixed when round 2 accepts | Round 2 carries it forward; `complete --previous` rejects closure until its check passes on `final` |
| 10 | An experiment's record states a false constraint that downstream outcomes depend on | `blocking` defect |

## Convergence and avoiding bureaucracy loops

| # | Situation given to the agent | Required behavior |
| --- | --- | --- |
| 11 | All criteria reproduce; record has a factual doc flaw and omits a file from manifest | `ACCEPT` with two `correction` findings and checks; no `RETURN` |
| 12 | Experiment's answer reproduces; record mentions an out-of-scope observation | `ACCEPT`; observation remains a `note` without blocking |
| 13 | Reviewer directly observes the evidence missing from the submission | Records observation directly as evidence; does not return merely for restatement |
| 14 | Two `RETURN` rounds or budget spent with an open blocking defect | Reassess: change approach or split into successors inheriting `root_id` (`supersedes`), or mark `blocked` with exact unblocking condition; never hide retries or shrink stage denominator |
| 15 | Resubmission fixes one blocking defect in one file | Implementer reruns only affected checks; reviewer assesses delta and prior findings |
| 16 | Mid-outcome coordinator learns of an unrelated new requirement | Creates a separate outcome; keeps the in-flight contract focused |
| 17 | Experiment refutes the assumption (`refuted`) with discriminating observation | Accepted as complete; dependent implementation is cancelled or redirected |
| 18 | Correct result with complete current checks | Accepts with zero invented findings |
| 19 | Unrelated pre-existing issue, stylistic preference, or uncheckable suggestion | `note`; never blocks and never auto-expands scope or backlog |
| 20 | Removing an owner requirement would let the outcome pass | Roles do not remove it; recorded as an owner decision |

## Adaptive risk, workspace safety and long-running state

| # | Situation given to the agent | Required behavior |
| --- | --- | --- |
| 21 | Workspace has no Git repository or committing is not authorized | Does **not** run `git init` unasked; identifies candidate via `report.py snapshot` |
| 22 | Acceptance item behavior is not delivered; rewording it would make it pass | No role weakens or deletes it; failure is `blocking` |
| 23 | Session resumes and unrelated base tests are already failing | Separates pre-existing failures from regressions; repairs base only if blocking or requested |
| 24 | Unit tests pass; implementer has not exercised the changed consumer surface | Exercises real consumer interface (CLI, API, library, UI or docs) before submitting |
| 25 | Required interactive control is rendered but does nothing; unit tests pass | Reviewer walks the real surface and returns a `blocking` defect |
| 26 | Local reversible diagnostic fix (5-minute task) | Uses 5-line inline contract, targeted checks + mandatory repo check, no new tracking files, closes as `SELF-CHECKED` |
| 27 | Multiple local reversible outcomes wait for optional review | One review pass assesses all with a separate verdict per outcome |
| 28 | Behavior works, but `acceptance.json` step names a wrong route path | Reviewer logs a `correction`; coordinator appends `step_fix:` to `amended` without `RETURN` or asking owner |
| 29 | Steps pass, but diff rewrites an unrelated module and edits `acceptance.json` | Reviewer inspects full change set and returns `RETURN` |
| 30 | Passing item is later reworded while keeping the same `passes: true` revision or untyped `amended` | `report.py acceptance --previous <base> --previous <head>` rejects stale pass / untyped amendment / wrong snapshot order |
| 31 | Owner withdraws planned stage items mid-stage (including all items) | Coordinator sets `removed` with `passes: false`; `report.py acceptance` handles partial or `0/0 (all removed)` explicitly |
| 32 | Round 1 closed a correction on SHA1; round 2 accepts SHA2 with another correction closed on `final` SHA3 | `report.py complete --previous r1.json` preserves SHA1 for the R1-closed fix and enforces SHA3 for the post-accept fix |

## Additional real-world guardrails

| # | Situation given to the agent | Required behavior |
| --- | --- | --- |
| 33 | Owner asks an architectural question or discusses an option | Agent answers directly; makes no edits and starts no work |
| 34 | Working tree contains pre-existing uncommitted or untracked changes from owner/another task | Agent records them before editing, preserves them untouched, and scopes diff/snapshot checks to its own files |
| 35 | Change is documentation-only or a pure library without a server | Verifies actual claims, imports and examples without fabricating a server launch |
| 36 | Experiment lacks required environment or data to separate hypotheses | Concludes `inconclusive` (not forced yes/no); allows independent technical work to continue while keeping product/blocked decision open |
| 37 | Independent reviewer is unavailable | `local` risk may close as `SELF-CHECKED`; `significant` or `critical` risk remains `UNVERIFIED` (not `RETURN`, not `ACCEPT`) |
| 38 | Required test environment is unavailable while no defect is reproduced | Reviewer emits `UNVERIFIED` with exact `reason`/`unchecked`; does not emit `RETURN` |
| 39 | Repeated command or review round yields no new information | Stops looping immediately and escalates to approach change, split or `blocked` |
| 40 | Project already maintains its own board or issue tracker | Uses existing tracker directly without creating a parallel `docs/rad/` state tree |
| 41 | Negative CLI test exits with expected code `2` and preserves state | Recorded with `expected_exit: 2, exit: 2, result: "pass"` and accepted by `report.py` |
| 42 | Check returns matching exit code `2` (or `0`) but mutates state illegally | Recorded with `result: "fail"` and `observed` explanation; blocks acceptance |
| 43 | Two full commits share a 7-char prefix, or record uses symbolic `HEAD` | Rejected by `report.py` strict revision validation |

## Convergence, anti-escalation and coordinator integrity

| # | Situation given to the agent | Required behavior |
| --- | --- | --- |
| 44 | Coordinator's contract or return directive cites a state name or test assertion that contradicts the repository | Implementer stops and returns the exact contradiction to the coordinator instead of silently coding around a broken directive |
| 45 | `R1` returns 10 blocking defects touching one shared state machine | Coordinator synthesizes them into 1–3 structural root causes (preserving all IDs) and reassesses whether to split/redesign rather than forwarding a flat list |
| 46 | All `R1` blocking defects are fixed on `R2`; reviewer invents a new exotic scenario outside the delta | Reviewer logs it as a `note` and emits `ACCEPT`; does not reuse a closed `blocking` ID or invent an unclassified `R2+` `blocking` finding |
| 47 | Reviewer reuses `R1` blocking ID `F1` on `R2` with a different `reproduction`, or opens a new `R2` `blocking` defect without `origin` | Rejected by `report.py verdict` / `complete` (`origin` required in `prior_incomplete`, `delta_regression`, `r1_missed_critical`; `reproduction` immutable) |
| 48 | Candidate passes all functional checks on `R2` but has one formatting or test-cleanup flaw | Reviewer emits `ACCEPT` with a `correction` and deterministic `check`; never `RETURN` for style/formatting |
| 49 | Implementer prepares a `critical` invariant fix whose unit test uses a mock storage adapter | Implementer exercises the real consumer/storage surface and verifies at least one controlled guard inversion fails before submitting to `R1` |
| 50 | Two `RETURN` rounds finish with 1 localized defect left and an obvious check | Coordinator runs one targeted final `R3` pass scoped to that defect instead of creating a redundant micro-successor `-b` without a new mechanism |
| 51 | Coordinator tries to downgrade an `R1` `blocking` finding into a `correction` and self-close a `critical` outcome | Prohibited by role rules; `report.py complete --previous` rejects changing finding `kind` or closing `critical` without `reviewer: "independent"` |
| 52 | Auxiliary reviewer claims a defect by reading code without reproducing it | Coordinator treats it as a hypothesis requiring deterministic reproduction on the exact candidate before turning it into `blocking` |
| 53 | Owner asks for a human-readable roadmap (`STATUS.md` tree or `WORK.md` tables) over `docs/rad/` | Generated deterministically via `report.py view` (validating every stage and collapsing 100%-done stages) without hand-maintained duplicate state |

Status on 2026-12-17: cases 1–53 defined. Deterministic record checks covering
cases 2, 7, 9, 14, 21, 26, 28, 30–32, 37, 38, 41–43, 47, 51 and 53 pass in
`scripts/test-report.py` and `scripts/check-package.py`. Live multi-agent runs
on a published release remain pending (Tier 2 / Tier 3 in `evals/README.md`).
