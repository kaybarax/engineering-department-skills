---
name: typescript-strict-config
description: "Use when creating or fixing tsconfig.json: strict mode, module resolution errors, NestJS decorators, Bun types, library builds, TypeScript 6/7 upgrades, or turning strictness on gradually."
license: Apache-2.0
metadata:
  department: node-ts-code-quality
  requires: agent-working-agreement engineering-contract software-engineering-architecture-patterns
  last-verified: "2026-11-29"
---

# TypeScript Strict Config

## Purpose & When to Use

Strict `tsconfig` presets for Node, Bun, NestJS, React/Next.js and libraries, plus a gradual path for existing code.

## Architecture & Design Pattern Mandate

Before designing or changing code, consult [software-engineering-architecture-patterns](../software-engineering-architecture-patterns/SKILL.md) (architectures, design patterns) and [software-engineering-principles](../software-engineering-principles/SKILL.md), and look for existing code to reuse first.

**Usually fits here:**

- **Config inheritance** (DRY): one strict base, small runtime presets. Trade-off: a base change affects every package.
- **Type gate separate from the bundler** (separation of concerns): bundlers strip types without checking them.
- **Make illegal states unrepresentable**: strict flags move checks from run time to compile time.

**Usually wrong here:** one preset for every runtime (ES modules, CommonJS and decorators need different flags); `any` or casts as a way to a lower count.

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

- **Standalone (default):** copy `base.json` and one preset (`node-cjs.json` also needs `node.json`) to `config/ts/`; root `tsconfig.json` extends the preset. **Monorepo:** put them in `packages/config-ts` and extend `@<scope>/config-ts/<preset>.json`.
- **Greenfield:** everything strict from the first commit. **Brownfield:** one flag per change.

## Handoff Contract

- **Consumes:** runtime, `"type"` in `package.json`.
- **Produces:** `tsconfig.json`, optional `tsconfig.build.json`, `scripts/verify.d/30-typecheck.sh`, `typecheck` script.
- **Next:** `eslint-typescript-setup`, `shared-utils-package`, `turborepo-monorepo-bootstrap`.

## Prerequisites & Latest-Version Check

```bash
npm view typescript version; npm view typescript-eslint peerDependencies.typescript
```

If the project lints with `typescript-eslint`, stay inside its peer range (`<6.1.0` on 2026-11-29). All presets here compiled clean with 6.0.3 and 7.0.2.

## Inputs to Confirm

Take the stated default or infer it from the project, state the assumption and continue; ask only when no safe default exists.

1. Runtime, and for Node or NestJS: ES modules or CommonJS (`"type"` decides under `NodeNext`)?
2. Existing project: which strict flags now, which later?

## Step-by-Step Procedure

### Greenfield Path

1. Install `typescript` and the runtime types. The base sets `"types": []`, so every ambient type package must be installed **and** listed:

   | Preset | Install | Notes |
   |---|---|---|
   | [node.json](assets/node.json) | `@types/node` | `"type": "module"`; `NodeNext`; relative imports need `.js` |
   | [node-cjs.json](assets/node-cjs.json) + node.json | `@types/node` | no `"type"`, or `"type": "commonjs"`; `verbatimModuleSyntax` **off** |
   | [bun.json](assets/bun.json) | `@types/bun` | `.ts` extensions allowed, no emit |
   | [nestjs.json](assets/nestjs.json) | `@types/node` | decorators on, `verbatimModuleSyntax` **off** |
   | [react.json](assets/react.json) | `@types/react`, `@types/react-dom` | Vite; Next.js: see below |
   | [library.json](assets/library.json) | none | declarations on |

2. Root `tsconfig.json`:
   ```json
   { "extends": "./config/ts/node.json", "include": ["src", "test", "*.config.ts"], "compilerOptions": { "noEmit": true } }
   ```
   Every folder with TypeScript must be included, tests too: files outside are not type-checked, and tools that match files against `include` may not apply the decorator options to them. Browser tests (`e2e/`) need DOM types; give them their own `tsconfig.json` and check it in the same script.
