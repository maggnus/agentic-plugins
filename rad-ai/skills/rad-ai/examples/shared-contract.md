# Example: Shared Contract Change Across Consumers

When a shared library or schema changes, land the contract first, verify
affected consumers, and require independent acceptance.

## Contract

```text
Outcome: Add optional keyword-only `max_length=None` to `slugify()` without breaking existing callers.
Must hold:
- Existing calls return identical output when `max_length` is omitted or `None`.
- Non-int or `bool` raises `TypeError`; `<= 0` raises `ValueError`.
- Truncation strips trailing `-` and `_`, preserves `allow_unicode` and lazy inputs.
Out of scope: Template filter arguments and ORM field validators.
Risk: significant (shared utility with template and form consumers).
Proof: Targeted unit suite, template filter consumer suite, and doc examples.
```

## Flow

1. **Scoped investigation (`scale.md`):** trace direct callers (`slugify`
   template filter, model forms, admin) and verify none rely on positional
   varargs after `allow_unicode`. Stop expanding once every direct caller and
   consumer suite is mapped.
2. **Implement (`rad-ai-build`):** edit only permitted paths (`text.py`,
   `test_text.py`, `utils.txt`). Observe new tests fail on original code before
   applying the change. Run targeted tests + consumer suite.
3. **Independent review (`rad-ai-review`):** separate context verifies exact
   revision, inspects complete diff, runs consumer checks and edge cases
   (`bool`, `0`, `-1`, Unicode, trailing separators, lazy strings), and emits
   `ACCEPT R1` (or `RETURN R1` if any requirement fails).
4. **Formal multi-round record examples:** see [review-r1.json](review-r1.json),
   [review-r2.json](review-r2.json) and [acceptance.json](acceptance.json).
