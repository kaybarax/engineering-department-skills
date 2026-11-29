---
name: github-iac-governance
description: >-
  Manage GitHub repositories, branch protection rulesets, deployment
  environments, reviewer gates, OIDC trust, and Actions secrets/variables
  declaratively using Terraform modules.
---

# GitHub IaC Governance

## Purpose & When to Use

Use this skill when codifying GitHub repository security and delivery governance as Infrastructure as Code: repository settings, branch protection / rulesets, deployment environments (`dev`, `staging`, `production`) with required reviewers, Actions variables/secrets scaffolding, and OIDC subject claims. Eliminates click-ops drift across standalone repos or multi-repo microservice fleets.

## Architecture & Design Pattern Mandate

MANDATORY: Consult [software-engineering-architecture-patterns](../software-engineering-architecture-patterns/SKILL.md) before writing modules, and explicitly report to the user **which architecture and design patterns you are applying and why**.

- **Recommended Default Architecture**: **Policy-as-Code Control Plane** — manage GitHub governance in dedicated, auditable Terraform modules separated from cloud runtime infrastructure so security controls can be reviewed and applied independently.
- **Recommended Design Patterns**:
  - **Modular Facade**: Decompose governance into four focused modules: `github-repository`, `github-branch-protection`, `github-environments`, and `github-actions-secrets`.
  - **Environment Promotion Gate**: Enforce branch policies + required human reviewers on `production` environments before OIDC tokens or deployment secrets are minted.
  - **Secret-Name Inventory (Zero Plaintext in Git)**: Declare required secret names/variables in IaC while injecting actual secret values exclusively via runtime environment variables, CI secret stores, or out-of-band sync (never committed to `.tf` or `.tfvars`).

## Topology & Execution Mode

- **Topology**:
  - **`standalone` (Default)**: Governs a single service repository (either inside `infra/github/` or in a central `platform-github-iac` repo managing multiple standalone service repos via `for_each`).
  - **`monorepo` (Optional)**: Placed under `infra/terraform/modules/github-*` and invoked via `infra/terragrunt/{env}/github/*` alongside cloud infrastructure.
- **Execution Mode**:
  - **`greenfield`**: Create the 4 GitHub Terraform modules, configure `integrations/github` provider, and apply repository settings, branch protection, and environments.
  - **`brownfield`**: Run a read-only audit of existing repository settings, branch protection rules, and environments (via `gh api` or GitHub UI). Generate `import` blocks for existing repo/environments before applying so nothing is recreated or overwritten.

## Handoff Contract

- **Consumes**: GitHub owner/org, repository name(s), protected branch patterns (`main`), required CI status checks, environment names (`dev`, `staging`, `production`), reviewer usernames/IDs, and required Actions variable/secret keys.
- **Produces**: Reusable Terraform modules (`github-repository`, `github-branch-protection`, `github-environments`, `github-actions-secrets`), live composition config, and `import` helper instructions.
- **Next Recommended Skills**: `terraform-terragrunt-iac`, `ci-cd-github-actions`, `vercel-web-deployment`, `eas-mobile-deployment`.

## Prerequisites & Latest-Version Check

Before authoring modules, **verify the latest stable versions on the web** (Terraform Registry):
- `integrations/github` provider (e.g., `~> 6.x`) — verify whether `github_repository_ruleset` is preferred over legacy `github_branch_protection` for the target org/plan.
- `terraform` >= 1.9.0 (or latest OpenTofu).
- Authentication: GitHub App installation token (recommended for orgs) or fine-grained PAT (`GITHUB_TOKEN`) with `Administration`, `Environments`, and `Secrets` write scopes.

## Inputs to Confirm

1. Topology: single repo (`standalone`), fleet of standalone repos (`for_each`), or `monorepo`?
2. Repository visibility (`private` vs `public`) and merge policy (squash-only, delete branch on merge)?
3. Protected branches and required status check contexts (e.g., `ci / quality`, `ci / test`)?
4. Environments (`dev`, `staging`, `production`) and reviewer user IDs / team slugs for production approvals?

## Step-by-Step Procedure

