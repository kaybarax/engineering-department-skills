---
name: eslint-typescript-setup
description: "Use when setting up or fixing ESLint for TypeScript: flat config, type-aware rules, floating promises, import order and cycles, NestJS type-import breakage, or migrating off .eslintrc."
license: Apache-2.0
metadata:
  department: node-ts-code-quality
  requires: agent-working-agreement engineering-contract software-engineering-architecture-patterns repository-hygiene
  last-verified: "2026-11-29"
---

# ESLint TypeScript Setup

## Purpose & When to Use

Type-aware linting for TypeScript with one ESLint flat config: unhandled promises, unsafe `any`, unused code, import order and import cycles. Use for a new setup, an `.eslintrc` migration, or when lint passes but clearly checks nothing. Formatting belongs to `prettier-formatting-setup`.

## Architecture & Design Pattern Mandate

Before designing or changing code, consult [software-engineering-architecture-patterns](../software-engineering-architecture-patterns/SKILL.md) (architectures, design patterns) and [software-engineering-principles](../software-engineering-principles/SKILL.md), and look for existing code to reuse first.

**Usually fits here:** **layered composition** (base, type-aware, imports, framework, Prettier last; trade-off: type-aware linting is slower) and **single owner per rule** (DRY): ESLint alone reports unused variables; `typescript-strict-config` leaves `noUnused*` off.

**Usually wrong here:** custom rules or a plug-in of your own where a published rule exists; two linters for the same rule.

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

- **Standalone (default):** `eslint.config.mjs` at the root. **Monorepo:** the same file at the root works for every workspace because `projectService` finds the nearest `tsconfig.json`; split into a preset package only when apps really need different rules.
- **Greenfield:** copy the asset. **Brownfield:** migrate rule by rule, keep project overrides.

## Handoff Contract

- **Consumes:** `tsconfig.json` covering every linted `.ts` file.
- **Produces:** `eslint.config.mjs`, `scripts/verify.d/20-lint.sh`, `lint` and `lint:fix` scripts.
- **Next:** `prettier-formatting-setup`, `husky-security-hooks`, `vitest-jest-unit-integration-testing`.

## Prerequisites & Latest-Version Check

```bash
for p in eslint typescript typescript-eslint eslint-plugin-import-x; do npm view "$p" name version engines.node peerDependencies; done
```

`typescript-eslint` limits the TypeScript version through its peer range. On 2026-11-29 it was `<6.1.0`, so TypeScript 7 cannot be the `typescript` package that ESLint loads. Use the newest version inside the range. Do not force the install with `--legacy-peer-deps`.

## Inputs to Confirm

Take the stated default or infer it from the project, state the assumption and continue; ask only when no safe default exists.

1. Runtime: Node, NestJS, Bun, React or Next.js.
2. Existing project: fail on everything now, or new rules as `warn` first?

## Step-by-Step Procedure

### Greenfield Path

