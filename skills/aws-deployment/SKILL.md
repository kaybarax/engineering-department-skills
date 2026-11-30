---
name: aws-deployment
description: "Use when deploying a container to AWS: ECS Express Mode or an existing ECS Fargate service, keyless GitHub to AWS login (OIDC role), ECR digests, moving off App Runner or Copilot, or rolling back an ECS deployment."
license: Apache-2.0
metadata:
  department: infrastructure-deployment
  requires: agent-working-agreement engineering-contract software-engineering-architecture-patterns deployable-service-contract
  last-verified: "2026-11-29"
---

# AWS Deployment

## Purpose & When to Use

One container service on ECS with Fargate. **App Runner is closed to new customers** (existing ones may continue; no new features are planned) and AWS names ECS Express Mode as its replacement. AWS Copilot CLI has reached end of support. Static sites, Lambda and EKS are out of scope (`kubernetes-deployment` for EKS).

## Architecture & Design Pattern Mandate

Consult [software-engineering-architecture-patterns](../software-engineering-architecture-patterns/SKILL.md) and [software-engineering-principles](../software-engineering-principles/SKILL.md) before designing or changing anything, and reuse existing code, modules or configuration before writing new: first existing Terraform modules, the shared release gate and VPC.

**Usually fits here:**

- **Immutable artefact, promoted by digest:** the workflow takes a commit and an image digest. It checks that CI passed for the commit, that `<repository>:sha-<commit>` in the registry has that digest (the tag `deployable-service-contract` writes), and copies the same bytes to the cloud registry. It never builds.
- **Keyless federation (least privilege)**: an OIDC role per environment.
- **Canary with automatic rollback**: Express Mode sets it up (5% canary, 3-minute bakes, alarm rollback); a standard service gives control and more to own.
- **Choose the mode by need**: *Express Mode* for one public HTTP container (ECS creates the load balancer, TLS, autoscaling, alarms and canary rollout; no extra charge, you pay for the resources). *Standard service* for workers, private services, several containers, or an existing service.

**Usually wrong here:**

- Static access keys (long-lived and copied); rebuilding per environment (untested bytes); Kubernetes for one service (cost to run).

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
- **`monorepo`**: one workflow copy per service. Up to 25 Express services in a VPC share a load balancer.
- **`greenfield`**: follow the Greenfield Path. **`brownfield`**: audit first, keep what works, change one thing at a time.

## Handoff Contract

- **Consumes**: image digest from `deployable-service-contract`, `GET /health/ready`, container port.
- **Produces**: `.github/workflows/deploy-aws.yml`, role policies from `assets/`.
- **Next Recommended Skills**: `terraform-terragrunt-iac`, `cost-budget-alerts`, `log-aggregation`, `database-migration-safety`, `dns-domain-cutover`.

## Prerequisites & Latest-Version Check

Action SHAs and CLI versions in the asset were looked up on 2026-11-29. Re-check before use: `git ls-remote --tags https://github.com/<owner>/<action>` (use the `^{}` commit of an annotated tag) and `npm view <package> version`. Checked: AWS documentation for App Runner availability, Express Mode resources, update behaviour and deletion, stopping service deployments, and OIDC trust. No AWS API was called.

## Inputs to Confirm

Take the stated default or infer from the project, state the assumption and continue; ask only when no safe default exists or working rule 3 applies. Accounts, targets, recipients and spending have no safe default: ask.

1. Account IDs (separate accounts for preview and production recommended), region, service name.
2. `ECS_MODE`: `express` or `service`.
3. VPC and subnets. Without them Express uses the default VPC.
4. Secrets (Secrets Manager or SSM ARNs) and the task role.
5. Expected monthly cost: load balancer, Fargate tasks around the clock, logs, NAT.

## Step-by-Step Procedure

### Greenfield Path

1. **One-time setup. Show each command, account and cost, and stop for a yes.** Prefer Terraform.
   - OIDC provider: `aws iam create-open-id-connect-provider --url https://token.actions.githubusercontent.com --client-id-list sts.amazonaws.com` (once per account).
   - ECR repository with immutable tags and scan on push.
   - Deploy role: fill [trust-policy.json](assets/trust-policy.json) and [deploy-policy.json](assets/deploy-policy.json). `SUBJECT` is `repo:OWNER/REPO`, or `repo:OWNER@OWNER_ID/REPO@REPO_ID` for repositories created after 15 July 2026 or opted in. Use `StringEquals`, never a `repo:...:*` wildcard. One role per environment; for `preview` change the environment in `sub`.
   - Execution role with `AmazonECSTaskExecutionRolePolicy` plus read access to the named secrets. Express also needs an infrastructure role trusted by `ecs.amazonaws.com` with `AmazonECSInfrastructureRoleforExpressGatewayServices`. Task role with only what the app calls.
2. **Create the service once** (stop for a yes; it starts billing):
   ```bash
   aws ecs create-express-gateway-service --service-name <svc> --cluster <cluster> \
     --primary-container 'image=<repo>@sha256:<digest>,containerPort=<port>' --health-check-path /health/ready \
     --execution-role-arn <arn> --infrastructure-role-arn <arn> --task-role-arn <arn>
   ```
   Name, cluster and infrastructure role cannot be changed later without replacement. The default health path is `/ping`, so always pass ours. For a standard service enable the circuit breaker with rollback; the workflow refuses to deploy without it.
