---
name: polyrepo-service-orchestration
description: >-
  Orchestrate independent standalone service repositories into a cohesive local
  dev environment, hardened self-hosted VPS (DigitalOcean/Hetzner/bare-metal),
  or multi-service cloud stack with private networking, TLS edge, and env
  contracts.
---

# Polyrepo Service Orchestration

## Purpose & When to Use

Use this skill when you have **independent, standalone service repositories** (e.g., `api-gateway`, `identity-service`, `core-api`, `worker`, `web-app`) and need to assemble them into a reproducible, secure multi-service deployment—either locally via Docker Compose or on a self-hosted VPS / multi-service cloud—without forcing everything into a monorepo.

## Architecture & Design Pattern Mandate

> **Mandatory Companion:** Read and apply [`software-engineering-architecture-patterns`](../software-engineering-architecture-patterns/SKILL.md). Before creating orchestration manifests, **explicitly state to the user which architecture and design pattern(s) you are applying and why**, including key trade-offs.

- **Default Architecture:** **Decoupled Polyrepo Microservices** behind a single **TLS Edge / Reverse Proxy** on an isolated private network.
- **Primary Design Patterns:**
  - **API Gateway / Edge Proxy** — single public ingress (`80/443`) terminating TLS (Caddy or Traefik) and forwarding only approved routes to private internal services.
  - **Externalized Configuration (12-Factor)** — strict `.env.example` contracts + secret injection per environment; immutable container images promoted across dev/staging/prod.
  - **Health Check & Readiness Gate** — standardized `/health/live` and `/health/ready` probes gating traffic and rolling restarts.
  - **Sidecar / Shared Telemetry Pipeline** — centralized OTel Collector and log aggregation across independent containers.

## Topology & Execution Mode

- **Topology:**
  - **Standalone Polyrepo (default):** A dedicated `platform-deploy` (or `infra-compose`) repository pins immutable container image digests/tags from each independent service repo and orchestrates networking, TLS, stateful backing services, and backups.
  - **Monorepo (optional):** Same Compose/TLS/network contract placed at the workspace root (`deploy/compose/`), referencing local build contexts in dev and registry images in prod.
- **Execution Mode:**
  - **Greenfield:** Scaffolds `compose.base.yml`, `compose.dev.yml`, `compose.prod.yml`, `Caddyfile` (or Traefik config), `.env.example`, firewall/hardening checklist, and deploy/rollback scripts.
  - **Brownfield:** Audits existing `docker-compose*.yml`, NGINX/Caddy configs, exposed ports, and env files; flags public DB/internal port leaks and migrates services onto a private network incrementally.

## Handoff Contract

- **Consumes:** Service `Dockerfile`s or published OCI image references, per-service `.env.example` contracts, port/health mappings (from `engineering-manifest.json` or `docs/service-catalog.yaml`).
- **Produces:**
  - `compose.base.yml`, `compose.dev.yml`, `compose.prod.yml`
  - `edge/Caddyfile` (or `edge/traefik.yml`) for automatic TLS & security headers
  - `.env.example` (aggregated deployment contract)
  - `scripts/deploy.sh` and `scripts/smoke-test.sh`
- **Next Recommended Skills:** `docker-containerization`, `vps-cloud-hardening`, `ci-github-actions-pipeline`, `observability-otel-prometheus`, `engineering-docs-adr-runbooks`.

## Prerequisites & Latest-Version Check

- Docker Engine + Docker Compose v2 (`docker compose version`).
- Container registry access (GHCR, Docker Hub, ECR, DOCR) for immutable image pulls.
- Before pinning base images (`caddy`, `traefik`, `mongo`, `postgres`, `redis`, `otel/opentelemetry-collector-contrib`), **check latest stable tags** via web search or Docker Hub/GHCR.

## Inputs to Confirm

