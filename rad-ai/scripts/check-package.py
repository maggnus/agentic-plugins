#!/usr/bin/env python3
"""Check the shared rad-ai package, strict YAML metadata, word ceilings, links, report.py syntax and examples."""

import argparse
import ast
import importlib.util
import json
from pathlib import Path
import re


EXPECTED_SKILLS = ("rad-ai", "rad-ai-build", "rad-ai-review")
SKILL_WORD_LIMITS = {
    "rad-ai": 1500,
    "rad-ai-build": 900,
    "rad-ai-review": 900,
}
IMPLICIT_INVOCATION_POLICY = {
    "rad-ai": True,
    "rad-ai-build": False,
    "rad-ai-review": False,
}
EXPECTED_EXAMPLE_JSONS = {
    "review-r1.json",
    "review-r2.json",
    "acceptance-base.json",
    "acceptance.json",
    "outcomes/T1.json",
    "outcomes/T1a.json",
    "outcomes/T2.json",
}
YAML_KEY = re.compile(r"^[A-Za-z_][A-Za-z0-9_-]*$")
IDENTIFIER_TOKEN = re.compile(r"^[A-Za-z][A-Za-z0-9_-]*$")
YAML_RESERVED_WORDS = {"null", "true", "false", "yes", "no", "on", "off", "y", "n"}


def reject_duplicate_keys(pairs):
    result = {}
    for key, value in pairs:
        if key in result:
            raise ValueError(f"duplicate JSON key: {key}")
        result[key] = value
    return result


def reject_nonfinite(token: str):
    raise ValueError(f"non-finite JSON constant is not allowed: {token}")


def load_json_strict(path: Path):
    return json.loads(
        path.read_text(encoding="utf-8"),
        object_pairs_hook=reject_duplicate_keys,
        parse_constant=reject_nonfinite,
    )


def parse_strict_yaml_mapping(raw: str, label: str, *, quoted_string_keys=None) -> dict:
    """Parse a strict YAML mapping subset (2-space nested mappings, JSON strings, lowercase bools, safe identifiers)."""
    quoted_keys = set(quoted_string_keys or ())
    root = {}
    stack = [(-1, root)]
    expecting_child_for = None

    lines = raw.splitlines()
    if not any(line.strip() and not line.lstrip().startswith("#") for line in lines):
        raise ValueError(f"{label}: empty YAML document")

    for lineno, line in enumerate(lines, start=1):
        if "\t" in line:
            raise ValueError(f"{label}:{lineno}: tabs are not allowed in YAML")
        stripped = line.strip()
        if not stripped or stripped.startswith("#"):
            continue

        indent = len(line) - len(line.lstrip(" "))
        if indent % 2 != 0:
            raise ValueError(f"{label}:{lineno}: indentation must be a multiple of 2 spaces")
        if stripped.startswith("-"):
            raise ValueError(f"{label}:{lineno}: list syntax is outside the supported YAML mapping subset")

        if expecting_child_for is not None:
            parent_indent, child_map = expecting_child_for
            if indent <= parent_indent:
                raise ValueError(f"{label}:{lineno}: expected indented nested mapping")
            if indent != parent_indent + 2:
                raise ValueError(f"{label}:{lineno}: nested mapping must be indented by exactly 2 spaces")
            stack.append((indent, child_map))
            expecting_child_for = None
        else:
            while len(stack) > 1 and indent < stack[-1][0]:
                stack.pop()
            if stack[-1][0] == -1:
                if indent != 0:
                    raise ValueError(f"{label}:{lineno}: top-level keys must not be indented")
                stack[0] = (0, root)
            elif indent != stack[-1][0]:
                raise ValueError(f"{label}:{lineno}: invalid indentation jump")

        if ":" not in stripped:
            raise ValueError(f"{label}:{lineno}: expected 'key: value' mapping entry")
        key_part, _, rest = stripped.partition(":")
        key = key_part.strip()
        if not YAML_KEY.fullmatch(key):
            raise ValueError(f"{label}:{lineno}: invalid YAML key '{key}'")
        current = stack[-1][1]
        if key in current:
            raise ValueError(f"{label}:{lineno}: duplicate YAML key '{key}'")

        val_str = rest.strip()
        if not val_str:
            child = {}
            current[key] = child
            expecting_child_for = (indent, child)
            continue

        if not rest.startswith(" "):
            raise ValueError(f"{label}:{lineno}: missing space after ':'")

        if key in quoted_keys:
            if not val_str.startswith('"'):
                raise ValueError(f"{label}:{lineno}: '{key}' must be a JSON double-quoted string")
            try:
                parsed = json.loads(val_str)
            except ValueError as err:
                raise ValueError(f"{label}:{lineno}: invalid quoted string ({err})") from err
            if not isinstance(parsed, str):
                raise ValueError(f"{label}:{lineno}: '{key}' must be a string")
            current[key] = parsed
            continue

        if val_str.startswith('"'):
            try:
                parsed = json.loads(val_str)
            except ValueError as err:
                raise ValueError(f"{label}:{lineno}: invalid quoted string ({err})") from err
            if not isinstance(parsed, str):
                raise ValueError(f"{label}:{lineno}: expected string value")
            current[key] = parsed
        elif val_str in {"true", "false"}:
            current[key] = val_str == "true"
        elif IDENTIFIER_TOKEN.fullmatch(val_str) and val_str.lower() not in YAML_RESERVED_WORDS:
            current[key] = val_str
        else:
            raise ValueError(
                f"{label}:{lineno}: unsupported, reserved or unquoted YAML scalar '{val_str}'; "
                "quote strings with double quotes"
            )

    if expecting_child_for is not None:
        raise ValueError(f"{label}: empty nested mapping at end of file")

    return root


