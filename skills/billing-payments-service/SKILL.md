---
name: billing-payments-service
description: >-
  Build a provider-agnostic SaaS billing, subscription lifecycle, entitlement, webhook idempotency, and
  double-entry invoice/receipt ledger service supporting Stripe, LemonSqueezy, Paddle, and stablecoin payments.
---

# Billing & Payments Service

## Purpose & When to Use

Use this skill to implement subscription billing, one-time payments, usage-based metering, customer portals, and authoritative entitlement state without coupling core product logic to a single payment processor. Supports **Stripe** (default), **LemonSqueezy / Paddle** (Merchant of Record), and optional **stablecoin / on-chain payments** behind a unified `PaymentProviderPort`.

## Architecture & Design Pattern Mandate

> **Mandatory Companion:** Follow [`software-engineering-architecture-patterns`](../software-engineering-architecture-patterns/SKILL.md). Before writing or modifying files, **explicitly state to the user which architecture and design patterns you are applying and why**, including key trade-offs.

- **Default Architecture:** **Hexagonal (Ports & Adapters) + Event-Driven State Machine** — Product services query a clean local Entitlement/Subscription projection; external payment processors interact strictly through provider adapters and cryptographically verified webhook ingestion.
- **Recommended Design Patterns:**
  - **Adapter / Anti-Corruption Layer (ACL):** Normalize provider-specific objects (`Stripe.Subscription`, LemonSqueezy webhooks, on-chain transfer events) into internal domain models (`Subscription`, `Invoice`, `Entitlement`) so provider quirks never leak into app code.
  - **Idempotent Webhook Inbox + Transactional Outbox:** Persist every raw webhook event ID (`UNIQUE(provider, provider_event_id)`) in a single DB transaction alongside state transitions so duplicate/out-of-order deliveries are harmless and downstream events (`billing.entitlement_updated`) emit reliably.
  - **Append-Only Ledger Pattern:** Never overwrite financial records; record charges, refunds, credits, and adjustments as immutable integer-minor-unit rows (`amount_minor`, `currency` ISO-4217 / token decimals) — **never use floating-point numbers for money**.
  - **State Machine:** Enforce valid subscription transitions (`trialing → active → past_due → canceled | paused`) with monotonic event-timestamp guards against out-of-order webhooks.

## Topology & Execution Mode

- **Standalone (Default):** Dedicated `billing-service` repo with its own PostgreSQL schema/migrations, webhook endpoint, checkout/portal API, entitlement lookup endpoint, `Dockerfile`, `.env.example`, and `/health/ready`.
- **Monorepo (Optional):** `apps/billing/` (or `apps/api/src/billing/` modular-monolith module) sharing typed entitlement/plan DTOs via `packages/contracts/`.
- **Greenfield Mode:** Scaffolds relational billing schema (customers, plans/prices, subscriptions, entitlements, immutable ledger, webhook inbox), `PaymentProviderPort` + chosen adapter(s), signature-verified webhook processor, reconciliation job, and checkout/portal endpoints.
- **Brownfield Mode:** Run a **read-only discovery audit** first (inspect existing Stripe/payment SDK calls, raw webhook handlers, client-side trust bugs, float money columns, and existing user/org tables). Report critical risks (unverified webhooks, missing idempotency, race conditions between checkout redirect and webhook) before introducing the ACL and webhook inbox incrementally.

## Handoff Contract

- **Consumes:**
  - Relational ACID database (`postgresql-migrations-orm` — strongly recommended for financial integrity).
  - User/organization identity (`auth-identity-service` or existing API `userId`/`orgId`).
  - Optional async queue (`async-queue-workflow-service`) for dunning emails, usage aggregation, and reconciliation jobs.
- **Produces:**
  - `src/domain/billing-state-machine.ts`, `src/ports/payment-provider.port.ts`
  - `src/adapters/stripe.adapter.ts` (and/or `lemonsqueezy.adapter.ts`, `stablecoin.adapter.ts`)
  - `src/webhooks/webhook-processor.ts`, `src/ledger/ledger.service.ts`
  - `src/entitlements/entitlements.service.ts`, DB migrations, `Dockerfile`, `.env.example`
- **Next Recommended Skills:** `postgresql-migrations-orm`, `notifications-email-service`, `async-queue-workflow-service`, `opentelemetry-observability`.

## Prerequisites & Latest-Version Check

Before installing packages, **verify the latest stable versions and API versions on the web**:
- Stripe: `stripe` SDK + latest pinned `apiVersion` + `stripe` CLI (`stripe listen --forward-to ...`)
- Merchant of Record (optional): `@lemonsqueezy/lemonsqueezy.js` or `@paddle/paddle-node-sdk`
- Stablecoin/on-chain (optional): `viem` (EVM) or `@solana/kit` (Solana) + verified USDC/USDT contract addresses
- Validation & precision: `zod`; integer `bigint` / `BIGINT` minor units (never JS `number` floats for currency math)

## Inputs to Confirm

1. **Payment provider(s):** Stripe (default), LemonSqueezy/Paddle (Merchant of Record for global tax/VAT), and/or stablecoin payments?
2. **Billing model:** Flat seat/tier subscriptions, usage-based/metered credits, one-time purchases, or hybrid?
3. **Billing entity:** Individual `userId` or multi-tenant `organizationId`?
4. **Tax & invoicing:** Handled by provider (Stripe Tax / MoR) or custom invoice PDF generation?

## Step-by-Step Procedure

### Path A: Greenfield

