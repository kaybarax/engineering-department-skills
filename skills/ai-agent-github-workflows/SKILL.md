---
name: ai-agent-github-workflows
description: >-
  Configure autonomous Spec-to-PR, PR-review-fix loop, PR-Agent review, and guarded auto-merge GitHub Actions
  workflows with label triggers, concurrency guards, kill switches, and required-check verification.
---

# AI Agent GitHub Workflows

## Purpose & When to Use

Use this skill to add safe, auditable AI-agent automation to a GitHub repository: converting structured issue specs into pull requests (**Spec-to-PR**), running automated code review (**PR-Agent** via hosted API or local Ollama self-hosted runner), executing a **Review-and-Fix loop** on review comments or CI failures, and enabling an opt-in **Guarded Auto-Merge** workflow backed by a global kill switch and commit-SHA check verification.

## Architecture & Design Pattern Mandate

> **Mandatory Companion:** Follow [`software-engineering-architecture-patterns`](../software-engineering-architecture-patterns/SKILL.md). Before writing or modifying files, **explicitly state to the user which architecture and design patterns you are applying and why**, including key trade-offs.

- **Default Architecture:** **Event-Driven State Machine (GitHub Events + Label Gates)** — Each workflow stage (`spec` → `PR` → `review` → `fix` → `merge`) is decoupled and driven by explicit GitHub events, labels, and repository variables rather than monolithic unbounded scripts.
- **Recommended Design Patterns:**
  - **Guard / Policy Gate Pattern:** Every autonomous action is gated by explicit opt-in labels (`agent:spec`, `agent:ready`, `agent:fix`, `agent:auto-merge`), bot-loop exclusion (`sender.type != 'Bot'`), and repository-level kill switches (`AGENT_AUTOMERGE_ENABLED`, `PR_AGENT_LOCAL_OLLAMA_ENABLED`).
  - **Idempotent Concurrency Group Pattern:** Scope `concurrency.group` per issue or PR number (`cancel-in-progress: false` for coder/fix runs so in-flight commits are not corrupted; `cancel-in-progress: true` for read-only review runs on new pushes).
  - **Least-Privilege Permission Scoping:** Declare minimal `permissions:` per workflow; isolate `pull_request_target` strictly to metadata/check inspection without checking out untrusted fork code.
  - **Template Method (Prompt Assembly):** Assemble agent prompts deterministically from repo instructions (`AGENTS.md`, `CLAUDE.md`) + live issue/PR JSON so behavior stays consistent across coder backends (OpenHands, Claude Code Action, Codex Action, etc.).

## Topology & Execution Mode

- **Standalone (Default):** Configured at the repository root (`.github/workflows/`, `.github/ISSUE_TEMPLATE/`, `docs/agent-workflow.md`) for an independent service repository.
- **Monorepo (Optional):** Same root `.github/` workflows, with prompt constraints and `REQUIRED_CHECKS` aligned to workspace-aware CI (e.g., affected lint/typecheck/test jobs and package-manager rules).
- **Greenfield Mode:** Scaffolds the issue template, all four workflows (`agent-spec-to-pr.yml`, `agent-fix-pr.yml`, `pr-agent.yml`, `agent-automerge.yml`), repository label manifest, and `docs/agent-workflow.md` with auto-merge disabled by default.
- **Brownfield Mode:** Run a **read-only audit** first (inspect existing `.github/workflows/`, branch protection rules, required status check names, existing labels, and `AGENTS.md`). Report naming collisions or unsafe `pull_request_target` patterns before adding workflows incrementally (start with Spec-to-PR + Fix loop; leave Auto-Merge off until proven reliable).

## Handoff Contract

- **Consumes:**
  - Existing CI workflow check names (from `ci-cd-github-actions` or existing `.github/workflows/ci*.yml`), security checks (e.g., CodeQL), and repo instructions (`AGENTS.md`).
- **Produces:**
  - `.github/ISSUE_TEMPLATE/agent-spec.yml`
  - `.github/workflows/agent-spec-to-pr.yml`
  - `.github/workflows/agent-fix-pr.yml`
  - `.github/workflows/pr-agent.yml`
  - `.github/workflows/agent-automerge.yml`
  - `docs/agent-workflow.md`
