---
name: package-manager-migration
description: "Use when switching a JavaScript project between npm, Yarn, pnpm or Bun, or when several lockfiles exist: keeps resolved versions, updates CI and Docker, proves nothing changed."
license: Apache-2.0
metadata:
  department: engineering-foundations
  requires: agent-working-agreement engineering-contract software-engineering-architecture-patterns
---

# Package Manager Migration

## Purpose & When to Use

Move one JavaScript repository from one package manager to another without silently upgrading dependencies. Also for repositories with two lockfiles. Do not migrate just because another skill's example uses pnpm.

## Architecture & Design Pattern Mandate

Consult [software-engineering-architecture-patterns](../software-engineering-architecture-patterns/SKILL.md) and [software-engineering-principles](../software-engineering-principles/SKILL.md) before designing or changing anything, and reuse existing code, modules or configuration before writing new: first the manager already in use (staying is the default).

**Usually fits here:** **Like-for-like migration, one reason to change**: change the tool, keep the versions; upgrades are a later change (trade-off: two changes instead of one). **Characterization baseline**: build, test and resolved versions compared before and after.

**Usually wrong here:** Resolving the lockfile from scratch (silent upgrades); two managers side by side (two truths).

**Explain as you go:** state the choice and reason at the size `software-engineering-architecture-patterns` gives (a rejected alternative from Significant up), in the reply or where the work is recorded, then continue. No approval stop for a design choice; working rule 3 still requires a yes first for: deleting the lockfile and changing what production installs.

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

- **Standalone and monorepo.** **Brownfield (primary).** **Greenfield:** choose once and pin with `toolchain-version-pinning`.

## Handoff Contract

- **Consumes:** one trusted lockfile.
- **Produces:** the new lockfile, `packageManager`, updated scripts, CI, Docker and documentation.
- **Next:** `toolchain-version-pinning`, `supply-chain-security`, `github-actions-ci-cd`.

## Prerequisites & Latest-Version Check

Read the target's current migration page (pnpm.io/migration, pnpm.io/cli/import; yarnpkg.com/migration/overview; bun.com/docs/pm) and check `npm view <tool> version engines.node`. Clean working tree.

## Inputs to Confirm

Take the stated default or infer from the project, state the assumption and continue; ask only when no safe default exists or working rule 3 applies.

1. Why migrate? 2. With several lockfiles: which one does production install from? Read the Dockerfile and CI; do not guess. 3. Private registries and how they authenticate.

## Step-by-Step Procedure

### Greenfield Path

Pick one manager, set `packageManager`, commit one lockfile.

### Brownfield Path

1. Discover:
   ```bash
   ls package-lock.json npm-shrinkwrap.json yarn.lock pnpm-lock.yaml bun.lock bun.lockb 2>/dev/null
   jq '{packageManager,workspaces,overrides,resolutions,pnpm,scripts}' package.json; sed -E "s/((_auth[A-Za-z]*|_password|npmAuth[A-Za-z]*)[:=] *).*/\1***/" .npmrc .yarnrc.yml 2>/dev/null
   git grep -nE '(^|[^[:alnum:]_])(npm|npx|yarn|pnpm|pnpx|bunx?) ' -- . ':!*lock*' ':!*.md' | head -60
   ls patches .yarn/patches 2>/dev/null
   ```
2. Baseline from a frozen install with the **old** tool (removes `node_modules` only): build, test, and
   ```bash
   node <skill-dir>/scripts/resolved-versions.mjs > /tmp/before.txt; wc -l < /tmp/before.txt
   ```
3. State the plan, the reason, files to change and the effect on open pull requests, and continue on a branch. **Stop for a yes** before deleting the old lockfile (step 6) and before changing what production installs.
4. Convert the lockfile; do not resolve from scratch:
   - to pnpm: write `pnpm-workspace.yaml` first if there are workspaces, then `pnpm import`
   - to Bun: `bun install` (check its docs for the lockfiles it reads)
   - to Yarn or npm: follow the docs; if versions cannot be imported, say so and expect a diff
5. Translate settings: `overrides`/`resolutions`, patches, registries, hoisting, `workspace:*`. pnpm 11 and later read settings from `pnpm-workspace.yaml` and block dependency install scripts until listed in `allowBuilds`; review each script.
6. Set `packageManager`; delete the old lockfile; frozen install with the new tool.
7. pnpm is strict: a missing module means an undeclared dependency. Add it at the version in `/tmp/before.txt`; do not turn on full hoisting to hide it.
8. Update CI, Dockerfiles, hooks, `README.md` through their owners. Tell developers to delete `node_modules`.

## Owned Files & Environment Contract

Lockfile, `packageManager`, manager settings file. Tokens stay in the environment or the CI secret store.

## Verification & Smoke Tests

```bash
rm -rf node_modules && pnpm install --frozen-lockfile       # or the new tool's frozen mode
node <skill-dir>/scripts/resolved-versions.mjs > /tmp/after.txt
[ -s /tmp/before.txt ] && diff /tmp/before.txt /tmp/after.txt                # exit 1 = versions differ
[ "$(ls package-lock.json yarn.lock pnpm-lock.yaml bun.lock 2>/dev/null | wc -l)" -eq 1 ]   # exactly one lockfile
git grep -nE '(^|[^[:alnum:]_])<old-tool> (ci|install|run)([^[:alnum:]_]|$)' -- . ':!*lock*' ':!.agents/skills' ':!.claude/skills' ':!.github/skills'; [ $? -eq 1 ]               # old commands gone; a git error fails too
```

Explain every line of the diff (platform-specific and optional packages differ legitimately). Then build and test with the baseline counts, and build the container image.

## Common Failure Modes & Rollback

- **Versions jumped:** the lockfile was regenerated instead of imported.
- **Native module missing at run time:** its install script was blocked.
- **Works locally, fails in Docker:** the lockfile or `pnpm-workspace.yaml` is not copied before install.
- **Rollback:** restore the old lockfile, `package.json` and settings files from the commit before the migration, delete `node_modules`, reinstall with the old tool.
