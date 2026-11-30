---
name: railway-deployment
description: "Use when deploying services or databases to Railway, writing .railway/railway.ts, migrating off railway.toml or railway.json, private networking between Railway services, or rolling back a Railway deployment."
license: Apache-2.0
metadata:
  department: infrastructure-deployment
  requires: agent-working-agreement engineering-contract software-engineering-architecture-patterns deployable-service-contract
  last-verified: "2026-11-29"
---

# Railway Deployment

## Purpose & When to Use

Containers and managed databases on Railway. **`railway.toml` and `railway.json` (config as code) are deprecated**: new services cannot use them, and existing ones stop working on 2027-01-01. The replacement is infrastructure as code in `.railway/railway.ts`.

## Architecture & Design Pattern Mandate

Consult [software-engineering-architecture-patterns](../software-engineering-architecture-patterns/SKILL.md) and [software-engineering-principles](../software-engineering-principles/SKILL.md) before designing or changing anything, and reuse existing code, modules or configuration before writing new: first the project's existing services and `.railway/railway.ts`.

**Usually fits here:**

- **Declarative infrastructure with plan and apply**: [railway.ts](assets/railway.ts) describes the project; the plan is approved before it is applied, and the applied plan is the approved one.
- **Immutable artefact, promoted by digest**: the workflow takes a commit and an image digest, checks that CI passed and that `<repository>:sha-<commit>` has that digest, and deploys that image. Railway builds nothing. Trade-off: this gives up Railway's own builds and GitHub auto-deploy, in exchange for the same bytes in every environment.
- **Private by default (least privilege)**: only the gateway or web service gets a domain.

**Usually wrong here:**

- Dashboard edits beside the file (drift); `railway up` as a check (it deploys); a public domain per service.

**Explain as you go:** state the choice and reason at the size `software-engineering-architecture-patterns` gives (a rejected alternative from Significant up), in the reply or where the work is recorded, then continue. No approval stop for a design choice; working rule 3 still requires a yes first for: applies, deploys, deletions and rollbacks.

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

- **`standalone` (default)**: `.railway/railway.ts` at the root.
- **`monorepo`**: one authoring file lists every service. For several repositories in one project use partial ownership (Railway docs, "Multi-repo projects").
- **`greenfield`**: follow the Greenfield Path. **`brownfield`**: audit first, keep what works, change one thing at a time.

## Handoff Contract

- **Consumes**: image digest from `deployable-service-contract` (Railway must be able to pull it), `GET /health/ready`.
- **Produces**: `.railway/railway.ts`, `.github/workflows/deploy-railway.yml`.
- **Next Recommended Skills**: `postgresql-migrations-orm`, `backup-restore-disaster-recovery`, `cost-budget-alerts`, `dns-domain-cutover`.

## Prerequisites & Latest-Version Check

Action SHAs and CLI versions in the asset were looked up on 2026-11-29. Re-check before use: `git ls-remote --tags https://github.com/<owner>/<action>` (use the `^{}` commit of an annotated tag) and `npm view <package> version`. Checked: Railway docs (infrastructure as code, deployment actions, PostgreSQL), `@railway/cli` 5.77.0 `--help`, and the types in the `railway` package 3.19.1.

## Inputs to Confirm

Take the stated default or infer from the project, state the assumption and continue; ask only when no safe default exists or working rule 3 applies. Accounts, targets, recipients and spending have no safe default: ask.

1. Project, environment and service names.
2. Which services are public.
3. Image registry visibility. A private registry needs credentials set on the service by a person, and may need a paid plan.
4. Plan and expected usage cost.

## Step-by-Step Procedure

### Greenfield Path

1. **Author.** Install an exact version of the `railway` package as a dev dependency and adapt [railway.ts](assets/railway.ts). It refuses to run without a digest in `IMAGE_REF`. `preserve()` keeps values set in Railway out of Git.
2. **Databases.** Use `db.env.DATABASE_URL`, which is the private connection. `DATABASE_PUBLIC_URL` exists only while public access is on; keep it off. `DATABASE_PRIVATE_URL` is not a variable of the current template.
3. **Networking.** Call other services at `<service>.env.RAILWAY_PRIVATE_DOMAIN`. Listen on `::` so private IPv6 works.
4. **Workflow.** Copy [deploy-railway.yml](assets/deploy-railway.yml). It maps the secret to `RAILWAY_TOKEN`, the name the CLI reads.
5. **GitHub settings (stop for a yes; a person with admin rights makes them).** Create environments `preview` and `production`. Both: deployment branches set to "selected branches" with only the default branch. `production` also: required reviewers and "prevent self-review". Store the values below per environment. GitHub creates a missing environment silently and without protection, so the shared gate refuses to run without these rules. Required reviewers need a public repository or GitHub Enterprise; on another plan stop and tell the user. Do not remove the check. `release-gate.yml` is shared: copy it from `deployable-service-contract` once, with `scripts/release-gate.sh` and `.github/release-gate.json`. Not verified on GitHub: the workflows were linted and the gate was tested against a stubbed API only; prove it on the first run (Verification).
   Variables: `SERVICE_NAME`, `RAILWAY_ENVIRONMENT`, `APP_URL` (leave empty for a private service). Secret: `RAILWAY_TOKEN`, a project token, which is limited to one Railway environment; create one per environment.
