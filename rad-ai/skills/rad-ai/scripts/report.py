#!/usr/bin/env python3
"""Validate and format RAD AI status, verdict, completion, acceptance and snapshot records; write no state."""

import argparse
from decimal import Decimal
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import sys


FULL_SHA = re.compile(r"^(?:[0-9a-fA-F]{40}|[0-9a-fA-F]{64})$")
SNAPSHOT_REV = re.compile(r"^snapshot:(?:[0-9a-fA-F]{40}|[0-9a-fA-F]{64}|nogit)\+[0-9a-fA-F]{64}$")
AMENDMENT_PREFIX = re.compile(r"^(step_fix|owner_change):\s+(.+)$")

TASK_STATES = {"ready", "active", "review", "blocked", "done", "cancelled"}
RISK_LEVELS = {"local", "significant", "critical"}
RISK_RANK = {"local": 1, "significant": 2, "critical": 3}
REVIEWER_MODES = {"independent", "self"}
EMBEDDED_REVIEW_FIELDS = {
    "outcome", "verdict", "round", "risk", "reviewer", "commit", "final",
    "findings", "checks", "unchecked", "required_criteria", "reason",
}
TASK_FIELDS = (
    "id", "state", "root_id", "supersedes", "cancelled_by",
    "attempts", "prior_attempts", "budget_spent", "prior_budget_spent",
    "review", *sorted(EMBEDDED_REVIEW_FIELDS),
)

CLI_EPILOG = """Examples:
  report.py snapshot . --path src --path tests
  report.py status docs/rad/outcomes --stage W1
  report.py verdict review-r1.json
  report.py verdict review-r2.json --previous review-r1.json
  report.py complete review-r2.json --previous review-r1.json --acceptance acceptance.json
  report.py acceptance acceptance.json --previous acceptance-base.json
"""


def reject_duplicate_keys(pairs):
    result = {}
    for key, value in pairs:
        if key in result:
            raise ValueError(f"duplicate JSON key: {key}")
        result[key] = value
    return result


def reject_nonfinite(token: str):
    raise ValueError(f"non-finite JSON constant is not allowed: {token}")


def loads_strict(raw: str):
    return json.loads(
        raw,
        object_pairs_hook=reject_duplicate_keys,
        parse_constant=reject_nonfinite,
        parse_float=Decimal,
    )


def load(source: str):
    raw = sys.stdin.read() if source == "-" else Path(source).read_text(encoding="utf-8")
    return loads_strict(raw)


def text(value, label: str) -> str:
    if not isinstance(value, str) or not value or value != value.strip() or any(c in value for c in "\r\n\t"):
        raise ValueError(f"{label} must be nonempty single-line text")
    return value


def revision_id(value, label: str) -> str:
    raw = text(value, label)
    if FULL_SHA.fullmatch(raw) or SNAPSHOT_REV.fullmatch(raw):
        return raw.lower()
    raise ValueError(
        f"{label} must be a full 40/64-hex Git SHA or snapshot:<base|nogit>+<64-hex-sha256>"
    )


def same_revision(left: str, right: str) -> bool:
    return revision_id(left, "revision") == revision_id(right, "revision")


def stage_index(value) -> str:
    stage = text(value, "stage")
    if any(c.isspace() for c in stage):
        raise ValueError("stage must be an index without words or spaces")
    return stage


def nonneg_int(value, label: str) -> int:
    if type(value) is not int or value < 0:
        raise ValueError(f"{label} must be a non-negative integer")
    return value


def nonneg_decimal(value, label: str) -> Decimal:
    if isinstance(value, Decimal):
        dec = value
    elif type(value) is int:
        dec = Decimal(value)
    elif type(value) is float:
        dec = Decimal(str(value))
    else:
        raise ValueError(f"{label} must be a non-negative number")
    if not dec.is_finite() or dec < 0:
        raise ValueError(f"{label} must be a non-negative number")
    return dec


def unique_objects(records, label: str, *, allow_identical: bool = False):
    if not isinstance(records, list):
        raise ValueError(f"{label} must be a list")
    result = {}
    for record in records:
        if not isinstance(record, dict):
            raise ValueError(f"{label} entries must be objects")
        key = text(record.get("id"), f"{label} ID")
        if key in result:
            if not allow_identical or result[key] != record:
                raise ValueError(f"duplicate or conflicting {label} ID: {key}")
        result[key] = record
    return result


def _reconcile_stage(record_stage, explicit_stage, source_label: str):
    if explicit_stage is not None:
        exp = stage_index(explicit_stage)
        if record_stage is not None:
            rec = stage_index(record_stage)
            if rec != exp:
                raise ValueError(f"{source_label}: stage mismatch ({rec} vs --stage {exp})")
        return exp
    return record_stage


def normalize_stage_inputs(sources, explicit_stage=None):
    """Normalize a stage snapshot, directory of outcome JSONs, or explicit list of files."""
    if len(sources) == 1 and sources[0] == "-":
        data = load("-")
        if not isinstance(data, dict):
            raise ValueError("stage snapshot must be an object")
        stage = _reconcile_stage(data.get("stage"), explicit_stage, "stdin")
        return {**data, "stage": stage} if stage is not None else data

    paths = [Path(s) for s in sources]
    if len(paths) == 1 and paths[0].is_file():
        data = load(str(paths[0]))
        if isinstance(data, dict) and "tasks" in data:
            stage = _reconcile_stage(data.get("stage"), explicit_stage, str(paths[0]))
            return {**data, "stage": stage} if stage is not None else data

    files = []
    decisions = []
    detected_stage = stage_index(explicit_stage) if explicit_stage is not None else None
    for path in paths:
        if path.is_dir():
            for child in sorted(path.glob("*.json")):
                if child.name == "decisions.json":
                    dec = load(str(child))
                    if isinstance(dec, dict) and isinstance(dec.get("decisions"), list):
                        if "stage" in dec:
                            st = stage_index(dec["stage"])
                            if detected_stage is not None and st != detected_stage:
                                raise ValueError(f"{child}: stage mismatch ({st} vs {detected_stage})")
                            detected_stage = st
                        decisions.extend(dec["decisions"])
                    elif isinstance(dec, list):
                        decisions.extend(dec)
                    else:
                        raise ValueError(f"{child}: decisions file must be a list or object with decisions")
                else:
                    files.append(child)
        elif path.is_file():
            files.append(path)
        else:
            raise ValueError(f"missing status input: {path}")

    tasks = []
    for file_path in files:
        record = load(str(file_path))
        if not isinstance(record, dict):
            raise ValueError(f"{file_path}: outcome record must be an object")
        if "stage" in record:
            st = stage_index(record["stage"])
            if detected_stage is not None and st != detected_stage:
                raise ValueError(f"{file_path}: stage mismatch ({st} vs {detected_stage})")
            detected_stage = st
        if "tasks" in record:
            if not isinstance(record["tasks"], list):
                raise ValueError(f"{file_path}: tasks must be a list")
            tasks.extend(record["tasks"])
            if "decisions" in record:
                if not isinstance(record["decisions"], list):
                    raise ValueError(f"{file_path}: decisions must be a list")
                decisions.extend(record["decisions"])
            continue
        task = {k: record[k] for k in TASK_FIELDS if k in record}
        tasks.append(task)
        if "decisions" in record:
            if not isinstance(record["decisions"], list):
                raise ValueError(f"{file_path}: decisions must be a list")
            decisions.extend(record["decisions"])

    return {"stage": detected_stage, "tasks": tasks, "decisions": decisions}


