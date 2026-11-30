---
name: audit-logging-rbac-service
description: "Use when adding roles and permissions, tenant isolation, PostgreSQL row-level security, IDOR/BOLA fixes, or an append-only tamper-evident audit log with retention."
license: Apache-2.0
metadata:
  department: observability-security
  requires: agent-working-agreement engineering-contract software-engineering-architecture-patterns
  last-verified: "2026-11-29"
---

# Audit Logging, RBAC/ABAC & Tenant Isolation

## Purpose & When to Use

Who may do what, in which tenant, and a record of it that the application cannot change. Token verification is `security-hardening-jwt-auth`; operational logs are `log-aggregation`.

## Architecture & Design Pattern Mandate

Consult [software-engineering-architecture-patterns](../software-engineering-architecture-patterns/SKILL.md) and [software-engineering-principles](../software-engineering-principles/SKILL.md) before designing or changing anything, and reuse existing code, modules or configuration before writing new: first existing guards, roles and tenant context.

**Usually fits here:**

- **PEP and pure PDP:** guards at every route call one side-effect-free policy; default deny.
- **Defence in depth:** policy in code, row security in the database, role without ownership.
- **Append-only ledger with a per-tenant hash chain:** inserts for one tenant are serialised by a row lock. Trade-off: one tenant's audited writes cannot run in parallel, so do not audit high-volume reads.
- **Least privilege:** the application may append, never insert, update or delete directly.

**Usually wrong here:**

- Full event sourcing (only an audit log is needed); role checks scattered in handlers (one is forgotten); a policy engine before tenants define their own rules (YAGNI).

**Explain as you go:** state the choice and reason at the size `software-engineering-architecture-patterns` gives (a rejected alternative from Significant up), in the reply or where the work is recorded, then continue. No approval stop for a design choice; working rule 3 still requires a yes first for: everything under STOP.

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

- **Standalone (default):** `src/authz/`, `src/audit/` and the `audit` schema in the service's database.
- **Central audit service (port 3017):** producers send through an outbox; the same schema applies.
- **Monorepo:** share the permission list with UIs for display only; the API enforces.

## Handoff Contract

- **Consumes:** verified `sub`, `tenant_id`, `roles`; `x-request-id`; PostgreSQL.
- **Produces:** `src/authz/*`, `src/audit/*`, the audit migration, RLS policies, `docs/security/rbac-matrix.md`, `scripts/verify.d/70-db-boundary.sh`.
- **Next Recommended Skills:** `threat-modeling`, `postgresql-migrations-orm`, `database-migration-safety`.

## Prerequisites & Latest-Version Check

PostgreSQL 15+ (tested on 18) and permission to create roles; three roles: migration owner, application, reader. Use a policy engine (look up Casbin, OpenFGA, OPA) only when tenants define their own rules. MongoDB: a collection-level role without update/remove gives append-only, but there is no row security and no shipped asset; say so.

## Inputs to Confirm

Take the stated default or infer from the project, state the assumption and continue; ask only when no safe default exists or working rule 3 applies. The role matrix and cross-tenant access have no safe default: ask.

1. Tenancy model, and who may act across tenants (support staff).
2. Role matrix, approved by the user. Do not invent business permissions.
3. Retention per legal need, and where exports and chain heads are stored outside the database owner's reach.
4. Whether a failed audit write must fail the request (default: yes for mutations).

## Step-by-Step Procedure

### Greenfield Path

1. **Policy.** Copy [policy.ts](assets/policy.ts) and [policy.test.ts](assets/policy.test.ts); a role limited to its own resources is denied when `ownerId` is missing, so load the resource first, and give creation its own permission; replace catalogue **and** the hand-written expected matrix (and the `.ts` import suffix if your build needs it). Every call passes a resource with its tenant.
2. **Guard.** Every route declares a permission or is explicitly public. Add a test that lists the framework's registered routes and fails on one with neither.
3. **Tenant context** comes from the verified token or a checked membership, never from body, query or header. Return 404, not 403, for another tenant's object.
4. **Row security.** Apply [tenant_rls.sql](assets/tenant_rls.sql) to every tenant table. `FORCE` is required: without it the table owner bypasses the policy. The application role must not own tables, be superuser, or have `BYPASSRLS`. Per request, in the transaction: `SELECT set_config('app.tenant_id', $1, true)`; a session-level `SET` leaks across pooled connections. Foreign keys and unique checks bypass row security, so include `tenant_id` in them.
5. **Audit log.** Apply [001_audit_log.sql](assets/001_audit_log.sql) as the migration role (`CREATEROLE` is enough; tested as a non-superuser on PostgreSQL 15, 16 and 18), then `GRANT app_rw TO <login role>`. The application has `SELECT` and `EXECUTE audit.append(...)` only; it cannot insert, so it cannot forge a chain. `audit_owner` cannot log in. Revoking `UPDATE`/`DELETE` from a role that owns the table would do nothing.
6. **Write rules.** Success: call `audit.append` in the same transaction as the mutation. Denied or failed: a separate transaction, because the request's rolls back. Metadata goes through `sanitizeMetadata` (allowlist). Store identifiers, not personal data: an immutable row cannot be erased.
7. **Partitions:** a monthly job as the migration role runs `SET ROLE audit_owner; SELECT audit.ensure_partition((now() + interval '2 months')::date)`. Missing partitions make inserts fail.
8. **Retention without `DELETE`:** export the month and its chain heads to locked storage, verify, then as `audit_owner` `SELECT audit.drop_partition('YYYY-MM-01', '<reason>')`. It drops a whole ended month, oldest first, and records an anchor so the rest still verifies.
9. **Outside evidence:** copy `audit.chain_heads` daily to storage the database administrators cannot alter; a superuser can rewrite the whole chain, and only this exposes it.
10. **Gate:** copy [check-db-boundary.sh](scripts/check-db-boundary.sh) to `scripts/`; run it in `scripts/verify.d/70-db-boundary.sh` against the migrated test database.