3. **Workflow.** Copy [deploy-aws.yml](assets/deploy-aws.yml).
4. **GitHub settings (stop for a yes; a person with admin rights makes them).** Create environments `preview` and `production`. Both: deployment branches set to "selected branches" with only the default branch. `production` also: required reviewers and "prevent self-review". Store the values below per environment. GitHub creates a missing environment silently and without protection, so the shared gate refuses to run without these rules. Required reviewers need a public repository or GitHub Enterprise; on another plan stop and tell the user. Do not remove the check. `release-gate.yml` is shared: copy it from `deployable-service-contract` once, with `scripts/release-gate.sh` and `.github/release-gate.json`. Not verified on GitHub: the workflows were linted and the gate was tested against a stubbed API only; prove it on the first run (Verification).
   Variables: `SERVICE_NAME`, `TARGET_REPOSITORY`, `AWS_REGION`, `AWS_ACCOUNT_ID`, `AWS_DEPLOY_ROLE_ARN`, `ECS_MODE`, `ECS_CLUSTER`, `CONTAINER_PORT`, `APP_URL`, `SMOKE_MODE`. Express: `ECS_EXECUTION_ROLE_ARN`, `ECS_INFRASTRUCTURE_ROLE_ARN`, `ECS_TASK_ROLE_ARN`, `ECS_ENVIRONMENT_JSON`, `ECS_SECRETS_JSON`, optional `ECS_CPU`, `ECS_MEMORY`, `ECS_MIN_TASKS`, `ECS_MAX_TASKS`. Standard: `CONTAINER_NAME`. No secrets.
5. Record target, environments and evidence in `engineering-manifest.json` with the `engineering-contract` script.

### Brownfield Path

```bash
grep -rnE 'AWS_ACCESS_KEY_ID|AWS_SECRET_ACCESS_KEY|apprunner|copilot|:latest' .github/workflows copilot infra scripts 2>/dev/null
ls copilot apprunner.yaml 2>/dev/null
aws ecs describe-services --cluster <cluster> --services <svc> --query 'services[0].{td:taskDefinition,dc:deploymentConfiguration}'   # read-only, only with a yes to use the account
```
Report static keys, wildcard trust policies, mutable tags, missing circuit breaker. App Runner keeps working for existing customers: do not migrate without a yes. A move runs both in parallel and shifts traffic by DNS (`dns-domain-cutover`). Add the OIDC role, deploy preview with it, then ask before deactivating access keys.

### Day-to-day

Dispatch with commit and digest (and `service` when several are configured); a reviewer approves production. Run migrations first as a separate approved one-off task from the same digest. Change CPU, secrets or scaling through the variables or Terraform, not the console.

## Owned Files & Environment Contract

`.github/workflows/deploy-aws.yml`; role policies live with the infrastructure code.

Names in step 4. `APP_ENV` is `staging` in preview and `production` in production.

## Verification & Smoke Tests

```bash
actionlint .github/workflows/deploy-aws.yml                # exit 0
gh workflow run deploy-aws.yml --ref <default-branch> -f environment=preview -f commit=$(git rev-parse HEAD) \
  -f image_digest=sha256:<digest>   # stop for a yes first
gh run watch --exit-status "$(gh run list --workflow deploy-aws.yml --limit 1 --json databaseId --jq '.[0].databaseId')"
```

Prove the gate can fail before trusting it: dispatch with a commit that has no green CI run, and with `environment=production` while `production` has no reviewers. Both runs must stop in the `gate` job (locally: `node --test <deployable-service-contract>/assets/release-gate.test.mjs`).

```bash
aws accessanalyzer validate-policy --policy-type IDENTITY_POLICY --policy-document file://deploy-policy.json --query 'findings[?findingType!=`SUGGESTION`]'   # expect []
aws ecs describe-service-deployments --service-deployment-arns "$(aws ecs list-service-deployments --cluster <cluster> --service <svc> --query 'serviceDeployments[0].serviceDeploymentArn' --output text)" --query 'serviceDeployments[0].status'   # SUCCESSFUL
```
Both need account access; ask first.

## Common Failure Modes & Rollback

- **`Not authorized to perform sts:AssumeRoleWithWebIdentity`**: `sub` format, environment or `ref` differs.
- **Express tasks never healthy**: health path left at `/ping`, wrong container port, or the app binds to loopback.
- **Canary rolled back**: more than 1% of responses were 4xx or 5xx in the bake period. Public scanners can cause this on a quiet service; read the alarm before retrying.
- **`AccessDenied` on PassRole**: the role is missing from the last policy statement.
- **services-stable succeeded but old code runs**: the circuit breaker restored it; the workflow compares and fails.

**Rollback** (stop for a yes). Deployment still running: `aws ecs stop-service-deployment --service-deployment-arn <arn> --stop-type ROLLBACK`. Finished: dispatch the workflow with the previous commit and digest, or for a standard service `aws ecs update-service --cluster <cluster> --service <svc> --task-definition <previous>` (printed in the run summary). Deleting an Express service also removes its load balancer, certificate and logs when unshared, and cannot be undone: never use it as rollback. Files: `.github/workflows/deploy-aws.yml`.
