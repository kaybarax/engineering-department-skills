---
name: billing-payments-service
description: "Use when adding subscriptions, hosted checkout, Stripe, Paddle or Lemon Squeezy webhooks, refunds, disputes, entitlements or a double-entry money ledger."
license: Apache-2.0
metadata:
  department: ai-agent-platform-services
  requires: agent-working-agreement engineering-contract software-engineering-architecture-patterns idempotency-durable-operations
  last-verified: "2026-11-29"
---

# Billing & Payments Service

## Purpose & When to Use

Subscriptions, one-time payments, entitlements, refunds, disputes and an auditable ledger behind one provider port.

**Scope:** only provider-hosted payment pages (Stripe Checkout or Payment Links, Paddle or Lemon Squeezy checkout). Card numbers never reach your servers or pages. If the user wants an embedded card form or to handle card numbers, stop: that changes the PCI DSS assessment and needs their compliance owner. On-chain settlement belongs to `blockchain-stablecoin-payments`, which posts into this ledger.

**The agent works in test mode only.** It never enters or reads a live key, never creates live products, prices, refunds or payouts.

## Architecture & Design Pattern Mandate

Before designing or changing code, consult [software-engineering-architecture-patterns](../software-engineering-architecture-patterns/SKILL.md) (architectures, design patterns) and [software-engineering-principles](../software-engineering-principles/SKILL.md), and look for existing code to reuse first.

**Usually fits here:**