> **STOP - ask first:** running the migration or enabling RLS on a shared database, changing role ownership or grants, `drop_partition`, cross-tenant roles, or widening any role.

### Brownfield Path

1. Discover:
   ```bash
   git grep -nEi 'isAdmin|is_admin|role ?===?|hasRole|params\.(tenant|org)' -- 'src/**'
   psql -XAtc "select schemaname||'.'||tablename, tableowner, rowsecurity from pg_tables where schemaname not in ('pg_catalog','information_schema')"
   bash scripts/check-db-boundary.sh <app role>
   ```
   List routes without a guard and queries on tenant tables without a tenant predicate.
2. Write the cross-tenant test for the riskiest route first and see it fail.
3. Order for RLS: separate the application role from the owner; set `app.tenant_id` on every path, **including jobs and scripts**; enable and force on one table in staging; watch for empty results; repeat. Add `audit.*` beside an existing audit table, do not rewrite old rows.

### Day-to-day

New endpoint: permission, matrix row, cross-tenant test. New tenant table: RLS in the same migration; the boundary check fails otherwise.

## Owned Files & Environment Contract

- **Owns:** `src/authz/*`, `src/audit/*`, audit and RLS migrations, `docs/security/rbac-matrix.md`, `scripts/check-db-boundary.sh`, `scripts/verify.d/70-db-boundary.sh`.
- **Environment:** `DATABASE_URL` (application role), `DATABASE_DIRECT_URL` (migration role), `AUDIT_RETENTION_MONTHS`. There is no switch to turn the chain or isolation off.

## Verification & Smoke Tests

```bash
# 1. Policy matrix (must report the tests; shipped file has 29)
pnpm exec vitest run src/authz/policy.test.ts
# 2. Roles, ownership, forced RLS, audit privileges, next partition. Must print "OK: ... contained"
bash scripts/check-db-boundary.sh <app role>
# 3. As the application login: each statement must be refused
for s in "update audit.logs set action='x'" 'delete from audit.logs' 'truncate audit.logs' 'set role audit_owner'; do
  if psql "$APP_TEST_URL" -XAtq -v ON_ERROR_STOP=1 -c "$s"; then echo "FAIL: allowed: $s"; exit 1; fi
done
# 4. No tenant set means no rows, on a test database that has rows
test "$(psql "$APP_TEST_URL" -XAtqc 'select count(*) from audit.logs')" = 0
# 5. Chain: no output means intact (run as a member of audit_reader)
test -z "$(psql "$READER_TEST_URL" -XAtqc "select * from audit.verify_chain('<tenant>')")"
```

Also write an integration test per resource: tenant A with a valid token reads, updates and deletes B's object, expects 404 and an unchanged row. Show check 2 failing once (`GRANT UPDATE ON audit.logs`), then revoke.

## Common Failure Modes & Rollback

- **All rows vanish after enabling RLS:** `app.tenant_id` is not set on that path. Fix the path; do not grant `BYPASSRLS`.
- **Audit insert contention:** audit fewer actions or move to an outbox with one writer per tenant.
- **`verify_chain` reports a problem:** an incident. Preserve the database, compare with exported heads, tell the user. Never repair rows.
- **Rollback:** stop calling `audit.append` in the affected code path with the user's approval and record the gap; leave the schema. RLS per table: `NO FORCE` / `DISABLE ROW LEVEL SECURITY` weakens isolation and needs a yes. Dropped partitions return only from the export.
