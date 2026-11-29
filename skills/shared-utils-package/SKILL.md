---
name: shared-utils-package
description: >-
  Scaffold or refactor a pure, tree-shakeable TypeScript utilities package
  (dual ESM/CJS exports, subpath entrypoints, generated .d.ts types, Vitest
  suite) usable either as a standalone published package or an internal
  workspace library.
---

# Shared Utils Package

## Purpose & When to Use

Use this skill to create a clean, zero-domain-coupling TypeScript utility library (date/string/validation helpers, typed Result/Error envelopes, logging/formatting primitives, UI class-name helpers) with strict subpath exports, full `.d.ts` declarations, and unit tests.

> **Boundary Guardrail:** Never put service-specific ORM models, database repositories, business workflows, or runtime secrets into a shared utils package. Keep it pure, stateless, and framework-minimal.

## Architecture & Design Pattern Mandate

> **Mandatory Companion:** Read and apply [`software-engineering-architecture-patterns`](../software-engineering-architecture-patterns/SKILL.md). Before scaffolding or modifying the package, **explicitly state to the user which architecture and design pattern(s) you are applying and why**, including key trade-offs.

- **Default Architecture:** **Modular Pure Library Architecture** with explicit subpath entrypoints (`./common`, `./api`, `./ui`, `./testing`) and `"sideEffects": false` for aggressive tree-shaking.
- **Primary Design Patterns:**
  - **Facade / Barrel Subpaths** — expose curated public APIs per domain-neutral capability while hiding internal helper files.
  - **Result / Discriminated Union Pattern** — type-safe error/value returns for fallible pure functions without throwing surprises across service boundaries.
  - **Dependency Inversion (Peer Dependencies)** — keep optional runtime integrations (e.g., React, Tailwind merge, logger transports) isolated in dedicated subpaths with optional `peerDependencies` so Node APIs never pull in React.

## Topology & Execution Mode

- **Topology:**
  - **Standalone (default):** Independent repository publishable to npm / GitHub Packages / private registry with semver versioning, `prepublishOnly` build gate, and standalone `tsconfig.json` + `eslint.config.*`.
  - **Monorepo (optional):** Placed at `packages/utils` (e.g., `@<scope>/utils`), consumed via `workspace:*` by apps and built ahead of dependents via Turborepo `^build`.
- **Execution Mode:**
  - **Greenfield:** Scaffolds `package.json` with `exports` map, `tsup` or `vite` library build + `dts` generation, `vitest.config.ts`, `src/` subpaths, and starter unit tests.
  - **Brownfield:** Audits existing shared utility folder for circular imports, missing `exports` map, leaked heavy dependencies, or missing `.d.ts` files; migrates incrementally while preserving existing import paths.

## Handoff Contract

- **Consumes:** Package name (`@<scope>/utils`), target runtimes (Node, Browser, Edge, React Native), and optional workspace `config-ts` / `config-eslint` presets.
- **Produces:**
  - `package.json` (`type: "module"`, dual ESM/CJS `exports` map, `"sideEffects": false`, `"files": ["dist/**"]`)
  - Library build config (`tsup.config.ts` or `vite.config.ts` with `.d.ts` emission)
  - `src/{index,common,api,testing}/index.ts` and colocated `*.test.ts` Vitest suites
- **Next Recommended Skills:** `typescript-strict-config`, `eslint-typescript-setup`, `prettier-formatting-setup`, `testing-vitest-jest`.

## Prerequisites & Latest-Version Check

- Node.js LTS and `pnpm` (or repo package manager).
- Before installing build/test tools, **verify latest stable versions** of `typescript`, `tsup` (or `vite` + `vite-plugin-dts`), `vitest`, and `@vitest/coverage-v8` via `npm view <pkg> version` or official docs.

## Inputs to Confirm

