---
name: blockchain-ingestion-worker
description: "Use when indexing on-chain events or transactions into a database: block checkpoints, chain reorgs, duplicate or orphaned rows, RPC rate limits, re-ingestion, or a stuck indexer."
license: Apache-2.0
metadata:
  department: data-databases-workers
  requires: agent-working-agreement engineering-contract software-engineering-architecture-patterns database-migration-safety idempotency-durable-operations
  last-verified: "2026-11-29"
---

# Blockchain Ingestion Worker

## Purpose & When to Use

A worker that copies chain events into your database and stays correct through reorgs, restarts and RPC faults. The shipped code is EVM plus PostgreSQL; other chains and stores follow the same rules.

## Architecture & Design Pattern Mandate

Before designing or changing code, consult [software-engineering-architecture-patterns](../software-engineering-architecture-patterns/SKILL.md) (architectures, design patterns) and [software-engineering-principles](../software-engineering-principles/SKILL.md), and look for existing code to reuse first.

**Usually fits here:**

- **Checkpoint plus Unit of Work:** events, projections, block hashes and checkpoint commit together, or not at all.
- **Compensating rewind** (compensation): on a reorg, everything derived from blocks after the fork is deleted in the same transaction that moves the checkpoint back. Upserting again is not enough: it leaves rows from orphaned blocks.
- **Natural idempotency** (`idempotency-durable-operations`): the checkpoint moves in the transaction that writes the rows, keyed by block hash and log index, so no extra key store. Effects outside the database: after finality only, a second reader inserts `(chain_id, tx_hash, log_index, kind)` under a unique constraint and calls `enqueue` (**Transactional Outbox**) in the same transaction. Never from `project()`: a rewind cannot take them back.
- **Adapter** per chain; **CQRS / read models** rebuildable from the chain; **dead-letter table** for events that can never be decoded.
- Trade-off: RPC calls run inside the transaction, which keeps it open for a batch. Keep `maxRange` small.

**Usually wrong here:** **Observer** on live subscriptions alone (events are lost on restart); an in-memory cursor; effects before finality.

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

Standalone (default): its own service and container on port 3011. Monorepo: `apps/ingestion/`. One writer per chain; the advisory lock makes a second replica safe but idle.

## Handoff Contract

- **Consumes:** `DATABASE_URL`, `EVM_RPC_URL` or `RPC_URL_<chainId>`, verified contract addresses and ABIs.
- **Produces:** `src/ingest.mjs`, a schema migration, tests, health server.
- **Next Recommended Skills:** `postgresql-migrations-orm`, `deployable-service-contract`, `prometheus-metrics-alerting`, `opentelemetry-jaeger-tracing`.

## Prerequisites & Latest-Version Check

Pin `viem` and `pg`. Checked with viem 2.58.8, pg 8.23.1, PostgreSQL 17 and anvil 1.5.1.

## Inputs to Confirm

Take the stated default or infer it from the project, state the assumption and continue; ask only when no safe default exists; approvals named below still hold.

1. Chain IDs, contract addresses (verify on chain and in official docs), first block to index.
2. Confirmation depth, from the chain's finality documentation and the value at risk. Prefer the `finalized` tag when the product can wait.
3. RPC providers: range limit, request cost, archive access. Two independent providers for value-bearing data.
4. Which tables are derived from events, and whether anything outside the database (emails, payouts) reacts to them. Such effects cannot be rewound: trigger them only after finality.

**Stop and get a yes** before: a manual rewind or re-ingestion on shared data, a large backfill (RPC cost), changing `startBlock`, pointing at mainnet with a paid RPC.

## Step-by-Step Procedure

### Greenfield Path

1. Add [schema.sql](assets/schema.sql) as a migration. Copy [ingest.mjs](assets/ingest.mjs) and [its test](assets/ingest.int.test.mjs) to `src/`.
2. Write `project(db, log)`: decode and write domain rows through the given `db` client. Every table it writes has `chain_id` and `block_number` columns and is listed in `projections`. Running totals cannot be rewound by deletion: compute them from rows, or store per-block deltas.
3. Throw `PoisonEvent` only for events that can never decode. Other errors abort the batch and retry.
4. Entrypoint: validate env, build the viem client with `fallback([http(primary), http(secondary)])`, call `run(signal, …)`; `SIGTERM` and `SIGINT` abort the signal; close the pool after it returns; exit non-zero on `ReorgTooDeep`.
5. Health on `PORT`: `/health/live` 200 while running; `/health/ready` 503 unless the database answers, the RPC answers with the right chain ID, and lag is below `MAX_LAG_SECONDS`. Metrics: lag, `headBehind`, rewinds, batch time, RPC errors, dead-letter count. Alert on any rewind deeper than the confirmation depth.
6. Build the image with `deployable-service-contract`.