def _task_accounting(key: str, task: dict, stage: str):
    """Validate optional attempt/budget accounting and forbid contradictory embedded vs top-level review state."""
    has_nested_review = "review" in task
    top_review_keys = sorted(EMBEDDED_REVIEW_FIELDS.intersection(task.keys()))
    if has_nested_review and top_review_keys:
        raise ValueError(
            f"task {key} mixes nested `review` with top-level review field(s): {', '.join(top_review_keys)}"
        )

    embedded = None
    if has_nested_review:
        if not isinstance(task["review"], dict):
            raise ValueError(f"task {key}: review must be an object")
        embedded = task["review"]
    elif "verdict" in task:
        embedded = task

    embedded_round = 0
    if embedded is not None:
        if "stage" in embedded:
            emb_stage = stage_index(embedded["stage"])
            if emb_stage != stage:
                raise ValueError(f"task {key}: embedded review stage ({emb_stage}) differs from stage ({stage})")
        if "outcome" in embedded:
            emb_outcome = text(embedded["outcome"], f"outcome of review on {key}")
            if emb_outcome != key:
                raise ValueError(f"task {key}: embedded review outcome ({emb_outcome}) differs from task ID ({key})")
        if "round" in embedded:
            _validate_single_review(embedded)
            embedded_round = embedded["round"]
        else:
            v = embedded.get("verdict")
            if v not in {"ACCEPT", "SELF-CHECKED", "RETURN", "UNVERIFIED"}:
                raise ValueError(f"task {key}: invalid verdict {v!r}")
            if "risk" in embedded and embedded["risk"] not in RISK_LEVELS:
                raise ValueError(f"task {key}: invalid risk {embedded['risk']!r}")
            if "reviewer" in embedded and embedded["reviewer"] not in (REVIEWER_MODES | {"none"}):
                raise ValueError(f"task {key}: invalid reviewer {embedded['reviewer']!r}")
            if v == "ACCEPT":
                if embedded.get("reviewer") != "independent":
                    raise ValueError(f"task {key}: ACCEPT requires reviewer: 'independent'")
            elif v == "SELF-CHECKED":
                if embedded.get("risk") != "local" or embedded.get("reviewer") != "self":
                    raise ValueError(
                        f"task {key}: SELF-CHECKED is valid only with risk: 'local' and reviewer: 'self'"
                    )
        if task["state"] == "done":
            verdict = embedded.get("verdict")
            if verdict not in {"ACCEPT", "SELF-CHECKED"}:
                raise ValueError(f"task {key} cannot be done while verdict is {verdict}")
            raw_findings = embedded.get("findings", [])
            if isinstance(raw_findings, list):
                for f in raw_findings:
                    if isinstance(f, dict) and f.get("state") == "open" and f.get("kind") in {"blocking", "correction"}:
                        raise ValueError(
                            f"task {key} cannot be done with open {f.get('kind')} finding {f.get('id', '?')}"
                        )
    elif "findings" in task:
        raw_findings = task["findings"]
        if not isinstance(raw_findings, list):
            raise ValueError(f"task {key}: findings must be a list")
        if task["state"] == "done":
            for f in raw_findings:
                if isinstance(f, dict) and f.get("state") == "open" and f.get("kind") in {"blocking", "correction"}:
                    raise ValueError(
                        f"task {key} cannot be done with open {f.get('kind')} finding {f.get('id', '?')}"
                    )

    prior_attempts = nonneg_int(task["prior_attempts"], f"prior_attempts of {key}") if "prior_attempts" in task else 0
    own_attempts = nonneg_int(task["attempts"], f"attempts of {key}") if "attempts" in task else embedded_round
    if "attempts" in task and embedded_round and own_attempts < embedded_round:
        raise ValueError(f"task {key}: attempts ({own_attempts}) cannot be less than review round ({embedded_round})")
    prior_budget = (
        nonneg_decimal(task["prior_budget_spent"], f"prior_budget_spent of {key}")
        if "prior_budget_spent" in task else Decimal(0)
    )
    own_budget = (
        nonneg_decimal(task["budget_spent"], f"budget_spent of {key}")
        if "budget_spent" in task else Decimal(0)
    )
    return prior_attempts, prior_attempts + own_attempts, prior_budget, prior_budget + own_budget


