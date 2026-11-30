---
name: github-app-agent-sandboxing
description: "Use when an agent or bot needs its own GitHub identity and token, or must run untrusted tasks in a container with no network, no secrets and a spending limit."
license: Apache-2.0
metadata:
  department: ai-agent-platform-services
  requires: agent-working-agreement engineering-contract software-engineering-architecture-patterns
  last-verified: "2026-11-29"
---

# GitHub App & Agent Sandboxing

## Purpose & When to Use

Give an agent a narrow GitHub identity, and a place to run where a successful prompt injection gains nothing. Used by `ai-agent-github-workflows`; also useful alone, for local or self-hosted agent runs.

## Architecture & Design Pattern Mandate

Before designing or changing code, consult [software-engineering-architecture-patterns](../software-engineering-architecture-patterns/SKILL.md) (architectures, design patterns) and [software-engineering-principles](../software-engineering-principles/SKILL.md), and look for existing code to reuse first.

**Usually fits here:**

- **Least privilege identity:** a GitHub App with short-lived, per-repository tokens, instead of a personal token. Cost: a one-time setup by a person.
- **Sidecar, Proxy:** the model key lives in a proxy beside the sandbox. The agent has no internet, host, metadata or DNS route, and cannot read the key. The proxy enforces cost, passes only allowlisted fields, beta values and headers, and refuses provider-side fetch tools. Cost: no package downloads during a run.
- **Adapter:** the agent is `agent-entrypoint.sh` in the image; the proxy's upstream, path and header are settings.
- **Bulkhead, Rate Limiting**: limits per run; **fail closed** on unknown fields.

**Usually wrong here:** a personal access token; the Docker socket or a home directory mounted (the sandbox is then gone); denylists for fields or hosts (they miss new ones).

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

- **Standalone / monorepo:** same files, at `.github/agent/sandbox/`. Extend the Dockerfile with the project's pinned toolchain and dependencies.
- **Greenfield:** new App, new environments. **Brownfield:** find existing tokens first, replace them one at a time.

## Handoff Contract

- **Consumes:** repository admin (a person) and the model provider key.
- **Produces:** App with checked permissions, environments, `.github/agent/sandbox/*`, test evidence.
- **Next Recommended Skills:** `ai-agent-github-workflows`, `github-iac-governance`, `cost-budget-alerts`.

## Prerequisites & Latest-Version Check

