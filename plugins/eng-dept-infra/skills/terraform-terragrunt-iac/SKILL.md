---
name: terraform-terragrunt-iac
description: "Use when creating or changing cloud infrastructure as code with Terraform, OpenTofu or Terragrunt: modules, remote state and locking, plans, applies, drift, imports, or a failed or risky apply."
license: Apache-2.0
metadata:
  department: infrastructure-deployment
  requires: agent-working-agreement engineering-contract software-engineering-architecture-patterns deployable-service-contract
  last-verified: "2026-11-29"
---

# Terraform & Terragrunt IaC

## Purpose & When to Use

Infrastructure as code with small state files, locked remote state, reviewed saved plans and a guard against deletions. For one small stack plain Terraform or OpenTofu is enough; add Terragrunt when several units or environments repeat the same wiring.

## Architecture & Design Pattern Mandate

Consult [software-engineering-architecture-patterns](../software-engineering-architecture-patterns/SKILL.md) and [software-engineering-principles](../software-engineering-principles/SKILL.md) before designing or changing anything, and reuse existing code, modules or configuration before writing new: first existing modules, state and provider resources (import before creating).

**Usually fits here:**

- **Infrastructure as code, modules plus live units**: reusable modules in `infra/terraform/modules/`, one unit per deployable piece in `infra/terragrunt/<env>/`. Small state limits blast radius (bulkhead); the cost is ordering between units.
- **Adapter by shared interface**: modules for the same purpose share variable and output names, so a caller changes `source` only (example: the two firewalls in `self-managed-vps-cloud`).
- **Plan as reviewed artefact**: what was read is what is applied.
- **Drift detection**: a scheduled plan must be empty.

**Usually wrong here:**

- Forcing unlike services into one module (a flag for every difference); Terragrunt for one small stack (plain Terraform or OpenTofu is enough); one state for everything.

**Explain as you go:** state the choice and reason at the size `software-engineering-architecture-patterns` gives (a rejected alternative from Significant up), in the reply or where the work is recorded, then continue. No approval stop for a design choice; working rule 3 still requires a yes first for: state store creation, applies, unlocks and state surgery.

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

- **standalone** (default): `infra/` in the service repository or an infrastructure repository. **monorepo**: shared `infra/` at the root.
- **greenfield**: create state, then one unit end to end. **brownfield**: import until the plan is empty, then change.

## Handoff Contract

- **Consumes**: providers, regions, environments, image digest from `deployable-service-contract`.
- **Produces**: modules, units, plan evidence, manifest entries. CI files listed below.
- **Next Recommended Skills**: `cost-budget-alerts`, `github-iac-governance`, `kubernetes-deployment`, `self-managed-vps-cloud`, `aws-deployment`.

## Prerequisites & Latest-Version Check

`tofu` or `terraform` 1.10+ and `terragrunt` 1.x. Check with `tofu version`, `terragrunt --version`, and the registry page of each provider. Commit `.terraform.lock.hcl`.

| Removed or deprecated | Use |
|---|---|
| `terragrunt run-all plan` | `terragrunt run --all -- plan` |
| `terragrunt hclfmt` | `terragrunt hcl fmt` |
| `--terragrunt-working-dir`, `TERRAGRUNT_*` | `--working-dir`, `TG_*` |
| automatic bucket creation | `terragrunt backend bootstrap` |
| `dynamodb_table` locking | `use_lockfile = true` |

`terragrunt run --all -- apply` adds `-auto-approve` by itself. Never run it without `--out-dir` holding a reviewed plan.

## Inputs to Confirm

Take the stated default or infer from the project, state the assumption and continue; ask only when no safe default exists or working rule 3 applies. Accounts, targets, recipients and spending have no safe default: ask.

1. Providers, regions, environments, and separate accounts per environment (strongly preferred for production).
2. State store. For S3-compatible stores, prove that conditional writes work (Verification) and whether they accept server-side-encryption headers (`TG_STATE_SSE`).
3. Who approves applies; expected monthly cost.

## Step-by-Step Procedure

### Greenfield Path

1. Copy [assets/terragrunt](assets/terragrunt/root.hcl) to `infra/terragrunt/` and [assets/modules/example](assets/modules/example/main.tf) to `infra/terraform/modules/example/` as the shape for new modules. Copy [plan-guard.sh](scripts/plan-guard.sh) and [install-terragrunt.sh](scripts/install-terragrunt.sh) to `infra/ci/`, [40-iac.sh](scripts/40-iac.sh) to `scripts/verify.d/`.
2. **Approval stop**: create the state bucket (versioned, encrypted, private, deletion protected, access limited to the two CI roles and named people). State contains secrets in plain text.
3. Run the Verification block locally.
4. Plan, guard, review, apply one unit:
   ```bash
   export TG_STATE_BUCKET=... TF_VAR_project=...
   terragrunt run --all --working-dir infra/terragrunt/dev --out-dir "$PWD/.plan/bin" --json-out-dir "$PWD/.plan/json" -- plan -input=false
   bash infra/ci/plan-guard.sh .plan/json
   ```
   **Approval stop**: show the counts, every replaced or deleted `unit:address`, account, cost. After a yes:
   ```bash
   terragrunt run --all --working-dir infra/terragrunt/dev --out-dir "$PWD/.plan/bin" -- apply -input=false
   ```
   A changed state makes the plan stale and the apply refuses; plan again. Keep `.plan/` ignored; plan files contain secrets.
