---
name: terraform-terragrunt-iac
description: >-
  Architect cloud-agnostic Terraform and Terragrunt Infrastructure as Code with
  remote state locking, environment layering (dev/staging/prod), modular
  vocabulary for networking, compute, databases, secrets, TLS, OIDC, and drift
  detection across AWS, GCP, Azure, DigitalOcean, Hetzner, or Cloudflare.
---

# Terraform & Terragrunt IaC

## Purpose & When to Use

Use this skill when designing, scaffolding, or refactoring production Infrastructure as Code using Terraform (or OpenTofu) and Terragrunt. It enforces a **cloud-agnostic module vocabulary** and DRY environment layering (`dev`, `staging`, `prod`) so teams can target AWS, GCP, Azure, DigitalOcean, Hetzner, Cloudflare, or hybrid VPS setups without rewriting their orchestration conventions.

## Architecture & Design Pattern Mandate

MANDATORY: Consult [software-engineering-architecture-patterns](../software-engineering-architecture-patterns/SKILL.md) before writing IaC modules, and explicitly report to the user **which architecture and design patterns you are applying and why**.

- **Recommended Default Architecture**: **Layered Composable Infrastructure (Modules + Live Stacks)** — separate reusable, versioned Terraform modules (`infra/terraform/modules/`) from environment-specific live compositions (`infra/terragrunt/{dev,staging,prod}/`).
- **Recommended Design Patterns**:
  - **DRY Configuration Inheritance (`root.hcl` + `env.hcl` + `account.hcl`)**: Centralize remote state backend, provider version pins, and common tags/labels in `root.hcl` and inherit them via `include "root"`.
  - **Adapter / Pluggable Provider Boundary**: Keep a consistent module vocabulary (`network`, `compute`, `database`, `cache`, `secrets`, `tls-edge`, `oidc-identity`, `observability`) where each cloud provider is a swappable implementation behind standardized inputs/outputs.
  - **Explicit Dependency DAG (`dependency` blocks)**: Pass outputs (VPC IDs, subnet IDs, secret ARNs/IDs) between Terragrunt units with `mock_outputs` so `plan` works before initial `apply`.
  - **Least-Privilege OIDC Identity**: Authenticate CI/CD pipelines via short-lived OIDC federation instead of static long-lived cloud access keys.

## Topology & Execution Mode

- **Topology**:
  - **`standalone` (Default)**: Dedicated infrastructure repository (or `infra/` folder inside a standalone service repo) managing one service or a shared platform layer.
  - **`monorepo` (Optional)**: Root `infra/terraform/modules/` + `infra/terragrunt/{dev,staging,prod}/` managing shared platform resources and per-app compute/secrets units.
- **Execution Mode**:
  - **`greenfield`**: Bootstrap remote state backend, `root.hcl`, `account.hcl`, environment `env.hcl` files, core provider modules, and CI plan/apply/drift workflows.
  - **`brownfield`**: Run a read-only audit (`terraform version`, `terragrunt --version`, existing `.tf`/`.hcl` files, state backend config). Report hardcoded credentials, unpinned providers, monolithic state files, or missing state locking. Migrate incrementally using `import` blocks (`terraform 1.5+`) and `moved` blocks — never destroy live resources.

## Handoff Contract

- **Consumes**: Target cloud provider(s) (AWS, GCP, Azure, DigitalOcean, Hetzner, Cloudflare), environments (`dev`, `staging`, `prod`), required service resources (network, compute, DB, cache, secrets, DNS/TLS), and container image/deploy contracts.
- **Produces**: `infra/terraform/modules/*`, `infra/terragrunt/root.hcl`, `infra/terragrunt/{env}/*`, state bootstrap config, and CI plan/apply/drift-detection workflows.
- **Next Recommended Skills**: `github-iac-governance`, `kubernetes-deployment`, `self-managed-vps-cloud`, `ci-cd-github-actions`.

## Prerequisites & Latest-Version Check

Before scaffolding, **verify the latest stable versions on the web** (HashiCorp Releases / OpenTofu / Gruntwork Terragrunt / Terraform Registry):
- `terraform` (or `tofu`) CLI version and `required_version` constraint
- `terragrunt` CLI version (check latest `run-all` / `run --all` CLI flags and `root.hcl` syntax)
- Target provider versions (e.g., `hashicorp/aws`, `hashicorp/google`, `hashicorp/azurerm`, `digitalocean/digitalocean`, `hetznercloud/hcloud`, `cloudflare/cloudflare`)
- `tflint` and `trivy` / `checkov` for IaC static analysis

## Inputs to Confirm

1. Target cloud provider(s) and regions (e.g., AWS, GCP, Hetzner + Cloudflare, DigitalOcean)?
2. Remote state backend choice (S3 + native lockfile/DynamoDB, GCS, Azure Blob, Cloudflare R2/S3-compatible, or HCP Terraform)?
3. Environments to provision (default: `dev`, `staging`, `prod`) and whether accounts/projects are isolated per environment?
4. Core modules needed: networking, compute (ECS/Cloud Run/K8s/VPS), database, cache, secrets, DNS/TLS, OIDC CI identity?

