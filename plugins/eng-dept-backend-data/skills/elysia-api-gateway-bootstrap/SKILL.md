---
name: elysia-api-gateway-bootstrap
description: "Use when putting one API gateway in front of several backends: /api/v1 proxying, token check, session cookies, rate limits, timeouts, canary or strangler routing, on Bun and Elysia."
license: Apache-2.0
metadata:
  department: backend-apis-gateway
  requires: agent-working-agreement engineering-contract software-engineering-architecture-patterns identity-provider-auth-contract
  last-verified: "2026-11-29"
---

# Elysia API Gateway Bootstrap

## Purpose & When to Use

Ships a tested reverse proxy: identity boundary, limits, timeouts, safe retries, canary. For TLS and ports 80/443 use the host's edge (`nginx-reverse-proxy` or the platform). For GraphQL aggregation use `gateway-graphql-mobile-bff`. With one backend and no canary you may not need a gateway; say so.

## Architecture & Design Pattern Mandate

Before designing or changing code, consult [software-engineering-architecture-patterns](../software-engineering-architecture-patterns/SKILL.md) (architectures, design patterns) and [software-engineering-principles](../software-engineering-principles/SKILL.md), and look for existing code to reuse first.

**Usually fits here:**

- **Gateway** and reverse **Proxy**, plus **Strangler** for moving a backend. The gateway owns no domain data.
- **Dependency Injection with ports**: `TokenVerifier`, `RateLimiter` and `fetch` are passed to `createApp`, so each can be swapped (**Strategy**).
- **Timeout, Retry with backoff and jitter, Rate Limiting** at this one layer, so calls are not retried twice.
- **Two rules that must not be relaxed** (both are tested): 1. Identity and forwarding headers from clients are always removed; only verified values are set. 2. Only `GET`, `HEAD` and `OPTIONS` are ever sent twice, whether by retry or by canary fallback. A failed write is reported to the client.

**Usually wrong here:** domain rules or tables in the gateway (it becomes a distributed monolith); a gateway for one client and one backend; replacing the backends' own token check (defence in depth).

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

`standalone` (default) or `monorepo` (`apps/api-gateway`). `greenfield` or `brownfield` below.

## Handoff Contract

- **Consumes**: backend URLs, public paths, allowed origins, `AUTH_*` values, `engineering-manifest.json`.
- **Produces**: gateway on port 4000 with `/api/v1/*`, `/health/live`, `/health/ready`, tests.
- **Next Recommended Skills**: `gateway-graphql-mobile-bff`, `realtime-websockets-sse`, `openapi-asyncapi-contracts`, `redis-caching-layer`, `deployable-service-contract`.

## Prerequisites & Latest-Version Check

Tested with Bun 1.3.14, Elysia 1.4.32, `@elysiajs/cors` 1.4.3, `jose` 6.2.18. Check npm before pinning.

## Inputs to Confirm

Take the stated default or infer it from the project, state the assumption and continue; ask only when no safe default exists.

1. Backends and prefixes?
2. Paths reachable without a token? (Default: only login, callback, refresh and logout.)
3. Browser clients: does the auth module run in this process or as a service behind it?
4. How many proxies sit in front (the backend-for-frontend counts as one)? Too many lets clients forge their address; too few makes them share one limit.
5. Canary wanted, and is the canary backend safe for writes (same database, same side effects)?

## Step-by-Step Procedure

### Greenfield Path

1. Copy [assets](assets/) into the project, and token-verifier.ts with its test (`assets/typescript/`) and auth-contract.ts (`assets/contract/`) of [identity-provider-auth-contract](../identity-provider-auth-contract/SKILL.md) into `src/auth/` (in the test, import from `bun:test`). `bun install`, commit `bun.lock`, `bun test`.
2. Configure by environment only:
   - `PRIMARY_API_URL`: everything under `/api/v1`. `GATEWAY_ROUTES=/api/v1/users=http://users:3001,...`: longest prefix wins.
   - `GATEWAY_PUBLIC_PATHS=/api/v1/webhooks/*`: exact path or trailing `/*`. Webhooks are `/api/v1/webhooks/<provider>` everywhere; route them with `GATEWAY_ROUTES=/api/v1/webhooks/stripe=http://billing:3014`, which forwards the path unchanged.
   - Auth: the four exact paths of `identity-provider-auth-contract` are always public; a pattern that would open `/api/v1/auth/me` stops the start. Run the auth module here (`authHandler`) or route `/api/v1/auth` to it. Auth requests are never sent twice.
   - `AUTH_COOKIE_NAME` (default `access_token`): the cookie becomes a Bearer header upstream. A write that carries any cookie and no Bearer header needs a listed `Origin`, or `Sec-Fetch-Site: same-origin` when there is no `Origin`, on public paths too.
   - Rate limit: per subject after verification, so users behind one backend-for-frontend do not share it; anonymous and failed requests per address. `TRUSTED_PROXY_HOPS=1` when every request comes through one proxy (edge or backend-for-frontend); the gateway must then not be reachable directly.
