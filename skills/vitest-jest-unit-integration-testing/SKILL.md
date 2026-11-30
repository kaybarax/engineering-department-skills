---
name: vitest-jest-unit-integration-testing
description: "Use when adding, fixing or reviewing unit or integration tests in JavaScript or TypeScript: Vitest or Jest setup, moving from Jest to Vitest, test databases, coverage limits, or tests that look weak, skipped or assertion-free."
license: Apache-2.0
metadata:
  department: qa-testing-cicd
  requires: agent-working-agreement engineering-contract software-engineering-architecture-patterns repository-hygiene
  last-verified: "2026-11-29"
---

# Unit and Integration Testing (Vitest / Jest)

## Purpose & When to Use

Set up or extend unit and integration tests whose result can be trusted, and install gates that reject weak tests. **Vitest is the default, Jest is kept where a project already uses it.** Contracts between services: `contract-testing`. Browser journeys: `playwright-web-e2e`, or `cypress-web-e2e` where a project uses Cypress; the integrity scan here also reads `*.cy.*` files, specs under a custom `specPattern`, `cypress.config.*`, the support file wherever it is, and what these import. Unstable tests: `flaky-test-management`. Python and Go: `python-quality-testing`, `go-quality-testing`.

## Architecture & Design Pattern Mandate

Before designing or changing code, consult [software-engineering-architecture-patterns](../software-engineering-architecture-patterns/SKILL.md) (architectures, design patterns) and [software-engineering-principles](../software-engineering-principles/SKILL.md), and look for existing code to reuse first.

**Usually fits here:**

- **Hexagonal test boundaries.** Unit tests exercise domain code through its public interface with in-memory fakes at ports. Integration tests exercise real adapters against a real, disposable datastore.
- **Builder** for test data keeps the one relevant value visible in each test.
- **Adapter by neutral report.** Every runner writes JUnit XML; one script judges it. Changing the runner does not change the gate.
- **Ratchet.** `quality-baseline.json` records the current level; it may rise, not fall. Trade-off: removing a feature needs a recorded, approved decrease.
- **Plug-in gate** through `scripts/verify.d/`.

**Usually wrong here:** mocks of what you own or of the database (they repeat the code); a shared mutable fixture (**Singleton**); a runner change without a named need.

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

- **Standalone (default):** files at the repository root. **Several services or monorepo:** runner config, `quality-baseline.json` and scripts per package, gate scripts once in the root `scripts/`. The gates run every package that has `test:unit` or `test:integration` (not a root script that only delegates); none, or a package with tests but without the script, fails. The integrity scan covers the whole repository once.
- **Greenfield:** everything below. **Brownfield:** keep the runner, locations and passing tests; adopt the gates one at a time.

## Handoff Contract

- **Consumes:** source layout, `engineering-manifest.json` (runner per package), datastore choice, acceptance criteria from `requirements-intake-and-spec` if present.
- **Produces:** runner config, `scripts/test-integrity.mjs`, `scripts/check-tests.mjs`, `quality-baseline.json`, `scripts/verify.d/{20-test-integrity,40-unit-tests,70-integration-tests}.sh`, scripts `test:unit` and `test:integration`, JUnit in `reports/`.
- **Next Recommended Skills:** `test-first-development`, `contract-testing`, `playwright-web-e2e`, `flaky-test-management`, `github-actions-ci-cd`.

## Prerequisites & Latest-Version Check

- Node 22.18+ (Vitest 5 needs 22.12+, `@babel/parser` 8 needs 22.18+; on older Node use `@babel/parser` 7, which the scan also supports). Docker for Testcontainers.
- Look up current versions with `npm view <package> version engines`; read the runner's migration guide before a major upgrade. Checked 2026-11-29: Vitest 5.1.2, Jest 30.5.2, `@babel/parser` 8.1.3 and 7.29.15.

## Inputs to Confirm

Take the stated default or infer it from the project, state the assumption and continue; ask only when no safe default exists; approvals named below still hold.

1. Runner: keep the existing one; otherwise Vitest.
2. Datastores for integration tests: Testcontainers (default) or a local Compose database.
3. Who approves a baseline decrease. Put `quality-baseline.json`, `scripts/` and `.github/` under that person in `CODEOWNERS`.

## Step-by-Step Procedure

### Greenfield Path

