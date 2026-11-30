---
name: async-queue-workflow-service
description: "Use when moving slow work to background jobs, adding BullMQ, pg-boss or Temporal, retries with backoff and jitter, dead-letter queues and replay, sagas, or fixing lost or duplicate jobs."
license: Apache-2.0
metadata:
  department: data-databases-workers
  requires: agent-working-agreement engineering-contract software-engineering-architecture-patterns idempotency-durable-operations
  last-verified: "2026-11-29"
---

# Async Queue & Workflow Service

## Purpose & When to Use

Durable background work outside the request path. Choose one engine:

| Engine | Choose when |
|---|---|
| pg-boss | PostgreSQL is already there. Can enqueue in your own transaction |
| BullMQ | High throughput, and a dedicated Redis with `noeviction` |
| Temporal | Multi-step or long-running sagas with compensation. Needs a Temporal server or Temporal Cloud (cost) |

## Architecture & Design Pattern Mandate

Before designing or changing code, consult [software-engineering-architecture-patterns](../software-engineering-architecture-patterns/SKILL.md) (architectures, design patterns) and [software-engineering-principles](../software-engineering-principles/SKILL.md), and look for existing code to reuse first.

**Usually fits here:**

- **Competing Consumers** (producer-consumer) with typed contracts validated at both ends.
- **Idempotency Key** and idempotent consumer. Trade-off: every engine here delivers at least once. Handlers must tolerate a repeat.
- **Dead-Letter Queue, Checkpoint** for poison and long jobs.
- **Transactional Outbox** when a database write and a job must not diverge.
- **Saga, with compensation** (orchestration) in Temporal for multi-step work.
- **Retry with backoff and jitter** at one layer, **Backpressure** by explicit concurrency.

**Usually wrong here:** a queue when the caller needs the result now; Temporal for a one-step job (a server to run for nothing); retries in the SDK and in the queue at once.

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

Standalone (default): a worker entrypoint on port 3012, sharing contracts with producers. Monorepo: `packages/queues/` and `apps/worker/`.

## Handoff Contract

- **Consumes:** `QUEUE_REDIS_URL`, `DATABASE_DIRECT_URL` or `TEMPORAL_ADDRESS`; job definitions.
- **Produces:** `src/queues/*`, worker entrypoint, dead-letter command, tests.
- **Next Recommended Skills:** `redis-caching-layer`, `postgresql-migrations-orm`, `notifications-email-service`, `deployable-service-contract`, `prometheus-metrics-alerting`.

## Prerequisites & Latest-Version Check

Pin the engine you chose; check its changelog for breaking changes. Checked with bullmq 6.7.10 and ioredis 6.1.0 on Redis 8.12, pg-boss 12.40.0 on PostgreSQL 17 (needs Node 22.12+), Temporal SDK 1.27.0 on dev server 1.32.2, zod 4.6.7.

## Inputs to Confirm

Take the stated default or infer it from the project, state the assumption and continue; ask only when no safe default exists; approvals named below still hold.

1. Engine, throughput, longest job, acceptable delay.
2. For each job: what happens if it runs twice, what is retryable, provider rate limits.
3. Who may replay dead letters. Payload privacy: prefer IDs over personal data.

**Stop and get a yes** before: replaying, draining, obliterating or pausing a shared queue (replay repeats emails and charges), changing Redis eviction or persistence, creating Temporal Cloud resources.

## Step-by-Step Procedure

### Greenfield Path

1. Copy [contracts.mjs](assets/contracts.mjs), [dlq-args.mjs](assets/dlq-args.mjs) and one engine folder ([bullmq](assets/bullmq), [pgboss](assets/pgboss), [temporal](assets/temporal)) to `src/queues/`. Remove nothing from the tests; add your job types to the contracts.
2. Engine specifics:
   - **BullMQ:** `connectQueueRedis` refuses an evicting instance (the library only warns) and reads `INFO`, so `CONFIG` may stay denied. Jitter is `backoff: { type: 'exponential', delay, jitter: 0.5 }`. Custom job IDs cannot contain `:`. The failed set is the dead-letter store. Turn on AOF.
   - **pg-boss:** `createQueue()` must run before `send()`, dead-letter queue first. `retryBackoff: true` already includes jitter. A permanent error is sent to the dead-letter queue explicitly, which loses its source queue, so `dlq.mjs` always gives a destination.
   - **Temporal:** workflow code is deterministic, side effects go in activities, every activity has a `startToCloseTimeout` and a retry limit, compensation runs in `catch`. Changing a workflow with open executions needs patching or worker versioning: look it up first. Local server: the `temporalio/temporal` image with `server start-dev --ip 0.0.0.0 --headless`; it is not for production.
