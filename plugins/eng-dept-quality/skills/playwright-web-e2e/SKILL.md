---
name: playwright-web-e2e
description: "Use when a web app needs browser end-to-end tests, a post-deploy smoke test, sign-in reuse in tests, or when existing Playwright tests are slow, brittle or failing in CI."
license: Apache-2.0
metadata:
  department: qa-testing-cicd
  requires: agent-working-agreement engineering-contract software-engineering-architecture-patterns vitest-jest-unit-integration-testing
  last-verified: "2026-11-29"
---

# Playwright Web End-to-End Testing

## Purpose & When to Use

Test the few journeys a user cannot do without (sign in, main task, payment, sign out) in a real browser, plus a read-only smoke suite for deployed environments. Logic belongs in unit tests; service shapes in `contract-testing`; WCAG checks in `accessibility-testing`; unstable tests in `flaky-test-management`. Existing Cypress suite: `cypress-web-e2e`.

## Architecture & Design Pattern Mandate

Before designing or changing code, consult [software-engineering-architecture-patterns](../software-engineering-architecture-patterns/SKILL.md) (architectures, design patterns) and [software-engineering-principles](../software-engineering-principles/SKILL.md), and look for existing code to reuse first.

**Usually fits here:**

- **Layers: specs → page objects/fixtures → browser** (page object as **Facade**). Page objects hold locators and actions; specs hold assertions.
- **Dependency Injection by fixtures (`test.extend`)**: they supply signed-in state, seeded data and API clients.
- **Hermetic tests** (no shared state). Each test creates its own data and runs alone or in any order. Trade-off: more setup code, far fewer order-dependent failures.
- **Plug-in gate** with a neutral JUnit report.

**Usually wrong here:** a deep page-object inheritance tree (use composition); retries to get green; end-to-end tests for logic or service shapes (test pyramid).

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

- **Standalone (default):** `playwright.config.ts` and `e2e/` at the root. **Several services or monorepo:** inside the web app's package, or in an `e2e/` package of its own.
- **Greenfield:** full path below. **Brownfield:** smoke suite and gates first, then migrate one journey at a time.

## Handoff Contract

- **Consumes:** a start command, `/health/ready`, test user, `scripts/check-tests.mjs` and `scripts/test-integrity.mjs` from `vitest-jest-unit-integration-testing`.
- **Produces:** `playwright.config.ts`, `e2e/**`, optional `Dockerfile.playwright`, `scripts/verify.d/75-e2e.sh`, `reports/e2e.xml`.
- **Next Recommended Skills:** `github-actions-ci-cd`, `accessibility-testing`, `flaky-test-management`.

## Prerequisites & Latest-Version Check

- Node 22, 24 or 26 (Playwright no longer tests Node 20). `npm view @playwright/test version`; checked 2026-11-29: 1.65.1, image `v1.65.1-noble`.
- `failOnFlakyTests` needs Playwright 1.52+.

## Inputs to Confirm

Take the stated default or infer it from the project, state the assumption and continue; ask only when no safe default exists; approvals named below still hold.

1. Journeys that must work, from the acceptance criteria. Write them down before the specs.
2. Browsers: Chromium on every pull request; others nightly or on every run.
3. Target: local server started by the config (default), Compose stack, or a deployed URL. **Only `@smoke` tests run against a shared or production URL**; anything that writes data needs a yes naming that URL.
4. Sign-in method; for an external target a dedicated test user. Never a real person's account.

## Step-by-Step Procedure

### Greenfield Path