**Other chains.** Solana: read at `finalized` and key by signature plus instruction index. Substrate: follow finalized heads. These paths ship no code here and were not tested.
**MongoDB.** Use a replica set and one `session.withTransaction` covering delete by `blockNumber`, inserts and checkpoint. Not shipped or tested here.

### Brownfield Path

1. Discover, read-only:
   ```bash
   git grep -nE 'getLogs|queryFilter|watchEvent|setInterval|lastProcessedBlock|lastBlock|process\.exit' -- '*.ts' '*.js' '*.mjs'
   psql "$DATABASE_URL" -Xc "select count(*) - count(distinct (tx_hash, log_index)) as duplicates from <events_table>"
   ```
   Sample recent stored block hashes and compare them with `cast block <n> --field hash --rpc-url <url>` to find orphaned rows.
2. Report: in-memory cursors, overlapping timers, upsert-only reorg handling, rows without block number or hash.
3. Add the missing columns and block table first (`database-migration-safety`), run the new loop into shadow tables, compare counts and sums over a fixed range, then switch readers.

### Everyday operation

Re-ingest from block N: stop the worker, take a backup, get approval, call `rewindTo(N - 1n)`, start it. Dead-lettered events: fix the decoder, deploy, then rewind to before the earliest one. Lowering `startBlock` does nothing once a checkpoint exists.

## Owned Files & Environment Contract

`src/ingest.mjs`, `src/ingest.int.test.mjs`, the schema migration, the entrypoint and health server. Variables: `DATABASE_URL`, `PORT` (3011), `EVM_RPC_URL` (one chain) or `RPC_URL_<chainId>` (several), the second provider in `EVM_RPC_FALLBACK_URL` or `RPC_FALLBACK_URL_<chainId>`, `START_BLOCK` or `START_BLOCK_<chainId>`, `CONFIRMATIONS`, `MAX_BLOCK_RANGE`, `INGESTION_INTERVAL_MS`, `MAX_LAG_SECONDS`. RPC URLs often contain keys: treat them as secrets and never log them.

## Verification & Smoke Tests

On a disposable database and node (the test works in its own schema and changes the node's chain):

```bash
anvil --port 18545 &                                   # or the Foundry container
APP_ENV=test ANVIL_RPC_URL=http://127.0.0.1:18545 node scripts/destructive-guard.mjs --url-env TEST_DATABASE_URL --url-env ANVIL_RPC_URL -- node --test src/ingest.int.test.mjs   # 10 tests
curl -sf "http://127.0.0.1:${PORT:-3011}/health/ready"
```

The tests force a real reorg by snapshot and revert, and cover lagging nodes, rerun, failed batch, poison event, two replicas, wrong chain, too-deep reorg, projection rewind and manual rewind. Prove they can fail: remove the `DELETE` in `rewind`, or the `head < last` line in `step`, and see tests fail.

## Common Failure Modes & Rollback

- **`ReorgTooDeep`:** usually the RPC serves another network or a stale node. Check the endpoint before raising `keepBlocks`.
- **`headBehind` in step results:** the node is behind the checkpoint and nothing is rewound. Short: a lagging replica. Lasting: the endpoint is stuck or serves another history; check it, then `rewindTo` with approval if the chain really was shortened.
- **"chain changed while reading" repeats:** a load-balanced RPC answers from nodes at different heads. Raise confirmations or pin a node.
- **429 or range too large:** lower `MAX_BLOCK_RANGE`. Each block costs one header request.
- **Rollback:** stop with `SIGTERM`, deploy the previous image digest. Rows written by a bad decoder stay until `rewindTo`. Remove the skill by deleting the owned files; drop tables only with approval.