1. **Services to orchestrate:** Names, image repos (or local paths), internal ports, and health endpoints.
2. **Edge TLS proxy:** Caddy (default—zero-config Let's Encrypt) or Traefik?
3. **Backing datastores:** Managed cloud DB/Redis (recommended for prod) or containerized on-host with encrypted off-host backups?
4. **Target host(s):** Single hardened VPS (DigitalOcean/Hetzner/Ubuntu) or multi-host private VPC?

## Step-by-Step Procedure

### Path A: Greenfield

1. **Define Network & Port Isolation (`compose.base.yml`):**
   - Create two networks: `edge_net` (proxy ↔ gateway/web) and `internal_net` (`internal: true` for gateway ↔ APIs ↔ workers ↔ datastores).
   - **Never** publish database, Redis, or internal API ports to `0.0.0.0` in production; bind only `80:80` and `443:443` on the TLS edge.
2. **Standardize Service Contracts:**
   - Every service container MUST define: `image: ${REGISTRY}/<svc>:${TAG}`, `restart: unless-stopped`, `healthcheck` hitting `/health/ready`, `deploy.resources.limits` (CPU/RAM), structured JSON logging with `max-size`/`max-file` rotation, and `env_file`.
3. **Configure Automatic TLS Edge (`edge/Caddyfile`):**
   - Route public domains (`app.example.com`, `api.example.com`) to internal container names (`web:3000`, `gateway:4000`).
   - Add strict security headers (`Strict-Transport-Security`, `X-Content-Type-Options`, `Referrer-Policy`) and request ID propagation.
4. **Create Environment Overlays:**
   - `compose.dev.yml`: mounts local sibling repos or dev targets, binds local debug ports on `127.0.0.1` only.
   - `compose.prod.yml`: pins immutable tags/digests, enforces `read_only: true` where possible, sets `no-new-privileges: true`.
5. **Add One-Shot Migration & Deploy Script (`scripts/deploy.sh`):**
   - Pull target images → record current image tags for rollback → run DB migration container as one-shot job (`docker compose run --rm migrator`) → `docker compose up -d --remove-orphans` → run `scripts/smoke-test.sh` against `/health/ready` → auto-rollback on failure.

### Path B: Brownfield

1. **Read-Only Audit:** Inspect existing Compose files, reverse proxy configs, open ports (`ss -tulpn`), and `.env` files. Report exposed internal/DB ports, missing healthchecks, `latest` mutable tags, and missing resource limits.
2. **Non-Destructive Hardening:** Introduce `internal_net`, move internal services off host port bindings behind the TLS edge, pin explicit image tags, and validate with `docker compose config` before applying.

## Owned Files & Environment Contract

- **Owned files:** `compose.base.yml`, `compose.dev.yml`, `compose.prod.yml`, `edge/Caddyfile`, `.env.example`, `scripts/deploy.sh`, `scripts/smoke-test.sh`.
- **Environment contract (`.env.example`):**
  - `APP_DOMAIN`, `API_DOMAIN`, `ACME_EMAIL`
  - `IMAGE_REGISTRY`, `<SERVICE>_IMAGE_TAG`
  - Per-service secret references injected via host secret store or CI/CD (never committed).

## Verification & Smoke Tests

```bash
# Validate merged Compose config without starting containers
docker compose -f compose.base.yml -f compose.prod.yml config --quiet

# Verify Caddyfile syntax
docker run --rm -v "$PWD/edge/Caddyfile:/etc/caddy/Caddyfile:ro" caddy:2-alpine caddy validate --config /etc/caddy/Caddyfile

# Post-deploy health smoke check
curl -fsS "https://${API_DOMAIN}/health/ready"
```

## Common Failure Modes & Rollback

- **Failure Mode:** Database or internal API accidentally exposed on public IP due to `ports: ["5432:5432"]`.
  - **Mitigation:** Remove `ports` in `compose.prod.yml` (use `expose` only) and enforce host firewall (`ufw` allowing only `22` from allowlist + `80`/`443`).
- **Failure Mode:** Migration fails or new image fails readiness probe during deploy.
  - **Rollback:** Re-export previous `<SERVICE>_IMAGE_TAG` values from `.deploy-history` and run `docker compose -f compose.base.yml -f compose.prod.yml up -d`.
