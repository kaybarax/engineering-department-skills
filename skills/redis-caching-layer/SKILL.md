---
name: redis-caching-layer
description: >-
  Configure Redis caching, cache-aside and invalidation patterns, distributed rate limiting,
  graceful in-memory fallback, and TLS/ACL security hardening for standalone services or monorepos.
---

# Redis Caching & Rate-Limiting Layer

## Purpose & When to Use

Use this skill to add a resilient Redis (or Valkey-compatible) caching and distributed rate-limiting layer. It covers production `redis.conf` tuning, cache-aside with stampede protection, tag/key-prefix invalidation, sliding-window/token-bucket rate limiting, graceful in-memory fallback when Redis is unavailable, and TLS/ACL hardening.

## Architecture & Design Pattern Mandate

> **Mandatory Companion:** Follow [`software-engineering-architecture-patterns`](../software-engineering-architecture-patterns/SKILL.md). Before writing or modifying files, **explicitly state to the user which architecture and design patterns you are applying and why**, including key trade-offs.

- **Default Architecture:** **Ports & Adapters (Cache & Rate-Limit Port)** — expose a thin `CacheStore` and `RateLimiter` interface so services stay decoupled from the Redis client library and can seamlessly degrade to in-memory storage during outages or local unit tests.
- **Recommended Design Patterns:**
  - **Cache-Aside (Lazy Loading):** Read cache → on miss, fetch source of truth → write with TTL + jitter to prevent thundering herds.
  - **Proxy / Circuit Breaker with Graceful Fallback:** Wrap Redis calls with short timeouts and a circuit breaker that transparently falls back to a bounded in-memory LRU cache (`lru-cache`) when Redis is unreachable.
  - **Decorator Pattern:** Apply caching and rate-limiting cleanly around service/controller boundaries without polluting domain logic.
  - **Atomic Lua Script (Sliding Window / Token Bucket):** Execute rate-limit check-and-increment atomically inside Redis to avoid race conditions under concurrency.

## Topology & Execution Mode

- **Standalone (Default):** Lives in `src/cache/` and `infra/redis/redis.conf` inside the service repo (or as an independent infrastructure module) with its own `.env.example` and health check.
- **Monorepo (Optional):** Shared `packages/cache/` client + `infra/redis/redis.conf` consumed by multiple APIs/workers with per-service key namespaces (`<service>:<env>:<entity>:<id>`).
- **Greenfield Mode:** Scaffolds `redis.conf`, Redis client wrapper with circuit breaker + LRU fallback, cache-aside helper, Lua rate limiter, and readiness check.
- **Brownfield Mode:** Run a **read-only discovery audit** first (inspect existing `redis.conf`, client library `ioredis` vs. `node-redis`, key naming, eviction policy, and rate-limit middleware). Report risks (e.g., `protected-mode no` without auth, `FLUSHALL` enabled, unbounded keys without TTL, missing fallback). Introduce namespaced keys and fallback wrappers additively without flushing existing production keys.

## Handoff Contract

- **Consumes:**
  - `REDIS_URL` (or host/port/TLS/ACL credentials) from local Docker Compose or managed Redis/Valkey.
  - Read-heavy query specs and rate-limit policies from API services.
- **Produces:**
  - `infra/redis/redis.conf` (and optional `users.acl`), `src/cache/redis-client.ts`, `src/cache/cache-service.ts`, `src/cache/rate-limiter.ts`, `src/cache/health.ts`.
- **Next Recommended Skills:** `nestjs-backend-service`, `bun-elysia-api-service`, `async-queue-workflow-service`, `opentelemetry-observability`, `docker-compose-local-infra`.

## Prerequisites & Latest-Version Check

Before installing packages or pinning images, **verify the latest stable versions on the web** (npm / Docker Hub):
- Client: `ioredis` or `redis` (`node-redis` v4+)
- Fallback store: `lru-cache`
- Server image: `redis:7-alpine` (or `valkey/valkey:8-alpine` for open-source BSD licensing)

## Inputs to Confirm

1. **Workload profile:** Pure cache (`allkeys-lru`, persistence off/light) or shared with queues/sessions (`noeviction` + AOF `everysec` — **never mix `allkeys-lru` with durable queues on the same Redis instance**)?
2. **Deployment target:** Local Docker, self-hosted VPS (requires TLS + ACLs + firewall), or managed cloud (Upstash, ElastiCache, Redis Cloud, DO Managed Valkey)?
3. **Failure behavior:** Fail-open with bounded in-memory fallback (recommended for read caches/non-critical rate limits) or fail-closed (required for strict financial/abuse locks)?

## Step-by-Step Procedure

### Path A: Greenfield