3. Idempotency: apply `idempotency-durable-operations`; the queue adds no second key store. The producer chooses one `idempotencyKey` per business intent; the handler gets it unchanged on retry and on replay from the dead-letter queue. Effects in your database: `consume` (or a unique business key) in the same transaction, acknowledge after it resolves. External calls: `runDurable` with that key; it turns an unknown outcome into `attention` instead of a blind repeat, so treat `attention` as permanent, not as a retry. Database write plus job: `enqueue` of the outbox (BullMQ, Temporal) or pg-boss `db` in the transaction. Retry at one layer: turn SDK retries off.
4. Worker entrypoint: explicit concurrency; on `SIGTERM` or `SIGINT` stop taking jobs, wait up to `WORKER_SHUTDOWN_TIMEOUT_MS`, close connections. Set the orchestrator's grace period longer.
5. `/health/live` and `/health/ready` on `PORT` (ready: broker answers and the worker runs). Metrics: waiting, active, failed, oldest waiting age, duration. Alert on oldest age and dead-letter growth. Pass `traceparent` in the payload.
6. Add missing scripts to `package.json` (example for BullMQ):
   ```json
   { "dlq": "node src/queues/bullmq/dlq.mjs" }
   ```

### Brownfield Path

1. Discover, read-only:
   ```bash
   git grep -nE 'setImmediate|node-cron|setInterval|void [a-zA-Z.]+\(|bullmq|pg-boss|bee-queue|agenda|temporalio' -- '*.ts' '*.js' '*.mjs' package.json
   redis-cli -u "${QUEUE_REDIS_URL:-$REDIS_URL}" INFO memory | grep maxmemory_policy
   redis-cli -u "${QUEUE_REDIS_URL:-$REDIS_URL}" INFO persistence | grep aof_enabled
   ```
2. Report: work lost on deploy, cache and queue on one evicting Redis, handlers that are not idempotent, retries without limit.
3. Move one low-risk job type first. Keep an existing engine unless a requirement forces a change; state it. To change engine, stop new work on the old one and let it drain; do not copy jobs.

### Everyday operation

```bash
pnpm dlq list emails
pnpm dlq replay emails --limit 10          # shows what would be replayed
pnpm dlq replay emails --limit 10 --yes    # after the cause is fixed and approved
```

Use the project's own package manager. Keep payload changes backward compatible: add `schemaVersion: 2`, let workers accept both, then switch producers.

## Owned Files & Environment Contract

`src/queues/*`, the worker entrypoint. Variables: `QUEUE_REDIS_URL` (falls back to `REDIS_URL`), `DATABASE_DIRECT_URL`, `TEMPORAL_ADDRESS`, `TEMPORAL_NAMESPACE`, `TEMPORAL_TASK_QUEUE`, `PORT` (3012), `WORKER_CONCURRENCY`, `WORKER_SHUTDOWN_TIMEOUT_MS`, `QUEUE_PREFIX`.

## Verification & Smoke Tests

Against a disposable broker (tests write and delete jobs):

```bash
node --test src/queues/bullmq/queue.int.test.mjs      # QUEUE_REDIS_URL; set EVICTING_REDIS_URL or the refusal test is skipped
node --test src/queues/pgboss/queue.int.test.mjs      # DATABASE_DIRECT_URL
node --test src/queues/temporal/workflow.int.test.mjs # TEMPORAL_ADDRESS
curl -sf "http://127.0.0.1:${PORT:-3012}/health/ready"
```

They cover retry, dead letter, replay, a stable key across replay (pg-boss), permanent failure, bad payloads, duplicates (BullMQ and Temporal) and compensation. Also kill the worker mid-job once and show that the job completes after restart.

## Common Failure Modes & Rollback

- **Job never runs (pg-boss):** the queue was not created, or no worker polls it.
- **Duplicates after completion:** job-ID deduplication ends when the stored job is removed; the handler's own key is the control.
- **Stalled BullMQ jobs:** CPU-bound handlers block lock renewal; use sandboxed processors.
- **Rollback:** pause consumption with approval, deploy the previous worker digest (it must accept current payloads), resume. Delete the owned files only after queues are empty.
