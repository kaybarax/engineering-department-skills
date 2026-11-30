---
name: notifications-email-service
description: "Use when the app must send email, push or in-app notifications, handle bounces, complaints, unsubscribe and preferences, or stop double sends."
license: Apache-2.0
metadata:
  department: ai-agent-platform-services
  requires: agent-working-agreement engineering-contract software-engineering-architecture-patterns idempotency-durable-operations
  last-verified: "2026-11-29"
---

# Notifications & Email Service

## Purpose & When to Use

Transactional email, push and in-app messages sent from a queue, with a delivery ledger, suppression, preferences, one-click unsubscribe and verified provider webhooks. Not for campaign tools or the live socket itself (`realtime-websockets-sse`).

## Architecture & Design Pattern Mandate

Before designing or changing code, consult [software-engineering-architecture-patterns](../software-engineering-architecture-patterns/SKILL.md) (architectures, design patterns) and [software-engineering-principles](../software-engineering-principles/SKILL.md), and look for existing code to reuse first.

**Usually fits here:**

- **Event-driven, Hexagonal:** producers emit events; `EmailProviderPort`, `PushProviderPort` and `InAppStorePort` hide vendors (**Adapter** each). Cost: delivery is asynchronous.
- **Claim-first delivery ledger** (**Idempotency Key**, lease): insert, claim, commit, call, record. This is the only send order ([send-protocol.sql](assets/sql/send-protocol.sql)). It is the set-based form of `runDurable` in `idempotency-durable-operations` for many sends; do not add a second key store around it. Webhook events use `provider_events` as the inbox because their ids are text.
- **Honest delivery semantics:** exactly-once does not exist across a provider call. With provider idempotency keys (Resend: `Idempotency-Key`, kept 24 hours) retry is safe inside the window, which starts at the first call and is checked **at the claim**; after it, or without keys, a crash leaves `unknown`, which is never resent automatically.
- **Registry** of templates: each template has a payload schema, subject, HTML and plain text.
- **State**, forward only, for delivery status.

**Usually wrong here:** sending inside an HTTP handler; SDK **Retry** on top of the ledger (duplicates); a **Bridge** of message kinds and channels before two of each exist.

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

- **Standalone (default):** HTTP (inbox, preferences, webhooks, unsubscribe) plus worker, port 3013. **Monorepo:** `apps/notifications`.
- **Greenfield:** Mailpit and one template first. **Brownfield:** move one template at a time behind the port.

## Handoff Contract

- **Consumes:** queue (`async-queue-workflow-service`), PostgreSQL 15+, event schemas (`openapi-asyncapi-contracts`).
- **Produces:** `notifications` schema, adapters, templates, worker, webhook and unsubscribe routes, `rules/notifications-email-service.yml` for `prometheus-metrics-alerting`.
- **Next Recommended Skills:** `realtime-websockets-sse`, `internationalization`, `dns-domain-cutover`, `deployable-service-contract`.

## Prerequisites & Latest-Version Check

`npm view <package> version` for the chosen ones: `resend`, `postmark`, `@aws-sdk/client-sesv2`, `nodemailer`; `firebase-admin`, `expo-server-sdk`, `web-push`; `sns-validator` (AWS). React Email: use `react-email` and `@react-email/render`; `@react-email/components` is marked deprecated on npm. Local mail: Mailpit; MailHog has had no release since 2020.

## Inputs to Confirm

Take the stated default or infer it from the project, state the assumption and continue; ask only when no safe default exists.

1. Channels, provider, sending domain, and who controls its DNS.
2. Categories, and which are mandatory (security, legal). Marketing needs recorded consent: ask who owns that decision.
3. Retention for recipient addresses and message content.
4. Expected volume and provider cost.

## Step-by-Step Procedure

### Greenfield Path

1. Start Mailpit: [compose.mailpit.yml](assets/compose.mailpit.yml). `APP_ENV` other than `production` uses SMTP to Mailpit; a real provider there also needs every recipient on `EMAIL_ALLOWLIST`. Unset `APP_ENV` sends nothing.
2. Copy [assets/sql/](assets/sql/) into migrations and run `scripts/test-send-protocol.sh` on the copy.
3. Request schema: `idempotencyKey`, `tenantId`, `recipientId`, `channel`, `category`, `templateId`, `locale`, `payload`. The address is looked up at send time. Never put tokens or passwords in the queue payload or logs; a reset link is created by the worker.
4. Adapters return `accepted(id)`, `refused` (429, connection refused: certainly not sent), `permanent` or `ambiguous` (timeout, reset, 5xx). `ambiguous` stays `sending` for the sweeper. SDK retries are off. Run the sweeper (4), suppression (7) and the due list (8) on a timer. `window`: the provider's documented key retention minus one hour, `0 seconds` if it has no keys.
5. Push: tokens are stored per device; a provider "unregistered" answer deactivates the token.
6. Webhooks: copy [verify-webhook.mjs](assets/src/verify-webhook.mjs). Verify on raw bytes, store in `provider_events`, answer 2xx, process later. Status only moves forward: a late `delivered` never replaces `bounced` or `complained`. Hard bounce suppresses for all tenants; complaint and unsubscribe per tenant.