def status_line(snapshot) -> str:
    if not isinstance(snapshot, dict):
        raise ValueError("stage snapshot must be an object")
    stage = stage_index(snapshot.get("stage"))
    tasks_by_id = unique_objects(snapshot.get("tasks"), "tasks", allow_identical=True)
    if "decisions" not in snapshot:
        raise ValueError("stage snapshot requires a `decisions` list")
    decisions_by_id = unique_objects(snapshot.get("decisions"), "decisions", allow_identical=True)

    superseded = set()
    root_of = {}
    accounting = {}
    for key, task in tasks_by_id.items():
        if task.get("state") not in TASK_STATES:
            raise ValueError(f"invalid task state on {key}: {task.get('state')}")
        root = text(task["root_id"], f"root_id of {key}") if "root_id" in task else key
        root_of[key] = root
        if "cancelled_by" in task:
            cb = text(task["cancelled_by"], f"cancelled_by of {key}")
            if cb not in {"owner", "superseded"}:
                raise ValueError(f"cancelled_by of {key} must be 'owner' or 'superseded'")
            if task["state"] != "cancelled":
                raise ValueError(f"cancelled_by on {key} applies only to cancelled tasks")
        accounting[key] = _task_accounting(key, task, stage)

    for key, task in tasks_by_id.items():
        if "supersedes" not in task:
            continue
        target = text(task["supersedes"], f"supersedes of {key}")
        if target == key:
            raise ValueError(f"task {key} cannot supersede itself")
        if target not in tasks_by_id:
            raise ValueError(f"task {key} supersedes unknown task {target}")
        if tasks_by_id[target]["state"] != "cancelled":
            raise ValueError(f"superseded task {target} must be cancelled")
        if root_of[key] != root_of[target]:
            raise ValueError(f"successor {key} must inherit root_id {root_of[target]} from {target}")

        seen = {key}
        cursor = target
        while "supersedes" in tasks_by_id[cursor]:
            nxt = text(tasks_by_id[cursor]["supersedes"], f"supersedes of {cursor}")
            if nxt in seen:
                raise ValueError(f"cycle detected in supersedes chain at {nxt}")
            if nxt not in tasks_by_id:
                raise ValueError(f"task {cursor} supersedes unknown task {nxt}")
            seen.add(nxt)
            cursor = nxt

        succ_prior_att, _, succ_prior_bud, _ = accounting[key]
        _, targ_total_att, _, targ_total_bud = accounting[target]
        if targ_total_att > 0 and succ_prior_att < targ_total_att:
            raise ValueError(
                f"successor {key} must inherit prior_attempts >= {targ_total_att} from superseded {target}"
            )
        if targ_total_bud > 0 and succ_prior_bud < targ_total_bud:
            raise ValueError(
                f"successor {key} must inherit prior_budget_spent >= {targ_total_bud} from superseded {target}"
            )
        superseded.add(target)

    for key, task in tasks_by_id.items():
        if task["state"] != "cancelled":
            continue
        is_owner = task.get("cancelled_by") == "owner"
        if is_owner and key in superseded:
            raise ValueError(f"owner-cancelled task {key} cannot also have a successor")
        if not is_owner and key not in superseded:
            raise ValueError(
                f"cancelled task {key} requires a successor via `supersedes` or `cancelled_by: \"owner\"`"
            )

    for key, decision in decisions_by_id.items():
        if decision.get("state") not in {"open", "resolved"} or type(decision.get("requires_human")) is not bool:
            raise ValueError(f"decision {key} requires open/resolved state and boolean requires_human")

    eligible = [task for task in tasks_by_id.values() if task["state"] != "cancelled"]
    total = len(eligible)
    done = sum(task["state"] == "done" for task in eligible)
    active = sum(task["state"] in {"active", "review"} for task in eligible)
    blocked = sum(task["state"] == "blocked" for task in eligible)
    waiting = total - done - active - blocked
    human = sum(d["state"] == "open" and d["requires_human"] for d in decisions_by_id.values())
    percent = (200 * done + total) // (2 * total) if total else 0
    stop = f" ⛔ {blocked}" if blocked else ""
    return f"{stage} ({percent}%) ✅ {done} 📋 {waiting} ⚙️ {active}{stop} 🙋 {human}"


def findings_of(record, round_number: int):
    findings_map = unique_objects(record.get("findings"), "findings", allow_identical=False)
    for key, finding in findings_map.items():
        kind, state = finding.get("kind"), finding.get("state")
        if not isinstance(kind, str) or kind not in {"blocking", "correction", "note"}:
            raise ValueError(f"finding {key}: kind must be blocking, correction or note")
        if not isinstance(state, str) or state not in {"open", "resolved"}:
            raise ValueError(f"finding {key}: state must be open or resolved")
        if "round" in finding:
            if type(finding["round"]) is not int or finding["round"] < 1:
                raise ValueError(f"finding {key}: round must be a positive integer")
            if finding["round"] > round_number:
                raise ValueError(f"finding {key}: round cannot exceed review round")
        f_round = finding.get("round", round_number)
        if kind == "blocking":
            text(finding.get("requirement"), f"violated requirement of {key}")
            text(finding.get("reproduction"), f"reproduction of {key}")
        if kind == "correction":
            text(finding.get("check"), f"correction check of {key}")
            if state == "open":
                for forbidden in ("result", "revision", "closed_round"):
                    if forbidden in finding:
                        raise ValueError(f"open correction {key} must not carry `{forbidden}`")
            else:
                revision_id(finding.get("revision"), f"revision closing correction {key}")
                if finding.get("result") != "pass":
                    raise ValueError(f"resolved correction {key} must record result as pass")
                if "closed_round" in finding:
                    cr = finding["closed_round"]
                    if type(cr) is not int or cr < f_round or cr > round_number:
                        raise ValueError(f"finding {key}: closed_round must be within [{f_round}, {round_number}]")
    return findings_map


def checks_of(record):
    checks = record.get("checks")
    if not isinstance(checks, list) or not all(isinstance(check, dict) for check in checks):
        raise ValueError("checks must be a list of objects")
    for idx, check in enumerate(checks):
        label = check.get("id") or f"checks[{idx}]"
        text(check.get("command"), f"command of {label}")
        revision_id(check.get("revision"), f"revision of {label}")
        result = check.get("result")
        if result not in {"pass", "fail"}:
            raise ValueError(f"result of {label} must be pass or fail")
        has_exit = "exit" in check
        has_expected = "expected_exit" in check
        if has_expected and not has_exit:
            raise ValueError(f"{label}: expected_exit requires integer exit")
        if has_exit:
            if type(check["exit"]) is not int:
                raise ValueError(f"{label}: exit must be an integer")
            expected = check.get("expected_exit", 0)
            if type(expected) is not int:
                raise ValueError(f"{label}: expected_exit must be an integer")
            if result == "pass" and check["exit"] != expected:
                raise ValueError(
                    f"{label}: exit {check['exit']} vs expected_exit {expected} contradicts result pass"
                )
            if result == "fail" and check["exit"] == expected and not check.get("observed"):
                raise ValueError(
                    f"{label}: result fail with matching exit {check['exit']} requires `observed` explaining the failure"
                )
        if type(check.get("required", True)) is not bool:
            raise ValueError(f"{label}: required must be boolean")
        if "observed" in check:
            text(check["observed"], f"observed output of {label}")
        if "covers" in check:
            covers = check["covers"]
            if not isinstance(covers, list) or not covers:
                raise ValueError(f"{label}: covers must be a nonempty list of criterion IDs")
            for cid in covers:
                text(cid, f"criterion ID in covers of {label}")
    return checks


