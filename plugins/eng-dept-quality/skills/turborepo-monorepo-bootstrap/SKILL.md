---
name: turborepo-monorepo-bootstrap
description: "Use when starting or repairing a pnpm and Turborepo monorepo: workspaces, catalogs, task caching, cache misses, blocked install scripts, lockfile drift, or turbo.json upgrades."
license: Apache-2.0
metadata:
  department: workspace-topologies
  requires: agent-working-agreement engineering-contract software-engineering-architecture-patterns
  last-verified: "2026-11-29"
---

# Turborepo Monorepo Bootstrap

## Purpose & When to Use

Set up or harden a pnpm and Turborepo workspace. Only when a monorepo is chosen or already exists; otherwise see `polyrepo-service-orchestration`.

## Architecture & Design Pattern Mandate

Before designing or changing code, consult [software-engineering-architecture-patterns](../software-engineering-architecture-patterns/SKILL.md) (architectures, design patterns) and [software-engineering-principles](../software-engineering-principles/SKILL.md), and look for existing code to reuse first.

**Usually fits here:**

- **Modular monorepo**: `apps/*` may depend on `packages/*`, never the reverse (acyclic, low coupling). Trade-off: shared versions, shared CI.
- **Task dependency graph (DAG)** with content-addressed caching: correct only when inputs, outputs and env are declared.
- **Single source of truth (DRY)**: catalogs hold versions once.
- **Least privilege**: install scripts are allowed by name only.

**Usually wrong here:** a package per folder without a second consumer (YAGNI; each adds build and version work); a remote cache by default (it sends build output to others); a monorepo for one app.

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

- **Monorepo only.** Each app stays buildable alone (`turbo prune`).
- **Greenfield:** copy the assets. **Brownfield:** additive fixes.

## Handoff Contract

- **Consumes:** scope (`@acme`), Node and pnpm versions from `toolchain-version-pinning`.
- **Produces:** root `package.json`, `pnpm-workspace.yaml`, `turbo.json`.
- **Next:** `typescript-strict-config`, `eslint-typescript-setup`, `shared-utils-package`, `repository-hygiene`.

## Prerequisites & Latest-Version Check

```bash
npm view pnpm dist-tags --json; npm view turbo version; npm view typescript-eslint peerDependencies.typescript
curl -s https://raw.githubusercontent.com/nodejs/Release/main/schedule.json | jq 'to_entries[-6:]'
```

- Node: an Active LTS line. Node 20 reached end of life on 2026-04-30.
- Corepack is not bundled from Node 25 on; install pnpm as its docs say and pin it in `packageManager`.
- Catalogs need pnpm 9.5 or later. pnpm 10 and later block dependency install scripts. Since pnpm 11, settings live in `pnpm-workspace.yaml`, `.npmrc` is read for registry and auth only, and `allowBuilds` replaces `onlyBuiltDependencies`.

## Inputs to Confirm

Take the stated default or infer it from the project, state the assumption and continue; ask only when no safe default exists; approvals named below still hold.

1. Scope. 2. Flat `apps/*` or families (`workspace-taxonomy-refactor`)? 3. Remote cache: none (default), Vercel or self-hosted? Remote caches receive build output; that needs approval.

## Step-by-Step Procedure

### Greenfield Path

1. Run `repository-hygiene` first: `dist/`, `.turbo/` must be git-ignored, or outputs become inputs and the cache never hits.
2. Copy [package.json](assets/package.json), [pnpm-workspace.yaml](assets/pnpm-workspace.yaml), [turbo.json](assets/turbo.json). Replace every `<verify: ...>`; `grep -rn '<verify' .` must find nothing.
3. Remove files from `globalDependencies` that do not exist. List build-affecting variables in each task's `env`; secrets do not belong in `globalEnv`.
4. `pnpm install`. If a dependency needs its install script, read what the script does, then add `name: true` or `false` to `allowBuilds`. Do not disable the protection.
5. Each workspace package defines only the tasks it supports. Use `catalog:` and `workspace:*`.
6. Remote cache: `TURBO_TOKEN` and `TURBO_TEAM` from the CI secret store.

### Brownfield Path

1. Discover:
   ```bash
   ls pnpm-lock.yaml package-lock.json yarn.lock bun.lock 2>/dev/null; jq '{packageManager,engines,scripts,workspaces,pnpm}' package.json
   cat pnpm-workspace.yaml turbo.json .npmrc 2>/dev/null
   pnpm install --frozen-lockfile; echo "exit $?"
   npx turbo run build --dry=json | jq -r '.tasks[] | [.taskId, (.dependencies | join(",")), (.outputs // [] | join(","))] | @tsv'
   ```
2. More than one lockfile: `package-manager-migration`. Frozen install fails: report the drift; never hide it with `|| pnpm install`.
3. `pipeline` to `tasks`: `npx @turbo/codemod migrate`, review the diff. pnpm 10 to 11: the pnpm docs' codemod, same rule.
4. Tasks with no `outputs` restore nothing on a hit; add the real ones.
5. Catalogs: `pnpm catalog migrate` on a clean tree, then compare versions before and after.
6. A pnpm or Node major upgrade is its own commit: state the reason and the undo, compare the build before and after.

## Owned Files & Environment Contract

`pnpm-workspace.yaml`, `turbo.json`; root `package.json` keys are added only when missing. `TURBO_TOKEN`, `TURBO_TEAM`, `TURBO_API` optional.

## Verification & Smoke Tests

```bash
pnpm install --frozen-lockfile
npx turbo run build lint typecheck test
npx turbo run build --dry=json | jq -e '.tasks | length > 0'      # --dry accepts text or json
# cache must restore: delete one package's dist, rebuild, expect "Cached: N cached, N total" and dist back
npx turbo run build && rm -rf packages/<name>/dist && npx turbo run build && ls packages/<name>/dist
npx turbo prune @acme/<app> --docker --out-dir "$(mktemp -d)"
```

## Common Failure Modes & Rollback

- **0 cached on every run:** build output tracked or not ignored, or a changing env value. Compare with `--summarize`.
- **`ERR_PNPM_IGNORED_BUILDS`:** an unreviewed install script; decide it in `allowBuilds`.
- **`invalid value 'summary' for '--dry-run'`:** use `--dry=json`.
- **Rollback:** restore `turbo.json`, `pnpm-workspace.yaml`, the changed `package.json` keys and the lockfile together, then reinstall.
