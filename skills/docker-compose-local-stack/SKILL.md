---
name: docker-compose-local-stack
description: >-
  Provision a modular local development and integration-test Docker Compose
  stack with databases (MongoDB, PostgreSQL), Redis, OpenTelemetry Collector,
  Jaeger, MailHog, and optional local blockchain node with health checks and
  profiles.
---

# Docker Compose Local Stack

## Purpose & When to Use

Use this skill when setting up or standardizing a reproducible local development and CI integration-test environment using Docker Compose. It provides opt-in Compose profiles for stateful backing services (MongoDB, PostgreSQL, Redis), observability (OpenTelemetry Collector + Jaeger), email testing (MailHog), and optional local EVM/blockchain nodes without polluting host machines.

## Architecture & Design Pattern Mandate

MANDATORY: Consult [software-engineering-architecture-patterns](../software-engineering-architecture-patterns/SKILL.md) before writing infrastructure files, and explicitly report to the user **which architecture and design patterns you are applying and why**.

- **Recommended Default Architecture**: **Backing-Service Isolation & Layered Local Stack** — keep stateful infrastructure on a dedicated bridge network with explicit health gates (`service_healthy`), cleanly decoupled from application runtimes so services can run either on the host or inside containers.
- **Recommended Design Patterns**:
  - **Compose Profiles (Strategy / Feature Toggle)**: Group optional services (`db-mongo`, `db-postgres`, `cache`, `observability`, `mail`, `blockchain`, `apps`) so developers boot only what they need.
  - **Health-Gated Dependency Graph**: Use native `healthcheck` directives + `depends_on: { condition: service_healthy }` to eliminate race conditions at startup.
  - **Externalized Configuration (12-Factor)**: Drive ports, credentials, and image tags from `.env` / `.env.local.example` with safe local defaults.
  - **Telemetry Gateway / Collector Proxy**: Route OTLP (`4317`/`4318`) through the OpenTelemetry Collector rather than exposing conflicting Jaeger OTLP ports directly on the host.

## Topology & Execution Mode

- **Topology**:
  - **`standalone` (Default)**: Root `docker-compose.yml` (or `docker-compose.dev.yml`) backing a single independent service, with host-exposed ports for local `dev` commands and isolated named volumes.
  - **`monorepo` (Optional)**: Root `docker-compose.dev.yml` shared across `apps/*` with optional containerized dev targets mounting workspace directories and anonymous `/app/node_modules` volumes.
- **Execution Mode**:
  - **`greenfield`**: Create `docker-compose.dev.yml`, `otel-collector-config.yaml`, init scripts (`db/init-mongo.js` or `db/init.sql`), `.env.example`, and helper scripts.
  - **`brownfield`**: Run a read-only audit of existing `docker-compose*.yml`, `.env*`, and port bindings. Report port conflicts, deprecated `version:` fields, or missing healthchecks; extend additively using `docker-compose.override.yml` or Compose `profiles` without breaking existing workflows.

## Handoff Contract

- **Consumes**: Required backing services (`mongodb`, `postgres`, `redis`, `otel`, `mailhog`, `hardhat/anvil`), host port overrides, and optional `engineering-manifest.json`.
- **Produces**: `docker-compose.dev.yml`, `otel-collector-config.yaml`, database init hooks, `.env.example` connection URIs, and lifecycle commands (`up`, `down`, `reset`).
- **Next Recommended Skills**: `nginx-reverse-proxy`, `opentelemetry-jaeger-setup`, `mongodb-migrations-seeding`, `postgresql-migrations-orm`, `redis-caching-layer`.

## Prerequisites & Latest-Version Check

Before writing Compose manifests, **verify the latest stable image tags and CLI syntax on the web** (Docker Hub / official release pages) for:
- Docker Engine & Compose v2 (`docker compose version` — note Compose Spec deprecates top-level `version:`)
- `mongo` (e.g., `mongo:7` or `8`), `postgres` (e.g., `postgres:16-alpine` or `17-alpine`), `redis` (`redis:7-alpine`)
- `jaegertracing/all-in-one` (or Jaeger v2), `otel/opentelemetry-collector-contrib`
- `mailhog/mailhog` (or `axllent/mailpit` as modern actively maintained alternative)

## Inputs to Confirm

1. Topology: `standalone` (default) or `monorepo`?
2. Which backing services are needed: MongoDB, PostgreSQL, Redis, OTEL + Jaeger, MailHog/Mailpit, local blockchain node?
3. Will application services run on the host (recommended for fast HMR) or inside Docker containers?
4. Any custom host port offsets to avoid collisions with other local projects?

## Step-by-Step Procedure

### Greenfield Path

1. **Create network and named volumes**:
   - Define a dedicated bridge network (`app-network`) with an explicit name so sibling services can attach if needed.
   - Define named volumes (`mongodb_data`, `postgres_data`, `redis_data`) for persistence across restarts.