def required_unchecked(record):
    unchecked = record.get("unchecked", [])
    if not isinstance(unchecked, list):
        raise ValueError("unchecked must be a list")
    required = []
    for entry in unchecked:
        if isinstance(entry, str):
            required.append(text(entry, "unchecked condition"))
        elif isinstance(entry, dict) and type(entry.get("required")) is bool:
            condition = text(entry.get("condition"), "unchecked condition")
            if entry["required"]:
                required.append(condition)
            else:
                text(entry.get("contract_ref"), f"contract_ref waiving unchecked condition '{condition}'")
        else:
            raise ValueError("unchecked entries are text or objects with condition and boolean required")
    return required


def required_criteria_of(record):
    if "required_criteria" not in record:
        return None
    raw = record["required_criteria"]
    if not isinstance(raw, list) or not raw:
        raise ValueError("required_criteria must be a nonempty list of criterion IDs")
    seen = set()
    result = []
    for cid in raw:
        val = text(cid, "required criterion ID")
        if val in seen:
            raise ValueError(f"duplicate required criterion ID: {val}")
        seen.add(val)
        result.append(val)
    return result


def validate_optional_review_fields(record, round_number: int):
    if "outcome" in record:
        text(record["outcome"], "outcome")
    if "stage" in record:
        stage_index(record["stage"])
    if "commit" in record:
        revision_id(record["commit"], "commit")
    if "final" in record:
        revision_id(record["final"], "final revision")
    if "risk" in record and record["risk"] not in RISK_LEVELS:
        raise ValueError("risk must be local, significant or critical")
    if "reviewer" in record and record["reviewer"] not in (REVIEWER_MODES | {"none"}):
        raise ValueError("reviewer must be independent, self or none")
    if "findings" in record:
        findings_of(record, round_number)
    if "checks" in record:
        checks_of(record)
    if "unchecked" in record:
        required_unchecked(record)
    if "required_criteria" in record:
        required_criteria_of(record)
    if "reason" in record:
        text(record["reason"], "reason")


def _passing_required_covered_criteria(record) -> set[str]:
    """Return criterion IDs covered by required passing checks on the accepted commit."""
    commit = revision_id(record["commit"], "commit")
    covered = set()
    for check in record.get("checks", []):
        if check.get("required", True) and check["result"] == "pass" and same_revision(check["revision"], commit):
            covered.update(check.get("covers", []))
    return covered


def _all_declared_criteria(record) -> set[str]:
    """All criteria referenced by a record via required_criteria or check covers."""
    result = set(required_criteria_of(record) or [])
    for check in record.get("checks", []):
        if isinstance(check, dict):
            result.update(check.get("covers", []))
    return result


def _validate_single_review(record):
    if not isinstance(record, dict):
        raise ValueError("review must be an object")
    if "score" in record:
        raise ValueError("reviews carry no score; classify findings as blocking, correction or note")
    verdict, round_number = record.get("verdict"), record.get("round")
    if type(round_number) is not int or round_number < 1:
        raise ValueError("round must be a positive integer")
    if "outcome" in record:
        text(record["outcome"], "outcome")
    if "stage" in record:
        stage_index(record["stage"])

    if verdict == "UNVERIFIED":
        validate_optional_review_fields(record, round_number)
        findings = findings_of(record, round_number) if "findings" in record else {}
        if any(f["kind"] == "blocking" and f["state"] == "open" for f in findings.values()):
            raise ValueError("UNVERIFIED cannot carry an open blocking defect; emit RETURN with unchecked conditions")
        has_reason = "reason" in record
        has_unchecked = bool(required_unchecked(record)) if "unchecked" in record else False
        if not has_reason and not has_unchecked:
            raise ValueError("UNVERIFIED requires a nonempty `reason` or at least one required `unchecked` condition")
        return f"UNVERIFIED R{round_number}", findings

    if verdict not in {"ACCEPT", "SELF-CHECKED", "RETURN"}:
        raise ValueError("review requires ACCEPT, SELF-CHECKED, RETURN or UNVERIFIED")

    if "final" in record:
        revision_id(record["final"], "final revision")
    if "risk" in record and record["risk"] not in RISK_LEVELS:
        raise ValueError("risk must be local, significant or critical")
    if "reviewer" in record and record["reviewer"] not in REVIEWER_MODES:
        raise ValueError("reviewer must be independent or self")

    findings = findings_of(record, round_number)
    open_findings = [f for f in findings.values() if f["state"] == "open"]
    blocking = sum(f["kind"] == "blocking" for f in open_findings)
    corrections = sum(f["kind"] == "correction" for f in open_findings)

    if verdict == "RETURN":
        validate_optional_review_fields(record, round_number)
        if not blocking:
            raise ValueError("RETURN names an open blocking defect; corrections and notes never return an outcome")
        return f"RETURN R{round_number} (blocking {blocking}, corrections {corrections})", findings

    risk = record.get("risk")
    if risk not in RISK_LEVELS:
        raise ValueError(f"{verdict} requires `risk` in local, significant or critical")
    reviewer = record.get("reviewer")
    if verdict == "ACCEPT":
        if reviewer != "independent":
            raise ValueError("ACCEPT requires `reviewer: \"independent\"`; use SELF-CHECKED for local self-review")
    else:
        if reviewer != "self" or risk != "local":
            raise ValueError("SELF-CHECKED is valid only with `risk: \"local\"` and `reviewer: \"self\"`")

    commit = revision_id(record.get("commit"), "commit")
    checks = checks_of(record)
    if blocking:
        raise ValueError(f"{verdict} cannot leave a blocking defect open")
    required = [check for check in checks if check.get("required", True)]
    if not required or any(check["result"] != "pass" or not same_revision(check["revision"], commit)
                           for check in required):
        raise ValueError(f"{verdict} requires passing required checks on the accepted revision")
    if required_unchecked(record):
        raise ValueError(f"{verdict} cannot leave a required condition unchecked")

    criteria = _all_declared_criteria(record)
    if criteria:
        covered = _passing_required_covered_criteria(record)
        missing = sorted(criteria - covered)
        if missing:
            raise ValueError(
                f"{verdict} leaves declared criteria uncovered by passing required checks: {', '.join(missing)}"
            )

    return f"{verdict} R{round_number} (blocking {blocking}, corrections {corrections})", findings


