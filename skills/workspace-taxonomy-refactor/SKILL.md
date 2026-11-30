---
name: workspace-taxonomy-refactor
description: "Use when reorganising monorepo folders, such as moving apps/* into apps/apis, apps/web-frontends or apps/workers, without breaking workspaces, Docker builds, CI filters or hosting."
license: Apache-2.0
metadata:
  department: workspace-topologies
  requires: agent-working-agreement engineering-contract software-engineering-architecture-patterns
  last-verified: "2026-11-29"
---

# Workspace Taxonomy Refactor

## Purpose & When to Use

Group a flat `apps/` folder by family. Only for a monorepo with more than three apps where ownership or CI filters need it.

## Architecture & Design Pattern Mandate

Before designing or changing code, consult [software-engineering-architecture-patterns](../software-engineering-architecture-patterns/SKILL.md) (architectures, design patterns) and [software-engineering-principles](../software-engineering-principles/SKILL.md), and look for existing code to reuse first.

**Usually fits here:**

- **Expand and contract**: old and new globs coexist until the last app has moved. Trade-off: two layouts for a while.
- **Stable package identity** (low coupling, open/closed): package names never change here, so imports and `--filter` keep working.
- **Strangler**, family by family, so each move is reviewed and reverted alone.
- **KISS**: move in one commit, edit paths in the next, so renames stay detectable.

**Usually wrong here:** one big-bang move (not reviewable, conflicts with every open branch); renaming packages or splitting services in the same change; families for three apps or fewer.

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

- **Monorepo only.** **Brownfield (primary):** audit, then one family per change. **Greenfield:** choose the globs on day one.

## Handoff Contract

- **Consumes:** workspace globs, CI, Dockerfiles, hosting settings.
- **Produces:** moved folders, updated references, an ADR, a list of external settings to change.
- **Next:** `turborepo-monorepo-bootstrap`, `engineering-docs-adr-runbooks`, `github-actions-ci-cd`.

## Prerequisites & Latest-Version Check

- `git status --porcelain` is empty. Open pull requests touching the apps are listed and agreed with their owners.
- Record `pnpm --version` and `npx turbo --version`; `--dry` accepts `text` or `json` only (checked with turbo 2.11).

## Inputs to Confirm

Take the stated default or infer it from the project, state the assumption and continue; ask only when no safe default exists.

1. Family for every app. 2. One change or one per family? 3. Settings outside the repository: Vercel or EAS root directory, registry build contexts, Terraform paths.

## Step-by-Step Procedure

### Greenfield Path

Put the family globs in `pnpm-workspace.yaml` directly (the block below without `apps/*`) and add a `CODEOWNERS` line per family.

### Brownfield Path

1. Audit. The script builds its pattern from the folders that exist:
   ```bash
   bash <skill-dir>/scripts/find-path-refs.sh apps
   ```
   Produce a table: current path, new path, package name (unchanged), files that reference it, external settings.
2. Baseline: `pnpm ls -r --depth -1 --json | jq -r '.[].name' | sort > /tmp/pkgs-before.txt`, then build and test with counts.
3. Show the table, state the assumption behind each doubtful family, and continue.
4. **Expand**: keep the old glob, add the new ones:
   ```yaml
   packages:
     - apps/*                  # removed in the contract step
     - apps/apis/*
     - apps/web-frontends/*
     - apps/mobile-frontends/*
     - apps/workers/*
     - apps/smart-contracts/*
     - packages/*
   ```
   `apps/*` also matches the family folders themselves; they have no `package.json`, so pnpm skips them.
5. Move one family: `mkdir -p apps/apis && git mv apps/<old> apps/apis/<name>`. Move in one commit, edit paths in the next, so renames stay detectable.
6. Fix references from step 1: `extends` depth, `COPY` and build contexts, Compose files, workflow `paths:` and `working-directory:`, `CODEOWNERS`, scripts. Re-run step 1 for leftovers.
7. `pnpm install`, then compare packages with the baseline (Verification).
8. **Stop for a yes** before changing hosting settings; change them when the pull request merges, not before.
9. Repeat per family. **Contract**: when no app is left directly in `apps/`, remove `apps/*`.

## Owned Files & Environment Contract

The moved folders, the globs in `pnpm-workspace.yaml` (additive; its owner is `turborepo-monorepo-bootstrap`) and path references in listed files. No environment variables.

## Verification & Smoke Tests

```bash
pnpm ls -r --depth -1 --json | jq -r '.[].name' | sort | diff /tmp/pkgs-before.txt -      # no output, exit 0
[ -s /tmp/pkgs-before.txt ]
pnpm install --frozen-lockfile
npx turbo run build --dry=json | jq -e '.tasks | length > 0'
npx turbo run build lint typecheck test
for f in $(git ls-files '*Dockerfile*'); do echo "build by hand with its context: $f"; done
git log --follow --oneline -3 -- apps/<family>/<name>/package.json
```

A package that disappears from `pnpm ls` is silently not built or tested; that is why the diff matters.

## Common Failure Modes & Rollback

- **`extends` one level short:** use the preset package name instead of `../../`.
- **CI stays green because its path filter no longer matches:** check that the job really ran.
- **Hosting cannot find the app:** root directory not updated.
- **Rollback:** revert the family's commits with `git revert <shas>` (after approval), `pnpm install`, restore hosting settings.