5. Units that depend on each other: apply the first, then plan the second. `mock_outputs` are allowed for `init` and `validate` only. A plan made from mocks can be saved and applied with the mock values.
6. CI: [infra-plan.yml](assets/workflows/infra-plan.yml) (pull requests from this repository, plus daily drift) and [deploy-infra.yml](assets/workflows/deploy-infra.yml). Two OIDC roles: a read-only plan role for environment `infra-plan`, an apply role trusted only for `infra-<env>` environments with required reviewers. Copy `release-gate.yml`, `scripts/release-gate.sh` and `.github/release-gate.json` from `deployable-service-contract`; it refuses an `infra-<env>` without reviewers. Reviewers exist on public repositories (any plan) and on GitHub Enterprise; on other plans a person applies from their own machine with the commands in step 4. `PLAN_PASSPHRASE` (secret on `infra-plan` and every `infra-<env>`, one value) encrypts stored plans; in a public repository plan text is not logged, so the reviewer downloads the artifact and runs `gpg -d plan.tgz.gpg | tar -xzO plan.txt`. `infra-plan` is used by pull requests and cannot be limited to the default branch: read-only role only. Not verified on GitHub; linted, gate and guard tested locally. A plan executes code from the branch, so fork pull requests get no credentials and the plan role must not be able to write. Never plan with locking off in CI; the plan role needs write access to the lock object only.
7. Deletion protection on stateful resources: provider flag and `prevent_destroy`.

### Brownfield Path

```bash
git ls-files | grep -E '\.(tf|hcl|tfvars)$|\.tfstate'          # a tracked state file or tfvars secret is an incident
grep -rnE 'run-all|hclfmt|TERRAGRUNT_|dynamodb_table|backend "' --include='*.hcl' --include='*.tf' --include='*.yml' .
tofu state pull > state-backup-$(date +%F).json                 # keep private, do not commit
tofu plan -detailed-exitcode                                    # 0 clean, 2 differences
```

1. Report unlocked or local state, wide IAM, unpinned providers, one state for everything, and differences that exist before you start.
2. Adopt with `import {}` blocks, reorganise with `moved {}`, stop managing with `removed {}`. Each step must plan `0 to add, 0 to change, 0 to destroy` apart from imports and moves.
3. DynamoDB to lock file: set both, wait until every client is on 1.10+, then remove the table setting. **Approval stop** before deleting the table.
4. Terragrunt 0.x to 1.x: change commands first, in a separate pull request, and compare plans.

### Day to day

Change a module, plan every unit that uses it (`terragrunt run --all --filter-affected -- plan`), guard, approve, apply lowest environment first. For provider upgrades: one provider at a time.

## Owned Files & Environment Contract

`infra/terraform/**`, `infra/terragrunt/**`, `infra/ci/{plan-guard,install-terragrunt}.sh`, `scripts/verify.d/40-iac.sh`, `.github/workflows/{infra-plan,deploy-infra}.yml`. Variables: `TF_VAR_project`, `TG_STATE_BUCKET`, `TG_STATE_REGION`, `TG_STATE_ENDPOINT` (S3-compatible only), `TG_STATE_SSE`; GitHub: `PLAN_PASSPHRASE`, `INFRA_PLAN_ROLE_ARN`, `INFRA_APPLY_ROLE_ARN`, optional `INFRA_LOGS_PRIVATE`. `ALLOW_DESTROY` takes `unit:address`. Credentials come from OIDC or the operator's session, never files in the repository.

## Verification & Smoke Tests

```bash
bash scripts/verify.d/40-iac.sh
terragrunt hcl validate --working-dir infra/terragrunt
terragrunt run --all --working-dir infra/terragrunt/dev -- plan -detailed-exitcode   # 0 = no drift, 2 = drift
```

Lock proof, once per state store: hold a lock with `sleep 60 | terragrunt run -- console` in one shell and run `terragrunt run -- plan -lock-timeout=0s` in another. It must fail with "Error acquiring the state lock".

## Common Failure Modes & Rollback

- **Stuck lock**: confirm no run is active and whose lock it is, **approval stop**, then `terragrunt force-unlock <id>` in that unit.
- **Plan wants to replace a database**: usually a renamed argument or a moved address. Do not add it to `ALLOW_DESTROY` to make it pass; find the reason.
- **Apply failed halfway**: state is partly updated. Plan again and read it; do not revert first.
- **Rollback of a change**: revert the commit, plan, read the plan, apply after approval. **This restores configuration, not data**: re-creating a deleted database, volume, bucket or key gives an empty one. Restore data from backup (`backup-restore-disaster-recovery`) and import the restored resource.
- **Corrupted state**: stop all runs, restore the previous object version after approval, then plan; expect differences.