1. **Topology:** Standalone publishable npm/private package (default) or monorepo `packages/utils`?
2. **Subpaths needed:** Which neutral subpaths are required now (e.g., `./common`, `./api`, `./ui`, `./logging`, `./testing`)?
3. **Bundler preference:** `tsup` (fast zero-config ESM+CJS+DTS via esbuild) or `vite` + `vite-plugin-dts`?

## Step-by-Step Procedure

### Path A: Greenfield

1. **Initialize Package Manifest (`package.json`):**
   - Set `"type": "module"`, `"sideEffects": false`, `"files": ["dist/**"]`.
   - Define explicit `"exports"` with `types` **first** in every conditional block:
     ```json
     "exports": {
       ".": {
         "types": "./dist/index.d.ts",
         "import": "./dist/index.js",
         "require": "./dist/index.cjs"
       },
       "./common": {
         "types": "./dist/common/index.d.ts",
         "import": "./dist/common/index.js",
         "require": "./dist/common/index.cjs"
       }
     }
     ```
   - Add scripts: `build`, `dev`, `test`, `test:coverage`, `typecheck`, `lint`, `clean`, `prepublishOnly`.
2. **Configure Library Build (`tsup.config.ts` or `vite.config.ts`):**
   - Emit both `esm` (`.js`) and `cjs` (`.cjs`), source maps, and `.d.ts` declarations per subpath entry.
   - Mark all `dependencies` and `peerDependencies` as external so they are never bundled into `dist/`.
3. **Scaffold Pure Subpath Modules (`src/`):**
   - `src/common/`: pure helpers (Result type, retry/backoff, safe JSON parse, object/string guards).
   - `src/api/`: standardized error envelope types, pagination cursor/offset helpers, correlation header constants.
   - `src/testing/`: deterministic test factories and clock/UUID helpers (kept out of production bundles via separate subpath).
4. **Configure Vitest (`vitest.config.ts`):**
   - Set coverage thresholds (e.g., ≥ 80% lines/branches on pure utilities) and fast Node test environment.
5. **Validate Package Exports:**
   - Run `pnpm build`, `pnpm typecheck`, `pnpm test`, and optionally `npx --yes @arethetypeswrong/cli --pack` to catch ESM/CJS/type resolution bugs before consumers hit them.

### Path B: Brownfield

1. **Read-Only Audit:** Inspect existing utility exports, consumers' import paths, bundle size, and any accidental imports of DB/ORM/framework internals.
2. **Non-Destructive Refactor:** Add explicit `"exports"` map (preserving `.` root re-exports for backward compatibility), split heavy/UI helpers into dedicated subpaths, add `.d.ts` emission, and verify all consumer typechecks pass.

## Owned Files & Environment Contract

- **Owned files:** `package.json`, `tsconfig.json`, `tsup.config.ts` (or `vite.config.ts`), `vitest.config.ts`, `src/**`.
- **Environment contract:** Pure utilities MUST NOT read `process.env` directly; accept configuration as explicit function parameters for testability and Edge/Browser compatibility.

## Verification & Smoke Tests

```bash
pnpm run clean && pnpm run build
pnpm run typecheck
pnpm run test
# Verify packed tarball contents and TypeScript export resolution
pnpm pack --dry-run
```

## Common Failure Modes & Rollback

- **Failure Mode:** TypeScript consumers fail to resolve subpath imports (`Cannot find module '@acme/utils/common'`).
  - **Mitigation:** Ensure `"types"` is the **first** key in every `exports` entry and consumer `tsconfig.json` uses `"moduleResolution": "bundler"` or `"NodeNext"`.
- **Failure Mode:** Server APIs crash because a browser/React helper was re-exported from the root `.` entrypoint.
  - **Mitigation:** Isolate UI/browser helpers under `./ui` and avoid re-exporting them from root `src/index.ts`.
- **Rollback:** Revert `package.json`, build config, and `src/` changes via Git (`git checkout -- .`) and rebuild `dist/`.
