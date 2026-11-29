---
name: async-queue-workflow-service
description: >-
  Set up durable asynchronous job queues and workflow orchestration with BullMQ/Redis, pg-boss/PostgreSQL,
  or Temporal, including retries with jitter, dead-letter queues, idempotency, and worker observability.
---

# Async Queue & Workflow Service

## Purpose & When to Use

Use this skill to offload slow, flaky, or multi-step background work (emails, webhooks, media processing, billing retries, scheduled jobs, long-running sagas) from synchronous HTTP APIs into a durable, observable worker system. Supports **BullMQ + Redis** (default high-throughput job queue), **pg-boss + PostgreSQL** (zero extra infra when already on Postgres), and **Temporal** (durable multi-step workflows/sagas).

## Architecture & Design Pattern Mandate

> **Mandatory Companion:** Follow [`software-engineering-architecture-patterns`](../software-engineering-architecture-patterns/SKILL.md). Before writing or modifying files, **explicitly state to the user which architecture and design patterns you are applying and why**, including key trade-offs.

- **Default Architecture:** **Event-Driven / Producer-Consumer + Ports & Adapters** — API producers enqueue typed jobs through a thin `JobQueuePort` interface; isolated worker processes consume and execute handlers independently so workers scale horizontally without impacting API latency.
- **Recommended Design Patterns:**
  - **Transactional Outbox Pattern:** When a DB write and a job enqueue must never diverge, persist the event in an `outbox` table within the same DB transaction and relay it to the queue asynchronously.
  - **Idempotent Consumer Pattern:** Assign deterministic `jobId` / `idempotencyKey` values so duplicate deliveries or retries never double-charge or double-send.
  - **Competing Consumers + Concurrency Limits:** Bound per-worker concurrency and per-queue rate limits to protect downstream databases and third-party APIs.
  - **Exponential Backoff with Jitter + Dead-Letter Queue (DLQ):** Retry transient failures with jitter; move exhausted or deterministic failures to a DLQ for inspection and safe replay.

## Topology & Execution Mode

- **Standalone (Default):** Dedicated worker service repo (or `src/worker/` entrypoint with its own `Dockerfile` target, `.env.example`, and `/health/ready`) sharing only queue/job payload contracts with producers.
- **Monorepo (Optional):** Shared `packages/queues/` (typed job contracts + producer helpers) and `apps/worker/` (consumer runtime) in an existing workspace.
- **Greenfield Mode:** Scaffolds typed job registry, queue producer, worker bootstrap with graceful shutdown, retry/DLQ policy, health/metrics server, and replay CLI.
- **Brownfield Mode:** Run a **read-only discovery audit** first (inspect existing `setTimeout`/`node-cron`/fire-and-forget promises, existing Redis/Postgres infrastructure, and Redis `maxmemory-policy`). Report risks (e.g., lost jobs on deploy, BullMQ running on an `allkeys-lru` cache Redis, unawaited promises). Migrate background tasks one job type at a time behind `JobQueuePort`.

## Handoff Contract

- **Consumes:**
  - Durable backing store: dedicated Redis (`noeviction`, AOF enabled) for BullMQ, PostgreSQL for pg-boss, or Temporal server endpoint.
  - Typed domain events/commands from API services (`nestjs-backend-service`, `bun-elysia-api-service`, `object-storage-media-pipeline`).
- **Produces:**
  - `src/queues/contracts.ts`, `src/queues/producer.ts`, `src/worker/index.ts`, `src/worker/handlers/*`, `src/worker/dlq-replay.ts`, `src/worker/health.ts`, `Dockerfile`, `.env.example`.
- **Next Recommended Skills:** `redis-caching-layer`, `postgresql-migrations-orm`, `opentelemetry-observability`, `docker-production-hardening`.

## Prerequisites & Latest-Version Check

Before installing packages, **verify the latest stable versions on the web** (npm / Docker Hub):
- **BullMQ path:** `bullmq`, `ioredis` (requires Redis with `maxmemory-policy noeviction`)
- **pg-boss path:** `pg-boss`, `pg`
- **Temporal path:** `@temporalio/client`, `@temporalio/worker`, `@temporalio/workflow`
- Validation & logging: `zod`, `pino` (or `winston`)

## Inputs to Confirm

1. **Engine choice:** BullMQ + Redis (default for high-throughput queues), pg-boss + PostgreSQL (simplest ops if already on Postgres), or Temporal (multi-day/multi-step sagas)?
2. **Topology:** Standalone worker service or monorepo `apps/worker/` + `packages/queues/`?
3. **Initial job types:** List queues, expected throughput, SLA/timeout per job, and external rate limits (e.g., email/webhook provider caps).
4. **Transactional guarantees:** Do any jobs require the Transactional Outbox pattern alongside DB writes?

## Step-by-Step Procedure

