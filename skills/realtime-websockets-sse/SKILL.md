---
name: realtime-websockets-sse
description: >-
  Implement production WebSockets and Server-Sent Events (SSE) with JWT
  handshake authentication, heartbeats/reconnection, Redis pub/sub horizontal
  fanout across replicas, and API Gateway proxy configuration.
---

# Realtime WebSockets & Server-Sent Events (SSE)

## Purpose & When to Use

Use this skill when an application needs real-time server-to-client updates (notifications, live feeds, AI token streaming, job progress) via **SSE** or low-latency bidirectional messaging (chat, collaborative state, live presence) via **WebSockets**, engineered to scale horizontally across multiple replicas behind an API Gateway or load balancer.

## Architecture & Design Pattern Mandate

MANDATORY: Consult [software-engineering-architecture-patterns](../software-engineering-architecture-patterns/SKILL.md) before writing code, and explicitly report to the user **which architecture and design patterns you are applying and why**.

- **Recommended Default Architecture**: **Event-Driven / Pub-Sub with Stateless Realtime Edge**. Individual realtime server replicas hold ephemeral client sockets in memory while Redis Pub/Sub (or Redis Streams for replayable delivery) fans out events across all replicas.
- **Recommended Design Patterns**:
  - **Observer / Pub-Sub Broker**: Decouple domain event producers from connected socket registries via topic channels (`user:<id>`, `room:<id>`).
  - **Heartbeat & Backpressure Guard**: Server ping/pong (WebSockets) or `: keep-alive\n\n` comments (SSE) to reap half-open connections and keep proxies/NATs alive; drop or disconnect slow consumers exceeding bounded send buffers.
  - **Strategy (Transport Selection)**: Default to **SSE** for unidirectional server-push (simpler HTTP/2 multiplexing, automatic browser `Last-Event-ID` reconnect, zero upgrade friction); choose **WebSockets** only when bidirectional low-latency frames are required.
  - **Proxy Upgrade / Streaming Pass-Through**: Explicit gateway/reverse-proxy configuration for `Upgrade: websocket` and unbuffered `text/event-stream` responses.

## Topology & Execution Mode

- **Topology**:
  - **`standalone` (Default)**: Dedicated realtime service (`Dockerfile`, `.env.example`, `/ws`, `/events`, `/health/ready`) subscribing to Redis Pub/Sub so domain APIs stay stateless.
  - **`monorepo` / Co-located (Optional)**: Added as a module/plugin inside an existing NestJS, Bun/Elysia, FastAPI, or Go service, with gateway proxy rules in `apps/api-gateway`.
- **Execution Mode**:
  - **`greenfield`**: Scaffold SSE and/or WebSocket endpoints, JWT handshake auth, room/user subscription registry, heartbeat loop, Redis pub/sub adapter, gateway proxy config, and integration tests.
  - **`brownfield`**: Audit existing socket/SSE handlers and reverse proxy config read-only. Report single-instance memory bottlenecks (no Redis adapter), leaked intervals on disconnect, query-string JWT logging leaks, or proxy buffering issues before fixing incrementally.

## Handoff Contract

- **Consumes**: JWT verification config (secret or JWKS), `REDIS_URL`, event envelope schema (from `openapi-asyncapi-contracts`), and API Gateway / reverse proxy config (`elysia-api-gateway-bootstrap`, Nginx/Caddy/ALB).
- **Produces**: Authenticated `/ws` and/or `/events` endpoints, Redis Pub/Sub fanout adapter, client reconnection contract (`Last-Event-ID` / exponential backoff), gateway proxy rules, and connection/fanout integration tests.
- **Next Recommended Skills**: `elysia-api-gateway-bootstrap`, `docker-compose-local-infra`, `opentelemetry-jaeger-setup`, `k6-load-testing`.

## Prerequisites & Latest-Version Check

Before installing packages, **verify the latest stable versions on the web** for your target runtime:
- **Bun / Elysia**: Native `app.ws('/ws', ...)` + standard `ReadableStream` SSE, `ioredis`, `jose`
- **NestJS**: `@nestjs/websockets`, `@nestjs/platform-ws` (or `socket.io` + `@socket.io/redis-adapter`), `ioredis`
- **Python FastAPI**: Native `WebSocket` + `sse-starlette`, `redis.asyncio`
- **Go**: `github.com/coder/websocket` (or `gorilla/websocket`), `github.com/redis/go-redis/v9`

## Inputs to Confirm

1. Transport needed: **SSE** (unidirectional push, recommended default), **WebSockets** (bidirectional), or **both**?
2. Topology: standalone realtime service or module inside an existing API?
3. Auth mechanism for browser clients: `Authorization` header (via `fetch`-based SSE), HttpOnly session cookie, or short-lived one-time WS ticket (`POST /api/v1/realtime/ticket` -> `/ws?ticket=...`)?
4. Replay requirement: fire-and-forget (Redis Pub/Sub) or missed-event replay on reconnect (Redis Streams + `Last-Event-ID`)?

