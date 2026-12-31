"""Verify calculated reports, strict revisions, round continuity, acceptance integrity, accounting and snapshots."""

from copy import deepcopy
import importlib.util
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest


SCRIPT = Path(__file__).resolve().parents[1] / "skills/rad-ai/scripts/report.py"
spec = importlib.util.spec_from_file_location("rad_report", SCRIPT)
report = importlib.util.module_from_spec(spec)
spec.loader.exec_module(report)


SHA1 = "1111111111111111111111111111111111111111"
SHA2 = "2222222222222222222222222222222222222222"
SHA3 = "3333333333333333333333333333333333333333"
SHA4 = "4444444444444444444444444444444444444444"
SHA_PREFIX_A = "abcdef0111111111111111111111111111111111"
SHA_PREFIX_B = "abcdef0222222222222222222222222222222222"
SNAP1 = f"snapshot:{SHA1}+{'a' * 64}"
SNAP_NOGIT = f"snapshot:nogit+{'b' * 64}"


def snapshot():
    tasks = [{"id": f"T{i}", "state": "done" if i <= 20 else "ready"} for i in range(1, 36)]
    for index, state in ((20, "active"), (21, "active"), (22, "review"), (23, "blocked")):
        tasks[index]["state"] = state
    return {
        "stage": "W5",
        "tasks": tasks,
        "decisions": [
            {"id": "D1", "state": "open", "requires_human": True},
            {"id": "D2", "state": "resolved", "requires_human": True},
            {"id": "D3", "state": "open", "requires_human": False},
        ],
        "percent": 100,
        "total": 999,
    }


def make_check(revision=SHA2, **extra):
    return {"command": "make test", "exit": 0, "result": "pass", "revision": revision, **extra}


def make_accept(commit=SHA2, round=1, risk="significant", reviewer="independent",
                outcome="T1", stage="W5", **extra):
    return {
        "outcome": outcome,
        "stage": stage,
        "verdict": "ACCEPT",
        "round": round,
        "risk": risk,
        "reviewer": reviewer,
        "commit": commit,
        "findings": [],
        "checks": [make_check(commit)],
        **extra,
    }


def make_return(*findings, round=1, outcome="T1", stage="W5", risk="significant", **extra):
    return {
        "outcome": outcome,
        "stage": stage,
        "verdict": "RETURN",
        "round": round,
        "risk": risk,
        "findings": list(findings),
        **extra,
    }