## Step-by-Step Procedure

### Greenfield Path

1. **Create directory layout**:
   ```text
   infra/
     terraform/
       modules/
         <provider>-network/
         <provider>-compute/
         <provider>-database/
         <provider>-cache/
         <provider>-secrets/
         <provider>-oidc/
         <provider>-observability/
     terragrunt/
       root.hcl
       account.hcl
       dev/{env.hcl, <units>/terragrunt.hcl}
       staging/{env.hcl, <units>/terragrunt.hcl}
       prod/{env.hcl, <units>/terragrunt.hcl}
   ```
2. **Author `infra/terragrunt/root.hcl`**:
   - Read `account.hcl` and `env.hcl` via `read_terragrunt_config(find_in_parent_folders(...))`.
   - Configure `remote_state` with encryption at rest, state locking, and key `${path_relative_to_include()}/terraform.tfstate` driven by environment variables (`TG_STATE_BUCKET`, etc.).
   - Use `generate "provider"` to pin Terraform and provider versions and apply consistent `default_tags` / `common_labels` (`app`, `environment`, `managed_by = "terraform"`).
3. **Author reusable Terraform modules (`infra/terraform/modules/*`)**:
   - Every module MUST have `main.tf`, `variables.tf` (with descriptions + `validation` blocks), `outputs.tf`, and `versions.tf`.
   - Never hardcode secrets in `.tf` or `.tfvars`; create secret containers/placeholders via IaC and inject values out-of-band or via secret manager references.
   - Enforce least-privilege IAM/RBAC, encrypted storage, private database subnets (zero public DB exposure), and TLS 1.2+ on ingress/load balancers.
4. **Wire Terragrunt live units**:
   - Reference local modules (`source = "../../../../terraform/modules/<module>"`) or versioned Git tags.
   - Connect units via `dependency` blocks with `mock_outputs_allowed_terraform_commands = ["validate", "plan"]`.
5. **Add drift detection & CI guardrails**:
   - Configure PR workflow running `terragrunt hclfmt --check`, `terraform fmt -check -recursive`, `tflint`, and `terragrunt run-all plan` (read-only).
   - Gate `apply` on protected `staging`/`prod` GitHub Environments with manual approval for `prod`.
   - Schedule daily read-only `plan -detailed-exitcode` job to alert on infrastructure drift.

### Brownfield Path

1. **Read-only audit**: Inspect existing `.tf`/`.hcl` files, state backend, and cloud resources.
2. **Conflict report**: Highlight unencrypted/local state, broad IAM wildcards, monolithic blast-radius state, or provider version drift. Confirm migration plan before touching state.
3. **Safe incremental adoption**:
   - Never `destroy` production resources to reorganize modules; use Terraform `import {}` and `moved {}` blocks or `terraform state mv` with a verified state backup first.
   - Introduce Terragrunt wrappers unit-by-unit, verifying `plan` reports `0 to add, 0 to change, 0 to destroy` after each refactor.

## Owned Files & Environment Contract

- **Owned Files**: `infra/terraform/modules/*/{main.tf,variables.tf,outputs.tf,versions.tf}`, `infra/terragrunt/root.hcl`, `infra/terragrunt/account.hcl`, `infra/terragrunt/{dev,staging,prod}/env.hcl`, `infra/terragrunt/{dev,staging,prod}/**/terragrunt.hcl`, `.tflint.hcl`.
- **Environment Contract**:
  ```dotenv
  TG_STATE_BUCKET=my-org-tf-state
  TG_STATE_LOCK_TABLE=my-org-tf-locks   # if using DynamoDB locking
  TG_STATE_KMS_KEY_ID=alias/tf-state    # optional KMS encryption
  TF_VAR_project=my-app
  ```

## Verification & Smoke Tests

```bash
# Format & lint checks
terraform fmt -check -recursive infra/terraform
terragrunt hclfmt --check --terragrunt-working-dir infra/terragrunt

# Validate all units in dev (no cloud mutations)
cd infra/terragrunt/dev && terragrunt run-all validate

# Plan without applying (requires cloud credentials / OIDC)
cd infra/terragrunt/dev && terragrunt run-all plan -lock=false
```

## Common Failure Modes & Rollback

- **State lock stuck after interrupted CI run**: Confirm no other job is running, then run `terragrunt force-unlock <LOCK_ID>`.
- **Circular or missing dependency outputs during initial plan**: Add `mock_outputs` and `mock_outputs_allowed_terraform_commands = ["validate", "plan"]` to `dependency` blocks.
- **Accidental destructive plan on stateful resources**: Set `lifecycle { prevent_destroy = true }` on databases, state buckets, KMS keys, and DNS zones.
- **Rollback**: Revert the offending PR/commit in Git and re-run `terragrunt run-all plan` + `apply` to converge back to the prior known-good state; restore versioned remote state snapshot only as a last resort.
