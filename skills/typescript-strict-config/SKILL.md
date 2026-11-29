---
name: typescript-strict-config
description: >-
  Configure strict, modern TypeScript (tsconfig.json) presets for Node.js,
  Bun, NestJS, React, Next.js, React Native, and reusable libraries with safe
  incremental brownfield adoption.
---

# TypeScript Strict Config

## Purpose & When to Use

Use this skill to establish strict, predictable TypeScript compilation and type-checking across standalone services or monorepo workspaces—catching nullability bugs, unchecked indexed access, module-resolution mismatches, and unsafe implicit `any` before runtime.

## Architecture & Design Pattern Mandate

> **Mandatory Companion:** Read and apply [`software-engineering-architecture-patterns`](../software-engineering-architecture-patterns/SKILL.md). Before authoring or modifying `tsconfig*.json`, **explicitly state to the user which architecture and design pattern(s) you are applying and why**, including key trade-offs.

- **Default Architecture:** **Base + Runtime Preset Inheritance** — one strict base configuration extended by runtime-specific presets (`node`, `bun`, `nestjs`, `react`, `nextjs`, `react-native`, `library`) so compiler guarantees never drift.
- **Primary Design Patterns:**
  - **Template Method / Config Inheritance (`extends`)** — centralizes strictness invariants (`strict: true`, `noUncheckedIndexedAccess`, `isolatedModules`) while letting each runtime override only `module`, `moduleResolution`, `jsx`, and `types`.
  - **Fail-Fast Type Gate** — dedicated `typecheck` (`tsc --noEmit`) script separated from bundler builds so type errors block CI even when transpilers (esbuild/SWC/Bun) strip types without checking.

## Topology & Execution Mode

- **Topology:**
  - **Standalone (default):** Root `tsconfig.json` (plus optional `tsconfig.build.json` excluding tests for emitting `dist/`).
  - **Monorepo (optional):** Shared internal preset package (`packages/config-ts/` containing `base.json`, `node.json`, `bun.json`, `nestjs.json`, `react.json`, `nextjs.json`, `react-native.json`, `library.json`) extended by each workspace via `"extends": "@<scope>/config-ts/<preset>.json"`.
- **Execution Mode:**
  - **Greenfield:** Enables full strict mode (`strict: true`, `noUncheckedIndexedAccess: true`, `noFallthroughCasesInSwitch: true`, `verbatimModuleSyntax: true`) from commit 1.
  - **Brownfield:** Audits existing `tsconfig*.json` and runs `tsc --noEmit` to count current errors; enables strict flags incrementally (one flag per PR or per-folder `tsconfig.strict.json`) so existing builds stay green.

## Handoff Contract

- **Consumes:** Target runtime(s) (Node ESM/CJS, Bun, NestJS decorators, React/Vite, Next.js, React Native, npm library) and `package.json` `"type"` field.
- **Produces:**
  - `tsconfig.json` (and optional `tsconfig.build.json`) or `packages/config-ts/*.json` in monorepo mode
  - `package.json` `"typecheck": "tsc --noEmit"` script
- **Next Recommended Skills:** `eslint-typescript-setup`, `shared-utils-package`, `turborepo-monorepo-bootstrap`, `ci-github-actions-pipeline`.

## Prerequisites & Latest-Version Check

- Node.js LTS or Bun.
- Before configuring `tsconfig.json`, **verify the latest stable TypeScript version** (`npm view typescript version`) and any new compiler flags or deprecations (e.g., `ignoreDeprecations`, `erasableSyntaxOnly` in TS 5.8+, `moduleResolution: "bundler"` vs. `"NodeNext"`).

## Inputs to Confirm

1. **Topology:** Standalone repo (`tsconfig.json`) or monorepo preset package (`packages/config-ts`)?
2. **Target runtime(s):** Node.js (`NodeNext`), Bun (`bundler`), NestJS (`emitDecoratorMetadata: true`), Next.js, React/Vite, React Native, or dual-format library?
3. **Brownfield strictness:** Full strict immediately or staged ratchet (`noImplicitAny` → `strictNullChecks` → `noUncheckedIndexedAccess`)?