### Path A: Greenfield

1. **Install verified latest queue engine & validation deps:** e.g., `bullmq` + `ioredis` + `zod` (or `pg-boss` / Temporal SDK).
2. **Define typed job contracts (`src/queues/contracts.ts`):**
   - Schema-validate every job payload with `zod` on both enqueue and consume so malformed payloads fail fast without poisoning workers.
   - Include `idempotencyKey`, `correlationId` / `traceparent`, and `schemaVersion` in job metadata.
3. **Configure durable queue & retry policy (`src/queues/producer.ts`):**
   - BullMQ: set `maxRetriesPerRequest: null` on the `ioredis` connection, verify Redis `maxmemory-policy === 'noeviction'`, configure default `attempts: 5`, `backoff: { type: 'exponential', delay: 2000 }` with jitter, `removeOnComplete` (bounded count/age), and `removeOnFail: false` (or explicit DLQ queue).
   - pg-boss: configure `retryLimit`, `retryDelay`, `retryBackoff: true`, `deadLetter` queue name, and `expireInSeconds`.
4. **Implement idempotent worker handlers (`src/worker/handlers/`):**
   - Check/record `idempotencyKey` before side effects (e.g., sending emails, calling payment APIs).
   - Distinguish **retryable errors** (network timeout, `429`, `5xx`) from **non-retryable errors** (`UnrecoverableError` for invalid payload / `400` / missing entity) so bad jobs move straight to DLQ.
5. **Bootstrap worker runtime & graceful shutdown (`src/worker/index.ts`):**
   - Set explicit `concurrency` and optional queue rate limiter.
   - On `SIGINT`/`SIGTERM`, call `worker.close()` to stop accepting new jobs, await in-flight jobs up to `SHUTDOWN_TIMEOUT_MS`, close connections, and exit `0`.
6. **Add observability & DLQ replay (`src/worker/health.ts`, `src/worker/dlq-replay.ts`):**
   - Expose `/health/live` and `/health/ready` (queue broker reachable + worker running).
   - Propagate OpenTelemetry trace context (`traceparent`) from producer to worker spans; log `jobId`, `queue`, `attempt`, `durationMs`, and `status`.
   - Provide a safe CLI (`pnpm dlq:list`, `pnpm dlq:replay -- --queue=emails --limit=50`) to inspect and replay failed jobs after fixing bugs.

### Path B: Brownfield

1. **Read-only audit:** Find in-process background tasks (`setImmediate`, fire-and-forget `async` calls, `node-cron`), inspect existing Redis/Postgres config, and check for duplicate-execution bugs.
2. **Report findings:** Highlight data-loss risks on restart, shared cache/queue Redis eviction conflicts, and missing idempotency keys.
3. **Incremental adoption:** Stand up the worker service alongside the existing API, migrate one non-critical background task first, verify DLQ/retry behavior, then migrate remaining tasks.

## Owned Files & Environment Contract

- **Owned files:** `src/queues/contracts.ts`, `src/queues/producer.ts`, `src/worker/index.ts`, `src/worker/handlers/*`, `src/worker/health.ts`, `src/worker/dlq-replay.ts`, `Dockerfile`, `.env.example`.
- **Environment variables:**
  - `QUEUE_REDIS_URL` (BullMQ — separate from cache Redis) or `DATABASE_URL` (pg-boss) or `TEMPORAL_ADDRESS`
  - `WORKER_CONCURRENCY` (default `5`), `WORKER_SHUTDOWN_TIMEOUT_MS` (default `30000`)
  - `HEALTH_PORT` (default `3003`), `LOG_LEVEL` (`info`)

## Verification & Smoke Tests

```bash
# 1. Verify Redis eviction policy (BullMQ only — MUST be noeviction)
redis-cli -u "$QUEUE_REDIS_URL" CONFIG GET maxmemory-policy

# 2. Run unit & integration tests (enqueue -> process -> retry -> DLQ -> replay)
pnpm typecheck && pnpm test

# 3. Start worker and verify health endpoints
curl -sf http://localhost:3003/health/live
curl -sf http://localhost:3003/health/ready
```

## Common Failure Modes & Rollback

- **Silent job loss on Redis (`allkeys-lru`):** BullMQ metadata gets evicted under memory pressure. Always isolate queues onto a Redis instance with `maxmemory-policy noeviction` and AOF enabled.
- **Stalled jobs from long CPU-bound handlers:** Offload heavy CPU work to sandboxed worker threads or keep job lock durations (`lockDuration`) above worst-case execution time.
- **Duplicate side effects on retry:** Never rely on at-most-once delivery; enforce idempotency keys in downstream DB/APIs.
- **Rollback:** Pause queue consumption (`queue.pause()`), roll back worker container image, inspect any failed jobs in DLQ, and resume consumption.
