---
name: search-analytics-feature-flags
description: >-
  Implement provider-agnostic full-text search indexing (Meilisearch, Typesense, OpenSearch), privacy-aware
  product analytics event pipelines, and standardized feature flag evaluation (OpenFeature, Flagsmith, PostHog).
---

# Search, Analytics & Feature Flags

## Purpose & When to Use

Use this skill to add three high-leverage growth and product-iteration capabilities cleanly decoupled from core transactional APIs:
1. **Full-Text & Faceted Search:** Fast typo-tolerant search backed by **Meilisearch**, **Typesense**, or **OpenSearch**, synchronized asynchronously from primary databases.
2. **Privacy-Aware Product Analytics:** Typed, PII-scrubbed event tracking pipeline routed to **PostHog**, **Plausible/Umami**, or a **ClickHouse/warehouse** sink with consent enforcement.
3. **Feature Flags & Progressive Rollouts:** Standardized flag evaluation via **OpenFeature** with pluggable providers (**Flagsmith**, **PostHog**, **Unleash**, or local JSON/env fallback) for kill switches, percentage rollouts, and A/B experiments.

## Architecture & Design Pattern Mandate

> **Mandatory Companion:** Follow [`software-engineering-architecture-patterns`](../software-engineering-architecture-patterns/SKILL.md). Before writing or modifying files, **explicitly state to the user which architecture and design patterns you are applying and why**, including key trade-offs.

- **Default Architecture:** **CQRS (Read-Model Projection) + Hexagonal (Ports & Adapters)** — Core writes remain in the primary OLTP database; search indexes act as eventually-consistent read projections updated via async events/outbox, while analytics and feature flags sit behind thin, vendor-neutral ports (`SearchIndexPort`, `AnalyticsPort`, `OpenFeature Client`).
- **Recommended Design Patterns:**
  - **Event-Driven Indexing + Zero-Downtime Index Alias Swap:** Keep search indexes synced asynchronously via queue/outbox; for schema/analyzer changes, reindex into a versioned index (`items_v2`) and atomically swap the alias (`items`) without downtime.
  - **OpenFeature Standard Facade:** Evaluate all flags through the CNCF `@openfeature/server-sdk` / `@openfeature/web-sdk` API so switching between Flagsmith, PostHog, Unleash, or local file providers requires changing only provider initialization.
  - **Privacy Filter / Decorator Pattern:** Wrap analytics emission in a central PII-redaction and consent-checking pipeline so emails, tokens, and raw IPs never leak to third-party analytics sinks.
  - **Graceful Degradation / Safe Default Pattern:** Every feature flag evaluation MUST supply a safe default value; search and analytics outages MUST NEVER crash or block core API requests.

## Topology & Execution Mode

- **Standalone (Default):** Each enabled capability can run as an independent service or self-contained module (`search-indexer`, `analytics-collector`, or SDK adapters) with its own `.env.example`, `Dockerfile` (for indexer/worker), and `/health/ready`.
- **Monorepo (Optional):** Shared typed contracts in `packages/platform/` (flag keys, analytics event schemas, search DTOs) consumed by `apps/api/`, `apps/web/`, and `apps/worker/`.
- **Greenfield Mode:** Scaffolds only the requested pillar(s) (Search, Analytics, and/or Feature Flags) with local Docker Compose services (e.g., Meilisearch/Typesense, Flagsmith/local JSON flags), typed schemas, indexer worker, and smoke tests.
- **Brownfield Mode:** Run a **read-only discovery audit** first (locate slow SQL `LIKE '%...%'` queries, ad-hoc `process.env.ENABLE_*` booleans, scattered `posthog.capture`/`gtag` calls, and potential PII leaks in events). Report findings and introduce the ports incrementally without breaking existing queries or dashboards.

## Handoff Contract

- **Consumes:**
  - Primary database entities/events (`postgresql-migrations-orm` or `mongodb-migrations-seeding`).
  - Async queue (`async-queue-workflow-service`) for reliable search reindexing and analytics batching.
  - Optional telemetry (`opentelemetry-observability`) for search latency and flag evaluation metrics.
- **Produces:**
  - Search: `src/search/search.port.ts`, `src/search/adapters/*`, `src/search/indexer-worker.ts`, `src/search/reindex-cli.ts`
  - Analytics: `src/analytics/events.schema.ts`, `src/analytics/privacy-filter.ts`, `src/analytics/analytics.port.ts`
  - Feature Flags: `src/flags/flag-registry.ts`, `src/flags/openfeature-setup.ts`, `config/flags.local.json`
  - `docker-compose.platform.yml` (optional local dev), `.env.example`
- **Next Recommended Skills:** `async-queue-workflow-service`, `redis-caching-layer`, `opentelemetry-observability`, `docker-production-hardening`.

## Prerequisites & Latest-Version Check

Before installing packages or pinning Docker images, **verify the latest stable versions on the web**:
- Search: `meilisearch` (or `typesense`, `@opensearch-project/opensearch`) + matching official Docker image tag
- Feature flags: `@openfeature/server-sdk`, `@openfeature/web-sdk`, plus provider (`@openfeature/flagd-provider`, `flagsmith-nodejs`, `posthog-node`, or custom `InMemoryProvider`)
- Analytics: `posthog-node` / `posthog-js`, `@clickhouse/client` (if self-hosted warehouse), `zod`

## Inputs to Confirm

