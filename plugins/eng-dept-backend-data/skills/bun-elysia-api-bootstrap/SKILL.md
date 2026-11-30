---
name: bun-elysia-api-bootstrap
description: "Use when creating or hardening a REST API on Bun with Elysia: TypeBox validation, token check, error shape, health probes, OpenAPI, graceful shutdown."
license: Apache-2.0
metadata:
  department: backend-apis-gateway
  requires: agent-working-agreement engineering-contract software-engineering-architecture-patterns identity-provider-auth-contract
  last-verified: "2026-11-29"
---

# Bun + Elysia API Bootstrap

## Purpose & When to Use

Creates or hardens a domain API on Bun and Elysia from tested files. To route several services use `elysia-api-gateway-bootstrap`; for Node use `nestjs-api-bootstrap`.

## Architecture & Design Pattern Mandate

Before designing or changing code, consult [software-engineering-architecture-patterns](../software-engineering-architecture-patterns/SKILL.md) (architectures, design patterns) and [software-engineering-principles](../software-engineering-principles/SKILL.md), and look for existing code to reuse first.

**Usually fits here:**

- **Modular monolith** (default), one Elysia plugin per domain in `src/modules/<domain>`: one deploy, clear owners.
- **Dependency Injection** at one composition root: `createApp(dependencies)` takes verifier, checks and logger, so tests call `app.handle()` without a port.
- **Parse at the boundary, Data Transfer Object**: one TypeBox schema gives validation, types and OpenAPI (DRY).
- **Chain of Responsibility**: request context, errors, auth and handlers as plugins in order.
- **Health Check, Liveness and Readiness**: one check per required dependency.

**Usually wrong here:** microservices or an event bus at the start (no requirement names them); a Repository that only forwards to the ORM; a second validation library beside TypeBox on routes.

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

`standalone` (default) or `monorepo` (`apps/<name>`). `greenfield` or `brownfield` below.

## Handoff Contract

- **Consumes**: service name, database choice, `AUTH_*` values, `engineering-manifest.json`.
- **Produces**: API on port 3002 with `/api/v1/*`, `/health/live`, `/health/ready`, optional `/api/docs` and `/api/docs/json`, `bun test` suite.
- **Next Recommended Skills**: `postgresql-migrations-orm` or `mongodb-migrations-seeding`, `redis-caching-layer`, `deployable-service-contract`, `opentelemetry-jaeger-tracing`, `elysia-api-gateway-bootstrap`.

## Prerequisites & Latest-Version Check

Tested with Bun 1.3.14, Elysia 1.4.32, `@elysiajs/openapi` 1.4.17, `@sinclair/typebox` 0.34 (Elysia's peer range). Check npm before pinning; keep the peer ranges.

## Inputs to Confirm

Take the stated default or infer it from the project, state the assumption and continue; ask only when no safe default exists.

1. Topology, name, port if 3002 is taken?
2. PostgreSQL, MongoDB or none? Redis required or optional?
3. Issuer, audience, JWKS URL?

## Step-by-Step Procedure

### Greenfield Path

1. Copy [assets](assets/) into the project, and token-verifier.ts with its test (`assets/typescript/`) and auth-contract.ts (`assets/contract/`) of [identity-provider-auth-contract](../identity-provider-auth-contract/SKILL.md) into `src/auth/` (in the test, import from `bun:test` instead of `vitest`). Run `bun install`; commit `bun.lock`.
2. Replace the example `/echo` slice with `src/modules/<domain>/` (routes, service, repository interface), test first.
3. Database and cache: create clients in `src/index.ts`, pass one check per **required** dependency to `createApp`, close them in the signal handler. An optional cache is not a readiness check.
4. Validation facts, measured on 1.4.32:
   - `normalize` decides what happens to unknown fields: `true` (default) drops them, `false` answers 422. It does not control type conversion.
   - `t.Integer()` and `t.Numeric()` turn the string `"1"` into a number in a JSON body; `t.Number()` does not. For a strict integer use `t.Number({ multipleOf: 1 })`.
   - Query and path values are always converted.
5. Rate limiting belongs at the gateway; if this service is public, reuse the gateway's `RateLimiter`.
6. Logs: `src/log.ts` writes the contract line and redacts nothing. If the service logs more than the shipped fields, put the port of `structured-logging-pino-winston` behind the same `log`.
7. `bun src/env.ts --print-keys` feeds `check-env-example.sh` (`env-secrets-management`); list `OTEL_EXPORTER_OTLP_ENDPOINT`, which the SDK reads itself, in `scripts/env-external-keys.txt`. Tracing: `opentelemetry-jaeger-tracing`; `OTEL_EXPORTER_OTLP_ENDPOINT` is a base URL without `/v1/traces`.
8. Image: `deployable-service-contract`. Set `HOST=0.0.0.0` in the container.
9. Add `scripts/verify.d/20-<name>.sh` running `bun install --frozen-lockfile && bun run typecheck && bun test`. `test:unit` writes the JUnit and lcov files that `vitest-jest-unit-integration-testing` gates on; ignore `reports/` and `coverage/`.

### Brownfield Path

1. Baseline, no writes:
   ```bash
   bun --version; jq '{scripts,dependencies}' package.json; rg -n "new Elysia|\.listen\(|onError|derive|JWT_SECRET|as: '(global|scoped)'" src; bun test
   ```
2. Report gaps. Split `app` from `.listen()` first; that makes the rest testable.
3. Add in this order, tests between: request context and errors, health, auth, OpenAPI.
4. **Stop for a yes** before: changing the error body, `normalize: false` on existing routes, changing validation status codes, replacing a shared secret (see `identity-provider-auth-contract`).

Day to day: a new route needs a schema, a 401 test, a 422 test and a happy path.

## Owned Files & Environment Contract

`src/{app,env,errors,index,log}.ts`, `src/plugins/*`, `src/auth/*`, `test/app.test.ts`, `package.json` (missing keys only), `tsconfig.json`. `.env.example` block:
```dotenv
# >>> bun-elysia-api-bootstrap
APP_ENV=local
PORT=3002
HOST=127.0.0.1
CORS_ALLOWED_ORIGINS=http://localhost:3000
AUTH_ISSUER=
AUTH_AUDIENCE=
AUTH_JWKS_URL=
OPENAPI_ENABLED=true
LOG_LEVEL=info
OTEL_SERVICE_NAME=bun-elysia-api
OTEL_EXPORTER_OTLP_ENDPOINT=http://localhost:4318
# <<< bun-elysia-api-bootstrap
```

## Verification & Smoke Tests

```bash
bun install --frozen-lockfile && bun run typecheck && bun test
bun src/index.ts &   # with the variables above set
curl -fsS localhost:3002/health/live && curl -fsS localhost:3002/health/ready
test "$(curl -s -o /dev/null -w '%{http_code}' localhost:3002/api/v1/me)" = 401
curl -s localhost:3002/nope | jq -e '.error | .code and .message and .requestId'
```

## Common Failure Modes & Rollback

- **A plugin's hook does not run on other routes**: hooks are local by default; use `{ as: 'scoped' }` or `{ as: 'global' }` on purpose.
- **Every route is 404 in tests or behind a one-word host on port 80**: Elysia 1.4.32 misreads URLs as short as `http://api/x`. Use `http://localhost/...` in tests and give the service a port or a longer name.
- **Shutdown hangs**: `server.stop(false)` can wait on idle keep-alive connections; keep the time limit.
- **Rollback**: restore the owned paths from the restore point and reinstall from the previous `bun.lock`. No data is touched.
