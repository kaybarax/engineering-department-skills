---
name: eslint-typescript-setup
description: >-
  Configure ESLint v9+ flat config (eslint.config.mjs/js) with type-aware
  TypeScript rules, import ordering, promise safety, and framework presets for
  Node.js, React, Next.js, NestJS, and React Native.
---

# ESLint TypeScript Setup

## Purpose & When to Use

Use this skill to establish deterministic, type-aware static analysis using **ESLint v9+ flat config** across standalone repositories or monorepo workspaces—preventing floating promises, unsafe `any` leaks, unused variables, circular/unsorted imports, and framework-specific anti-patterns (React Hooks, Next.js Core Web Vitals, React Native, NestJS).

## Architecture & Design Pattern Mandate

> **Mandatory Companion:** Read and apply [`software-engineering-architecture-patterns`](../software-engineering-architecture-patterns/SKILL.md). Before authoring lint configs, **explicitly state to the user which architecture and design pattern(s) you are applying and why**, including key trade-offs.

- **Default Architecture:** **Composable Flat-Config Layering** — a small base preset (`js` + `typescript-eslint` + `import` + `promise`) extended by runtime-specific layers (`node`, `react`, `nextjs`, `nestjs`, `react-native`) with Prettier conflict rules disabled last.
- **Primary Design Patterns:**
  - **Decorator / Layered Composition** — flat config arrays compose cleanly (`[...base, ...react, prettier]`) without legacy `.eslintrc` cascade ambiguity.
  - **Fail-Fast Static Gate** — zero-warning enforcement (`--max-warnings 0`) in CI and staged pre-commit checks.

## Topology & Execution Mode

- **Topology:**
  - **Standalone (default):** Single `eslint.config.mjs` (or `.js`) at repository root tailored to the service's runtime (Node, Next.js, React, NestJS, Bun, etc.).
  - **Monorepo (optional):** Shared internal preset package (`packages/config-eslint/` exporting `base`, `node`, `nestjs`, `react`, `nextjs`, `react-native`) imported by each app's thin `eslint.config.mjs`, plus a lightweight root `eslint.config.mjs` for root scripts.
- **Execution Mode:**
  - **Greenfield:** Installs latest ESLint v9+ flat-config toolchain and creates clean `eslint.config.mjs` + `lint` / `lint:fix` scripts.
  - **Brownfield:** Audits existing `.eslintrc.*`, `.eslintignore`, and ESLint major version; proposes either additive flat-config migration or incremental rule adoption (`warn` → `error` ratchet) so existing CI is not broken unexpectedly.

## Handoff Contract

- **Consumes:** `tsconfig.json` (for type-aware rules via `projectService: true` or `project: true`), target runtime(s), and optional Prettier config.
- **Produces:**
  - `eslint.config.mjs` (or `packages/config-eslint/*` in monorepo mode)
  - `package.json` scripts: `lint` (`eslint . --max-warnings 0`) and `lint:fix` (`eslint . --fix`)
- **Next Recommended Skills:** `prettier-formatting-setup`, `typescript-strict-config`, `husky-security-hooks`, `ci-github-actions-pipeline`.

## Prerequisites & Latest-Version Check

- Node.js LTS and `tsconfig.json` present.
- Before installing packages, **verify latest stable versions** on npm/web for:
  - `eslint` (v9+), `@eslint/js`, `typescript-eslint` (unified v8+ package), `globals`, `eslint-config-prettier`
  - Optional plugins as needed: `eslint-plugin-import-x` (or `eslint-plugin-import` + `eslint-import-resolver-typescript`), `eslint-plugin-promise`, `eslint-plugin-react-hooks`, `@next/eslint-plugin-next` (or `eslint-config-next`).

## Inputs to Confirm

1. **Topology:** Standalone repo (`eslint.config.mjs`) or monorepo shared preset package (`packages/config-eslint`)?
2. **Target runtime(s):** Node/Bun API, NestJS, React, Next.js, React Native, or library?
3. **Brownfield strictness:** Enforce `--max-warnings 0` immediately or ratchet new strict rules as `warn` first?

## Step-by-Step Procedure

### Path A: Greenfield

1. **Install Flat-Config Toolchain:**
   ```bash
   pnpm add -D eslint @eslint/js typescript-eslint globals eslint-config-prettier
   # Add framework plugins only for the chosen runtime (e.g., eslint-plugin-react-hooks)
   ```
2. **Author `eslint.config.mjs`:**
   - Put global `ignores` in its own first config object (`**/node_modules/**`, `**/dist/**`, `**/build/**`, `**/.next/**`, `**/.turbo/**`, `**/coverage/**`).
   - Enable `js.configs.recommended` and `...tseslint.configs.recommendedTypeChecked` using `languageOptions.parserOptions.projectService: true` (faster and cleaner than legacy `project: true` in typescript-eslint v8+).
   - Enforce high-signal rules:
     - `@typescript-eslint/no-floating-promises`: `error`
     - `@typescript-eslint/no-misused-promises`: `error`
     - `@typescript-eslint/consistent-type-imports`: `['error', { prefer: 'type-imports', fixStyle: 'inline-type-imports' }]`
     - `@typescript-eslint/no-unused-vars`: `error` with `^_` ignore patterns for args, vars, caught errors, and destructured arrays
     - `eqeqeq`: `['error', 'always', { null: 'ignore' }]`, `prefer-const`: `error`, `no-var`: `error`
   - Add a `**/*.{js,mjs,cjs}` override applying `tseslint.configs.disableTypeChecked` so plain JS config files lint cleanly without type-checking errors.
   - Place `eslintConfigPrettier` **last** in the exported array to disable formatting rules that conflict with Prettier.
3. **Add `package.json` Scripts:**
   - `"lint": "eslint . --cache --max-warnings 0"`
   - `"lint:fix": "eslint . --fix"`
   - Add `.eslintcache` to `.gitignore`.

### Path B: Brownfield

1. **Read-Only Audit:** Detect legacy `.eslintrc.*` / `.eslintignore`, current ESLint version, and custom rule overrides. Report conflicting plugins or deprecated rules.
2. **Incremental Migration:**
   - Convert `.eslintignore` entries into the top-level `ignores` object in `eslint.config.mjs`.
   - Preserve intentional project overrides; enable new type-aware rules as `warn` if the repo has > 50 existing violations, then fix and promote to `error`.
   - Remove legacy `.eslintrc.*` and `.eslintignore` only after `pnpm run lint` passes cleanly.

## Owned Files & Environment Contract

- **Owned files:** `eslint.config.mjs` (or `packages/config-eslint/*`), `.gitignore` (`.eslintcache`), `package.json` (`lint`, `lint:fix` scripts).
- **Environment contract:** None required in ESLint v9+ (flat config is the default).

## Verification & Smoke Tests

```bash
# Verify ESLint resolves flat config and exits 0
pnpm exec eslint --print-config package.json > /dev/null
pnpm run lint
```

## Common Failure Modes & Rollback

- **Failure Mode:** `Parsing error: file was not found in any of the provided project(s)` on `.js`/`.mjs` config files.
  - **Mitigation:** Include `tseslint.configs.disableTypeChecked` on `**/*.{js,mjs,cjs}` and set `allowDefaultProject` or exclude build configs in `ignores`.
- **Failure Mode:** ESLint and Prettier fight over semicolons/quotes/line length.
  - **Mitigation:** Ensure `eslint-config-prettier` is the **final** element in `eslint.config.mjs`.
- **Rollback:** Restore prior `.eslintrc.*` / `eslint.config.*` and `package.json` from Git and run `pnpm install`.
