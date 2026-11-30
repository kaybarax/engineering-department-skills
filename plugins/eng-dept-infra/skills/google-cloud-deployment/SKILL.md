---
name: google-cloud-deployment
description: "Use when deploying a container to Google Cloud Run, setting up keyless GitHub to Google Cloud login (Workload Identity Federation), shifting Cloud Run traffic, or rolling back a Cloud Run revision."
license: Apache-2.0
metadata:
  department: infrastructure-deployment
  requires: agent-working-agreement engineering-contract software-engineering-architecture-patterns deployable-service-contract
  last-verified: "2026-11-29"
---

# Google Cloud Deployment

## Purpose & When to Use

Cloud Run services from an image that is already built. Cloud Run jobs and migrations: see Day-to-day. Kubernetes on Google Cloud: `kubernetes-deployment`.

## Architecture & Design Pattern Mandate

Consult [software-engineering-architecture-patterns](../software-engineering-architecture-patterns/SKILL.md) and [software-engineering-principles](../software-engineering-principles/SKILL.md) before designing or changing anything, and reuse existing code, modules or configuration before writing new: first existing Terraform, the shared release gate and registry.

**Usually fits here:**

- **Immutable artefact, promoted by digest:** the workflow takes a commit and an image digest. It checks that CI passed for the commit, that `<repository>:sha-<commit>` in the registry has that digest (the tag `deployable-service-contract` writes), and copies the same bytes to the cloud registry. It never builds.
- **Keyless federation (least privilege)**: short-lived tokens, no JSON keys.
- **Blue/green by tagged revision**: a new revision gets no traffic until its own URL answers, then traffic shifts. Trade-off: propagation is not instant, and during a shift either revision can answer, so schema changes must work with both (`database-migration-safety`).
- **Expand and contract** for schema changes, for the same reason.

**Usually wrong here:**

- JSON keys and the default compute service account (broad, long-lived); long background work inside a request service (use a job).

**Explain as you go:** state the choice and reason at the size `software-engineering-architecture-patterns` gives (a rejected alternative from Significant up), in the reply or where the work is recorded, then continue. No approval stop for a design choice; working rule 3 still requires a yes first for: account, project or paid resource creation, applies, deploys, traffic moves and rollbacks.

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

- **`standalone` (default)**: one service, one workflow.
- **`monorepo`**: one workflow copy per service, with `SERVICE_NAME` set in the job.
- **`greenfield`**: follow the Greenfield Path. **`brownfield`**: audit first, keep what works, change one thing at a time.

## Handoff Contract

- **Consumes**: image digest from `deployable-service-contract`, `GET /health/ready`, `PORT`.
- **Produces**: `.github/workflows/deploy-gcp.yml`, recorded federation settings.
- **Next Recommended Skills**: `terraform-terragrunt-iac` (own the setup as code), `cost-budget-alerts`, `log-aggregation`, `dns-domain-cutover`.

## Prerequisites & Latest-Version Check

Action SHAs and CLI versions in the asset were looked up on 2026-11-29. Re-check before use: `git ls-remote --tags https://github.com/<owner>/<action>` (use the `^{}` commit of an annotated tag) and `npm view <package> version`. Checked: Cloud Run traffic-migration docs, Workload Identity Federation pipeline docs. `gcloud` was not run for this skill; check flags with `gcloud run deploy --help`.

## Inputs to Confirm

Take the stated default or infer from the project, state the assumption and continue; ask only when no safe default exists or working rule 3 applies. Accounts, targets, recipients and spending have no safe default: ask.

1. Project ID and number, region, service name; separate projects for preview and production (recommended).
2. Public or internal ingress.
3. Runtime secrets and their Secret Manager names.
4. Minimum instances, concurrency and the expected monthly cost.

## Step-by-Step Procedure

### Greenfield Path

1. **One-time setup. Show every command, project and cost, and stop for a yes.** Prefer Terraform.
   ```bash
   gcloud iam workload-identity-pools create github-production --location=global
   gcloud iam workload-identity-pools providers create-oidc github --location=global --workload-identity-pool=github-production \
     --issuer-uri="https://token.actions.githubusercontent.com/" \
     --attribute-mapping="google.subject=assertion.sub,attribute.repository_id=assertion.repository_id,attribute.environment=assertion.environment" \
     --attribute-condition="assertion.repository_id == '<numeric-repo-id>' && assertion.ref == 'refs/heads/main' && assertion.environment == 'production'"
   gcloud iam service-accounts add-iam-policy-binding <deploy-sa> --role=roles/iam.workloadIdentityUser \
     --member="principalSet://iam.googleapis.com/projects/<project-number>/locations/global/workloadIdentityPools/github-production/attribute.environment/production"
   ```
   Numeric IDs (`gh api repos/<owner>/<repo> --jq .id`) survive renames and cannot be re-registered. **One pool per environment**, with one provider each, and preferably one project each: repeat with `github-preview`, `assertion.environment == 'preview'` and the preview account. Never bind `attribute.repository_id` or the whole pool: every job of the repository, preview included, could then act as the production account.