def _replay_review_history(record, previous):
    """Replay review history as an explicit obligation state machine across rounds."""
    chain = [*(previous or []), record]
    final_round = record["round"]
    parsed = [_validate_single_review(entry) for entry in chain]

    # Single-record fast path
    if len(chain) == 1:
        return {
            "prior_resolved": {},
            "seen_rounds": set(),
            "obligated_criteria": _all_declared_criteria(record),
            "stage": stage_index(record["stage"]) if "stage" in record else None,
        }

    # Explicit accumulated state across the whole chain
    outcome = None
    stage = None
    highest_risk = None
    current_round = None
    seen_rounds = set()
    round_meta = {}          # round -> {"had_return": bool, "return_commit": str|None,
                             #           "accepted_commit": str|None, "had_open_corrections": bool}
    declared_required = set()   # explicitly declared in required_criteria across history
    obligated_criteria = set()  # union of required_criteria and check covers across history
    tracked_findings = {}       # fid -> {"kind": str, "requirement": str|None, "check": str|None}
    prior_resolved = {}         # fid -> {"revision": str, "max_round": int, "explicit_closed_round": int|None}
    latest_correction_state = {}  # fid -> (state, revision|None, explicit_closed_round|None)

    for idx, (entry, (_, findings_map)) in enumerate(zip(chain, parsed)):
        entry_outcome = text(entry.get("outcome"), f"outcome of history[{idx}] (required for multi-record history)")
        if outcome is None:
            outcome = entry_outcome
        elif entry_outcome != outcome:
            raise ValueError(f"review history mixes outcomes ({entry_outcome} vs {outcome})")

        if "stage" in entry:
            entry_stage = stage_index(entry["stage"])
            if stage is None:
                stage = entry_stage
            elif entry_stage != stage:
                raise ValueError(f"review history mixes stages ({entry_stage} vs {stage})")

        if "risk" in entry:
            rk = entry["risk"]
            if highest_risk is not None and RISK_RANK[rk] < RISK_RANK[highest_risk]:
                raise ValueError(
                    f"risk cannot be downgraded from {highest_risk} to {rk} in R{entry['round']}"
                )
            if highest_risk is None or RISK_RANK[rk] > RISK_RANK[highest_risk]:
                highest_risk = rk

        r = entry["round"]
        verdict = entry["verdict"]
        entry_commit = revision_id(entry["commit"], "commit") if "commit" in entry else None
        has_open_corrections = any(
            f["kind"] == "correction" and f["state"] == "open" for f in findings_map.values()
        )

        if current_round is None:
            current_round = r
            round_meta[r] = {
                "had_return": False, "return_commit": None,
                "accepted_commit": None, "had_open_corrections": False,
            }
        elif r < current_round:
            raise ValueError(f"review round decreased from R{current_round} to R{r}")
        elif r > current_round:
            prev_meta = round_meta[current_round]
            if not prev_meta["had_return"]:
                raise ValueError(f"round advanced from R{current_round} to R{r} without a preceding RETURN")
            if r != current_round + 1:
                raise ValueError(f"review round skipped from R{current_round} to R{r}")
            # Leaving current_round (< final_round): lock any corrections resolved in that completed round
            if current_round < final_round:
                for fid, (st, rev, exp_cr) in latest_correction_state.items():
                    if st == "resolved" and rev is not None and fid not in prior_resolved:
                        prior_resolved[fid] = {
                            "revision": rev,
                            "max_round": current_round,
                            "explicit_closed_round": exp_cr,
                        }
            seen_rounds.add(current_round)
            current_round = r
            round_meta[r] = {
                "had_return": False, "return_commit": None,
                "accepted_commit": None, "had_open_corrections": False,
            }

        rm = round_meta[r]
        if verdict == "RETURN":
            if rm["accepted_commit"] is not None:
                # Allowed only when a post-acceptance correction-delta check finds a new blocking defect
                if not rm["had_open_corrections"]:
                    raise ValueError(
                        f"cannot emit RETURN in R{r} after clean acceptance with no open corrections"
                    )
                rm["accepted_commit"] = None
                rm["had_return"] = True
                rm["return_commit"] = entry_commit
            else:
                if rm["return_commit"] is not None and entry_commit is not None and entry_commit != rm["return_commit"]:
                    raise ValueError(f"new candidate revision after RETURN R{r} must advance to R{r + 1}")
                rm["had_return"] = True
                if entry_commit is not None:
                    rm["return_commit"] = entry_commit
        elif verdict in {"ACCEPT", "SELF-CHECKED"}:
            if rm["had_return"]:
                raise ValueError(f"cannot emit {verdict} in R{r} after RETURN R{r}; resubmit as R{r + 1}")
            if rm["accepted_commit"] is not None and entry_commit != rm["accepted_commit"]:
                raise ValueError(f"accepted commit changed within R{r} without a new review round")
            rm["accepted_commit"] = entry_commit
            if has_open_corrections:
                rm["had_open_corrections"] = True
        else:  # UNVERIFIED
            if rm["had_return"] and rm["return_commit"] is not None and entry_commit is not None:
                if entry_commit != rm["return_commit"]:
                    raise ValueError(f"new candidate revision after RETURN R{r} must advance to R{r + 1}")

        # Criteria obligations: track explicit required_criteria separately from total obligated coverage
        entry_req = set(required_criteria_of(entry) or [])
        if declared_required and entry_req and not declared_required.issubset(entry_req):
            dropped = sorted(declared_required - entry_req)
            raise ValueError(f"required_criteria dropped earlier criteria in R{r}: {', '.join(dropped)}")
        declared_required.update(entry_req)
        obligated_criteria.update(_all_declared_criteria(entry))
        if verdict in {"ACCEPT", "SELF-CHECKED"} and obligated_criteria:
            covered = _passing_required_covered_criteria(entry)
            missing = sorted(obligated_criteria - covered)
            if missing:
                raise ValueError(
                    f"{verdict} R{r} leaves obligated criteria uncovered by passing required checks: {', '.join(missing)}"
                )

        # Finding continuity & immutable definitions
        for fid, meta in tracked_findings.items():
            if fid not in findings_map:
                raise ValueError(f"{meta['kind']} finding {fid} disappeared in R{r}")
            cf = findings_map[fid]
            if cf["kind"] != meta["kind"]:
                raise ValueError(f"finding {fid} changed kind from {meta['kind']} to {cf['kind']}")
            if meta["kind"] == "correction" and cf["check"] != meta["check"]:
                raise ValueError(f"correction {fid} altered its verification check across rounds")
            if meta["kind"] == "blocking" and cf["requirement"] != meta["requirement"]:
                raise ValueError(f"blocking defect {fid} altered its requirement across rounds")

        for fid, cf in findings_map.items():
            if cf["kind"] in {"blocking", "correction"} and fid not in tracked_findings:
                tracked_findings[fid] = {
                    "kind": cf["kind"],
                    "requirement": cf.get("requirement"),
                    "check": cf.get("check"),
                }
            if cf["kind"] == "correction":
                if fid in prior_resolved:
                    pr = prior_resolved[fid]
                    if cf["state"] != "resolved" or not same_revision(cf["revision"], pr["revision"]):
                        raise ValueError(
                            f"correction {fid} resolved in an earlier round cannot change its closing revision"
                        )
                    if "closed_round" in cf:
                        if pr["explicit_closed_round"] is not None and cf["closed_round"] != pr["explicit_closed_round"]:
                            raise ValueError(
                                f"correction {fid} altered its recorded closed_round "
                                f"({pr['explicit_closed_round']} -> {cf['closed_round']})"
                            )
                        if cf["closed_round"] > pr["max_round"]:
                            raise ValueError(
                                f"correction {fid} already resolved by R{pr['max_round']} "
                                f"cannot record closed_round {cf['closed_round']}"
                            )
                        if pr["explicit_closed_round"] is None:
                            pr["explicit_closed_round"] = cf["closed_round"]
                latest_correction_state[fid] = (
                    cf["state"],
                    cf["revision"].lower() if cf["state"] == "resolved" else None,
                    cf.get("closed_round") if cf["state"] == "resolved" else None,
                )
            elif cf["kind"] == "blocking" and verdict in {"ACCEPT", "SELF-CHECKED"} and cf["state"] != "resolved":
                raise ValueError(f"blocking defect {fid} must be resolved before {verdict}")

    return {
        "prior_resolved": {fid: pr["revision"] for fid, pr in prior_resolved.items()},
        "seen_rounds": seen_rounds,
        "obligated_criteria": obligated_criteria,
        "stage": stage,
    }


