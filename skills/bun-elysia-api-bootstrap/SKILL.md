---
name: bun-elysia-api-bootstrap
description: >-
  Bootstrap or harden a high-performance Bun + Elysia REST API with Mongoose or
  Drizzle ORM, Redis with in-memory cache fallback, TypeBox schema validation,
  OpenAPI docs, rate limiting, OTEL, and multi-stage Dockerfile.
---

# Bun + Elysia API Bootstrap

## Purpose & When to Use

Use this skill when building a low-latency TypeScript REST API on Bun + Elysia (greenfield) or migrating/hardening an existing Bun/Elysia service (brownfield) with end-to-end TypeBox validation, modular plugins, JWT auth, cache resilience, OpenAPI docs, and production containerization.

## Architecture & Design Pattern Mandate

MANDATORY: Consult [software-engineering-architecture-patterns](../software-engineering-architecture-patterns/SKILL.md) before writing code, and explicitly report to the user **which architecture and design patterns you are applying and why**.

- **Recommended Default Architecture**: **Modular Monolith** (plugin-composed Elysia app with domain modules under `src/modules/<domain>`) or **Hexagonal (Ports & Adapters)** for DB/cache/external I/O.
- **Recommended Design Patterns**:
  - **Plugin / Middleware Pipeline (Chain of Responsibility)**: Composable Elysia plugins (`errors`, `logging`, `cors`, `security`, `rate-limit`, `openapi`, `jwt`).
  - **Strategy + Null-Object / Fallback**: Cache interface backed by Redis when available, transparently falling back to a bounded in-memory LRU/TTL store.
  - **Boundary Schema Validation**: TypeBox (`t.Object(...)`) schemas driving both runtime validation and OpenAPI generation from a single source of truth.
  - **Factory / Service Layer**: Keep route handlers thin; delegate business rules to testable service modules.

## Topology & Execution Mode

- **Topology**:
  - **`standalone` (Default)**: Self-contained Bun repo (`package.json`, `bunfig.toml`, `tsconfig.json`, `Dockerfile`, `.env.example`, `/health/ready`).
  - **`monorepo` (Optional)**: Placed under `apps/<service-name>` (e.g., `apps/api-bun`) when a workspace is detected or requested.
- **Execution Mode**:
  - **`greenfield`**: Scaffold `src/app.ts`, `src/index.ts`, plugins, cache fallback, DB connector, schemas, domain modules, tests, and `Dockerfile`.
  - **`brownfield`**: Inspect existing `package.json`, `src/app.ts`, plugins, and routes read-only. Report missing cross-cutting plugins (error normalization, rate limit, OpenAPI, `/health/ready`) and layer them cleanly without breaking existing endpoints.

## Handoff Contract

- **Consumes**: Service name, port (default `3002`), database choice (`mongoose` or `drizzle` + Postgres/SQLite), Redis URL (optional), and optional `engineering-manifest.json`.
- **Produces**: Runnable Bun + Elysia API exposing `/api/v1/*`, `/api/docs` (OpenAPI spec at `/api/docs/json`), `/health` & `/health/ready`, `Dockerfile`, `.env.example`, and `bun test` suite.
- **Next Recommended Skills**: `elysia-api-gateway-bootstrap`, `openapi-asyncapi-contracts`, `docker-compose-local-infra`, `opentelemetry-jaeger-setup`.

## Prerequisites & Latest-Version Check

Before scaffolding, **verify the latest stable versions on the web** (official Elysia docs / npm / Bun releases) for:
- `bun` runtime (`bun --version`)
- `elysia`, `@elysiajs/cors`, `@elysiajs/jwt`, `@elysiajs/openapi` (or `@elysiajs/swagger`), `@elysiajs/opentelemetry`
- Database layer: `mongoose` OR `drizzle-orm` + `postgres`/`pg` + `drizzle-kit`
- `ioredis` (or Bun native Redis client if stable), `pino` (structured logging)

## Inputs to Confirm

1. Topology: `standalone` (default) or `monorepo` (`apps/<name>`)?
2. Persistence: MongoDB (`mongoose`) or PostgreSQL (`drizzle-orm`)?
3. Cache mode: Redis with in-memory fallback (default) or Redis required?
4. Port & API prefix (defaults: `3002`, `/api/v1`)?

## Step-by-Step Procedure

### Greenfield Path

1. **Initialize Bun project**:
   - Run `bun init -y` (standalone) or create `apps/<service-name>/package.json` (monorepo).
   - Install `elysia`, `@elysiajs/cors`, `@elysiajs/jwt`, `@elysiajs/openapi`, DB driver, and `ioredis`.
