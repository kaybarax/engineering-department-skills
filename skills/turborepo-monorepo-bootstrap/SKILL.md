---
name: turborepo-monorepo-bootstrap
description: >-
  Bootstrap or harden an optional pnpm + Turborepo monorepo workspace with
  dependency catalogs, cached task pipelines, input/output graphs, and clean
  package boundaries.
---

# Turborepo Monorepo Bootstrap

## Purpose & When to Use

Use this skill **only when a monorepo topology is explicitly chosen** (or an existing pnpm/Turborepo workspace needs hardening) to coordinate multiple apps and shared internal packages with deterministic task caching, dependency catalogs, and fast CI pipelines.

> **Standalone First:** If you are building independent microservices that deploy and version separately, prefer standalone repositories + `polyrepo-service-orchestration` instead of a monorepo.

## Architecture & Design Pattern Mandate

> **Mandatory Companion:** Read and apply [`software-engineering-architecture-patterns`](../software-engineering-architecture-patterns/SKILL.md). Before creating or modifying workspace configs, **explicitly state to the user which architecture and design pattern(s) you are applying and why**, including key trade-offs.

- **Default Architecture:** **Modular Monorepo** with acyclic package dependency graph (`apps/*` depend on `packages/*`; `packages/*` never depend on `apps/*` or another service's domain models).
- **Primary Design Patterns:**
  - **DAG Task Orchestration** — Turborepo `dependsOn: ["^build"]` ensures topological builds and content-addressed caching.
  - **Centralized Dependency Catalog** — `pnpm-workspace.yaml` `catalog:` pins shared toolchain versions across all workspaces to prevent version drift.
  - **Strict Boundary Isolation** — each app remains independently buildable and containerizable (`turbo prune <app> --docker`).

## Topology & Execution Mode

- **Topology:** **Monorepo (optional)** — explicitly manages `apps/*` and `packages/*`.
- **Execution Mode:**
  - **Greenfield:** Initializes root `package.json`, `pnpm-workspace.yaml`, `turbo.json`, `.npmrc`, `.gitignore`, and starter scripts.
  - **Brownfield:** Audits existing `package.json`, `pnpm-workspace.yaml`, and `turbo.json` for missing `outputs`, uncached `globalEnv` leaks, `npm`/`yarn` lockfile conflicts, or missing `^build` edges; applies additive fixes without breaking existing scripts.

## Handoff Contract

- **Consumes:** `engineering-manifest.json` (optional), chosen Node.js LTS & pnpm versions, workspace scope prefix (e.g., `@acme/*`).
- **Produces:**
  - `package.json` (root scripts, `packageManager` field, engines)
  - `pnpm-workspace.yaml` (workspace globs + `catalog:`)
  - `turbo.json` (v2 `tasks` schema with `dependsOn`, `inputs`, `outputs`, `globalEnv`)
  - `.npmrc` (strict peer/hoisting settings)
- **Next Recommended Skills:** `typescript-strict-config`, `eslint-typescript-setup`, `prettier-formatting-setup`, `husky-security-hooks`, `shared-utils-package`, `workspace-taxonomy-refactor`.

## Prerequisites & Latest-Version Check

- Node.js LTS and Corepack (`corepack enable`).
- Before writing `packageManager` or installing `turbo`, **verify the latest stable versions** of `pnpm` and `turbo` (`npm view pnpm version`, `npm view turbo version`, or official Turborepo docs) to ensure `turbo.json` uses the current schema (`tasks` in Turborepo v2+, not legacy `pipeline`).

## Inputs to Confirm

1. **Workspace scope:** Package namespace prefix (e.g., `@acme/*`).
2. **Initial layout:** Flat (`apps/*`, `packages/*`) or app-family taxonomy (`apps/apis/*`, `apps/web-frontends/*`, etc.)?
3. **Remote caching:** Local cache only, Vercel Remote Cache, or self-hosted Turbo remote cache?

## Step-by-Step Procedure

### Path A: Greenfield

1. **Enable Corepack & Pin Package Manager:**
   - Set `"packageManager": "pnpm@<latest-stable>"` and `"engines": { "node": ">=20" }` in root `package.json`.
   - Set `"private": true` on root `package.json`.
2. **Create `pnpm-workspace.yaml` with Dependency Catalog:**
   ```yaml
   packages:
     - 'apps/*'
     - 'packages/*'

   catalog:
     typescript: ^5.x
     eslint: ^9.x
     prettier: ^3.x
     turbo: ^2.x
   ```
   Consume catalog entries in workspace packages via `"typescript": "catalog:"`.
3. **Configure `turbo.json` (Schema v2):**
   - Set `"$schema": "https://turbo.build/schema.json"`, `"globalDependencies": ["**/.env.*local", ".prettierrc*", "eslint.config.*"]`, and `"globalEnv": ["NODE_ENV", "CI"]`.
   - Define standard `tasks`:
     - `build`: `dependsOn: ["^build"]`, `outputs: ["dist/**", ".next/**", "build/**", "lib/**"]`
     - `dev`: `cache: false`, `persistent: true`
     - `lint`: `dependsOn: ["^build"]`, `outputs: [".eslintcache"]`
     - `typecheck`: `dependsOn: ["^build"]`, `outputs: ["tsconfig.tsbuildinfo"]`
     - `test` / `test:unit` / `test:integration`: `dependsOn: ["^build"]`, `outputs: ["coverage/**"]`
     - `clean`: `cache: false`
4. **Add Root Orchestration Scripts (`package.json`):**
   - `build`: `turbo run build`
   - `dev`: `turbo run dev`
   - `lint`: `turbo run lint`
   - `typecheck`: `turbo run typecheck`
   - `test`: `turbo run test`
   - `quality`: `turbo run lint typecheck`
5. **Configure `.npmrc`:**
   - `auto-install-peers=true`
   - `strict-peer-dependencies=false` (or `true` for strict supply-chain governance)
   - `prefer-workspace-packages=true`

### Path B: Brownfield

1. **Read-Only Audit:** Inspect existing lockfiles (`package-lock.json`, `yarn.lock`, `pnpm-lock.yaml`), `turbo.json` (check for deprecated `pipeline` key), and circular workspace dependencies.
2. **Incremental Hardening:** Migrate `pipeline` → `tasks`, add missing `outputs` so cache hits actually restore artifacts, move shared devDeps into `pnpm-workspace.yaml` `catalog:`, and verify `pnpm install` + `pnpm build` succeed.

## Owned Files & Environment Contract

- **Owned files:** `package.json` (root), `pnpm-workspace.yaml`, `turbo.json`, `.npmrc`.
- **Environment contract:** Optional `TURBO_TOKEN` and `TURBO_TEAM` (or `TURBO_API`) for remote caching in CI; never commit tokens.

## Verification & Smoke Tests

```bash
# Verify workspace resolution and lockfile integrity
pnpm install --frozen-lockfile || pnpm install

# Inspect Turborepo task graph dry-run
pnpm exec turbo run build --dry=json | head -n 40

# Run baseline quality pipeline
pnpm run quality
```

## Common Failure Modes & Rollback

- **Failure Mode:** Cache misses on every CI run because `.env` or untracked build artifacts are included in `inputs`.
  - **Mitigation:** Scope `inputs` explicitly (`$TURBO_DEFAULT$`, `!README.md`) and list only build-affecting env vars in `globalEnv` or per-task `env`.
- **Failure Mode:** Docker builds copy the entire monorepo and bust layers constantly.
  - **Mitigation:** Use `pnpm exec turbo prune <app-name> --docker` in multi-stage Dockerfiles.
- **Rollback:** Restore prior `turbo.json`, `pnpm-workspace.yaml`, and root `package.json` from Git (`git checkout -- turbo.json pnpm-workspace.yaml package.json`).