1. **Design ACID relational schema (`migrations/`):**
   - `billing_customers`: `id`, `owner_id` (UNIQUE), `provider`, `provider_customer_id` (UNIQUE), `email`, `created_at`.
   - `billing_subscriptions`: `id`, `customer_id`, `provider_subscription_id` (UNIQUE), `plan_code`, `status`, `current_period_start`, `current_period_end`, `cancel_at_period_end`, `last_event_at`, `updated_at`.
   - `billing_entitlements`: `owner_id`, `feature_key`, `limit_value`, `expires_at`, `source_subscription_id` (authoritative fast-read projection for APIs).
   - `billing_ledger_entries` (append-only): `id`, `customer_id`, `entry_type` (`charge | refund | credit | dispute | invoice_paid`), `amount_minor` (`BIGINT`), `currency` (`CHAR(3)` or token symbol), `provider_ref`, `idempotency_key` (UNIQUE), `created_at`.
   - `billing_webhook_events`: `provider`, `provider_event_id` (PRIMARY KEY), `event_type`, `payload_json`, `processed_at`, `status`.
2. **Implement `PaymentProviderPort` & adapter(s) (`src/ports/`, `src/adapters/`):**
   - Methods: `createCheckoutSession`, `createCustomerPortalSession`, `cancelSubscription`, `verifyWebhookSignature`, `fetchSubscriptionSnapshot`.
   - Pass deterministic `idempotencyKey` on every mutating provider API call (`createCheckoutSession`, `refund`, `createCustomer`).
   - For stablecoin adapters: track required block confirmations, map on-chain `txHash + logIndex` as `provider_event_id`, and never grant entitlements on unconfirmed mempool transactions.
3. **Build signature-verified, idempotent webhook pipeline (`src/webhooks/webhook-processor.ts`):**
   - Capture raw request body bytes (do NOT run JSON body parser before HMAC verification).
   - Verify signature; reject invalid signatures with `400`/`401` immediately.
   - Inside a DB transaction: insert into `billing_webhook_events` (`ON CONFLICT DO NOTHING` — if 0 rows inserted, return `200 OK` immediately as duplicate).
   - Apply state-machine transition only if `event.createdAt >= subscription.last_event_at` (or fetch fresh provider snapshot when out-of-order).
   - Recompute `billing_entitlements` and append `billing_ledger_entries` in the same transaction; emit outbox event for receipt/dunning notifications.
4. **Expose Checkout, Portal & Entitlement endpoints:**
   - Never trust client-supplied prices or `success_url` query params to grant access — resolve `plan_code` server-side from catalog config and treat webhooks (or verified server-side session lookup) as the sole source of truth.
5. **Add periodic reconciliation job (`src/jobs/reconcile.ts`):**
   - Reconcile active/past-due subscriptions against the provider API daily to self-heal missed webhooks and alert on ledger drift.

### Path B: Brownfield

1. **Read-only audit:** Inspect existing webhook routes, checkout flows, money column types, and where subscription status is checked across the codebase.
2. **Risk report:** Highlight any client-side price tampering, missing raw-body webhook signature checks, non-idempotent handlers, or float currency math.
3. **Strangler migration:** Add `billing_webhook_events` + `billing_ledger_entries` first, dual-write entitlements into `billing_entitlements`, backfill existing active subscribers via provider sync script, then switch APIs to read from `EntitlementsService`.

## Owned Files & Environment Contract

- **Owned files:** `migrations/*`, `src/domain/*`, `src/ports/*`, `src/adapters/*`, `src/webhooks/*`, `src/ledger/*`, `src/entitlements/*`, `src/jobs/reconcile.ts`, `Dockerfile`, `.env.example`.
- **Environment variables:**
  - `BILLING_PROVIDER` (`stripe | lemonsqueezy | paddle | stablecoin`)
  - `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` (or `LEMONSQUEEZY_API_KEY`, `LEMONSQUEEZY_WEBHOOK_SECRET`)
  - `BILLING_SUCCESS_URL`, `BILLING_CANCEL_URL`, `DATABASE_URL`, `PORT` (default `3005`)

## Verification & Smoke Tests

```bash
# 1. Run unit tests (state machine, integer minor-unit math, duplicate & out-of-order webhooks)
pnpm typecheck && pnpm test

# 2. Local Stripe CLI webhook replay & idempotency check
stripe listen --forward-to http://localhost:3005/webhooks/stripe
stripe trigger checkout.session.completed
stripe trigger invoice.payment_failed

# 3. Verify unsigned webhook is rejected (expect 400/401)
curl -i -X POST http://localhost:3005/webhooks/stripe \
  -H "Content-Type: application/json" -d '{"id":"evt_fake"}'

# 4. Health check
curl -sf http://localhost:3005/health/ready
```

## Common Failure Modes & Rollback

- **Webhook signature verification failing in production:** Caused by framework JSON middleware mutating the raw request body before HMAC verification. Register a raw-body parser specifically on `/webhooks/*`.
- **Race condition after checkout redirect:** User lands on `/billing/success` before the webhook arrives. Show a brief "activating subscription" polling state or perform a server-side idempotent session sync.
- **Out-of-order webhook clobbering active state:** Guard transitions with `last_event_at` or re-fetch canonical subscription state from the provider API on state conflict.
- **Rollback:** Revert service container image (keep additive DB tables/migrations intact — never drop `billing_ledger_entries` or `billing_webhook_events`), replay any failed webhooks from the provider dashboard or `billing_webhook_events` table.
