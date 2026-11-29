---
name: blockchain-ingestion-worker
description: >-
  Build a long-running blockchain ingestion worker with durable block checkpoints, idempotency keys,
  reorg handling, historical backfills, RPC rate-limit retries, dead-letter queue, and /health/ready.
---

# Blockchain Ingestion Worker

## Purpose & When to Use

Use this skill to build or harden a decoupled, long-running background service that indexes on-chain events/transactions (EVM, Solana, Substrate/Polkadot, or multi-chain) into your application database. Separating ingestion from the HTTP API ensures RPC latency, rate limits, and chain reorgs never degrade user-facing requests.

## Architecture & Design Pattern Mandate

> **Mandatory Companion:** Follow [`software-engineering-architecture-patterns`](../software-engineering-architecture-patterns/SKILL.md). Before writing or modifying files, **explicitly state to the user which architecture and design patterns you are applying and why**, including key trade-offs.

- **Default Architecture:** **Event-Driven Worker + Ports & Adapters (Hexagonal)** — isolate chain-specific RPC/ABI decoding behind a `ChainIndexerPort`, keeping checkpoint persistence, retry logic, and domain projection chain-agnostic.
- **Recommended Design Patterns:**
  - **Factory + Strategy Pattern:** `ChainAdapterFactory.create(network)` returns a network-specific adapter (EVM `viem`/`ethers`, Solana `@solana/web3.js`, Substrate `@polkadot/api`) implementing a uniform `fetchRange(fromBlock, toBlock)` contract.
  - **Durable Checkpoint (Bookmark) Pattern:** Persist `{ network, lastProcessedBlock, lastBlockHash, updatedAt }` atomically after each batch so restarts resume cleanly without missing or duplicating events.
  - **Idempotent Consumer Pattern:** Enforce a deterministic unique key (`${network}:${txHash}:${logIndex}`) with `upsert` so replays, backfills, and reorgs are 100% idempotent.
  - **Exponential Backoff with Full Jitter + Circuit Breaker:** Gracefully handle RPC `429 Too Many Requests`, transient `5xx`, and failover to secondary RPC URLs.
  - **Dead-Letter Queue (DLQ):** Route poison/unparseable events into a `ingestion_dlq` collection/table with error metadata instead of stalling the block cursor forever.

## Topology & Execution Mode

- **Standalone (Default):** Independent worker repo (`src/`, `Dockerfile`, `package.json`, `.env.example`) deployable on any VPS, Kubernetes Deployment (1 replica per network/shard with leader lock), or ECS Service.
- **Monorepo (Optional):** Lives in `apps/ingestion/` in an existing workspace, consuming shared DB or blockchain contract ABIs without hardcoding org package names.
- **Greenfield Mode:** Scaffolds worker entrypoint, env validation, graceful shutdown (`SIGINT`/`SIGTERM`), HTTP health server (`/health/live`, `/health/ready`, `/metrics`), checkpoint store, chain adapter(s), backfill CLI, and DLQ store.
- **Brownfield Mode:** Run a **read-only discovery audit** first (inspect existing polling loops, DB collections, RPC config, missing checkpoints, and error handling). Report gaps (e.g., in-memory cursors lost on restart, missing confirmation depth / reorg handling, no DLQ, ungraceful `process.exit`). Refactor incrementally by introducing durable checkpoints and idempotency indexes before modifying event handlers.

## Handoff Contract

- **Consumes:**
  - Database connection (`MONGODB_URI` or `DATABASE_URL`) and contract addresses/ABIs from smart-contract deployments.
  - Primary + fallback RPC URLs per network (`<NETWORK>_RPC_URL`, `<NETWORK>_RPC_FALLBACK_URL`).
- **Produces:**
  - Standalone worker service (`src/index.ts`, `src/adapters/`, `src/services/checkpoint.ts`, `src/services/dlq.ts`, `src/services/backfill.ts`, `src/health/server.ts`, `Dockerfile`, `.env.example`).
  - Durable `ingestion_checkpoints` and `ingestion_dlq` collections/tables + indexed domain projections.
- **Next Recommended Skills:** `mongodb-migrations-seeding` or `postgresql-migrations-orm`, `opentelemetry-observability`, `docker-production-hardening`, `ci-cd-github-actions`.

## Prerequisites & Latest-Version Check

Before installing packages, **verify the latest stable versions on the web** (npm / Docker Hub):
- Runtime & logging: `node:22-alpine` (or Bun), `pino` / `winston`, `zod` (strict env validation)
- Chain SDKs (install only what is needed): `viem` (or `ethers`), `@solana/web3.js` / `@solana/kit`, `@polkadot/api`
- Database driver: `mongodb` or `pg` / `drizzle-orm`

## Inputs to Confirm

1. **Target network(s):** Which chains (e.g., Polygon, Base, Ethereum, Solana, Polkadot) and confirmation depth (`CONFIRMATIONS`, e.g., 12 blocks for EVM, `finalized` for Solana)?
2. **Persistence target:** MongoDB or PostgreSQL?
3. **Ingestion mode:** Polling block ranges (recommended default for reliability + easy backfill) or WebSocket subscription with polling fallback?
4. **Multi-replica deployment:** Single instance per network or multi-replica requiring a distributed lease/lock?