3. Backends keep verifying the token themselves; `x-user-id` is for logging. Block direct network access to them.
4. More than one replica: implement `RateLimiter` with Redis.
5. WebSockets are refused (501): route `/api/v1/realtime/ws` from the edge directly to the realtime service. SSE passes through.
6. Logs: `src/log.ts` writes the contract line and redacts nothing; `structured-logging-pino-winston` can stand behind the same `log`. `bun src/config.ts --print-keys` feeds `check-env-example.sh` (`env-secrets-management`).
7. Image: `deployable-service-contract`, `HOST=0.0.0.0`. Gate: `scripts/verify.d/20-gateway.sh` running `bun install --frozen-lockfile && bun run typecheck && bun test`. `test:unit` writes JUnit and lcov for the unit-test gate; ignore `reports/` and `coverage/`.

### Canary

1. `CANARY_WEIGHT=0` first; set `CANARY_API_URL`. Callers stick to one side by subject.
2. **Stop for a yes** before each increase on a shared environment (5, 25, 50, 100). Show error rate and latency of both sides first.
3. Back out: `CANARY_WEIGHT=0` and restart. Writes already made on the canary stay made.

`CANARY_HEADER_ENABLED=true` lets any caller pick the canary; only behind access control.

### Brownfield Path

1. Baseline, no writes:
   ```bash
   rg -n "proxy|fetch\(|x-user|x-tenant|x-forwarded|retry|fallback|rewrite" -g '!node_modules' -g '!*.lock'
   ```
   Then probe the running non-production gateway with a forged header against an echo backend: `curl -H 'x-user-id: forged' -H 'x_user_id: forged' ...`.
2. Report: forged headers that reach a backend, retried writes, missing timeouts, open redirects followed, unlimited bodies.
3. Port [gateway.test.ts](assets/test/gateway.test.ts) first and see which tests fail; fix one group at a time.
4. **Stop for a yes** before changes that reject traffic accepted today (auth, body limit, rate limit, origins); run them in report-only logging first if clients are unknown.

## Owned Files & Environment Contract

`src/{app,config,errors,headers,index,log,proxy,rate-limit}.ts`, `src/auth/*`, `test/gateway.test.ts`, `package.json`, `tsconfig.json`. `.env.example` block:
```dotenv
# >>> elysia-api-gateway-bootstrap
PORT=4000
HOST=127.0.0.1
CORS_ALLOWED_ORIGINS=http://localhost:3000
AUTH_ISSUER=
AUTH_AUDIENCE=
AUTH_JWKS_URL=
AUTH_COOKIE_NAME=access_token
PRIMARY_API_URL=http://127.0.0.1:3001
GATEWAY_ROUTES=
GATEWAY_PUBLIC_PATHS=
CANARY_API_URL=
CANARY_WEIGHT=0
CANARY_FALLBACK_ENABLED=true
CANARY_HEADER_ENABLED=false
TRUSTED_PROXY_HOPS=0
UPSTREAM_TIMEOUT_MS=5000
UPSTREAM_RETRIES=1
MAX_BODY_BYTES=1048576
RATE_LIMIT_MAX=120
RATE_LIMIT_WINDOW_MS=60000
LOG_LEVEL=info
OTEL_SERVICE_NAME=api-gateway
# <<< elysia-api-gateway-bootstrap
```

## Verification & Smoke Tests

```bash
bun install --frozen-lockfile && bun run typecheck && bun test
bun src/index.ts &   # with the variables above set
curl -fsS localhost:4000/health/live
test "$(curl -s -o /dev/null -w '%{http_code}' localhost:4000/api/v1/x)" = 401
test "$(curl -s -o /dev/null -w '%{http_code}' -H 'x-user-id: admin' localhost:4000/api/v1/x)" = 401
test "$(curl -s -o /dev/null -w '%{http_code}' -XPOST -H 'origin: https://evil.example' -H 'cookie: a=1' localhost:4000/api/v1/auth/logout)" = 403
test "$(curl -s -o /dev/null -w '%{http_code}' localhost:4000/api/v1/auth/me)" = 401
curl -s -H 'x-request-id: smoke-0001' localhost:4000/api/v1/x | jq -e '.error.requestId == "smoke-0001"'
```
`/health/ready` must turn 503 when a backend stops. Show once that the tests can fail: remove the `SAFE_METHODS` condition in `chooseTargets` and the "never replayed" tests fail; restore it.

## Common Failure Modes & Rollback

- **Anonymous visitors share one rate limit**: `TRUSTED_PROXY_HOPS` differs from the real number of proxies, or the backend-for-frontend does not set it.
- **403 `ORIGIN_NOT_ALLOWED` on refresh or logout**: the app's origin is missing from `CORS_ALLOWED_ORIGINS`.
- **A browser app cannot read a response header**: add it to `exposeHeaders` in `app.ts`. The gateway answers CORS alone and drops upstream `access-control-*` headers.
- **`content-encoding` errors in clients**: keep `decompress: false`; otherwise Bun unpacks the body but the header stays.
- **Gateway not ready because one minor backend is down**: every routed backend counts as required; take it out of `GATEWAY_ROUTES` or give it its own gateway.
- **Rollback**: restore the owned paths from the restore point, or point the edge at the primary backend, which still verifies tokens.