1. **Install.** Add as dev dependencies: `vitest @vitest/coverage-v8 @babel/parser`, plus `@testcontainers/postgresql` or the module for your datastore (Jest: `jest jest-junit @babel/parser` and the TypeScript transform the project uses).
2. **Copy** [vitest.config.ts](assets/vitest.config.ts) or [jest.config.mjs](assets/jest.config.mjs) and add the package scripts given in its header comment. It replaces a `vitest.config.ts` from a service scaffold (for example `nestjs-api-bootstrap`); carry over that file's plugins. `*.test.*` runs as unit, `*.int.test.*` as integration, in `src/` and `test/`. `test:merged` is for projects whose controllers or adapters are reached only by integration tests: coverage is then judged on both suites together. Moving an existing `unit` coverage baseline to `merged` needs `approvedDecreases` entries with `"to": null`. For `tsconfig` path aliases set Vite's `resolve.tsconfigPaths: true` (Vite 8+), Jest `moduleNameMapper`.
3. **Copy the gates** into `scripts/`: [test-integrity.mjs](scripts/test-integrity.mjs), [check-tests.mjs](scripts/check-tests.mjs), [selftest.mjs](scripts/selftest.mjs); and [20-test-integrity.sh](assets/verify.d/20-test-integrity.sh) and [40-unit-tests.sh](assets/verify.d/40-unit-tests.sh) into `scripts/verify.d/`. Copy [70-integration-tests.sh](assets/verify.d/70-integration-tests.sh) together with the first integration suite; before that it fails, because no package has `test:integration`. With skills installed in the project, also copy the two installed-skills scripts (`repository-hygiene` step 2), otherwise the skills' own tests are scanned. Copy `scripts/verify.sh` and `each-package.mjs` (`assets/` of `engineering-contract`) to `scripts/` if missing. Ignore `reports/` and `coverage/` in Git.
4. **Prove the gates** before trusting them: `node scripts/selftest.mjs` (several services: `node ../../scripts/selftest.mjs` in one of them) must end with `0 wrong`.
   **Bun service:** the same gates. Package scripts: `"test:unit": "bun test --path-ignore-patterns='**/*.int.test.*' --path-ignore-patterns='**/*.quarantined.*' --coverage --coverage-reporter=lcov --coverage-dir=coverage --reporter=junit --reporter-outfile=reports/unit.xml"` and, with an integration suite, `"test:integration": "bun test .int.test. --reporter=junit --reporter-outfile=reports/integration.xml"`. Bun writes lcov, without branches, and leaves out files that no test loads; `check-tests.mjs` counts those under `src/` as uncovered. Create `reports/` before a run by hand; Bun does not.
5. **Write tests first** (`test-first-development`): write one test, run it, show it failing for the expected reason, write the code, show it passing. For a bug fix, the test must fail on the unfixed code.
6. **Integration harness.** Copy [assert-test-target.ts](assets/integration/assert-test-target.ts) and [global-setup.ts](assets/integration/global-setup.ts) to `test/integration/`; set the datastore image to production's major version. Call `assertTestTarget` before every reset, seed, truncate or migration. It refuses unless `APP_ENV` is `local`/`test`, every host is loopback or in `DESTRUCTIVE_ALLOWED_HOSTS`, and the database is named `*_test`. After changing it, run [its test](assets/integration/assert-test-target.test.mjs) from the skill folder.
7. **Isolation.** One schema or database per worker, or a transaction rolled back per test. If files share a database, set `fileParallelism: false` (Vitest) or `--runInBand`/`--maxWorkers=1` (Jest). `maxConcurrency` does not help: it only limits `test.concurrent` inside one file.
8. **Record the baseline** once both suites pass: run `check-tests.mjs` with `--write` for each suite, including `merged` if used (see Verification), review the numbers, commit the file. Coverage `include` must cover all source, otherwise unimported files are not counted.

### Brownfield Path

1. **Discover (read-only):**
   ```bash
   git ls-files | grep -E '(vitest|jest)[^/]*config|\.(test|spec)\.' | head -50
   node -p "JSON.stringify(require('./package.json').scripts, null, 2)"
   git grep -nE '\.(only|skip|todo|fails)\(|(^|[^A-Za-z0-9_.])(xit|xdescribe|fit)\(|passWithNoTests|\|\| true' -- '*.ts' '*.tsx' '*.js' package.json .github
   ```
2. Run the existing suite; record counts, failures and time. Report existing failures; do not hide them.
3. Scan, without writing to the project. The two installed-skills scripts keep installed skills out of the list; `<skills>` is the folder that holds the skills. Show the list.
   ```bash
   d=$(mktemp -d) && cp <skills>/vitest-jest-unit-integration-testing/scripts/test-integrity.mjs <skills>/repository-hygiene/scripts/list-installed-skills.mjs <skills>/completion-verification/scripts/installed-skills.mjs "$d" && node "$d/test-integrity.mjs" --root .
   ```
   State the order of fixing and the reason, and continue. Fix the tests; do not add exclusions. Install `20-test-integrity.sh` when the list is empty.
