---
name: notifications-email-service
description: >-
  Build an asynchronous, event-driven email, push, and in-app notification service with provider-agnostic
  adapters (Resend/Postmark/SES/SMTP, FCM/APNs/Expo), versioned templates, user preferences, idempotency,
  and webhook bounce/delivery tracking.
---

# Notifications & Email Service

## Purpose & When to Use

Use this skill to design and implement a dedicated, reliable notification delivery service covering transactional emails (welcome, password reset, receipts, alerts), mobile/web push notifications, and persistent in-app notifications. Decouples slow, rate-limited third-party delivery providers from core API request paths while enforcing idempotency, user opt-out preferences, and bounce/complaint suppression.

## Architecture & Design Pattern Mandate

> **Mandatory Companion:** Follow [`software-engineering-architecture-patterns`](../software-engineering-architecture-patterns/SKILL.md). Before writing or modifying files, **explicitly state to the user which architecture and design patterns you are applying and why**, including key trade-offs.

- **Default Architecture:** **Event-Driven + Hexagonal (Ports & Adapters)** — Domain producers emit typed notification events to a durable queue; the notification service evaluates user preferences and suppression lists, renders versioned templates, and dispatches through provider-agnostic channel ports (`EmailProviderPort`, `PushProviderPort`, `InAppStorePort`).
- **Recommended Design Patterns:**
  - **Adapter / Strategy Pattern:** Swap email (Resend, Postmark, AWS SES, Nodemailer/SMTP) and push (FCM, APNs, Expo Push, Web Push) providers via environment config without touching business logic.
  - **Idempotent Delivery Ledger:** Persist a unique `idempotencyKey` (e.g., `order-receipt:{orderId}:v1`) in a `notification_deliveries` table before invoking external APIs so queue retries never double-email users.
  - **Circuit Breaker + Exponential Backoff with Jitter:** Fail over or back off cleanly on provider `429`/`5xx` while immediately dead-lettering permanent `4xx` / suppressed recipients.
  - **Template Method / Registry:** Versioned, typed templates (`react-email` / MJML / Handlebars) validated against a strict `zod` schema per template ID so missing variables fail before enqueue/send.

## Topology & Execution Mode

- **Standalone (Default):** Independent `notifications-service` repo with its own HTTP/webhook server (for in-app inbox API, preference endpoints, and provider delivery/bounce webhooks), queue worker, `Dockerfile`, `.env.example`, and `/health/ready`.
- **Monorepo (Optional):** `apps/notifications/` (worker + webhook/inbox API) consuming shared event schemas from `packages/contracts/` or `packages/queues/`.
- **Greenfield Mode:** Scaffolds channel ports, provider adapters + MailHog/Mailpit local dev adapter, typed template registry, delivery/suppression ledger schema, queue consumer, and bounce/complaint webhook handler.
- **Brownfield Mode:** Run a **read-only discovery audit** first (locate inline `nodemailer`/`resend`/`ses` calls inside HTTP controllers, hardcoded HTML strings, missing unsubscribe links, and lack of bounce handling). Report findings and migrate high-volume/critical emails behind `NotificationDispatcherPort` one template at a time.

## Handoff Contract

- **Consumes:**
  - Durable job queue (`async-queue-workflow-service`: BullMQ/Redis or pg-boss/PostgreSQL).
  - Persistent database (`postgresql-migrations-orm` or `mongodb-migrations-seeding`) for delivery logs, in-app inbox, user preferences, and suppression list.
  - Typed domain events from APIs (`auth.password_reset`, `billing.invoice_paid`, `todo.reminder_due`).
- **Produces:**
  - `src/channels/email/*`, `src/channels/push/*`, `src/channels/in-app/*`
  - `src/templates/*`, `src/ledger/*`, `src/webhooks/provider-events.ts`
  - `src/worker/notification-consumer.ts`, `Dockerfile`, `.env.example`
- **Next Recommended Skills:** `async-queue-workflow-service`, `realtime-websockets-sse`, `opentelemetry-observability`, `docker-production-hardening`.

## Prerequisites & Latest-Version Check

Before installing packages, **verify the latest stable versions on the web** (npm / PyPI / provider docs):
- Email adapters: `resend`, `postmark`, `@aws-sdk/client-sesv2`, `nodemailer` (for SMTP / local MailHog or Mailpit)
- Email templating: `@react-email/components` + `@react-email/render` (or `mjml` / `handlebars`)
- Push adapters: `firebase-admin` (FCM), `expo-server-sdk`, `web-push`
- Validation & webhook verification: `zod`, `svix` (if using Resend webhooks) or provider HMAC SDK

## Inputs to Confirm

1. **Channels required:** Email only, or Email + Push (FCM/Expo/Web Push) + In-App inbox?
2. **Primary & fallback providers:** Resend, Postmark, AWS SES, or SMTP (plus local MailHog/Mailpit for dev)?
3. **Template engine:** React Email (TypeScript/JSX), MJML, or Handlebars?
4. **Compliance & preferences:** Transactional-only, or marketing/digest notifications requiring per-category opt-out and RFC 8058 `List-Unsubscribe-Post` headers?

## Step-by-Step Procedure

### Path A: Greenfield

1. **Define notification contracts (`src/contracts/notification.ts`):**
   - Schema-validate `NotificationRequest`: `idempotencyKey`, `tenantId?`, `recipientId`, `channel` (`email | push | in_app`), `category` (`transactional | digest | marketing`), `templateId`, `locale`, `payload`, and `correlationId`.