1. Install `@playwright/test` as an exact dev dependency and its browser: `npx --no-install playwright install chromium`.
2. Copy [playwright.config.ts](assets/playwright.config.ts). Keep `forbidOnly: true` and `failOnFlakyTests: true`: one retry collects a trace, but a test that needed the retry still fails.
3. Copy [deploy-smoke.e2e.ts](assets/e2e/deploy-smoke.e2e.ts) to `e2e/` and replace the heading placeholder.
4. Sign-in: copy [auth.setup.ts](assets/e2e/auth.setup.ts), [sign-in.page.ts](assets/e2e/pages/sign-in.page.ts) and [oidc.sh](assets/e2e/oidc.sh), and check that `.gitignore` has `**/playwright/.auth/` (it holds live cookies; a pattern without `**/` protects only the root). The config then signs in through `/login` and `/api/v1/auth/*` (`identity-provider-auth-contract`) with a throwaway user for each local run. `oidc.sh` starts a pinned Keycloak on loopback port 3018, seeds exactly that user, sets the `AUTH_*` variables and runs the start command; it refuses any `APP_ENV` but `local`/`test`. No CI secret is needed. An API behind the app reads the same variables. Auth module on another origin than the app (single-page app and gateway): set `AUTH_REDIRECT_URI` (`engineering-contract`) to its callback, same host name as the app, for example `http://127.0.0.1:4000/api/v1/auth/callback`; `oidc.sh` and `auth.setup.ts` follow it, and `E2E_SERVER_COMMAND` starts both with `CORS_ALLOWED_ORIGINS` set to the app. Stop it with `APP_ENV=test bash e2e/oidc.sh down`. Several processes, or a `next build` with `output: 'standalone'` (which `next start` does not serve): put the steps into a script and set `E2E_SERVER_COMMAND="bash <script>"`; migrations and other services start there. Without `oidc.sh`, the start command must bring its own provider. If tests change server-side state, use one account per worker.
5. Write each journey test-first. Locator order: `getByRole`, `getByLabel`, `getByText`, then `getByTestId`. No CSS or XPath. Always `await expect(locator)...`; never `waitForTimeout`.
6. Copy the gates if missing (`vitest-jest-unit-integration-testing` steps 3 and 4, with `each-package.mjs`) and [75-e2e.sh](assets/verify.d/75-e2e.sh) to `scripts/verify.d/`. It runs every package with a `playwright.config.ts`; a separate `e2e/` package also needs `lint` and `typecheck` scripts. Ignore `reports/`, `test-results/`, `playwright-report/`.
7. Record the count: `node scripts/check-tests.mjs --suite e2e --junit reports/e2e.xml --write`, then commit `quality-baseline.json`.
8. Optional: [Dockerfile.playwright](assets/Dockerfile.playwright) (npm; change the install lines for another package manager). It runs as `pwuser`, so Chromium keeps its sandbox. Build command is in its header.

### Brownfield Path

1. **Discover (read-only):**
   ```bash
   git ls-files | grep -iE 'playwright|cypress|selenium|webdriver|e2e' | head -50
   git grep -nE 'waitForTimeout|cy\.wait\([0-9]|\.(only|skip|fixme)\(|xpath=|retries' -- '*.ts' '*.js'
   node -p "require('@playwright/test/package.json').version"; grep -rn 'mcr.microsoft.com/playwright' --include='*ockerfile*' --include='*.yml' .
   ```
2. Run the existing suite twice; record passes, failures, flaky tests and duration.
3. State the plan and its reasons. Add the smoke suite and `75-e2e.sh`; leave existing tests and names alone. Installed earlier? Delete the old `scripts/verify.d/60-e2e.sh`.
4. Turn on `failOnFlakyTests`. If that turns CI red, the tests were already unstable: fix them, or use `flaky-test-management`. Do not raise `retries`.

### Everyday Work

- A UI change breaks a test: fix the page object if the locator moved; change an assertion only if the requirement changed, and say which.
- Debug with the trace: `npx playwright show-trace test-results/<test>/trace.zip`.
- Smoke after a deploy: `E2E_BASE_URL=https://… npx playwright test --grep @smoke`.

### Approval Stops

Wait for a yes before: running non-smoke tests against a shared or production URL, quarantining or removing a test, lowering the e2e baseline.

## Owned Files & Environment Contract

- **Owned:** `playwright.config.ts`, `e2e/**`, `Dockerfile.playwright`, `scripts/verify.d/75-e2e.sh`.
- **`.env.example` block:** `E2E_BASE_URL=` (`PLAYWRIGHT_BASE_URL` still works; both set to different values is refused), `E2E_TEST_USER_EMAIL=`, `E2E_TEST_USER_PASSWORD=` (both only for an external target, otherwise generated), `E2E_SERVER_COMMAND=` (default `node --run start`), `E2E_READY_PATH=` (default `/health/ready`). Optional for `oidc.sh`: `E2E_OIDC_PORT`, `E2E_OIDC_NAME`, `E2E_OIDC_AUDIENCE`, `E2E_OIDC_ROLES`, `E2E_OIDC_TENANT`.

## Verification & Smoke Tests

```bash
node scripts/test-integrity.mjs
bash scripts/verify.d/75-e2e.sh
npx playwright test --grep @smoke            # exits 1 with "No tests found" if the tag is missing
npx playwright test --repeat-each=5 e2e/<new>.e2e.ts   # a new test must pass every repeat
```

Break the page on purpose (rename the heading), show the smoke test fail, undo.

## Common Failure Modes & Rollback

- **`Executable doesn't exist` in Docker:** image tag and `@playwright/test` version differ.
- **Chromium crashes in Docker:** run with `--init --ipc=host`.
- **`webServer` times out:** `/health/ready` is not 200; check the server log and dependencies. `E2E_READY_PATH` names another path; choose one that a single-page fallback does not answer.
- **Sign-in fails with `invalid redirect_uri`:** the app's address is not `http://127.0.0.1:$PORT`, set `PUBLIC_BASE_URL`; or the callback is on another origin, set `AUTH_REDIRECT_URI`.
- **Passes alone, fails together:** shared data or account. Give each test its own.
- **Rollback:** revert the owned paths from the restore point. A flaky test stays blocking until it is fixed, or quarantined with approval through `flaky-test-management`; never use `test.fixme()` or more retries to get green.
