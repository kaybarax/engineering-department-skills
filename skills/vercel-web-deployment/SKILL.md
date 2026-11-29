---
name: vercel-web-deployment
description: >-
  Configure CI/CD preview and production web deployments to Vercel using
  prebuilt artifacts, environment variable contract wiring, concurrency guards,
  post-deploy Playwright/HTTP smoke tests, and instant rollback.
---

# Vercel Web Deployment

## Purpose & When to Use

Use this skill when setting up or hardening automated Preview and Production deployments for Next.js, React/Vite, or Angular web applications on Vercel via GitHub Actions (or another CI runner). Uses Vercel CLI prebuilt deployments (`vercel pull` → `vercel build` → `vercel deploy --prebuilt`) so builds run in your own CI with full test gates, deterministic caching, and post-deploy smoke verification.

## Architecture & Design Pattern Mandate

MANDATORY: Consult [software-engineering-architecture-patterns](../software-engineering-architecture-patterns/SKILL.md) before authoring workflows or config, and explicitly report to the user **which architecture and design patterns you are applying and why**.

- **Recommended Default Architecture**: **CI-Gated Prebuilt Edge Deployment Pipeline** — decouple build validation and smoke testing from Vercel's auto-git trigger so broken code never reaches production and every release produces auditable deployment metadata.
- **Recommended Design Patterns**:
  - **Build-Once / Prebuilt Artifact Promotion**: Run typecheck, lint, unit tests, and `vercel build` inside CI, then upload the prebuilt `.vercel/output` artifact.
  - **Environment Isolation (`preview` vs `production`)**: Map `dev`/`staging`/PR branches to Vercel Preview environments and `main` (protected GitHub Environment) to Vercel Production (`--prod`).
  - **Serialized Concurrency Guard**: Use `concurrency: { group: deploy-web-<env>, cancel-in-progress: false }` to prevent out-of-order production overwrites.
  - **Post-Deploy Verification Gate**: Run HTTP health (`/api/health`) and Playwright smoke tests against the emitted `deployment_url` immediately after deployment.

## Topology & Execution Mode

- **Topology**:
  - **`standalone` (Default)**: Web app at repository root (`vercel.json`, `.github/workflows/deploy-web-vercel.yml`, `working-directory: .`).
  - **`monorepo` (Optional)**: Web app under `apps/<web-app>` with path-filtered CI triggers (`apps/<web-app>/**`, `packages/ui-web/**`, lockfile) and `working-directory: apps/<web-app>`.
- **Execution Mode**:
  - **`greenfield`**: Create `vercel.json` (security headers, framework settings, rewrites if needed), `.github/workflows/deploy-web-vercel.yml`, `/api/health` route check, and env contract documentation.
  - **`brownfield`**: Run a read-only audit of existing `vercel.json`, `.vercel/project.json`, and CI workflows. Report missing pre-deploy checks, unguarded concurrency, missing security headers, or leaked `NEXT_PUBLIC_*` secrets; upgrade additively.

## Handoff Contract

- **Consumes**: Web framework & app root path, `VERCEL_ORG_ID`, `VERCEL_PROJECT_ID`, `VERCEL_TOKEN` (GitHub secret), runtime env contract (`NEXT_PUBLIC_API_URL`, etc.), and smoke-test command.
- **Produces**: `vercel.json`, `.github/workflows/deploy-web-vercel.yml`, deployment metadata artifact (`deployment-metadata/web.json`), and rollback runbook.
- **Next Recommended Skills**: `github-iac-governance`, `playwright-e2e-testing`, `nextjs-web-bootstrap`, `sentry-error-monitoring`.

## Prerequisites & Latest-Version Check

Before scaffolding, **verify the latest stable versions on the web** (Vercel Docs / npm / GitHub Marketplace):
- `vercel` CLI latest stable version (`vercel --version`) and Build Output API v3 options
- `actions/checkout`, `actions/upload-artifact`, and Node.js LTS versions supported by Vercel

## Inputs to Confirm

1. Topology: `standalone` (repo root) or `monorepo` (`apps/<web-app>`)?
2. Trigger strategy: PR preview deployments + `main` auto-deploy + `workflow_dispatch` manual environment selector (`dev`, `staging`, `production`)?
3. Public & server-side env vars required per environment (e.g., `NEXT_PUBLIC_API_URL`, `API_INTERNAL_URL`)?
4. Post-deploy smoke test target: HTTP `/api/health` check only, or full Playwright smoke suite?

## Step-by-Step Procedure

### Greenfield Path