2. **Create delivery ledger, preferences & suppression schema (`src/ledger/`):**
   - `notification_deliveries`: `id`, `idempotency_key` (UNIQUE), `channel`, `template_id`, `recipient`, `provider`, `provider_message_id`, `status` (`queued | sent | delivered | bounced | complained | failed | suppressed`), `attempts`, `last_error`, `created_at`, `updated_at`.
   - `notification_suppressions`: `address` (UNIQUE), `reason` (`hard_bounce | spam_complaint | manual`), `created_at`.
   - `in_app_notifications` (if enabled): `id`, `user_id`, `title`, `body`, `action_url`, `read_at`, `created_at`.
3. **Implement provider-agnostic channel adapters (`src/channels/`):**
   - Define `EmailProviderPort.send(msg)` with concrete adapters (e.g., `ResendAdapter`, `SesAdapter`, `SmtpAdapter` for local MailHog/Mailpit).
   - Define `PushProviderPort.send(msg)` handling invalid/expired device tokens by marking them inactive in the device registry.
4. **Build versioned template registry (`src/templates/`):**
   - Pair each `templateId` with a `zod` payload schema, subject builder, HTML renderer, and plain-text fallback.
   - Include `List-Unsubscribe` and `List-Unsubscribe-Post` headers for non-transactional categories.
5. **Implement idempotent queue consumer (`src/worker/notification-consumer.ts`):**
   - Check `notification_deliveries` by `idempotencyKey`: if already `sent`/`delivered`/`suppressed`, ack and exit.
   - Check `notification_suppressions` and user category preferences (always allow mandatory security/transactional emails unless hard-bounced).
   - Render template, dispatch via adapter, persist `provider_message_id` and `status = 'sent'`.
   - Classify provider `429`/`5xx`/network timeouts as retryable; `400`/invalid-address as non-retryable (DLQ).
6. **Add provider webhook receiver (`src/webhooks/provider-events.ts`):**
   - Verify webhook cryptographic signature (HMAC / Svix) on raw request body before parsing.
   - Update `notification_deliveries.status` on `delivered`, `bounced`, `complained`; auto-insert hard bounces and spam complaints into `notification_suppressions`.
7. **Expose health & local dev tooling:**
   - `/health/live` and `/health/ready` (DB + queue broker reachable).
   - Wire local dev to MailHog (`SMTP_HOST=localhost`, `SMTP_PORT=1025`, UI `:8025`) or Mailpit so developers never send real emails in dev.

### Path B: Brownfield

1. **Read-only audit:** Grep for direct mail/push SDK calls in API handlers, check for missing `idempotencyKey`, unverified webhooks, and absent bounce suppression.
2. **Conflict & risk report:** Flag synchronous email calls blocking HTTP responses, missing plain-text fallbacks, and deliverability risks (missing SPF/DKIM/DMARC or bounce suppression).
3. **Strangler migration:** Introduce `NotificationDispatcherPort` and queue consumer, route new notification types through it first, then migrate legacy inline sends template by template.

## Owned Files & Environment Contract

- **Owned files:** `src/contracts/*`, `src/channels/*`, `src/templates/*`, `src/ledger/*`, `src/worker/notification-consumer.ts`, `src/webhooks/provider-events.ts`, `Dockerfile`, `.env.example`.
- **Environment variables:**
  - `NOTIFICATION_EMAIL_PROVIDER` (`smtp | resend | postmark | ses`), `EMAIL_FROM_ADDRESS`, `EMAIL_REPLY_TO`
  - `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS` (or `RESEND_API_KEY` / `POSTMARK_SERVER_TOKEN` / AWS SES creds)
  - `EMAIL_WEBHOOK_SECRET`, `PUSH_PROVIDER` (`fcm | expo | webpush | noop`)
  - `DATABASE_URL`, `QUEUE_REDIS_URL`, `PORT` (default `3004`)

## Verification & Smoke Tests

```bash
# 1. Run unit & template snapshot tests + idempotency tests
pnpm typecheck && pnpm test

# 2. Local dev end-to-end test against MailHog/Mailpit
# Enqueue a test email and verify delivery via MailHog API
curl -sf http://localhost:8025/api/v2/messages | jq '.total'

# 3. Verify webhook signature rejection on tampered payload (expect 401/400)
curl -i -X POST http://localhost:3004/webhooks/email \
  -H "Content-Type: application/json" -d '{"type":"email.bounced"}'

# 4. Health check
curl -sf http://localhost:3004/health/ready
```

## Common Failure Modes & Rollback

- **Duplicate emails on worker restart:** Caused by sending before recording `idempotencyKey` or lacking a `UNIQUE` DB constraint. Always insert a `pending` ledger row with `ON CONFLICT DO NOTHING` before calling the provider.
- **Domain reputation damage:** Never retry hard bounces or continue emailing users who filed spam complaints; enforce `notification_suppressions` check before every send.
- **Leaking real emails in staging/dev:** Default `NOTIFICATION_EMAIL_PROVIDER=smtp` pointing to MailHog/Mailpit, or enforce an `EMAIL_ALLOWLIST_DOMAINS` guard in non-production environments.
- **Rollback:** Pause the notification queue worker, revert the service/template deployment, inspect failed deliveries in `notification_deliveries` / DLQ, and replay safely using preserved `idempotencyKey`s.