## Step-by-Step Procedure

### Path A: Greenfield

1. **Bootstrap worker & strict env validation (`src/index.ts`):**
   - Validate all required env vars at startup with `zod` (fail fast on missing DB URI or RPC URLs).
   - Wire structured JSON logging (`pino`/`winston`) and graceful `SIGINT`/`SIGTERM` shutdown that stops the polling loop, waits for the active batch to commit, closes DB connections, and exits `0`.
2. **Create durable checkpoint & DLQ schema (`src/services/checkpoint.ts`, `src/services/dlq.ts`):**
   - Store `{ network, lastProcessedBlock, lastBlockHash, status, updatedAt }` with a unique index on `network`.
   - Store poison events in `ingestion_dlq` with `{ idempotencyKey, network, blockNumber, payload, error, attempts, createdAt }`.
   - Create a unique index on the target domain collection/table for `idempotencyKey = "${network}:${txHash}:${logIndex}"`.
3. **Implement `ChainAdapter` with RPC resilience (`src/adapters/`):**
   - Enforce `safeHead = latestBlock - CONFIRMATIONS` (or `finalized` commitment) to avoid indexing unconfirmed reorgs; verify `parentHash === checkpoint.lastBlockHash` and rewind `REORG_LOOKBACK` blocks if mismatched.
   - Chunk `getLogs`/block fetches by `MAX_BLOCK_RANGE` (e.g., `1000` blocks) to respect RPC provider limits.
   - Wrap RPC calls with exponential backoff + full jitter on `429`/timeouts and automatic failover to `<NETWORK>_RPC_FALLBACK_URL`.
4. **Implement ingestion loop & backfill CLI (`src/services/ingestion.ts`, `src/services/backfill.ts`):**
   - Poll on `INGESTION_INTERVAL_MS` using a non-overlapping loop (never `setInterval` without an in-flight guard).
   - Provide a CLI command (`pnpm backfill -- --network=polygon --from=1000 --to=2000`) reusing the exact same idempotent batch processor.
5. **Expose health & readiness server (`src/health/server.ts`):**
   - `GET /health/live`: process alive (`200`).
   - `GET /health/ready`: DB connected + RPC reachable + lag within `MAX_LAG_SECONDS` (`200` or `503`).
   - Emit lag metrics (`chain_head - last_processed_block`), batch duration, RPC error count, and DLQ depth.
6. **Containerize (`Dockerfile`):** Multi-stage Node/Bun build running as non-root user with `HEALTHCHECK` against `/health/ready`.

### Path B: Brownfield

1. **Read-only audit:** Inspect existing ingestion loop, DB writes, RPC error handling, and shutdown hooks.
2. **Report findings:** Call out non-idempotent inserts, `setInterval` overlap risks, missing checkpoints/reorg guards, and missing health endpoints.
3. **Incremental hardening:** Add unique idempotency indexes and `ingestion_checkpoints` first, wrap existing RPC calls with retry/failover, add `/health/ready`, and verify existing unit/integration tests pass.

## Owned Files & Environment Contract

- **Owned files:** `package.json`, `tsconfig.json`, `Dockerfile`, `.env.example`, `src/index.ts`, `src/adapters/*`, `src/services/{checkpoint,dlq,ingestion,backfill}.ts`, `src/health/server.ts`.
- **Environment variables:**
  - `MONGODB_URI` / `DATABASE_URL` (required)
  - `PORT` (health server, default `3002`), `LOG_LEVEL` (`info`)
  - `INGESTION_INTERVAL_MS` (default `15000`), `MAX_BLOCK_RANGE` (default `1000`), `CONFIRMATIONS` (default `12`)
  - `<NETWORK>_RPC_URL` and optional `<NETWORK>_RPC_FALLBACK_URL`, `<NETWORK>_START_BLOCK`

## Verification & Smoke Tests

```bash
# 1. Typecheck, lint, and run unit tests (mocked RPC + reorg + 429 retry + DLQ)
pnpm typecheck && pnpm lint && pnpm test

# 2. Start worker against local node (Anvil/Hardhat/Solana test-validator) and probe health
curl -sf http://localhost:3002/health/live
curl -sf http://localhost:3002/health/ready

# 3. Run historical backfill twice to verify idempotency (zero duplicate records)
pnpm backfill -- --network=polygon --from=0 --to=50
pnpm backfill -- --network=polygon --from=0 --to=50
```

## Common Failure Modes & Rollback

- **RPC `429` or block range too large:** Reduce `MAX_BLOCK_RANGE`, increase backoff jitter, and configure `<NETWORK>_RPC_FALLBACK_URL`.
- **Poison event stalls cursor:** Catch deterministic decode/validation errors, persist to `ingestion_dlq`, alert, and advance the cursor only after DLQ write succeeds.
- **Duplicate processing across replicas:** Run 1 replica per network or enable a DB/Redis distributed lease before polling.
- **Rollback:** Stop the worker (`SIGTERM`), revert to the previous container image, and if a bad projection occurred, rewind `ingestion_checkpoints.lastProcessedBlock` and re-run `pnpm backfill`.