3. When `tsc` emits, also copy [tsconfig.build.json](assets/tsconfig.build.json).
4. Add `"typecheck": "tsc --noEmit"` if missing and copy [verify.d/30-typecheck.sh](assets/verify.d/30-typecheck.sh) to `scripts/verify.d/` and `each-package.mjs` (`assets/` of `engineering-contract`) to `scripts/` if missing. The gate checks every package with a `typecheck` script; none, or a package with TypeScript that has neither the script nor a parent with it, fails.

**CommonJS Node packages.** Under `node.json` every `import` and `export` in a CommonJS file fails (TS1295, TS1287), because `verbatimModuleSyntax` forbids rewriting them to `require`. Use `node-cjs.json`; keep the package's `"type"` unless the request includes a move to ES modules. Only files named `.mts` stay ES modules there.

**NestJS.** `verbatimModuleSyntax` with CommonJS output makes every `import` a compile error (TS1295), and it would forbid the import elision decorators rely on. The preset switches it off and works for both `"type": "module"` and CommonJS packages. Never write `import type` for an injected class.

**Next.js and Expo** generate and rewrite their own `tsconfig.json`. Keep theirs and add only `strict`, `noUncheckedIndexedAccess` and `noImplicitOverride`.

Unused variables are reported by ESLint only.

### Brownfield Path

1. Discover and take a baseline:
   ```bash
   git ls-files '*tsconfig*.json'; npx tsc --showConfig
   npx tsc --noEmit --pretty false > /tmp/tsc-before.txt; grep -c 'error TS' /tmp/tsc-before.txt
   grep -oE 'TS[0-9]+' /tmp/tsc-before.txt | sort | uniq -c | sort -rn
   ```
2. Turn on one flag at a time: `noImplicitAny`, `strictNullChecks`, rest of `strict`, `noUncheckedIndexedAccess`.
3. Fix by correcting types. No `any`, `!`, `@ts-ignore` or `skipLibCheck` changes just to lower the count; list every `@ts-expect-error` with its reason in the report.
4. `module`, `moduleResolution`, `target` and `verbatimModuleSyntax` change emitted code: one commit each with the reason, and build, tests and start compared before and after. In a published package it is a major version.

## Owned Files & Environment Contract

`tsconfig.json`, `tsconfig.build.json`, `config/ts/` (or `packages/config-ts/`), `scripts/verify.d/30-typecheck.sh`, `typecheck` script. No environment variables.

## Verification & Smoke Tests

```bash
npx tsc --showConfig | jq -e '.compilerOptions | .strict and .noUncheckedIndexedAccess'
bash scripts/verify.d/30-typecheck.sh
# the gate must report this exact error; exits 1 if tsc is missing, broken or does not see the file
( f=src/canary-$$.ts; trap 'rm -f "$f"' EXIT; echo 'export const s: string = [""][0];' > "$f"
  node_modules/.bin/tsc --noEmit --pretty false | grep "^$f.*TS2322" )
```

If `tsc` emits, also run the built entry point; a type check does not prove imports resolve at run time.

## Common Failure Modes & Rollback

- **`Cannot find type definition file for 'bun'`:** `@types/bun` is not installed.
- **TS1287 or TS1295 (`export`/`import` in a CommonJS module):** CommonJS package on the `node` preset; use `node-cjs`.
- **`FAIL: tsconfig.json selects no project files`:** a solution file (`"files": []` with `references`); give each project its own `package.json` with a `typecheck` script, or list the files.
- **`Cannot find name 'process'`:** `types` is `[]`; use the `node` preset.
- **Node cannot find a module at run time:** `bundler` resolution used for unbundled code. Use `NodeNext`.
- **`Cannot read properties of undefined` in NestJS:** decorator metadata is off or a type-only import was used for an injected class.
- **Rollback:** restore only the files listed above and re-run the type check.