### Greenfield Path

1. **Configure `integrations/github` provider**:
   - Pin provider version in `versions.tf` and set `owner = var.github_owner` (credentials supplied via `GITHUB_TOKEN` or GitHub App env vars).
2. **Author `github-repository` module**:
   - Configure `visibility`, `allow_squash_merge = true`, `allow_merge_commit = false`, `delete_branch_on_merge = true`, `vulnerability_alerts = true`, and `security_and_analysis` (Dependabot/secret scanning where supported by plan).
   - Set `lifecycle { prevent_destroy = true }` so Terraform can never accidentally delete a repository.
3. **Author `github-branch-protection` module**:
   - Use `github_branch_protection` (or `github_repository_ruleset`) for `main`:
     - Require pull request reviews (`required_approving_review_count >= 1`, `dismiss_stale_reviews = true`).
     - Require status checks (`strict = true`, list of CI job contexts).
     - Enforce `allows_force_pushes = false`, `allows_deletions = false`, and `enforce_admins` (configurable).
4. **Author `github-environments` module**:
   - Create `dev`, `staging`, and `production` environments via `for_each`.
   - Attach `reviewers` (`users` / `teams`) and `wait_timer` to `production`.
   - Restrict `deployment_branch_policy` on `production` to protected branches (`main`) so feature branches cannot mint production OIDC tokens.
5. **Author `github-actions-secrets` module**:
   - Manage non-sensitive `github_actions_variable` / `github_actions_environment_variable` values directly.
   - For sensitive secrets (`github_actions_secret` / `github_actions_environment_secret`), accept `sensitive = true` inputs sourced from environment variables or a secret manager data source — never commit plaintext values.
   - Optionally configure `github_actions_organization_oidc_subject_claim_customization_template` or repo-level OIDC claims (`repo`, `environment`, `ref`).

### Brownfield Path

1. **Read-only audit**: Inspect existing repo settings, branch protections, and environments using `gh api repos/<owner>/<repo>` and `gh api repos/<owner>/<repo>/environments`.
2. **Conflict report**: Identify drift (e.g., force-push enabled, missing required checks, unprotected production environment, stale admin bypass).
3. **Import before apply**:
   - Add Terraform `import {}` blocks for the existing repository (`github_repository.this`) and environments (`github_repository_environment.this["production"]`).
   - Run `terraform plan` and verify zero destructive replacements before running `terraform apply`.

## Owned Files & Environment Contract

- **Owned Files**: `infra/terraform/modules/github-repository/*`, `infra/terraform/modules/github-branch-protection/*`, `infra/terraform/modules/github-environments/*`, `infra/terraform/modules/github-actions-secrets/*`, and live Terragrunt/Terraform root config.
- **Environment Contract**:
  ```dotenv
  GITHUB_OWNER=my-org
  GITHUB_TOKEN=ghp_or_github_app_token   # Never commit
  ```

## Verification & Smoke Tests

```bash
# Format and validate all GitHub modules
terraform fmt -check -recursive infra/terraform/modules/github-*
terraform -chdir=infra/github init -backend=false
terraform -chdir=infra/github validate

# Dry-run plan against GitHub API
terraform -chdir=infra/github plan

# Verify live protection & environments via GitHub CLI
gh api "repos/${GITHUB_OWNER}/${GITHUB_REPO}/branches/main/protection" --jq '.required_status_checks.contexts'
gh api "repos/${GITHUB_OWNER}/${GITHUB_REPO}/environments" --jq '.environments[].name'
```

## Common Failure Modes & Rollback

- **`403 Resource not accessible by integration`**: PAT or GitHub App lacks `Administration: write` or `Environments: write` permission — upgrade token scopes.
- **Branch protection fails on free private repo**: GitHub Free private repos have limited branch protection API support; verify org/repo plan or use Rulesets where available.
- **Accidental repo deletion risk**: Always keep `lifecycle { prevent_destroy = true }` on `github_repository`.
- **Rollback**: Revert the governance commit in Git and re-run `terraform plan && terraform apply` to restore prior branch protection and environment rules.