1. Install (use the project's package manager):
   ```bash
   pnpm add -D eslint@10 @eslint/js@10 "typescript@<6.1.0" typescript-eslint globals eslint-config-prettier eslint-plugin-import-x eslint-import-resolver-typescript
   ```
   The major of `eslint` and the range of `typescript` are the ones that every plugin accepts in the output above (2026-11-29). Always write them: npm stops a bare `npm i -D eslint ...` with `ERESOLVE`. Leave `typescript` out when the project already has one in the range.
2. Copy [eslint-flat-config.mjs](assets/eslint-flat-config.mjs) to the root as `eslint.config.mjs` (it has another name here because ESLint loads any `eslint.config.*` it finds, also in an installed skill) and [assets/verify.d/20-lint.sh](assets/verify.d/20-lint.sh) to `scripts/verify.d/`, and `each-package.mjs` (`assets/` of `engineering-contract`) to `scripts/` if missing. The gate lints every package with a `lint` script (root, `services/*`, `apps/*`, `packages/*`, `e2e`); none, or a package with TypeScript that has neither the script nor a parent with it, fails. Several services: one config per service. If skills are installed in the project, copy the two installed-skills scripts (`repository-hygiene` step 2); without them their files are linted as project code.
3. Add missing keys only: `"lint": "eslint . --max-warnings 0"`, `"lint:fix": "eslint . --fix"`. Run `lint:fix` once after copying files from other skills: it orders imports. A copied file that still fails is fixed in the copy, which then is project code, and reported; never switch a rule off for it. For `--cache`, add `.eslintcache` to `.gitignore` first.
4. Framework layers go before `prettier`, taken from that plugin's current docs: `eslint-plugin-react-hooks` for React, `@next/eslint-plugin-next` for Next.js.
5. Config files in TypeScript (`vitest.config.ts` and similar) must be in a `tsconfig.json` `include`, or `projectService` reports a parsing error.

**NestJS.** `consistent-type-imports` must never turn an injected class into `import type`; dependency injection then fails at run time. The rule skips files with decorators only when that file's `tsconfig.json` has both `experimentalDecorators` and `emitDecoratorMetadata`. Tested: with both on, `--fix` left the constructor import alone; with `emitDecoratorMetadata` off it rewrote it to `type Svc`. So apply the `nestjs` preset of `typescript-strict-config` **before** running `--fix`.

### Brownfield Path

1. Discover:
   ```bash
   ls -a | grep -E 'eslint'; npx eslint --version; grep -n '"lint' package.json
   git ls-files '*tsconfig*.json'; npx eslint . --format json > /tmp/eslint-before.json; echo "exit $?"
   ```
2. Save the count per rule as the baseline:
   ```bash
   jq -r '.[].messages[].ruleId' /tmp/eslint-before.json | sort | uniq -c | sort -rn
   ```
3. Move `.eslintignore` entries into `globalIgnores([...])`. Keep project overrides.
4. Enable one new rule at a time. Leave files outside the current task alone unless the request covers them; a wide `--fix` is its own commit, with the file count and reason stated.
5. Remove `.eslintrc*` and `.eslintignore` only after a passing run that lost no rule; say so in the commit.
6. Never add a file-wide disable to get to zero. A single-line disable needs a reason after `--`.

## Owned Files & Environment Contract

`eslint.config.mjs`, `scripts/verify.d/20-lint.sh`, and the `lint`, `lint:fix` scripts. No environment variables.

## Verification & Smoke Tests

```bash
bash <skill-dir>/scripts/lint-canary.sh src     # a planted floating promise must be reported
npx eslint --print-config src/<real-file>.ts | jq -e '.rules["@typescript-eslint/no-floating-promises"][0] == 2'
bash scripts/verify.d/20-lint.sh
```

`eslint --print-config package.json` proves nothing: it prints `undefined` and exits 0. For NestJS also start the application once after any `--fix`. After changing the config in this skill, or a file that skills ship: [lint-shipped.sh](scripts/lint-shipped.sh) `<project>` lays those files out as a project does, lints them and reports per skill; `--packages` prints what `<project>` needs.

## Common Failure Modes & Rollback

- **Cycles never reported:** the import settings are missing. Keep `importX.flatConfigs.typescript.settings`; without it `no-cycle` cannot parse `.ts` and stays silent.
- **`was not found by the project service`:** add the file to a `tsconfig.json` `include`.
- **npm `ERESOLVE` around `eslint`:** `eslint` was named without a version. Use the line of step 1, never `--force` or `--legacy-peer-deps`.
- **Hundreds of `No tsconfigRootDir was set, and multiple candidate` lines:** a second `eslint.config.*` is below the root, for example in a skill installed before this name changed. Update the skill.
- **Rollback:** restore only `eslint.config.mjs`, `scripts/verify.d/20-lint.sh` and the two script keys; reinstall.
