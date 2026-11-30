---
name: azure-deployment
description: "Use when deploying a container to Azure Container Apps, setting up keyless GitHub to Azure login (Entra federated credential), shifting revision traffic, rolling back on Azure, or hosting a static site on Static Web Apps."
license: Apache-2.0
metadata:
  department: infrastructure-deployment
  requires: agent-working-agreement engineering-contract software-engineering-architecture-patterns deployable-service-contract
  last-verified: "2026-11-29"
---

# Azure Deployment

## Purpose & When to Use

Container Apps from an image that is already built. Static Web Apps is covered in Day-to-day with its limits. AKS: `kubernetes-deployment`.

## Architecture & Design Pattern Mandate

Consult [software-engineering-architecture-patterns](../software-engineering-architecture-patterns/SKILL.md) and [software-engineering-principles](../software-engineering-principles/SKILL.md) before designing or changing anything, and reuse existing code, modules or configuration before writing new: first existing Bicep or Terraform, the shared release gate and registry.

**Usually fits here:**

- **Immutable artefact, promoted by digest:** the workflow takes a commit and an image digest. It checks that CI passed for the commit, that `<repository>:sha-<commit>` in the registry has that digest (the tag `deployable-service-contract` writes), and copies the same bytes to the cloud registry. It never builds.
- **Federated managed identity (least privilege)**: no client secret.
- **Blue/green by revision**: the new revision has 0% until its label URL answers, then 100%. Trade-off: multiple-revision mode keeps old replicas billable if they have minimum replicas; deactivate old revisions after a release.

**Usually wrong here:**

- A `latest` traffic rule (sends users to an untested revision); client secrets or ACR admin user (long-lived); AKS for one service (cost to run).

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

- **`standalone` (default)**: one container app, one workflow.
- **`monorepo`**: one workflow copy per service; apps share one Container Apps environment.
- **`greenfield`**: follow the Greenfield Path. **`brownfield`**: audit first, keep what works, change one thing at a time.

## Handoff Contract

- **Consumes**: image digest from `deployable-service-contract`, `GET /health/live` and `/health/ready`.
- **Produces**: `.github/workflows/deploy-azure.yml`, recorded identity settings.
- **Next Recommended Skills**: `terraform-terragrunt-iac`, `cost-budget-alerts`, `log-aggregation`, `dns-domain-cutover`.

## Prerequisites & Latest-Version Check

Action SHAs and CLI versions in the asset were looked up on 2026-11-29. Re-check before use: `git ls-remote --tags https://github.com/<owner>/<action>` (use the `^{}` commit of an annotated tag) and `npm view <package> version`. Checked: Microsoft Learn pages on Container Apps blue-green deployment and federated credentials. `az` was not run for this skill; check with `az containerapp update --help`.

## Inputs to Confirm

Take the stated default or infer from the project, state the assumption and continue; ask only when no safe default exists or working rule 3 applies. Accounts, targets, recipients and spending have no safe default: ask.

1. Subscription, resource group, region, app and registry names; separate groups for preview and production.
2. External or internal ingress.
3. Key Vault and secret names.
4. Minimum replicas and the expected monthly cost.

## Step-by-Step Procedure

### Greenfield Path

1. **One-time setup. Show every command, subscription and cost, and stop for a yes.** Prefer Terraform or Bicep.
   ```bash
   az identity create -n <app>-deploy-production -g <group>
   az identity federated-credential create --name github-production --identity-name <app>-deploy-production -g <group> \
     --issuer https://token.actions.githubusercontent.com --audiences api://AzureADTokenExchange \
     --subject "<subject>:environment:production"
   ```
   `<subject>` must match the token exactly; wildcards are not supported. Repositories created after 15 July 2026 use `repo:OWNER@OWNER_ID/REPO@REPO_ID`; older ones use `repo:OWNER/REPO` unless they opted in. A mismatch fails at login, not at creation. One identity per environment.
