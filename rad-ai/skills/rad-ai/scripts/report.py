#!/usr/bin/env python3
"""Validate and format RAD AI status, verdict, completion, acceptance, snapshot and roadmap view records."""

import argparse
from datetime import datetime, timezone
from decimal import Decimal
import hashlib
import heapq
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
BLOCKING_ORIGINS = {"prior_incomplete", "delta_regression", "r1_missed_critical"}
EMBEDDED_REVIEW_FIELDS = {
    "outcome", "verdict", "round", "risk", "reviewer", "commit", "final",
    "findings", "checks", "unchecked", "required_criteria", "reason",
}
TASK_FIELDS = (
    "id", "state", "title", "parent", "note", "root_id", "supersedes", "cancelled_by",
    "attempts", "prior_attempts", "budget_spent", "prior_budget_spent",
    "started_at", "merged_at", "duration_secs", "blocked_by", "depends_on",
    "review", *sorted(EMBEDDED_REVIEW_FIELDS),
)

CLI_EPILOG = """Examples:
  report.py snapshot . --path src --path tests
  report.py status docs/rad/outcomes --stage W1
  report.py view docs/rad --format compact
  report.py view docs/rad --format compact --full
  report.py view docs/rad --format tree --write STATUS.md
  report.py view docs/rad --format table --write WORK.md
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

    def _consume_decisions_file(dec_path: Path):
        nonlocal detected_stage
        dec = load(str(dec_path))
        if isinstance(dec, dict) and isinstance(dec.get("decisions"), list):
            if "stage" in dec:
                st = stage_index(dec["stage"])
                if detected_stage is not None and st != detected_stage:
                    raise ValueError(f"{dec_path}: stage mismatch ({st} vs {detected_stage})")
                detected_stage = st
            decisions.extend(dec["decisions"])
        elif isinstance(dec, list):
            decisions.extend(dec)
        else:
            raise ValueError(f"{dec_path}: decisions file must be a list or object with decisions")

    for path in paths:
        if path.is_dir():
            for child in sorted(path.glob("*.json")):
                if child.name == "decisions.json":
                    _consume_decisions_file(child)
                else:
                    files.append(child)
        elif path.is_file():
            if path.name == "decisions.json":
                _consume_decisions_file(path)
            else:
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
        if "depends_on" not in task and isinstance(record.get("contract"), dict):
            contract_deps = record["contract"].get("depends_on")
            if contract_deps is not None:
                task["depends_on"] = contract_deps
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
    elif "verdict" in task or "round" in task:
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
            validate_optional_review_fields(embedded, 1)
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


def _validate_and_summarize_stage(snapshot):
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
        if "title" in task:
            text(task["title"], f"title of {key}")
        if "note" in task:
            text(task["note"], f"note of {key}")
        if "parent" in task:
            parent_id = text(task["parent"], f"parent of {key}")
            if parent_id == key:
                raise ValueError(f"task {key} cannot be its own parent")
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
        if "parent" not in task or task["state"] == "cancelled":
            continue
        parent_id = task["parent"]
        if parent_id in tasks_by_id and tasks_by_id[parent_id]["state"] == "cancelled":
            raise ValueError(f"task {key} cannot reference cancelled parent {parent_id}")
        seen_parents = {key}
        cursor = parent_id
        while cursor in tasks_by_id and "parent" in tasks_by_id[cursor]:
            nxt = tasks_by_id[cursor]["parent"]
            if nxt in seen_parents:
                raise ValueError(f"cycle detected in parent chain at {nxt}")
            if nxt in tasks_by_id and tasks_by_id[nxt]["state"] == "cancelled":
                raise ValueError(f"task {cursor} cannot reference cancelled parent {nxt}")
            seen_parents.add(nxt)
            cursor = nxt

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

    for key, task in tasks_by_id.items():
        _validate_task_optional_fields(key, task)

    for key, decision in decisions_by_id.items():
        if decision.get("state") not in {"open", "resolved"} or type(decision.get("requires_human")) is not bool:
            raise ValueError(f"decision {key} requires open/resolved state and boolean requires_human")

    eligible = [task for task in tasks_by_id.values() if task["state"] != "cancelled"]
    total = len(eligible)
    done = sum(task["state"] == "done" for task in eligible)
    active = sum(task["state"] in {"active", "review"} for task in eligible)
    human_tasks = sum(task["state"] == "blocked" and task.get("blocked_by") == "human" for task in eligible)
    blocked = sum(task["state"] == "blocked" and task.get("blocked_by") != "human" for task in eligible)
    waiting = total - done - active - blocked - human_tasks
    human = sum(d["state"] == "open" and d["requires_human"] for d in decisions_by_id.values()) + human_tasks
    percent = (200 * done + total) // (2 * total) if total else 0
    return {
        "stage": stage,
        "tasks_by_id": tasks_by_id,
        "decisions_by_id": decisions_by_id,
        "eligible": eligible,
        "root_of": root_of,
        "total": total,
        "done": done,
        "active": active,
        "blocked": blocked,
        "human_tasks": human_tasks,
        "waiting": waiting,
        "human": human,
        "percent": percent,
    }


def status_line(snapshot) -> str:
    summary = _validate_and_summarize_stage(snapshot)
    stop = f" ⛔ {summary['blocked']}" if summary["blocked"] else ""
    return (
        f"{summary['stage']} ({summary['percent']}%) "
        f"✅ {summary['done']} 📋 {summary['waiting']} ▶️ {summary['active']}{stop} 🙋 {summary['human']}"
    )


def findings_of(record, round_number: int):
    findings_map = unique_objects(record.get("findings"), "findings", allow_identical=False)
    finding_rounds = {}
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
        finding_rounds[key] = f_round
        if "root_cause" in finding:
            text(finding["root_cause"], f"root_cause of {key}")
        if kind != "blocking":
            for forbidden in ("origin", "parent_id", "reproductions"):
                if forbidden in finding:
                    raise ValueError(f"{kind} finding {key} must not carry `{forbidden}`")
        if kind == "blocking":
            text(finding.get("requirement"), f"violated requirement of {key}")
            text(finding.get("reproduction"), f"reproduction of {key}")
            if "reproductions" in finding:
                reps = finding["reproductions"]
                if not isinstance(reps, list) or not reps:
                    raise ValueError(f"finding {key}: reproductions must be a nonempty list")
                for idx, rep in enumerate(reps):
                    text(rep, f"reproductions[{idx}] of {key}")
            has_origin = "origin" in finding
            if f_round == 1:
                if has_origin:
                    raise ValueError(f"blocking finding {key} opened in R1 must not carry R2+ `origin`")
                if "parent_id" in finding:
                    raise ValueError(f"blocking finding {key} opened in R1 must not carry `parent_id`")
            else:
                if not has_origin:
                    raise ValueError(
                        f"blocking finding {key} opened in R{f_round} requires `origin` "
                        f"in {', '.join(sorted(BLOCKING_ORIGINS))}"
                    )
                origin = finding["origin"]
                if not isinstance(origin, str) or origin not in BLOCKING_ORIGINS:
                    raise ValueError(
                        f"blocking finding {key}: origin must be one of {', '.join(sorted(BLOCKING_ORIGINS))}"
                    )
                if origin == "prior_incomplete":
                    pid = text(finding.get("parent_id"), f"parent_id of {key}")
                    if pid == key:
                        raise ValueError(f"blocking finding {key}: parent_id cannot reference itself")
                elif "parent_id" in finding:
                    raise ValueError(
                        f"blocking finding {key}: `parent_id` is allowed only with origin 'prior_incomplete'"
                    )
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

    for key, finding in findings_map.items():
        if finding["kind"] == "blocking" and finding.get("origin") == "prior_incomplete":
            pid = finding["parent_id"]
            if pid not in findings_map:
                raise ValueError(f"blocking finding {key}: parent_id {pid} is missing from findings")
            if findings_map[pid]["kind"] != "blocking":
                raise ValueError(f"blocking finding {key}: parent_id {pid} must reference a blocking finding")
            if finding_rounds[pid] >= finding_rounds[key]:
                raise ValueError(
                    f"blocking finding {key} (R{finding_rounds[key]}): "
                    f"parent_id {pid} must come from an earlier round (found R{finding_rounds[pid]})"
                )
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
            if "round" in cf and cf["round"] != meta["first_round"]:
                raise ValueError(
                    f"finding {fid} altered its opening round from R{meta['first_round']} to R{cf['round']}"
                )
            if cf.get("root_cause") != meta["root_cause"]:
                raise ValueError(f"finding {fid} altered its root_cause across rounds")
            if meta["kind"] == "correction" and cf["check"] != meta["check"]:
                raise ValueError(f"correction {fid} altered its verification check across rounds")
            if meta["kind"] == "blocking":
                if cf["requirement"] != meta["requirement"]:
                    raise ValueError(f"blocking defect {fid} altered its requirement across rounds")
                if cf["reproduction"] != meta["reproduction"]:
                    raise ValueError(f"blocking defect {fid} altered its reproduction across rounds")
                if cf.get("reproductions") != meta["reproductions"]:
                    raise ValueError(f"blocking defect {fid} altered its reproductions list across rounds")
                if cf.get("origin") != meta["origin"]:
                    raise ValueError(f"blocking defect {fid} altered its origin across rounds")
                if cf.get("parent_id") != meta["parent_id"]:
                    raise ValueError(f"blocking defect {fid} altered its parent_id across rounds")

        new_entries = [
            (fid, cf) for fid, cf in findings_map.items()
            if cf["kind"] in {"blocking", "correction"} and fid not in tracked_findings
        ]
        for fid, cf in new_entries:
            declared_round = cf.get("round", r)
            if idx > 0 and declared_round < r:
                raise ValueError(
                    f"new {cf['kind']} finding {fid} in R{r} cannot backdate round to R{declared_round}"
                )
            if cf["kind"] == "blocking" and r > 1 and declared_round == r:
                origin = cf.get("origin")
                if origin not in BLOCKING_ORIGINS:
                    raise ValueError(
                        f"new blocking finding {fid} in R{r} requires `origin` "
                        f"in {', '.join(sorted(BLOCKING_ORIGINS))}"
                    )
            tracked_findings[fid] = {
                "kind": cf["kind"],
                "first_round": declared_round,
                "requirement": cf.get("requirement"),
                "reproduction": cf.get("reproduction"),
                "reproductions": cf.get("reproductions"),
                "check": cf.get("check"),
                "origin": cf.get("origin"),
                "parent_id": cf.get("parent_id"),
                "root_cause": cf.get("root_cause"),
            }
        for fid, cf in new_entries:
            declared_round = cf.get("round", r)
            if cf["kind"] == "blocking" and declared_round > 1 and cf.get("origin") == "prior_incomplete":
                pid = cf.get("parent_id")
                pmeta = tracked_findings.get(pid)
                if pmeta is None or pmeta["kind"] != "blocking" or pmeta["first_round"] >= declared_round:
                    raise ValueError(
                        f"blocking finding {fid} (R{declared_round}): parent_id {pid!r} must reference "
                        "a blocking defect from an earlier round"
                    )

        for fid, cf in findings_map.items():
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


def _natural_key(value: str):
    return [int(part) if part.isdigit() else part.lower() for part in re.split(r"(\d+)", value)]


def _escape_md_cell(value: str) -> str:
    return re.sub(r"(\\*)\|", lambda m: (m.group(1) * 2) + r"\|", value)


def _md_code_cell(value: str) -> str:
    escaped = _escape_md_cell(value)
    runs = re.findall(r"`+", escaped)
    fence = "`" * (max((len(r) for r in runs), default=0) + 1)
    if escaped.startswith("`") or escaped.endswith("`") or (
        escaped.startswith(" ") and escaped.endswith(" ") and escaped.strip()
    ):
        return f"{fence} {escaped} {fence}"
    return f"{fence}{escaped}{fence}"


def _parse_iso_dt(value, label: str) -> datetime:
    raw = text(value, label)
    norm = raw[:-1] + "+00:00" if raw.endswith(("Z", "z")) else raw
    try:
        dt = datetime.fromisoformat(norm)
    except ValueError as err:
        raise ValueError(f"{label} must be a valid ISO-8601 timestamp with timezone: {raw!r}") from err
    if dt.tzinfo is None:
        raise ValueError(f"{label} must include an explicit timezone offset or 'Z': {raw!r}")
    return dt


def _validate_task_optional_fields(key: str, task: dict):
    started_dt = None
    merged_dt = None
    if "started_at" in task:
        started_dt = _parse_iso_dt(task["started_at"], f"started_at of {key}")
    if "merged_at" in task:
        merged_dt = _parse_iso_dt(task["merged_at"], f"merged_at of {key}")
    if started_dt is not None and merged_dt is not None and merged_dt < started_dt:
        raise ValueError(f"task {key}: merged_at precedes started_at")
    if "duration_secs" in task:
        dur = task["duration_secs"]
        if type(dur) is not int or dur < 0:
            raise ValueError(f"task {key}: duration_secs must be a nonnegative integer")
    if "blocked_by" in task:
        text(task["blocked_by"], f"blocked_by of {key}")
        if task["state"] != "blocked":
            raise ValueError(f"task {key}: blocked_by is only valid when state is 'blocked'")
    if "depends_on" in task:
        deps = task["depends_on"]
        if not isinstance(deps, list):
            raise ValueError(f"task {key}: depends_on must be a list of IDs")
        for idx, dep in enumerate(deps):
            text(dep, f"depends_on[{idx}] of {key}")


def _state_icon(state: str, blocked_by=None) -> str:
    if state == "blocked" and blocked_by == "human":
        return "🙋"
    return {"done": "✅", "active": "▶️", "review": "▶️", "blocked": "⛔", "ready": "📋"}[state]


def _task_icon(task: dict) -> str:
    return _state_icon(task["state"], task.get("blocked_by"))


def _format_duration(seconds: int) -> str:
    if seconds < 60:
        return "<1m"
    total_mins = seconds // 60
    if total_mins < 60:
        return f"{total_mins}m"
    total_hours, mins = divmod(total_mins, 60)
    if total_hours < 24:
        return f"{total_hours}h{mins:02d}m" if mins else f"{total_hours}h"
    days, hours = divmod(total_hours, 24)
    return f"{days}d{hours}h" if hours else f"{days}d"


def _format_short_merged(dt: datetime, now: datetime) -> str:
    if dt.year == now.year:
        return dt.strftime("%d/%m %H:%M")
    return dt.strftime("%d/%m/%Y %H:%M")


def _task_done_round(task: dict):
    emb = _embedded_review_of(task)
    if emb is not None and isinstance(emb.get("round"), int) and emb["round"] > 0:
        return emb["round"]
    att = task.get("attempts")
    if type(att) is int and att > 0:
        return att
    return None


def _task_active_round(task: dict) -> int:
    emb = _embedded_review_of(task)
    if emb is not None and isinstance(emb.get("round"), int) and emb["round"] > 0:
        if task["state"] == "active" and emb.get("verdict") == "RETURN":
            return emb["round"] + 1
        return emb["round"]
    att = task.get("attempts")
    if type(att) is int and att > 0:
        return att + 1 if task["state"] == "active" else att
    return 1


def _task_merged_dt(task: dict):
    if "merged_at" not in task:
        return None
    return _parse_iso_dt(task["merged_at"], f"merged_at of {task['id']}")


def _task_started_dt(task: dict):
    if "started_at" not in task:
        return None
    return _parse_iso_dt(task["started_at"], f"started_at of {task['id']}")


def _task_duration_secs(task: dict):
    if "duration_secs" in task:
        return task["duration_secs"]
    started = _task_started_dt(task)
    merged = _task_merged_dt(task)
    if started is not None and merged is not None:
        return max(0, int((merged - started).total_seconds()))
    return None


def _topo_sort_ids(ids: set, tasks_by_id: dict) -> list[str]:
    if not ids:
        return []
    indegree = {tid: 0 for tid in ids}
    dependents = {tid: [] for tid in ids}
    for tid in ids:
        seen_deps = set()
        for dep in tasks_by_id[tid].get("depends_on", []):
            if dep in ids and dep != tid and dep not in seen_deps:
                seen_deps.add(dep)
                indegree[tid] += 1
                dependents[dep].append(tid)
    heap = [(_natural_key(tid), tid) for tid, deg in indegree.items() if deg == 0]
    heapq.heapify(heap)
    result = []
    while heap:
        _, tid = heapq.heappop(heap)
        result.append(tid)
        for nxt in dependents[tid]:
            indegree[nxt] -= 1
            if indegree[nxt] == 0:
                heapq.heappush(heap, (_natural_key(nxt), nxt))
    if len(result) < len(ids):
        remaining = sorted(ids - set(result), key=_natural_key)
        result.extend(remaining)
    return result


def _short_rev_label(rev: str) -> str:
    norm = revision_id(rev, "revision")
    if norm.startswith("snapshot:"):
        base_part, _, digest = norm[len("snapshot:"):].partition("+")
        return f"snap:{digest[:8]}" if base_part == "nogit" else f"{base_part[:8]}+{digest[:6]}"
    return norm[:8]


def _embedded_review_of(task: dict):
    if isinstance(task.get("review"), dict):
        return task["review"]
    if "verdict" in task or "round" in task:
        return task
    return None


def _resolve_contained_path(root: Path, candidate: Path, label: str) -> Path:
    """Resolve symlinks and verify that the real target remains inside root."""
    root_res = root.resolve()
    resolved = candidate.resolve()
    if not resolved.is_relative_to(root_res):
        raise ValueError(f"{label} escapes root directory: {candidate}")
    return resolved


def _resolve_roadmap_relpath(root: Path, raw: str, label: str) -> Path:
    root_res = root.resolve()
    joined = _normalize_scoped_path(root_res, raw)
    return _resolve_contained_path(root_res, joined, label)


def _load_stage_acceptance(acc_path: Path, expected_stage: str | None) -> tuple[str, str]:
    data = load(str(acc_path))
    line = acceptance_line(data)
    acc_stage = stage_index(data.get("stage"))
    if expected_stage is not None and acc_stage != expected_stage:
        raise ValueError(f"{acc_path}: acceptance stage ({acc_stage}) differs from stage ({expected_stage})")
    prefix = f"{acc_stage} acceptance "
    return acc_stage, (line[len(prefix):] if line.startswith(prefix) else line)


def _acceptance_all_passed(acc_summary: str | None) -> bool:
    if acc_summary is None:
        return True
    match = re.fullmatch(r"(\d+)/(\d+)", acc_summary)
    return bool(match and int(match.group(2)) > 0 and int(match.group(1)) == int(match.group(2)))


def _validate_view_parents(summary: dict, context: str):
    for tid, task in summary["tasks_by_id"].items():
        if task["state"] != "cancelled" and "parent" in task:
            pid = task["parent"]
            if pid not in summary["tasks_by_id"] or summary["tasks_by_id"][pid]["state"] == "cancelled":
                raise ValueError(f"{context}: outcome {tid} references unknown parent {pid}")


def _stage_outcome_files(directory: Path) -> list[Path]:
    ignored = {"acceptance.json", "acceptance-base.json", "roadmap.json"}
    return [p for p in sorted(directory.glob("*.json")) if p.name not in ignored]


def _load_dir_stage(stage_dir: Path, root: Path, explicit_stage=None):
    _resolve_contained_path(root, stage_dir, f"stage directory {stage_dir}")
    acc_candidate = stage_dir / "acceptance.json"
    acc_file = None
    if acc_candidate.exists() or acc_candidate.is_symlink():
        _resolve_contained_path(root, acc_candidate, f"{stage_dir}/acceptance.json")
        if acc_candidate.is_file():
            acc_file = acc_candidate

    outcomes_dir = stage_dir / "outcomes"
    if outcomes_dir.exists() or outcomes_dir.is_symlink():
        _resolve_contained_path(root, outcomes_dir, f"{stage_dir}/outcomes")
    if outcomes_dir.is_dir():
        json_files = sorted(outcomes_dir.glob("*.json"))
        for child in json_files:
            _resolve_contained_path(root, child, str(child))
        if not json_files:
            if acc_file is not None:
                return {"stage": explicit_stage, "tasks": [], "decisions": []}, acc_file
            return None, None
        data = normalize_stage_inputs([str(p) for p in json_files], explicit_stage=explicit_stage)
        return data, acc_file

    files = _stage_outcome_files(stage_dir)
    for child in files:
        _resolve_contained_path(root, child, str(child))
    if not files:
        if acc_file is not None:
            return {"stage": explicit_stage, "tasks": [], "decisions": []}, acc_file
        return None, None
    data = normalize_stage_inputs([str(p) for p in files], explicit_stage=explicit_stage)
    return data, acc_file


def _merge_roadmap_stage(root: Path, stage_cfg: dict, stage_count: int) -> dict:
    if not isinstance(stage_cfg, dict):
        raise ValueError("roadmap stage entry must be an object")
    sid = stage_index(stage_cfg.get("id"))
    if "/" in sid or "\\" in sid or sid in {".", ".."}:
        raise ValueError(f"roadmap stage id cannot contain path separators or traversal: {sid!r}")
    stitle = text(stage_cfg["title"], f"title of stage {sid}") if "title" in stage_cfg else None
    snote = text(stage_cfg["note"], f"note of stage {sid}") if "note" in stage_cfg else None

    stage_data = None
    auto_acc = None
    if "path" in stage_cfg:
        rel_path = text(stage_cfg["path"], f"path of stage {sid}")
        target = _resolve_roadmap_relpath(root, rel_path, f"roadmap stage {sid} path")
        if not target.exists():
            raise ValueError(f"roadmap stage {sid}: missing path {rel_path}")
        if target.is_file():
            stage_data = normalize_stage_inputs([str(target)], explicit_stage=sid)
        else:
            stage_data, auto_acc = _load_dir_stage(target, root, explicit_stage=sid)
            if stage_data is None:
                stage_data = {"stage": sid, "tasks": [], "decisions": []}
    else:
        candidate = root / sid
        if candidate.exists() or candidate.is_symlink():
            _resolve_contained_path(root, candidate, f"roadmap stage {sid} directory")
            if candidate.is_dir():
                stage_data, auto_acc = _load_dir_stage(candidate, root, explicit_stage=sid)
        if stage_data is None and auto_acc is None and stage_count == 1:
            root_outcomes = root / "outcomes"
            if root_outcomes.exists() or root_outcomes.is_symlink():
                _resolve_contained_path(root, root_outcomes, "outcomes directory")
            if root_outcomes.is_dir():
                stage_data, auto_acc = _load_dir_stage(root, root, explicit_stage=sid)

    if stage_data is None:
        stage_data = {"stage": sid, "tasks": [], "decisions": []}
    elif stage_data.get("stage") is None:
        stage_data["stage"] = sid

    acc_summary = None
    if "acceptance" in stage_cfg:
        rel_acc = text(stage_cfg["acceptance"], f"acceptance path of stage {sid}")
        acc_path = _resolve_roadmap_relpath(root, rel_acc, f"roadmap stage {sid} acceptance")
        if not acc_path.is_file():
            raise ValueError(f"roadmap stage {sid}: missing acceptance file {rel_acc}")
        _, acc_summary = _load_stage_acceptance(acc_path, sid)
    elif auto_acc is not None:
        _, acc_summary = _load_stage_acceptance(auto_acc, sid)

    raw_items = stage_cfg.get("items", [])
    if not isinstance(raw_items, list):
        raise ValueError(f"roadmap stage {sid}: items must be a list")

    tasks = list(stage_data.get("tasks", []))
    tasks_by_id = unique_objects(tasks, f"tasks of {sid}", allow_identical=True)
    roots_present = {
        text(t["root_id"], f"root_id of {tid}") if "root_id" in t else tid
        for tid, t in tasks_by_id.items()
    }

    planned_entries = []
    seen_planned_ids = set()
    for idx, item in enumerate(raw_items):
        if not isinstance(item, dict):
            raise ValueError(f"roadmap stage {sid}: items[{idx}] must be an object")
        kind = item.get("kind", "outcome")
        if kind == "milestone":
            mtitle = text(item.get("title"), f"title of milestone items[{idx}] in {sid}")
            mstate = item.get("state", "ready")
            if mstate not in {"ready", "done"}:
                raise ValueError(f"roadmap stage {sid}: milestone state must be 'ready' or 'done'")
            mnote = text(item["note"], f"note of milestone items[{idx}] in {sid}") if "note" in item else None
            mparent = text(item["parent"], f"parent of milestone items[{idx}] in {sid}") if "parent" in item else None
            planned_entries.append({
                "kind": "milestone", "title": mtitle, "state": mstate, "note": mnote, "parent": mparent,
            })
        elif kind == "outcome":
            oid = text(item.get("id"), f"id of items[{idx}] in {sid}")
            if oid in seen_planned_ids:
                raise ValueError(f"roadmap stage {sid}: duplicate item ID {oid}")
            seen_planned_ids.add(oid)
            otitle = text(item["title"], f"title of {oid}") if "title" in item else None
            onote = text(item["note"], f"note of {oid}") if "note" in item else None
            oparent = text(item["parent"], f"parent of {oid}") if "parent" in item else None
            if oid in tasks_by_id:
                existing = dict(tasks_by_id[oid])
                if otitle is not None and "title" not in existing:
                    existing["title"] = otitle
                if onote is not None and "note" not in existing:
                    existing["note"] = onote
                if oparent is not None and "parent" not in existing:
                    existing["parent"] = oparent
                tasks_by_id[oid] = existing
                if existing.get("state") == "cancelled":
                    for tid, cand in list(tasks_by_id.items()):
                        if cand.get("state") != "cancelled" and cand.get("root_id") == oid:
                            updated = dict(cand)
                            if otitle is not None and "title" not in updated:
                                updated["title"] = otitle
                            if onote is not None and "note" not in updated:
                                updated["note"] = onote
                            if oparent is not None and "parent" not in updated and oparent != tid:
                                updated["parent"] = oparent
                            tasks_by_id[tid] = updated
            elif oid not in roots_present:
                synth = {"id": oid, "state": "ready"}
                if otitle is not None:
                    synth["title"] = otitle
                if onote is not None:
                    synth["note"] = onote
                if oparent is not None:
                    synth["parent"] = oparent
                tasks_by_id[oid] = synth
            planned_entries.append({"kind": "outcome", "id": oid})
        else:
            raise ValueError(f"roadmap stage {sid}: item kind must be 'outcome' or 'milestone'")

    merged_snapshot = {
        "stage": sid,
        "tasks": list(tasks_by_id.values()),
        "decisions": stage_data.get("decisions", []),
    }
    summary = _validate_and_summarize_stage(merged_snapshot)
    _validate_view_parents(summary, f"roadmap stage {sid}")
    for entry in planned_entries:
        if entry["kind"] == "milestone" and entry["parent"] is not None:
            pid = entry["parent"]
            if pid not in summary["tasks_by_id"] or summary["tasks_by_id"][pid]["state"] == "cancelled":
                raise ValueError(f"roadmap stage {sid}: milestone parent {pid} must name an active outcome")

    return {
        "id": sid,
        "title": stitle,
        "note": snote,
        "summary": summary,
        "acceptance": acc_summary,
        "planned_entries": planned_entries,
    }


def _finalize_discovered_stage(st_data: dict, st_acc: Path | None) -> dict:
    acc_summary = None
    if st_acc is not None:
        acc_stage, acc_summary = _load_stage_acceptance(st_acc, st_data.get("stage"))
        if st_data.get("stage") is None:
            st_data = {**st_data, "stage": acc_stage}
    summary = _validate_and_summarize_stage(st_data)
    _validate_view_parents(summary, f"stage {summary['stage']}")
    return {
        "id": summary["stage"], "title": None, "note": None,
        "summary": summary, "acceptance": acc_summary, "planned_entries": [],
    }


def _load_view_stages(source_path: Path):
    target = source_path.resolve()
    if not target.exists():
        raise ValueError(f"view source does not exist: {source_path}")

    if target.is_file():
        if target.name == "roadmap.json":
            roadmap_path = target
            root = target.parent
        else:
            data = normalize_stage_inputs([str(target)])
            summary = _validate_and_summarize_stage(data)
            _validate_view_parents(summary, f"stage {summary['stage']}")
            return None, [{
                "id": summary["stage"], "title": None, "note": None,
                "summary": summary, "acceptance": None, "planned_entries": [],
            }], False
    else:
        root = target
        roadmap_path = root / "roadmap.json"
        if roadmap_path.exists() or roadmap_path.is_symlink():
            _resolve_contained_path(root, roadmap_path, "roadmap.json")

    if roadmap_path.is_file():
        cfg = load(str(roadmap_path))
        if not isinstance(cfg, dict):
            raise ValueError(f"{roadmap_path}: roadmap must be a JSON object")
        doc_title = text(cfg["title"], "roadmap title") if "title" in cfg else None
        raw_stages = cfg.get("stages")
        if not isinstance(raw_stages, list) or not raw_stages:
            raise ValueError(f"{roadmap_path}: roadmap requires a nonempty `stages` list")
        stages = []
        seen_ids = set()
        for st_cfg in raw_stages:
            stage_obj = _merge_roadmap_stage(root, st_cfg, len(raw_stages))
            if stage_obj["id"] in seen_ids:
                raise ValueError(f"{roadmap_path}: duplicate stage ID {stage_obj['id']}")
            seen_ids.add(stage_obj["id"])
            stages.append(stage_obj)
        return doc_title, stages, True

    # Directory without roadmap.json: try single stage first
    single_data, single_acc = _load_dir_stage(root, root)
    if single_data is not None:
        return None, [_finalize_discovered_stage(single_data, single_acc)], False

    # Multi-stage directory discovery (subdirectories containing outcomes/ or stage JSONs)
    stages = []
    seen_ids = set()
    for child in sorted(root.iterdir(), key=lambda p: _natural_key(p.name)):
        if child.is_symlink():
            _resolve_contained_path(root, child, f"stage directory {child.name}")
        if not child.is_dir():
            continue
        st_data, st_acc = _load_dir_stage(child, root)
        if st_data is None:
            continue
        stage_obj = _finalize_discovered_stage(st_data, st_acc)
        if stage_obj["id"] in seen_ids:
            raise ValueError(f"duplicate stage ID discovered across directories: {stage_obj['id']}")
        seen_ids.add(stage_obj["id"])
        stages.append(stage_obj)

    if not stages:
        raise ValueError(f"no stage records or roadmap.json found in {source_path}")
    return None, stages, False


def _ordered_stage_rows(stage_obj: dict) -> list[dict]:
    """Return ordered list of display rows with `depth` for parent nesting."""
    summary = stage_obj["summary"]
    tasks_by_id = summary["tasks_by_id"]
    root_of = summary["root_of"]
    eligible_ids = {t["id"] for t in summary["eligible"]}

    by_root = {}
    for tid in sorted(eligible_ids, key=_natural_key):
        by_root.setdefault(root_of[tid], []).append(tid)

    flat_entries = []
    placed = set()
    for entry in stage_obj["planned_entries"]:
        if entry["kind"] == "milestone":
            flat_entries.append(entry)
        else:
            oid = entry["id"]
            if oid in eligible_ids and oid not in placed:
                flat_entries.append({"kind": "outcome", "task": tasks_by_id[oid]})
                placed.add(oid)
            elif oid in by_root:
                for succ_id in by_root[oid]:
                    if succ_id not in placed:
                        flat_entries.append({"kind": "outcome", "task": tasks_by_id[succ_id]})
                        placed.add(succ_id)

    for tid in _topo_sort_ids(eligible_ids - placed, tasks_by_id):
        flat_entries.append({"kind": "outcome", "task": tasks_by_id[tid]})

    children_of = {}
    top_level = []
    for item in flat_entries:
        parent = item["parent"] if item["kind"] == "milestone" else item["task"].get("parent")
        if parent and parent in eligible_ids:
            children_of.setdefault(parent, []).append(item)
        else:
            top_level.append(item)

    ordered = []

    def walk(item, depth):
        ordered.append({**item, "depth": depth})
        if item["kind"] == "outcome":
            for child in children_of.get(item["task"]["id"], []):
                walk(child, depth + 1)

    for item in top_level:
        walk(item, 0)
    return ordered


def _stage_label(stage_obj: dict) -> str:
    if stage_obj["title"]:
        return f"{stage_obj['title']} (`{stage_obj['id']}`)"
    return f"`{stage_obj['id']}`"


def _stage_stats_text(stage_obj: dict) -> str:
    s = stage_obj["summary"]
    parts = [f"`{s['done']}/{s['total']}`"]
    if stage_obj["acceptance"] is not None:
        parts.append(f"acceptance `{stage_obj['acceptance']}`")
    if s["blocked"]:
        parts.append(f"⛔ `{s['blocked']}`")
    if s["human"]:
        parts.append(f"🙋 `{s['human']}`")
    return ", ".join(parts)


def _task_tree_meta(task: dict) -> str:
    parts = []
    if "note" in task:
        parts.append(task["note"])
    emb = _embedded_review_of(task)
    if emb is not None:
        v = emb.get("verdict")
        rnd = emb.get("round")
        rev = emb.get("final") or emb.get("commit")
        if task["state"] == "done":
            if v == "SELF-CHECKED":
                parts.append("self-checked")
        else:
            status_bits = []
            if v:
                status_bits.append(v)
            elif task["state"] == "review":
                status_bits.append("review")
            if rnd is not None:
                status_bits.append(f"R{rnd}")
            if rev:
                status_bits.append(f"`{_short_rev_label(rev)}`")
            if status_bits:
                parts.append(" ".join(status_bits))
    elif task["state"] == "blocked":
        parts.append("blocked")
    return f" ({', '.join(parts)})" if parts else ""


def _task_review_cell(task: dict) -> str:
    emb = _embedded_review_of(task)
    if emb is not None and "verdict" in emb:
        v = emb["verdict"]
        rnd = emb.get("round")
        label = f"{v} R{rnd}" if rnd is not None else v
        return f"`{label}`"
    return f"`{task['state']}`"


def _stage_is_complete(stage_obj: dict, rows: list[dict]) -> bool:
    s = stage_obj["summary"]
    has_open_milestone = any(r["kind"] == "milestone" and r["state"] != "done" for r in rows)
    return (
        s["total"] > 0
        and s["done"] == s["total"]
        and s["blocked"] == 0
        and s["human"] == 0
        and not has_open_milestone
        and _acceptance_all_passed(stage_obj["acceptance"])
    )


def _stage_icon(stage_obj: dict, rows: list[dict]) -> str:
    s = stage_obj["summary"]
    if _stage_is_complete(stage_obj, rows):
        return "✅"
    if s["active"] > 0:
        return "▶️"
    if s["human"] > 0:
        return "🙋"
    if s["blocked"] > 0:
        return "⛔"
    if s["done"] > 0:
        return "▶️"
    return "📋"


def _stage_latest_merged_dt(stage_obj: dict):
    dts = [dt for t in stage_obj["summary"]["eligible"] if (dt := _task_merged_dt(t)) is not None]
    return max(dts) if dts else None


def _stage_earliest_started_dt(stage_obj: dict):
    dts = [dt for t in stage_obj["summary"]["eligible"] if (dt := _task_started_dt(t)) is not None]
    return min(dts) if dts else None


def _stage_duration_secs(stage_obj: dict, is_done: bool, now: datetime):
    earliest = _stage_earliest_started_dt(stage_obj)
    if earliest is None:
        return None
    if is_done:
        latest = _stage_latest_merged_dt(stage_obj)
        if latest is not None and latest >= earliest:
            return int((latest - earliest).total_seconds())
        return None
    return max(0, int((now - earliest).total_seconds()))


def _stage_compact_sort_key(stage_obj: dict):
    rows = _ordered_stage_rows(stage_obj)
    icon = _stage_icon(stage_obj, rows)
    rank = {"✅": 0, "▶️": 1, "🙋": 2, "⛔": 3, "📋": 4}[icon]
    if rank == 0:
        dt = _stage_latest_merged_dt(stage_obj)
        ts_key = (0, dt.timestamp()) if dt is not None else (1, 0.0)
        return (rank, ts_key, _natural_key(stage_obj["id"]))
    return (rank, (0, 0.0), _natural_key(stage_obj["id"]))


def _task_compact_meta(task: dict, now: datetime) -> str:
    state = task["state"]
    if state == "done":
        head = []
        rnd = _task_done_round(task)
        if rnd is not None:
            head.append(f"R{rnd}")
        merged = _task_merged_dt(task)
        if merged is not None:
            head.append(_format_short_merged(merged, now))
        dur = _task_duration_secs(task)
        dur_part = f"({_format_duration(dur)})" if dur is not None else ""
        emb = _embedded_review_of(task)
        self_part = "self" if (emb is not None and emb.get("verdict") == "SELF-CHECKED") else ""
        body = ", ".join(head)
        if body and dur_part:
            body = f"{body} {dur_part}"
        elif dur_part:
            body = dur_part
        if self_part:
            body = f"{body}, {self_part}" if body else self_part
        return f" — {body}" if body else ""
    if state in {"active", "review"}:
        rnd = _task_active_round(task)
        label = f"R{rnd} review" if state == "review" else f"R{rnd}"
        started = _task_started_dt(task)
        if started is not None:
            elapsed = max(0, int((now - started).total_seconds()))
            return f" — {label} ({_format_duration(elapsed)})"
        return f" — {label}"
    if state == "blocked":
        blocked_by = task.get("blocked_by")
        if blocked_by and blocked_by != "human":
            return f" — {blocked_by}"
        if "note" in task:
            return f" — {task['note']}"
    return ""


def _project_status_line(stages: list[dict]) -> str:
    total = sum(st["summary"]["total"] for st in stages)
    done = sum(st["summary"]["done"] for st in stages)
    waiting = sum(st["summary"]["waiting"] for st in stages)
    active = sum(st["summary"]["active"] for st in stages)
    blocked = sum(st["summary"]["blocked"] for st in stages)
    human = sum(st["summary"]["human"] for st in stages)
    percent = (200 * done + total) // (2 * total) if total else 0
    stop = f" ⛔ {blocked}" if blocked else ""
    return f"Project status ({percent}%) ✅ {done} 📋 {waiting} ▶️ {active}{stop} 🙋 {human}"


def _format_compact_view(doc_title, stages: list[dict], *, full: bool = False,
                         has_roadmap: bool = False, now=None) -> str:
    now_dt = now if now is not None else datetime.now(timezone.utc).astimezone()
    ordered_stages = stages if has_roadmap else sorted(stages, key=_stage_compact_sort_key)
    lines = []
    if doc_title:
        lines.append(f"# {doc_title}")
        lines.append("")
    for stage_obj in ordered_stages:
        s = stage_obj["summary"]
        rows = _ordered_stage_rows(stage_obj)
        icon = _stage_icon(stage_obj, rows)
        title_part = f" — {stage_obj['title']}" if stage_obj["title"] else ""
        if s["total"] == 0 and not rows and s["human"] == 0 and stage_obj["acceptance"] is None:
            suffix = f" — {stage_obj['note']}" if stage_obj["note"] else ""
            lines.append(f"- {icon} {stage_obj['id']}{title_part}{suffix}")
            continue

        is_done = _stage_is_complete(stage_obj, rows)
        header_bits = [f"{s['done']}/{s['total']}", f"{s['percent']}%"]
        if not is_done:
            if s["human"]:
                header_bits.append(f"🙋 {s['human']}")
            if s["blocked"]:
                header_bits.append(f"⛔ {s['blocked']}")
        tail_parts = []
        if is_done:
            latest_merged = _stage_latest_merged_dt(stage_obj)
            if latest_merged is not None:
                tail_parts.append(_format_short_merged(latest_merged, now_dt))
        stage_dur = _stage_duration_secs(stage_obj, is_done, now_dt)
        if stage_dur is not None:
            tail_parts.append(f"({_format_duration(stage_dur)})")
        tail = f" {' '.join(tail_parts)}" if tail_parts else ""
        lines.append(f"- {icon} {stage_obj['id']}{title_part} ({', '.join(header_bits)}){tail}")
        if is_done and not full:
            continue

        skip_below_depth = None
        for row in rows:
            depth = row["depth"]
            if skip_below_depth is not None:
                if depth > skip_below_depth:
                    continue
                skip_below_depth = None
            indent = "  " * (depth + 1)
            if row["kind"] == "milestone":
                micon = _state_icon(row["state"])
                note_part = f" ({row['note']})" if row["note"] else ""
                lines.append(f"{indent}- {micon} {row['title']}{note_part}")
            else:
                task = row["task"]
                ticon = _task_icon(task)
                t_title = f" — {task['title']}" if "title" in task else ""
                meta = _task_compact_meta(task, now_dt)
                lines.append(f"{indent}- {ticon} {task['id']}{t_title}{meta}")
                if task["state"] == "done" and not full:
                    skip_below_depth = depth
    if ordered_stages:
        lines.append("")
        lines.append(_project_status_line(ordered_stages))
    return "\n".join(lines)


def _format_tree_view(doc_title, stages: list[dict], *, full: bool = False) -> str:
    lines = []
    if doc_title:
        lines.append(f"# {doc_title}")
        lines.append("")
    for stage_obj in stages:
        s = stage_obj["summary"]
        rows = _ordered_stage_rows(stage_obj)
        label = _stage_label(stage_obj)
        if s["total"] == 0 and not rows and s["human"] == 0 and stage_obj["acceptance"] is None:
            suffix = stage_obj["note"] or "Planned"
            lines.append(f"- **{label}** — 📋 {suffix}")
            continue

        lines.append(f"- **{label}** — `{s['percent']}%` ({_stage_stats_text(stage_obj)})")
        has_open_milestone = any(r["kind"] == "milestone" and r["state"] != "done" for r in rows)
        if (
            not full
            and s["total"] > 1
            and s["done"] == s["total"]
            and s["blocked"] == 0
            and s["human"] == 0
            and not has_open_milestone
            and _acceptance_all_passed(stage_obj["acceptance"])
        ):
            outcome_rows = [r for r in rows if r["kind"] == "outcome"]
            first_id = outcome_rows[0]["task"]["id"]
            last_id = outcome_rows[-1]["task"]["id"]
            lines.append(f"  - ✅ `{first_id}`..`{last_id}` — All {s['total']} outcomes closed")
            continue

        for row in rows:
            indent = "  " * (row["depth"] + 1)
            if row["kind"] == "milestone":
                icon = _state_icon(row["state"])
                note_part = f" ({row['note']})" if row["note"] else ""
                lines.append(f"{indent}- {icon} _{row['title']}_{note_part}")
            else:
                task = row["task"]
                icon = _task_icon(task)
                title_part = f" — {task['title']}" if "title" in task else ""
                meta_part = _task_tree_meta(task)
                lines.append(f"{indent}- {icon} `{task['id']}`{title_part}{meta_part}")
    return "\n".join(lines)


def _format_table_view(doc_title, stages: list[dict]) -> str:
    lines = [f"# {doc_title or 'Roadmap'}", ""]
    for idx, stage_obj in enumerate(stages):
        if idx > 0:
            lines.append("")
        s = stage_obj["summary"]
        rows = _ordered_stage_rows(stage_obj)
        label = _stage_label(stage_obj)
        if s["total"] == 0 and not rows and s["human"] == 0 and stage_obj["acceptance"] is None:
            suffix = stage_obj["note"] or "Planned"
            lines.append(f"## {label} — 📋 {suffix}")
            continue
        lines.append(f"## {label} — `{s['percent']}%` ({_stage_stats_text(stage_obj)})")
        if not rows:
            continue
        lines.append("")
        lines.append("| Status | ID | Outcome | Review | Note |")
        lines.append("| --- | --- | --- | --- | --- |")
        for row in rows:
            prefix = "↳ " * row["depth"]
            if row["kind"] == "milestone":
                icon = _state_icon(row["state"])
                title = _escape_md_cell(f"{prefix}_{row['title']}_")
                note = _escape_md_cell(row["note"] or "")
                lines.append(f"| {icon} | — | {title} | `milestone` | {note} |")
            else:
                task = row["task"]
                icon = _task_icon(task)
                tid = f"{prefix}{_md_code_cell(task['id'])}"
                title = _escape_md_cell(task.get("title", ""))
                rev_cell = _escape_md_cell(_task_review_cell(task))
                note = _escape_md_cell(task.get("note", ""))
                lines.append(f"| {icon} | {tid} | {title} | {rev_cell} | {note} |")
    return "\n".join(lines)


def view_markdown(source_path: Path, fmt: str = "tree", full: bool = False, now=None) -> str:
    if fmt not in {"compact", "tree", "table"}:
        raise ValueError(f"unsupported view format: {fmt!r} (expected 'compact', 'tree' or 'table')")
    doc_title, stages, has_roadmap = _load_view_stages(source_path)
    if fmt == "compact":
        return _format_compact_view(doc_title, stages, full=full, has_roadmap=has_roadmap, now=now)
    if fmt == "tree":
        return _format_tree_view(doc_title, stages, full=full)
    return _format_table_view(doc_title, stages)


def main():
    parser = argparse.ArgumentParser(
        description=__doc__,
        epilog=CLI_EPILOG,
        formatter_class=argparse.RawDescriptionHelpFormatter,
    )
    parser.add_argument("kind", choices=("status", "view", "verdict", "complete", "acceptance", "snapshot"))
    parser.add_argument("sources", nargs="*", help="JSON record(s), directory (status/view/snapshot), or '-' for stdin")
    parser.add_argument("--stage", help="status only: explicit stage index when aggregating outcome files")
    parser.add_argument("--previous", action="append",
                        help="verdict/complete/acceptance: earlier snapshot(s) in chronological order (oldest first)")
    parser.add_argument("--acceptance", help="complete only: acceptance.json to verify required criteria coverage")
    parser.add_argument("--path", action="append", dest="scoped_paths",
                        help="snapshot only: restrict snapshot digest to specified relative path(s)")
    parser.add_argument("--format", dest="view_format", choices=("compact", "tree", "table"),
                        help="view only: render 'compact' one-line list, indented 'tree' (default, STATUS.md), or markdown 'table' (WORK.md)")
    parser.add_argument("--full", action="store_true",
                        help="view only: expand completed stages and completed parent outcomes")
    parser.add_argument("--write", dest="write_path",
                        help="view only: write rendered markdown to the specified file path")
    args = parser.parse_args()
    try:
        if args.kind == "snapshot":
            if (
                args.previous
                or args.acceptance is not None
                or args.stage is not None
                or args.view_format is not None
                or args.full
                or args.write_path is not None
            ):
                raise ValueError("snapshot accepts only workspace path and --path")
            workspace = Path(args.sources[0]) if args.sources else Path(".")
            if len(args.sources) > 1:
                raise ValueError("snapshot accepts at most one workspace directory")
            print(compute_snapshot(workspace, args.scoped_paths))
            return 0

        if args.kind == "view":
            if args.previous or args.acceptance is not None or args.stage is not None or args.scoped_paths:
                raise ValueError("view accepts only source path, --format, --full and --write")
            if len(args.sources) > 1:
                raise ValueError("view accepts at most one source directory or file")
            src = Path(args.sources[0]) if args.sources else Path("docs/rad")
            rendered = view_markdown(src, fmt=args.view_format or "tree", full=args.full)
            if args.write_path is not None:
                if not args.write_path.strip() or args.write_path.strip() == "-":
                    raise ValueError("--write requires a valid file path")
                out = Path(args.write_path)
                if out.is_dir():
                    raise ValueError(f"--write target is a directory: {out}")
                out.parent.mkdir(parents=True, exist_ok=True)
                header = "<!-- Generated by rad-ai report.py view; edit source JSON records, not this file. -->\n\n"
                out.write_text(header + rendered + "\n", encoding="utf-8")
                print(f"Wrote {out}")
            else:
                print(rendered)
            return 0

        if args.scoped_paths:
            raise ValueError("--path applies to snapshot only")
        if args.view_format is not None or args.write_path is not None or args.full:
            raise ValueError("--format, --full and --write apply to view only")
        if args.stage is not None and args.kind != "status":
            raise ValueError("--stage applies to status only")
        if args.acceptance is not None and args.kind != "complete":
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
