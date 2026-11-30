---
name: flaky-test-management
description: "Use when a test passes sometimes and fails sometimes, CI needs re-runs to go green, someone wants to skip, retry or quarantine a test, or to measure and fix unstable tests."
license: Apache-2.0
metadata:
  department: qa-testing-cicd
  requires: agent-working-agreement engineering-contract software-engineering-architecture-patterns
  last-verified: "2026-11-29"
---

# Flaky Test Management

## Purpose & When to Use

Find, prove, fix and, only with approval, temporarily isolate unstable tests. A flaky test is a defect in the test **or in the product** (race, leak, missing wait). Retrying until green hides both.

## Architecture & Design Pattern Mandate

Before designing or changing code, consult [software-engineering-architecture-patterns](../software-engineering-architecture-patterns/SKILL.md) (architectures, design patterns) and [software-engineering-principles](../software-engineering-principles/SKILL.md), and look for existing code to reuse first.

**Usually fits here:**

- **Measure, then fix** (no guess without evidence): outcome per test over many runs of unchanged code.
- **Time-boxed quarantine as data** (policy as code): file name plus an approved, expiring entry, checked by a gate. The gate knows JavaScript, TypeScript, Python and Go file names. Trade-off: renaming the file is visible on purpose.
- **Dependency Injection** of clock, random source and port: the usual real fix.
- **Plug-in gate** through `scripts/verify.d/`.

**Usually wrong here:** **Retry** as a fix (it hides races in test and product); longer timeouts or sleeps; a **Singleton** shared fixture.

**Explain as you go:** state the choice and reason at the size `software-engineering-architecture-patterns` gives (a rejected alternative from Significant up), in the reply or where the work is recorded, and continue. Working rule 3, `agent-working-agreement` Approval and every stop named in this skill still need a yes first.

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

## Topology & Execution Mode

Standalone and monorepo: one `quarantine.json` at the root. **Greenfield:** install the gate while the list is empty. **Brownfield:** measure before changing anything.

## Handoff Contract

- **Consumes:** a test command that writes JUnit, failing CI run links. Optional: `scripts/check-tests.mjs` and `quality-baseline.json`, if `vitest-jest-unit-integration-testing` is used. Nothing here installs a package.
- **Produces:** `scripts/detect-flakes.mjs`, `scripts/check-quarantine.mjs`, `scripts/verify.d/25-quarantine.sh`, `quarantine.json`, a cause and fix per test.
- **Next Recommended Skills:** `systematic-debugging-workflow`, `vitest-jest-unit-integration-testing`, `playwright-web-e2e`.

## Prerequisites & Latest-Version Check

Node 22+, Git. Runner flags below: confirm with the installed runner's `--help`.

## Inputs to Confirm

Take the stated default or infer it from the project, state the assumption and continue; ask only when no safe default exists; approvals named below still hold.

1. Which test and which runs failed (links or logs).
2. Who may approve a quarantine, and who owns the fix.

## Step-by-Step Procedure

### Greenfield Path

Copy [scripts/](scripts/) to `scripts/`, [25-quarantine.sh](assets/verify.d/25-quarantine.sh) to `scripts/verify.d/` and [quarantine.json](assets/quarantine.json) to the root. Add `quarantine.json` to `CODEOWNERS`. Leave quarantined files out of the main run:

| Runner | Set-up |
|---|---|
| Vitest, Jest, Playwright | done in the configs of `vitest-jest-unit-integration-testing` and `playwright-web-e2e`; other configs: exclude `*.quarantined.*` |
| Cypress | file `x.quarantined.cy.ts`: the config of `cypress-web-e2e` leaves it out; other configs: `excludeSpecPattern: '**/*.quarantined.cy.ts'` |
| Maestro | tag `quarantine` in the flow's header; the gate run passes `--exclude-tags=quarantine` (`maestro-mobile-e2e`) |
| node --test | pass only the other files: Node has no exclude option for test files |
| pytest | file `test_x_quarantined.py` (or `x_quarantined_test.py`); `addopts = "--ignore-glob=*_quarantined*.py"` |
| Go | file `x_quarantined_test.go` starting with `//go:build quarantine`; run it with `go test -tags quarantine ./...` |

Excluding is an edit of runner configuration: show it, it is a REVIEW line in `completion-verification`.

### Brownfield Path

1. **Discover (read-only):**
   ```bash
   git grep -nE 'retry|retries|retryTimes|flaky|\.(skip|fixme)\(' -- '*.ts' '*.js' '*.py' '*.go' '*.yml' | head -50
   gh run list --workflow ci.yml --limit 100 --json conclusion,attempt,headSha,url --jq '[.[] | select(.attempt > 1)]'
   ```
