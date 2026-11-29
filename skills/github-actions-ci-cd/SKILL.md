---
name: github-actions-ci-cd
description: >-
  Build modular GitHub Actions CI/CD workflows with path filters and affected
  task execution, multi-arch Docker image builds with registry caching, OIDC
  cloud auth, database migration gates, and smart-contract/app deploy pipelines.
---

# GitHub Actions CI/CD Pipelines

## Purpose & When to Use

Use this skill to design fast, secure, and maintainable **GitHub Actions CI/CD workflows** for standalone services or monorepos—covering PR quality gates (lint, typecheck, unit/integration tests, CodeQL), affected/path-filtered execution, multi-arch Docker builds (`linux/amd64,linux/arm64`), credential-less OIDC deployments, database migration gates, and optional smart-contract deploy workflows.

## Architecture & Design Pattern Mandate

> **Mandatory Companion:** Read and apply [`software-engineering-architecture-patterns`](../software-engineering-architecture-patterns/SKILL.md). Before creating or modifying CI/CD workflows, **explicitly state to the user which architecture and design pattern(s) you are applying and why**, including key trade-offs.

- **Default Architecture:** **Composable Pipeline Architecture (Reusable Composite Actions + Immutable Artifact Promotion)** — shared setup logic lives in `.github/actions/*` composite actions; CI builds and signs/tags immutable container images once (`sha-<short>`), then CD promotes the exact verified digest across `staging` → `production` with environment protection approvals.
- **Primary Design Patterns:**
  - **Least-Privilege & Short-Lived Identity (OIDC)** — declare minimal top-level `permissions: { contents: read }` and elevate per job only where required (`id-token: write`, `packages: write`, `security-events: write`); never store long-lived cloud IAM keys when OIDC is available.
  - **Fail-Fast & Affected Fan-Out** — cancel superseded PR runs (`concurrency: cancel-in-progress: true`), gate heavy jobs behind path filters (`dorny/paths-filter`) or Turborepo `--filter=...[origin/<base>]`, and cache dependencies/Docker layers aggressively.
  - **Deployment Gate / Pre-Flight Migration** — run backward-compatible DB migrations and backup verification before rolling out new application replicas, followed by automated post-deploy smoke checks.

## Topology & Execution Mode

- **Topology:**
  - **Standalone (default):** `.github/actions/setup-runtime/action.yml`, `.github/workflows/ci.yml`, `.github/workflows/build-image.yml`, `.github/workflows/deploy.yml`, `.github/workflows/codeql.yml`.
  - **Monorepo (optional):** Adds `.github/workflows/affected-ci.yml` (`turbo run lint typecheck test --filter=...[origin/${{ github.base_ref }}]`), per-service path-filtered build/deploy workflows (`deploy-api.yml`, `deploy-web.yml`, `migrate-db.yml`, `deploy-contracts.yml`).
- **Execution Mode:**
  - **Greenfield:** Scaffolds composite setup action, PR CI with service containers (Postgres/Mongo/Redis), multi-arch Docker Buildx (`GHCR`/ECR/Artifact Registry), environment-gated deploy workflow, and Dependabot config.
  - **Brownfield:** Audits existing `.github/workflows/*.yml` for unpinned actions, excessive `write-all` permissions, missing `concurrency` blocks, duplicated setup steps, or leaked secrets in logs; refactors incrementally without breaking required branch-protection status checks.

## Handoff Contract

- **Consumes:** Service `Dockerfile`s, test/lint/build scripts, target container registry (`ghcr.io`, ECR, Docker Hub), deployment target (VPS SSH/Tailscale, AWS ECS, GCP Cloud Run, Vercel, K8s), and migration commands.
- **Produces:**
  - `.github/actions/setup-runtime/action.yml` (reusable Node/pnpm/Python/Go setup with caching)
  - `.github/workflows/ci.yml` (and `affected-ci.yml` for monorepos)
  - `.github/workflows/build-image.yml` (multi-arch `docker/build-push-action` + Buildx GHA cache + SBOM/provenance)
  - `.github/workflows/migrate-database.yml` & `.github/workflows/deploy.yml` (environment approvals + post-deploy smoke check)
  - `.github/dependabot.yml` (automated weekly Action & dependency updates)
- **Next Recommended Skills:** `release-versioning-publishing`, `security-hardening-jwt-auth`, `playwright-web-e2e`, `vps-production-deploy`.

## Prerequisites & Latest-Version Check

