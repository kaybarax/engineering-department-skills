---
name: supabase-deployment
description: >-
  Manage and deploy Supabase PostgreSQL migrations, Row Level Security (RLS),
  Deno Edge Functions, Auth/Storage/Realtime config, generated TypeScript types,
  and CI/CD across both Supabase Cloud (with Branching) and Self-Hosted Docker
  VPS instances.
---

# Supabase Deployment

## Purpose & When to Use

Use this skill when setting up deterministic, Git-driven deployments for **Supabase**—covering schema migrations, Row Level Security (RLS), Edge Functions, `supabase/config.toml`, TypeScript schema typegen, and automated GitHub Actions pipelines for either **Supabase Cloud** or **Self-Hosted Docker** on your own VPS.

## Architecture & Design Pattern Mandate

MANDATORY: Consult [software-engineering-architecture-patterns](../software-engineering-architecture-patterns/SKILL.md) before authoring configs or workflows, and explicitly report to the user **which architecture and design patterns you are applying and why**.

- **Recommended Default Architecture**: **Git-as-Source-of-Truth Database & Edge Function Pipeline** — all schema changes originate as versioned SQL migrations tested locally via Docker (`supabase db reset`), never via ad-hoc production Studio edits.
- **Recommended Design Patterns**:
  - **Defense-in-Depth Authorization (Row Level Security + JWT Verification)**: Enforce `ALTER TABLE ... ENABLE ROW LEVEL SECURITY` on every public table and verify JWTs inside Edge Functions.
  - **Environment Parity via Ephemeral Branching**: Map PRs to Supabase Cloud Branches (or isolated self-hosted staging DBs) and `main` to production.
  - **Generated Contract Pattern**: Auto-generate TypeScript database types (`supabase gen types typescript`) from migrations so web/mobile/API clients fail at compile time on schema drift.

## Topology & Execution Mode

- **Topology**:
  - **`standalone` (Default)**: Dedicated `supabase/` directory at repo root (`supabase/config.toml`, `supabase/migrations/`, `supabase/functions/`, `.github/workflows/deploy-supabase.yml`).
  - **`monorepo` (Optional)**: `supabase/` at root or `infra/supabase/` with generated types exported into a shared package (`packages/services` or `packages/types`).
- **Execution Mode**:
  - **`greenfield`**: Run `supabase init`, configure `supabase/config.toml`, seed/migration structure, RLS baseline, Edge Function template, typegen script, and CI/CD workflow.
  - **`brownfield`**: Run a read-only audit of existing `supabase/` config, hosted dashboard drift (`supabase db diff`), missing RLS policies, or exposed `SERVICE_ROLE_KEY`; capture drift into migrations before automating `db push`.

## Handoff Contract

- **Consumes**: Target mode (`cloud` vs `self-hosted`), `SUPABASE_ACCESS_TOKEN`, `SUPABASE_PROD_PROJECT_ID`, `SUPABASE_DB_PASSWORD` (Cloud) or `SELF_HOSTED_DB_URL` + VPS SSH target (Self-Hosted).
- **Produces**: `supabase/config.toml`, `supabase/migrations/*.sql`, `supabase/seed.sql`, `supabase/functions/*`, generated `types/supabase.ts`, and `.github/workflows/deploy-supabase.yml`.
- **Next Recommended Skills**: `postgresql-migrations-orm`, `self-managed-vps-cloud`, `backup-restore-disaster-recovery`, `env-secrets-management`.

## Prerequisites & Latest-Version Check

Before scaffolding, **verify the latest stable versions on the web** (Supabase Docs / GitHub):
- Supabase CLI latest stable version (`supabase --version`) and `supabase/setup-cli` action version
- Current Supabase Branching workflow and Deno runtime version for Edge Functions
- Latest official `supabase/supabase` self-hosted Docker Compose stack (if self-hosting)

## Inputs to Confirm

1. Hosting target: **Supabase Cloud** (managed + optional Branching) or **Self-Hosted Docker** (on your own VPS)?
2. Components used: Postgres + Migrations + RLS, Edge Functions (Deno), Auth, Storage, Realtime?
3. Topology: `standalone` or `monorepo` (and where should generated `supabase.ts` types be written)?
4. Preview strategy: Supabase Cloud PR Branching or dedicated staging project/DB?

## Step-by-Step Procedure

### Greenfield Path

