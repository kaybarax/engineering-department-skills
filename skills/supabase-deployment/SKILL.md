---
name: supabase-deployment
description: "Use when shipping Supabase changes: SQL migrations, row level security, Edge Functions or generated types to Supabase Cloud or a self-hosted stack, or when the dashboard and the migration files have drifted apart."
license: Apache-2.0
metadata:
  department: infrastructure-deployment
  requires: agent-working-agreement engineering-contract software-engineering-architecture-patterns deployable-service-contract
  last-verified: "2026-11-29"
---

# Supabase Deployment

## Purpose & When to Use

Git-driven Supabase schema and functions. For other Postgres hosts use `postgresql-migrations-orm`. For running the self-hosted stack itself use `self-managed-vps-cloud`.

## Architecture & Design Pattern Mandate

Consult [software-engineering-architecture-patterns](../software-engineering-architecture-patterns/SKILL.md) and [software-engineering-principles](../software-engineering-principles/SKILL.md) before designing or changing anything, and reuse existing code, modules or configuration before writing new: first existing migrations, policies and generated types.

**Usually fits here:**

- **Single source of truth**: migrations in Git are the only source of schema; no dashboard edits in shared environments.
- **Plan, approve, apply**: the workflow prints the pending SQL, a reviewer approves, and apply runs only if the pending files still hash to what was approved. Trade-off: production approval is asked twice, because the dry run already needs production credentials.
- **Defence in depth**: row level security on every exposed table, tested in CI.
- **Expand and contract** for incompatible schema changes.

**Usually wrong here:**

- Service key in a client (bypasses row level security); business rules spread over triggers without tests; rollback by editing history.

**Explain as you go:** state the choice and reason at the size `software-engineering-architecture-patterns` gives (a rejected alternative from Significant up), in the reply or where the work is recorded, then continue. No approval stop for a design choice; working rule 3 still requires a yes first for: pushes to a shared database, destructive SQL, restores and history repair.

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

- **`standalone` (default)**: `supabase/` at the root.
- **`monorepo`**: `supabase/` at the root; generated types written into the shared package.
- **`greenfield`**: follow the Greenfield Path. **`brownfield`**: audit first, keep what works, change one thing at a time.

## Handoff Contract

- **Consumes**: target (`cloud` or self-hosted), project reference, a green `ci` run.
- **Produces**: `supabase/**`, generated types, `.github/workflows/deploy-supabase.yml`.
- **Next Recommended Skills**: `database-migration-safety`, `backup-restore-disaster-recovery`, `identity-provider-auth-contract`.

## Prerequisites & Latest-Version Check

Action SHAs and CLI versions in the asset were looked up on 2026-11-29. Re-check before use: `git ls-remote --tags https://github.com/<owner>/<action>` (use the `^{}` commit of an annotated tag) and `npm view <package> version`. Checked: Supabase CLI 3.4.0 `--help` and a local stack, Supabase docs on environments and API keys. CLI v3 commands target the **local** stack unless `--remote` is given; `--local` and `--db-url` are deprecated, and `link` ignores `--password`. On CLI v2 check `--help` first. The `anon` and `service_role` keys are being replaced by publishable (`sb_publishable_...`) and secret (`sb_secret_...`) keys, which are not JWTs.

## Inputs to Confirm

Take the stated default or infer from the project, state the assumption and continue; ask only when no safe default exists or working rule 3 applies. Accounts, targets, recipients and spending have no safe default: ask.

1. Cloud or self-hosted. Exact project reference of preview and production.
2. Components in use: Auth, Storage, Realtime, Edge Functions.
3. Where generated types go.
4. Backup: plan, point-in-time recovery, last restore test. Cost of a second project or branches.

## Step-by-Step Procedure

### Greenfield Path

1. **Local.** `supabase init`, `supabase start`. Create each migration with `supabase migration new <name>`.
2. **Security in every migration.** `enable row level security`, then policies `to authenticated using ((select auth.uid()) = owner)`. Copy [rls_enabled.test.sql](assets/rls_enabled.test.sql) to `supabase/tests/`; it fails on a table without row level security and on a write policy that is always true.
3. **Checks in CI, not in the deploy file.** Add `scripts/verify.d/70-supabase.sh` (executable):
   ```bash
   #!/usr/bin/env bash
   set -euo pipefail
   supabase db start
   supabase db reset                      # local stack: replays every migration
   supabase test db
   supabase db lint --fail-on warning
   supabase db advisors --type security --fail-on warn
   supabase gen types typescript > types/supabase.ts
   git diff --exit-code -- types/supabase.ts
   ```
