---
name: blockchain-stablecoin-payments
description: >-
  Design and implement stablecoin payment workflows (USDC/USDT/EURC) with payment intents, on-chain
  settlement verification, refund/cancel/expiry policies, double-entry backend reconciliation, and
  REST/GraphQL checkout flows.
---

# Blockchain Stablecoin Payments

## Purpose & When to Use

Use this skill to build or harden production stablecoin payment capabilities (e.g., USDC, EURC, PYUSD across EVM L2s or Solana). It establishes a deterministic payment intent lifecycle, on-chain settlement & receipt tracking, refund/expiry state machines, double-entry ledger reconciliation, and thin REST/GraphQL checkout flows decoupled from raw chain RPC calls.

## Architecture & Design Pattern Mandate

> **Mandatory Companion:** Follow [`software-engineering-architecture-patterns`](../software-engineering-architecture-patterns/SKILL.md). Before writing or modifying files, **explicitly state to the user which architecture and design patterns you are applying and why**, including key trade-offs.

- **Default Architecture:** **Ports & Adapters (Hexagonal) + Event-Driven Reconciliation** — keep payment intent state transitions, ledger entries, and refund policies in the domain core, while isolating chain settlement adapters (`viem`/`ethers`, `@solana/web3.js`), fiat/PSP webhooks, and persistence behind ports.
- **Recommended Design Patterns:**
  - **State Machine Pattern:** Enforce strict payment intent transitions (`CREATED` -> `AWAITING_FUNDS` -> `CONFIRMING` -> `SETTLED` | `UNDERPAID` | `OVERPAID` | `EXPIRED` | `CANCELLED` -> `REFUND_PENDING` -> `REFUNDED`).
  - **Idempotency Key + Outbox Pattern:** Require `Idempotency-Key` on intent creation and refund execution; emit `PaymentSettled` / `PaymentRefunded` events via transactional outbox to guarantee exactly-once downstream fulfillment.
  - **Double-Entry Ledger Pattern:** Record every confirmed transfer, fee, underpayment adjustment, and refund as immutable debit/credit journal entries in integer base units (`bigint` / 6-decimal USDC micro-units — never floating point).
  - **Strategy Pattern:** Abstract settlement rails (direct ERC-20 `transfer`, EIP-3009 `transferWithAuthorization`, Permit2, or Solana SPL `transferChecked`) behind a `SettlementRailStrategy`.

## Topology & Execution Mode

- **Standalone (Default):** Independent payment service (`src/`, `Dockerfile`, `.env.example`, `/health/ready`) exposing REST and/or GraphQL endpoints, paired with a chain-watcher worker or webhook consumer.
- **Monorepo (Optional):** Lives as a service (`apps/payments/` or `apps/api/src/payments/`) plus shared payment DTOs/schemas in a shared package without hardcoding org-specific package names.
- **Greenfield Mode:** Scaffolds payment intent domain model, state machine, DB migrations (intents, receipts, ledger entries, refunds), settlement verifier, REST & GraphQL resolvers, expiry sweeper, and reconciliation job.
- **Brownfield Mode:** Run a **read-only discovery audit** first (inspect existing checkout flows, token decimals handling, RPC confirmation logic, webhook handlers, and DB tables). Report gaps (e.g., floating-point math, missing confirmation depth, trusting client-submitted `txHash` without verifying `to`, `token`, `amount`, and `status`). Adopt incrementally via an additive `payments` module or Strangler Fig behind the API gateway.

## Handoff Contract

- **Consumes:**
  - Database connection (`DATABASE_URL` or `MONGODB_URI`), treasury/merchant deposit address(es), allowlisted stablecoin token contracts per chain, and RPC endpoints.
  - Optional indexed transfer events from `blockchain-ingestion-worker` and screening hooks from `blockchain-compliance-identity`.
- **Produces:**
  - Payment intent & receipt API (`POST /payments/intents`, `GET /payments/intents/:id`, `POST /payments/intents/:id/cancel`, `POST /payments/intents/:id/refund`) and GraphQL schema (`createPaymentIntent`, `paymentIntent`, `paymentStatusUpdated`).
  - Double-entry reconciliation ledger, expiry sweeper job, and merchant settlement receipts.
- **Next Recommended Skills:** `blockchain-ingestion-worker`, `blockchain-account-abstraction`, `blockchain-compliance-identity`, `gateway-graphql-mobile-bff`, `opentelemetry-observability`.

## Prerequisites & Latest-Version Check

Before installing packages, **verify the latest stable versions on the web** (npm / chain docs):
- Chain SDKs: `viem` (EVM ERC-20/EIP-3009/Permit2) and/or `@solana/kit` / `@solana/spl-token`
- Validation & money math: `zod` (strict payload/env validation); native `BigInt` or `decimal.js` for display formatting only
- Verify official canonical token contract addresses (e.g., Circle native USDC vs. bridged `USDC.e`) per target chain before hardcoding allowlists.

## Inputs to Confirm

1. **Supported chains & assets:** Which networks (e.g., Base, Polygon, Arbitrum, Ethereum, Solana) and canonical stablecoins (USDC, EURC, USDT)?
2. **Settlement rail:** Direct ERC-20/SPL transfer to unique deposit/memo reference, EIP-3009 gasless authorization, or smart-contract checkout router?
3. **Underpayment/overpayment & expiry policy:** Default intent TTL (e.g., 15–30 minutes), confirmation depth per chain, and automated vs. manual refund rules?
4. **API surface:** REST only, GraphQL only (e.g., mobile BFF), or both?

