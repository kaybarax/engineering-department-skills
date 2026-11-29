---
name: admin-dashboard-bootstrap
description: >-
  Bootstrap or harden an internal operations and admin web dashboard with strict
  RBAC route and action guards, immutable audit log views, live service health
  panels, and server-paginated filterable data tables.
---

# Internal Admin & Operations Dashboard Bootstrap

## Purpose & When to Use
Use this skill to build a dedicated internal operations/admin portal for support, compliance, and platform engineers. Strictly separates privileged administrative workflows (user/role management, audit inspection, service health monitoring, feature flags) from public customer web apps.

## Architecture & Design Pattern Mandate
Consult [software-engineering-architecture-patterns](../software-engineering-architecture-patterns/SKILL.md) before authoring files, and explicitly state your architectural choices to the user:
- **Architecture**: **Feature-Sliced Architecture + CQRS Read Views** — co-locate admin domains (`users`, `audit-logs`, `service-health`, `settings`); optimize read-heavy operational tables and health panels via dedicated server-paginated query endpoints while routing state-changing actions through explicit audited commands.
- **Design Patterns**: **Proxy / Guard (RBAC)** for route-level and action-level permission checks (with mandatory server-side enforcement), **Command** for destructive/privileged mutations (requiring confirmation modal, reason input, and idempotency key), **Adapter** for normalizing `/health/ready` checks across backend services, and **Container / Presentational** for reusable data tables.

## Topology & Execution Mode
- **Topology**: Defaults to **standalone** independent service repo (own repo, `Dockerfile`, `.env.example`, `/api/health` or `/health`, isolated deployment behind VPN/Zero-Trust/SSO). Supports **monorepo** mode (`apps/admin`) consuming workspace `ui-web-component-library` when detected.
- **Execution Mode**:
  - **Greenfield**: Scaffolds admin shell (sidebar, topbar, command palette), RBAC policy engine, audit log explorer, service health dashboard, and server-paginated data table primitives.
  - **Brownfield**: Audits existing admin routes embedded inside a customer app or legacy backoffice; reports privilege-boundary risks; extracts admin surfaces incrementally via Strangler Fig routing without disrupting ops workflows.

## Handoff Contract
- **Consumes**:
  - `ui-web-component-library` (or `design-tokens-pipeline` CSS/Tailwind artifacts)
  - API Gateway admin endpoints (`/api/v1/admin/*`, `/api/v1/audit-logs`, `/health/ready` aggregator)
- **Produces**:
  - Standalone deployable admin web app (`Dockerfile`, `.env.example`, `/health` or `/api/health`)
  - RBAC guard & permission matrix (`src/lib/rbac.ts`), audit log viewer, service health panel, and reusable server-side data table
- **Next Recommended Skills**: `playwright-e2e-visual-testing`, `opentelemetry-jaeger-observability`, `ci-cd-github-actions`.

## Prerequisites & Latest-Version Check
- Node.js LTS (`>= 20`), `pnpm`, and an identity provider or Gateway admin auth endpoint returning roles/permissions.
- **Mandatory version check**: Verify latest stable versions of chosen web shell (`next` App Router or `vite` + `react-router`), `@tanstack/react-table`, `@tanstack/react-query`, and `zod` via web search or `npm view <pkg> version` before scaffolding.

## Inputs to Confirm
1. **Topology**: Standalone repo (recommended for security isolation) or monorepo (`apps/admin`)?
2. **Framework shell**: Next.js App Router (SSR + server-side session checks) or React + Vite SPA?
3. **RBAC model**: Role list (e.g., `super_admin`, `ops_engineer`, `support_agent`, `auditor`) and auth provider (OIDC/SSO vs. Gateway JWT)?
4. **Core ops modules**: Which initial modules are required (`service-health`, `audit-logs`, `users-rbac`, `feature-flags`, `billing-ops`)?

## Step-by-Step Procedure

### Greenfield Path
1. **Scaffold Admin Shell**: Initialize chosen React shell (default: Next.js App Router with `output: 'standalone'`), wire `ui-web-component-library` or `design-tokens-pipeline`, and build a responsive ops layout (collapsible sidebar, environment badge `DEV`/`STAGING`/`PROD`, session menu).
2. **Implement RBAC Policy Layer (`src/lib/rbac.ts`)**:
   - Define typed permissions (`audit:read`, `users:write`, `health:read`, `flags:toggle`) and role-to-permission mappings.
   - Build `<RequirePermission permission="..." fallback={null}>` for UI gating AND route-level middleware/guards. **Never rely on UI hiding alone**—verify Gateway returns `403` on unauthorized calls.
3. **Build Reusable Server-Paginated Data Table (`src/components/DataTable/`)**:
   - Use `@tanstack/react-table` with URL-synced query state (`page`, `pageSize`, `sort`, `search`, `filters`), loading skeletons, empty/error states, and CSV export.
4. **Implement Audit Log Explorer (`src/features/audit-logs/`)**:
   - Filter by actor, action, resource type/ID, status, and date range; inspect structured before/after JSON diffs in a read-only drawer; enforce append-only (no edit/delete UI).
5. **Implement Service Health Panel (`src/features/service-health/`)**:
   - Poll Gateway `/health/ready` (or configured service health URLs) via TanStack Query with auto-refresh toggle, latency badges, degraded dependency breakdown (DB, Redis, queues), and correlation-ID deep links to tracing/logs.
6. **Harden Security & Privileged Mutations**:
   - Require explicit confirmation dialog + optional reason note + `Idempotency-Key` header for destructive actions.
   - Add strict CSP, `X-Frame-Options: DENY`, short session TTL, and multi-stage non-root `Dockerfile`.

### Brownfield Path
1. **Audit (read-only)**: Identify existing admin routes, auth claims, and direct DB/API calls. Flag any admin route missing server-side RBAC or audit logging.
2. **Strangler Fig extraction**: Stand up the new admin shell behind `/admin` (or dedicated subdomain), migrate read-only views (`service-health`, `audit-logs`) first, then move write actions once backend audit logging is verified.

## Owned Files & Environment Contract
- **Owned files**: `src/lib/rbac.ts`, `src/components/DataTable/**`, `src/features/{audit-logs,service-health,users}/**`, `Dockerfile`, `.env.example`, `e2e/admin-smoke.spec.ts`.
- **Environment variables** (`.env.example`):
  - `NEXT_PUBLIC_API_GATEWAY_URL=http://localhost:3003` (or `VITE_API_GATEWAY_URL`)
  - `NEXT_PUBLIC_APP_ENV=development`
  - `NEXT_PUBLIC_TRACE_VIEWER_URL=http://localhost:16686` (optional Jaeger/Grafana Tempo deep links)

## Verification & Smoke Tests
```bash
pnpm run typecheck
pnpm run lint
pnpm run test         # Includes RBAC unit tests (allowed vs. denied roles)
pnpm run build
docker build -t admin-dashboard:local .
# Verify unauthenticated request is rejected/redirected and /api/health returns 200
```

## Common Failure Modes & Rollback
- **Client-only RBAC bypass**: Always include negative integration tests confirming the Gateway rejects mutations from read-only (`auditor`) tokens with `403`.
- **Unbounded audit table queries**: Enforce server-side pagination and mandatory date-range defaults (e.g., last 24h/7d) so queries never scan full audit collections.
- **Rollback**: Redeploy previous container image or disable new admin routes via reverse-proxy/SSO routing rules without touching customer-facing apps.
