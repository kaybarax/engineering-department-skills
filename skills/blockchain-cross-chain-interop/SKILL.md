---
name: blockchain-cross-chain-interop
description: >-
  Build cross-chain interoperability and chain-abstraction services with unified chain/bridge adapter
  interfaces, deterministic finality and delay state machines, message/transfer tracking, and
  explicit bridge allowlist and risk-limit policies.
---

# Blockchain Cross-Chain Interoperability

## Purpose & When to Use

Use this skill to design and implement multi-chain asset transfers, cross-chain contract calls, and chain-abstracted user workflows (e.g., CCIP, LayerZero, Wormhole, Hyperlane, Across, CCTP). It provides a provider-agnostic bridge/messaging adapter interface, a rigorous finality & delay state machine, end-to-end message correlation, and an enforceable bridge allowlist & exposure-cap policy.

## Architecture & Design Pattern Mandate

> **Mandatory Companion:** Follow [`software-engineering-architecture-patterns`](../software-engineering-architecture-patterns/SKILL.md). Before writing or modifying files, **explicitly state to the user which architecture and design patterns you are applying and why**, including key trade-offs.

- **Default Architecture:** **Ports & Adapters (Hexagonal) + Saga / Process Manager** — isolate every bridge/messaging protocol behind a `BridgeProviderPort` and `ChainAbstractionPort`, while a durable Saga tracks source-chain finality, bridge attestation, destination execution, and failure/refund paths.
- **Recommended Design Patterns:**
  - **Adapter + Factory Pattern:** `BridgeAdapterFactory.create(provider)` normalizes quotes, fee estimation, calldata construction, and status polling across heterogeneous protocols (CCTP, Across, CCIP, LayerZero, Wormhole).
  - **Finite State Machine (FSM) Pattern:** Model every cross-chain operation with explicit finality and failure states: `QUOTED` -> `SOURCE_SUBMITTED` -> `SOURCE_CONFIRMED` -> `SOURCE_FINALIZED` -> `BRIDGE_IN_FLIGHT` -> `DEST_EXECUTED` | `DELAYED` | `FAILED_REFUNDABLE` -> `REFUNDED` | `STUCK_MANUAL_REVIEW`.
  - **Policy / Circuit-Breaker Pattern:** Enforce bridge allowlists per `(sourceChain, destChain, asset)`, per-tx/hourly volume caps, and automatic route disabling when a bridge reports paused status or elevated latency.
  - **Correlation ID Pattern:** Bind `operationId`, `sourceTxHash`, `bridgeMessageId`, and `destTxHash` in one durable record so UI, support, and reconciliation can trace every hop.

## Topology & Execution Mode

- **Standalone (Default):** Independent cross-chain router & status tracker service (`src/`, `docs/`, `Dockerfile`, `.env.example`, `/health/ready`) consumable by any web/mobile/API client.
- **Monorepo (Optional):** Shared `ChainAbstractionClient` in `packages/services/src/interop/` plus status tracker worker/API in `apps/interop/` or `apps/api/src/interop/`.
- **Greenfield Mode:** Scaffolds chain-abstraction service interface, bridge adapter interface + reference adapters (e.g., CCTP / intent bridge / general message passing), cross-chain status FSM + tracker worker, bridge risk/allowlist policy config, and finality/failure-mode docs.
- **Brownfield Mode:** Run a **read-only discovery audit** first (inspect existing bridge SDK calls, hardcoded bridge contracts, status polling, and missing timeout/refund handling). Report gaps (e.g., treating source-chain inclusion as completion, unbounded bridge exposure, single-provider lock-in, missing stuck-message alerting). Wrap existing calls behind `BridgeProviderPort` incrementally.

## Handoff Contract

- **Consumes:**
  - Multi-chain RPC endpoints and finality rules per chain.
  - Optional indexed source/destination logs from `blockchain-ingestion-worker`.
- **Produces:**
  - `ChainAbstractionService` & `BridgeProviderPort` interfaces + concrete provider adapters.
  - Cross-chain operation status API (`POST /v1/interop/quote`, `POST /v1/interop/operations`, `GET /v1/interop/operations/:id`) and durable status tracker.
  - `config/bridge-allowlist.json` risk policy and `docs/cross-chain-finality-and-risk.md`.
- **Next Recommended Skills:** `blockchain-ingestion-worker`, `blockchain-stablecoin-payments`, `blockchain-modular-rollups`, `opentelemetry-observability`.

## Prerequisites & Latest-Version Check

Before installing SDKs or configuring bridge contracts, **verify the latest stable versions & canonical contract addresses on the web**:
- Chain SDKs: `viem`, `@solana/kit`
- Protocol SDKs (install only allowlisted providers): Circle CCTP, Chainlink CCIP, LayerZero v2, Across, Wormhole, Hyperlane.
- Verify official bridge contract addresses, domain IDs, and security/audit status before adding any route to the allowlist.

## Inputs to Confirm

