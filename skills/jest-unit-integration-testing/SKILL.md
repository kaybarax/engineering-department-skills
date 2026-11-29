---
name: jest-unit-integration-testing
description: >-
  Configure Jest or Vitest unit tests, real-dependency integration tests
  (globalSetup/teardown or Testcontainers), API/gateway contract parity suites,
  coverage thresholds, and deterministic CI test reporting.
---

# Unit, Integration & Contract Parity Testing (Jest / Vitest)

## Purpose & When to Use

Use this skill to establish a fast, trustworthy **testing pyramid** using **Jest** or **Vitest**—covering isolated unit tests, real-datastore integration tests (with `globalSetup`/`globalTeardown` or Testcontainers), and **API/gateway contract parity tests** that verify dual backends or gateway rewrites return identical shapes, status codes, and headers.

## Architecture & Design Pattern Mandate

> **Mandatory Companion:** Read and apply [`software-engineering-architecture-patterns`](../software-engineering-architecture-patterns/SKILL.md). Before creating or refactoring test harnesses, **explicitly state to the user which architecture and design pattern(s) you are applying and why**, including key trade-offs.

- **Default Architecture:** **Testing Pyramid + Hexagonal Test Boundaries** — fast, pure unit tests (`< 5s`) exercise domain logic via in-memory fakes at ports; integration tests exercise real adapters (DB, Redis, HTTP controllers) with isolated test databases; contract parity tests validate HTTP/OpenAPI equivalence across services or gateways.
- **Primary Design Patterns:**
  - **Test Data Builder / Factory Pattern** — composable builders (`buildUser({ role: 'admin' })`) keep tests readable and resilient to schema evolution.
  - **In-Memory Fake over Over-Mocking** — mock only true external network boundaries; prefer real DB/Redis containers for repository and integration suites so query/index bugs are caught before production.
  - **Contract / Parity Verification** — run the same behavioral test suite against multiple implementations (e.g., NestJS API vs. Bun/Elysia API, or direct API vs. Gateway) to guarantee zero drift.

## Topology & Execution Mode

- **Topology:**
  - **Standalone (default):** Co-located `src/**/*.spec.ts` (unit), `test/integration/**/*.test.ts` (integration), `jest.config.ts` (or `vitest.config.ts`), and `test/integration/jest.config.js` with `globalSetup`/`globalTeardown`.
  - **Monorepo (optional):** Per-package unit configs + root `test/integration/` cross-service & parity suite orchestrated via `turbo.json` (`test`, `test:unit`, `test:integration`).
- **Execution Mode:**
  - **Greenfield:** Installs Jest (`ts-jest`) or Vitest, configures TypeScript path aliases, coverage thresholds, `env-setup.ts`, `global-setup.ts`/`global-teardown.ts`, JUnit XML reporter, and starter unit + integration + parity specs.
  - **Brownfield:** Audits existing test runners, coverage gaps, flaky tests, and slow DB setup; adds missing integration/parity suites and enforces coverage ratchets on modified files without rewriting passing legacy tests.

## Handoff Contract

- **Consumes:** Service source layout, `tsconfig.json` path aliases, OpenAPI/JSON schemas (if present), and local/CI datastore URIs (PostgreSQL/MongoDB/Redis).
- **Produces:**
  - Unit test config (`jest.config.ts` or `vitest.config.ts`) with strict mock cleanup (`clearMocks`, `restoreMocks`) and coverage thresholds
  - Integration harness (`test/integration/jest.config.js`, `env-setup.ts`, `global-setup.ts`, `global-teardown.ts`)
  - API/gateway contract parity test template (`test/integration/api-parity.test.ts`)
  - Package scripts: `test`, `test:unit`, `test:integration`, `test:coverage`
- **Next Recommended Skills:** `playwright-web-e2e`, `load-performance-testing`, `github-actions-ci-cd`.

## Prerequisites & Latest-Version Check

- Node.js LTS (or Bun) and Docker (if using Testcontainers or Compose test services).
- Before scaffolding, **verify latest stable versions** of `vitest` (or `jest`, `ts-jest`, `@types/jest`), `supertest`, `testcontainers`, and `jest-junit`.