4. Add a JUnit reporter and write the baseline at today's level of counts and coverage, even if low. Raise it with each change. **A baseline needs a suite without failed or skipped tests**; `--write` refuses any other. Until then do not install `40-unit-tests.sh` (or the `70-` script): with the user's yes, record the failing tests with `manifest.mjs record known-failures --run "node --run test:unit" --junit reports/unit.xml ...` (`engineering-contract`, `references/manifest.md`), which names them, may only shrink and needs an approval. Then fix each one, quarantine it or remove it (`flaky-test-management`, approval), and install the gate.
5. Installed earlier? Delete the old `scripts/verify.d/50-integration-tests.sh` and move `TEST_DATASTORE_HOSTS` entries to `DESTRUCTIVE_ALLOWED_HOSTS`. Keep existing file names. New files use `*.test.*` and `*.int.test.*`. Rename only when the request covers it.
6. Moving a package from Jest to Vitest (only for a named need; state it): follow [jest-to-vitest.md](references/jest-to-vitest.md), with test names and counts compared before and after.

### Everyday Work

- Change behaviour: test first, then code, then `bash scripts/verify.sh`.
- A test fails: the code or the test is wrong. Find out which before editing either. If an assertion is to change, state which requirement changed.
- Coverage rises: rerun `check-tests.mjs --write` and commit the raised baseline.
- What makes a test good and how to review one: [test-quality.md](references/test-quality.md).

### Approval Stops

Show the exact change and wait for a yes before: lowering a baseline value (add an `approvedDecreases` entry naming the person who approved; never fill in a name yourself), deleting or disabling a test, quarantining a test (`flaky-test-management`), adding to `DESTRUCTIVE_ALLOWED_HOSTS`, or loosening a gate script.

## Owned Files & Environment Contract

- **Owned:** runner config, `test/integration/*`, `scripts/{test-integrity,check-tests,selftest}.mjs`, `scripts/verify.d/{20-test-integrity,40-unit-tests,70-integration-tests}.sh`, `quality-baseline.json`. Test files belong to the code they test.
- **`.env.example` block:** `TEST_DATABASE_URL=`, `TEST_MONGODB_URI=`, `DESTRUCTIVE_ALLOWED_HOSTS=` (compose service names, normally blank; keep one entry if another skill added it). Tests never read `DATABASE_URL` or `MONGODB_URI`.

## Verification & Smoke Tests

```bash
node scripts/selftest.mjs                  # gates reject every bad fixture
node scripts/test-integrity.mjs            # no focused/disabled/assertion-free/tautological/self-mocking tests
node --run test:unit
node scripts/check-tests.mjs --suite unit --junit reports/unit.xml --coverage coverage/coverage-summary.json
APP_ENV=test node --run test:integration
node scripts/check-tests.mjs --suite integration --junit reports/integration.xml
VERIFY_BASE_REF=origin/main bash scripts/verify.sh   # also rejects a lowered baseline
APP_ENV=production node --run test:integration 2>&1 | grep 'refusing: APP_ENV'   # fails if the guard is missing
```

Also break the code under test on purpose (flip a condition), show a test go red, and undo it. Report that output. A test that stays green proves nothing.

## Common Failure Modes & Rollback

- **`weak-script`:** the script or gate loses the exit code of the run (`| tee` without `set -o pipefail`, `|| echo`, `; echo`), or overrides the checked config. Write `set -o pipefail`, `|| exit 1`, `|| code=$?` with a later `exit "$code"`, or use `&&`.
- **`zero tests ran` / `no report`:** include pattern or project name is wrong, or the runner crashed. Never add `passWithNoTests`.
- **Integrity false positive:** rewrite the test plainly (inline body, no conditional assertions). If the rule itself is wrong, report it with the example. In Cypress specs `.should()` counts only on a chain that starts with `cy`: put page-object checks in helpers named `expect...`, or write the chain in the test.
- **Jest does not exit:** close pools, servers and telemetry in teardown; diagnose with `jest --detectOpenHandles --runInBand`. Do not use `--forceExit`.
- **`Could not find a working container runtime`:** set `DOCKER_HOST` from `docker context inspect`; with Colima also `TESTCONTAINERS_DOCKER_SOCKET_OVERRIDE=/var/run/docker.sock`.
- **What the gates cannot see:** a wrong expected value, an over-mocked test, and the list in [test-quality.md](references/test-quality.md). Those need review and the deliberate-break check.
- **Rollback:** revert only the owned paths above, from the restore point taken at the start. Failing tests stay in the blocking run; quarantine goes through `flaky-test-management` with approval.
