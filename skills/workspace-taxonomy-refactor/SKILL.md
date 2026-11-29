---
name: workspace-taxonomy-refactor
description: >-
  Reorganize a growing monorepo from a flat apps/ layout into an explicit
  app-family taxonomy (apps/apis/*, apps/web-frontends/*,
  apps/mobile-frontends/*, apps/workers/*) while updating workspace globs,
  tsconfig paths, Docker contexts, and CI triggers safely.
---

# Workspace Taxonomy Refactor

## Purpose & When to Use

Use this skill **only in a monorepo topology** when a flat `apps/` directory has accumulated many heterogeneous deployables (multiple APIs, gateways, web apps, mobile apps, workers, smart contracts) and team ownership, CODEOWNERS, CI path filters, and mental models require grouping by **app family** (`apps/apis/*`, `apps/web-frontends/*`, `apps/mobile-frontends/*`, `apps/workers/*`, `apps/smart-contracts/*`).

Do **not** use this skill for standalone polyrepo services or small monorepos with ≤ 3 apps where a flat `apps/*` layout is simpler.

## Architecture & Design Pattern Mandate

> **Mandatory Companion:** Read and apply [`software-engineering-architecture-patterns`](../software-engineering-architecture-patterns/SKILL.md). Before moving directories or updating workspace globs, **explicitly state to the user which architecture and design pattern(s) you are applying and why**, including key trade-offs.

- **Default Architecture:** **Screaming Architecture / Vertical App-Family Grouping** inside a Modular Monorepo—directory structure communicates runtime role and ownership boundaries at a glance.
- **Primary Design Patterns:**
  - **Expand-and-Contract (Parallel Globs)** — temporarily support both old and new workspace globs during phased moves so branches and CI never break mid-migration.
  - **Stable Package Identity** — keep npm/pnpm package names (`@<scope>/<name>`) unchanged across directory moves so internal imports and `turbo --filter` selectors remain unaffected.

## Topology & Execution Mode

- **Topology:** **Monorepo (optional)** — applies exclusively to multi-app workspaces.
- **Execution Mode:**
  - **Greenfield:** Sets up app-family directories and `pnpm-workspace.yaml` globs from day one.
  - **Brownfield:** Runs a read-only impact scan across `pnpm-workspace.yaml`, `tsconfig*.json`, `eslint.config.*`, `Dockerfile*`, `docker-compose*.yml`, `.github/workflows/*`, `CODEOWNERS`, and shell scripts before moving a single file via `git mv`.

## Handoff Contract

- **Consumes:** Existing monorepo layout, `pnpm-workspace.yaml`, `turbo.json`, `tsconfig.json`, CI workflows, Dockerfiles, and optional `docs/architecture/decomposition-assessment.md`.
- **Produces:**
  - Updated `pnpm-workspace.yaml` with app-family globs (`apps/apis/*`, `apps/web-frontends/*`, `apps/mobile-frontends/*`, `apps/workers/*`, `packages/*`).
  - Git-history-preserving directory moves (`git mv`).
  - Reconciled relative paths in `tsconfig*.json`, `Dockerfile*`, `docker-compose*.yml`, CI path filters, and `.github/CODEOWNERS`.
- **Next Recommended Skills:** `turborepo-monorepo-bootstrap`, `engineering-docs-adr-runbooks`, `ci-github-actions-pipeline`.

## Prerequisites & Latest-Version Check

- Clean Git working tree (`git status --porcelain` empty) so `git mv` rename detection works cleanly.
- Verify `pnpm` and `turbo` versions (`pnpm --version`, `pnpm exec turbo --version`) before running workspace graph checks.

## Inputs to Confirm

1. **Target app families:** Confirm exact buckets (e.g., `apps/apis/*`, `apps/web-frontends/*`, `apps/mobile-frontends/*`, `apps/workers/*`, `apps/smart-contracts/*`).
2. **Migration strategy:** Single atomic PR (best when team is small) or phased family-by-family PRs (best with active parallel branches)?
3. **CI / Deploy references:** Are external tools (Vercel root directory, EAS project root, AWS/Terraform build contexts) configured outside the repo?

## Step-by-Step Procedure

### Path A: Brownfield (Primary)

1. **Read-Only Reference Audit:**
   ```bash
   # Find all hardcoded path references to current app directories
   rg -n "apps/(api|web|mobile|ingestion|gateway)" \
     pnpm-workspace.yaml turbo.json tsconfig*.json package.json \
     .github/ infra/ scripts/ docker-compose*.yml
   ```
   Produce a **Move & Impact Table** (`Current Path | New Path | Package Name (Unchanged) | Files Referencing Path`).
2. **Update Workspace Globs First (Expand):**
   - Add the new family globs to `pnpm-workspace.yaml`:
     ```yaml
     packages:
       - 'apps/apis/*'
       - 'apps/web-frontends/*'
       - 'apps/mobile-frontends/*'
       - 'apps/workers/*'
       - 'packages/*'
     ```
3. **Move Directories with `git mv`:**
   - Create parent family folders (`mkdir -p apps/apis apps/web-frontends apps/mobile-frontends apps/workers`) and move each app using `git mv apps/<old> apps/<family>/<name>`.
   - **Do not** change `"name"` in any app's `package.json` during the taxonomy refactor.
4. **Reconcile Relative Paths:**
   - Adjust `extends` paths in each moved app's `tsconfig.json` and `eslint.config.*` if they used relative `../../` paths (note: depth increases by one `../`).
   - Update `COPY` / `WORKDIR` / build contexts in `Dockerfile` and `docker-compose*.yml`.
   - Update `.github/workflows/*` `paths:` triggers, `working-directory:`, and `.github/CODEOWNERS`.
5. **Re-link Workspace & Verify:**
   - Run `pnpm install` to regenerate `pnpm-lock.yaml` importers cleanly.
   - Run full `pnpm run quality` and `pnpm run build`.
6. **Document & Communicate:** Update root `README.md` / `AGENTS.md` and record an ADR via `engineering-docs-adr-runbooks`.

### Path B: Greenfield

1. Initialize `pnpm-workspace.yaml` directly with the chosen app-family globs (`apps/apis/*`, `apps/web-frontends/*`, `apps/mobile-frontends/*`, `apps/workers/*`, `packages/*`).
2. Add `.github/CODEOWNERS` mapping each family directory to its owning team.

## Owned Files & Environment Contract

- **Owned files:** `pnpm-workspace.yaml`, moved app paths, updated relative config paths in `tsconfig*.json`, `docker-compose*.yml`, `.github/workflows/*`, `.github/CODEOWNERS`.
- **Environment contract:** No runtime env var changes; verify external hosting dashboards (Vercel, EAS, Render) update their Root Directory setting to match.

## Verification & Smoke Tests

```bash
# Confirm pnpm discovers every moved workspace package
pnpm ls -r --depth -1

# Confirm Turborepo task graph resolves cleanly
pnpm exec turbo run build --dry=summary

# Run lint, typecheck, and build across the workspace
pnpm run quality && pnpm run build
```

## Common Failure Modes & Rollback

- **Failure Mode:** Moved app's `tsconfig.json` has `"extends": "../../tsconfig.base.json"` which now resolves one level too shallow.
  - **Mitigation:** Prefer extending workspace package presets (e.g., `"extends": "@<scope>/config-ts/node.json"`) instead of fragile relative `../` chains.
- **Failure Mode:** External CI/hosting (Vercel/EAS) fails to find `apps/web` after move.
  - **Mitigation:** Coordinate Root Directory updates in hosting provider settings immediately before merging.
- **Rollback:** Because the refactor is a clean Git commit of `git mv` operations, roll back atomically via `git revert <commit-sha>` and `pnpm install`.
