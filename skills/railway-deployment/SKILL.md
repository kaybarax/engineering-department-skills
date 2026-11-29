---
name: railway-deployment
description: >-
  Deploy services, databases, workers, and full-stack apps to Railway using
  railway.toml config-as-code, Railpack or Dockerfile builds, zero-VPC private
  networking (*.railway.internal), PR preview environments, Railway CLI, and
  GitHub Actions.
---

# Railway Deployment

## Purpose & When to Use

Use this skill when deploying containerized or source-built APIs, gateways, workers, frontends, and managed databases (PostgreSQL, MongoDB, Redis) to **Railway** with reproducible config-as-code (`railway.toml`), private internal networking, automated health checks, and CI-gated GitHub Actions deploys.

## Architecture & Design Pattern Mandate

MANDATORY: Consult [software-engineering-architecture-patterns](../software-engineering-architecture-patterns/SKILL.md) before authoring configs or workflows, and explicitly report to the user **which architecture and design patterns you are applying and why**.

- **Recommended Default Architecture**: **Private-First PaaS Mesh with Public Edge Gateway** — keep databases, caches, and internal microservices strictly on Railway's automatic private network (`*.railway.internal`) and expose only the web app or API gateway on public domains.
- **Recommended Design Patterns**:
  - **Configuration as Code (`railway.toml`)**: Version build engine (`RAILPACK` or `DOCKERFILE`), `healthcheckPath`, restart policy, and start commands in Git instead of manual UI clicks.
  - **Zero-Trust Internal Service Discovery**: Wire inter-service URLs with Railway reference variables (`${{api.RAILWAY_PRIVATE_DOMAIN}}`) rather than public internet URLs.
  - **Ephemeral PR Environments**: Spin up isolated preview environments on PR open (`railway environment new --copy`) and tear them down on PR close.

## Topology & Execution Mode

- **Topology**:
  - **`standalone` (Default)**: Single service repo (`railway.toml` at root, `Dockerfile` or `railpack.json`, `.github/workflows/deploy-railway.yml`).
  - **`monorepo` (Optional)**: Per-service `railway.toml` (`apps/<service>/railway.toml`) with Railway Root Directory / Watch Paths configured per service.
- **Execution Mode**:
  - **`greenfield`**: Create `railway.toml`, optional `Dockerfile` (with Railway cache mounts) or `railpack.json`, `.github/workflows/deploy-railway.yml`, and PR preview workflow.
  - **`brownfield`**: Audit existing Railway services for missing `healthcheckPath`, publicly exposed databases, legacy Nixpacks configs, or unversioned dashboard settings; codify into `railway.toml` incrementally.

## Handoff Contract

- **Consumes**: Service `Dockerfile` or build/start commands, `/health/ready` endpoint, `RAILWAY_TOKEN` (scoped Project Token for deploy, or Workspace Token for PR environments), and internal service references.
- **Produces**: `railway.toml`, `.github/workflows/deploy-railway.yml`, optional `.github/workflows/preview-railway.yml`, and private networking/variable contract.
- **Next Recommended Skills**: `elysia-api-gateway-bootstrap`, `postgresql-migrations-orm`, `redis-caching-layer`, `env-secrets-management`.

## Prerequisites & Latest-Version Check

Before scaffolding, **verify the latest stable versions on the web** (Railway Docs / npm):
- `@railway/cli` latest stable version and CLI commands (`railway up --ci`, `railway environment`)
- **Railpack** (`builder = "RAILPACK"`) current schema (`railpack.json`) vs. `DOCKERFILE` options

## Inputs to Confirm

1. Build engine: **Railpack** (zero-config OCI builder, modern successor to Nixpacks) or custom **Dockerfile** (recommended for strict determinism/monorepos)?
2. Topology: `standalone` (root) or `monorepo` (per-service `apps/<service>/railway.toml`)?
3. Public vs. Private services: which services get public domains vs. `*.railway.internal` private-only DNS?
4. Trigger strategy: Railway native GitHub deploy vs. CI-gated GitHub Actions (`railway up --ci`) + ephemeral PR environments?

