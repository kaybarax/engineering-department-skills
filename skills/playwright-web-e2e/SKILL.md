---
name: playwright-web-e2e
description: >-
  Set up Playwright end-to-end (E2E) web testing with Page Object Models,
  authenticated storageState fixtures, trace/video/screenshot artifacts on
  failure, post-deploy smoke suites, and a reproducible Dockerized runner.
---

# Playwright Web End-to-End (E2E) Testing

## Purpose & When to Use

Use this skill to build a fast, flake-resistant **Playwright E2E test suite** for any web application (Next.js, Angular, React/Vite, Remix, SvelteKit), including Page Object Models, reusable authentication fixtures, CI sharding with trace/screenshot artifacts, post-deploy smoke specs, and a deterministic `Dockerfile.playwright` runner.

## Architecture & Design Pattern Mandate

> **Mandatory Companion:** Read and apply [`software-engineering-architecture-patterns`](../software-engineering-architecture-patterns/SKILL.md). Before creating or refactoring E2E test suites, **explicitly state to the user which architecture and design pattern(s) you are applying and why**, including key trade-offs.

- **Default Architecture:** **Layered Test Automation Architecture (Specs → Page Objects / Fixtures → Playwright Browser Drivers)** — test specifications express user journeys in domain terms, while Page Object Models encapsulate resilient accessibility-first locators (`getByRole`, `getByLabel`, `getByTestId`) so UI refactors never ripple across dozens of spec files.
- **Primary Design Patterns:**
  - **Page Object Model (POM)** — isolates DOM selectors and multi-step UI interactions behind typed methods.
  - **Fixture & Dependency Injection (`test.extend`)** — shares pre-authenticated `storageState`, seeded test data, and API clients across tests without redundant UI login flows.
  - **Hermetic Test Isolation** — each test creates its own unique data (or runs against isolated state) and uses Playwright auto-waiting assertions (`await expect(locator).toBeVisible()`) instead of brittle `waitForTimeout()`.

## Topology & Execution Mode

- **Topology:**
  - **Standalone (default):** `e2e/` (or `tests/e2e/`), `playwright.config.ts`, `Dockerfile.playwright`, and `test:e2e` / `test:e2e:smoke` scripts in `package.json`.
  - **Monorepo (optional):** App-scoped `apps/web/e2e/` + `apps/web/playwright.config.ts` wired into root `turbo.json` (`test:e2e`) and root/app `Dockerfile.playwright`.
- **Execution Mode:**
  - **Greenfield:** Installs `@playwright/test`, generates `playwright.config.ts` (multi-browser projects, `trace: 'on-first-retry'`, `webServer` hook), Page Objects, auth setup project, `deploy-smoke.spec.ts`, and `Dockerfile.playwright`.
  - **Brownfield:** Audits existing Cypress/Playwright/Selenium specs, flags hardcoded sleeps (`waitForTimeout`), fragile CSS/XPath selectors, or missing trace artifacts, and adds/migrates critical-path specs incrementally without breaking existing CI.

## Handoff Contract

- **Consumes:** Web app `BASE_URL` (local dev or preview/prod URL), health endpoint (`/api/health`), and test user seed credentials (if auth is enabled).
- **Produces:**
  - `playwright.config.ts` (retries in CI, HTML + JUnit reporters, `trace: 'on-first-retry'`, `screenshot: 'only-on-failure'`)
  - `e2e/pages/*.page.ts` (Page Object Models) & `e2e/fixtures/auth.setup.ts`
  - `e2e/deploy-smoke.spec.ts` (fast read-only/synthetic post-deploy smoke suite) & core journey specs
  - `Dockerfile.playwright` (pinned official `mcr.microsoft.com/playwright` image matching installed `@playwright/test` version)
- **Next Recommended Skills:** `jest-unit-integration-testing`, `github-actions-ci-cd`, `load-performance-testing`.

## Prerequisites & Latest-Version Check

- Node.js LTS and package manager (`pnpm`/`npm`/`bun`).
- Before scaffolding, **verify latest stable version** of `@playwright/test` on npm and pin `Dockerfile.playwright` to the **exact matching** `mcr.microsoft.com/playwright:v<X.Y.Z>-noble` (or `jammy`) image tag.

## Inputs to Confirm