1. **Create hardened `infra/redis/redis.conf`:**
   - Memory & eviction: set explicit `maxmemory` (e.g., `256mb`) and `maxmemory-policy allkeys-lru` for cache-only instances (or `noeviction` for durable state).
   - Persistence: configure RDB snapshots + `appendonly yes` with `appendfsync everysec` when durability is desired; disable AOF/RDB for pure ephemeral caches to reduce I/O.
   - Observability: configure `slowlog-log-slower-than 10000`, `slowlog-max-len 128`, `latency-monitor-threshold 100`.
   - Hardening (non-dev): enable `protected-mode yes`, bind private interface only, disable dangerous commands (`rename-command FLUSHDB ""`, `rename-command FLUSHALL ""`, `rename-command CONFIG ""`), configure ACL users (`users.acl` with least-privilege key patterns `~app:*`), and enable TLS (`tls-port`, `port 0`, certs) for non-loopback traffic.
2. **Build resilient client (`src/cache/redis-client.ts`):**
   - Connect via `REDIS_URL` (`rediss://` for TLS) with bounded `connectTimeout`, `commandTimeout`, and exponential reconnect backoff with cap.
   - Attach circuit-breaker state (`CLOSED` / `OPEN` / `HALF_OPEN`) and structured logs on `error`/`reconnecting`/`ready`.
3. **Implement `CacheService` (`src/cache/cache-service.ts`):**
   - Enforce versioned key prefixing (`${KEY_PREFIX}:v1:${key}`) and mandatory TTL with ±10% random jitter.
   - Implement `getOrSet(key, ttlSec, loader)` with single-flight in-process deduplication to prevent cache stampedes.
   - Implement pattern/tag-based invalidation using version tokens or Sets (never `KEYS *` in production; use `SCAN` if enumeration is unavoidable).
   - Fallback to bounded `LRUCache` (`max: 1000`, `ttl`) when Redis circuit is open.
4. **Implement `RateLimiter` (`src/cache/rate-limiter.ts`):**
   - Use an atomic Lua sliding-window or token-bucket script returning `{ allowed, remaining, resetAt }`.
   - Expose standard `RateLimit-*` / `Retry-After` headers and degrade cleanly according to chosen fail-open/fail-closed policy.
5. **Expose health probe:** Implement `ping()` with a `500ms` timeout for `/health/ready` (report `degraded` rather than crashing if fallback mode is enabled).

### Path B: Brownfield

1. **Read-only audit:** Inspect existing `redis.conf`, client config, memory usage (`INFO memory`), eviction stats, and whether queues share the cache instance.
2. **Report findings:** Highlight security gaps (missing auth/TLS, exposed `0.0.0.0`), `KEYS` usage, or missing TTLs.
3. **Additive hardening:** Introduce the `CacheStore` wrapper and namespaced keys for new endpoints first, migrate existing callers incrementally, and separate cache vs. queue Redis instances if currently conflated.

## Owned Files & Environment Contract

- **Owned files:** `infra/redis/redis.conf`, `infra/redis/users.acl.example`, `src/cache/redis-client.ts`, `src/cache/cache-service.ts`, `src/cache/rate-limiter.ts`, `src/cache/health.ts`, `.env.example`.
- **Environment variables:**
  - `REDIS_URL` (e.g., `redis://:password@localhost:6379/0` or `rediss://user:pass@host:6380/0`)
  - `REDIS_KEY_PREFIX` (e.g., `api:dev`)
  - `REDIS_FALLBACK_ENABLED` (`true` | `false`, default `true`)
  - `CACHE_DEFAULT_TTL_SEC` (default `300`)

## Verification & Smoke Tests

```bash
# 1. Verify Redis connectivity, memory policy, and ACL/auth
redis-cli -u "$REDIS_URL" PING
redis-cli -u "$REDIS_URL" CONFIG GET maxmemory-policy

# 2. Run unit & integration tests (including simulated Redis outage -> LRU fallback)
pnpm test -- cache

# 3. Smoke-test rate limiting (burst requests past limit -> expect HTTP 429 + Retry-After)
for i in $(seq 1 15); do curl -s -o /dev/null -w "%{http_code}\n" http://localhost:3001/health; done
```

## Common Failure Modes & Rollback

- **Cache eviction breaks BullMQ/sessions:** Never run durable queues on an `allkeys-lru` instance; split into dedicated Redis DB/instances with `noeviction` for queues.
- **Event loop stalls from `KEYS *` or huge values:** Replace `KEYS` with `SCAN` or versioned namespace keys; cap cached payload size (e.g., `< 256 KB`).
- **Connection storm on restart:** Add jitter to reconnect backoff and set `maxRetriesPerRequest: 1` for request-path cache reads so HTTP handlers fail fast to fallback.
- **Rollback:** Toggle `REDIS_FALLBACK_ENABLED=true` or bypass cache via feature flag (`CACHE_ENABLED=false`) to serve directly from the primary database while reverting `redis.conf`.