## Step-by-Step Procedure

### Greenfield Path

1. **Create `railway.toml`** (Config as Code):
   ```toml
   [build]
   builder = "DOCKERFILE" # or "RAILPACK"
   dockerfilePath = "Dockerfile"

   [deploy]
   startCommand = "pnpm start"
   healthcheckPath = "/health/ready"
   healthcheckTimeout = 30
   restartPolicyType = "ON_FAILURE"
   restartPolicyMaxRetries = 3
   ```
   - Always configure `healthcheckPath` so Railway verifies readiness before cutting traffic over.
2. **Optimize Dockerfile (if using `DOCKERFILE`)**:
   - Declare any needed build-time Railway variables explicitly with `ARG`.
   - Use Railway-supported BuildKit cache mounts (`RUN --mount=type=cache,id=s/<service-id>-pnpm,target=/root/.local/share/pnpm/store ...`).
   - Listen on `::` / `0.0.0.0` and `${PORT}` (Railway private networking uses IPv6 + IPv4).
3. **Wire Private Networking & Reference Variables**:
   - Keep Postgres, MongoDB, Redis, and internal APIs off public domains.
   - Reference internal services via `http://${{api.RAILWAY_PRIVATE_DOMAIN}}:${{api.PORT}}` or `${{Postgres.DATABASE_PRIVATE_URL}}`.
4. **Author `.github/workflows/deploy-railway.yml`**:
   - Run `lint`, `typecheck`, and `test` gates first.
   - Use a **scoped Project Token** (`RAILWAY_PRODUCTION_TOKEN`) with `railway up --service <name> --ci` so CI streams logs and fails cleanly on build error.
   - *(Optional)* Add a `pull_request` workflow using `ghcr.io/railwayapp/cli:latest` and a Workspace Token to create/destroy ephemeral PR environments (`railway environment new pr-${{ github.event.pull_request.number }} --copy <staging-env>`).

### Brownfield Path

1. **Read-only audit**: Inspect existing Railway settings, `Dockerfile`/`nixpacks.toml`, and public/private domain exposure.
2. **Conflict report**: Flag publicly exposed DBs, missing `healthcheckPath`, IPv4-only listeners breaking `*.railway.internal` IPv6 DNS, or broad account tokens used for simple deploys.
3. **Incremental adoption**: Add `railway.toml` with `healthcheckPath`, move internal DB/service calls to `*.railway.internal`, and verify on a staging environment before production.

## Owned Files & Environment Contract

- **Owned Files**: `railway.toml`, optional `railpack.json`, `.github/workflows/deploy-railway.yml`, optional `.github/workflows/preview-railway.yml`.
- **Environment Contract**:
  ```dotenv
  RAILWAY_PRODUCTION_TOKEN=rw_proj_secret  # Scoped Project Token (GitHub Secret)
  PORT=3000                                # Injected by Railway
  DATABASE_URL=${{Postgres.DATABASE_PRIVATE_URL}}
  ```

## Verification & Smoke Tests

```bash
# Validate local build/link against Railway project
railway status
railway up --service "${SERVICE}" --ci --detach

# Smoke-test public health endpoint
curl -fsS "https://${RAILWAY_PUBLIC_DOMAIN}/health/ready"
```

## Common Failure Modes & Rollback

- **Private networking `ECONNREFUSED` on `*.railway.internal`**: Service bound to `127.0.0.1` or IPv4-only (`0.0.0.0`) when the client resolved IPv6 (`::`)—bind server to `::` (dual-stack) or explicitly set `HOST=::`.
- **Traffic routed before DB pool is ready**: Missing `healthcheckPath` in `railway.toml`.
- **Rollback**: Redeploy the previous known-good deployment immediately from the Railway Dashboard (Deployments → Rollback) or via `railway redeploy` / reverting the commit on `main`.