## Step-by-Step Procedure

### Path A: Greenfield

1. **Define canonical token registry & money types (`src/config/tokens.ts`):**
   - Map `{ chainId, symbol, contractAddress, decimals, minConfirmations }` from validated config; reject unknown or bridged lookalike token addresses.
   - Represent all amounts in integer minor units (`amountMinor: bigint`, e.g., `10_000_000n` = `10.000000 USDC`).
2. **Implement Payment Intent domain & state machine (`src/domain/payment-intent.ts`):**
   - Persist `{ id, idempotencyKey, merchantId, chainId, tokenAddress, expectedAmountMinor, receivedAmountMinor, recipientAddress, memoOrReference, status, expiresAt, txHash, settledAt }`.
   - Guard all transitions via an explicit transition table; reject illegal transitions with `409 Conflict`.
3. **Implement on-chain settlement verifier & receipt tracker (`src/services/settlement-verifier.ts`):**
   - Never trust client-claimed payment completion. Independently fetch the transaction receipt from RPC or `blockchain-ingestion-worker`, decode `Transfer(from, to, value)` (or SPL `transferChecked`), verify `tokenAddress`, `to === expectedRecipient`, `confirmations >= minConfirmations`, and `receipt.status === success`.
   - Handle `UNDERPAID` (keep open until `expiresAt` or flag for partial refund) and `OVERPAID` (settle intent and open an excess-refund record).
4. **Implement expiry sweeper & refund policy (`src/services/expiry-sweeper.ts`, `src/services/refund-service.ts`):**
   - Periodically transition expired `AWAITING_FUNDS` intents to `EXPIRED`; if funds arrive post-expiry, mark `LATE_PAYMENT` and route to refund/manual review rather than silent loss.
   - Enforce refund caps (`sum(refunds) <= receivedAmountMinor`), require idempotency keys, and support treasury signing via multisig/MPC/HSM (never hot private keys in app code for production).
5. **Build double-entry reconciliation job (`src/services/reconciliation.ts`):**
   - Periodically compare sum of confirmed on-chain treasury balance deltas against internal ledger journal totals; alert immediately on any non-zero drift.
6. **Expose REST & GraphQL checkout flows (`src/api/rest/`, `src/api/graphql/`):**
   - REST (web checkout): `POST /v1/payments/intents`, `GET /v1/payments/intents/:id`, `POST /v1/payments/intents/:id/refund`.
   - GraphQL (mobile BFF): `createPaymentIntent` mutation, `paymentIntent(id)` query, and polling/subscription status updates returning QR payload (`ethereum:<token>@<chainId>/transfer?...` or Solana Pay URL).

### Path B: Brownfield

1. **Read-only audit:** Inspect existing token transfer verification, amount storage types, confirmation checks, and refund/expiry flows.
2. **Report findings:** Highlight floating-point currency bugs, missing `Transfer` log verification, lack of idempotency keys, or unhandled late/underpaid transfers.
3. **Incremental adoption:** Introduce integer minor-unit columns and the `payment_intents` + `ledger_entries` tables first; wrap existing verification in the strict receipt verifier; enable reconciliation alerts in shadow mode before enforcing cutover.

## Owned Files & Environment Contract

- **Owned files:** `src/config/tokens.ts`, `src/domain/payment-intent.ts`, `src/services/{settlement-verifier,expiry-sweeper,refund-service,reconciliation}.ts`, `src/api/{rest,graphql}/*`, `migrations/*`, `Dockerfile`, `.env.example`.
- **Environment variables:**
  - `DATABASE_URL` or `MONGODB_URI`, `PORT` (default `3003`)
  - `PAYMENT_INTENT_TTL_SECONDS` (default `1800`)
  - `<NETWORK>_RPC_URL`, `<NETWORK>_USDC_ADDRESS`, `<NETWORK>_TREASURY_ADDRESS`, `<NETWORK>_MIN_CONFIRMATIONS`
  - `REFUND_SIGNER_MODE` (`sandbox` | `kms` | `multisig-queue`)

## Verification & Smoke Tests

```bash
# 1. Run unit tests (state machine, bigint math, under/overpayment, late expiry, double-entry balance)
pnpm typecheck && pnpm lint && pnpm test

# 2. Local anvil/hardhat ERC-20 mock USDC E2E settlement & idempotency check
curl -sf -X POST http://localhost:3003/v1/payments/intents \
  -H "Idempotency-Key: test-key-1" -H "Content-Type: application/json" \
  -d '{"chainId":84532,"asset":"USDC","amountMinor":"10000000"}'

# 3. Run reconciliation dry-run and assert zero ledger drift
pnpm reconcile -- --dry-run
```

## Common Failure Modes & Rollback

- **Bridged vs. native stablecoin mismatch (e.g., `USDC.e` vs. native `USDC`):** Strictly validate `tokenAddress` against an explicit per-chain allowlist; surface clear UI warnings.
- **Reorg invalidating a `SETTLED` payment:** Never settle on 0 confirmations; wait for `minConfirmations` (or L2 safe/finalized head) and handle reorg reversals via compensating ledger entries.
- **Late payment after intent expiry:** Never discard incoming funds; record `LATE_PAYMENT` in the ledger and trigger the refund workflow.
- **Rollback:** Pause new intent creation via feature flag (`PAYMENTS_ACCEPTING_NEW=false`), allow in-flight `CONFIRMING` intents to finish settlement/reconciliation, then roll back the service deployment cleanly.