- Linux runner with Docker 28 or newer (the `isolated` bridge gateway mode), Node 20+, git. Check: `docker version --format '{{.Server.Version}}'`. Older Docker: stop, do not drop the option.
- Pinned on 2026-11-29: `node:24-bookworm-slim` by digest, `@anthropic-ai/claude-code` 2.1.332 (`npm view @anthropic-ai/claude-code version`). Agent CLI flags: [CLI reference](https://code.claude.com/docs/en/cli-reference).
- Environment secrets and required reviewers on private repositories depend on the GitHub plan. Check before relying on them.

## Inputs to Confirm

Take the stated default or infer it from the project, state the assumption and continue; ask only when no safe default exists.

1. Owner account and the exact repositories.
2. Model provider, allowed models, limits per run.
3. Where the private key lives and who can rotate it.
4. Does the repository hold data that must not be sent to the model provider?

## Step-by-Step Procedure

### Greenfield Path

1. **Approval stop: identity.** A person creates the App (Settings, Developer settings, GitHub Apps): webhook off, no events, permissions exactly those in [app-permissions.json](assets/app-permissions.json), "Only on this account". Never grant `workflows`, `administration`, `secrets`, `actions: write` or organisation permissions: without `workflows` GitHub refuses pushes that change workflow files.
2. The person installs it on **selected repositories**, generates one private key, stores it as an environment secret (`agent-publish`, `agent-merge`), and deletes the download. The agent never sees the key file.
3. Environments: deployment branches limited to the default branch. The model key is alone in `agent-run`.
4. Mint tokens only in the job that writes, after validation: `actions/create-github-app-token` with `client-id` and explicit `permission-*` inputs (without them the token gets every permission the installation has). It is revoked when the job ends, cannot be passed to another job, and lasts at most one hour.
5. Copy [assets/sandbox/](assets/sandbox/) to `.github/agent/sandbox/`. Add toolchain and dependencies to the Dockerfile; pin everything; no secrets, no repository code that runs at build time.
6. Set a provider-side spending limit as well. **Approval stop: cost.** Show the limits and the worst case first.

### Brownfield Path

```bash
gh secret list; gh secret list --org ORG          # names only: look for *_PAT, *_TOKEN
grep -rnE 'secrets\.[A-Z_]*(PAT|TOKEN|KEY)' .github/workflows
gh api /orgs/ORG/installations --paginate --jq '.installations[] | [.app_slug,.repository_selection,(.permissions|tostring)] | @tsv'
```

Report each token's owner, scope and user. Replace one at a time, confirm the workflow runs, then a person revokes the old token (**approval stop**).

### Rules for any sandboxed run

- Export the tree without `.git` (`git checkout-index -a --prefix=DIR/`), and collect with `collect-patch.sh`. Running git on an agent-modified `.git` executes its config and hooks on the host.
- Never mount the Docker socket, a home directory, cloud credentials or the runner workspace.
- Treat `/out` as hostile: regular files only, size-limited, shown as plain text.
- Dependencies come from the image. If a run truly needs a registry, install beforehand in a separate container with no key, with install scripts disabled.
- Self-hosted runners: ephemeral, one job each, private repositories only.
- A container is not a virtual machine. For code from outside the team use a disposable VM or a microVM runtime as well.

## Owned Files & Environment Contract

`.github/agent/sandbox/{Dockerfile,agent-entrypoint.sh,run-sandboxed.sh,collect-patch.sh,model-proxy.mjs,model-proxy.test.mjs}`.
Inputs: `AGENT_IMAGE`, `MODEL_API_KEY`, `MODEL_ALLOWLIST`, `WORK_DIR`, `INPUT_DIR`, `OUT_DIR`. Limits: `AGENT_TIMEOUT_SECONDS`, `MAX_REQUESTS`, `MAX_TOTAL_BYTES`, `MAX_OUTPUT_TOKENS`. Provider: `UPSTREAM_ORIGIN`, `AUTH_HEADER`, `ALLOWED_PATHS`, `ALLOWED_FIELDS` (body fields), `ALLOWED_BETAS` (defaults fit the Anthropic Messages API and the pinned CLI; for another provider set paths and fields together, re-run the tests and extend `violation()` for its fetch features).

## Verification & Smoke Tests

```bash
node --test .github/agent/sandbox/model-proxy.test.mjs           # field, header and beta allowlists
bash <skill-dir>/scripts/test-sandbox.sh .github/agent/sandbox   # macOS: add a directory shared with the Docker VM, e.g. "$HOME/.cache"; hostile agent tries network, DNS, host, key, budget, symlink, .git
gh api /orgs/ORG/installations --paginate --jq '.installations[] | select(.app_slug=="SLUG")' \
  | node <skill-dir>/scripts/check-app-installation.mjs <skill-dir>/assets/app-permissions.json
docker build -t agent-sandbox:check .github/agent/sandbox
```

See the test fail once: remove `--internal` and the gateway option in a copy of `run-sandboxed.sh` and pass that copy; the internet, gateway and DNS lines must report FAIL.

With a real key and the user's yes, run one trivial task and compare the provider's usage page with the proxy's request count.

## Common Failure Modes & Rollback

- **Permission denied on `/work`:** the directory must belong to the user running the script; on a Mac it must be under a path shared with the Docker VM.
- **403 `tool type not allowed`:** the agent tried a provider-side tool. Intended.
- **403 `field not allowed`:** a new agent CLI sends a field the proxy does not know. Read what it does and costs in the provider's docs before adding it to `ALLOWED_FIELDS`; never add `speed`, `service_tier`, `fallbacks`, `container`, `thread`, `inference_geo` or MCP fields.
- **`request budget exhausted`:** split the task before raising the limit.
- **Key exposed:** a person revokes the App key (App settings) and the model key, then suspends the installation; check the App's recent commits and the audit log.
- **Rollback:** suspend the installation, delete the environment secrets, revert only the owned paths.