## Step-by-Step Procedure

### Path A: Greenfield

1. **Install TypeScript & Runtime Types:**
   ```bash
   pnpm add -D typescript @types/node
   ```
2. **Establish Strict Base Options:**
   - Core strictness: `"strict": true`, `"noUncheckedIndexedAccess": true`, `"noFallthroughCasesInSwitch": true`, `"noUnusedLocals": true`, `"noUnusedParameters": true`, `"forceConsistentCasingInFileNames": true`, `"isolatedModules": true`, `"skipLibCheck": true`, `"resolveJsonModule": true`.
   - Set `"target": "ES2022"` (or `"ESNext"` for Bun) and `"incremental": true` (add `*.tsbuildinfo` to `.gitignore`).
3. **Apply Runtime-Specific Preset Overrides:**
   - **Node.js (ESM/Modern):** `"module": "NodeNext"`, `"moduleResolution": "NodeNext"`, `"lib": ["ES2022"]`, `"outDir": "dist"`.
   - **Bun / Elysia:** `"target": "ESNext"`, `"module": "ESNext"`, `"moduleResolution": "bundler"`, `"allowImportingTsExtensions": true`, `"noEmit": true`, `"types": ["bun"]`.
   - **NestJS:** `"module": "CommonJS"` (or `"NodeNext"` if ESM-configured), `"emitDecoratorMetadata": true`, `"experimentalDecorators": true`, `"strictPropertyInitialization": false` (only if DTO/entity decorators require it—keep `strict: true`, `strictNullChecks: true`, and `noImplicitAny: true` enabled).
   - **React / Vite / Next.js:** `"module": "ESNext"`, `"moduleResolution": "bundler"`, `"jsx": "react-jsx"` (or `"preserve"` for Next.js), `"lib": ["ES2022", "DOM", "DOM.Iterable"]`, `"noEmit": true`.
   - **Library:** `"declaration": true`, `"declarationMap": true`, `"sourceMap": true`.
4. **Add `tsconfig.build.json` (when emitting `dist/`):**
   - Extends `./tsconfig.json`, sets `"noEmit": false`, and excludes `**/*.test.ts`, `**/*.spec.ts`, `test/**`, `__tests__/**`.
5. **Add `typecheck` Script:**
   - `"typecheck": "tsc --noEmit"` in `package.json`.

### Path B: Brownfield

1. **Read-Only Audit:** Inspect existing `tsconfig*.json`, check for `"strict": false`, deprecated `moduleResolution: "node"`, or missing `typecheck` script. Run `pnpm exec tsc --noEmit` to establish baseline error count.
2. **Staged Strictness Ratchet:** Enable flags one by one in dedicated PRs (`noImplicitAny` → `strictNullChecks` → `strict: true` → `noUncheckedIndexedAccess`) without breaking existing production builds.

## Owned Files & Environment Contract

- **Owned files:** `tsconfig.json`, optional `tsconfig.build.json` (or `packages/config-ts/*.json`), `.gitignore` (`*.tsbuildinfo`), `package.json` (`typecheck` script).
- **Environment contract:** None.

## Verification & Smoke Tests

```bash
# Print resolved compiler options to verify extends chain
pnpm exec tsc --showConfig | head -n 45

# Run strict typecheck
pnpm run typecheck
```

## Common Failure Modes & Rollback

- **Failure Mode:** `moduleResolution: "bundler"` breaks Node.js runtime imports because `.js` extensions were omitted in ESM output.
  - **Mitigation:** Use `"module": "NodeNext"` + `"moduleResolution": "NodeNext"` for unbundled Node ESM services, or bundle with `tsup`/`esbuild`.
- **Failure Mode:** NestJS dependency injection fails at runtime with `Cannot read properties of undefined`.
  - **Mitigation:** Verify `"emitDecoratorMetadata": true` and `"experimentalDecorators": true` are set and never use `import type` for injected NestJS service classes.
- **Rollback:** Restore prior `tsconfig*.json` via `git checkout -- tsconfig*.json` and re-run `pnpm run typecheck`.