class ReportTests(unittest.TestCase):
    def test_status_is_derived_not_cached(self):
        value = snapshot()
        self.assertEqual(report.status_line(value), "W5 (57%) ✅ 20 📋 11 ▶️ 3 ⛔ 1 🙋 1")
        value["tasks"][20]["state"] = "done"
        value["decisions"][0]["state"] = "resolved"
        self.assertEqual(report.status_line(value), "W5 (60%) ✅ 21 📋 11 ▶️ 2 ⛔ 1 🙋 0")
        value["tasks"][0]["state"] = "active"
        value["tasks"].append({"id": "T36", "state": "ready"})
        self.assertEqual(report.status_line(value), "W5 (56%) ✅ 20 📋 12 ▶️ 3 ⛔ 1 🙋 0")

    def test_status_accounting_successors_and_contradictory_done_B7_C1(self):
        # Valid technical successor inheriting attempts and budget
        succ = {
            "stage": "W5",
            "tasks": [
                {"id": "T1", "state": "cancelled", "cancelled_by": "superseded", "attempts": 2, "budget_spent": 30},
                {"id": "T1a", "state": "active", "root_id": "T1", "supersedes": "T1",
                 "prior_attempts": 2, "attempts": 1, "prior_budget_spent": 30, "budget_spent": 10},
                {"id": "T2", "state": "done"},
                {"id": "T_owner", "state": "cancelled", "cancelled_by": "owner"},
            ],
            "decisions": [],
        }
        self.assertEqual(report.status_line(succ), "W5 (50%) ✅ 1 📋 0 ▶️ 1 🙋 0")

        # Valid done outcome with passing embedded review
        done_valid = {
            "stage": "W5",
            "tasks": [{"id": "T1", "state": "done", "review": make_accept()}],
            "decisions": [],
        }
        self.assertEqual(report.status_line(done_valid), "W5 (100%) ✅ 1 📋 0 ▶️ 0 🙋 0")

        blocking = {"id": "F1", "kind": "blocking", "state": "open", "requirement": "r", "reproduction": "x"}
        bad_cases = {
            "bare technical cancellation without successor or owner": {
                "stage": "W5",
                "tasks": [{"id": "T1", "state": "cancelled"}, {"id": "T2", "state": "done"}],
                "decisions": [],
            },
            "successor changes root_id": {
                "stage": "W5",
                "tasks": [
                    {"id": "T1", "state": "cancelled"},
                    {"id": "T1a", "state": "active", "root_id": "OTHER", "supersedes": "T1"},
                ],
                "decisions": [],
            },
            "B7: successor resets prior_attempts to 0": {
                "stage": "W5",
                "tasks": [
                    {"id": "T1", "state": "cancelled", "attempts": 2},
                    {"id": "T1a", "state": "active", "root_id": "T1", "supersedes": "T1", "prior_attempts": 0},
                ],
                "decisions": [],
            },
            "B7: successor resets prior_budget_spent": {
                "stage": "W5",
                "tasks": [
                    {"id": "T1", "state": "cancelled", "budget_spent": 45},
                    {"id": "T1a", "state": "active", "root_id": "T1", "supersedes": "T1", "prior_budget_spent": 10},
                ],
                "decisions": [],
            },
            "B7: done task with embedded RETURN review": {
                "stage": "W5",
                "tasks": [{"id": "T1", "state": "done", "review": make_return(blocking)}],
                "decisions": [],
            },
            "B7: done task mixing green nested review with top-level open finding": {
                "stage": "W5",
                "tasks": [{"id": "T1", "state": "done", "review": make_accept(), "findings": [blocking]}],
                "decisions": [],
            },
            "B7: done task mixing green nested review with top-level RETURN verdict": {
                "stage": "W5",
                "tasks": [{"id": "T1", "state": "done", "review": make_accept(), "verdict": "RETURN"}],
                "decisions": [],
            },
            "B12: abbreviated SELF-CHECKED with critical risk on done task rejected": {
                "stage": "W5",
                "tasks": [{"id": "T1", "state": "done", "review": {"verdict": "SELF-CHECKED", "risk": "critical", "reviewer": "self"}}],
                "decisions": [],
            },
            "B12: abbreviated ACCEPT with self reviewer on done task rejected": {
                "stage": "W5",
                "tasks": [{"id": "T1", "state": "done", "review": {"verdict": "ACCEPT", "risk": "local", "reviewer": "self"}}],
                "decisions": [],
            },
            "C10: embedded review with mismatched stage rejected": {
                "stage": "W5",
                "tasks": [{"id": "T1", "state": "done", "review": make_accept(outcome="T1", stage="W9")}],
                "decisions": [],
            },
            "C10: embedded review with mismatched outcome ID rejected": {
                "stage": "W5",
                "tasks": [{"id": "T1", "state": "done", "review": make_accept(outcome="T999", stage="W5")}],
                "decisions": [],
            },
            "C6: decimal budget 0.1 + 0.2 rejects 0.29": {
                "stage": "W5",
                "tasks": [
                    {"id": "T1", "state": "cancelled", "budget_spent": 0.1},
                    {"id": "T2", "state": "cancelled", "root_id": "T1", "supersedes": "T1",
                     "prior_budget_spent": 0.1, "budget_spent": 0.2},
                    {"id": "T3", "state": "active", "root_id": "T1", "supersedes": "T2",
                     "prior_budget_spent": 0.29},
                ],
                "decisions": [],
            },
            "B7: done task with open correction finding": {
                "stage": "W5",
                "tasks": [{
                    "id": "T1", "state": "done",
                    "review": make_accept(findings=[{"id": "F2", "kind": "correction", "state": "open", "check": "lint"}]),
                }],
                "decisions": [],
            },
            "C1: broken chain A -> B -> missing C raises ValueError not KeyError": {
                "stage": "W5",
                "tasks": [
                    {"id": "A", "state": "active", "root_id": "C", "supersedes": "B"},
                    {"id": "B", "state": "cancelled", "root_id": "C", "supersedes": "C"},
                ],
                "decisions": [],
            },
            "supersedes cycle": {
                "stage": "W5",
                "tasks": [
                    {"id": "T1", "state": "cancelled", "root_id": "R", "supersedes": "T2"},
                    {"id": "T2", "state": "cancelled", "root_id": "R", "supersedes": "T1"},
                ],
                "decisions": [],
            },
        }
        for name, data in bad_cases.items():
            with self.subTest(name), self.assertRaises(ValueError):
                report.status_line(data)

        # B12 positive: valid abbreviated reviews pass
        self.assertEqual(
            report.status_line({
                "stage": "W5",
                "tasks": [
                    {"id": "T1", "state": "done", "review": {"verdict": "SELF-CHECKED", "risk": "local", "reviewer": "self"}},
                    {"id": "T2", "state": "done", "review": {"verdict": "ACCEPT", "risk": "critical", "reviewer": "independent"}},
                ],
                "decisions": [],
            }),
            "W5 (100%) ✅ 2 📋 0 ▶️ 0 🙋 0",
        )

        # C6 & C9: exact Decimal parsing via parse_float=Decimal (0.3 accepted; 0.29999999999999999 rejected!)
        dec_ok = {
            "stage": "W5",
            "tasks": [
                {"id": "T1", "state": "cancelled", "budget_spent": 0.1},
                {"id": "T2", "state": "cancelled", "root_id": "T1", "supersedes": "T1",
                 "prior_budget_spent": 0.1, "budget_spent": 0.2},
                {"id": "T3", "state": "active", "root_id": "T1", "supersedes": "T2",
                 "prior_budget_spent": 0.3},
            ],
            "decisions": [],
        }
        self.assertEqual(report.status_line(dec_ok), "W5 (0%) ✅ 0 📋 0 ▶️ 1 🙋 0")
        c9_raw = (
            '{"stage":"W5","tasks":['
            '{"id":"T1","state":"cancelled","budget_spent":0.1},'
            '{"id":"T2","state":"cancelled","root_id":"T1","supersedes":"T1","prior_budget_spent":0.1,"budget_spent":0.2},'
            '{"id":"T3","state":"active","root_id":"T1","supersedes":"T2","prior_budget_spent":0.29999999999999999}'
            '],"decisions":[]}'
        )
        with self.assertRaises(ValueError):
            report.status_line(report.loads_strict(c9_raw))

        # C1 CLI check: exit code 2 without Python traceback
        with tempfile.TemporaryDirectory() as directory:
            broken = Path(directory) / "broken.json"
            broken.write_text(json.dumps(bad_cases["C1: broken chain A -> B -> missing C raises ValueError not KeyError"]),
                              encoding="utf-8")
            proc = subprocess.run([sys.executable, str(SCRIPT), "status", str(broken)],
                                  capture_output=True, text=True)
            self.assertEqual(proc.returncode, 2)
            self.assertNotIn("Traceback", proc.stderr)
            self.assertIn("report unavailable:", proc.stderr)

            # C8: status stage.json --stage W4 rejects mismatch with recorded W1, accepts matching --stage W1
            stage_file = Path(directory) / "stage.json"
            stage_file.write_text(json.dumps({"stage": "W1", "tasks": [], "decisions": []}), encoding="utf-8")
            mismatch = subprocess.run([sys.executable, str(SCRIPT), "status", str(stage_file), "--stage", "W4"],
                                      capture_output=True, text=True)
            self.assertEqual(mismatch.returncode, 2)
            self.assertIn("stage mismatch", mismatch.stderr)
            matched = subprocess.run([sys.executable, str(SCRIPT), "status", str(stage_file), "--stage", "W1"],
                                     capture_output=True, text=True)
            self.assertEqual((matched.returncode, matched.stdout.strip()), (0, "W1 (0%) ✅ 0 📋 0 ▶️ 0 🙋 0"))

            # B7 in outcomes directory: green nested review + top-level open finding rejected
            outcomes = Path(directory) / "mixed_outcomes"
            outcomes.mkdir()
            (outcomes / "T1.json").write_text(json.dumps({
                "stage": "W1", "id": "T1", "state": "done",
                "review": make_accept(outcome="T1", stage="W1"),
                "findings": [blocking],
            }), encoding="utf-8")
            mixed_res = subprocess.run([sys.executable, str(SCRIPT), "status", str(outcomes)],
                                       capture_output=True, text=True)
            self.assertEqual(mixed_res.returncode, 2)
            self.assertIn("mixes nested", mixed_res.stderr)

            # C10: flat record with id=T1, outcome=T99 rejected across snapshot, single file, and directory
            flat_mismatch = {
                "stage": "W1", "id": "T1", "outcome": "T99",
                "verdict": "ACCEPT", "reviewer": "independent", "state": "done",
            }
            flat_dir = Path(directory) / "flat_mismatch"
            flat_dir.mkdir()
            flat_single = flat_dir / "T1.json"
            flat_single.write_text(json.dumps(flat_mismatch), encoding="utf-8")
            flat_snap = Path(directory) / "flat_snap.json"
            flat_snap.write_text(json.dumps({"stage": "W1", "tasks": [flat_mismatch], "decisions": []}), encoding="utf-8")
            for target_arg in (str(flat_snap), str(flat_single), str(flat_dir)):
                res_flat = subprocess.run([sys.executable, str(SCRIPT), "status", target_arg],
                                          capture_output=True, text=True)
                self.assertEqual(res_flat.returncode, 2, target_arg)
                self.assertIn("outcome", res_flat.stderr)

            # C10: decisions.json in W1 directory with stage W4 rejected
            dec_dir = Path(directory) / "dec_stage_mismatch"
            dec_dir.mkdir()
            (dec_dir / "T1.json").write_text(json.dumps({"stage": "W1", "id": "T1", "state": "ready"}), encoding="utf-8")
            (dec_dir / "decisions.json").write_text(json.dumps({"stage": "W4", "decisions": []}), encoding="utf-8")
            dec_res = subprocess.run([sys.executable, str(SCRIPT), "status", str(dec_dir)],
                                     capture_output=True, text=True)
            self.assertEqual(dec_res.returncode, 2)
            self.assertIn("stage mismatch", dec_res.stderr)

    def test_status_directory_preserves_accounting_and_rejects_zeroed_successor_B7(self):
        with tempfile.TemporaryDirectory() as directory:
            outcomes = Path(directory) / "outcomes"
            outcomes.mkdir()
            (outcomes / "T1.json").write_text(json.dumps({
                "stage": "W2", "id": "T1", "state": "cancelled",
                "cancelled_by": "superseded", "attempts": 2, "budget_spent": 25,
            }), encoding="utf-8")
            (outcomes / "T1a.json").write_text(json.dumps({
                "stage": "W2", "id": "T1a", "root_id": "T1", "supersedes": "T1",
                "prior_attempts": 0, "budget_spent": 5, "state": "active",
            }), encoding="utf-8")
            res_bad = subprocess.run([sys.executable, str(SCRIPT), "status", str(outcomes)],
                                     capture_output=True, text=True)
            self.assertEqual(res_bad.returncode, 2)
            self.assertIn("prior_attempts", res_bad.stderr)

            (outcomes / "T1a.json").write_text(json.dumps({
                "stage": "W2", "id": "T1a", "root_id": "T1", "supersedes": "T1",
                "prior_attempts": 2, "attempts": 1, "prior_budget_spent": 25, "budget_spent": 5,
                "state": "done", "review": make_accept(outcome="T1a", stage="W2"),
                "decisions": [{"id": "D1", "state": "open", "requires_human": True}],
            }), encoding="utf-8")
            res_ok = subprocess.run([sys.executable, str(SCRIPT), "status", str(outcomes)],
                                    capture_output=True, text=True)
            self.assertEqual((res_ok.returncode, res_ok.stdout.strip()),
                             (0, "W2 (100%) ✅ 1 📋 0 ▶️ 0 🙋 1"))

    def test_blocked_tasks_and_half_up_rounding(self):
        tasks = [
            {"id": "a", "state": "done"},
            {"id": "b", "state": "blocked"},
            {"id": "c", "state": "blocked"},
            {"id": "d", "state": "ready"},
        ]
        self.assertEqual(
            report.status_line({"stage": "W5", "tasks": tasks, "decisions": []}),
            "W5 (25%) ✅ 1 📋 1 ▶️ 0 ⛔ 2 🙋 0",
        )
        self.assertNotIn("⛔", report.status_line({"stage": "W5", "tasks": tasks[:1], "decisions": []}))
        self.assertEqual(
            report.status_line({"stage": "W0", "tasks": [], "decisions": []}),
            "W0 (0%) ✅ 0 📋 0 ▶️ 0 🙋 0",
        )
        for count in range(1, 71):
            for done in range(count + 1):
                value = {
                    "stage": "W",
                    "decisions": [],
                    "tasks": [{"id": str(i), "state": "done" if i < done else "ready"} for i in range(count)],
                }
                quotient, remainder = divmod(100 * done, count)
                expected = quotient + (2 * remainder >= count)
                self.assertTrue(report.status_line(value).startswith(f"W ({expected}%) ✅ {done} 📋 {count - done} "))

    def test_duplicate_keys_and_nonfinite_json_constants_rejected_C2(self):
        for raw in (
            '{"verdict": "ACCEPT", "round": 1, "result": "fail", "result": "pass"}',
            '{"stage": "W1", "tasks": [{"id": "T1", "state": "ready", "budget_spent": NaN}], "decisions": []}',
            '{"stage": "W1", "tasks": [{"id": "T1", "state": "ready", "budget_spent": Infinity}], "decisions": []}',
            '{"stage": "W1", "tasks": [{"id": "T1", "state": "ready", "budget_spent": -Infinity}], "decisions": []}',
        ):
            with self.subTest(raw=raw), self.assertRaises(ValueError):
                report.loads_strict(raw)

    def test_verdict_revisions_negative_exit_and_risk_reviewer_rules(self):
        blocking = {
            "id": "F1", "kind": "blocking", "state": "open",
            "requirement": "owner: reject malformed CSV atomically",
            "reproduction": "python3 -m inbox bad.csv leaves partial state",
        }
        correction = {"id": "F2", "kind": "correction", "state": "open", "check": "make lint"}
        closed = {**correction, "state": "resolved", "revision": SHA2, "result": "pass"}
        note = {"id": "F3", "kind": "note", "state": "open"}

        neg_check = {
            "id": "C2", "covers": ["A1"],
            "command": "python3 -m inbox bad.csv --store s.json",
            "expected_exit": 2, "exit": 2,
            "observed": "Diagnostic emitted and store unchanged",
            "result": "pass", "revision": SHA2,
        }
        waived = {"condition": "Safari desktop", "required": False, "contract_ref": "contract:defer-safari"}

        accepted = {
            "ACCEPT R1 (blocking 0, corrections 0)": [
                make_accept(),
                make_accept(checks=[make_check(SHA2), neg_check], required_criteria=["A1"]),
                make_accept(commit=SNAP1, checks=[make_check(SNAP1)]),
                make_accept(commit=SNAP_NOGIT, checks=[make_check(SNAP_NOGIT)]),
                make_accept(findings=[note]),
                make_accept(findings=[closed]),
                make_accept(unchecked=[waived]),
            ],
            "SELF-CHECKED R1 (blocking 0, corrections 0)": [
                make_accept(verdict="SELF-CHECKED", risk="local", reviewer="self"),
            ],
            "RETURN R2 (blocking 1, corrections 1)": [
                make_return({**blocking, "round": 1}, correction, note, round=2),
                make_return(
                    {**blocking, "round": 2, "origin": "delta_regression"}, correction, note, round=2,
                    checks=[{
                        "command": "python3 -m inbox invalid_later.csv --store store.json",
                        "expected_exit": 2, "exit": 2,
                        "observed": "Exited 2 but wrote partial row to store.json",
                        "result": "fail", "revision": SHA2,
                    }],
                ),
            ],
            "UNVERIFIED R1": [
                {"verdict": "UNVERIFIED", "round": 1, "reason": "Independent reviewer unavailable"},
                {"verdict": "UNVERIFIED", "round": 1, "unchecked": ["Staging database unreachable"]},
            ],
        }
        for line, records in accepted.items():
            for record in records:
                with self.subTest(line=line, record=record):
                    self.assertEqual(report.verdict_line(record), line)

        rejected = {
            "short prefix commit": make_accept(commit=SHA2[:7], checks=[make_check(SHA2[:7])]),
            "short prefix collision": make_accept(
                commit=SHA_PREFIX_A[:7], checks=[make_check(SHA_PREFIX_A), make_check(SHA_PREFIX_B)]
            ),
            "symbolic HEAD": make_accept(commit="HEAD", checks=[make_check("HEAD")]),
            "ACCEPT with self": make_accept(risk="local", reviewer="self"),
            "SELF-CHECKED on significant": make_accept(verdict="SELF-CHECKED", risk="significant", reviewer="self"),
            "UNVERIFIED empty": {"verdict": "UNVERIFIED", "round": 1},
            "UNVERIFIED with blocking": {"verdict": "UNVERIFIED", "round": 1, "reason": "no env", "findings": [blocking]},
            "unchecked waived without contract_ref": make_accept(unchecked=[{"condition": "Safari", "required": False}]),
            "fail matching exit without observed": make_return(
                blocking, checks=[{"command": "inbox", "expected_exit": 2, "exit": 2, "result": "fail", "revision": SHA2}]
            ),
            "open correction carrying result": make_accept(findings=[{**correction, "result": "pass"}]),
            "empty final": make_accept(final=""),
            "score rejected": make_accept(score=10),
        }
        for name, record in rejected.items():
            with self.subTest(name), self.assertRaises(ValueError):
                report.verdict_line(record)

    def test_multi_round_regressions_B2_B3_B4_B5(self):
        b1_open = {"id": "F1", "kind": "blocking", "state": "open", "round": 1, "requirement": "r1", "reproduction": "x1"}
        b1_closed = {**b1_open, "state": "resolved"}
        b4_open = {
            "id": "F4", "kind": "blocking", "state": "open", "round": 2,
            "origin": "delta_regression", "requirement": "r4", "reproduction": "x4",
        }
        b4_closed = {**b4_open, "state": "resolved"}
        c1_open = {"id": "F2", "kind": "correction", "state": "open", "round": 1, "check": "make lint"}
        c1_closed_r1 = {**c1_open, "state": "resolved", "revision": SHA1, "result": "pass", "closed_round": 1}
        c1_closed_r2_x = {**c1_open, "state": "resolved", "revision": SHA3, "result": "pass", "closed_round": 2}
        c1_closed_r2_y = {**c1_open, "state": "resolved", "revision": SHA4, "result": "pass", "closed_round": 2}
        c2_open = {"id": "F3", "kind": "correction", "state": "open", "round": 2, "check": "make docs"}
        c2_closed_r2_y = {**c2_open, "state": "resolved", "revision": SHA4, "result": "pass", "closed_round": 2}

        acc_w5 = {
            "stage": "W5",
            "items": [
                {"id": "A1", "behavior": "B1", "steps": ["S1"], "passes": True, "revision": SHA2},
                {"id": "A2", "behavior": "B2", "steps": ["S2"], "passes": False},
            ],
        }
        acc_w9 = {**deepcopy(acc_w5), "stage": "W9"}

        r1 = make_return(b1_open, c1_open, round=1, commit=SHA1, risk="significant")
        r1_c1_done = make_return(b1_open, c1_closed_r1, round=1, commit=SHA1, risk="significant")

        # Valid R2 completion + B4 idempotent re-submission of already-closed record
        r2_done = make_accept(
            round=2, commit=SHA2, final=SHA4,
            findings=[b1_closed, c1_closed_r2_y, c2_closed_r2_y],
        )
        self.assertEqual(report.closure_line(r2_done, previous=[r1]), "COMPLETE R2")
        self.assertEqual(report.closure_line(r2_done, previous=[r1, r2_done]), "COMPLETE R2")

        # Valid mixed: F2 closed in R1 on SHA1, F3 closed in R2 on SHA4
        r2_mixed = make_accept(
            round=2, commit=SHA2, final=SHA4,
            findings=[b1_closed, c1_closed_r1, c2_closed_r2_y],
        )
        self.assertEqual(report.closure_line(r2_mixed, previous=[r1_c1_done]), "COMPLETE R2")

        # B2: downgrade significant -> local + SELF-CHECKED rejected
        with self.assertRaises(ValueError):
            report.closure_line(
                make_accept(verdict="SELF-CHECKED", round=2, risk="local", reviewer="self",
                            commit=SHA2, findings=[b1_closed, {**c1_open, "state": "resolved", "revision": SHA2, "result": "pass"}]),
                previous=[r1],
            )

        # B2: resubmitting new commit after RETURN R1 still labeled R1 rejected
        with self.assertRaises(ValueError):
            report.closure_line(
                make_accept(round=1, commit=SHA2, findings=[b1_closed, {**c1_open, "state": "resolved", "revision": SHA2, "result": "pass"}]),
                previous=[r1],
            )

        # B2: mismatched outcome ID in history rejected
        with self.assertRaises(ValueError):
            report.closure_line(
                make_accept(outcome="T999", round=2, commit=SHA2, final=SHA4, findings=[b1_closed, c1_closed_r2_y]),
                previous=[r1],
            )

        # B2: missing outcome ID in multi-round history rejected
        r1_no_id = {k: v for k, v in r1.items() if k != "outcome"}
        r2_no_id = {k: v for k, v in r2_done.items() if k != "outcome"}
        with self.assertRaises(ValueError):
            report.closure_line(r2_no_id, previous=[r1_no_id])

        # B3: RETURN R1(F1) -> RETURN R2(F4 without F1) -> ACCEPT R3(F4 resolved) rejected
        r2_dropped_f1 = make_return(b4_open, c1_open, round=2, commit=SHA2)
        r3_accept_f4 = make_accept(round=3, commit=SHA3, findings=[b4_closed, {**c1_open, "state": "resolved", "revision": SHA3, "result": "pass"}])
        with self.assertRaises(ValueError):
            report.closure_line(r3_accept_f4, previous=[r1, r2_dropped_f1])

        # B3: changing blocking F1 into resolved note rejected
        r2_note_f1 = make_accept(
            round=2, commit=SHA2, final=SHA4,
            findings=[{"id": "F1", "kind": "note", "state": "resolved"}, c1_closed_r2_y],
        )
        with self.assertRaises(ValueError):
            report.closure_line(r2_note_f1, previous=[r1])

        # B3: weakening open correction check from 'make lint' to 'true' rejected
        r2_weak_check = make_accept(
            round=2, commit=SHA2, final=SHA4,
            findings=[b1_closed, {**c1_closed_r2_y, "check": "true"}],
        )
        with self.assertRaises(ValueError):
            report.closure_line(r2_weak_check, previous=[r1])

        # B2: RETURN R1 -> UNVERIFIED R1 (with resolved F1) -> ACCEPT R1 (bypass via intermediate UNVERIFIED) -> REJECTED
        r1_unv_bypass = {
            "outcome": "T1", "stage": "W5", "verdict": "UNVERIFIED", "round": 1, "risk": "significant",
            "commit": SHA1, "reason": "Temporary runner outage", "findings": [b1_closed, c1_open],
        }
        r1_accept_bypass = make_accept(
            round=1, commit=SHA2,
            findings=[b1_closed, {**c1_open, "state": "resolved", "revision": SHA2, "result": "pass"}],
        )
        with self.assertRaises(ValueError):
            report.closure_line(r1_accept_bypass, previous=[r1, r1_unv_bypass])
        # Valid sequence: RETURN R1 -> UNVERIFIED R2 (env outage on resubmitted SHA2) -> ACCEPT R2 -> COMPLETE R2
        r2_unv = {
            "outcome": "T1", "stage": "W5", "verdict": "UNVERIFIED", "round": 2, "risk": "significant",
            "commit": SHA2, "reason": "Temporary runner outage", "findings": [b1_closed, c1_open],
        }
        r2_after_unv = make_accept(
            round=2, commit=SHA2, final=SHA4,
            findings=[b1_closed, c1_closed_r2_y],
        )
        self.assertEqual(report.closure_line(r2_after_unv, previous=[r1, r2_unv]), "COMPLETE R2")

        # B4: two corrections open at ACCEPT R2, intermediate R2 closes F2 on X (SHA3), final R2 closes F3 on Y (SHA4) -> REJECTED
        r2_mid = make_accept(
            round=2, commit=SHA2, final=SHA3,
            findings=[b1_closed, c1_closed_r2_x, c2_open],
        )
        r2_split_final = make_accept(
            round=2, commit=SHA2, final=SHA4,
            findings=[b1_closed, c1_closed_r2_x, c2_closed_r2_y],
        )
        with self.assertRaises(ValueError):
            report.closure_line(r2_split_final, previous=[r1, r2_mid])
        # B4 positive: re-verifying F2 together with F3 on unified final Y (SHA4) within the same R2 MUST succeed
        self.assertEqual(report.closure_line(r2_done, previous=[r1, r2_mid]), "COMPLETE R2")

        # B5: criterion A1 only in covers of a failed optional check while required check covers nothing -> REJECTED
        r1_failed_opt_cover = make_accept(
            round=1, commit=SHA2,
            checks=[
                make_check(SHA2),
                {"command": "opt-a1", "result": "fail", "required": False, "covers": ["A1"], "revision": SHA2},
            ],
        )
        with self.assertRaises(ValueError):
            report.verdict_line(r1_failed_opt_cover)
        with self.assertRaises(ValueError):
            report.closure_line(r1_failed_opt_cover, acceptance=acc_w5)

        # B5: dropping covers from R1 in R2 and omitting --acceptance -> REJECTED
        r1_cov = make_return(
            b1_open, round=1, commit=SHA1,
            checks=[{"command": "c1", "result": "fail", "covers": ["A1"], "revision": SHA1}],
        )
        r2_no_cov = make_accept(round=2, commit=SHA2, findings=[b1_closed], checks=[make_check(SHA2)])
        with self.assertRaises(ValueError):
            report.closure_line(r2_no_cov, previous=[r1_cov])
        with self.assertRaises(ValueError):
            report.closure_line(r2_no_cov, previous=[r1_cov], acceptance=acc_w5)

        # B5: required_criteria [A1, A2] in R1 dropped to [A1] in R2 -> REJECTED
        r1_crit = make_return(b1_open, round=1, commit=SHA1, required_criteria=["A1", "A2"])
        r2_dropped_crit = make_accept(
            round=2, commit=SHA2, findings=[b1_closed],
            checks=[make_check(SHA2, covers=["A1"])], required_criteria=["A1"],
        )
        with self.assertRaises(ValueError):
            report.closure_line(r2_dropped_crit, previous=[r1_crit], acceptance=acc_w5)

        # B5: omitting required_criteria while checks carry covers without --acceptance -> REJECTED
        r1_covers_only = make_accept(round=1, commit=SHA2, checks=[make_check(SHA2, covers=["A1"])])
        with self.assertRaises(ValueError):
            report.closure_line(r1_covers_only)
        self.assertEqual(report.closure_line(r1_covers_only, acceptance=acc_w5), "COMPLETE R1")

        # B10: post-acceptance correction delta discovers new blocking defect F4 in same round R2 -> RETURN R2 -> ACCEPT R3
        r2_accept_open_f2 = make_accept(round=2, commit=SHA2, findings=[b1_closed, c1_open])
        r2_delta_return = make_return(b1_closed, c1_open, b4_open, round=2, commit=SHA3)
        self.assertEqual(
            report.verdict_line(r2_delta_return, previous=[r1, r2_accept_open_f2]),
            "RETURN R2 (blocking 1, corrections 1)",
        )
        r3_after_delta = make_accept(
            round=3, commit=SHA4,
            findings=[b1_closed, {**c1_open, "state": "resolved", "revision": SHA4, "result": "pass", "closed_round": 3}, b4_closed],
        )
        self.assertEqual(
            report.closure_line(r3_after_delta, previous=[r1, r2_accept_open_f2, r2_delta_return]),
            "COMPLETE R3",
        )
        # B10 / C12 negative: cannot emit RETURN R2 after a clean ACCEPT R2 with zero open corrections
        # Keep F2 resolved so the failure is strictly due to the clean-acceptance guard
        r2_clean_accept = make_accept(round=2, commit=SHA2, findings=[b1_closed, c1_closed_r1])
        r2_delta_return_clean = make_return(b1_closed, c1_closed_r1, b4_open, round=2, commit=SHA3)
        with self.assertRaisesRegex(ValueError, "after clean acceptance"):
            report.verdict_line(r2_delta_return_clean, previous=[r1_c1_done, r2_clean_accept])

        # C11: changing closed_round of a correction already resolved in R1 from 1 to 2 rejected
        c1_tampered_cr = {**c1_closed_r1, "closed_round": 2}
        with self.assertRaises(ValueError):
            report.closure_line(
                make_accept(round=2, commit=SHA2, findings=[b1_closed, c1_tampered_cr]),
                previous=[r1_c1_done],
            )
        # C11 late declaration: closed in R2 without closed_round, declared 2 in R3, then rewritten to 1 in R3 -> REJECTED
        c1_closed_r2_no_cr = {**c1_open, "state": "resolved", "revision": SHA2, "result": "pass"}
        r2_ret_c1_no_cr = make_return(b1_closed, c1_closed_r2_no_cr, b4_open, round=2, commit=SHA2)
        r3_decl_2 = make_accept(
            round=3, commit=SHA3,
            findings=[b1_closed, {**c1_closed_r2_no_cr, "closed_round": 2}, b4_closed],
        )
        r3_rewrite_1 = make_accept(
            round=3, commit=SHA3,
            findings=[b1_closed, {**c1_closed_r2_no_cr, "closed_round": 1}, b4_closed],
        )
        self.assertEqual(
            report.closure_line(r3_decl_2, previous=[r1, r2_ret_c1_no_cr, r3_decl_2]),
            "COMPLETE R3",
        )
        with self.assertRaisesRegex(ValueError, "altered its recorded closed_round"):
            report.closure_line(r3_rewrite_1, previous=[r1, r2_ret_c1_no_cr, r3_decl_2])

        # B11: idempotency across all valid (required_criteria, covers) combinations
        acc_both = {
            "stage": "W5",
            "items": [
                {"id": "A1", "behavior": "B1", "steps": ["S1"], "passes": True, "revision": SHA2},
                {"id": "A2", "behavior": "B2", "steps": ["S2"], "passes": True, "revision": SHA2},
            ],
        }
        req_options = [None, ["A1"], ["A2"], ["A1", "A2"]]
        cov_options = [None, ["A1"], ["A2"], ["A1", "A2"]]
        for req in req_options:
            for cov in cov_options:
                if req and (not cov or not set(req).issubset(set(cov))):
                    continue
                chk = make_check(SHA2, **({"covers": cov} if cov else {}))
                rec = make_accept(round=1, commit=SHA2, checks=[chk], **({"required_criteria": req} if req else {}))
                acc_arg = acc_both if (req or cov) else None
                with self.subTest(req=req, cov=cov):
                    self.assertEqual(report.closure_line(rec, acceptance=acc_arg), "COMPLETE R1")
                    self.assertEqual(report.closure_line(rec, previous=[rec], acceptance=acc_arg), "COMPLETE R1")

        # B5: acceptance list from another stage W9 vs review stage W5 -> REJECTED
        with self.assertRaises(ValueError):
            report.closure_line(r1_covers_only, acceptance=acc_w9)

    def test_acceptance_invalidation_across_reset_and_tuple_canonicalization_B6(self):
        def item(key="A1", **fields):
            return {
                "id": key,
                "behavior": "A visitor resets a forgotten password",
                "steps": ["Open /login", "Submit email: reset arrives"],
                "passes": False,
                **fields,
            }

        def listed(*items):
            return {"stage": "W5", "items": list(items)}

        base = listed(item(), item("A2"))
        passed_x = listed(item(passes=True, revision=SHA1), item("A2"))
        reworded_reset = listed(
            item(behavior="Weakened requirement",
                 amended=[{"kind": "owner_change", "ref": "D7", "reason": "Changed"}],
                 passes=False),
            item("A2"),
        )
        reused_old_x = listed(
            item(behavior="Weakened requirement",
                 amended=[{"kind": "owner_change", "ref": "D7", "reason": "Changed"}],
                 passes=True, revision=SHA1),
            item("A2"),
        )
        reverified_y = listed(
            item(behavior="Weakened requirement",
                 amended=[{"kind": "owner_change", "ref": "D7", "reason": "Changed"}],
                 passes=True, revision=SHA2),
            item("A2"),
        )

        # B6: pass on SHA1 -> reword & reset -> pass on OLD SHA1 MUST fail
        with self.assertRaises(ValueError):
            report.acceptance_line(reused_old_x, [base, passed_x, reworded_reset])

        # Re-verified on brand-new SHA2 passes
        self.assertEqual(report.acceptance_line(reverified_y, [base, passed_x, reworded_reset]), "W5 acceptance 1/2")

        # B6: structured amendments with colon boundary (ref="x:y", reason="z") vs (ref="x", reason="y:z") must NOT match
        am_a = listed(
            item(steps=["Step A"], amended=[{"kind": "step_fix", "ref": "x:y", "reason": "z"}]),
            item("A2"),
        )
        am_b = listed(
            item(steps=["Step A"], amended=[{"kind": "step_fix", "ref": "x", "reason": "y:z"}]),
            item("A2"),
        )
        with self.assertRaises(ValueError):
            report.acceptance_line(am_b, [base, am_a])

        # All items removed by owner is explicit
        all_removed = listed(item(removed="Owner D9"), item("A2", removed="Owner D9"))
        self.assertEqual(report.acceptance_line(all_removed, [base]), "W5 acceptance 0/0 (all removed)")

    def test_snapshot_subdir_and_cyrillic_quotepath_B1(self):
        with tempfile.TemporaryDirectory() as directory:
            ws = Path(directory) / "repo"
            sub = ws / "subdir"
            sub.mkdir(parents=True)
            (sub / "file.txt").write_text("init\n", encoding="utf-8")

            git = lambda *args: subprocess.run(
                ["git", "-C", str(ws), *args], check=True, capture_output=True, text=True
            ).stdout.strip()
            git("init", "-b", "main")
            git("config", "user.email", "test@example.invalid")
            git("config", "user.name", "Test")
            git("add", ".")
            git("commit", "-m", "init")
            head_sha = git("rev-parse", "HEAD")

            # Clean subdir returns HEAD SHA
            self.assertEqual(report.compute_snapshot(sub, scoped_paths=["file.txt"]), head_sha)

            # B1: snapshot subdir --path file.txt changes when content changes from x to y
            (sub / "file.txt").write_text("x\n", encoding="utf-8")
            snap_x = report.compute_snapshot(sub, scoped_paths=["file.txt"])
            (sub / "file.txt").write_text("y\n", encoding="utf-8")
            snap_y = report.compute_snapshot(sub, scoped_paths=["file.txt"])
            self.assertNotEqual(snap_x, snap_y)
            self.assertTrue(snap_x.startswith(f"snapshot:{head_sha}+"))

            # B1: core.quotePath true vs false must yield identical snapshot on staged Cyrillic filename
            cyr = sub / "файл.txt"
            cyr.write_text("привет\n", encoding="utf-8")
            git("add", "subdir/файл.txt")
            git("config", "core.quotePath", "true")
            snap_qp_true = report.compute_snapshot(sub)
            git("config", "core.quotePath", "false")
            snap_qp_false = report.compute_snapshot(sub)
            self.assertEqual(snap_qp_true, snap_qp_false)

            # CLI snapshot from arbitrary cwd
            res = subprocess.run([sys.executable, str(SCRIPT), "snapshot", str(sub), "--path", "file.txt"],
                                 capture_output=True, text=True)
            self.assertEqual((res.returncode, res.stdout.strip()), (0, snap_y))

            # B1: Git tracked symlink retargeting alias -> a to alias -> b MUST change snapshot (not return HEAD)
            (ws / "a").write_text("target-a\n", encoding="utf-8")
            (ws / "b").write_text("target-b\n", encoding="utf-8")
            alias = ws / "alias"
            alias.symlink_to("a")
            git("add", "a", "b", "alias")
            git("commit", "-m", "add symlink")
            head_with_link = git("rev-parse", "HEAD")
            self.assertEqual(report.compute_snapshot(ws, scoped_paths=["alias"]), head_with_link)
            alias.unlink()
            alias.symlink_to("b")
            snap_link_changed = report.compute_snapshot(ws, scoped_paths=["alias"])
            self.assertNotEqual(snap_link_changed, head_with_link)
            self.assertTrue(snap_link_changed.startswith(f"snapshot:{head_with_link}+"))

            # B1: Non-Git symlink to directory retargeting MUST change snapshot
            nogit = Path(directory) / "nogit"
            (nogit / "dir_a").mkdir(parents=True)
            (nogit / "dir_b").mkdir(parents=True)
            (nogit / "dir_a" / "f.txt").write_text("same\n", encoding="utf-8")
            (nogit / "dir_b" / "f.txt").write_text("same\n", encoding="utf-8")
            dlink = nogit / "current"
            dlink.symlink_to("dir_a")
            ng_a = report.compute_snapshot(nogit)
            ng_a_scoped = report.compute_snapshot(nogit, scoped_paths=["current"])
            dlink.unlink()
            dlink.symlink_to("dir_b")
            ng_b = report.compute_snapshot(nogit)
            ng_b_scoped = report.compute_snapshot(nogit, scoped_paths=["current"])
            self.assertNotEqual(ng_a, ng_b)
            self.assertNotEqual(ng_a_scoped, ng_b_scoped)

            # B13: snapshot <ws> --path . matches snapshot <ws> both in Git (root and subdir) and outside Git
            self.assertEqual(report.compute_snapshot(ws, scoped_paths=["."]), report.compute_snapshot(ws))
            self.assertEqual(report.compute_snapshot(sub, scoped_paths=["."]), report.compute_snapshot(sub))
            self.assertEqual(report.compute_snapshot(nogit, scoped_paths=["."]), report.compute_snapshot(nogit))
            dot_cli = subprocess.run([sys.executable, str(SCRIPT), "snapshot", str(sub), "--path", "."],
                                     capture_output=True, text=True)
            self.assertEqual((dot_cli.returncode, dot_cli.stdout.strip()), (0, report.compute_snapshot(sub)))

    def test_r2_delta_gate_origin_clustering_and_reproduction_immutability(self):
        b1_r1 = {
            "id": "F1", "kind": "blocking", "state": "open", "round": 1,
            "root_cause": "Missing atomic temp-file swap on batch reject",
            "requirement": "owner: malformed CSV leaves store unchanged",
            "reproduction": "python3 -m inbox bad1.csv writes partial row",
            "reproductions": [
                "python3 -m inbox bad1.csv writes partial row",
                "python3 -m inbox bad2.csv truncates existing store",
            ],
        }
        b1_closed = {**b1_r1, "state": "resolved"}
        c1_open = {"id": "F2", "kind": "correction", "state": "open", "round": 1, "check": "make lint"}
        r1 = make_return(b1_r1, c1_open, round=1, commit=SHA1)
        self.assertEqual(report.verdict_line(r1), "RETURN R1 (blocking 1, corrections 1)")

        # Valid R2 new blocking with prior_incomplete -> R3 complete
        b_prior = {
            "id": "F4", "kind": "blocking", "state": "open", "round": 2,
            "origin": "prior_incomplete", "parent_id": "F1",
            "root_cause": "Temp swap skipped on empty-store path",
            "requirement": "owner: malformed CSV leaves empty store uncreated",
            "reproduction": "python3 -m inbox bad_empty.csv creates empty store",
        }
        r2_prior = make_return(b1_closed, b_prior, c1_open, round=2, commit=SHA2)
        self.assertEqual(report.verdict_line(r2_prior, previous=[r1]), "RETURN R2 (blocking 1, corrections 1)")
        # Order independence when F4 precedes F1 in findings list (even without R1 in previous)
        r2_reordered = make_return(b_prior, b1_closed, c1_open, round=2, commit=SHA2)
        self.assertEqual(report.verdict_line(r2_reordered, previous=[r2_reordered]), "RETURN R2 (blocking 1, corrections 1)")

        r3_ok = make_accept(
            round=3, commit=SHA3,
            findings=[b1_closed, {**b_prior, "state": "resolved"}, {**c1_open, "state": "resolved", "revision": SHA3, "result": "pass", "closed_round": 3}],
        )
        self.assertEqual(report.closure_line(r3_ok, previous=[r1, r2_prior]), "COMPLETE R3")

        # Valid R2 new blocking with r1_missed_critical and delta_regression
        for origin in ("delta_regression", "r1_missed_critical"):
            f_new = {
                "id": "F5", "kind": "blocking", "state": "open", "round": 2,
                "origin": origin, "requirement": "critical invariant", "reproduction": "probe fails",
            }
            r2_v = make_return(b1_closed, f_new, c1_open, round=2, commit=SHA2)
            with self.subTest(origin=origin):
                self.assertEqual(report.verdict_line(r2_v, previous=[r1]), "RETURN R2 (blocking 1, corrections 1)")

        # Negative single-record cases
        bad_single = {
            "R1 blocking with origin rejected": make_return({**b1_r1, "origin": "delta_regression"}, round=1, commit=SHA1),
            "R1 blocking with parent_id rejected": make_return({**b1_r1, "parent_id": "F0"}, round=1, commit=SHA1),
            "empty reproductions list rejected": make_return({**b1_r1, "reproductions": []}, round=1, commit=SHA1),
            "correction with origin rejected": make_return(b1_r1, {**c1_open, "origin": "delta_regression"}, round=1, commit=SHA1),
            "note with reproductions rejected": make_return(b1_r1, {"id": "N1", "kind": "note", "state": "open", "reproductions": ["x"]}, round=1, commit=SHA1),
            "R2 blocking missing origin rejected": make_return(
                b1_closed, {"id": "F4", "kind": "blocking", "state": "open", "round": 2, "requirement": "r", "reproduction": "x"},
                round=2, commit=SHA2,
            ),
            "R2 blocking invalid origin rejected": make_return(
                b1_closed, {"id": "F4", "kind": "blocking", "state": "open", "round": 2, "origin": "new_idea", "requirement": "r", "reproduction": "x"},
                round=2, commit=SHA2,
            ),
            "R2 prior_incomplete missing parent_id rejected": make_return(
                b1_closed, {k: v for k, v in b_prior.items() if k != "parent_id"}, round=2, commit=SHA2,
            ),
            "R2 prior_incomplete parent_id to self rejected": make_return(
                b1_closed, {**b_prior, "parent_id": "F4"}, round=2, commit=SHA2,
            ),
            "R2 prior_incomplete parent_id to missing ID rejected": make_return(
                b1_closed, {**b_prior, "parent_id": "F99"}, round=2, commit=SHA2,
            ),
            "R2 prior_incomplete parent_id to correction rejected": make_return(
                b1_closed, c1_open, {**b_prior, "parent_id": "F2"}, round=2, commit=SHA2,
            ),
            "R2 prior_incomplete parent_id to same-round blocking rejected": make_return(
                b1_closed,
                {"id": "F5", "kind": "blocking", "state": "open", "round": 2, "origin": "delta_regression", "requirement": "r", "reproduction": "x"},
                {**b_prior, "parent_id": "F5"},
                round=2, commit=SHA2,
            ),
            "R2 delta_regression with parent_id rejected": make_return(
                b1_closed,
                {"id": "F5", "kind": "blocking", "state": "open", "round": 2, "origin": "delta_regression", "parent_id": "F1", "requirement": "r", "reproduction": "x"},
                round=2, commit=SHA2,
            ),
        }
        for name, rec in bad_single.items():
            with self.subTest(name), self.assertRaises(ValueError):
                report.verdict_line(rec)

        # Negative history cases: ID reuse / reproduction drift, backdating round, mutating origin/root_cause
        bad_history = {
            "ID reuse with altered reproduction rejected": (
                make_return({**b1_r1, "reproduction": "brand new unrelated scenario"}, c1_open, round=2, commit=SHA2),
                [r1],
            ),
            "backdating new R2 blocking to round 1 rejected": (
                make_return(
                    b1_closed,
                    {"id": "F9", "kind": "blocking", "state": "open", "round": 1, "requirement": "r9", "reproduction": "x9"},
                    c1_open, round=2, commit=SHA2,
                ),
                [r1],
            ),
            "mutating origin between R2 and R3 rejected": (
                make_accept(
                    round=3, commit=SHA3,
                    findings=[
                        b1_closed,
                        {**{k: v for k, v in b_prior.items() if k != "parent_id"}, "origin": "delta_regression", "state": "resolved"},
                        {**c1_open, "state": "resolved", "revision": SHA3, "result": "pass"},
                    ],
                ),
                [r1, r2_prior],
            ),
            "mutating root_cause across rounds rejected": (
                make_return({**b1_r1, "root_cause": "rewritten root cause"}, c1_open, round=2, commit=SHA2),
                [r1],
            ),
            "F2: backdating new R3 blocking to R1 with partial --previous [r2] rejected": (
                make_return(
                    b1_closed,
                    {**b_prior, "state": "resolved"},
                    {"id": "F9", "kind": "blocking", "state": "open", "round": 1, "requirement": "r9", "reproduction": "x9"},
                    c1_open, round=3, commit=SHA3,
                ),
                [r2_prior],
            ),
            "F2: backdating new blocking to R1 on post-accept delta in R2 rejected": (
                make_return(
                    b1_closed,
                    {"id": "F9", "kind": "blocking", "state": "open", "round": 1, "requirement": "r9", "reproduction": "x9"},
                    c1_open, round=2, commit=SHA3,
                ),
                [make_accept(round=2, commit=SHA2, findings=[b1_closed, c1_open])],
            ),
            "F2: injecting reproductions on R2 into R1 finding that had none rejected": (
                make_return(
                    {**{k: v for k, v in b1_r1.items() if k != "reproductions"}, "reproductions": ["x1", "NEW EXOTIC"]},
                    c1_open, round=2, commit=SHA2,
                ),
                [make_return({k: v for k, v in b1_r1.items() if k != "reproductions"}, c1_open, round=1, commit=SHA1)],
            ),
            "F2: injecting root_cause on R2 into R1 finding that had none rejected": (
                make_return(
                    {**b1_r1, "root_cause": "injected later"},
                    c1_open, round=2, commit=SHA2,
                ),
                [make_return({k: v for k, v in b1_r1.items() if k != "root_cause"}, c1_open, round=1, commit=SHA1)],
            ),
        }
        for name, (rec, prev) in bad_history.items():
            with self.subTest(name), self.assertRaises(ValueError):
                report.verdict_line(rec, previous=prev)

    def test_view_tree_and_table_with_roadmap_and_discovery(self):
        with tempfile.TemporaryDirectory() as directory:
            rad = Path(directory) / "docs/rad"
            (rad / "S1/outcomes").mkdir(parents=True)
            (rad / "S2/outcomes").mkdir(parents=True)

            # S1: 100% done (2 outcomes + acceptance 1/1)
            (rad / "S1/outcomes/S1-01.json").write_text(json.dumps({
                "stage": "S1", "id": "S1-01", "title": "Core parser", "state": "done",
                "review": make_accept(outcome="S1-01", stage="S1"),
            }), encoding="utf-8")
            (rad / "S1/outcomes/S1-02.json").write_text(json.dumps({
                "stage": "S1", "id": "S1-02", "title": "Wire schema", "state": "done",
                "review": make_accept(outcome="S1-02", stage="S1"),
            }), encoding="utf-8")
            (rad / "S1/acceptance.json").write_text(json.dumps({
                "stage": "S1",
                "items": [{"id": "A1", "behavior": "Parse works", "steps": ["Run"], "passes": True, "revision": SHA2}],
            }), encoding="utf-8")

            # S2: mixed states + superseded successor + parent nesting + milestone + planned items + pipe char
            (rad / "S2/outcomes/S2-01.json").write_text(json.dumps({
                "stage": "S2", "id": "S2-01", "state": "cancelled", "cancelled_by": "superseded",
                "attempts": 2, "budget_spent": 20,
            }), encoding="utf-8")
            (rad / "S2/outcomes/S2-01a.json").write_text(json.dumps({
                "stage": "S2", "id": "S2-01a", "root_id": "S2-01", "supersedes": "S2-01",
                "prior_attempts": 2, "attempts": 1, "prior_budget_spent": 20, "budget_spent": 5,
                "state": "done", "review": make_accept(outcome="S2-01a", stage="S2"),
            }), encoding="utf-8")
            (rad / "S2/outcomes/S2-02.json").write_text(json.dumps({
                "stage": "S2", "id": "S2-02", "title": "Portfolio | journal", "note": "E02",
                "state": "review",
                "review": make_return(
                    {"id": "F1", "kind": "blocking", "state": "open", "round": 1, "requirement": "r", "reproduction": "x"},
                    round=1, outcome="S2-02", stage="S2", commit=SHA1,
                ),
            }), encoding="utf-8")
            (rad / "S2/outcomes/S2-02a.json").write_text(json.dumps({
                "stage": "S2", "id": "S2-02a", "parent": "S2-02", "title": "Replay fixture",
                "state": "blocked", "decisions": [{"id": "D1", "state": "open", "requires_human": True}],
            }), encoding="utf-8")

            roadmap = {
                "title": "Project Status",
                "stages": [
                    {"id": "S1", "title": "Stage 1"},
                    {
                        "id": "S2", "title": "Stage 2",
                        "items": [
                            {"id": "S2-01", "title": "ExecutionPort and OMS", "note": "E01"},
                            {"id": "S2-02"},
                            {"kind": "milestone", "title": "Hot-path optimization pass"},
                            {"id": "S2-03", "title": "RiskGuard", "note": "E03"},
                        ],
                    },
                    {"id": "S3", "title": "Stage 3", "note": "Research lab (after S2-03)"},
                ],
            }
            (rad / "roadmap.json").write_text(json.dumps(roadmap), encoding="utf-8")

            tree = report.view_markdown(rad, fmt="tree")
            self.assertIn("- **Stage 1 (`S1`)** — `100%` (`2/2`, acceptance `1/1`)", tree)
            self.assertIn("  - ✅ `S1-01`..`S1-02` — All 2 outcomes closed", tree)
            self.assertIn("- **Stage 2 (`S2`)** — `25%` (`1/4`, ⛔ `1`, 🙋 `1`)", tree)
            # Successor S2-01a inherits title/note from superseded S2-01 in roadmap
            self.assertIn("  - ✅ `S2-01a` — ExecutionPort and OMS (E01)", tree)
            self.assertIn(f"  - ▶️ `S2-02` — Portfolio | journal (E02, RETURN R1 `{SHA1[:8]}`)", tree)
            self.assertIn("    - ⛔ `S2-02a` — Replay fixture (blocked)", tree)
            self.assertIn("  - 📋 _Hot-path optimization pass_", tree)
            self.assertIn("  - 📋 `S2-03` — RiskGuard (E03)", tree)
            self.assertIn("- **Stage 3 (`S3`)** — 📋 Research lab (after S2-03)", tree)

            table = report.view_markdown(rad, fmt="table")
            self.assertIn("# Project Status", table)
            self.assertIn("## Stage 2 (`S2`) — `25%` (`1/4`, ⛔ `1`, 🙋 `1`)", table)
            self.assertIn(r"| ▶️ | `S2-02` | Portfolio \| journal | `RETURN R1` | E02 |", table)
            self.assertIn("| ⛔ | ↳ `S2-02a` | Replay fixture | `blocked` |  |", table)
            self.assertIn("| 📋 | — | _Hot-path optimization pass_ | `milestone` |  |", table)

            # CLI --write STATUS.md and --format table --write WORK.md
            status_md = Path(directory) / "STATUS.md"
            work_md = Path(directory) / "WORK.md"
            r_tree = subprocess.run(
                [sys.executable, str(SCRIPT), "view", str(rad), "--write", str(status_md)],
                capture_output=True, text=True,
            )
            self.assertEqual(r_tree.returncode, 0, r_tree.stderr)
            self.assertIn("Generated by rad-ai report.py view", status_md.read_text(encoding="utf-8"))
            self.assertIn("Stage 2 (`S2`)", status_md.read_text(encoding="utf-8"))

            r_table = subprocess.run(
                [sys.executable, str(SCRIPT), "view", str(rad), "--format", "table", "--write", str(work_md)],
                capture_output=True, text=True,
            )
            self.assertEqual(r_table.returncode, 0, r_table.stderr)
            self.assertIn("| Status | ID | Outcome | Review | Note |", work_md.read_text(encoding="utf-8"))

            # Discovery without roadmap.json: natural sorting S1, S2, S10
            (rad / "roadmap.json").unlink()
            (rad / "S10/outcomes").mkdir(parents=True)
            (rad / "S10/outcomes/S10-01.json").write_text(json.dumps({
                "stage": "S10", "id": "S10-01", "state": "ready",
            }), encoding="utf-8")
            discovered = report.view_markdown(rad, fmt="tree")
            self.assertLess(discovered.index("`S2`"), discovered.index("`S10`"))

            # Single-stage directory without roadmap.json
            single = report.view_markdown(rad / "S1", fmt="tree")
            self.assertIn("`S1`", single)
            self.assertIn("acceptance `1/1`", single)

            # Integrity failures: bad done task, parent cycle, escaping path, wrong CLI flags
            (rad / "S10/outcomes/S10-01.json").write_text(json.dumps({
                "stage": "S10", "id": "S10-01", "state": "done",
                "review": {"verdict": "RETURN", "risk": "critical", "reviewer": "independent"},
            }), encoding="utf-8")
            bad_done = subprocess.run([sys.executable, str(SCRIPT), "view", str(rad)], capture_output=True, text=True)
            self.assertEqual(bad_done.returncode, 2)

            (rad / "S10/outcomes/S10-01.json").write_text(json.dumps({
                "stage": "S10", "id": "S10-01", "state": "ready", "parent": "S10-02",
            }), encoding="utf-8")
            (rad / "S10/outcomes/S10-02.json").write_text(json.dumps({
                "stage": "S10", "id": "S10-02", "state": "ready", "parent": "S10-01",
            }), encoding="utf-8")
            bad_cycle = subprocess.run([sys.executable, str(SCRIPT), "view", str(rad / "S10")], capture_output=True, text=True)
            self.assertEqual(bad_cycle.returncode, 2)
            self.assertIn("cycle", bad_cycle.stderr)

            (rad / "roadmap.json").write_text(json.dumps({
                "stages": [{"id": "S1", "path": "../escape"}],
            }), encoding="utf-8")
            bad_escape = subprocess.run([sys.executable, str(SCRIPT), "view", str(rad)], capture_output=True, text=True)
            self.assertEqual(bad_escape.returncode, 2)
            self.assertIn("escapes", bad_escape.stderr)

            bad_flag = subprocess.run([sys.executable, str(SCRIPT), "status", str(rad / "S1/outcomes"), "--format", "table"],
                                      capture_output=True, text=True)
            self.assertEqual(bad_flag.returncode, 2)
            bad_write_dir = subprocess.run([sys.executable, str(SCRIPT), "view", str(rad / "S1"), "--write", str(rad)],
                                           capture_output=True, text=True)
            self.assertEqual(bad_write_dir.returncode, 2)

    def test_view_security_edge_cases_escaping_and_cli_R1_regressions(self):
        with tempfile.TemporaryDirectory() as directory:
            base = Path(directory)
            outside = base / "outside"
            (outside / "outcomes").mkdir(parents=True)
            (outside / "outcomes/O1.json").write_text(json.dumps({
                "stage": "S1", "id": "O1", "title": "LEAKED", "state": "done",
            }), encoding="utf-8")
            (outside / "stage.json").write_text(json.dumps({
                "stage": "S1", "tasks": [{"id": "O1", "title": "LEAKED", "state": "done"}], "decisions": [],
            }), encoding="utf-8")
            (outside / "acceptance.json").write_text(json.dumps({
                "stage": "S1",
                "items": [{"id": "A1", "behavior": "Leaked", "steps": ["S"], "passes": True, "revision": SHA2}],
            }), encoding="utf-8")

            # F1: all symlink and stage-ID traversal vectors must fail closed
            rad_f1 = base / "rad_f1"
            rad_f1.mkdir()
            (rad_f1 / "link_dir").symlink_to(outside)
            (rad_f1 / "link_file.json").symlink_to(outside / "stage.json")
            (rad_f1 / "acc_link.json").symlink_to(outside / "acceptance.json")
            (rad_f1 / "S_out").mkdir()
            (rad_f1 / "S_out/outcomes").symlink_to(outside / "outcomes")
            (rad_f1 / "S_file/outcomes").mkdir(parents=True)
            (rad_f1 / "S_file/outcomes/T1.json").symlink_to(outside / "outcomes/O1.json")
            (rad_f1 / "S_acc/outcomes").mkdir(parents=True)
            (rad_f1 / "S_acc/acceptance.json").symlink_to(outside / "acceptance.json")

            f1_roadmaps = {
                "symlink dir in path": {"stages": [{"id": "S1", "path": "link_dir"}]},
                "symlink file in path": {"stages": [{"id": "S1", "path": "link_file.json"}]},
                "symlink in acceptance": {"stages": [{"id": "S1", "acceptance": "acc_link.json"}]},
                "relative traversal in stage id": {"stages": [{"id": "../outside"}]},
                "absolute path in stage id": {"stages": [{"id": str(outside)}]},
                "symlink outcomes subdir": {"stages": [{"id": "S1", "path": "S_out"}]},
                "symlink outcome file": {"stages": [{"id": "S1", "path": "S_file"}]},
                "symlink stage acceptance.json": {"stages": [{"id": "S1", "path": "S_acc"}]},
            }
            for name, cfg in f1_roadmaps.items():
                (rad_f1 / "roadmap.json").write_text(json.dumps(cfg), encoding="utf-8")
                with self.subTest(f1=name), self.assertRaises(ValueError):
                    report.view_markdown(rad_f1)
            (rad_f1 / "roadmap.json").unlink()

            # F1 auto-discovery: symlinked stage directory outside root rejected
            rad_disc = base / "rad_disc"
            rad_disc.mkdir()
            (rad_disc / "S1").symlink_to(outside)
            with self.assertRaises(ValueError):
                report.view_markdown(rad_disc)

            # F3 + N1: open milestone prevents collapse; failing acceptance prevents collapse; 1 done item preserves meta
            rad_f3 = base / "rad_f3"
            (rad_f3 / "S1/outcomes").mkdir(parents=True)
            for idx in (1, 2):
                (rad_f3 / f"S1/outcomes/T{idx}.json").write_text(json.dumps({
                    "stage": "S1", "id": f"T{idx}", "state": "done",
                }), encoding="utf-8")
            (rad_f3 / "S2/outcomes").mkdir(parents=True)
            (rad_f3 / "S2/outcomes/T1.json").write_text(json.dumps({
                "stage": "S2", "id": "T1", "title": "Solo", "note": "N1", "state": "done",
                "review": {"verdict": "SELF-CHECKED", "risk": "local", "reviewer": "self"},
            }), encoding="utf-8")
            (rad_f3 / "S3/outcomes").mkdir(parents=True)
            for idx in (1, 2):
                (rad_f3 / f"S3/outcomes/T{idx}.json").write_text(json.dumps({
                    "stage": "S3", "id": f"T{idx}", "state": "done",
                }), encoding="utf-8")
            (rad_f3 / "S3/acceptance.json").write_text(json.dumps({
                "stage": "S3",
                "items": [{"id": "A1", "behavior": "Pending", "steps": ["S"], "passes": False}],
            }), encoding="utf-8")
            (rad_f3 / "roadmap.json").write_text(json.dumps({
                "stages": [
                    {"id": "S1", "items": [{"id": "T1"}, {"id": "T2"}, {"kind": "milestone", "title": "Hot-path pass"}]},
                    {"id": "S2"},
                    {"id": "S3"},
                ],
            }), encoding="utf-8")
            tree_f3 = report.view_markdown(rad_f3, fmt="tree")
            self.assertIn("_Hot-path pass_", tree_f3)
            self.assertNotIn("All 2 outcomes closed", tree_f3)
            self.assertIn("Solo (N1, self-checked)", tree_f3)

            # F3: empty outcomes/ + corrupt acceptance.json must fail closed (with and without roadmap.json)
            rad_corrupt = base / "rad_corrupt"
            (rad_corrupt / "S1/outcomes").mkdir(parents=True)
            (rad_corrupt / "S1/acceptance.json").write_text("{corrupt json!!!", encoding="utf-8")
            with self.assertRaises(ValueError):
                report.view_markdown(rad_corrupt)
            (rad_corrupt / "roadmap.json").write_text(json.dumps({"stages": [{"id": "S1"}]}), encoding="utf-8")
            with self.assertRaises(ValueError):
                report.view_markdown(rad_corrupt)

            # F3: flat stage directory with decisions.json (object and list) + 0-task stage preserves 🙋 and acceptance
            for dec_name, dec_payload in (
                ("object", {"stage": "S1", "decisions": [{"id": "D1", "state": "open", "requires_human": True}]}),
                ("list", [{"id": "D1", "state": "open", "requires_human": True}]),
            ):
                rad_flat = base / f"rad_flat_{dec_name}"
                rad_flat.mkdir()
                (rad_flat / "T1.json").write_text(json.dumps({"stage": "S1", "id": "T1", "state": "ready"}), encoding="utf-8")
                (rad_flat / "decisions.json").write_text(json.dumps(dec_payload), encoding="utf-8")
                with self.subTest(flat_decisions=dec_name):
                    out_flat = report.view_markdown(rad_flat, fmt="tree")
                    self.assertIn("🙋 `1`", out_flat)

            rad_zero = base / "rad_zero"
            rad_zero.mkdir()
            (rad_zero / "decisions.json").write_text(json.dumps({
                "stage": "S1", "decisions": [{"id": "D1", "state": "open", "requires_human": True}],
            }), encoding="utf-8")
            (rad_zero / "acceptance.json").write_text(json.dumps({
                "stage": "S1",
                "items": [{"id": "A1", "behavior": "Removed", "steps": ["S"], "passes": False, "removed": "Owner D9"}],
            }), encoding="utf-8")
            zero_tree = report.view_markdown(rad_zero, fmt="tree")
            zero_table = report.view_markdown(rad_zero, fmt="table")
            self.assertNotIn("📋 Planned", zero_tree)
            self.assertIn("acceptance `0/0 (all removed)`", zero_tree)
            self.assertIn("🙋 `1`", zero_tree)
            self.assertIn("acceptance `0/0 (all removed)`", zero_table)
            self.assertNotIn("| Status | ID |", zero_table)

            # F4: markdown table escaping for id with |, backticks, and \*| sequences
            rad_f4 = base / "rad_f4"
            rad_f4.mkdir()
            (rad_f4 / "T1.json").write_text(json.dumps({
                "stage": "S1", "id": "A|B", "title": r"Анализ \| графа & C:\path",
                "note": r"foo\|bar", "state": "active",
            }), encoding="utf-8")
            (rad_f4 / "T2.json").write_text(json.dumps({
                "stage": "S1", "id": "x`y|z", "title": r"two\\|slashes", "state": "ready",
            }), encoding="utf-8")
            table_f4 = report.view_markdown(rad_f4, fmt="table")
            self.assertIn(r"| ▶️ | `A\|B` | Анализ \\\| графа & C:\path | `active` | foo\\\|bar |", table_f4)
            self.assertIn(r"| 📋 | ``x`y\|z`` | two\\\\\|slashes | `ready` |  |", table_f4)

            # C1: invalid commit on abbreviated review and round without verdict rejected identically across status & view
            rad_c1 = base / "rad_c1"
            rad_c1.mkdir()
            for c1_name, payload in (
                ("bad_commit", {"stage": "S1", "id": "T1", "state": "active", "review": {"verdict": "RETURN", "commit": "NOT_A_SHA"}}),
                ("round_without_verdict", {"stage": "S1", "id": "T1", "state": "review", "round": 2}),
            ):
                (rad_c1 / "T1.json").write_text(json.dumps(payload), encoding="utf-8")
                for cmd in (
                    [sys.executable, str(SCRIPT), "status", str(rad_c1)],
                    [sys.executable, str(SCRIPT), "view", str(rad_c1), "--format", "table"],
                    [sys.executable, str(SCRIPT), "view", str(rad_c1), "--format", "tree"],
                ):
                    with self.subTest(c1=c1_name, cmd=cmd[2:]):
                        res = subprocess.run(cmd, capture_output=True, text=True)
                        self.assertEqual(res.returncode, 2)

            # C2: snapshot --write "" and view --write "   " rejected with exit 2 without creating whitespace files
            res_snap_empty = subprocess.run([sys.executable, str(SCRIPT), "snapshot", str(base), "--write", ""],
                                            capture_output=True, text=True)
            self.assertEqual(res_snap_empty.returncode, 2)
            res_view_ws = subprocess.run(
                [sys.executable, str(SCRIPT), "view", str(rad_f4), "--write", "   "],
                cwd=str(base), capture_output=True, text=True,
            )
            self.assertEqual(res_view_ws.returncode, 2)
            self.assertFalse((base / "   ").exists())

            # C3: unknown parent rejected in view without roadmap.json, and oparent inherited by successor with roadmap.json
            rad_c3_bad = base / "rad_c3_bad"
            rad_c3_bad.mkdir()
            (rad_c3_bad / "T1.json").write_text(json.dumps({
                "stage": "S1", "id": "T1", "parent": "NO_SUCH", "state": "ready",
            }), encoding="utf-8")
            with self.assertRaises(ValueError):
                report.view_markdown(rad_c3_bad)

            rad_c3_succ = base / "rad_c3_succ"
            (rad_c3_succ / "S1/outcomes").mkdir(parents=True)
            (rad_c3_succ / "S1/outcomes/P1.json").write_text(json.dumps({"stage": "S1", "id": "P1", "state": "active"}), encoding="utf-8")
            (rad_c3_succ / "S1/outcomes/C1.json").write_text(json.dumps({
                "stage": "S1", "id": "C1", "state": "cancelled", "cancelled_by": "superseded",
            }), encoding="utf-8")
            (rad_c3_succ / "S1/outcomes/C1a.json").write_text(json.dumps({
                "stage": "S1", "id": "C1a", "root_id": "C1", "supersedes": "C1", "state": "ready",
            }), encoding="utf-8")
            (rad_c3_succ / "roadmap.json").write_text(json.dumps({
                "stages": [{"id": "S1", "items": [{"id": "P1"}, {"id": "C1", "title": "Child", "parent": "P1"}]}],
            }), encoding="utf-8")
            tree_c3 = report.view_markdown(rad_c3_succ, fmt="tree")
            self.assertIn("    - 📋 `C1a` — Child", tree_c3)

    def test_view_compact_full_timings_human_and_depends_on(self):
        from datetime import datetime, timezone, timedelta

        tz8 = timezone(timedelta(hours=8))
        now = datetime(2026, 12, 31, 14, 30, 0, tzinfo=tz8)
        with tempfile.TemporaryDirectory() as directory:
            rad = Path(directory) / "rad"
            for sub in ("Z_DONE/outcomes", "A_ACTIVE/outcomes", "B_HUMAN/outcomes", "C_READY/outcomes", "D_PARTIAL/outcomes"):
                (rad / sub).mkdir(parents=True)

            # Completed stage (should collapse to 1 line unless --full)
            (rad / "Z_DONE/outcomes/Z1.json").write_text(json.dumps({
                "stage": "Z_DONE", "id": "Z1", "state": "done", "attempts": 2,
                "title": "Done one",
                "started_at": "2026-12-30T10:00:00+08:00",
                "merged_at": "2026-12-30T11:30:00+08:00",
                "duration_secs": 5400,
                "review": make_accept(outcome="Z1", stage="Z_DONE", round=2),
            }), encoding="utf-8")
            (rad / "Z_DONE/outcomes/Z2.json").write_text(json.dumps({
                "stage": "Z_DONE", "id": "Z2", "state": "done", "attempts": 1,
                "title": "Done two",
                "merged_at": "2026-12-30T12:15:00+08:00",
                "review": make_accept(outcome="Z2", stage="Z_DONE", round=1),
            }), encoding="utf-8")

            # Active stage with depends_on topological order + completed parent hiding children unless --full
            (rad / "A_ACTIVE/outcomes/A_LATE.json").write_text(json.dumps({
                "stage": "A_ACTIVE", "id": "A_LATE", "state": "ready",
                "title": "Depends on first",
                "contract": {"depends_on": ["A_FIRST"]},
            }), encoding="utf-8")
            (rad / "A_ACTIVE/outcomes/A_FIRST.json").write_text(json.dumps({
                "stage": "A_ACTIVE", "id": "A_FIRST", "state": "done", "attempts": 3,
                "title": "Parent done",
                "started_at": "2026-12-31T06:00:00+08:00",
                "merged_at": "2026-12-31T09:18:00+08:00",
                "duration_secs": 11880,
                "review": make_accept(outcome="A_FIRST", stage="A_ACTIVE", round=3),
            }), encoding="utf-8")
            (rad / "A_ACTIVE/outcomes/A_CHILD.json").write_text(json.dumps({
                "stage": "A_ACTIVE", "id": "A_CHILD", "parent": "A_FIRST", "state": "done", "attempts": 1,
                "title": "Hidden child unless full",
                "merged_at": "2026-12-31T08:00:00+08:00",
                "review": make_accept(outcome="A_CHILD", stage="A_ACTIVE", round=1),
            }), encoding="utf-8")
            (rad / "A_ACTIVE/outcomes/A_RUN.json").write_text(json.dumps({
                "stage": "A_ACTIVE", "id": "A_RUN", "state": "active", "attempts": 0,
                "title": "In flight",
                "started_at": "2026-12-31T12:00:00+08:00",
                "contract": {"depends_on": ["A_FIRST"]},
            }), encoding="utf-8")

            # Human-blocked stage (icon must be 🙋 and count toward human)
            (rad / "B_HUMAN/outcomes/H1.json").write_text(json.dumps({
                "stage": "B_HUMAN", "id": "H1", "state": "blocked", "blocked_by": "human",
                "title": "Waiting on owner",
            }), encoding="utf-8")
            (rad / "B_HUMAN/outcomes/T1.json").write_text(json.dumps({
                "stage": "B_HUMAN", "id": "T1", "state": "blocked", "blocked_by": "missing key",
                "title": "Tech blocker",
            }), encoding="utf-8")

            # Pending stage and partially-done idle stage (both must show 📋, not ▶️)
            (rad / "C_READY/outcomes/C1.json").write_text(json.dumps({
                "stage": "C_READY", "id": "C1", "state": "ready", "title": "Queued",
            }), encoding="utf-8")
            (rad / "D_PARTIAL/outcomes/D1.json").write_text(json.dumps({
                "stage": "D_PARTIAL", "id": "D1", "state": "done", "attempts": 1,
                "title": "Done part", "merged_at": "2026-12-31T05:00:00+08:00",
                "review": make_accept(outcome="D1", stage="D_PARTIAL", round=1),
            }), encoding="utf-8")
            (rad / "D_PARTIAL/outcomes/D2.json").write_text(json.dumps({
                "stage": "D_PARTIAL", "id": "D2", "state": "ready", "title": "Waiting part",
            }), encoding="utf-8")

            compact = report.view_markdown(rad, fmt="compact", full=False, now=now)
            lines = compact.splitlines()
            # Stage order: done -> active -> human -> ready
            self.assertEqual(lines[0], "- ✅ Z_DONE (2/2, 100%) 30/12 12:15 (2h15m)")
            self.assertNotIn("Z1", compact)
            self.assertNotIn("Z2", compact)
            self.assertIn("- ▶️ A_ACTIVE (2/4, 50%) (8h30m)", compact)
            self.assertIn("  - ✅ A_FIRST — Parent done — R3, 31/12 09:18 (3h18m)", compact)
            self.assertNotIn("A_CHILD", compact)
            self.assertIn("  - ▶️ A_RUN — In flight — R1 (2h30m)", compact)
            self.assertLess(compact.index("A_FIRST"), compact.index("A_LATE"))
            self.assertIn("- 🙋 B_HUMAN (0/2, 0%, 🙋 1, ⛔ 1)", compact)
            self.assertIn("  - 🙋 H1 — Waiting on owner", compact)
            self.assertIn("  - ⛔ T1 — Tech blocker — missing key", compact)
            self.assertIn("- 📋 C_READY (0/1, 0%)", compact)
            self.assertIn("- 📋 D_PARTIAL (1/2, 50%)", compact)
            self.assertEqual(lines[-1], "Project status (45%) ✅ 5 📋 3 ▶️ 1 ⛔ 1 🙋 1")

            # Status line also counts blocked_by="human" under 🙋 rather than ⛔
            st_line = report.status_line(report.normalize_stage_inputs([str(rad / "B_HUMAN/outcomes")]))
            self.assertEqual(st_line, "B_HUMAN (0%) ✅ 0 📋 0 ▶️ 0 ⛔ 1 🙋 1")

            # --full expands completed stage Z_DONE and completed parent A_FIRST's child A_CHILD
            full_out = report.view_markdown(rad, fmt="compact", full=True, now=now)
            self.assertIn("  - ✅ Z1 — Done one — R2, 30/12 11:30 (1h30m)", full_out)
            # Z2 has no started_at / duration_secs -> must NOT fabricate duration
            self.assertIn("  - ✅ Z2 — Done two — R1, 30/12 12:15", full_out)
            self.assertIn("    - ✅ A_CHILD — Hidden child unless full — R1, 31/12 08:00", full_out)

            # CLI smoke for --format compact, --full, and invalid --full on status
            r_cmp = subprocess.run(
                [sys.executable, str(SCRIPT), "view", str(rad), "--format", "compact"],
                capture_output=True, text=True,
            )
            self.assertEqual(r_cmp.returncode, 0, r_cmp.stderr)
            self.assertNotIn("Z1", r_cmp.stdout)
            r_full = subprocess.run(
                [sys.executable, str(SCRIPT), "view", str(rad), "--format", "compact", "--full"],
                capture_output=True, text=True,
            )
            self.assertEqual(r_full.returncode, 0, r_full.stderr)
            self.assertIn("Z1", r_full.stdout)
            r_bad_full = subprocess.run(
                [sys.executable, str(SCRIPT), "status", str(rad / "Z_DONE/outcomes"), "--full"],
                capture_output=True, text=True,
            )
            self.assertEqual(r_bad_full.returncode, 2)

            # Validation: blocked_by rejected when state != blocked, merged_at < started_at rejected
            (rad / "C_READY/outcomes/C1.json").write_text(json.dumps({
                "stage": "C_READY", "id": "C1", "state": "ready", "blocked_by": "human",
            }), encoding="utf-8")
            with self.assertRaises(ValueError):
                report.view_markdown(rad, fmt="compact")
            (rad / "C_READY/outcomes/C1.json").write_text(json.dumps({
                "stage": "C_READY", "id": "C1", "state": "done",
                "started_at": "2026-12-31T10:00:00+08:00",
                "merged_at": "2026-12-31T09:00:00+08:00",
            }), encoding="utf-8")
            with self.assertRaises(ValueError):
                report.view_markdown(rad, fmt="compact")


if __name__ == "__main__":
    unittest.main()
