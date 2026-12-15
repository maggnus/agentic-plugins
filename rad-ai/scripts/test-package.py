"""Exercise package constraints on temporary source fixtures, never installed plugins."""

import json
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import unittest


SOURCE = Path(__file__).resolve().parents[1]


class PackageTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory(prefix="rad-package-test-")
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name) / "rad-ai"
        for name in ("skills", ".claude-plugin", ".codex-plugin"):
            shutil.copytree(SOURCE / name, self.root / name)

    def result(self):
        return subprocess.run(
            [sys.executable, str(SOURCE / "scripts/check-package.py"), str(self.root)],
            capture_output=True, text=True,
        )

    def assert_rejected(self, fragment=None):
        res = self.result()
        self.assertEqual(res.returncode, 1, res.stdout + res.stderr)
        if fragment:
            self.assertIn(fragment, res.stdout + res.stderr)

    def test_valid_shared_package(self):
        res = self.result()
        self.assertEqual(res.returncode, 0, res.stdout + res.stderr)

    def test_skill_word_ceilings_enforced(self):
        limits = {
            "skills/rad-ai/SKILL.md": 1500,
            "skills/rad-ai-build/SKILL.md": 900,
            "skills/rad-ai-review/SKILL.md": 900,
        }
        for rel, ceiling in limits.items():
            path = self.root / rel
            original = path.read_text(encoding="utf-8")
            current = len(original.split())
            pad_ok = ceiling - current
            with self.subTest(rel, words=ceiling):
                path.write_text(original + "\n" + "word " * pad_ok, encoding="utf-8")
                self.assertEqual(self.result().returncode, 0)
            with self.subTest(rel, words=ceiling + 1):
                path.write_text(original + "\n" + "word " * (pad_ok + 1), encoding="utf-8")
                self.assert_rejected("exceeds ceiling")
            path.write_text(original, encoding="utf-8")

    def test_references_have_no_word_or_line_ceiling(self):
        path = self.root / "skills/rad-ai/references/contracts.md"
        path.write_text(path.read_text(encoding="utf-8") + "\n" + ("note\n" * 600), encoding="utf-8")
        res = self.result()
        self.assertEqual(res.returncode, 0, res.stdout + res.stderr)

    def test_platform_hooks_are_rejected(self):
        for platform in (".claude-plugin", ".codex-plugin"):
            path = self.root / platform / "plugin.json"
            original = path.read_text(encoding="utf-8")
            with self.subTest(platform):
                path.write_text(json.dumps({**json.loads(original), "hooks": "./hooks/hooks.json"}), encoding="utf-8")
                self.assert_rejected("hooks")
            path.write_text(original, encoding="utf-8")
        path = self.root / "skills/rad-ai/SKILL.md"
        original = path.read_text(encoding="utf-8")
        path.write_text(original.replace("---\n", "---\nhooks: \"none\"\n", 1), encoding="utf-8")
        self.assert_rejected()
        path.write_text(original, encoding="utf-8")
        (self.root / "hooks").mkdir()
        self.assert_rejected("hooks")

    def test_manifest_validation_rejects_non_object_nonfinite_and_missing_fields_C2(self):
        for platform in (".claude-plugin", ".codex-plugin"):
            path = self.root / platform / "plugin.json"
            original = path.read_text(encoding="utf-8")
            with self.subTest(platform, case="json_array"):
                path.write_text("[]", encoding="utf-8")
                self.assert_rejected("JSON object")
            with self.subTest(platform, case="nan_constant"):
                path.write_text('{"name": "rad-ai", "extra": NaN}', encoding="utf-8")
                self.assert_rejected("non-finite")
            path.write_text(original, encoding="utf-8")

        for field in ("description", "author"):
            originals = {}
            for platform in (".claude-plugin", ".codex-plugin"):
                path = self.root / platform / "plugin.json"
                originals[platform] = path.read_text(encoding="utf-8")
                data = json.loads(originals[platform])
                data.pop(field, None)
                path.write_text(json.dumps(data), encoding="utf-8")
            with self.subTest(missing=field):
                self.assert_rejected(field)
            for platform, orig in originals.items():
                (self.root / platform / "plugin.json").write_text(orig, encoding="utf-8")

    def test_missing_or_extra_skill_is_rejected(self):
        shutil.rmtree(self.root / "skills/rad-ai-review")
        main_skill = self.root / "skills/rad-ai/SKILL.md"
        main_skill.write_text(
            main_skill.read_text(encoding="utf-8").replace("[rad-ai-review](../rad-ai-review/SKILL.md)", "review"),
            encoding="utf-8",
        )
        self.assert_rejected("exactly")

    def test_skill_frontmatter_and_body_validation_B8(self):
        path = self.root / "skills/rad-ai/SKILL.md"
        original = path.read_text(encoding="utf-8")
        fm_end = original.index("\n---\n", 4)
        body_part = original[fm_end:]

        cases = {
            "badname key": original.replace("name: rad-ai", "badname: rad-ai", 1),
            "B8: description null": "---\nname: rad-ai\ndescription: null" + body_part,
            "unquoted colon in description": "---\nname: rad-ai\ndescription: Unquoted: colon" + body_part,
            "empty body after frontmatter": original[:fm_end] + "\n---\n",
            "duplicate frontmatter key": original.replace("name: rad-ai\n", "name: rad-ai\nname: rad-ai\n", 1),
        }
        for name, content in cases.items():
            with self.subTest(name):
                path.write_text(content, encoding="utf-8")
                self.assert_rejected()
            path.write_text(original, encoding="utf-8")

    def test_openai_yaml_strict_validation_B8(self):
        path = self.root / "skills/rad-ai-review/agents/openai.yaml"
        original = path.read_text(encoding="utf-8")

        cases = {
            "empty file": "",
            "syntax broken yaml": "interface:\n  display_name: [broken\n",
            "B8: display_name integer 123": original.replace('"RAD Acceptance"', "123"),
            "B8: display_name False": original.replace('"RAD Acceptance"', "False"),
            "B8: display_name dash": original.replace('"RAD Acceptance"', "-"),
            "B8: display_name null": original.replace('"RAD Acceptance"', "null"),
            "B8: suffixed skill invocation $rad-ai:rad-ai-review_other": original.replace(
                "$rad-ai:rad-ai-review", "$rad-ai:rad-ai-review_other"
            ),
            "C7: glued prefix use$rad-ai:rad-ai-review": original.replace(
                "Use $rad-ai:rad-ai-review", "use$rad-ai:rad-ai-review"
            ),
            "C7: dotted suffix $rad-ai:rad-ai-review.extra": original.replace(
                "$rad-ai:rad-ai-review", "$rad-ai:rad-ai-review.extra"
            ),
            "wrong skill invocation in prompt": original.replace("$rad-ai:rad-ai-review", "$rad-ai:rad-ai-build"),
            "missing invocation in prompt": original.replace("$rad-ai:rad-ai-review", "review"),
            "wrong implicit invocation policy on review": original.replace(
                "allow_implicit_invocation: false", "allow_implicit_invocation: true"
            ),
            "duplicate key in yaml": original + "policy:\n  allow_implicit_invocation: false\n",
            "tab indentation": original.replace("  display_name:", "\tdisplay_name:"),
        }
        for name, content in cases.items():
            with self.subTest(name):
                path.write_text(content, encoding="utf-8")
                self.assert_rejected()
            path.write_text(original, encoding="utf-8")

        # C7 positive: trailing punctuation and backticks around invocation remain valid
        path.write_text(
            original.replace("Use $rad-ai:rad-ai-review to", "Run `$rad-ai:rad-ai-review`."),
            encoding="utf-8",
        )
        self.assertEqual(self.result().returncode, 0)
        path.write_text(original, encoding="utf-8")

        path.unlink()
        self.assert_rejected("metadata missing")

    def test_report_py_syntax_and_all_examples_validated_B9_C2(self):
        report_py = self.root / "skills/rad-ai/scripts/report.py"
        original = report_py.read_text(encoding="utf-8")
        report_py.write_text("def broken(:\n    pass\n", encoding="utf-8")
        self.assert_rejected("syntax error")
        report_py.write_text(original, encoding="utf-8")

        ex = self.root / "skills/rad-ai/examples/review-r2.json"
        ex_orig = ex.read_text(encoding="utf-8")
        ex.write_text(ex_orig.replace('"reviewer": "independent"', '"reviewer": "self"'), encoding="utf-8")
        self.assert_rejected("example check failed")
        ex.write_text(ex_orig, encoding="utf-8")

        # B9: unknown JSON example must be rejected instead of silently accepted
        rogue = self.root / "skills/rad-ai/examples/review-r3.json"
        rogue.write_text('{"verdict": "ACCEPT", "round": 3}\n', encoding="utf-8")
        self.assert_rejected("unvalidated JSON example")
        rogue.unlink()

        # C2: NaN in example JSON must be rejected
        ex.write_text(ex_orig.replace('"round": 2', '"round": NaN'), encoding="utf-8")
        self.assert_rejected("non-finite")
        ex.write_text(ex_orig, encoding="utf-8")

    def test_links_must_stay_inside_skills_and_resolve_headings(self):
        outside = self.root / "unbudgeted.md"
        outside.write_text("Outside", encoding="utf-8")
        path = self.root / "skills/rad-ai/references/contracts.md"
        original = path.read_text(encoding="utf-8")

        path.write_text(original + "\nSee [outside](../../../unbudgeted.md).\n", encoding="utf-8")
        self.assert_rejected("escapes")
        path.write_text(original, encoding="utf-8")

        path.write_text(original + "\nSee [web](https://example.com).\n", encoding="utf-8")
        self.assert_rejected("external URL")
        path.write_text(original, encoding="utf-8")

        review = self.root / "skills/rad-ai-review/SKILL.md"
        review.write_text(
            review.read_text(encoding="utf-8") + "\nSee [missing](../rad-ai/references/contracts.md#no-such-heading).\n",
            encoding="utf-8",
        )
        self.assert_rejected("missing heading")

    def test_platform_versions_must_match(self):
        path = self.root / ".codex-plugin/plugin.json"
        data = json.loads(path.read_text(encoding="utf-8"))
        data["version"] = "0.0.0+codex.20000101000000"
        path.write_text(json.dumps(data), encoding="utf-8")
        self.assert_rejected("Codex version")


if __name__ == "__main__":
    unittest.main()
