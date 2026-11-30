---
name: ai-agent-github-workflows
description: "Use when an AI agent should turn GitHub issues into pull requests, fix review comments, review diffs or merge with guards in Actions, or when existing agent workflows need a security check."
license: Apache-2.0
metadata:
  department: ai-agent-platform-services
  requires: agent-working-agreement engineering-contract software-engineering-architecture-patterns github-app-agent-sandboxing
  last-verified: "2026-11-29"
---

# AI Agent GitHub Workflows

## Purpose & When to Use

Add an agent to a GitHub repository without giving text from issues, comments or pull requests a path to secrets or the default branch. Covers issue to draft pull request, bounded fix rounds, read-only review, and a human-approved merge. Off by default. Copy the shipped files; do not write your own versions. Threats and the control for each: [threat model](references/threat-model.md).

Not for: ordinary CI (`github-actions-ci-cd`), repository settings as code (`github-iac-governance`).

## Architecture & Design Pattern Mandate

Before designing or changing code, consult [software-engineering-architecture-patterns](../software-engineering-architecture-patterns/SKILL.md) (architectures, design patterns) and [software-engineering-principles](../software-engineering-principles/SKILL.md), and look for existing code to reuse first.

**Usually fits here:**

- **Agent with tools: privilege separation as pipes and filters:** `gate` reads and decides; `agent` has the model key in a proxy and no write token; `publish` has a write token and runs nothing the agent wrote. No job holds both untrusted execution and write access. Cost: more jobs, slower than one step.
- **Policy gate, default deny (fail closed):** any unknown event, failed lookup or odd value denies.
- **Adapter:** the agent is one script (`agent-entrypoint`) behind a fixed file contract: `/input/task.md` in, `/work` edited, `/out/summary.md` out. Changing agent or model changes that script and variables, not the workflows. CI stays separate: CI rule changes do not touch these files.
- **Rate Limiting** of runs and requests, with a kill switch.

**Usually wrong here:** one job with write token and agent (injection reaches the branch); multi-agent set-ups for a task one agent does (YAGNI); shortening the protected lists to make a patch pass.

**Explain as you go:** state the choice and reason at the size `software-engineering-architecture-patterns` gives (a rejected alternative from Significant up), in the reply or where the work is recorded, and continue. Working rule 3, `agent-working-agreement` Approval and every stop named in this skill still need a yes first.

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

- **Standalone (default):** files at the repository root.
- **Monorepo:** same files; extend `protected-paths.json` and the image's toolchain.
- **Greenfield:** install with both switches off, then enable one mode at a time.
- **Brownfield:** audit first. Existing agent workflows are replaced only after the user has seen the findings.

## Handoff Contract

- **Consumes:** the App, environments and sandbox from `github-app-agent-sandboxing`; check names from `github-actions-ci-cd`.
- **Produces:** the files under Owned Files.
- **Next Recommended Skills:** `github-iac-governance`, `code-review-workflow`, `supply-chain-security`.

## Prerequisites & Latest-Version Check

