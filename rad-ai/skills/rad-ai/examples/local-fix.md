# Example: Five-Minute Local Fix

A local diagnostic typo or formatting bug needs no `docs/rad/` files, no
`acceptance.json`, and no second review context.

## Inline contract

```text
Outcome: CLI prints the missing file path on stderr when the config file does not exist.
Must hold: Exit status remains 2; valid config runs are unchanged.
Out of scope: Config schema validation and interactive prompts.
Risk: local
Proof: Run `python3 -m app --config /nonexistent.toml` and existing CLI unit tests.
```

## Execution and closure

1. Check `git status --short` before editing to confirm no pre-existing edits
   are touched.
2. Edit `app/cli.py` and add a targeted regression test that fails before the
   change and passes after it.
3. Run targeted CLI tests (`exit 0`), the negative CLI command (`expected_exit: 2`,
   `exit: 2`, stderr names `/nonexistent.toml`), and any mandatory repo check.
4. Inspect `git diff`, `git diff --cached` and `git status --short`.
5. Commit (or compute `report.py snapshot` if commits are not authorized) and
   close with explicit self-verification:

```text
SELF-CHECKED R1 (blocking 0, corrections 0)
Revision: 4a1e8f9c2b3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f
Checks:
- `pytest tests/test_cli.py` -> exit 0 (expected 0)
- `python3 -m app --config /nonexistent.toml` -> exit 2 (expected 2), stderr includes path
Unchecked: none
Next step: ready for owner review or merge.
```
