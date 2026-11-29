---
name: audit-logging-rbac-service
description: >-
  Build an immutable append-only audit logging subsystem with optional hash
  chaining, RBAC/ABAC policy enforcement engine, and strict multi-tenant
  organization isolation across APIs and databases.
---

# Audit Logging, RBAC/ABAC & Multi-Tenant Boundary

## Purpose & When to Use

Use this skill when an application requires **fine-grained authorization (RBAC + ABAC)**, **strict multi-tenant organization isolation**, and **tamper-evident, append-only audit logs** for security investigations, enterprise customers, or compliance readiness (SOC 2, ISO 27001, HIPAA/GDPR).

## Architecture & Design Pattern Mandate

> **Mandatory Companion:** Read and apply [`software-engineering-architecture-patterns`](../software-engineering-architecture-patterns/SKILL.md). Before creating or modifying authorization or audit components, **explicitly state to the user which architecture and design pattern(s) you are applying and why**, including key trade-offs.

- **Default Architecture:** **Policy Enforcement Point (PEP) + Policy Decision Point (PDP) + Append-Only Event Ledger** — every route/use-case invokes a central authorization guard (PEP) that queries a pure, unit-testable policy engine (PDP) using `(actor, action, resource, tenant_context)`, and emits structured immutable audit records on sensitive state mutations and access denials.
- **Primary Design Patterns:**
  - **Strategy / Policy Pattern (RBAC + ABAC)** — coarse role-to-permission mappings (`owner`, `admin`, `member`, `viewer`) combined with attribute predicates (e.g., `resource.tenantId === actor.tenantId && (actor.role === 'admin' || resource.ownerId === actor.id)`).
  - **Decorator / Guard Interceptor** — declarative `@RequirePermission('billing:write')` or middleware enforces fail-closed (`default deny`) authorization before controller/handler execution.
  - **Append-Only Ledger with Optional Hash Chain** — audit rows are `INSERT`-only (DB role lacks `UPDATE`/`DELETE` on `audit_logs`); optional `prev_hash` / `entry_hash` (`SHA-256`) provides tamper evidence per tenant stream.

## Topology & Execution Mode

- **Topology:**
  - **Standalone (default):** `src/authz/` (roles, permissions, policy engine, tenant context guard) + `src/audit/` (append-only repository, sanitizer, query API) within the service.
  - **Monorepo (optional):** Shared `@<org>/authz` policy definitions & permission constants consumed by web/mobile UIs (feature gating) and backend APIs (enforcement), plus a dedicated or embedded audit-log writer.
- **Execution Mode:**
  - **Greenfield:** Designs `tenants`/`organizations`, `memberships`, `roles`, `audit_logs` schema (with PostgreSQL Row-Level Security optional), PDP engine, PEP middleware, and PII-redacted audit writer.
  - **Brownfield:** Audits existing endpoints for IDOR/BOLA (Broken Object Level Authorization), missing tenant scoping in DB queries, and ad-hoc role checks (`if (user.isAdmin)`), then introduces tenant context + policy guards route-by-route.

## Handoff Contract

- **Consumes:** Verified JWT actor identity (`sub`, `tenant_id`, `roles`) from `security-hardening-jwt-auth`, request correlation ID (`trace_id` / `request_id`), and primary database (PostgreSQL or MongoDB).
- **Produces:**
  - Permission catalog & RBAC/ABAC policy engine (`src/authz/policy.*`)
  - Fail-closed route guard + tenant-scoping middleware (`src/authz/guard.*`)
  - Immutable `audit_logs` schema/migration + append-only writer (`src/audit/audit.service.*`)
  - Paginated, tenant-scoped audit query & CSV/JSON export endpoint (restricted to `audit:read`)
- **Next Recommended Skills:** `security-hardening-jwt-auth`, `postgresql-migrations-orm`, `jest-unit-integration-testing`.

## Prerequisites & Latest-Version Check

- Authenticated request context (JWT/session) and persistent database (PostgreSQL preferred for `INSERT`-only privileges and RLS; MongoDB supported with collection-level roles).
- Before scaffolding, **verify latest stable versions** of optional policy engines if complex ABAC/ReBAC is needed (`@casl/ability`, `casbin`, or Open Policy Agent / `opa`). Default to a zero-dependency pure TypeScript/Python/Go PDP for straightforward RBAC+ABAC.

## Inputs to Confirm