2. **Roles.** Deploy account: `roles/artifactregistry.writer` on the one repository, `roles/run.developer` on the service, `roles/iam.serviceAccountUser` on the runtime account only. Runtime account: `roles/secretmanager.secretAccessor` on named secrets. Nothing at project level; never `editor` or `owner`.
3. **Create the service once** (stop for a yes): `--no-traffic` cannot be used when creating one. Include `--service-account`, `--set-secrets="DATABASE_URL=database-url:<version-number>"`, startup probe on `/health/ready`, liveness on `/health/live`, and for a private service `--no-allow-unauthenticated`. Pin secret versions; `latest` changes without a deployment.
4. **Workflow.** Copy [deploy-gcp.yml](assets/deploy-gcp.yml).
5. **GitHub settings (stop for a yes; a person with admin rights makes them).** Create environments `preview` and `production`. Both: deployment branches set to "selected branches" with only the default branch. `production` also: required reviewers and "prevent self-review". Store the values below per environment. GitHub creates a missing environment silently and without protection, so the shared gate refuses to run without these rules. Required reviewers need a public repository or GitHub Enterprise; on another plan stop and tell the user. Do not remove the check. `release-gate.yml` is shared: copy it from `deployable-service-contract` once, with `scripts/release-gate.sh` and `.github/release-gate.json`. Not verified on GitHub: the workflows were linted and the gate was tested against a stubbed API only; prove it on the first run (Verification).
   Variables: `SERVICE_NAME`, `TARGET_REPOSITORY`, `GCP_PROJECT_ID`, `GCP_REGION`, `GCP_WORKLOAD_IDENTITY_PROVIDER`, `GCP_DEPLOY_SERVICE_ACCOUNT`, `SMOKE_MODE`. No secrets.
6. Record target, environments and evidence in `engineering-manifest.json` with the `engineering-contract` script.

### Brownfield Path

```bash
grep -rnE 'GCP_SA_KEY|credentials_json|gcloud (run|builds)|:latest' .github/workflows scripts 2>/dev/null
gcloud iam service-accounts get-iam-policy <deploy-sa> --format=json | grep -E 'attribute.repository|/\*"' && echo "FAIL any environment can act as this account"   # read-only, only with a yes
git ls-files | xargs grep -lE '"type": *"service_account"' 2>/dev/null && echo "FAIL key file in Git"
gcloud run services describe <svc> --region <region> --format='json(spec.template.spec.serviceAccountName,status.traffic)'   # read-only, only with a yes to use the account
```
Report JSON keys, `:latest` images, the default compute service account, broad roles. Add federation beside the key, deploy preview with it, then ask before disabling the key (disable first, delete after a week).

### Day-to-day

Dispatch with commit and digest (and `service` when several are configured); a reviewer approves production. Migrations run as a separate approved Cloud Run job before the traffic shift, using the same digest. To redeploy an old release, dispatch its commit and digest.

## Owned Files & Environment Contract

`.github/workflows/deploy-gcp.yml`.

Names in step 5. The service reads its own variables from `engineering-contract`; `APP_ENV` is `staging` in preview and `production` in production.

## Verification & Smoke Tests

```bash
actionlint .github/workflows/deploy-gcp.yml                # exit 0
gh workflow run deploy-gcp.yml --ref <default-branch> -f environment=preview -f commit=$(git rev-parse HEAD) \
  -f image_digest=sha256:<digest>   # stop for a yes first
gh run watch --exit-status "$(gh run list --workflow deploy-gcp.yml --limit 1 --json databaseId --jq '.[0].databaseId')"
```

Prove the gate can fail before trusting it: dispatch with a commit that has no green CI run, and with `environment=production` while `production` has no reviewers. Both runs must stop in the `gate` job (locally: `node --test <deployable-service-contract>/assets/release-gate.test.mjs`). Also dispatch a digest that belongs to another commit: it must stop before deploying. Confirm the running image: `gcloud run services describe <svc> --region <region> --format="value(spec.template.spec.containers[0].image)"` equals the digest.

## Common Failure Modes & Rollback

- **`iam.serviceAccounts.actAs` denied**: missing `serviceAccountUser` on the runtime account.
- **Federation denied**: the token's `environment`, `ref` or repository ID does not match the condition.
- **`traffic is split`**: an earlier canary is open; finish it first.
- **Container failed to listen**: the app ignores `PORT` or binds to loopback.
- **Smoke test 403**: private service. Set `SMOKE_MODE=platform`, which relies on the startup probe.

**Rollback** (stop for a yes): `gcloud run services update-traffic <svc> --region <region> --to-revisions <previous>=100`. The previous revision is in the run summary. Cloud Run does not re-check health before routing, and later deployments keep that split until traffic is moved again. Data and secret changes are not undone. Files: `.github/workflows/deploy-gcp.yml`.