def verdict_line(record, previous=None) -> str:
    """Validate and format a review record, replaying full history when --previous is provided."""
    line, _ = _validate_single_review(record)
    if previous:
        _replay_review_history(record, previous)
    return line


def closure_line(record, previous=None, acceptance=None) -> str:
    """Validate formal completion: accepted verdict, round history, closed corrections and acceptance coverage."""
    line, findings = _validate_single_review(record)
    verdict = record.get("verdict")
    if verdict not in {"ACCEPT", "SELF-CHECKED"}:
        raise ValueError(f"only an ACCEPT or SELF-CHECKED outcome can be complete: {line}")

    round_number = record["round"]
    state = _replay_review_history(record, previous)
    if round_number > 1:
        expected_rounds = set(range(1, round_number))
        if not expected_rounds.issubset(state["seen_rounds"]):
            missing = sorted(expected_rounds - state["seen_rounds"])
            missing_text = ", ".join(f"R{r}" for r in missing)
            raise ValueError(
                f"multi-round completion requires --previous review records for earlier rounds (missing: {missing_text})"
            )

    commit = revision_id(record["commit"], "commit")
    final = revision_id(record.get("final", commit), "final revision")
    prior_resolved = state["prior_resolved"]
    corrections = [f for f in findings.values() if f["kind"] == "correction"]

    closed_in_final_round = []
    for finding in corrections:
        fid = finding["id"]
        if finding["state"] == "open":
            raise ValueError(f"correction {fid} is open; run its check: {finding['check']}")
        if fid in prior_resolved:
            if not same_revision(finding["revision"], prior_resolved[fid]):
                raise ValueError(f"earlier-resolved correction {fid} changed its recorded revision")
            continue
        if not same_revision(finding["revision"], final):
            raise ValueError(
                f"correction {fid} was not closed on the final revision; "
                "set `final` to the revision produced by the correction fixes"
            )
        closed_in_final_round.append(finding)

    if not same_revision(final, commit) and not closed_in_final_round:
        raise ValueError("`final` differs from the accepted revision without a post-acceptance correction fix")

    obligated = state["obligated_criteria"]
    if obligated and acceptance is None:
        raise ValueError(
            "outcomes with `required_criteria` or check `covers` require `--acceptance <acceptance.json>` on complete"
        )
    if acceptance is not None:
        items = acceptance_items(acceptance, "acceptance list")
        acc_stage = stage_index(acceptance.get("stage"))
        rec_stage = state["stage"]
        if rec_stage is not None and acc_stage != rec_stage:
            raise ValueError(f"acceptance list stage ({acc_stage}) differs from review stage ({rec_stage})")
        for cid in sorted(obligated):
            if cid not in items:
                raise ValueError(f"criterion {cid} is missing from acceptance list")
            item = items[cid]
            if "removed" in item:
                raise ValueError(f"criterion {cid} was removed from acceptance list and cannot be completed")
            if not item["passes"]:
                raise ValueError(f"criterion {cid} is not marked passing in acceptance list")
            if not (same_revision(item["revision"], commit) or same_revision(item["revision"], final)):
                raise ValueError(
                    f"criterion {cid} passed on {item['revision']}, which matches neither commit nor final revision"
                )

    suffix = " [self]" if verdict == "SELF-CHECKED" else ""
    return f"COMPLETE R{round_number}{suffix}"


def parse_amendment(entry, key: str):
    if isinstance(entry, str):
        raw = text(entry, f"amendment of {key}")
        match = AMENDMENT_PREFIX.match(raw)
        if not match:
            raise ValueError(f"amendment of {key} must begin with 'step_fix: ' or 'owner_change: '")
        return match.group(1), ("str", match.group(1), raw)
    if isinstance(entry, dict):
        kind = entry.get("kind")
        if kind not in {"step_fix", "owner_change"}:
            raise ValueError(f"amendment kind of {key} must be 'step_fix' or 'owner_change'")
        ref = text(entry.get("ref"), f"amendment ref of {key}")
        reason = text(entry.get("reason"), f"amendment reason of {key}")
        return kind, ("obj", kind, ref, reason)
    raise ValueError(f"amendment of {key} must be a prefixed string or structured object")


def amendments_of(item, key: str):
    if "amended" not in item:
        return []
    amended = item["amended"]
    if not isinstance(amended, list) or not amended:
        raise ValueError(f"`amended` of {key} must be a nonempty list of typed amendments")
    parsed = [parse_amendment(entry, key) for entry in amended]
    canonical = [canon for _, canon in parsed]
    if len(set(canonical)) != len(canonical):
        raise ValueError(f"duplicate amendment entry on {key}")
    return parsed


