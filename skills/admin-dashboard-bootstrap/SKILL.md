---
name: admin-dashboard-bootstrap
description: "Use when building or securing an internal admin, back-office or operations dashboard: role permissions, audit log viewer, service health page, server-paginated tables, confirmation for dangerous actions."
license: Apache-2.0
metadata:
  department: web-frontends
  requires: agent-working-agreement engineering-contract software-engineering-architecture-patterns nextjs-web-bootstrap
  last-verified: "2026-11-29"
---

# Internal Admin & Operations Dashboard Bootstrap

## Purpose & When to Use
Build a separate internal application for support, compliance and operations staff, or extract admin screens from a customer app. Enforcement of permissions belongs to the API; this skill builds the interface and proves that the API refuses.

## Architecture & Design Pattern Mandate

Before designing or changing code, consult [software-engineering-architecture-patterns](../software-engineering-architecture-patterns/SKILL.md) (architectures, design patterns) and [software-engineering-principles](../software-engineering-principles/SKILL.md), and look for existing code to reuse first.

**Usually fits here:**

- **Vertical slices with CQRS read views**: paginated query endpoints for tables, explicit audited commands for changes. Trade-off: more endpoints than generic CRUD.
- **Command** for privileged actions (confirmation, reason, idempotency key): one auditable object per action.
- **Proxy** as route guard for navigation only; the API enforces (defence in depth, least privilege).
- **Adapter** for service health; **Strangler** when extracting from a customer app.

**Usually wrong here:** permission checks only in the interface (hiding is not enforcing); **Active Record**-style generic CRUD over tables (no reason, no audit); **Optimistic Update** on irreversible actions.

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
- **Standalone** repository and deployment (default, isolates privileges) or **monorepo** `apps/admin`.
- **Greenfield** builds on `nextjs-web-bootstrap`. **Brownfield** extracts read-only screens first.

## Handoff Contract
- **Consumes**: `nextjs-web-bootstrap` assets (session, backend for frontend, health, Dockerfile), `ui-web-component-library`, `audit-logging-rbac-service` endpoints, `identity-provider-auth-contract`.
- **Produces**: admin app, permission matrix with test, authorization matrix and smoke script.
- **Next Recommended Skills**: `audit-logging-rbac-service`, `playwright-web-e2e`, `accessibility-testing`, `threat-modeling`.

## Prerequisites & Latest-Version Check
- The API must already return 401/403 correctly on a local or test system, with one test account per role.
- Look up `@tanstack/react-table`, `@tanstack/react-query` and the framework with `npm view <package> version peerDependencies`.

## Inputs to Confirm

Take the stated default or infer it from the project, state the assumption and continue; ask only when no safe default exists; approvals named below still hold.

1. Roles and permissions, and who approves changes to them.
2. Network exposure: VPN, zero-trust proxy or SSO only. Never public by default.
3. Modules: health, audit, users, flags. Feature flags are edited through `search-analytics-feature-flags`, not stored here.
4. Which actions are destructive, and whether any needs a second approver.
5. Personal data shown on screen, its masking rules, and whether viewing it must be audited.

## Step-by-Step Procedure

### Greenfield Path
1. **Shell**: follow `nextjs-web-bootstrap` with port **3010**, then add layout, environment badge from `/runtime-config`, and session menu. Protect every route with `requireSession()` in its page, not only in `proxy.ts`. Send `X-Robots-Tag: noindex`.
2. **Permissions**: copy [rbac.ts](assets/src/lib/rbac.ts) and [rbac.test.ts](assets/src/lib/rbac.test.ts). Replace the roles; the test spells out the complete matrix. Use `can()` to hide controls, and treat it as presentation only.
3. **Authorization proof**: copy [authz-matrix.example.json](assets/authz-matrix.example.json) to `test/authz-matrix.json` and [authz-smoke.mjs](scripts/authz-smoke.mjs) to `scripts/`. List every admin endpoint signed out, and every write for each role that must not reach it.
4. **Tables**: server pagination by cursor, sort and filter kept in the URL; column allowlist for sorting; a default date range and a maximum page size enforced by the API. Render a real `<table>` with `<caption>`, `<th scope>`, `aria-sort` on sorted headers, and a status region that announces result counts.
5. **CSV export**: produced by the API with the same permission check and audited. Prefix cells that begin with `=`, `+`, `-`, `@`, tab or carriage return with `'` to stop formula injection.
6. **Audit viewer**: filters by actor, action, resource and time; before/after shown as text. No edit or delete. Never render log values as HTML.
7. **Health panel**: the server polls each `/health/ready` from a configured list of internal URLs. Never accept a URL from the browser.
8. **Privileged actions**: a modal dialog naming the target and effect, typed confirmation for irreversible ones, a **required** reason, `Idempotency-Key`, and recent re-authentication. The API writes the audit record in the same transaction as the change.
9. **Accessibility**: focus trapped in and returned from dialogs, focus visible, status conveyed by text as well as color. Apply `accessibility-testing`.

### Brownfield Path
1. **Discover (read-only)**:
   ```bash
   grep -rniE "admin|impersonat|isStaff|is_superuser" --include='*.ts' --include='*.tsx' --include='*.py' --include='*.go' --exclude-dir=node_modules . | head -60
   grep -rnE "(roles|permissions).*(includes|some)|RequirePermission" --include='*.tsx' --exclude-dir=node_modules . | head -40
   ```
   For each admin route record: server-side check, audit record, rate limit, owner.
2. **Report** routes with no server check first, as security findings. Do not call endpoints on a shared system to find out.
3. **Extract** with a strangler route: health and audit screens, then reads, then writes once their audit record is verified. **Ask before** switching traffic or removing an old route.
4. **Every day**: a new endpoint needs a matrix entry; a new permission needs a change in `rbac.ts`, its test, and the API.

## Owned Files & Environment Contract
- **Owns**: `src/lib/rbac*`, `src/features/{audit-logs,service-health,users}/**`, `src/components/data-table/**`, `scripts/authz-smoke.mjs`, `test/authz-matrix.json`, `scripts/verify.d/55-admin-authz.sh`.
- **Environment**: as `nextjs-web-bootstrap` with `PORT=3010`; optional `TRACE_VIEWER_URL` exposed through `publicConfig()`. Smoke tests only: `SMOKE_TOKEN_<ROLE>`; hosts other than loopback must be listed in `DESTRUCTIVE_ALLOWED_HOSTS`.

## Verification & Smoke Tests
```bash
npm run typecheck && npm run lint && npm test && npm run build
bash scripts/smoke.sh . 3998                                   # from nextjs-web-bootstrap
APP_ENV=test API_BASE_URL=http://localhost:4000 SMOKE_TOKEN_AUDITOR=... node scripts/authz-smoke.mjs test/authz-matrix.json
```
The smoke script refuses any `APP_ENV` or host that is not local or test, and fails when the matrix has no signed-out case or no forbidden write. Show it failing once by expecting a wrong status. Obtain tokens from the local identity provider at run time; never store them.

## Common Failure Modes & Rollback
- **Interface hides, API allows**: the smoke test returns 2xx for a forbidden role. Fix the API; hiding the button is not a fix.
- **Slow audit screen**: missing date range or index. Enforce both in the API.
- **Stale permissions**: roles cached in a long-lived token. Keep access tokens short and re-check on the server.
- **Rollback**: redeploy the previous image digest, or send the admin route back to the old screen at the edge (ask first). Permission changes made in the API are not undone by this.