1. **Initialize Local Stack**:
   - Run `supabase init` and verify local Docker stack with `supabase start`.
   - Configure Auth providers, JWT expiry, Storage buckets, and Edge Function settings in `supabase/config.toml`.
2. **Establish Migration, RLS & Typegen Discipline**:
   - Create migrations via `supabase migration new <name>` and always include explicit `ENABLE ROW LEVEL SECURITY` + least-privilege policies.
   - Verify every migration from scratch with `supabase db reset` (golden rule before push).
   - Generate types: `supabase gen types typescript --local > types/supabase.ts`.
3. **Author `.github/workflows/deploy-supabase.yml`**:
   - **PR Check Job**: Run `supabase start` + `supabase db reset` + verify generated TypeScript types have no uncommitted diff.
   - **Scenario A — Supabase Cloud (`push` to `main`)**:
     ```yaml
     - uses: supabase/setup-cli@v1
       with:
         version: latest
     - run: |
         supabase link --project-ref "${{ secrets.SUPABASE_PROD_PROJECT_ID }}" --password "${{ secrets.SUPABASE_DB_PASSWORD }}"
         supabase db push
         supabase functions deploy --project-ref "${{ secrets.SUPABASE_PROD_PROJECT_ID }}"
       env:
         SUPABASE_ACCESS_TOKEN: ${{ secrets.SUPABASE_ACCESS_TOKEN }}
     ```
   - **Scenario B — Self-Hosted Docker VPS (`push` to `main`)**:
     - Apply migrations directly via `supabase db push --db-url "${{ secrets.SELF_HOSTED_DB_URL }}"` (over private network/VPN or allowlisted IP; never expose Postgres `5432` publicly).
     - Sync `supabase/functions/` to the VPS volume mount and reload (`docker compose restart functions`).
     - Ensure encrypted off-host `pg_dump` / PITR backups and reverse-proxy TLS (Caddy/Traefik/NGINX) are enabled.

### Brownfield Path

1. **Read-only audit**: Inspect existing `supabase/` directory, linked remote schema, RLS coverage across all public tables, and Edge Function JWT verification settings.
2. **Capture Dashboard Drift**: Run `supabase db diff -f capture_dashboard_changes` and review SQL carefully before committing.
3. **Incremental rollout**: Add PR `supabase db reset` verification first; only enable automated production `supabase db push` once local reset passes cleanly.

## Owned Files & Environment Contract

- **Owned Files**: `supabase/config.toml`, `supabase/migrations/*`, `supabase/seed.sql`, `supabase/functions/*`, `types/supabase.ts`, `.github/workflows/deploy-supabase.yml`.
- **Environment Contract**:
  ```dotenv
  NEXT_PUBLIC_SUPABASE_URL=https://<ref>.supabase.co
  NEXT_PUBLIC_SUPABASE_ANON_KEY=eyJ...            # Public client key (protected by RLS)
  SUPABASE_SERVICE_ROLE_KEY=eyJ...                # Server-only secret — NEVER expose to clients
  SUPABASE_ACCESS_TOKEN=sbp_...                   # CI secret (Cloud)
  SUPABASE_PROD_PROJECT_ID=<project-ref>          # CI secret/var (Cloud)
  SUPABASE_DB_PASSWORD=<db-password>              # CI secret (Cloud)
  SELF_HOSTED_DB_URL=postgresql://...             # CI secret (Self-Hosted only)
  ```

## Verification & Smoke Tests

```bash
# Golden-rule local migration replay
supabase start
supabase db reset

# Verify types are in sync
supabase gen types typescript --local > types/supabase.ts
git diff --exit-code types/supabase.ts

# Test Edge Functions locally
supabase functions serve --no-verify-jwt=false
```

## Common Failure Modes & Rollback

- **`supabase db push` fails due to manual Studio edits**: Capture remote drift with `supabase db diff` or repair history via `supabase migration repair`.
- **Empty query results in client after enabling RLS**: Table has RLS enabled with no matching `SELECT` policy for `authenticated`/`anon` role—add explicit policies and test with role-scoped JWTs.
- **Rollback**: Author a forward-fix / revert SQL migration (preferred over destructive drops), or restore from PITR / pre-deploy encrypted snapshot (`backup-restore-disaster-recovery`). For Edge Functions, redeploy the previous Git commit via `supabase functions deploy`.