4. **Workflow.** Copy [deploy-supabase.yml](assets/deploy-supabase.yml).
5. **GitHub settings (stop for a yes; a person with admin rights makes them).** Create environments `preview` and `production`. Both: deployment branches set to "selected branches" with only the default branch. `production` also: required reviewers and "prevent self-review". Store the values below per environment. GitHub creates a missing environment silently and without protection, so the shared gate refuses to run without these rules. Required reviewers need a public repository or GitHub Enterprise; on another plan stop and tell the user. Do not remove the check. `release-gate.yml` is shared: copy it from `deployable-service-contract` once, with `scripts/release-gate.sh` and `.github/release-gate.json`. Not verified on GitHub: the workflows were linted and the gate was tested against a stubbed API only; prove it on the first run (Verification).
   Variable: `SUPABASE_PROJECT_REF`. Secrets: `SUPABASE_ACCESS_TOKEN` (scoped to that one project), `SUPABASE_DB_PASSWORD`.
6. **Stop for a yes** before every push to a shared database. Check the backup first (`supabase backups list`) and pass its ID as `backup_reference`; production refuses to run without one. Destructive SQL (`drop`, `alter type`, `delete`) needs its own explicit yes and an expand-and-contract plan.
7. **Self-hosted**: do not give a hosted runner the database. Never publish port 5432. An operator opens a tunnel (`ssh -N -L 127.0.0.1:55432:127.0.0.1:5432 <host>`) and runs `supabase db push --dry-run --remote="$DATABASE_DIRECT_URL"`, shows the list, takes a `pg_dump`, gets a yes, then repeats without `--dry-run`. A runner inside the private network is the automated form; never attach one to a public repository. Functions: copy `supabase/functions/` to the mounted volume and restart only the functions container.
8. Record target, environments and evidence in `engineering-manifest.json` with the `engineering-contract` script.

### Brownfield Path

```bash
ls supabase supabase/migrations 2>/dev/null; supabase --version; grep -rnE 'supabase (db push|link|functions)|version: *latest' .github/workflows
grep -rnE 'service_role|sb_secret_' --include='*.ts' --include='*.tsx' --include='*.dart' . --exclude-dir=node_modules   # must not be in client code
supabase migration list --remote; supabase db diff --remote      # reads the linked database: ask first, name the project
```
Report drift, tables without row level security, service keys in clients, pushes to production without approval. Capture drift with `supabase db diff --remote -f capture_drift`, review every line, and prove `supabase db reset` works locally before turning on the workflow. `supabase migration repair` rewrites history in the target: stop for a yes.

### Day-to-day

One migration per pull request, additive first. Regenerate types in the same commit. Dispatch preview, then production. Never run `supabase db reset --remote`, and never edit a migration that has been applied.

## Owned Files & Environment Contract

`supabase/**`, the generated types file, `scripts/verify.d/70-supabase.sh`, `.github/workflows/deploy-supabase.yml`.

Clients get the project URL and the publishable key with the framework prefix. The secret key is server-only. `DATABASE_URL` / `DATABASE_DIRECT_URL` as in `engineering-contract`; migrations use the direct one.

## Verification & Smoke Tests

```bash
supabase db start && supabase db reset && supabase test db          # "no pgTAP tests found" exits 1
bash scripts/verify.d/70-supabase.sh
```
```bash
actionlint .github/workflows/deploy-supabase.yml                # exit 0
gh workflow run deploy-supabase.yml --ref <default-branch> -f environment=preview -f commit=$(git rev-parse HEAD)    # stop for a yes first
gh run watch --exit-status "$(gh run list --workflow deploy-supabase.yml --limit 1 --json databaseId --jq '.[0].databaseId')"
```

Prove the gate can fail before trusting it: dispatch with a commit that has no green CI run, and with `environment=production` while `production` has no reviewers. Both runs must stop in the `gate` job (locally: `node --test <deployable-service-contract>/assets/release-gate.test.mjs`). Also dispatch production without `backup_reference`: it must fail. After apply, the workflow itself requires a dry run that reports `upToDate: true`. Call one function with and without a valid token and expect 2xx and 401.

## Common Failure Modes & Rollback

- **Remote has migrations that are not in the folder**: someone changed the database; capture drift, do not force.
- **`pending migrations changed since the plan`**: a newer push landed; dispatch again.
- **Empty results after enabling row level security**: no `SELECT` policy for that role.
- **401 with a publishable key**: the new keys do not go in the `Authorization` header.
- **Command touched the local stack**: `--remote` was missing.

**Rollback**: SQL migrations have no automatic undo. Write a new forward migration that restores the old shape. Data loss needs the backup or point-in-time recovery (`backup-restore-disaster-recovery`), which overwrites newer writes: stop for a yes. Functions: dispatch the previous commit; that run also checks migrations, and stops if files are missing. Files: the paths under Owned Files; never delete an applied migration.