2. **Roles.** Deploy identity: `AcrPush` on the registry, `Container Apps Contributor` on the one app (confirm the built-in role name with `az role definition list`). App identity: `AcrPull`, and `Key Vault Secrets User`. Not `Contributor` on the group. ACR admin user off.
3. **Create the app once** (stop for a yes) with `--revisions-mode multiple`, probes on the two health paths, Key Vault secret references and a pinned traffic rule: `az containerapp ingress traffic set -n <app> -g <group> --revision-weight <revision>=100`. A `latest` rule would send users to an untested revision; the workflow refuses it.
4. **Workflow.** Copy [deploy-azure.yml](assets/deploy-azure.yml).
5. **GitHub settings (stop for a yes; a person with admin rights makes them).** Create environments `preview` and `production`. Both: deployment branches set to "selected branches" with only the default branch. `production` also: required reviewers and "prevent self-review". Store the values below per environment. GitHub creates a missing environment silently and without protection, so the shared gate refuses to run without these rules. Required reviewers need a public repository or GitHub Enterprise; on another plan stop and tell the user. Do not remove the check. `release-gate.yml` is shared: copy it from `deployable-service-contract` once, with `scripts/release-gate.sh` and `.github/release-gate.json`. Not verified on GitHub: the workflows were linted and the gate was tested against a stubbed API only; prove it on the first run (Verification).
   Variables: `SERVICE_NAME`, `TARGET_REPOSITORY`, `AZURE_CLIENT_ID`, `AZURE_TENANT_ID`, `AZURE_SUBSCRIPTION_ID`, `AZURE_RESOURCE_GROUP`, `SMOKE_MODE`. No secrets.
6. Record target, environments and evidence in `engineering-manifest.json` with the `engineering-contract` script.

### Brownfield Path

```bash
grep -rnE 'AZURE_CREDENTIALS|creds:|ACR_PASSWORD|admin-enabled|az containerapp' .github/workflows infra scripts 2>/dev/null
az containerapp show -n <app> -g <group> --query 'properties.configuration.{mode:activeRevisionsMode,ingress:ingress.external,traffic:ingress.traffic}'   # read-only, only with a yes to use the account
```
Report stored client secrets, ACR passwords, plaintext secrets, single-revision mode, `latest` traffic rules. Switching to multiple-revision mode changes how traffic moves: pin traffic in the same approved change. Move login to federation in preview first, then ask before removing the old secret.

### Day-to-day

Dispatch with commit and digest (and `service` when several are configured); a reviewer approves production. After a good release, ask, then deactivate revisions older than the previous one: `az containerapp revision deactivate -n <app> -g <group> --revision <old>`.

**Static Web Apps**: the deploy action authenticates with a deployment token (long-lived; store it per environment, rotate it) and is published only as major tag `v1`, commit `1a947af9992250f3bc2e68ad0754c0b0c11566c9` on 2026-11-29. Check its `action.yml` for a floating container image before trusting the pin. No workflow is shipped for it; for a static site, `cloudflare-web-deployment` or `vercel-web-deployment` avoids this.

## Owned Files & Environment Contract

`.github/workflows/deploy-azure.yml`.

Names in step 5. `APP_ENV` is `staging` in preview and `production` in production.

## Verification & Smoke Tests

```bash
actionlint .github/workflows/deploy-azure.yml                # exit 0
gh workflow run deploy-azure.yml --ref <default-branch> -f environment=preview -f commit=$(git rev-parse HEAD) \
  -f image_digest=sha256:<digest>   # stop for a yes first
gh run watch --exit-status "$(gh run list --workflow deploy-azure.yml --limit 1 --json databaseId --jq '.[0].databaseId')"
```

Prove the gate can fail before trusting it: dispatch with a commit that has no green CI run, and with `environment=production` while `production` has no reviewers. Both runs must stop in the `gate` job (locally: `node --test <deployable-service-contract>/assets/release-gate.test.mjs`). Also dispatch a digest from another commit: it must stop before deploying. Confirm exactly one revision has weight 100: `az containerapp ingress traffic show -n <app> -g <group>`.

## Common Failure Modes & Rollback

- **`AADSTS70021` / `AADSTS700213`**: the federated subject differs from the token; print the job's `sub` format from the repository settings and compare.
- **Cannot pull image**: app identity lacks `AcrPull`.
- **`not in multiple-revision mode` / `pin 100%`**: setup step 3 was skipped.
- **Revision unhealthy**: read `az containerapp logs show --revision <name>`; no traffic was moved.
- **Label URL times out**: internal ingress. Set `SMOKE_MODE=platform`, which relies on revision health.

**Rollback** (stop for a yes): `az containerapp ingress traffic set -n <app> -g <group> --revision-weight <previous>=100 <bad>=0`, reactivating the old revision first if it was deactivated. The previous revision is in the run summary. App-level secret and data changes are not undone. Files: `.github/workflows/deploy-azure.yml`.
