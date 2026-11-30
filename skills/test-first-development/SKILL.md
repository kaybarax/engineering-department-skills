---
name: test-first-development
description: "Use when adding or changing behaviour, fixing a bug, or someone says TDD, 'write tests' or 'test first': write a failing test, see it fail for the right reason, make it pass with the least code, then tidy."
license: Apache-2.0
metadata:
  department: engineering-process
  kind: process
  requires: agent-working-agreement engineering-contract software-engineering-architecture-patterns
---

# Test-First Development

## Purpose & When to Use

Every behaviour change and bug fix. Exempt: formatting, comments, generated files, configuration without logic, throwaway spikes (deleted, not merged). Anything else exempt needs the user's yes, because it weakens a check.

<!-- working-rules:start -->
## Working Rules

These apply to every step below. Full version: `agent-working-agreement`.

1. **Look it up.** Take versions, flags, API names, config keys and addresses from current official docs or the installed tool's `--help`, never from memory. Cannot confirm it? Say so.
2. **Read before writing.** Detect the package manager, conventions and existing files first. Never overwrite an existing file without showing the diff.
3. **Stop for a yes** before any action that is destructive, costly, public, aimed at a shared or production system, moves money, weakens security, or cannot be undone, and at every stop this skill names. Show the exact command and target first.
4. **Prove it.** Report the command, its exit code and the relevant output. "No tests found" is a failure.
5. **When a check fails, fix the cause or stop and report.** Never skip, delete, weaken or quarantine a test, lower a threshold, or bypass a hook to get a pass.
6. **Undo only your own changes.** Never use `git checkout -- .`, `git reset --hard` or `git clean` as rollback.
7. **Use the shared contract** in `engineering-contract` for ports, health paths, env names, auth, errors and file ownership. Read `engineering-manifest.json` first if present and record what you did in it.
8. **Choose deliberately and say why.** Before designing or changing code, consult `software-engineering-architecture-patterns` and `software-engineering-principles`, and look for existing code to reuse. About to write a third copy of the same logic: extract it and reuse it instead. The final reply of every task that changed something contains this line, with real names:
   `Why this path: <architecture or pattern> + <principle>, because <reason>; reuses <what>; assumes <what>`
   "No pattern needed, because ..." is valid. Order: correct and safe, then simplest (KISS, YAGNI), then SOLID and DRY where a concrete cost justifies them.
<!-- working-rules:end -->

## Procedure

1. **Name the behaviour** in one sentence, from an acceptance criterion or the bug report. Choose the lowest level that can really observe it: unit, then integration, then end to end.
2. **Red.** Write one test. Run only it. It must fail **because the behaviour is missing** (an assertion, or a clean "not found"), not because of a typo, import or set-up error. Copy the failing line into your notes.
   - It passes at once: the behaviour exists or the test is wrong. Find out which before continuing.
3. **Green.** The least code that passes; look for existing code to reuse or extend first, and state the pattern and principle followed (`software-engineering-architecture-patterns`). Run the test, then the whole suite of the package. No other behaviour in the same step.
4. **Tidy.** Apply `software-engineering-principles` to the code you touched, with tests green. Change no behaviour, and no assertion.
5. **Repeat** for the next criterion, including failure, empty, boundary, unauthorised and concurrent cases that apply.

**Rules**
- Assert results a user or caller can see. Do not assert that a mock was called when a result can be checked.
- Mock only what you do not own or cannot run. Own database, queue and HTTP layer: use the real thing in integration tests.
- No sleeps, no real clock, network, randomness or order dependence. Inject them.
- A test you did not see fail is not evidence. Wrote the code first? Prove it afterwards with the script below.
- A failing existing test means the code or the requirement is wrong. Change the test only if the requirement changed, and cite the requirement.
- Bug: the reproducing test comes before the fix, and stays.
- Existing code without tests: first pin current behaviour with characterisation tests where you will edit, then change.

## Verification

```bash
bash <skill-dir>/scripts/prove-red.sh --base <ref-before-change> --test-file <path> \
  --expect '<text of the assertion failure>' --setup '<frozen install command>' -- <command that runs this test>
```

Exit 0 only if the test fails on the old code with that text and passes on the new code. It works on a temporary copy; the working tree is not touched. Then run the full suite: the report shows a test count above zero and no fewer tests than the baseline. Runner set-up: `vitest-jest-unit-integration-testing`, `python-quality-testing`, `go-quality-testing`. Unstable test: `flaky-test-management`.
