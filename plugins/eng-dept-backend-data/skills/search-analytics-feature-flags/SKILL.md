---
name: search-analytics-feature-flags
description: "Use when adding full-text search, reindexing without downtime, product analytics with consent, or feature flags, kill switches and gradual rollouts."
license: Apache-2.0
metadata:
  department: ai-agent-platform-services
  requires: agent-working-agreement engineering-contract software-engineering-architecture-patterns
  last-verified: "2026-11-29"
---

# Search, Analytics & Feature Flags

## Purpose & When to Use

Three independent parts; install only those asked for: search as a read model (Meilisearch default, Typesense, OpenSearch), consented product analytics, and runtime feature flags through OpenFeature. Not for logs (`log-aggregation`), metrics (`prometheus-metrics-alerting`) or errors (`error-monitoring`).

## Architecture & Design Pattern Mandate

Before designing or changing code, consult [software-engineering-architecture-patterns](../software-engineering-architecture-patterns/SKILL.md) (architectures, design patterns) and [software-engineering-principles](../software-engineering-principles/SKILL.md), and look for existing code to reuse first.

**Usually fits here:**

- **CQRS / read models:** the primary database is the truth; the index can be rebuilt at any time. Cost: eventual consistency.
- **Blue/green index:** build beside, check, switch, keep the old one.
- **Allowlist filter** (secure by default): analytics sends only declared fields. Denylists miss new fields.
- **Facade** (OpenFeature): one file names the vendor, so it is plug and play. **Null Object** as safe default: a flag or analytics failure never fails a request.
- **Registry** of flags with owner and expiry; **Strategy** per provider.

**Usually wrong here:** a search service where PostgreSQL full-text search is enough (KISS); flags as authorisation; dual writes to database and index without an idempotent indexer.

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

- **Standalone (default):** module in the service; the indexer may be its own worker (port 3016). **Monorepo:** `packages/platform` for registry and event catalogue.
- **Greenfield / Brownfield:** below.

## Handoff Contract

- **Consumes:** entity events through the outbox (`async-queue-workflow-service`), `tenant_id` claim, consent state.
- **Produces:** search port and indexer, `flags.registry.json`, event catalogue, `scripts/verify.d/` check for flags.
- **Next Recommended Skills:** `docker-compose-local-stack`, `audit-logging-rbac-service`, `everyday-change-workflow`.

## Prerequisites & Latest-Version Check

`npm view meilisearch version`, `npm view @openfeature/server-sdk version`, provider package. Pin server images by tag and digest. Tested on 2026-11-29: Meilisearch 1.58.0, `@openfeature/server-sdk` 1.23.0.

