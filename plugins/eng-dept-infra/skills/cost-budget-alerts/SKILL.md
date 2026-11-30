---
name: cost-budget-alerts
description: "Use when asking what this will cost, setting a cloud budget or spend alert, checking for a surprise bill, estimating cost before creating resources, or finding unused paid resources."
license: Apache-2.0
metadata:
  department: infrastructure-deployment
  requires: agent-working-agreement engineering-contract software-engineering-architecture-patterns
  last-verified: "2026-11-29"
---

# Cost & Budget Alerts

## Purpose & When to Use

Before paid resources exist: state the expected cost and who gets the alert. Afterwards: notice drift. **A budget is an alarm, not a brake.** None of the alerts here stops spending.

## Architecture & Design Pattern Mandate

Consult [software-engineering-architecture-patterns](../software-engineering-architecture-patterns/SKILL.md) and [software-engineering-principles](../software-engineering-principles/SKILL.md) before designing or changing anything, and reuse existing code, modules or configuration before writing new: first existing budget modules and alert receivers.

**Usually fits here:**

- **One interface, provider modules (Strategy)**: every module takes `name`, `monthly_limit`, `emails`, `actual_thresholds`, `forecast_threshold`.
- **Defence in depth**: estimate before apply, budget alert, anomaly or forecast alert, quota or instance caps. Quotas are the only layer that limits damage quickly.
- **Infrastructure as code**: budgets are reviewed and versioned like the resources they watch.

**Usually wrong here:**

- A budget treated as a brake (it only sends mail); automatic shutdown of stateful resources (an outage or data loss to save money).

**Explain as you go:** state the choice and reason at the size `software-engineering-architecture-patterns` gives (a rejected alternative from Significant up), in the reply or where the work is recorded, then continue. No approval stop for a design choice; working rule 3 still requires a yes first for: applies, deletions, resizes and anything billable.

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

Per cloud account or project, not per repository. **greenfield**: create the budget before the first resource. **brownfield**: read current spend first and set the limit from it.

## Handoff Contract

- **Consumes**: provider list, monthly limit and recipients from the user; plan JSON from `terraform-terragrunt-iac`.
- **Produces**: budget resources, recipients, estimate, manifest entry (provider, limit, recipients' role, not addresses).
- **Next Recommended Skills**: `terraform-terragrunt-iac`, `prometheus-metrics-alerting`, `incident-response-postmortem`.

## Prerequisites & Latest-Version Check

OpenTofu or Terraform, `jq`. Prices change: take them from the provider's pricing page or calculator on the day and quote page and date. Never state a price from memory.

| Provider | How | Delay and limits |
|---|---|---|
| AWS | [assets/aws](assets/aws/main.tf): budget plus anomaly detection | data refreshes up to three times a day |
| Google Cloud | [assets/gcp](assets/gcp/main.tf) | alerts-only budgets do not cap; usage arrives late |
| Azure | [assets/azure](assets/azure/main.tf) | alerts only; changing `start_date` replaces the budget |
| DigitalOcean | spend alerts: control panel only. Scheduled [digitalocean-spend-check.sh](scripts/digitalocean-spend-check.sh) | API gives month-to-date usage |
| Hetzner Cloud | Console, Usage, cost alert. No API for it found | email may be late; not a limit |
| Others (Vercel, Railway, Cloudflare, Supabase) | look up spend limits in their own docs; some have a hard cap | say which are caps and which are alerts |

## Inputs to Confirm

Take the stated default or infer from the project, state the assumption and continue; ask only when no safe default exists or working rule 3 applies. Accounts, targets, recipients and spending have no safe default: ask.

1. Monthly limit and currency. 2. At least two recipients who can act. 3. Who may shut things down, and which resources must never be stopped automatically. 4. Accounts in scope, including forgotten test projects.

## Step-by-Step Procedure

### Greenfield Path

1. **Estimate.** List each resource with quantity, unit price, source URL and date, plus the usage-driven items people forget: egress, NAT gateways, load balancers, public IPv4 addresses, log ingestion, snapshots, idle databases, AI tokens, CI minutes. Give low and high figures.
2. **Approval stop**: show the estimate before anything billable is created.
3. Copy the provider module to `infra/terraform/modules/<provider>-budget/`, wire it as its own unit, plan. Creating a budget needs billing permissions; a person grants them.
4. **Approval stop**, then apply. Send a test: set the lowest threshold below current spend once, confirm the mail arrives, set it back.
5. Add caps where they exist: autoscaler maximum, instance quotas, function concurrency, log retention, spend cap.
6. Tag or label everything (`app`, `environment`, `managed_by`) so cost can be attributed.

### Brownfield Path

1. Read-only: current month and last three months by service and by tag, from the billing console or an export the user provides. Do not use an account you were not given.
2. Compare IaC with what is billed. In IaC: `tofu state list`. Report unattached disks and addresses, old snapshots, idle load balancers, non-production running at night, over-provisioned instances.
3. Set the limit about 20% above normal, and the forecast alert on.
4. **Approval stop** per deletion or resize, with the backup state. Cost savings never justify skipping it.

### Reading an alert

Find which service moved, then which deploy or traffic change happened then. Leaked credentials look like a new region or instance type: treat as an incident (`incident-response-postmortem`), rotate keys first. Scale down only what the user named in question 3.

## Owned Files & Environment Contract

`infra/terraform/modules/<provider>-budget/*`. For the scheduled check: `DIGITALOCEAN_TOKEN` or `DIGITALOCEAN_TOKEN_FILE` (billing read scope only), blank in `.env.example`.

## Verification & Smoke Tests

```bash
tofu -chdir=infra/terraform/modules/aws-budget init -backend=false
tofu -chdir=infra/terraform/modules/aws-budget validate
DIGITALOCEAN_TOKEN_FILE=... bash <skill-dir>/scripts/digitalocean-spend-check.sh 100   # exit 1 at 80%
```

Delivery is verified only when a person confirms that the test mail arrived.

## Common Failure Modes & Rollback

- **Alert came after the money was gone**: billing data lags by hours. Use quotas for fast-moving costs.
- **Nobody received it**: one recipient, a spam filter, or an unconfirmed subscription.
- **Budget in a child account sees nothing**: billing is consolidated in the management account.
- **Rollback**: destroy the budget unit only, after approval. It holds no state; alerts stop.