## Step-by-Step Procedure

### Greenfield Path

1. **Design safe handshake authentication**:
   - **Avoid long-lived JWTs in URL query strings** (they leak into proxy/access logs).
   - Preferred patterns: (a) HttpOnly `SameSite=Lax` cookie, (b) `Authorization: Bearer <jwt>` on `fetch`-based SSE, or (c) short-lived (30s) single-use ticket minted via authenticated `POST /api/v1/realtime/ticket` and redeemed on `/ws?ticket=...`.
   - Validate origin (`Origin` header allowlist) on WebSocket upgrades to prevent Cross-Site WebSocket Hijacking (CSWSH).
2. **Implement connection registry & heartbeat**:
   - Maintain `Map<topic, Set<Connection>>` in memory per replica; clean up unconditionally on `close` / `abort` / `error`.
   - **WebSockets**: Send `ping` every 25–30s; terminate sockets that miss 2 consecutive `pong` frames. Enforce max message payload size (e.g., 64 KB) and per-connection message rate limit.
   - **SSE**: Return `Content-Type: text/event-stream`, `Cache-Control: no-cache, no-transform`, `Connection: keep-alive`, `X-Accel-Buffering: no`. Emit `: ping\n\n` every 15–25s and attach `id: <eventId>` to every event for `Last-Event-ID` recovery.
3. **Wire Redis Pub/Sub horizontal fanout**:
   - Use **two** dedicated Redis clients (`pubClient` and `subClient` — a subscribed Redis client cannot run normal commands).
   - Subscribe dynamically to active topics on the replica (ref-counted per topic) and unsubscribe when the last local client disconnects.
   - Publish structured JSON envelopes (`{ eventId, type, topic, occurredAt, payload }`).
4. **Configure API Gateway / Reverse Proxy**:
   - Disable response buffering for `/events` (`X-Accel-Buffering: no`, `proxy_buffering off`) and disable short read timeouts for streaming/WS routes (set idle timeout > heartbeat interval, e.g., 120s).
   - Forward `Upgrade`, `Connection`, `Origin`, `Cookie`, and `x-request-id` headers on `/ws`.
5. **Graceful shutdown**: On `SIGTERM`, broadcast a reconnect hint (or close WS with code `1001 Going Away`), stop accepting new sockets, unsubscribe Redis, and drain cleanly.

### Brownfield Path

1. **Read-only audit**: Inspect existing WebSocket/SSE routes, auth checks, in-memory broadcast maps, and proxy timeouts.
2. **Conflict report**: Highlight single-replica broadcast bugs, missing origin checks, JWTs in query strings, missing heartbeats, or proxy response buffering.
3. **Incremental rollout**: Add Redis Pub/Sub adapter behind `REALTIME_BUS=redis|memory`, add heartbeats and `X-Accel-Buffering: no`, and verify multi-replica delivery with two local instances.

## Owned Files & Environment Contract

- **Owned Files**: `src/realtime/ws.handler.*`, `src/realtime/sse.handler.*`, `src/realtime/registry.*`, `src/realtime/redis-bus.*`, `src/realtime/ticket.service.*`, gateway proxy route config, integration tests.
- **Environment Contract (`.env.example`)**:
  ```dotenv
  PORT=3005
  REDIS_URL=redis://localhost:6379
  REALTIME_BUS=redis
  REALTIME_ALLOWED_ORIGINS=http://localhost:3000
  REALTIME_HEARTBEAT_MS=25000
  REALTIME_MAX_PAYLOAD_BYTES=65536
  JWT_SECRET=change-me-in-production
  ```

## Verification & Smoke Tests

```bash
# 1. Verify SSE stream stays open and receives heartbeats/events
curl -N -H "Authorization: Bearer <token>" http://localhost:4000/events
# 2. Verify WebSocket upgrade, auth rejection (401 without token/ticket), and fanout
# Run automated test suite simulating 2 replicas publishing via Redis Pub/Sub
bun test src/realtime   # or pnpm test / pytest / go test
```

## Common Failure Modes & Rollback

- **SSE events arrive in chunks after 60s instead of immediately**: A reverse proxy (Nginx/Cloudflare/ALB) is buffering or compressing the stream; set `X-Accel-Buffering: no` and `Cache-Control: no-cache, no-transform`.
- **WebSocket disconnects every 60 seconds**: Load balancer idle timeout is shorter than your heartbeat interval; send pings every 25s and configure proxy idle timeout >= 120s.
- **Redis client hangs when publishing**: Never reuse a `SUBSCRIBE`-mode Redis connection for `PUBLISH` or `GET`; keep separate `pubClient` and `subClient` instances.
- **Memory leak from zombie sockets**: Always remove sockets from topic sets in `close`/`abort` handlers and reap sockets that miss heartbeat pongs.
- **Rollback**: Switch `REALTIME_BUS=memory` for single-node debugging or disable `/ws` and `/events` gateway routes while clients fall back to polling.