1. **Create `vercel.json`** (at app root):
   - Configure security headers (`X-Content-Type-Options: nosniff`, `X-Frame-Options: SAMEORIGIN`, `Referrer-Policy: strict-origin-when-cross-origin`, `Strict-Transport-Security`).
   - Avoid putting secrets in `vercel.json`; manage environment variables in Vercel Project Settings (synced via `vercel pull`).
   - If using CI-driven prebuilt deploys, disable duplicate Vercel Git auto-deploys (or configure `git.deploymentEnabled`) to avoid double builds.
2. **Author `.github/workflows/deploy-web-vercel.yml`**:
   - **Triggers**: `push` to `main` (with path filters in monorepo), optional `pull_request` for preview URLs, and `workflow_dispatch` with `environment` (`dev` | `staging` | `production`), optional `release_tag`, and emergency `skip_tests` boolean.
   - **Environment & Concurrency**: Bind job to `environment: ${{ inputs.environment || 'production' }}` and `concurrency: { group: deploy-web-<env>, cancel-in-progress: false }`.
   - **Pre-deploy validation**: Run `typecheck`, `lint`, and unit tests (unless `skip_tests == 'true'`).
   - **Target selection**: Map `production` → `--prod` + `vercel_environment=production`; all other environments → preview flags + `vercel_environment=preview`.
   - **Pull → Build → Deploy**:
     ```bash
     pnpm dlx vercel pull --yes --environment="$VERCEL_ENV" --token="$VERCEL_TOKEN"
     pnpm dlx vercel build $BUILD_ARGS --token="$VERCEL_TOKEN"
     DEPLOYMENT_URL="$(pnpm dlx vercel deploy --prebuilt $DEPLOY_ARGS --token="$VERCEL_TOKEN")"
     ```
   - **Post-deploy smoke test**: Poll `$DEPLOYMENT_URL/api/health` and run Playwright smoke tests (`PLAYWRIGHT_BASE_URL=$DEPLOYMENT_URL`).
   - **Audit metadata**: Write `deployment-metadata/web.json` (`service`, `environment`, `git_sha`, `release_tag`, `deployment_url`) and upload via `actions/upload-artifact`.
3. **Wire GitHub Environment secrets & variables**:
   - Repository/Environment Variables: `VERCEL_ORG_ID`, `VERCEL_PROJECT_ID`, `NEXT_PUBLIC_API_URL`.
   - Repository/Environment Secrets: `VERCEL_TOKEN` (scoped to the team/project).

### Brownfield Path

1. **Read-only audit**: Inspect `vercel.json`, `next.config.*` / `vite.config.*`, and existing `.github/workflows/*`.
2. **Conflict report**: Flag missing `concurrency` locks, unverified deployments, missing `VERCEL_ORG_ID`/`VERCEL_PROJECT_ID` env wiring, or sensitive values exposed with `NEXT_PUBLIC_` / `VITE_` prefixes.
3. **Incremental integration**:
   - Add pre-deploy `typecheck` and post-deploy `/api/health` + Playwright smoke checks without breaking existing Vercel project links.
   - Verify a preview deployment succeeds before switching `main` production deploys.

## Owned Files & Environment Contract

- **Owned Files**: `vercel.json`, `.github/workflows/deploy-web-vercel.yml`, `.env.example` (web public/server contract).
- **Environment Contract**:
  ```dotenv
  VERCEL_ORG_ID=team_xxxxxxxxx
  VERCEL_PROJECT_ID=prj_xxxxxxxxx
  VERCEL_TOKEN=vercel_token_secret   # GitHub Secret only
  NEXT_PUBLIC_API_URL=https://api.example.com
  ```

## Verification & Smoke Tests

```bash
# Validate local build against pulled Vercel preview config
pnpm dlx vercel pull --yes --environment=preview
pnpm dlx vercel build

# Smoke-test deployed URL
curl -fsS "${DEPLOYMENT_URL}/api/health"
PLAYWRIGHT_BASE_URL="${DEPLOYMENT_URL}" pnpm test:e2e:smoke
```

## Common Failure Modes & Rollback

- **`Error: No Project Settings found`**: Missing `VERCEL_ORG_ID` or `VERCEL_PROJECT_ID` env vars, or wrong `working-directory` in monorepo.
- **Smoke test hits Vercel Deployment Protection (401 on preview URL)**: Pass `x-vercel-protection-bypass: $VERCEL_AUTOMATION_BYPASS_SECRET` header in Playwright / `curl` smoke tests.
- **Wrong `NEXT_PUBLIC_*` API URL baked into bundle**: Client env vars are inlined at `vercel build` time — verify Vercel Environment Variables match the target (`preview` vs `production`) before `vercel pull`.
- **Rollback**: Promote the previous known-good deployment instantly via `pnpm dlx vercel rollback <previous-deployment-url> --token="$VERCEL_TOKEN"` (or in the Vercel Dashboard → Deployments → Instant Rollback).