2. **Compose plugin pipeline in `src/app.ts`** (separated from `src/index.ts` so tests can invoke `app.handle(new Request(...))` without binding a port):
   - `plugins/errors.ts`: Typed `AppError` hierarchy (`UnauthorizedError`, `NotFoundError`, `ValidationError`) mapped to a consistent JSON error envelope `{ error: { code, message, requestId } }`.
   - `plugins/logging.ts`: Structured JSON request/response logs with latency and `x-request-id`.
   - `plugins/cors.ts` & `plugins/security.ts`: Strict CORS allowlist + security headers (`X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`).
   - `plugins/rate-limit.ts`: Sliding-window rate limiter backed by Redis (falling back to in-memory map).
   - `plugins/openapi.ts`: Mount OpenAPI docs at `/api/docs` (excluding doc routes from schema).
   - `plugins/jwt.ts`: Verify Bearer JWT and attach `user` context; enforce via `.onBeforeHandle()` on protected route groups.
3. **Add resilience layers**:
   - `src/config/env.ts`: Validate env vars at startup using TypeBox `Value.Check` / `Value.Decode` and fail fast.
   - `src/cache/`: `CacheProvider` interface with `RedisCache` + `MemoryCache` fallback when `REDIS_URL` is unset or unreachable.
   - `src/db/`: Connection bootstrap with graceful disconnect on `SIGTERM`/`SIGINT`.
   - `src/utils/sanitizer.ts`: Input trimming/HTML stripping hook via `.onTransform()` where appropriate.
4. **Add modules & health routes**:
   - `src/modules/health/`: `GET /health` (liveness) and `GET /health/ready` (DB + cache status).
   - `src/modules/auth/` & `src/modules/<domain>/`: Controller + Service + TypeBox schemas (`src/schemas/`).
5. **Wire `src/index.ts` & `Dockerfile`**:
   - `src/index.ts`: Connect DB/cache, call `app.listen(env.PORT)`, register `SIGTERM`/`SIGINT` graceful shutdown.
   - `Dockerfile`: Multi-stage `oven/bun:<latest>-alpine` (or `debian-slim`), install frozen lockfile (`bun install --frozen-lockfile --production`), non-root `bun` user, `HEALTHCHECK` hitting `/health/ready`.

### Brownfield Path

1. **Read-only audit**: Inspect `src/app.ts`, `src/index.ts`, `package.json`, existing plugins, and tests.
2. **Conflict report**: Note missing plugins (e.g., error normalizer, rate limiting, OpenAPI, cache fallback, graceful shutdown) and confirm changes.
3. **Additive adoption**:
   - Extract `app` from `index.ts` if tightly coupled to `.listen()` so `app.handle()` unit tests work.
   - Register missing plugins in safe order (`errors` -> `logging` -> `cors` -> `security` -> `rate-limit` -> `openapi` -> `jwt`) without altering existing route contracts.
   - Run `bun test` to verify zero regressions.

## Owned Files & Environment Contract

- **Owned Files**: `src/app.ts`, `src/index.ts`, `src/config/*`, `src/db/*`, `src/cache/*`, `src/plugins/*`, `src/schemas/*`, `src/modules/*`, `src/telemetry/*`, `Dockerfile`, `.env.example`.
- **Environment Contract (`.env.example`)**:
  ```dotenv
  NODE_ENV=development
  PORT=3002
  CORS_ORIGIN=http://localhost:3000
  DATABASE_URL=mongodb://localhost:27017/app
  REDIS_URL=redis://localhost:6379
  CACHE_FALLBACK_MEMORY=true
  JWT_SECRET=change-me-in-production
  RATE_LIMIT_MAX=100
  RATE_LIMIT_WINDOW_MS=60000
  OTEL_SERVICE_NAME=bun-elysia-api
  OTEL_EXPORTER_OTLP_ENDPOINT=http://localhost:4318/v1/traces
  ```

## Verification & Smoke Tests

```bash
bun install
bun run typecheck
bun test
# Start server and test endpoints
curl -fsS http://localhost:3002/health
curl -fsS http://localhost:3002/health/ready
curl -fsS http://localhost:3002/api/docs/json | head -c 200
docker build -t bun-elysia-api:local .
```

## Common Failure Modes & Rollback

- **Elysia plugin scoping surprises**: Context derived in a plugin is local by default; use `{ as: 'scoped' }` or `{ as: 'global' }` intentionally for `errors`, `jwt`, and `request-id` plugins.
- **Redis down crashes startup**: Ensure Redis client uses `lazyConnect: true` / `maxRetriesPerRequest` and delegates to `MemoryCache` when `CACHE_FALLBACK_MEMORY=true`.
- **TypeBox strict coercion**: Set `normalize: false` or explicit `t.Numeric()` on query/path params when strict payload validation is required.
- **Rollback**: Revert modified plugin/route files via git; cache fallback and health endpoints are purely additive and safe to remove.