- GitHub repository with Environments (`staging`, `production`) configured for manual approval rules and scoped environment secrets.
- Before scaffolding, **verify latest stable major versions** (and commit SHA pins for high-security repos) of `actions/checkout`, `actions/setup-node`, `pnpm/action-setup`, `docker/setup-buildx-action`, `docker/build-push-action`, `docker/metadata-action`, and `github/codeql-action`.

## Inputs to Confirm

1. **Deployment targets:** VPS (SSH/Compose/Coolify), AWS (OIDC + ECS/ECR), GCP (Workload Identity + Cloud Run), Vercel, and/or smart-contract networks (testnet/mainnet)?
2. **Container registry & platforms:** `ghcr.io` (default) or cloud registry? `linux/amd64` only or multi-arch `linux/amd64,linux/arm64`?
3. **Database migrations in CD:** Dedicated `migrate-database.yml` workflow with `workflow_dispatch` + pre-deploy gate, or release-phase container hook?

## Step-by-Step Procedure

### Path A: Greenfield

1. **Create Reusable Composite Setup Action (`.github/actions/setup-runtime/action.yml`):**
   - Standardizes `actions/checkout`, runtime version file (`.nvmrc`/`.python-version`/`.go-version`), package manager setup, and cache restoration across all workflows.
2. **Create PR CI Workflow (`.github/workflows/ci.yml` or `affected-ci.yml`):**
   - Add `concurrency: { group: "${{ github.workflow }}-${{ github.ref }}", cancel-in-progress: true }`.
   - Set top-level `permissions: { contents: read }`.
   - Provision ephemeral `services:` (`postgres`/`mongo`/`redis`) with health checks for integration tests.
   - Run `lint`, `typecheck`, `test:unit`, `test:integration`, and upload JUnit/coverage/Turbo artifacts with `if: always()`.
3. **Create Multi-Arch Docker Build Workflow (`.github/workflows/build-image.yml`):**
   - Trigger on `push` to `main` (with path filters) and `workflow_dispatch`.
   - Use `docker/setup-qemu-action`, `docker/setup-buildx-action`, `docker/metadata-action` (tags: `sha`, `semver`, `branch`), and `docker/build-push-action` with `platforms: linux/amd64,linux/arm64`, `cache-from: type=gha`, `cache-to: type=gha,mode=max`, `provenance: true`, `sbom: true`.
4. **Create Migration & Deploy Workflows:**
   - Gate `production` deploys (and mainnet contract deploys) behind `environment: production` with required reviewers.
   - Authenticate via OIDC (`aws-actions/configure-aws-credentials` / `google-github-actions/auth`) or dedicated scoped VPS deploy key + `known_hosts` pinning.
   - Run post-deploy health/smoke check (`curl -fsS https://<url>/health/ready` or Playwright `@smoke`) and fail/rollback on error.

### Path B: Brownfield

1. **Read-Only Audit:** Inspect `.github/workflows/*` and branch protection rules. Report missing `permissions:` blocks, `pull_request_target` injection risks, missing `concurrency`, uncached installs, and unused workflows.
2. **Incremental Hardening:** Extract duplicated setup into a composite action, lock down `permissions`, add `concurrency` and path filters while preserving exact job names required by branch protection rules.

## Owned Files & Environment Contract

- **Owned files:** `.github/actions/*`, `.github/workflows/*.yml`, `.github/dependabot.yml`.
- **Environment contract (GitHub Secrets / Variables):** `TURBO_TOKEN`/`TURBO_TEAM` (optional monorepo remote cache), cloud OIDC role ARN or `VPS_HOST`/`VPS_SSH_KEY`, and scoped Environment secrets per stage.

## Verification & Smoke Tests

```bash
# 1. Lint all GitHub Actions workflows with actionlint
command -v actionlint && actionlint || docker run --rm -v "$PWD:/repo" -w /repo rhysd/actionlint:latest

# 2. Verify no workflow lacks explicit permissions or uses deprecated ::set-output
grep -rn "::set-output" .github/workflows/ && exit 1 || echo "No deprecated workflow commands"
```

## Common Failure Modes & Rollback

- **Failure Mode:** Required PR status check hangs forever as "Expected — Waiting for status to be reported" when a workflow is skipped by `paths:` filter.
  - **Mitigation:** Use a lightweight aggregator job (or `dorny/paths-filter` inside the workflow) so the required check always reports `success` when unaffected.
- **Failure Mode:** `git` affected diff fails with `fatal: ambiguous argument 'origin/main'`.
  - **Mitigation:** Pass `fetch-depth: 0` to `actions/checkout` in affected CI workflows.
- **Rollback:** Revert the workflow commit in Git; for a bad deployment, re-run `deploy.yml` with the previous immutable `sha-<tag>` image digest.