- **Next Recommended Skills:** `ci-cd-github-actions`, `husky-security-hooks`, `engineering-docs-adr-runbooks`.

## Prerequisites & Latest-Version Check

Before writing workflow files, **verify the latest stable versions and pinned commit SHAs on the web** (GitHub Marketplace / releases):
- `actions/checkout`, `actions/setup-python` (or runtime setup actions)
- Coder agent action (e.g., `All-Hands-AI/openhands-github-action`, `anthropics/claude-code-action`, or chosen runner)
- Review agent package/action (e.g., `pr-agent` / Qodo Merge CLI or GitHub Action)
- Confirm `gh` CLI and `jq` availability on target runners (`ubuntu-latest` or self-hosted runner).

## Inputs to Confirm

1. **Coder agent backend:** OpenHands (`OPENHANDS_API_KEY`), Claude Code Action, Codex, or custom CLI?
2. **PR review mode:** Hosted LLM API, local Ollama on a self-hosted runner (specify runner labels and model), or skip PR-Agent?
3. **Required checks for auto-merge:** Exact GitHub check-run names that must succeed on the current `headRefOid` before squash-merging.
4. **Trust boundary:** Is the repository private or public? (Public repos MUST restrict triggers to maintainers/collaborators and never execute untrusted fork code on self-hosted runners.)

## Step-by-Step Procedure

### Path A: Greenfield

1. **Create standard repository labels** (document or provision via `gh label create`):
   - `agent:spec` (identifies an implementation spec issue)
   - `agent:ready` (authorizes the coder agent to start)
   - `agent:fix` (triggers the fix-loop agent on a PR)
   - `agent:auto-merge` (opts a PR into guarded auto-merge)
   - `review-this` (manual review trigger)
2. **Add the structured issue template (`.github/ISSUE_TEMPLATE/agent-spec.yml`):**
   - Auto-apply `agent:spec` (optionally `agent:ready` only when team wants immediate execution).
   - Require concrete fields: **Goal**, **Acceptance Criteria**, **Scope (In/Out)**, **Required Tests**, and optional **Notes**.
3. **Create Spec-to-PR workflow (`.github/workflows/agent-spec-to-pr.yml`):**
   - Trigger on `issues: [opened, labeled]` and `workflow_dispatch` (`issue_number`, `max_iterations`).
   - Gate job with `contains(labels, 'agent:spec') && contains(labels, 'agent:ready') && issue.pull_request == null` (plus `author_association` check on public repos).
   - Use `concurrency: { group: agent-spec-${{ issue_number }}, cancel-in-progress: false }`.
   - Fetch issue JSON via `gh issue view`, assemble `/tmp/agent-prompt.md` referencing `AGENTS.md`, enforce scope/test constraints (never modify secrets or prod infra unless explicitly requested), invoke the coder agent action, and post a completion comment (`if: always()`).
4. **Create PR Review-and-Fix loop workflow (`.github/workflows/agent-fix-pr.yml`):**
   - Trigger on `pull_request: [labeled]` (`agent:fix`), `issue_comment: [created]` (body contains `@agent-fix` on a PR), and `workflow_dispatch` (`pr_number`).
   - Fetch PR metadata, comments, reviews, and `statusCheckRollup` via `gh pr view`.
   - Instruct the agent to apply minimal fixes, add missing test coverage, push to `headRefName`, and reply with changes/checks run — **never merge the PR** and push back in a comment if feedback is unsafe.
5. **Create PR-Agent review workflow (`.github/workflows/pr-agent.yml`):**
   - Trigger on `pull_request: [opened, reopened, ready_for_review, synchronize, review_requested]` and `issue_comment: [created]` (slash commands `/describe`, `/review`, `/improve`, `/ask`, `/update_changelog`, `/add_docs`).
   - Gate behind a repository variable (e.g., `vars.PR_AGENT_LOCAL_OLLAMA_ENABLED == 'true'`) and `github.event.sender.type != 'Bot'`.
   - For self-hosted local Ollama: verify `http://localhost:11434/api/tags` and model presence before creating an isolated `$RUNNER_TEMP/pr-agent-venv` and running `pr-agent`.