2. **Author core backing services in `docker-compose.dev.yml`**:
   - **MongoDB** (profile `mongo`): `mongo:<latest-lts>`, root creds via env, bind mount `./db/init-mongo.js:/docker-entrypoint-initdb.d/init-mongo.js:ro`, healthcheck `mongosh --eval "db.adminCommand('ping')"`.
   - **PostgreSQL** (profile `postgres`): `postgres:<latest-lts>-alpine`, creds via env, healthcheck `pg_isready -U ${POSTGRES_USER:-postgres}`.
   - **Redis** (profile `redis`): `redis:<latest>-alpine`, healthcheck `redis-cli ping`.
3. **Add Observability & Dev Utilities**:
   - **Jaeger** (profile `observability`): Expose UI `16686`, internal collector `14250`. Do **not** expose `4317`/`4318` on host when paired with OTEL Collector to prevent port collisions.
   - **OTEL Collector** (profile `observability`): Mount `./otel-collector-config.yaml:ro`, expose OTLP gRPC `4317`, OTLP HTTP `4318`, and Prometheus metrics `8888`/`8889`; forward traces to `jaeger:4317` (or `14250`).
   - **MailHog / Mailpit** (profile `mail`): Expose SMTP `1025` and Web UI `8025`.
   - **Local Chain Node** (profile `blockchain`, optional): Hardhat (`8545`) or Foundry Anvil (`8545`) with deterministic accounts.
4. **Create `otel-collector-config.yaml`**:
   - Configure `receivers.otlp` (gRPC + HTTP), `processors.batch`, and `exporters.otlp` pointing to Jaeger + `debug` exporter for local inspection.
5. **Add `.env.example` and convenience scripts**:
   - Document all connection strings (`DATABASE_URL`, `MONGODB_URI`, `REDIS_URL`, `OTEL_EXPORTER_OTLP_ENDPOINT`, `SMTP_HOST`, `SMTP_PORT`).
   - Add `infra:up`, `infra:down`, and `infra:reset` scripts (using `docker compose --profile ... up -d`).

### Brownfield Path

1. **Read-only audit**: Inspect existing `docker-compose*.yml`, `.env*`, and running containers (`docker ps`).
2. **Conflict report**: List colliding host ports (e.g., `5432`, `27017`, `6379`, `4317`), missing healthchecks, or unpinned `:latest` database tags. Confirm resolution before editing.
3. **Non-destructive integration**:
   - Prefer adding missing services into a dedicated `docker-compose.infra.yml` or Compose `include:` / `profiles:` block so existing `docker compose up` behavior remains unchanged.
   - Verify existing local dev and test scripts still pass against the updated stack.

## Owned Files & Environment Contract

- **Owned Files**: `docker-compose.dev.yml` (or `docker-compose.infra.yml`), `otel-collector-config.yaml`, `db/init-mongo.js` / `db/init.sql`, `.env.example`.
- **Environment Contract (`.env.example`)**:
  ```dotenv
  MONGO_ROOT_USER=admin
  MONGO_ROOT_PASSWORD=password
  MONGO_DB=app_dev
  MONGODB_URI=mongodb://admin:password@localhost:27017/app_dev?authSource=admin
  POSTGRES_USER=postgres
  POSTGRES_PASSWORD=postgres
  POSTGRES_DB=app_dev
  DATABASE_URL=postgresql://postgres:postgres@localhost:5432/app_dev
  REDIS_URL=redis://localhost:6379
  OTEL_EXPORTER_OTLP_ENDPOINT=http://localhost:4318
  SMTP_HOST=localhost
  SMTP_PORT=1025
  ```

## Verification & Smoke Tests

```bash
# Validate Compose syntax and resolved config
docker compose -f docker-compose.dev.yml config --quiet

# Boot backing services and wait for healthy state
docker compose -f docker-compose.dev.yml --profile mongo --profile redis --profile observability up -d --wait
docker compose -f docker-compose.dev.yml ps

# Smoke-test endpoints
curl -fsS http://localhost:16686 >/dev/null && echo "Jaeger UI OK"
curl -fsS http://localhost:8025 >/dev/null && echo "Mail UI OK" # if mail profile enabled
```

## Common Failure Modes & Rollback

- **Port `4317`/`4318` already allocated**: Jaeger and OTEL Collector both claim OTLP ports; bind host `4317`/`4318` only on `otel-collector` and route internally to Jaeger.
- **Database auth fails after changing credentials**: Named volumes retain initial credentials; reset with `docker compose -f docker-compose.dev.yml down -v` (confirm before destroying local data).
- **Container OOM or slow bind mounts on macOS**: Keep app processes on host and containerize only backing services, or exclude `node_modules` via anonymous volumes.
- **Rollback**: Stop and remove containers (`docker compose -f docker-compose.dev.yml down`), then restore previous Compose file from git.
