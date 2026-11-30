---
name: shared-utils-package
description: "Use when creating or repairing a shared TypeScript utilities package: ESM and CommonJS exports, subpath imports, wrong or missing types for consumers, tsup to tsdown, tree-shaking."
license: Apache-2.0
metadata:
  department: workspace-topologies
  requires: agent-working-agreement engineering-contract software-engineering-architecture-patterns
  last-verified: "2026-11-29"
---

# Shared Utils Package

## Purpose & When to Use

A small pure TypeScript library, standalone or in a workspace, with correct types for ESM and CommonJS consumers. No ORM models, business workflows, secrets or environment reads.

Create one only when at least two real consumers need the same code.

## Architecture & Design Pattern Mandate

Before designing or changing code, consult [software-engineering-architecture-patterns](../software-engineering-architecture-patterns/SKILL.md) (architectures, design patterns) and [software-engineering-principles](../software-engineering-principles/SKILL.md), and look for existing code to reuse first.

**Usually fits here:**

- **Facade** per subpath: `.`, `./common`, `./testing`; add `./api` or `./ui` only when needed, and keep `./ui` out of the root export. Trade-off: each subpath is public API.
- **Result type** for expected failures (explicit errors): callers cannot miss them.
- **Dependency Injection** by argument (the clock, configuration): no environment reads, so tests need no patching. **Optional peer dependencies** for framework code, in its own subpath.
- **DRY by the rule of three, YAGNI**: at least two real consumers before a helper moves here.

**Usually wrong here:** a Singleton with state (two copies of the package mean two states); Repository or business workflows here (couples every consumer); wrapping the standard library.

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

- **Standalone (default):** own repository, published. **Monorepo:** `packages/utils`, consumed with `workspace:*`.
- **Greenfield:** copy the template. **Brownfield:** keep every existing import path working.

## Handoff Contract

- **Consumes:** package name, target runtimes, who consumes it.
- **Produces:** `package.json` exports, `tsdown.config.ts`, `vitest.config.ts`, `tsconfig.json`, `src/{index,common,testing}` with tests.
- **Next:** `typescript-strict-config`, `eslint-typescript-setup`, `release-versioning-publishing`.

## Prerequisites & Latest-Version Check

```bash
for p in tsdown typescript vitest @arethetypeswrong/cli publint; do npm view "$p" name version engines.node; done
```

`tsup` states in its README that it is not actively maintained and points to `tsdown`. Keep a working `tsup` build in an existing project; use `tsdown` for new ones.

## Inputs to Confirm

Take the stated default or infer it from the project, state the assumption and continue; ask only when no safe default exists.

1. Are there CommonJS consumers? If not, ship ESM only: drop `cjs` and the `require` blocks.
2. Subpaths needed now. 3. Registry and visibility, if published.

## Step-by-Step Procedure

### Greenfield Path

1. Copy [assets/](assets) into the package. Rename `@acme/utils`. Remove `"private": true` only when publishing is approved.
2. Install the tools:
   ```bash
   pnpm add -D tsdown typescript vitest @vitest/coverage-v8 @arethetypeswrong/cli publint
   ```
3. `exports` rule: types are nested **inside** each condition, `import` to `.d.ts` and `require` to `.d.cts`. One shared `types` entry gives CommonJS consumers ESM types (`attw`: "Masquerading as ESM").
4. One `entry` in `tsdown.config.ts` per subpath. Pass configuration as arguments; do not read the environment.
5. **Stop for a yes** before any `npm publish`; the procedure is in `release-versioning-publishing`.

### Brownfield Path

1. Discover consumers and imports:
   ```bash
   git grep -nhoE "from ['\"]@<scope>/utils[^'\"]*['\"]" | sort | uniq -c
   cat package.json | jq '{type,main,module,types,exports,sideEffects,dependencies,peerDependencies}'
   npm pack --dry-run; npx attw --pack . --profile node16
   ```
2. Adding an `exports` map blocks every path it does not list. List all paths found in step 1 first.
3. Set `"sideEffects": false` only after checking for polyfills, CSS imports and module-level registration.
4. Change one thing, then build and type-check each consumer.

## Owned Files & Environment Contract

Inside the package folder: `package.json`, `tsconfig.json`, `tsdown.config.ts`, `vitest.config.ts`, `src/`. No environment variables.

## Verification & Smoke Tests

```bash
npm run build && npm run typecheck && npm run test:coverage && npm run check:package
```

Then install the packed tarball in an empty folder and load it both ways:

```bash
d=$(mktemp -d) && npm pack --pack-destination "$d" && cd "$d" && npm init -y >/dev/null && npm i ./*.tgz
node -e 'console.log(require("@acme/utils/common").ok(1))'
node --input-type=module -e 'import { ok } from "@acme/utils/common"; console.log(ok(1))'
```

Vitest fails when it finds no tests. Coverage thresholds stay at 80%; do not lower them.

## Common Failure Modes & Rollback

- **`attw` reports NoResolution for `node10`:** expected with subpath exports; the template uses `--profile node16`.
- **Server code pulls in React:** a UI helper was re-exported from the root.
- **Rollback:** check `git status` in the package folder, then restore only the files this skill changed there. Published versions cannot be recalled; deprecate them after approval.
