---
name: realtime-websockets-sse
description: "Use when pushing live updates to clients: server-sent events, WebSockets, chat, presence, job progress, token streaming, or delivery across several replicas with Redis."
license: Apache-2.0
metadata:
  department: backend-apis-gateway
  requires: agent-working-agreement engineering-contract software-engineering-architecture-patterns identity-provider-auth-contract
  last-verified: "2026-11-29"
---

# Realtime WebSockets & SSE

## Purpose & When to Use

Ships a tested realtime service: authenticated SSE and WebSocket, ordered delivery across replicas, replay after reconnect. If updates every 30 seconds or more are fine, polling is simpler; say so.

## Architecture & Design Pattern Mandate

Before designing or changing code, consult [software-engineering-architecture-patterns](../software-engineering-architecture-patterns/SKILL.md) (architectures, design patterns) and [software-engineering-principles](../software-engineering-principles/SKILL.md), and look for existing code to reuse first.

**Usually fits here:**

- **Publish-Subscribe with a short log**: one Lua script stores the event in a Redis stream and announces it, so order and IDs agree.
- **Observer** per topic on each replica; nothing durable lives in the process.
- **Strategy**: SSE by default; WebSocket only when clients must send low-latency frames.
- **Transactional Outbox** where losing the signal matters. Delivery is at most once beyond the retained log (1000 events or one hour per topic). Anything that must not be lost belongs in the database; realtime says "something changed".
- **Backpressure, Retry with backoff and jitter**: bounded send buffers and spread reconnects.

**Usually wrong here:** in-memory broadcast with more than one replica (some clients miss events); event sourcing on the retained log (it is not durable); WebSocket where polling every 30 seconds is enough.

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

`standalone` service (default) or module in an existing API. `greenfield` or `brownfield` below.

## Handoff Contract

- **Consumes**: `AUTH_*` values, `REDIS_URL`, event schemas, topic rules.
- **Produces**: `GET /api/v1/realtime/events` (SSE), `POST /api/v1/realtime/ticket`, `GET /api/v1/realtime/ws`, health probes, port 3005.
- **Next Recommended Skills**: `elysia-api-gateway-bootstrap`, `nginx-reverse-proxy`, `load-performance-testing`, `deployable-service-contract`.

## Prerequisites & Latest-Version Check

Tested with Bun 1.3.14, `ioredis` 6.1.0, Redis 8. Needs Redis 6.2+ (`GETDEL`, exclusive ranges) or Valkey. Other stacks: FastAPI (`sse-starlette`, native WebSocket), Go (`github.com/coder/websocket`), NestJS (`@nestjs/websockets`); port the tests first, they are the specification.

## Inputs to Confirm

Take the stated default or infer it from the project, state the assumption and continue; ask only when no safe default exists.

1. SSE, WebSocket or both?
2. Topics, and who may listen to each?
3. Browser auth: cookie through the gateway (SSE) and ticket (WebSocket)?
4. Expected connections per replica and event rate?

## Step-by-Step Procedure

### Greenfield Path

1. Copy [assets](assets/) into the project, and token-verifier.ts (`assets/typescript/token-verifier.ts` of [identity-provider-auth-contract](../identity-provider-auth-contract/SKILL.md)) into `src/auth/`. `bun install`; run the tests against a throwaway Redis (below).
2. Set `canSubscribe` in [index.ts](assets/src/index.ts). Default: own `user:<subject>` and `tenant:<tenant>` only. Every new topic kind gets an allow test and a deny test.
3. Publish from domain services **after** the transaction commits (use an outbox where losing the signal matters), with the same Lua script: `new RedisBus(pub, sub).publish(topic, payload)`.
4. Auth:
   - SSE from a browser: HttpOnly cookie (`AUTH_COOKIE_NAME`); the gateway turns it into a Bearer header. Streams end after 15 minutes; on 401 the client refreshes once (`identity-provider-auth-contract`) and reconnects. Native `EventSource` cannot set headers; elsewhere use a `fetch`-based SSE client.
   - WebSocket: `POST /ticket` with the token, then `/ws?ticket=...` within 30 seconds. Single use. No JWT in a URL.
   - Listed `Origin` required when the header is present.