- `github-app-agent-sandboxing` finished: App installed, sandbox test passing.
- Action SHAs in the assets were looked up on 2026-11-29. Re-check with `git ls-remote --tags https://github.com/<owner>/<action>` and review the diff before moving a pin.
- **CI must be safe for agent code.** An agent branch is a same-repository branch, so `pull_request` workflows run agent-written code before a human reads it. Those workflows need `permissions: contents: read`, no secrets and no self-hosted runner. Deploy jobs need environments limited to the default branch.
- Push and pull request creation use the App token. With the built-in `GITHUB_TOKEN`, `pull_request` runs now start in an approval-required state and other activity starts nothing ([GitHub docs](https://docs.github.com/en/actions/concepts/security/github_token)), and a merge made with it starts no workflows on the default branch.

## Inputs to Confirm

Take the stated default or infer it from the project, state the assumption and continue; ask only when no safe default exists; approvals named below still hold.

1. Which modes: spec, fix, review, merge? Start with review or spec on one low-risk issue.
2. Model, request limit, runs per day. **State the worst-case cost** (requests per run x runs per day x price of the byte and token limits) and get a yes.
3. Exact required check names.
4. Public or private repository, and who has write access: every writer can start the agent.
5. One approver or two (`required_approving_review_count`).

## Step-by-Step Procedure

### Greenfield Path

1. Audit the current workflows: `bash <skill-dir>/scripts/audit-workflows.sh .github/workflows`. Fix or get a written decision on each hit.
2. Copy [assets/agent/](assets/agent/) to `.github/agent/`, the sandbox folder of `github-app-agent-sandboxing` to `.github/agent/sandbox/`, [agent.yml](assets/workflows/agent.yml) and [agent-merge.yml](assets/workflows/agent-merge.yml) to `.github/workflows/`, and [agent-spec.yml](assets/ISSUE_TEMPLATE/agent-spec.yml) to `.github/ISSUE_TEMPLATE/`.
3. Add project paths to `protected-paths.json` (migrations, auth, billing, build scripts). Runner, build, lint, type and dependency files and lockfiles are in the shipped list; in `package.json` an agent may change only descriptive fields, never scripts, dependencies or tool settings. Names and directories match at any depth and in any case. Never shorten the shipped lists to make a patch pass.
4. Protect the control files: add `/.github/` and the approval files named in `engineering-contract` to `CODEOWNERS`.
5. **Approval stop: repository settings.** Show and then apply: [ruleset.json](assets/ruleset.json) with the check name filled in (`gh api --method POST repos/OWNER/REPO/rulesets --input ruleset.json`); the App must not be a bypass actor. The ruleset is the enforcement; `merge-guard.mjs` is a second check.
6. **Approval stop: environments and secrets.** `agent-run` holds `AGENT_MODEL_API_KEY`; `agent-publish` and `agent-merge` hold `AGENT_APP_PRIVATE_KEY`. Limit all three to the default branch. A person enters the values. Delete any repository-level copy.
7. Create labels `agent:spec`, `agent:ready`, `agent:merge`, and variables below with `AGENT_ENABLED=false`, `AGENT_MERGE_ENABLED=false`.
8. Open a pull request with the files. After merge, **approval stop:** set `AGENT_ENABLED=true`, run one test issue, read the log, set it back to `false` until the user accepts the result.

### Brownfield Path

1. Run the audit script, then `gh api repos/OWNER/REPO/rulesets`, `gh api repos/OWNER/REPO/environments`, `gh secret list`, `gh variable list`, `gh label list`. Read only.
2. Report, highest first: comment triggers without an author check; agent steps holding a write token or secrets; `pull_request_target` that checks out pull request code; merge without `--match-head-commit`; approvals that survive a push; unpinned actions.
3. **Dangerous workflow found:** propose `gh workflow disable <file>` at once and wait for a yes.
4. Install beside the old files with switches off, move one mode at a time, then remove the old file in its own change.

### Daily use

- Start: a maintainer opens or restates the issue with the template and adds `agent:ready`. The issue author and the labeller both need write access.
- Fix: a writer comments `@agent-fix` as the first line on an agent pull request. Review: `@agent-review` on any same-repository pull request.
- Merge: mark ready, review, approve, add `agent:merge`, then run `agent-merge` with the number and the full SHA you reviewed.
- Rejected patch: read the reason. A person makes protected-path changes.

## Owned Files & Environment Contract

`.github/agent/**`, `.github/workflows/agent.yml`, `.github/workflows/agent-merge.yml`, `.github/ISSUE_TEMPLATE/agent-spec.yml`.

| Variable | Default | Meaning |
|---|---|---|
| `AGENT_ENABLED`, `AGENT_MERGE_ENABLED` | off | kill switches; only the exact text `true` is on |
| `AGENT_APP_CLIENT_ID`, `AGENT_APP_LOGIN` | required | App client ID; `<slug>[bot]` |
| `AGENT_MODEL_ALLOWLIST` | required | comma list; the first is used |
| `AGENT_MAX_RUNS_PER_DAY`, `AGENT_MAX_FIX_ROUNDS` | 10, 3 | counted from `agent-run` deployments and commit trailers |
| `AGENT_MAX_REQUESTS`, `AGENT_MAX_OUTPUT_TOKENS`, `AGENT_MAX_TOTAL_BYTES` | 100, 16000, 20000000 | enforced by the proxy, per run |
| `AGENT_MAX_TURNS`, `AGENT_MAX_BUDGET_USD` | 40, 5 | agent CLI limits (a client-side estimate, not the hard limit) |
| `AGENT_REQUIRED_CHECKS` | required for merge | check run names; commit statuses do not count |
| `AGENT_REQUIRED_CHECKS_APP_ID` | 15368 (GitHub Actions) | app that must have produced them (`gh api repos/OWNER/REPO/commits/SHA/check-runs --jq '.check_runs[]|[.name,.app.id]'`); keep equal to `integration_id` in the ruleset |

## Verification & Smoke Tests

```bash
actionlint .github/workflows/agent.yml .github/workflows/agent-merge.yml
zizmor --offline .github/workflows/agent.yml .github/workflows/agent-merge.yml   # expected: one finding, the issue_comment trigger; the gate is its control
node --test .github/agent/agent.test.mjs          # 102 hostile-input tests
bash <github-app-agent-sandboxing>/scripts/test-sandbox.sh .github/agent/sandbox
bash <skill-dir>/scripts/audit-workflows.sh .github/workflows   # its own tests: node --test <skill-dir>/scripts/audit-workflows.test.mjs
gh api repos/OWNER/REPO/rulesets --jq '.[] | "\(.name) \(.enforcement)"'
```

Then on the real repository, with the user's yes, prove each refusal: a comment from an account without write access (gate denies), a spec asking for a workflow edit (publish rejects), a push after approval (merge refuses), `AGENT_ENABLED=false` (nothing runs). Record the run URLs. Tests with mocked APIs do not replace this.

## Common Failure Modes & Rollback

- **"fork pull requests are never run":** intended. A maintainer moves the change to a same-repository branch after reading it.
- **CI does not start on the agent pull request:** it was pushed with `GITHUB_TOKEN`, not the App token.
- **Required check missing:** the name differs or the check is posted by another app. Fix the name; do not remove the rule.
- **Suspected injection or odd run:** set both switches to `false`, cancel runs, rotate the model key and the App key, keep the logs, follow `incident-response-postmortem`.
- **Rollback:** switches off, `gh workflow disable agent.yml agent-merge.yml` one at a time, then revert only the owned paths. Merged commits and pushed branches are not undone by this.