6. **Stop for a yes** before the first apply: it creates billed resources. Each production run asks twice, once to show the plan and once to apply it. A plan that deletes something fails on purpose; a person runs it after a backup.
7. Record target, environments and evidence in `engineering-manifest.json` with the `engineering-contract` script.

### Brownfield Path

```bash
ls railway.toml railway.json nixpacks.toml .railway 2>/dev/null; grep -rnE 'railway (up|redeploy)|railwayapp/cli|RAILWAY_' .github/workflows
grep -rnE 'DATABASE_PRIVATE_URL|DATABASE_PUBLIC_URL' --include='*.ts' --include='*.js' --include='.env*' --include='*.toml' . --exclude-dir=node_modules
```
With `railway.toml` or `railway.json`, migrate before 2027-01-01, one environment at a time:
1. `railway config migrate` (preview only), then `railway config migrate --apply` (writes the file, changes nothing in Railway).
2. `railway config plan` and read it for deletions of volumes or services. **Stop for a yes.**
3. `railway config migrate cutover` (undo: `railway config migrate undo`), then `railway config apply`.
4. Delete the old file in a later commit; deleting it first breaks the build.

Keep GitHub auto-deploy until a preview deployment by digest works.

### Day-to-day

Infrastructure change: edit `railway.ts` in a pull request, then dispatch with the running digest. New release: dispatch with the new digest. Migrations: a `preDeploy` command, only if it is safe to run twice; see `database-migration-safety`.

## Owned Files & Environment Contract

`.railway/railway.ts`, `.github/workflows/deploy-railway.yml`.

Names in step 5. `PORT` and `APP_ENV` come from `railway.ts`.

## Verification & Smoke Tests

```bash
npx --no-install tsx --version   # must be installed, or the next line proves nothing
if out=$(IMAGE_REF=bad npx --no-install tsx .railway/railway.ts 2>&1); then echo "FAIL: accepted"; exit 1; fi; grep -q IMAGE_REF <<<"$out"   # refused for the right reason
npx tsc --noEmit --skipLibCheck --module esnext --moduleResolution bundler --types node .railway/railway.ts
railway config plan --environment <env> --detailed-exit-code   # read-only: 0 none, 2 pending. Needs a token; ask first
```
```bash
actionlint .github/workflows/deploy-railway.yml                # exit 0
gh workflow run deploy-railway.yml --ref <default-branch> -f environment=preview -f commit=$(git rev-parse HEAD) \
  -f image_digest=sha256:<digest>   # stop for a yes first
gh run watch --exit-status "$(gh run list --workflow deploy-railway.yml --limit 1 --json databaseId --jq '.[0].databaseId')"
```

Prove the gate can fail before trusting it: dispatch with a commit that has no green CI run, and with `environment=production` while `production` has no reviewers. Both runs must stop in the `gate` job (locally: `node --test <deployable-service-contract>/assets/release-gate.test.mjs`). `railway up` is a deployment, not a check; do not use it here. Afterwards `curl -fsS https://<domain>/health/ready`.

## Common Failure Modes & Rollback

- **`ECONNREFUSED` on `*.railway.internal`**: the service listens on IPv4 only.
- **Plan refuses a service**: its Config File path is still set; run the cutover.
- **Apply rejected as stale**: someone changed the environment; dispatch again for a new plan.
- **Image pull fails**: registry credentials missing on the service.
- **Unauthorized**: `RAILWAY_TOKEN` holds an account token or the wrong environment's token.

**Rollback** (stop for a yes): dispatch the workflow with the previous commit and digest. Faster: dashboard, Deployments, the earlier one, Rollback, which restores its image and variables while it is inside the plan's retention. `railway redeploy` repeats the *latest* deployment and is not a rollback. After a dashboard rollback, dispatch the same digest so `railway.ts` and reality agree. Database contents are not undone. Files: `.railway/railway.ts`, `.github/workflows/deploy-railway.yml`.