| Engine | Zero-downtime switch |
|---|---|
| Meilisearch | no aliases: `POST /swap-indexes`, all pairs or none ([docs](https://www.meilisearch.com/docs/reference/api/indexes/swap-indexes)). Enqueued tasks are not rewritten by a swap |
| Typesense | collection alias upsert |
| OpenSearch | `_aliases` with remove and add in one request |

## Inputs to Confirm

Take the stated default or infer it from the project, state the assumption and continue; ask only when no safe default exists.

1. Which parts. 2. Engine or vendor, self-hosted or paid (state cost). 3. Is search per tenant? 4. Consent rules, retention, where analytics data is stored. 5. Who may change production flags.

## Step-by-Step Procedure

### Greenfield Path

**Search**
1. Settings file with `filterableAttributes` containing `tenantId`. Documents carry `id` and `tenantId`.
2. Server composes the tenant filter from the token claim and combines it with AND; user filters are built from typed fields, never passed as strings. If browsers query directly, use short-lived tenant tokens, never an API key. The admin key stays in the indexer.
3. Indexer: idempotent upsert and delete by id, with a version or `updated_at` check so an older event does not overwrite a newer one.
4. Rebuild: `node <skill-dir>/scripts/meili-reindex.mjs --index items --settings settings.json --input docs.ndjson --dry-run`, then without `--dry-run`. **Pause the indexer before the export and replay its queue after the swap**, or writes made during the rebuild are lost. **Approval stop** outside local and test.

**Analytics**
1. Copy [privacy-filter.mjs](assets/privacy-filter.mjs); declare every event and property. No free-text rule exists. `essential: true` needs the user's written reason.
2. Adapter behind `AnalyticsPort`, off without consent, bounded queue, short timeout, flush on SIGTERM. Turn off vendor autocapture, session recording and IP storage; the filter cannot see what a browser SDK collects by itself.
3. Deletion requests: record how a subject ID is deleted at the vendor.

**Flags**
1. Copy [flags.registry.json](assets/flags.registry.json) and [openfeature.mjs](assets/openfeature.mjs). Every flag has owner, kind, default, and an expiry unless `ops` or `permission`.
2. Context carries `targetingKey` (pseudonymous), `tenantId`, `plan`. Flags are not authorisation: the server still checks permissions. Values sent to browsers are public.
3. Runtime flags only; build-time `NEXT_PUBLIC_ENABLE_*` switches are not flags.
4. Add `scripts/verify.d/60-flags.sh`: `#!/usr/bin/env bash` then `exec node scripts/check-flags.mjs flags.registry.json src` (copy [check-flags.mjs](scripts/check-flags.mjs) to `scripts/`).
5. **Approval stop:** each production flag change, stated as flag, audience, percentage and how to undo it.

### Brownfield Path

```bash
grep -rniE "ilike|like '%|to_tsvector|contains:" --include='*.ts' --include='*.sql' --include='*.py' . | grep -v node_modules
grep -rnE "posthog|gtag\(|analytics\.(track|identify)|mixpanel|amplitude" --include='*.ts' --include='*.tsx' --include='*.js' . | grep -v node_modules
grep -rnE "process\.env\.[A-Z_]*(ENABLE|FEATURE|FLAG)" --include='*.ts' --include='*.tsx' . | grep -v node_modules
```

Report personal data in events first. Search: index in parallel, compare result sets on real queries, switch reads by flag. Flags: register existing switches with today's value as default, then change call sites. Consider whether PostgreSQL full-text search is already enough before adding a service.

### Daily use

New flag: registry entry, code, both states tested. Rollout: 1%, 10%, 50%, 100%, checking errors at each step. Finished: remove code and entry together; the check fails on expired or unused flags.

## Owned Files & Environment Contract

`src/search/**`, `src/analytics/**`, `src/flags/**`, `flags.registry.json`, `scripts/check-flags.mjs`, `scripts/verify.d/60-flags.sh`, `.env.example` block: `SEARCH_HOST`, `SEARCH_ADMIN_KEY` (indexer only), `SEARCH_API_KEY`, `ANALYTICS_PROVIDER` (`noop` default), `ANALYTICS_HOST`, `ANALYTICS_API_KEY`, `FLAG_PROVIDER` (`local` default), `FLAG_HOST`, `FLAG_API_KEY`. Compose services attach through `docker-compose-local-stack`.

## Verification & Smoke Tests

```bash
bash <skill-dir>/scripts/test-search.sh      # throwaway Meilisearch: rebuild, refusals, swap back, hostile tenant filter
node --test src/flags/analytics-flags.test.mjs   # shipped as assets/analytics-flags.test.mjs: allowlist, consent, provider down or hanging
bash scripts/verify.d/60-flags.sh
curl -sf "$SEARCH_HOST/health"
```

Project test to add: two tenants, the same words, through the real API; tenant A's result must contain no document of tenant B.

## Common Failure Modes & Rollback

- **Missing recent documents after a rebuild:** the indexer was not paused and replayed. Replay from before the export.
- **Analytics property missing:** it is not declared. Declare it; do not widen a rule to text.
- **All flags at default:** the provider failed to start; look for `flags use defaults` and alert on it.
- **Rollback:** search `meili-reindex.mjs --index items --swap-back`; analytics `ANALYTICS_PROVIDER=noop`; flags set back or `FLAG_PROVIDER=local`. Events already sent to a vendor need a deletion request there.
