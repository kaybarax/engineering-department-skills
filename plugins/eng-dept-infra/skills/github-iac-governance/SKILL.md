---
name: github-iac-governance
description: "Use when protecting a GitHub branch, setting rulesets, required checks, deployment environments or reviewers, managing repository settings as code, or checking which secrets a repository needs."
license: Apache-2.0
metadata:
  department: infrastructure-deployment
  requires: agent-working-agreement engineering-contract software-engineering-architecture-patterns
  last-verified: "2026-11-29"
---

# GitHub IaC Governance

## Purpose & When to Use

Repository settings, branch rules, environments and variables as code, without locking out the maintainer and without secret values in state.

## Architecture & Design Pattern Mandate

Consult [software-engineering-architecture-patterns](../software-engineering-architecture-patterns/SKILL.md) and [software-engineering-principles](../software-engineering-principles/SKILL.md) before designing or changing anything, and reuse existing code, modules or configuration before writing new: first existing rulesets and modules, adopted by import.

**Usually fits here:**

- **Policy as code**, kept in its own state, separate from runtime infrastructure.
- **Names in code, values elsewhere**: code declares which secrets must exist; people or a secret manager set them.
- **Promotion gate (least privilege)**: environments restrict which branch may use production credentials.
- **Dry run first**: plan with the ruleset disabled, prove the checks report, then activate.

**Usually wrong here:**

- Secret values in code or state (state is readable); rules that assume more reviewers than exist (locks everyone out).

**Explain as you go:** state the choice and reason at the size `software-engineering-architecture-patterns` gives (a rejected alternative from Significant up), in the reply or where the work is recorded, then continue. No approval stop for a design choice; working rule 3 still requires a yes first for: applies, activating or weakening protection.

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

- **standalone** (default): `infra/github/` calling the module once. Fleet: one `for_each` over repositories. **monorepo**: the same single repository.
- **greenfield**: create with the module. **brownfield**: import first.

## Handoff Contract

- **Consumes**: owner, repository, check names from CI, number of people who can approve, environments and secret names.
- **Produces**: module call, audit evidence, manifest entry.
- **Next Recommended Skills**: `github-actions-ci-cd`, `env-secrets-management`, `terraform-terragrunt-iac`, `github-app-agent-sandboxing`.

## Prerequisites & Latest-Version Check

Terraform or OpenTofu, `gh`, and the `integrations/github` provider version from the registry. What the plan allows (GitHub documentation, checked on the date above; confirm for the account):

| Feature | Public repository | Private repository |
|---|---|---|
| Rulesets and protected branches | every plan | Pro, Team, Enterprise. **Not Free** |
| Environment secrets, deployment branches | every plan | Pro, Team, Enterprise |
| Required reviewers, wait timers | every plan | Enterprise only |
| Artifact attestations | every plan | Enterprise Cloud only |

Without a feature, say so and use a process control; do not claim protection that GitHub does not enforce.

## Inputs to Confirm

Take the stated default or infer from the project, state the assumption and continue; ask only when no safe default exists or working rule 3 applies.

1. How many people can approve pull requests? With one, required approvals must be 0: nobody can approve their own pull request.
2. Exact check names as they appear on a finished pull request. A name that never reports blocks every merge.
3. Bypass: admins through a pull request (default), or none. None removes the recovery path.
4. Environments, branches, reviewers (numeric IDs), variables, secret names.

## Step-by-Step Procedure

### Greenfield Path

1. Copy [assets/github-repository](assets/github-repository/main.tf) to `infra/terraform/modules/github-repository/`. The module refuses lockouts (required approvals or code owner review with one maintainer, no self-review with one reviewer) and production or release environments without reviewers. Checks are bound to GitHub Actions (`required_checks_app_id`). Copy [CODEOWNERS](assets/CODEOWNERS) to `.github/CODEOWNERS`, fill in owners, and set `require_code_owner_review` once a second maintainer exists.
2. Credentials: a person creates a GitHub App or a fine-grained token with Administration, Environments, Variables write on the chosen repositories and sets it as `GITHUB_TOKEN` in their shell. In Actions, do not store it under a name starting with `GITHUB_` (refused) and do not confuse it with the built-in token, which cannot administer the repository; use for example `GOVERNANCE_APP_PRIVATE_KEY` and mint a token in the job.
3. Plan with `ruleset_enforcement = "disabled"`. **Approval stop**: show settings, bypass, checks, who could be blocked. Apply.
4. Open a small pull request; confirm that every required check reports. **Approval stop**, then set `active` and plan again.
5. Secrets: list names in the project documentation. A person sets each one; agents never handle the value:
   ```bash
   gh secret set DATABASE_URL --repo <owner/repo> --env production   # prompts for the value
   ```
   Do not use `github_actions_secret` or `github_actions_environment_secret` with `value`: it is stored in state as plain text even when marked sensitive. `value_encrypted` (encrypted with the repository key before Terraform sees it) is the only acceptable form, and state access still has to be restricted.

### Brownfield Path

```bash
bash <skill-dir>/scripts/audit-github.sh <owner/repo> main production:DATABASE_URL
gh api repos/<owner>/<repo>/rulesets --jq '.[] | "\(.id) \(.name) \(.enforcement)"'
gh api repos/<owner>/<repo>/environments --jq '.environments[]? | .name'
gh api repos/<owner>/<repo> --jq '{visibility, default_branch, delete_branch_on_merge, allow_merge_commit, allow_rebase_merge}'
```

1. Report gaps. Classic branch protection and rulesets add up; the stricter rule wins, so do not assume one replaces the other.
2. Import, then make the module inputs match reality until the plan has no change:
   ```hcl
   import {
     to = module.repo.github_repository.this
     id = "<repo>"
   }
   import {
     to = module.repo.github_repository_environment.this["production"]
     id = "<repo>:production"
   }
   import {
     to = module.repo.github_repository_ruleset.default_branch
     id = "<repo>:<ruleset id>"
   }
   ```
3. Tighten one rule per pull request. The module allows squash merge only; keep the project's existing merge policy unless the user asks to change it.

### Day to day

Renaming a CI job changes its check name: add the new name, merge, then remove the old one. New maintainer: raise `write_collaborators`, then `required_approvals`, then `require_code_owner_review`.

## Owned Files & Environment Contract

`infra/terraform/modules/github-repository/*`, `infra/github/*`, `.github/CODEOWNERS`. Operator shell: `GITHUB_TOKEN`, `GITHUB_OWNER`.

## Verification & Smoke Tests

```bash
tofu -chdir=infra/terraform/modules/github-repository init -backend=false
tofu -chdir=infra/terraform/modules/github-repository validate
tofu -chdir=infra/terraform/modules/github-repository test      # mocked provider, no account
bash <skill-dir>/scripts/audit-github.sh <owner/repo> main production:DATABASE_URL
```

The audit reads effective rules (`/rules/branches/<branch>`), which covers rulesets. `/branches/<branch>/protection` returns 404 when only rulesets exist, so it proves nothing alone.

## Common Failure Modes & Rollback

- **Merges blocked for everyone**: wrong check name or a lockout. An admin merges through the bypass, or sets the ruleset to disabled in settings (**approval stop**); then fix the code.
- **Any branch can deploy to production**: `protected_branches = true` looks at classic protection. The module uses explicit branch patterns.
- **403 "Resource not accessible"**: token permission missing. Ask for that one permission, not a broader token.
- **Rollback**: revert the module inputs, plan, approval, apply. `archive_on_destroy` and `prevent_destroy` protect the repository. Weakening protection is itself a change that needs approval.
