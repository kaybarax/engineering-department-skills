---
name: idempotency-durable-operations
description: "Use when retries, double clicks or crashes cause duplicate charges, orders or emails or lost work: idempotency keys, outbox, inbox, fencing leases, crash recovery, resumable batches, durable workflows."
license: Apache-2.0
metadata:
  department: data-databases-workers
  requires: agent-working-agreement engineering-contract software-engineering-architecture-patterns
  last-verified: "2026-11-29"
---

# Idempotency & Durable Operations

## Purpose & When to Use

Make any operation safe to repeat and safe to crash in the middle, and prove it by killing the process at every step. Queue engines: `async-queue-workflow-service`. Email send order: `notifications-email-service`. Money posting: `billing-payments-service`. Schema changes and backfills: `database-migration-safety`. Lost data: `backup-restore-disaster-recovery`.

**Limit, say it plainly to the user:** exactly-once across an external system that offers neither an idempotency key nor a lookup is impossible. After a crash between sending and recording, nobody can know. Choose at-least-once (may repeat) or at-most-once (may be lost), or stop for a person. A lookup narrows the gap; it closes it only if "not found" is final.

## Architecture & Design Pattern Mandate

Before designing or changing code, consult [software-engineering-architecture-patterns](../software-engineering-architecture-patterns/SKILL.md) (architectures, design patterns) and [software-engineering-principles](../software-engineering-principles/SKILL.md), and look for existing code to reuse first.

**Usually fits here:**

Take the first row that fits:

| Technique | Fits when | Does not fit when |
|---|---|---|
| Natural idempotency (`SET x = 5`, upsert, delete by id, deterministic file name) | repeating gives the same state | increments, appends, "now" in the value, late repeats overwriting newer data |
| Unique constraint on a business key | a key exists (`order_id, kind`) | callers may validly do it twice |
| Conditional write (version, `If-Match`) | editing existing state | creating; a lost reply looks like a conflict unless you re-read |
| Idempotency Key with stored response, one transaction (`runAtomic`, **Unit of Work**) | all effects are in one database | external calls inside: the rollback does not undo them |
| Idempotency Key with recorded steps (`runDurable`, **Checkpoint**) | one request, a few external calls | hours, timers, human waits |
| Transactional Outbox | database write plus event must not diverge | the caller needs the remote answer now |
| Inbox (dedupe) | at-least-once messages or webhooks, effects in your database | effects elsewhere: pass the event id on as a key |
| Checkpointed batch | many independent items | items depend on each other |
| Saga with compensation | several owners, no common transaction | a step cannot be undone: put it last, after every step that can fail |
| Durable execution engine | long, branching, timers, signals | one step and a constraint would do; nobody will run the engine |
| Reconciliation | always, beside any external effect | as the only protection |

Costs: one extra row per request, recovery work for a person in `attention`, and stored inputs that need retention rules.

**Usually wrong here:** a lease or lock without fencing; "check then insert" without a constraint; two separate writes for state and event; a workflow engine for one step (KISS).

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

Standalone (default): schema and modules in the service that owns the database. Monorepo: one package; each service has its own tables. Never share one key table between services.

## Handoff Contract

- **Consumes:** `DATABASE_URL`, verified caller identity (`identity-provider-auth-contract`), provider documentation on keys and lookup.
- **Produces:** migration, `src/durable/*`, crash tests, an effect table per operation in `docs/operations/`.
- **Next Recommended Skills:** `async-queue-workflow-service`, `database-migration-safety`, `contract-testing`, `prometheus-metrics-alerting`, `code-review-workflow`.

## Prerequisites & Latest-Version Check