6. **Create Guarded Auto-Merge workflow (`.github/workflows/agent-automerge.yml`):**
   - Trigger on `pull_request_target: [labeled, ready_for_review, synchronize, reopened]` (NEVER checkout PR code in this job) and `workflow_dispatch` (`pr_number`).
   - Require global kill switch `vars.AGENT_AUTOMERGE_ENABLED == 'true'` AND `agent:auto-merge` label (or manual dispatch).
   - Verify via `gh pr view` and `gh api repos/$REPO/commits/$HEAD_SHA/check-runs`: PR is `OPEN`, `isDraft == false`, and every check in `REQUIRED_CHECKS` has `status == "completed"` and `conclusion == "success"` on the exact current `headRefOid`.
   - Only then run `gh pr merge "$PR_NUMBER" --squash --delete-branch`.
7. **Document operations (`docs/agent-workflow.md`):** Document required secrets, optional variables, label lifecycle, self-hosted runner security warnings, and rollback/kill-switch instructions.

### Path B: Brownfield

1. **Read-only audit:** Inspect existing `.github/workflows/*.yml`, branch protection rules, and CI check names (`gh api repos/:owner/:repo/branches/main/protection` if accessible).
2. **Conflict & security report:** Flag mismatched check names, conflicting label names, public-repo fork exposure, or missing `AGENTS.md` guardrails.
3. **Incremental rollout:** Add `agent-spec.yml` + `agent-spec-to-pr.yml` + `agent-fix-pr.yml` first, test on a low-risk docs/test spec, then enable `pr-agent.yml`, and only enable `AGENT_AUTOMERGE_ENABLED=true` after multiple clean agent PRs.

## Owned Files & Environment Contract

- **Owned files:** `.github/ISSUE_TEMPLATE/agent-spec.yml`, `.github/workflows/agent-spec-to-pr.yml`, `.github/workflows/agent-fix-pr.yml`, `.github/workflows/pr-agent.yml`, `.github/workflows/agent-automerge.yml`, `docs/agent-workflow.md`.
- **GitHub Secrets & Variables:**
  - Secrets: `OPENHANDS_API_KEY` (or chosen coder provider key); built-in `GITHUB_TOKEN`
  - Variables: `AGENT_AUTOMERGE_ENABLED` (default unset/`false`), `PR_AGENT_LOCAL_OLLAMA_ENABLED` (default `false`)

## Verification & Smoke Tests

```bash
# 1. Lint GitHub Actions YAML (actionlint if installed)
actionlint .github/workflows/agent-*.yml .github/workflows/pr-agent.yml

# 2. Verify required labels exist
gh label list --search "agent:"

# 3. Verify kill switches default to disabled before first run
gh variable list

# 4. Dry-run Spec-to-PR on a low-risk test issue via workflow_dispatch
gh workflow run agent-spec-to-pr.yml -f issue_number=<TEST_ISSUE_NUMBER> -f max_iterations=15
```

## Common Failure Modes & Rollback

- **Infinite agent comment loops:** Always guard `issue_comment` triggers with `github.event.sender.type != 'Bot'` and explicit command prefixes (`@agent-fix`, `/review`).
- **Stale check runs causing bad auto-merge:** Always query `/commits/$head_sha/check-runs` for the current `headRefOid` and sort by `completed_at` — never trust PR-level summary status alone.
- **Self-hosted runner compromise on public repos:** Never run `pull_request` or `issue_comment` from untrusted forks on a self-hosted runner; restrict to private repos or require maintainer approval.
- **Immediate rollback / kill switch:** Set `AGENT_AUTOMERGE_ENABLED=false` and `PR_AGENT_LOCAL_OLLAMA_ENABLED=false` via `gh variable set`, or disable the workflow in GitHub Actions UI (`gh workflow disable agent-spec-to-pr.yml`).