def heading_slugs(markdown: str) -> set[str]:
    slugs = set()
    in_fence = False
    for line in markdown.splitlines():
        if line.startswith("```"):
            in_fence = not in_fence
            continue
        if in_fence:
            continue
        match = re.match(r"^#{1,6}\s+(.+?)\s*$", line)
        if match:
            raw = re.sub(r"[`*_~]", "", match.group(1).strip().lower())
            slug = re.sub(r"[^a-z0-9\s-]", "", raw)
            slug = re.sub(r"\s+", "-", slug).strip("-")
            if slug:
                slugs.add(slug)
    return slugs


def strip_code(markdown: str) -> str:
    without_fences = re.sub(r"```.*?```", "", markdown, flags=re.S)
    return re.sub(r"`[^`\n]*`", "", without_fences)


def split_frontmatter(body: str, path: Path):
    if not body.startswith("---\n"):
        raise ValueError(f"{path}: frontmatter missing")
    end_idx = body.find("\n---\n", 4)
    if end_idx == -1:
        raise ValueError(f"{path}: closing frontmatter delimiter missing")
    return body[4:end_idx], body[end_idx + 5:]


def check(root: Path) -> list[str]:
    errors = []

    def require(condition, message):
        if not condition:
            errors.append(message)

    manifests = {}
    for platform in (".claude-plugin", ".codex-plugin"):
        path = root / platform / "plugin.json"
        try:
            data = load_json_strict(path)
        except (OSError, ValueError) as error:
            errors.append(f"{path}: {error}")
            continue
        if not isinstance(data, dict):
            errors.append(f"{path}: manifest must be a JSON object")
            continue
        manifests[platform] = data

    if len(manifests) == 2:
        claude, codex = manifests[".claude-plugin"], manifests[".codex-plugin"]
        for platform, manifest in manifests.items():
            require(isinstance(manifest.get("name"), str) and bool(manifest["name"].strip()),
                    f"{platform}: manifest name must be a nonempty string")
            require(isinstance(manifest.get("description"), str) and bool(manifest["description"].strip()),
                    f"{platform}: manifest description must be a nonempty string")
            author = manifest.get("author")
            require(isinstance(author, dict)
                    and isinstance(author.get("name"), str) and bool(author["name"].strip())
                    and isinstance(author.get("email"), str) and "@" in author["email"],
                    f"{platform}: manifest author must be an object with name and email")
            require(not manifest.get("dependencies") and not manifest.get("mcpServers"),
                    f"{platform}: package must not require external dependencies or MCP servers")
            require("hooks" not in manifest,
                    f"{platform}: hooks are platform-specific; shared rules cannot depend on them")
        for field in ("name", "description", "author"):
            require(claude.get(field) == codex.get(field), f"manifest {field} differs between platforms")
        require(claude.get("name") == "rad-ai", "manifest name must be rad-ai")
        version = claude.get("version", "")
        require(isinstance(version, str) and bool(re.fullmatch(r"\d+\.\d+\.\d+", version)),
                "invalid shared base version")
        codex_ver = codex.get("version", "")
        require(isinstance(codex_ver, str)
                and bool(re.fullmatch(re.escape(str(version)) + r"\+codex\.\d{14}", codex_ver)),
                "Codex version must use the shared base and 14-digit timestamp suffix")
        require(codex.get("skills") == "./skills/", "Codex must expose the shared skills directory")
        iface = codex.get("interface")
        require(isinstance(iface, dict)
                and all(isinstance(iface.get(k), str) and bool(iface[k].strip())
                        for k in ("displayName", "shortDescription", "longDescription")),
                "Codex manifest interface metadata is incomplete")

    require(not (root / "hooks").exists(), "hooks directory is forbidden; shared rules cannot depend on hooks")

    skills_dir = root / "skills"
    require(skills_dir.is_dir(), "skills directory missing")
    if skills_dir.is_dir():
        actual_skill_dirs = sorted(p.name for p in skills_dir.iterdir() if p.is_dir())
        require(actual_skill_dirs == sorted(EXPECTED_SKILLS),
                f"skills directory must contain exactly {list(EXPECTED_SKILLS)}, found {actual_skill_dirs}")

        for skill_name in EXPECTED_SKILLS:
            skill_root = skills_dir / skill_name
            skill_md = skill_root / "SKILL.md"
            require(skill_md.is_file(), f"{skill_md}: missing SKILL.md")
            if skill_md.is_file():
                body = skill_md.read_text(encoding="utf-8")
                try:
                    fm_raw, content = split_frontmatter(body, skill_md)
                    fm = parse_strict_yaml_mapping(fm_raw, str(skill_md), quoted_string_keys={"description"})
                    require(set(fm.keys()) == {"name", "description"},
                            f"{skill_md}: frontmatter must contain exactly 'name' and 'description'")
                    require(fm.get("name") == skill_name,
                            f"{skill_md}: frontmatter name '{fm.get('name')}' differs from directory '{skill_name}'")
                    require(isinstance(fm.get("description"), str) and bool(fm["description"].strip()),
                            f"{skill_md}: description must be a nonempty quoted string")
                    require(bool(re.search(r"^#\s+\S+", content, re.M)) and len(content.split()) >= 20,
                            f"{skill_md}: skill body is empty or too short")
                except ValueError as err:
                    errors.append(str(err))
                word_count = len(body.split())
                limit = SKILL_WORD_LIMITS[skill_name]
                require(word_count <= limit,
                        f"{skill_md}: {word_count} words exceeds ceiling of {limit} words")

            openai_yaml = skill_root / "agents/openai.yaml"
            require(openai_yaml.is_file(), f"{openai_yaml}: Codex metadata missing")
            if openai_yaml.is_file():
                try:
                    meta = parse_strict_yaml_mapping(
                        openai_yaml.read_text(encoding="utf-8"),
                        str(openai_yaml),
                        quoted_string_keys={"display_name", "short_description", "default_prompt"},
                    )
                    require(set(meta.keys()) == {"interface", "policy"},
                            f"{openai_yaml}: top-level keys must be 'interface' and 'policy'")
                    iface = meta.get("interface")
                    policy = meta.get("policy")
                    if isinstance(iface, dict):
                        require(set(iface.keys()) == {"display_name", "short_description", "default_prompt"},
                                f"{openai_yaml}: interface must contain display_name, short_description, default_prompt")
                        for k in ("display_name", "short_description", "default_prompt"):
                            require(isinstance(iface.get(k), str) and bool(iface[k].strip()),
                                    f"{openai_yaml}: interface.{k} must be a nonempty quoted string")
                        prompt = iface.get("default_prompt", "")
                        if isinstance(prompt, str):
                            expected_cmd = f"$rad-ai:{skill_name}"
                            raw_tokens = [tok for tok in prompt.split() if "$rad-ai:" in tok]
                            invoked = []
                            for tok in raw_tokens:
                                cleaned = tok.lstrip("`\"'([{").rstrip("`\"')].,;:!?}")
                                invoked.append(cleaned)
                            require(expected_cmd in invoked,
                                    f"{openai_yaml}: default_prompt must invoke '{expected_cmd}'")
                            wrong = sorted(set(invoked) - {expected_cmd})
                            require(not wrong,
                                    f"{openai_yaml}: default_prompt has malformed or wrong skill invocation(s): {', '.join(wrong)}")
                    else:
                        errors.append(f"{openai_yaml}: interface must be a mapping")
                    if isinstance(policy, dict):
                        require(set(policy.keys()) == {"allow_implicit_invocation"},
                                f"{openai_yaml}: policy must contain only allow_implicit_invocation")
                        val = policy.get("allow_implicit_invocation")
                        require(type(val) is bool,
                                f"{openai_yaml}: allow_implicit_invocation must be boolean")
                        if type(val) is bool:
                            expected_val = IMPLICIT_INVOCATION_POLICY[skill_name]
                            require(val is expected_val,
                                    f"{openai_yaml}: allow_implicit_invocation must be {str(expected_val).lower()} for {skill_name}")
                    else:
                        errors.append(f"{openai_yaml}: policy must be a mapping")
                except ValueError as err:
                    errors.append(str(err))

        # Check all markdown internal links and heading anchors stay inside skills/
        md_files = sorted(skills_dir.rglob("*.md"))
        for md_path in md_files:
            body = md_path.read_text(encoding="utf-8")
            for target in re.findall(r"\]\(([^)]+)\)", strip_code(body)):
                if re.match(r"^[a-zA-Z][a-zA-Z0-9+.-]*://", target):
                    errors.append(f"{md_path}: external URL not allowed in self-contained operational files: {target}")
                    continue
                rel_path, _, fragment = target.partition("#")
                resolved = (md_path.parent / rel_path).resolve() if rel_path else md_path.resolve()
                require(resolved.is_relative_to(skills_dir.resolve()),
                        f"{md_path}: reference escapes operational package: {target}")
                require(resolved.is_file(), f"{md_path}: missing reference {target}")
                if fragment and resolved.is_file() and resolved.suffix == ".md":
                    require(fragment in heading_slugs(resolved.read_text(encoding="utf-8")),
                            f"{md_path}: missing heading #{fragment} in {target}")

        # Validate report.py exists and parses cleanly
        report_py = skills_dir / "rad-ai/scripts/report.py"
        require(report_py.is_file(), f"{report_py}: report validator script missing")
        if report_py.is_file():
            try:
                ast.parse(report_py.read_text(encoding="utf-8"), filename=str(report_py))
            except SyntaxError as err:
                errors.append(f"{report_py}: syntax error: {err}")

        # Validate every JSON file in examples/ against an explicit semantic validator
        examples_dir = skills_dir / "rad-ai/examples"
        require(examples_dir.is_dir(), f"{examples_dir}: examples directory missing")
        if examples_dir.is_dir() and report_py.is_file() and not any("report.py" in e for e in errors):
            actual_examples = {p.relative_to(examples_dir).as_posix() for p in examples_dir.rglob("*.json")}
            unexpected = sorted(actual_examples - EXPECTED_EXAMPLE_JSONS)
            missing = sorted(EXPECTED_EXAMPLE_JSONS - actual_examples)
            if unexpected:
                errors.append(f"unvalidated JSON example(s) in examples/: {', '.join(unexpected)}")
            if missing:
                errors.append(f"missing required JSON example(s) in examples/: {', '.join(missing)}")

            for rel in sorted(actual_examples):
                try:
                    load_json_strict(examples_dir / rel)
                except (OSError, ValueError) as err:
                    errors.append(f"{examples_dir / rel}: invalid JSON: {err}")

            if not missing and not unexpected:
                try:
                    spec = importlib.util.spec_from_file_location("rad_ai_pkg_report", report_py)
                    rep = importlib.util.module_from_spec(spec)
                    spec.loader.exec_module(rep)
                    r1 = rep.load(str(examples_dir / "review-r1.json"))
                    r2 = rep.load(str(examples_dir / "review-r2.json"))
                    acc_base = rep.load(str(examples_dir / "acceptance-base.json"))
                    acc = rep.load(str(examples_dir / "acceptance.json"))
                    stage_data = rep.normalize_stage_inputs([str(examples_dir / "outcomes")])
                    tree_view = rep.view_markdown(examples_dir / "outcomes", fmt="tree")
                    table_view = rep.view_markdown(examples_dir / "outcomes", fmt="table")
                    example_checks = [
                        ("verdict review-r1.json", rep.verdict_line(r1), "RETURN R1 (blocking 1, corrections 1)"),
                        ("verdict review-r2.json", rep.verdict_line(r2, [r1]), "ACCEPT R2 (blocking 0, corrections 0)"),
                        ("complete review-r2.json", rep.closure_line(r2, [r1], acc), "COMPLETE R2"),
                        ("acceptance acceptance.json", rep.acceptance_line(acc, [acc_base]), "W1 acceptance 1/1"),
                        ("status outcomes", rep.status_line(stage_data), "W1 (50%) ✅ 1 📋 0 ⚙️ 1 🙋 1"),
                    ]
                    for label, actual, expected_out in example_checks:
                        if actual != expected_out:
                            errors.append(f"example check failed ({label}): got {actual!r}, expected {expected_out!r}")
                    if "✅ `T1a` — Atomic CSV batch importer" not in tree_view:
                        errors.append("example check failed (view tree): missing T1a line")
                    if "| ✅ | `T1a` | Atomic CSV batch importer | `done` |  |" not in table_view:
                        errors.append("example check failed (view table): missing T1a row")
                except Exception as err:
                    errors.append(f"example check failed: {err}")

    if not errors:
        md_count = len(list(skills_dir.rglob("*.md")))
        print(
            f"rad-ai package: 3 skills ({md_count} operational markdown files), "
            f"strict YAML & manifest validation, report.py syntax and all {len(EXPECTED_EXAMPLE_JSONS)} JSON examples OK"
        )
    return errors


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("root", nargs="?", type=Path, default=Path(__file__).resolve().parents[1])
    args = parser.parse_args()
    problems = check(args.root.resolve())
    for problem in problems:
        print(problem)
    raise SystemExit(bool(problems))