def acceptance_items(value, label: str):
    if not isinstance(value, dict) or not isinstance(value.get("items"), list) or not value["items"]:
        raise ValueError(f"{label} must be an object with a nonempty `items` list")
    items = {}
    for item in value["items"]:
        if not isinstance(item, dict):
            raise ValueError(f"{label} items must be objects")
        key = text(item.get("id"), "acceptance item ID")
        if key in items:
            raise ValueError(f"duplicate acceptance item ID: {key}")
        text(item.get("behavior"), f"behavior of {key}")
        steps = item.get("steps")
        if not isinstance(steps, list) or not steps:
            raise ValueError(f"acceptance item {key} needs the steps a user performs")
        for step in steps:
            text(step, f"step of {key}")
        if type(item.get("passes")) is not bool:
            raise ValueError(f"acceptance item {key} needs boolean `passes`")
        if item["passes"]:
            revision_id(item.get("revision"), f"revision on which {key} was accepted")
        elif "revision" in item:
            revision_id(item["revision"], f"revision on {key}")
        if "removed" in item:
            text(item["removed"], f"owner decision removing {key}")
            if item["passes"]:
                raise ValueError(f"removed acceptance item {key} cannot pass")
        amendments_of(item, key)
        items[key] = item
    return items


def acceptance_line(current, previous=None) -> str:
    """Count passing active acceptance items and enforce append-only typed history across ordered snapshots."""
    curr_items = acceptance_items(current, "acceptance list")
    stage = stage_index(current.get("stage"))
    if previous is None:
        snapshots = []
    elif isinstance(previous, (list, tuple)):
        if not previous or not all(isinstance(p, dict) for p in previous):
            raise ValueError("previous acceptance snapshots must be a nonempty list of objects")
        snapshots = list(previous)
    elif isinstance(previous, dict):
        snapshots = [previous]
    else:
        raise ValueError("previous acceptance snapshot must be an object or list of objects")

    chain = [*snapshots, current]
    parsed_chain = [(stage_index(s.get("stage")), acceptance_items(s, "acceptance snapshot")) for s in chain]

    known_revisions = {}
    invalidated_revisions = {}
    for key, item in parsed_chain[0][1].items():
        if "revision" in item:
            known_revisions.setdefault(key, set()).add(item["revision"].lower())

    for idx in range(1, len(parsed_chain)):
        older_stage, older_items = parsed_chain[idx - 1]
        newer_stage, newer_items = parsed_chain[idx]
        if older_stage != newer_stage:
            raise ValueError("acceptance snapshots belong to different stages")
        for key, old in older_items.items():
            if key not in newer_items:
                raise ValueError(f"acceptance item {key} was deleted; record an owner removal in `removed` instead")
            new = newer_items[key]
            if "removed" in old and new.get("removed") != old["removed"]:
                raise ValueError(f"removed acceptance item {key} cannot be restored or have `removed` rewritten")
            old_am = amendments_of(old, key)
            new_am = amendments_of(new, key)
            old_canon = [c for _, c in old_am]
            new_canon = [c for _, c in new_am]
            if new_canon[:len(old_canon)] != old_canon:
                raise ValueError(f"amendment history of acceptance item {key} was rewritten or snapshots are out of order")
            added_am = new_am[len(old_am):]
            behavior_changed = new["behavior"] != old["behavior"]
            steps_changed = new["steps"] != old["steps"]
            reworded = behavior_changed or steps_changed

            if reworded:
                if not added_am:
                    raise ValueError(
                        f"acceptance item {key} was reworded; append a typed amendment (`step_fix:` or `owner_change:`) to `amended`"
                    )
                if behavior_changed and not any(kind == "owner_change" for kind, _ in added_am):
                    raise ValueError(
                        f"acceptance item {key} changed `behavior`; only an `owner_change` amendment may alter behavior"
                    )
                prev_revs = set(known_revisions.get(key, set()))
                if "revision" in old:
                    prev_revs.add(old["revision"].lower())
                invalidated_revisions.setdefault(key, set()).update(prev_revs)
            elif added_am:
                raise ValueError(f"acceptance item {key} appends to `amended` without changing behavior or steps")

            if new["passes"] and new["revision"].lower() in invalidated_revisions.get(key, set()):
                raise ValueError(
                    f"acceptance item {key} cannot pass on revision {new['revision']} invalidated by a wording change"
                )
        for key, item in newer_items.items():
            if "revision" in item:
                known_revisions.setdefault(key, set()).add(item["revision"].lower())

    active = [item for item in curr_items.values() if "removed" not in item]
    if not active:
        return f"{stage} acceptance 0/0 (all removed)"
    passing = sum(item["passes"] for item in active)
    return f"{stage} acceptance {passing}/{len(active)}"


def _normalize_scoped_path(ws: Path, raw: str) -> Path:
    """Resolve scoped path inside workspace without dereferencing a final symlink target."""
    if not raw or Path(raw).is_absolute():
        raise ValueError(f"scoped path must be a nonempty relative path: {raw!r}")
    joined = Path(os.path.normpath(str(ws / raw)))
    if not joined.is_relative_to(ws):
        raise ValueError(f"scoped path escapes workspace: {raw}")
    if joined == ws:
        return ws
    parent = joined.parent
    if parent.exists() and not parent.resolve().is_relative_to(ws):
        raise ValueError(f"scoped path parent escapes workspace: {raw}")
    return joined


def _collect_non_git_entries(ws: Path, base_target: Path) -> list[str]:
    """Collect regular files and symlinks (including symlinks to directories) without following symlinks."""
    entries = []
    if base_target.is_symlink():
        entries.append(base_target.relative_to(ws).as_posix())
        return entries
    if base_target.is_dir():
        for dirpath, dirnames, filenames in os.walk(base_target, followlinks=False):
            dp = Path(dirpath)
            # Prune .git and record directory symlinks directly as symlink entries
            kept_dirs = []
            for d in sorted(dirnames):
                if d == ".git":
                    continue
                sub = dp / d
                if sub.is_symlink():
                    entries.append(sub.relative_to(ws).as_posix())
                else:
                    kept_dirs.append(d)
            dirnames[:] = kept_dirs
            for fn in sorted(filenames):
                entries.append((dp / fn).relative_to(ws).as_posix())
    elif base_target.exists():
        entries.append(base_target.relative_to(ws).as_posix())
    else:
        entries.append(base_target.relative_to(ws).as_posix())
    return entries


def _hash_path_entry(hasher, root: Path, rel_posix: str):
    full = root / rel_posix
    hasher.update(rel_posix.encode("utf-8"))
    hasher.update(b"\0")
    if full.is_symlink():
        hasher.update(b"L\0")
        hasher.update(os.readlink(full).encode("utf-8", errors="surrogateescape"))
        hasher.update(b"\0")
    elif full.is_file():
        data = full.read_bytes()
        mode = "X" if os.access(full, os.X_OK) else "F"
        hasher.update(f"{mode}:{len(data)}\0".encode("ascii"))
        hasher.update(data)
        hasher.update(b"\0")
    else:
        hasher.update(b"D\0")