1. **Pillars to enable:** Which subset do you need now — Search, Analytics, Feature Flags, or all three?
2. **Provider preferences:**
   - Search: Meilisearch (simplest typo-tolerant default), Typesense, or OpenSearch (heavy enterprise aggregations)?
   - Analytics: PostHog (self-hosted or cloud), Plausible/Umami (cookieless web), or ClickHouse/warehouse?
   - Feature Flags: OpenFeature + Flagsmith, PostHog Flags, Unleash, or local JSON/env provider?
3. **Privacy & compliance:** GDPR/CCPA consent gating required? Strict zero-PII policy for analytics properties?
4. **Multi-tenancy:** Must search queries enforce strict `tenantId` filter isolation on every request?

## Step-by-Step Procedure

### Path A: Greenfield

1. **Search Indexing Pillar (if enabled):**
   - Define `SearchIndexPort` (`upsertDocuments`, `deleteDocuments`, `search`, `swapAlias`) and versioned index mappings (`searchableAttributes`, `filterableAttributes` including `tenantId`, `sortableAttributes`).
   - Implement an async indexer consumer listening to entity create/update/delete events (with batching and idempotent upserts by document ID).
   - Provide a zero-downtime full reindex CLI (`pnpm search:reindex -- --entity=items`) that builds `items_<timestamp>`, backfills in batches, validates document count, and swaps the alias atomically.
   - Always inject mandatory `tenantId` / authorization filters server-side — never trust raw client filter strings.
2. **Privacy-Aware Analytics Pillar (if enabled):**
   - Define a typed event catalog (`src/analytics/events.schema.ts`) using `zod` (`verb_noun` naming, e.g., `todo_created`, `checkout_started`).
   - Build `privacy-filter.ts` to strip disallowed keys (`email`, `password`, `token`, `phone`, `ip`, `authorization`) and drop non-essential events when `consent.analytics !== true`.
   - Implement `AnalyticsPort` with non-blocking batching (`flushAt`, `flushInterval`), graceful shutdown flush (`shutdown()`), and a `NoopAnalyticsAdapter` for tests/CI.
3. **Feature Flags Pillar (if enabled):**
   - Define a single typed `FlagRegistry` (`src/flags/flag-registry.ts`) listing every flag key, type (`boolean | string | number | object`), safe default, owner, and planned cleanup date (to prevent permanent flag debt).
   - Initialize `@openfeature/server-sdk` (and/or web SDK) with the chosen provider and an automatic fallback to `config/flags.local.json` in dev/test.
   - Pass structured `EvaluationContext` (`targetingKey`, `tenantId`, `plan`, `environment`) on every evaluation; add a caching/timeout guard so flag service latency never stalls requests.
4. **Wire local dev & health checks:**
   - Add local services to `docker-compose.platform.yml` (pinned image versions).
   - Expose `/health/ready` reporting degraded (non-fatal) status for optional analytics/flags while verifying required search connectivity.

### Path B: Brownfield

1. **Read-only audit:** Identify slow full-table text queries, ad-hoc env-var feature toggles, and untyped analytics calls containing potential PII.
2. **Conflict & risk report:** Flag PII exposure in analytics payloads, missing tenant filters on existing search endpoints, and stale feature flags.
3. **Incremental adoption:** Introduce `FlagRegistry` + OpenFeature wrapping existing env flags first, add PII-scrubbed `AnalyticsPort` for new events, and shadow-index into Meilisearch/Typesense before switching read traffic via a feature flag.

## Owned Files & Environment Contract

- **Owned files:** `src/search/*`, `src/analytics/*`, `src/flags/*`, `config/flags.local.json`, `docker-compose.platform.yml`, `.env.example`.
- **Environment variables:**
  - Search: `SEARCH_PROVIDER` (`meilisearch | typesense | opensearch`), `SEARCH_HOST`, `SEARCH_API_KEY`
  - Analytics: `ANALYTICS_PROVIDER` (`posthog | clickhouse | noop`), `ANALYTICS_HOST`, `ANALYTICS_API_KEY`
  - Flags: `FLAG_PROVIDER` (`local | flagsmith | posthog | unleash`), `FLAG_API_KEY`, `FLAG_HOST`

## Verification & Smoke Tests

```bash
# 1. Run unit tests (PII redaction, consent gate, flag defaults/fallbacks, tenant search filter)
pnpm typecheck && pnpm test

# 2. Verify search engine health & zero-downtime reindex CLI (Meilisearch example)
curl -sf "$SEARCH_HOST/health"
pnpm search:reindex -- --dry-run

# 3. Verify feature flag evaluation falls back safely when remote provider is unreachable
FLAG_PROVIDER=local pnpm test -- --grep "flags"
```

## Common Failure Modes & Rollback

- **Cross-tenant data leak in search:** Never pass raw user filter expressions directly to Meilisearch/Typesense/OpenSearch; always compose `tenantId = <authenticated_tenant>` as a mandatory server-side filter.
- **Search index drift from OLTP DB:** Use transactional outbox or durable queue events plus a scheduled reconciliation/reindex job.
- **Analytics SDK blocking shutdown or leaking PII:** Always run events through `privacy-filter.ts`, enforce strict timeouts, and flush on `SIGTERM`.
- **Feature flag sprawl:** Enforce `owner` and `expiresAt` metadata in `FlagRegistry` and audit stale flags quarterly.
- **Rollback:** Toggle the search/feature flag off via OpenFeature (`false` default), swap the search index alias back to the previous version (`items_v1`), or set `ANALYTICS_PROVIDER=noop` / `FLAG_PROVIDER=local`.