1. **Multi-tenancy model:** Shared DB with `tenant_id` column + mandatory scoping (default; optional PostgreSQL RLS), or schema/DB-per-tenant?
2. **Authorization complexity:** Static RBAC + resource-ownership ABAC (default) or dynamic custom roles per tenant?
3. **Tamper-evidence & retention:** Standard append-only DB table or SHA-256 hash-chained ledger + archival retention period (e.g., 365 days)?

## Step-by-Step Procedure

### Path A: Greenfield

1. **Define Canonical Permission & Role Matrix (`src/authz/permissions.*`):**
   - Use `<resource>:<action>` naming (e.g., `members:invite`, `members:remove`, `billing:write`, `audit:read`, `items:write`).
   - Enforce **default deny**: any route without an explicit `@Public()` or `@RequirePermission(...)` annotation fails closed in tests/linting.
2. **Enforce Multi-Tenant Boundary:**
   - Extract `tenantId` from verified token/membership (never trust an unvalidated `tenantId` in request body/query without verifying active membership).
   - Propagate `TenantContext` via `AsyncLocalStorage` (Node) / `contextvars` (Python) / `context.Context` (Go) and require `tenant_id` on every tenant-scoped repository query (and optionally `SET LOCAL app.current_tenant_id` for PostgreSQL RLS).
3. **Implement Pure Policy Engine (PDP) & Route Guard (PEP):**
   - `can(actor, action, resource?) -> { allowed: boolean, reason: string }`.
   - Keep PDP 100% pure (no DB calls inside rule evaluation) so every role × action × tenant combination is exhaustively unit-tested.
4. **Build Immutable Append-Only Audit Log (`src/audit/`):**
   - Schema fields: `id (UUIDv7)`, `occurred_at`, `tenant_id`, `actor_id`, `actor_type (user|service|system)`, `action`, `resource_type`, `resource_id`, `outcome (success|denied|error)`, `ip_address`, `user_agent`, `trace_id`, `metadata_json`, optional `prev_hash` & `entry_hash`.
   - **Never log secrets or raw credentials** (strip `password`, `token`, `authorization`, `cookie`, credit card fields via an allowlist sanitizer).
   - Restrict DB app user to `SELECT, INSERT` on `audit_logs` (revoke `UPDATE, DELETE, TRUNCATE`).
   - Emit audit records transactionally with critical mutations (auth login/logout, role changes, API key creation, data exports, permission denials).

### Path B: Brownfield

1. **Read-Only Audit:** Map all API routes and DB queries; flag endpoints missing authorization guards, queries lacking `tenant_id` predicates (cross-tenant IDOR risk), and mutable or missing audit trails.
2. **Incremental Hardening:** Add `audit_logs` table and middleware first (additive), introduce the PDP + PEP guard on highest-risk routes (auth, billing, user management), add cross-tenant negative integration tests, then roll out across remaining routes.

## Owned Files & Environment Contract

- **Owned files:** `src/authz/*`, `src/audit/*`, DB migration for `audit_logs` & `memberships`, `docs/security/rbac-matrix.md`.
- **Environment contract (`.env.example`):**
  ```env
  AUDIT_LOG_ENABLED=true
  AUDIT_LOG_HASH_CHAIN=true
  AUDIT_LOG_RETENTION_DAYS=365
  ```

## Verification & Smoke Tests

```bash
# 1. Run exhaustive RBAC/ABAC policy matrix unit tests
pnpm test -- authz.policy

# 2. Verify cross-tenant isolation (Tenant A cannot read/modify Tenant B resource -> 403/404)
pnpm test -- authz.tenant-isolation

# 3. Verify append-only constraint (UPDATE/DELETE on audit_logs must fail for app DB role)
pnpm test -- audit.immutability
```

## Common Failure Modes & Rollback

- **Failure Mode:** Cross-tenant data leak (IDOR/BOLA) when a developer forgets `WHERE tenant_id = $1` in a new query.
  - **Mitigation:** Enforce tenant scoping in the base repository layer and/or enable PostgreSQL Row-Level Security (RLS) as defense-in-depth.
- **Failure Mode:** Audit logging blocks or breaks non-critical read paths or leaks PII.
  - **Mitigation:** Audit mutations and security events (not high-volume public reads), use transactional outbox/async batching for high-throughput events, and pass metadata through a strict redaction sanitizer.
- **Rollback:** Feature-flag `AUDIT_LOG_HASH_CHAIN=false` if write contention occurs on single-tenant bursts; never disable tenant-isolation guards in production.
