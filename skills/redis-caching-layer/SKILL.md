---
name: redis-caching-layer
description: "Use when adding Redis or Valkey caching, cache invalidation, API rate limiting (429), Redis ACLs or eviction settings, or when the app must survive a Redis outage."
license: Apache-2.0
metadata:
  department: data-databases-workers
  requires: agent-working-agreement engineering-contract software-engineering-architecture-patterns
  last-verified: "2026-11-29"
---

# Redis Caching & Rate Limiting

## Purpose & When to Use

Cache-aside, invalidation, distributed rate limits and a least-privilege Redis or Valkey. For job queues use `async-queue-workflow-service`, on a separate instance.

## Architecture & Design Pattern Mandate

Before designing or changing code, consult [software-engineering-architecture-patterns](../software-engineering-architecture-patterns/SKILL.md) (architectures, design patterns) and [software-engineering-principles](../software-engineering-principles/SKILL.md), and look for existing code to reuse first.

**Usually fits here:**

- **Cache-Aside** with single-flight loading and jittered TTL. **Namespace versioning** for invalidation, so no `KEYS` or `SCAN`.
- **Rate Limiting** by atomic Lua, using the server clock. Trade-off: the sliding-window log is exact but stores one entry per allowed request. For limits in the thousands use a token bucket.
- **Degrade to the source, not to a second cache.** On a Redis fault the loader runs. An in-memory copy per process is inconsistent across instances and cannot be invalidated; add one only if a requirement accepts that, and say so.
- **Bulkhead**: queues live on a separate instance. **Least privilege** by ACL and key prefix.

**Usually wrong here:** a cache with no measured slow read (YAGNI); **Write-Through** or caching for authorization decisions (stale data is harmful); a Redis lock as the only protection for money.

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

Standalone (default): `src/cache/`, `infra/redis/`. Monorepo: `packages/cache/`, with a key prefix per service.

## Handoff Contract

- **Consumes:** `REDIS_URL`, read-heavy queries, limit policies.
- **Produces:** `src/cache/*`, `infra/redis/redis.conf`, `infra/redis/users.acl.example`, `scripts/check-redis.sh`.
- **Next Recommended Skills:** `nestjs-api-bootstrap`, `bun-elysia-api-bootstrap`, `async-queue-workflow-service`, `prometheus-metrics-alerting`.

## Prerequisites & Latest-Version Check

`npm view ioredis version`; pin the client and the server image by digest. Checked with ioredis 6.1.0 and Redis 8.12; the config and ACL file also load on `valkey/valkey:8-alpine`.

## Inputs to Confirm

Take the stated default or infer it from the project, state the assumption and continue; ask only when no safe default exists; approvals named below still hold.

1. Managed or self-hosted? Managed services usually block `CONFIG` and manage ACLs themselves.
2. For each limit: subject (user, key, IP behind a trusted proxy), number, window, and **fail open or closed**. Closed for login, payment and abuse limits.
3. Allowed staleness for each cached namespace. Never cache authorization decisions here.

**Stop and get a yes** before: any `FLUSH*`, `DEL` by pattern or eviction-policy change on a shared instance; loading ACLs on a live one (a mistake locks every client out); restarting it.

## Step-by-Step Procedure

### Greenfield Path

1. Copy [redis.conf](assets/redis.conf) and [users.acl.example](assets/users.acl.example) to `infra/redis/`. Make `users.acl` at deploy time from SHA-256 password hashes; do not commit it. Change `~app:*` and `&app:*` to the service prefix. Use ACLs rather than `rename-command`: renaming `CONFIG` breaks checks and tooling.
2. Off-host traffic: TLS (`tls-port`, `port 0`) and `rediss://`.
3. Copy [cache.mjs](assets/cache.mjs), [rate-limiter.mjs](assets/rate-limiter.mjs), [rate-limit.lua](assets/rate-limit.lua) and [the test](assets/redis.int.test.mjs) to `src/cache/`, and [check-redis.sh](scripts/check-redis.sh) to `scripts/`.
4. Create the client with `maxRetriesPerRequest: 1`, `commandTimeout`, `connectTimeout`, a capped and jittered `retryStrategy`, and an `error` handler.
5. Apply the limiter to business routes; health and metrics stay exempt. On refusal return 429, `Retry-After` and the contract error body.
6. Readiness: a cache that can fail open does not make the service unready; report it as a metric. If any fail-closed limit needs Redis, it is a required dependency and `/health/ready` returns 503 without it.

### Brownfield Path

1. Discover, read-only:
   ```bash
   git grep -nE "\.keys\(|flush(all|db)|ioredis|createClient\(|rate.?limit" -- '*.ts' '*.js' '*.mjs' '*.py' '*.go'
   redis-cli -u "$REDIS_URL" INFO memory | grep -E 'used_memory_human|maxmemory'
   redis-cli -u "$REDIS_URL" INFO stats | grep -E 'evicted_keys|keyspace_(hits|misses)'
   redis-cli -u "$REDIS_URL" INFO keyspace     # keys versus expires: keys without a TTL
   redis-cli -u "$REDIS_URL" ACL WHOAMI
   ```
2. Report: default user in use, no TLS, `KEYS` calls, keys without TTL, queues sharing an evicting instance.
3. Wrap new reads first, move callers one at a time, then separate cache from queue. Do not flush.

## Owned Files & Environment Contract

`src/cache/*`, `infra/redis/redis.conf`, `infra/redis/users.acl.example`, `scripts/check-redis.sh`. Variables: `REDIS_URL`, `REDIS_KEY_PREFIX`, `CACHE_ENABLED` (implement as a bypass to the loader). Tests only: `REDIS_TEST_URL`, `REDIS_ADMIN_URL`.

## Verification & Smoke Tests

```bash
scripts/check-redis.sh allkeys-lru        # reads INFO, so it works with CONFIG denied; fails on the wrong policy or failed AUTH
CHECK_ACL=1 REDIS_KEY_PREFIX=app REDIS_ADMIN_URL=… scripts/check-redis.sh allkeys-lru   # ACL DRYRUN: nothing is executed
REDIS_TEST_URL=redis://app:…@127.0.0.1:6379 node --test src/cache/redis.int.test.mjs    # 4 tests; a limit of 10 is hit by 25 parallel calls
```

Then prove it over HTTP: set the limit of one real business route to 5 in the test environment, send 10 requests, and require at least one 429 with `Retry-After`:

```bash
for _ in $(seq 10); do curl -s -o /dev/null -w '%{http_code}\n' "$API_BASE_URL/api/v1/<limited-route>"; done | grep -c '^429$'   # exits 1 if none
```

## Common Failure Modes & Rollback

- **`redis-cli` looks connected with a wrong password:** it prints `AUTH failed` and carries on as the default user. The check script treats that as failure.
- **NOPERM after tightening ACLs:** the limiter needs `+time` and `+@scripting`; the health check needs `+info` and `+acl|whoami`.
- **Queue jobs vanish:** the instance evicts. Queues need `noeviction`; database numbers on one instance share the policy.
- **Stale after a write:** invalidate after the database commit. A load that started before can still store under the old version, which the new version does not read.
- **Rollback:** `CACHE_ENABLED=false`, check the database can take the load, then revert the owned files. Keep the previous `users.acl` and a second admin session open while changing ACLs.