def compute_snapshot(workspace: Path, scoped_paths=None) -> str:
    """Compute a deterministic revision ID: clean Git HEAD SHA, or snapshot:<base|nogit>+<sha256>."""
    ws = workspace.resolve()
    if not ws.is_dir():
        raise ValueError(f"snapshot workspace is not a directory: {ws}")

    inside_git = subprocess.run(
        ["git", "-C", str(ws), "rev-parse", "--is-inside-work-tree"],
        capture_output=True, text=True,
    )
    if inside_git.returncode == 0 and inside_git.stdout.strip() == "true":
        top_proc = subprocess.run(
            ["git", "-C", str(ws), "rev-parse", "--show-toplevel"],
            capture_output=True, text=True,
        )
        if top_proc.returncode != 0:
            raise ValueError(top_proc.stderr.strip() or "git rev-parse --show-toplevel failed")
        git_root = Path(top_proc.stdout.strip()).resolve()
        ws_rel = ws.relative_to(git_root)

        head_proc = subprocess.run(
            ["git", "-C", str(git_root), "rev-parse", "--verify", "HEAD"],
            capture_output=True, text=True,
        )
        base = head_proc.stdout.strip().lower() if head_proc.returncode == 0 else "nogit"

        git_pathspecs = []
        if scoped_paths:
            for raw in scoped_paths:
                candidate = _normalize_scoped_path(ws, raw)
                rel_git = candidate.relative_to(git_root)
                git_pathspecs.append("." if rel_git == Path(".") else rel_git.as_posix())
        elif ws_rel != Path("."):
            git_pathspecs.append(ws_rel.as_posix())

        cmd = ["git", "-C", str(git_root), "-c", "core.quotepath=false",
               "status", "--porcelain=v1", "-z", "--untracked-files=all"]
        if git_pathspecs:
            cmd.extend(["--", *git_pathspecs])
        status_proc = subprocess.run(cmd, capture_output=True)
        if status_proc.returncode != 0:
            raise ValueError(status_proc.stderr.decode("utf-8", errors="replace").strip() or "git status failed")
        tokens = [t for t in status_proc.stdout.split(b"\0") if t]
        changed = []
        idx = 0
        while idx < len(tokens):
            entry = tokens[idx]
            xy = entry[:2].decode("ascii", errors="replace")
            path_bytes = entry[3:]
            rel = path_bytes.decode("utf-8", errors="surrogateescape")
            changed.append((xy, rel))
            if "R" in xy or "C" in xy:
                idx += 1
                if idx < len(tokens):
                    orig = tokens[idx].decode("utf-8", errors="surrogateescape")
                    changed.append(("ORIG", orig))
            idx += 1
        if not changed and base != "nogit":
            return base
        hasher = hashlib.sha256()
        for xy, rel in sorted(set(changed), key=lambda pair: (pair[1], pair[0])):
            hasher.update(f"{xy}\0".encode("ascii"))
            if len(xy) == 2 and xy[0] not in {" ", "?"}:
                idx_proc = subprocess.run(
                    ["git", "-C", str(git_root), "-c", "core.quotepath=false",
                     "ls-files", "-s", "-z", "--", rel],
                    capture_output=True,
                )
                hasher.update(b"IDX\0")
                hasher.update(idx_proc.stdout)
                hasher.update(b"\0")
            _hash_path_entry(hasher, git_root, rel)
        return f"snapshot:{base}+{hasher.hexdigest()}"

    hasher = hashlib.sha256()
    targets = []
    if scoped_paths:
        for raw in scoped_paths:
            candidate = _normalize_scoped_path(ws, raw)
            targets.extend(_collect_non_git_entries(ws, candidate))
    else:
        targets.extend(_collect_non_git_entries(ws, ws))
    for rel in sorted(set(targets)):
        _hash_path_entry(hasher, ws, rel)
    return f"snapshot:nogit+{hasher.hexdigest()}"


def main():
    parser = argparse.ArgumentParser(
        description=__doc__,
        epilog=CLI_EPILOG,
        formatter_class=argparse.RawDescriptionHelpFormatter,
    )
    parser.add_argument("kind", choices=("status", "verdict", "complete", "acceptance", "snapshot"))
    parser.add_argument("sources", nargs="*", help="JSON record(s), directory (status/snapshot), or '-' for stdin")
    parser.add_argument("--stage", help="status only: explicit stage index when aggregating outcome files")
    parser.add_argument("--previous", action="append",
                        help="verdict/complete/acceptance: earlier snapshot(s) in chronological order (oldest first)")
    parser.add_argument("--acceptance", help="complete only: acceptance.json to verify required criteria coverage")
    parser.add_argument("--path", action="append", dest="scoped_paths",
                        help="snapshot only: restrict snapshot digest to specified relative path(s)")
    args = parser.parse_args()
    try:
        if args.kind == "snapshot":
            if args.previous or args.acceptance or args.stage:
                raise ValueError("snapshot accepts only workspace path and --path")
            workspace = Path(args.sources[0]) if args.sources else Path(".")
            if len(args.sources) > 1:
                raise ValueError("snapshot accepts at most one workspace directory")
            print(compute_snapshot(workspace, args.scoped_paths))
            return 0

        if args.scoped_paths:
            raise ValueError("--path applies to snapshot only")
        if args.stage and args.kind != "status":
            raise ValueError("--stage applies to status only")
        if args.acceptance and args.kind != "complete":
            raise ValueError("--acceptance applies to complete only")
        if args.previous and args.kind not in {"verdict", "complete", "acceptance"}:
            raise ValueError("--previous applies to verdict, complete or acceptance only")

        sources = args.sources or ["-"]
        if args.kind == "status":
            data = normalize_stage_inputs(sources, explicit_stage=args.stage)
            print(status_line(data))
            return 0

        if len(sources) != 1:
            raise ValueError(f"{args.kind} expects exactly one input file (or '-')")
        value = load(sources[0])
        previous = None if not args.previous else [load(p) for p in args.previous]

        if args.kind == "verdict":
            print(verdict_line(value, previous))
        elif args.kind == "complete":
            acc = load(args.acceptance) if args.acceptance else None
            print(closure_line(value, previous, acc))
        else:
            print(acceptance_line(value, previous))
    except (OSError, ValueError, TypeError) as error:
        print(f"report unavailable: {error}", file=sys.stderr)
        return 2
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