- **Hexagonal with an Anti-Corruption Layer:** provider objects never leave the adapter.
- **Inbox** (deduplicated **Competing Consumers**): verify, store, acknowledge; a worker does the rest. Cost: entitlements follow a second or two later.
- **State sync, not event replay:** an event only says which object to read. The worker locks the **customer** the object belongs to, fetches the object's current state and writes it. Per object is not enough: invoice and subscription events change the same entitlements. Providers do not guarantee order, and Stripe's `created` has one-second resolution and must not be used for ordering ([docs](https://docs.stripe.com/webhooks)).
- **Double-entry, append-only ledger** enforced by the database, not by the service (illegal states unrepresentable).
- **Idempotency Key** on every mutating call, **Transactional Outbox**, **State** for subscription status, **Dead-Letter Queue** for poison events.

**Usually wrong here:** rebuilding state by **Event Sourcing** from provider webhooks (unordered, incomplete); access granted on the success URL; a **Saga** where one transaction covers it; floating-point money.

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

- **Standalone (default):** own service and schema, port 3014. **Monorepo:** `apps/billing`, or a module with its own schema.
- **Greenfield:** schema and tests first, then one provider. **Brownfield:** read-only audit, then inbox, then ledger, then switch reads.

## Handoff Contract

- **Consumes:** PostgreSQL 15+ (`postgresql-migrations-orm`), `tenant_id` and `sub` claims (`identity-provider-auth-contract`), jobs and outbox (`async-queue-workflow-service`).
- **Produces:** `billing` schema, provider adapter, webhook route, entitlement read API, reconciliation job, outbox events `billing.entitlement_updated`, `billing.payment_failed`, `billing.refunded`, `billing.dispute_opened`.
- **Next Recommended Skills:** `notifications-email-service`, `database-migration-safety`, `audit-logging-rbac-service`, `prometheus-metrics-alerting`.

## Prerequisites & Latest-Version Check

`npm view stripe version` (23.2.0 on 2026-11-29). Pin the SDK and its API version, and set the same version on the webhook endpoint. Read the changelog before moving either: for example `current_period_end` now sits on subscription items.

| Provider | Authenticity | Event key |
|---|---|---|
| Stripe | `Stripe-Signature`, 5-minute tolerance | `event.id` |
| Paddle | `Paddle-Signature` `ts=..;h1=..`, HMAC-SHA256 over `ts:body`; several `h1` values possible | `event_id` (the field in the Paddle SDK 3.12.0 payload type) |
| Lemon Squeezy | `X-Signature`, HMAC-SHA256 hex of the body | none documented: use SHA-256 of the raw body |
| On-chain | confirmations read from your own node | `chainId:txHash:logIndex` |

Lemon Squeezy retries only three times, so reconciliation is required there.

## Inputs to Confirm

Take the stated default or infer it from the project, state the assumption and continue; ask only when no safe default exists; approvals named below still hold.

1. Provider, and whether a merchant of record should carry tax.
2. Seat, tier, usage, one-time or mixed; who pays: user or tenant.
3. What `past_due`, `unpaid` and `paused` mean for access, and the grace period.
4. Refund and dispute policy: who approves, and does access end.
5. Chart of accounts, confirmed by whoever does the bookkeeping. This skill is not accounting or tax advice.

## Step-by-Step Procedure

### Greenfield Path

1. Copy [assets/sql/](assets/sql/) into migrations. Run `scripts/test-ledger.sh` on the copy. The service connects as a role that does not own the schema (`002_grants.sql`).
2. Copy [live-key-guard.mjs](assets/src/live-key-guard.mjs), [stripe-webhook.mjs](assets/src/stripe-webhook.mjs) [event-worker.mjs](assets/src/event-worker.mjs), [billing.test.mjs](assets/src/billing.test.mjs) and [event-worker.int.test.mjs](assets/src/event-worker.int.test.mjs) to `src/billing/`, with `idempotency-durable-operations` in `src/durable/`; convert to the project's language only with the tests passing before and after.
3. Port: `createCheckout`, `createPortal`, `fetchObject`, `cancel`, `refund`, `verifyWebhook`. Every mutating call carries a deterministic idempotency key. Price comes from the server's plan catalogue, never from the client. The success URL grants nothing.
4. Worker: [event-worker.mjs](assets/src/event-worker.mjs), statements in [queries.sql](assets/sql/queries.sql): claim (attempt and lease committed first) → resolve customer → lock customer → fetch → write subscription, entitlements, ledger, outbox (`enqueue`) and `processed` in one transaction. A failure or a crash backs off and ends as `dead` with an alert; it never blocks other events. The transaction stays open across one short provider **read**; a mutating provider call inside it is forbidden. Mutating calls (`refund`, `cancel`, `createCheckout`) are `runDurable` steps of `idempotency-durable-operations`.
5. Entitlements are recomputed from subscription status; all eight Stripe statuses are handled, unknown status means no access and an alert.
6. Money: `bigint` or decimal string in code, `NUMERIC(78,0)` in the database, exponent from `billing.assets`. A test fails on any `number` in the money path.
7. Reconciliation job: daily, compare every non-final subscription and the provider's balance transactions with the ledger; differences alert, they are not auto-corrected.
8. **Approval stop: go-live.** A person enters live keys, creates live products and the live endpoint, sets `BILLING_ALLOW_LIVE=true`, and makes the first live payment and refund.

### Posting rules (assets and expenses are debit-normal)

| Event | Debit | Credit |
|---|---|---|
| Charge | `provider_clearing` gross | `revenue` (or `deferred_revenue`) and `tax_payable` |
| Provider fee | `fees` | `provider_clearing` |
| Refund (full or part) | `refunds` (and `tax_payable` part) | `provider_clearing` |
| Dispute funds withdrawn | `disputes_receivable`, `fees` for the dispute fee | `provider_clearing` |
| Dispute won, funds reinstated | `provider_clearing` | `disputes_receivable` |
| Dispute lost | `dispute_losses` | `disputes_receivable` |
| Payout | `bank` | `provider_clearing` |
| Mistake | exact mirror, `entry_type='reversal'`, `reverses_id` set; the database refuses anything else (a correction of part is a new `adjustment`) | |

Currency conversion goes through a `fx_clearing` account per asset, so each asset balances by itself.

**Refund:** person approves amount and payment → `refunds.create` with key `refund:<request id>` → `pending` until `refund.created`/`refund.updated` shows success → post. On `refund.failed` post nothing more, reverse if posted, notify a person: the customer still has to be paid.
**Dispute:** `charge.dispute.created` → notify a person with the evidence deadline, apply the access policy. Money is posted on `charge.dispute.funds_withdrawn` / `funds_reinstated`, the outcome on `charge.dispute.closed` (`won`, `lost`, `warning_closed`). Evidence is submitted by a person. Never refund a disputed charge automatically.

### Brownfield Path

```bash
grep -rnE "stripe|paddle|lemonsqueezy|braintree" --include='*.ts' --include='*.js' --include='*.py' --include='*.go' . | grep -v node_modules
grep -rniE "(amount|price|total|balance)[a-z_]* +(real|float|double|money)" --include='*.sql' --include='*.prisma' .
grep -rnE "constructEvent|X-Signature|Paddle-Signature|success_url|[sr]k_live_" . --include='*' -I --exclude-dir={node_modules,.git} -l
```

Report: unverified webhooks, parsed body before verification, float money, access granted on redirect, client-sent prices, keys in files (names only, recommend rotation). Then: add the inbox in front of the old handler; add the ledger and post new events; **approval stop:** backfill on a copy first, with counts and a trial balance; compare entitlements old against new for a full billing period; switch reads; remove the old path last.

## Owned Files & Environment Contract

`migrations/*billing*`, `src/billing/**` (or `apps/billing/**`), its `.env.example` block. Variables: `BILLING_PROVIDER`, `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` (or the provider's pair), `BILLING_ALLOW_LIVE`, `BILLING_SUCCESS_URL`, `BILLING_CANCEL_URL`, plus contract names `APP_ENV`, `DATABASE_URL`, `DATABASE_DIRECT_URL`, `PORT` (3014).

## Verification & Smoke Tests

```bash
bash <skill-dir>/scripts/test-ledger.sh <migrations-dir>   # throwaway PostgreSQL; breaks every rule on purpose
node --test src/billing/billing.test.mjs                   # valid, duplicate, tampered, stale, wrong mode
APP_ENV=test BILLING_SQL=<migrations-dir>/001_billing.sql node --test src/billing/event-worker.int.test.mjs   # TEST_DATABASE_URL: local throwaway; drops schema billing. Old read against new, poison, crash, lost lease
curl -s -o /dev/null -w '%{http_code}\n' -X POST http://127.0.0.1:3014/api/v1/webhooks/stripe -d '{"id":"evt_fake"}'   # must print 400
curl -sf http://127.0.0.1:3014/health/ready
```

Test mode end to end: `stripe listen --forward-to 127.0.0.1:3014/api/v1/webhooks/stripe`, then `stripe trigger checkout.session.completed`, `invoice.payment_failed`, `charge.refunded`, `charge.dispute.created`; check the rows, then `stripe events resend <id>` and confirm no new ledger row.

## Common Failure Modes & Rollback

- **Signature fails only when deployed:** a proxy or body parser changed the bytes, or the endpoint secret is from another endpoint.
- **Success page before the webhook:** show "activating" and call the same sync for that session, server side.
- **Event `dead`:** read `last_error`, fix the cause, then redrive that one row (statement 6) with approval.
- **`unbalanced`, `is closed` or `is not the mirror` errors:** the posting code is wrong. Never disable the trigger.
- **Rollback:** stop the worker (events stay `pending`), redeploy the previous image, restart. Keep all `billing` tables. Wrong postings are corrected by reversals. Live charges, refunds and payouts cannot be undone by a deploy.
