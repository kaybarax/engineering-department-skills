---
name: elysia-api-gateway-bootstrap
description: >-
  Bootstrap or harden a Bun + Elysia API Gateway routing middleware connecting
  web/mobile frontends to downstream backends with /api/v1/* proxying, auth
  boundary, rate limiting, request IDs, retries/timeouts, canary/fallback,
  OpenAPI, and /health/ready.
---

# Elysia API Gateway Bootstrap

## Purpose & When to Use

Use this skill when standing up a unified API Gateway / edge routing layer in Bun + Elysia to decouple frontend apps (Next.js, React Native, Angular, Flutter) from backend services, enforce cross-cutting security/rate-limiting/observability, or orchestrate zero-downtime Strangler Fig migrations (e.g., canary routing between NestJS and Bun/Go/Python backends).

## Architecture & Design Pattern Mandate

MANDATORY: Consult [software-engineering-architecture-patterns](../software-engineering-architecture-patterns/SKILL.md) before writing code, and explicitly report to the user **which architecture and design patterns you are applying and why**.

- **Recommended Default Architecture**: **API Gateway / BFF** combined with **Strangler Fig** for incremental backend routing and migrations. The gateway owns edge routing, auth verification, rate limits, and telemetry — **never domain database tables**.
- **Recommended Design Patterns**:
  - **Chain of Responsibility (Middleware Pipeline)**: Ordered Elysia plugins (`errorNormalizer` -> `requestId` -> `structuredLogging` -> `corsPolicy` -> `securityHeaders` -> `bodyLimit` -> `rateLimit` -> `authBoundary`).
  - **Reverse Proxy / Facade**: Unified `/api/v1/*` surface hiding upstream service topologies and ports.
  - **Strategy / Canary Router**: Route resolution by path prefix, header override, or deterministic percentage weight with automatic fallback to primary upstream.
  - **Circuit Breaker, Timeout & Retry with Backoff**: Protect the edge from slow or failing upstreams (retry idempotent methods `GET`/`HEAD`/`OPTIONS` only).

## Topology & Execution Mode

- **Topology**:
  - **`standalone` (Default)**: Independent Bun gateway repo (`package.json`, `Dockerfile`, `.env.example`, `/health/ready`) configured via upstream URL env vars so it can sit in front of any heterogeneous microservices.
  - **`monorepo` (Optional)**: Placed under `apps/api-gateway` when a workspace is detected or requested.
- **Execution Mode**:
  - **`greenfield`**: Scaffold plugin pipeline, routing config, resilient proxy client, canary/fallback logic, OpenAPI docs, tests, and `Dockerfile`.
  - **`brownfield`**: Inspect existing gateway/proxy routes, plugins, and upstream configs read-only. Report missing safeguards (e.g., missing request ID propagation, body size limits, retry safety, or readiness aggregation) and layer them non-destructively.

## Handoff Contract

- **Consumes**: Upstream backend base URLs (e.g., `PRIMARY_API_URL`, optional `CANARY_API_URL`), gateway port (default `4000`), CORS origins, JWT verification config (JWKS/secret), and optional `engineering-manifest.json`.
- **Produces**: Runnable Bun + Elysia API Gateway exposing `/api/v1/*`, `/api/docs`, `/health`, `/health/ready`, `Dockerfile`, `.env.example`, and proxy/routing unit tests.
- **Next Recommended Skills**: `gateway-graphql-mobile-bff`, `realtime-websockets-sse`, `openapi-asyncapi-contracts`, `docker-compose-local-infra`.

## Prerequisites & Latest-Version Check

Before scaffolding, **verify the latest stable versions on the web** (official Elysia docs / npm / Bun releases) for:
- `bun` runtime (`bun --version`)
- `elysia`, `@elysiajs/cors`, `@elysiajs/openapi`, `@elysiajs/jwt` (or `jose` for JWKS verification)
- `ioredis` (optional distributed rate-limit store with in-memory fallback)
- `@opentelemetry/api` / `@elysiajs/opentelemetry` (traceparent header propagation)

## Inputs to Confirm

1. Topology: `standalone` (default) or `monorepo` (`apps/api-gateway`)?
2. Upstream services & routing mode: single upstream, multi-service prefix routing, or canary/Strangler Fig split?
3. Auth boundary: verify JWT at the gateway and forward verified claims (`x-user-id`, `x-user-roles`), or pass-through `Authorization` header?
4. Gateway port and allowed CORS origins (default port `4000`)?

## Step-by-Step Procedure

### Greenfield Path

1. **Initialize Bun project** and install `elysia`, `@elysiajs/cors`, `@elysiajs/openapi`, and `jose` (if verifying JWT/JWKS).
2. **Build ordered plugin pipeline in `src/app.ts`**:
   - `plugins/errors.ts`: Normalize all gateway & upstream errors (502 Bad Gateway, 504 Gateway Timeout, 429 Too Many Requests) into `{ error: { code, message, requestId } }`.
   - `plugins/request-id.ts`: Preserve incoming `x-request-id` or generate UUIDv7/v4; echo in response headers and forward upstream.
   - `plugins/logging.ts`: Emit structured JSON logs (`requestId`, `method`, `path`, `upstream`, `status`, `durationMs`).
   - `plugins/cors.ts`, `plugins/security.ts`, `plugins/body-limit.ts`: Enforce strict CORS allowlist, security headers, and max payload size (e.g., 1 MB).
   - `plugins/rate-limit.ts`: Per-IP / per-subject rate limit with `Retry-After` and `X-RateLimit-*` headers (Redis or in-memory fallback).
   - `plugins/openapi.ts`: Mount gateway docs at `/api/docs` (excluding `/api/docs` and `/api/docs/json`).
3. **Implement routing & resilient proxy (`src/routing/`, `src/proxy/`)**:
   - `routing/router.ts`: Map `/api/v1/<prefix>` to upstream targets; support canary weight (`CANARY_WEIGHT=0..100`) and header override (`x-canary: true`) with fallback to primary on 5xx/network error when enabled.
   - `proxy/http-client.ts`: Use `fetch` with `AbortSignal.timeout(UPSTREAM_TIMEOUT_MS)`, strip hop-by-hop headers (`connection`, `keep-alive`, `transfer-encoding`, `host`), forward `x-request-id`, `x-forwarded-for`, `traceparent`, and retry **only** idempotent requests (`GET`, `HEAD`, `OPTIONS`) on network/502/503/504 with exponential backoff + jitter.
4. **Implement health & readiness (`src/routes/index.route.ts`)**:
   - `GET /health`: Fast liveness response (`{ status: 'ok', service: 'api-gateway' }`).
   - `GET /health/ready`: Probe required upstream `/health/ready` endpoints with short timeout (e.g., 2s) and report per-upstream status.
5. **Add `Dockerfile` & tests**:
   - Multi-stage `oven/bun:<latest>-alpine` image with non-root user and `HEALTHCHECK` hitting `/health`.
   - Unit tests (`bun test`) using `app.handle()` + mocked upstream `fetch` covering proxy forwarding, timeout -> 504, retry on GET, no retry on POST, rate limiting, and canary fallback.

### Brownfield Path

1. **Read-only audit**: Inspect existing gateway routes, proxy implementation, header forwarding, timeouts, and error handling.
2. **Conflict report**: Identify unsafe retries (e.g., retrying `POST`), missing timeouts, leaked hop-by-hop headers, or missing `x-request-id` / `traceparent` propagation.
3. **Incremental hardening**: Add missing plugins and timeout/fallback guards behind env flags (`CANARY_ENABLED=false` by default) and verify existing proxy tests pass.

## Owned Files & Environment Contract

- **Owned Files**: `src/app.ts`, `src/index.ts`, `src/config/*`, `src/errors.ts`, `src/plugins/*`, `src/routing/*`, `src/proxy/*`, `src/routes/*`, `src/observability/*`, `Dockerfile`, `.env.example`.
- **Environment Contract (`.env.example`)**:
  ```dotenv
  NODE_ENV=development
  PORT=4000
  CORS_ORIGIN=http://localhost:3000
  PRIMARY_API_URL=http://localhost:3001
  CANARY_API_URL=http://localhost:3002
  CANARY_WEIGHT=0
  CANARY_FALLBACK_ENABLED=true
  UPSTREAM_TIMEOUT_MS=5000
  UPSTREAM_RETRIES=2
  MAX_BODY_BYTES=1048576
  RATE_LIMIT_MAX=120
  RATE_LIMIT_WINDOW_MS=60000
  ```

## Verification & Smoke Tests

```bash
bun install
bun run typecheck
bun test
# Verify gateway health, docs, and proxied route
curl -fsS http://localhost:4000/health
curl -fsS http://localhost:4000/health/ready
curl -fsS -I http://localhost:4000/api/v1/ | grep -i x-request-id
docker build -t api-gateway:local .
```

## Common Failure Modes & Rollback

- **Duplicate writes on retry**: Never retry `POST`/`PATCH`/`DELETE` unless an explicit idempotency key contract exists; restrict automatic retries to `GET`/`HEAD`/`OPTIONS`.
- **Stripped `Set-Cookie` or compressed body corruption**: Forward `Set-Cookie` headers without collapsing and avoid double-decompressing upstream responses.
- **Canary instability**: Set `CANARY_WEIGHT=0` via env/config to instantaneously route 100% traffic back to `PRIMARY_API_URL` without redeploying code.
- **Rollback**: Revert gateway plugin/routing changes via git or route traffic directly to the primary upstream URL.