2. Report how often CI needed a second attempt. Remove retries only after the tests behind them are fixed or their state is agreed.

### Fixing one test

1. **Reproduce:** `node scripts/detect-flakes.mjs --junit reports/unit.xml --runs 30 -- node --run test:unit`. Playwright: `npx playwright test <file> --repeat-each=30`. If it never fails, change conditions: one worker, all workers, random order (Vitest `--sequence.shuffle.tests`), slower CPU, other time zone, alone versus after the rest.
2. **Classify:**

   | Sign | Usual cause | Fix |
   |---|---|---|
   | fails only with others | shared data, globals, port | own data per test, reset in `beforeEach`, port 0 |
   | fails only in random order | order dependence | create state in the test |
   | fails when slow | sleep, missing wait, short timeout | wait for the condition; await the call |
   | fails near midnight, month end, elsewhere | clock, time zone, locale | inject the clock, fix zone |
   | rows in different order | no `ORDER BY`, map iteration | order explicitly, or compare as a set |
   | un-awaited error elsewhere | floating promise, leaked handle | await it, close it |
   | fails for real users too | race in the product | fix the product, keep the test |

3. **Fix the cause** with the smallest change. Longer timeouts, sleeps and retries are not fixes.
4. **Prove it:** run at least as many times as needed. A test failing 1 in 20 passes 30 clean runs by luck about 21% of the time (0.95^30); 60 runs bring that to about 5%, 90 to about 1%. Show the command and output before and after.

### Quarantine (needs approval)

Only if the test blocks others, the cause is not found after real work, and the risk of not running it is stated. **Stop** and show: test, failure rate with evidence, what goes unchecked, owner, expiry. After a yes from a person:

1. Move only the unstable test to its own file and rename it: `x.quarantined.test.ts`, `x.quarantined.int.test.ts`, `x.quarantined.e2e.ts`, `x.quarantined.cy.ts`, `test_x_quarantined.py` or `x_quarantined_test.go`. Maestro: keep the flow's name and add the tag `quarantine` to the `tags` list of its header; a header that the gate cannot read fails. Never `.skip`, `.fixme` or a retry.
2. Add to `quarantine.json`, with the approver's name as given by them:
   ```json
   {"file":"src/x.quarantined.test.ts","issue":"#123","owner":"<person>","approvedBy":"<person>","since":"YYYY-MM-DD","expires":"YYYY-MM-DD","evidence":"3 of 60 runs failed, run link"}
   ```
   The gate allows 14 days and 5 files. Renewing needs a new approval, not a date edit.
3. If the project has `quality-baseline.json`: the lower test count needs an `approvedDecreases` entry in `quality-baseline.json` under the same approval.
4. Keep running it: `npx vitest run --project quarantine` or `E2E_QUARANTINED=1 npx playwright test`; Cypress: `E2E_QUARANTINED=1 node scripts/cypress-run.mjs`; Maestro: only the command under **Quarantine** in [`maestro-mobile-e2e`](../maestro-mobile-e2e/SKILL.md#everyday-work), which names the device and keeps the test password out of `~/.maestro`; pytest: name the file; Go: `-tags quarantine`.
5. Leaving quarantine: fix, prove, rename back (Maestro: remove the tag), remove the entry, raise the baseline. Deleting the test is a separate approval that names what is no longer checked.

### Everyday Work

A red run on an unrelated change: read the failure first. "Flaky" is a claim that needs two outcomes on the same commit. If you re-run, say so and record it.

### Approval Stops

Quarantining, renewing, deleting a test, changing the limits in `check-quarantine.mjs`, adding any retry.

## Owned Files & Environment Contract

Owned: files under Produces. Environment: none beyond the runner's.

## Verification & Smoke Tests

```bash
node scripts/check-quarantine.mjs
node scripts/detect-flakes.mjs --junit reports/unit.xml --runs 10 -- node --run test:unit
```

Prove the gate: create an empty `src/probe.quarantined.test.ts`, show it fail, delete it. Expiry fails the build on purpose.

## Common Failure Modes & Rollback

- **`no tests were recorded`:** the command does not write that JUnit path.
- **`ended abnormally`:** the runner crashed or leaked; that is instability too.
- **Everything is flaky:** look for one shared cause (database, clock, resource limits) first.
- **Rollback:** rename the file back, remove its entries. Revert only the owned paths.