5. Clients: send `Last-Event-ID` on reconnect, back off with jitter, and reload full state when the gap may exceed the retained log. Close code `4001` means get a new ticket.
6. Proxy: no buffering or compression on `/events`, idle timeout above 60 seconds, `Upgrade` routed to this service (the gateway refuses upgrades). Use HTTP/2 or 3 at the edge: browsers allow six HTTP/1.1 connections per host.
7. Image: `deployable-service-contract`, `HOST=0.0.0.0`, a file-descriptor limit above the expected connections. Gate: `scripts/verify.d/20-realtime.sh` running `bun install --frozen-lockfile && bun run typecheck && bun test` with `REDIS_URL` set.

### Brownfield Path

1. Baseline, no writes:
   ```bash
   rg -n "WebSocket|socket\.io|EventSource|text/event-stream|setInterval|SUBSCRIBE|\?token=|access_token=" -g '!node_modules'
   rg -n "proxy_buffering|proxy_read_timeout|Upgrade" -g '*.conf' -g 'Caddyfile'
   ```
2. Report: tokens in URLs, missing origin check, missing per-topic authorization, in-memory broadcast with more than one replica, listeners not removed on close, unbounded send buffers.
3. Fix in that order. Keep the old endpoint until clients have moved.
4. **Stop for a yes** before dropping a client protocol, flushing or sharing a production Redis, or restarting replicas with many live connections (they all reconnect at once; roll one at a time).

Managed Redis or Cluster: each script call uses one key, so it is slot-safe; classic `PUBLISH` reaches all nodes. Grant the ACL only `rt:*` and `rt-ticket:*`.

## Owned Files & Environment Contract

`src/{bus,server,tickets,index}.ts`, `test/realtime.int.test.ts`, edge route for realtime. `.env.example` block:
```dotenv
# >>> realtime-websockets-sse
PORT=3005
HOST=127.0.0.1
REDIS_URL=redis://127.0.0.1:6379
CORS_ALLOWED_ORIGINS=http://localhost:3000
AUTH_ISSUER=
AUTH_AUDIENCE=
AUTH_JWKS_URL=
# <<< realtime-websockets-sse
```

## Verification & Smoke Tests

```bash
( set -euo pipefail
docker run -d --rm --name rt-test-redis -p 127.0.0.1:16379:6379 redis:<verify: latest stable redis tag>
trap 'docker stop rt-test-redis; kill ${server:-} 2>/dev/null || :' EXIT
REDIS_URL=redis://127.0.0.1:16379 bun test; bun run typecheck
code=0; env -u REDIS_URL bun test || code=$?; test "$code" -ne 0        # without REDIS_URL the suite fails, it does not skip
bun src/index.ts & server=$!             # with the variables above set
for _ in $(seq 1 50); do curl -fsS -o /dev/null localhost:3005/health/live 2>/dev/null && break; sleep 0.2; done
test "$(curl -s -o /dev/null -w '%{http_code}' localhost:3005/api/v1/realtime/events)" = 401
curl -sN --max-time 25 -H "Authorization: Bearer $TOKEN" localhost:3005/api/v1/realtime/events > events.log || test $? -eq 28   # 28: --max-time ended the stream
grep ': ping' events.log; rm events.log
); echo "exit $?"
```
Run the last `curl` once more through the real edge; buffering shows up only there.

## Common Failure Modes & Rollback

- **Events arrive in bursts**: a proxy buffers or compresses.
- **Disconnect every 60 seconds**: proxy idle timeout is below the heartbeat.
- **Redis client refuses commands**: a subscribed connection was reused; `sub` is for subscriptions only.
- **Duplicates or gaps after reconnect**: someone publishes with plain `PUBLISH`; all publishers use the script.
- **Bun WebSocket client reports 1000 for a 1001 close**: check the reason in tests; other clients see 1001.
- **Rollback**: remove the edge route; clients fall back to polling. Restore the owned paths. `rt:*` keys expire on their own.