PostgreSQL 14+, Node 22+, `npm view pg version`. Tested with PostgreSQL 18.7, pg 8.23.1, Node 22.22. The HTTP header is still an Internet-Draft ([-09](https://datatracker.ietf.org/doc/draft-ietf-httpapi-idempotency-key-header/)): check for a newer version or RFC. For an engine, read its current docs; see [durable-execution.md](references/durable-execution.md).

## Inputs to Confirm

Take the stated default or infer it from the project, state the assumption and continue; ask only when no safe default exists; approvals named below still hold.

1. Every side effect of the operation and its owner. For each provider: key support, **how long keys are kept**, lookup by your own reference, when "not found" is final.
2. Which is worse here: twice or not at all.
3. How long clients retry (retention must be longer), and who handles `attention`.
4. What an acknowledged write must survive: process, host, or loss of the primary.

**Stop and get a yes** (show target, exact item count, sample, effect, how repeats are prevented) before: any replay, redrive, resend, re-run or backfill; resolving an `attention` or dead outbox row; deleting keys, inbox or outbox rows; resetting a workflow; changing `synchronous_commit`, write concern or AOF settings. A replay starts with one item, checked, then a small batch.

## Step-by-Step Procedure

### Greenfield Path

1. **Crash-point analysis before code.** Fill the table in [crash-analysis.md](references/crash-analysis.md): every effect, crash before and after each, what a restart sees. Every row needs an answer.
2. Copy [assets](assets) to `src/durable/` keeping `sql`, `src` and `test` (imports depend on it), and [001_durable.sql](assets/sql/001_durable.sql) into migrations. Run the tests before adapting.
3. Call `assertDurable(pool)` at startup. Check the engine settings in [storage-durability.md](references/storage-durability.md).
4. HTTP: parse with `parseKey`; missing or invalid is 400. `caller` is tenant plus subject from the verified token, `operation` is a constant with a version (`payments.create.v1`), `fingerprint` covers method, path, query (`[...url.searchParams]`) and the parsed JSON body; it throws on values JSON cannot represent, and for uploads takes a digest of the bytes. Answers without a body (204) are stored and replayed as such. Authorize **before** replaying. Validate before claiming, so validation errors are not stored.

   | Case | Answer |
   |---|---|
   | first request | run, store status and body |
   | same key, same request, finished | stored answer, `idempotent-replayed: true` |
   | same key, still running | 409 `IDEMPOTENCY_IN_PROGRESS`, `Retry-After` |
   | same key, different request | 422 `IDEMPOTENCY_KEY_REUSED` |
   | outcome unknown | 409 `OUTCOME_UNKNOWN`; a client must not switch to a new key |
   | not executed (429, refused, rolled back) | not stored; retry with the same key |
   | permanent refusal after start | stored (external steps only; `runAtomic` rolls back and runs again) |

   Add `requestId` to error bodies at the edge. Clients create the key once per user intent, save it before sending, and reuse it on every retry. Our choice differs from Stripe v1, which also stores 500 responses.
5. External calls: only through `runDurable` steps. Throw `RetryableError` only when the effect certainly did not happen, `PermanentError` when it never will; anything else counts as ambiguous. Pass `key` and `signal` to the provider client and turn off its own retries, or make sure they reuse the key.
6. Events: `enqueue(tx, …)` in the business transaction; run `createRelay` in the worker. Consumers use `consume`, and acknowledge after it resolves. Resources where a late writer does damage call `acceptFence`.
7. Run `recoverStuck` and `purgeExpired` on a timer. Alert on: any `attention`, any `dead_at`, oldest unpublished event, oldest expired lease. Add a reconciliation job that compares provider and own records; differences alert, they are not auto-fixed.
8. Retries: one layer only, backoff with jitter, a token bucket per dependency, timeouts from measured p99.9 ([AWS](https://builder.aws.com/content/3EumjoZascWd1oZiEgL8ORlv3qE/timeouts-retries-and-backoff-with-jitter)).

### Brownfield Path

1. Discover, read-only:
   ```bash
   git grep -niE 'idempot|dedup|outbox|on conflict|insert ignore|if-match|setnx' -- ':!*.lock'
   git grep -nE 'fetch\(|axios|\.(charge|send|publish|emit|create)\(' -- '*.ts' '*.js' '*.mjs' '*.py' '*.go' | grep -iE 'pay|charge|mail|publish|emit|order'
   git grep -niE 'retry|retries|maxAttempts|p-retry|tenacity|backoff' -- ':!*.lock'
   git grep -nE 'cron|schedule\(|setInterval|@Scheduled|ack\(|deleteMessage' -- ':!*.lock'
   git grep -nE 'writeFile(Sync)?\(|os\.WriteFile|open\([^)]*.w' -- '*.ts' '*.js' '*.mjs' '*.py' '*.go'
   ```
   Then look for external calls inside an open transaction, acknowledgement before the work, random keys created inside a retry loop, and "check then insert" without a constraint.
2. Measure, with a read-only role. Duplicate effects (use the real business key and table), then missing ones:
   ```bash
   psql "$DATABASE_URL" -Xc "select order_id, kind, count(*), min(created_at), max(created_at) from payments group by 1,2 having count(*) > 1 order by 3 desc limit 50"
   psql "$DATABASE_URL" -Xc "select count(*), min(created_at) from orders o where status = 'paid' and not exists (select 1 from shipments s where s.order_id = o.id)"
   psql "$DATABASE_URL" -Xc "select pid, now() - xact_start as age, left(query, 80) from pg_stat_activity where state = 'idle in transaction' order by 2 desc"
   ```
3. Report duplicates and losses with counts. Fix forward first; repairing old data is a separate approved step.
4. Order: unique constraint (existing duplicates block it: see `database-migration-safety`) → inbox in front of one consumer → outbox for one event → key on one endpoint, optional at first, required after clients send it.

### Long operations, also by agents

Cron: a lease plus a unique row per period (`job, scheduled_for`), so a second start is a no-op. Batch: stable order, small transactions, save the cursor in the **same** transaction as the items. Webhook: verify, `consume` or store, answer 2xx, process later. Migration or backfill: `database-migration-safety`. Agent: before each command write the step, intent and target to a progress file with `writeFileAtomic`; after it, the result. On resume read the file, **inspect the real state** (provider, database, `git log`, registry) for the unfinished step, then continue. Never re-run from the start because the session was lost.

## Owned Files & Environment Contract

`migrations/*durable*`, `src/durable/**`, `docs/operations/*.md`, alert rules `rules/idempotency-durable-operations.yml`. Variables: `DATABASE_URL`, `TEST_DATABASE_URL` (throwaway; tests refuse a host other than localhost). Stored `state` and `response_body` may hold personal data: keep them small, no secrets, delete after retention.

## Verification & Smoke Tests

```bash
bash <skill-dir>/scripts/test-durable.sh src/durable --mutants   # SIGKILL at every step, parallel requests, then each protection removed
bash <skill-dir>/scripts/test-storage.sh                          # which confirmed writes survive a server kill
APP_ENV=test TEST_DATABASE_URL=postgres://postgres@127.0.0.1:55432/test node --test src/durable/test/durable.int.test.mjs   # schema applied first
```

For each adapted operation add a scenario to `child.mjs`; crash points are recorded from a first run, so new ones are covered. Count effects in a table **without** a unique constraint, or duplicates stay hidden. Then remove the protection once and show the test fail. These tests kill processes; they do not prove fsync or power-loss safety.

## Common Failure Modes & Rollback

- **Duplicate after a timeout:** the client made a new key, or an SDK retried with its own. Log keys with the request id.
- **Everything 409:** the process died; the lease ends after `leaseMs`. Do not delete the row.
- **Rows in `attention`:** look the effect up at the provider by key or reference, show the evidence, get a yes, then record the outcome.
- **Lease without fencing:** a paused process wakes up and writes. Check the token where the write happens.
- **Steps renamed during a deploy:** open keys go to `attention`. Use a new operation version; keep the old flow until it drains.
- **Rollback:** stop the relay and workers, deploy the previous version, keep all `durable` tables. Dropping keys re-opens the duplicate window; drop them only after the longest client retry window and an empty outbox. Effects at providers cannot be undone by a deploy.