| Provider | Authenticity |
|---|---|
| Resend | Svix signature, 5-minute tolerance |
| Postmark | **not signed** ([docs](https://postmarkapp.com/developer/webhooks/webhooks-overview)): HTTP Basic over HTTPS, plus published IP ranges |
| SES | through SNS: signature version 2, certificate host, exact topic ARN ([docs](https://docs.aws.amazon.com/sns/latest/dg/sns-verify-signature-of-message.html)). **Topics sign with version 1 (SHA-1) by default, which `verifySns` refuses**, so set version 2 first |

   SES, with approval (it changes the topic), before subscribing the endpoint ([docs](https://docs.aws.amazon.com/sns/latest/dg/sns-verify-signature-of-message-configure-message-signature.html)):
   ```bash
   aws sns set-topic-attributes --topic-arn "$SNS_TOPIC_ARN" --attribute-name SignatureVersion --attribute-value 2
   aws sns get-topic-attributes --topic-arn "$SNS_TOPIC_ARN" --query 'Attributes.SignatureVersion' --output text   # must print 2
   ```
   Pending subscription confirmations signed before the change are refused: request the confirmation again.
7. Unsubscribe: copy [unsubscribe.mjs](assets/src/unsubscribe.mjs). Required for every category that is not mandatory. Route `/api/v1/unsubscribe` is public (and allowed without a token at the gateway), has no cookies, CSRF check, login or redirect; GET never unsubscribes. Both headers must be in the DKIM `h=` list (check a received message).
8. **Approval stop: DNS.** SPF, DKIM, DMARC records are shown, then applied by the domain owner.
9. **Approval stop: first real send,** to the user's own address, then to a small share, watching bounce and complaint rates.

### Brownfield Path

```bash
grep -rnE "nodemailer|resend|postmark|client-ses|sendgrid|firebase-admin|expo-server-sdk" --include='*.ts' --include='*.js' --include='*.py' --include='*.go' . | grep -v node_modules
grep -rniE "List-Unsubscribe|bounce|complaint" --include='*.ts' --include='*.js' --include='*.py' . | grep -v node_modules
```

Report: sends inside HTTP handlers, no key, unverified webhooks, no suppression. **Import the provider's existing suppression list before the first send through the new path.** Then one template at a time; never run old and new senders for the same template.

## Owned Files & Environment Contract

`src/notifications/**` (or `apps/notifications/**`), its migrations, its `.env.example` block.
`NOTIFICATION_EMAIL_PROVIDER` (`smtp` default, `resend`, `postmark`, `ses`), `EMAIL_FROM_ADDRESS`, `EMAIL_REPLY_TO`, `EMAIL_ALLOWLIST`, `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, provider key, `EMAIL_WEBHOOK_SECRET`, `UNSUBSCRIBE_SECRET` (32+ bytes), `UNSUBSCRIBE_BASE_URL`, `SNS_TOPIC_ARN` (SES), `PUSH_PROVIDER`; contract names `APP_ENV`, `DATABASE_URL`, `QUEUE_REDIS_URL`, `PORT` (3013).

## Verification & Smoke Tests

```bash
bash <skill-dir>/scripts/test-send-protocol.sh <migrations-dir>     # duplicates, parallel claims, crash, key window, refusals, suppression
node --test src/notifications/notifications.test.mjs                # tampered, replayed, wrong key, forged unsubscribe
curl -sf 'http://127.0.0.1:8025/api/v1/search?query=subject:smoke-1' | jq -e '.messages_count == 1'   # after enqueuing smoke-1 twice
curl -s -o /dev/null -w '%{http_code}\n' -X POST http://127.0.0.1:3013/api/v1/webhooks/email -d '{}'        # must print 401
curl -sf http://127.0.0.1:3013/health/ready
```

`notifications.test.mjs` is [shipped](assets/src/notifications.test.mjs). Its tampered case signs a body correctly and then changes one field; an unsigned request alone does not test a signature.

## Common Failure Modes & Rollback

- **Rows stuck in `unknown`:** look the message up at the provider by delivery id, then set the status by hand with approval.
- **Unsubscribe clicked by scanners:** something unsubscribes on GET. Use the shipped handler.
- **One-click button missing in clients:** DKIM does not cover the headers, or the URL is not HTTPS.
- **Rollback:** stop the worker, redeploy the previous image, keep all tables, restart. Sent mail cannot be recalled. Keep old `UNSUBSCRIBE_SECRET` values accepted, and keep serving unsubscribe paths that sent mail already contains.