## Inputs to Confirm

1. **Test runner:** `Vitest` (default for modern ESM/Vite/TypeScript repos) or `Jest` (default for NestJS or existing Jest codebases)?
2. **Integration backing services:** Ephemeral Testcontainers (zero manual setup), Docker Compose test DBs, or GitHub Actions `services:`?
3. **Coverage policy:** Baseline thresholds (e.g., `80%` lines/statements on domain/services) and whether to enforce globally or via incremental ratchet.

## Step-by-Step Procedure

### Path A: Greenfield

1. **Install Runner & Helpers:**
   - **Jest:** `pnpm add -D jest ts-jest @types/jest supertest @types/supertest jest-junit`
   - **Vitest:** `pnpm add -D vitest @vitest/coverage-v8 supertest @types/supertest`
2. **Configure Unit Test Suite:**
   - Map `tsconfig.json` `paths` cleanly (`pathsToModuleNameMapper` in Jest or `vite-tsconfig-paths` in Vitest).
   - Enable `clearMocks: true`, `restoreMocks: true`, and `errorOnDeprecated: true`.
   - Exclude `test/integration/` and `e2e/` from `test:unit` so unit tests stay sub-second.
   - Configure coverage reporters (`text`, `lcov`, `html`) with explicit thresholds on business logic.
3. **Configure Integration Harness (`test/integration/`):**
   - `env-setup.ts`: loads `.env.test` and enforces safe test DB names (abort if `DATABASE_URL` or `MONGODB_URI` does not contain `test` to prevent accidental prod wipes).
   - `global-setup.ts` / `global-teardown.ts`: runs DB migrations/seed (or starts Testcontainers), verifies health, and tears down cleanly.
   - Set realistic `testTimeout: 30000` and bounded `maxConcurrency` (e.g., `3`) for DB-backed suites.
4. **Add API / Gateway Contract Parity Suite (`test/integration/api-parity.test.ts`):**
   - Parameterize `describe.each(targets)` across target base URLs (e.g., direct API vs. Gateway, or primary vs. shadow runtime).
   - Assert identical HTTP status codes, JSON response schemas, error envelope formats, and correlation/CORS headers.

### Path B: Brownfield

1. **Read-Only Audit:** Inspect existing Jest/Vitest configs, `package.json` scripts, and CI test jobs. Report missing `restoreMocks`, tests hitting live external APIs, or absent integration tests.
2. **Incremental Adoption:** Preserve the existing runner unless migration is explicitly approved; add `test/integration/` harness and contract parity specs additively; introduce coverage thresholds at current baseline + ratchet upward.

## Owned Files & Environment Contract

- **Owned files:** `jest.config.*` / `vitest.config.ts`, `test/integration/*`, `src/**/*.spec.ts`.
- **Environment contract (`.env.test` / `.env.example`):**
  ```env
  NODE_ENV=test
  TEST_DATABASE_URL=postgresql://postgres:postgres@localhost:5432/app_test
  TEST_REDIS_URL=redis://localhost:6379/1
  PARITY_PRIMARY_URL=http://localhost:3000
  PARITY_SECONDARY_URL=http://localhost:3001
  ```

## Verification & Smoke Tests

```bash
# 1. Run fast unit test suite with coverage
pnpm run test:unit -- --coverage

# 2. Run integration & parity suite against local test services
pnpm run test:integration

# 3. Verify open-handle detection (Jest)
pnpm exec jest --detectOpenHandles --runInBand
```

## Common Failure Modes & Rollback

- **Failure Mode:** Jest hangs after tests finish (`Jest did not exit one second after the test run has completed`).
  - **Mitigation:** Close DB pools, Redis clients, HTTP servers, and OTEL SDKs in `afterAll`/`globalTeardown`, and diagnose leaks with `--detectOpenHandles`.
- **Failure Mode:** Integration tests pass locally but collide in parallel CI runs.
  - **Mitigation:** Isolate each test file with its own schema/database prefix or wrap each test in a rolled-back transaction.
- **Rollback:** Revert test config changes or temporarily separate flaky integration specs into a non-blocking nightly job while fixing root cause.