1. **Use case:** Native stablecoin burn-and-mint (e.g., Circle CCTP), fast intent liquidity bridge (e.g., Across), or arbitrary cross-chain contract messaging (e.g., CCIP/LayerZero/Hyperlane)?
2. **Supported routes:** Which `(sourceChain -> destChain)` pairs and assets?
3. **Finality vs. speed tolerance:** Hard finality (L1 finalized / canonical rollup challenge window) or optimistic/fast-fill with solver risk?
4. **Risk limits:** Max per-transaction value, hourly/daily volume cap per bridge, and fallback route rules?

## Step-by-Step Procedure

### Path A: Greenfield

1. **Define Chain Abstraction & Bridge Adapter interfaces (`src/ports/bridge.port.ts`):**
   - `quote(req): Promise<BridgeQuote>` (returns estimated fee, slippage, min/max arrival time, finality tier, expiry).
   - `buildTransaction(quote): Promise<UnsignedChainTx>`.
   - `getMessageStatus(op): Promise<BridgeStatusSnapshot>` (returns normalized FSM state + `destTxHash` + raw provider status).
2. **Create Bridge Risk & Allowlist Policy (`config/bridge-allowlist.json`, `src/policy/bridge-policy.ts`):**
   - Explicitly allowlist `(provider, sourceChain, destChain, asset)` tuples with `maxTxAmountMinor`, `maxHourlyVolumeMinor`, `maxExpectedDelaySeconds`, and `enabled: boolean`.
   - Reject quotes/executions for non-allowlisted routes or breached volume caps; trip circuit breaker automatically if provider failure rate exceeds threshold.
3. **Implement Cross-Chain Operation FSM (`src/domain/cross-chain-op.ts`):**
   - Persist `{ id, provider, sourceChainId, destChainId, asset, amountMinor, sender, recipient, sourceTxHash, bridgeMessageId, destTxHash, state, expectedFinalityAt, lastCheckedAt, failureReason }`.
   - Distinguish **inclusion** (1 block), **safe/confirmed**, **hard finality** (e.g., Ethereum ~13–15m, Optimistic rollup L1 exit ~7d vs. fast solver), and **destination execution**.
4. **Implement Status Tracker & Delay/Stuck-Message Watcher (`src/services/status-tracker.ts`):**
   - Poll active operations with exponential backoff until terminal state (`DEST_EXECUTED`, `REFUNDED`).
   - Transition operations exceeding `maxExpectedDelaySeconds` to `DELAYED` and emit high-priority alerts (`STUCK_MANUAL_REVIEW`) with provider explorer deep-links and retry/refund instructions.
5. **Document Failure, Delay & Finality Matrix (`docs/cross-chain-finality-and-risk.md`):**
   - Document per-chain finality times, reorg risks, bridge trust assumptions (native burn/mint vs. guardian/DVN multisig vs. ZK light client vs. optimistic intent solver), and manual recovery runbooks.

### Path B: Brownfield

1. **Read-only audit:** Inventory all bridge SDKs, hardcoded router addresses, finality assumptions, and user-facing status screens.
2. **Report findings:** Highlight unmonitored in-flight transfers, missing bridge caps/allowlists, or UI showing "Completed" on source-chain confirmation.
3. **Incremental adoption:** Introduce the `bridge-allowlist.json` policy gate and durable operation tracker in parallel, then route new cross-chain calls through `ChainAbstractionService`.

## Owned Files & Environment Contract

- **Owned files:** `src/ports/bridge.port.ts`, `src/adapters/*`, `src/policy/bridge-policy.ts`, `src/domain/cross-chain-op.ts`, `src/services/status-tracker.ts`, `config/bridge-allowlist.json`, `docs/cross-chain-finality-and-risk.md`, `.env.example`.
- **Environment variables:**
  - `DATABASE_URL`, `PORT` (default `3005`)
  - `BRIDGE_ALLOWLIST_PATH` (default `./config/bridge-allowlist.json`)
  - `<NETWORK>_RPC_URL`, `<PROVIDER>_API_KEY` (only for enabled providers)
  - `INTEROP_STUCK_ALERT_MULTIPLIER` (default `2.0`)

## Verification & Smoke Tests

```bash
# 1. Run unit tests (FSM transitions, allowlist enforcement, volume caps, circuit breaker, delay alerts)
pnpm typecheck && pnpm lint && pnpm test

# 2. Verify disallowed route is rejected with 403 and allowlisted route returns a valid quote
curl -sf -X POST http://localhost:3005/v1/interop/quote \
  -H "Content-Type: application/json" \
  -d '{"sourceChainId":8453,"destChainId":42161,"asset":"USDC","amountMinor":"50000000"}'

# 3. Verify health/readiness and circuit-breaker status
curl -sf http://localhost:3005/health/ready
```

## Common Failure Modes & Rollback

- **Source-chain reorg after fast-bridge message:** Require chain-specific safe/finalized confirmations before treating high-value transfers as irreversible.
- **Bridge paused or liquidity exhausted:** Policy engine auto-disables the degraded route and surfaces an allowlisted fallback provider or graceful "temporarily unavailable" UX.
- **Destination gas / slippage failure leaving funds stuck:** Support explicit destination-chain retry/manual-claim endpoints and automatic refund tracking for intent-based bridges.
- **Rollback:** Flip `enabled: false` on the affected route in `config/bridge-allowlist.json` (hot-reloaded or config-driven) to halt new outbound transfers while keeping the status tracker running to finish in-flight messages.