1. **Browsers & viewports:** Chromium-only in PR CI + Firefox/WebKit nightly (recommended for speed), or full matrix on every PR?
2. **Target mode:** Start local `webServer` automatically in CI, run against Docker Compose stack, and/or run `deploy-smoke.spec.ts` against deployed preview URLs?
3. **Authentication flow:** Public app, cookie/JWT login (`storageState` reuse), or Web3/OAuth mock?

## Step-by-Step Procedure

### Path A: Greenfield

1. **Install Playwright & Browsers:**
   ```bash
   pnpm add -D @playwright/test
   pnpm exec playwright install --with-deps chromium
   ```
2. **Configure `playwright.config.ts`:**
   - Set `baseURL: process.env.PLAYWRIGHT_BASE_URL || 'http://localhost:3000'`.
   - Set `forbidOnly: !!process.env.CI`, `retries: process.env.CI ? 2 : 0`, `workers: process.env.CI ? 2 : undefined`.
   - Configure artifacts: `trace: 'on-first-retry'`, `screenshot: 'only-on-failure'`, `video: 'retain-on-failure'`.
   - Configure reporters: `[['html', { open: 'never' }], ['junit', { outputFile: 'test-results/junit.xml' }]]`.
   - Wire optional `webServer` block when `PLAYWRIGHT_BASE_URL` is unset.
3. **Create Auth Fixture & Page Object Models (`e2e/pages/`):**
   - Add `e2e/fixtures/auth.setup.ts` that logs in once via API or UI and writes `.auth/user.json` (gitignored); dependent browser projects load `storageState: '.auth/user.json'`.
   - Prefer user-facing locators (`getByRole`, `getByLabel`, `getByPlaceholder`), falling back to `data-testid` only for ambiguous elements.
4. **Author Smoke & Critical-Path Specs:**
   - `e2e/deploy-smoke.spec.ts`: verifies `/api/health` (or app root), zero uncaught `pageerror` / console errors, critical navigation, and primary CTA visibility—tagged `@smoke` for fast post-deploy gates.
   - Core CRUD/auth journey specs with isolated per-test data (unique IDs/timestamps) and zero `waitForTimeout()` calls.
5. **Create `Dockerfile.playwright`:**
   - Pin `FROM mcr.microsoft.com/playwright:v<exact-version>-noble`, copy lockfile + manifests, run `pnpm install --frozen-lockfile`, set `ENV CI=true` and `ENV PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1`, and run `CMD ["pnpm", "test:e2e"]`.

### Path B: Brownfield

1. **Read-Only Audit:** Inspect existing E2E directory, CI workflows, and flake history. Report `waitForTimeout` usage, shared mutable test accounts, and version drift between `@playwright/test` and `Dockerfile.playwright`.
2. **Incremental Adoption:** Add `deploy-smoke.spec.ts` and `trace: 'on-first-retry'` first, introduce Page Objects for new/flaky specs, and upload `playwright-report/` + `test-results/` as CI artifacts on failure.

## Owned Files & Environment Contract

- **Owned files:** `playwright.config.ts`, `e2e/**/*.spec.ts`, `e2e/pages/*`, `e2e/fixtures/*`, `Dockerfile.playwright`.
- **Environment contract (`.env.example`):**
  ```env
  PLAYWRIGHT_BASE_URL=http://localhost:3000
  E2E_TEST_USER_EMAIL=test@example.com
  E2E_TEST_USER_PASSWORD=
  ```

## Verification & Smoke Tests

```bash
# 1. List discovered specs and verify config syntax
pnpm exec playwright test --list

# 2. Run smoke suite against local or deployed target
pnpm exec playwright test --grep @smoke

# 3. Verify Dockerized runner builds cleanly
docker build -f Dockerfile.playwright -t app-playwright:local .
```

## Common Failure Modes & Rollback

- **Failure Mode:** `browserType.launch: Executable doesn't exist` inside Docker.
  - **Mitigation:** Ensure `mcr.microsoft.com/playwright:v<X.Y.Z>` matches the exact `@playwright/test` version in `package.json` / lockfile.
- **Failure Mode:** Flaky CI tests due to race conditions or animations.
  - **Mitigation:** Use web-first assertions (`expect(el).toBeVisible()`), await network responses (`page.waitForResponse`), and inspect failing `trace.zip` via `pnpm exec playwright show-trace`.
- **Rollback:** Quarantine flaky specs with `test.fixme()` (linked to an issue) rather than disabling the entire E2E gate; revert `playwright.config.ts` if a runner upgrade regresses.
