# Threat model

| Threat | Control | Where |
|---|---|---|
| Anyone comments or labels to start a run | sender must be a human with write access, looked up through the API; author association is not trusted | `gate.mjs`, `lib.mjs` |
| Outsider's issue text edited just before a maintainer labels it | issue author must have write access; text is the event snapshot | `gate.mjs` |
| Fork code runs with secrets | fork head refused; no `pull_request_target`, no `pull_request` trigger | `gate.mjs`, `agent.yml` |
| Instructions hidden in HTML comments, bidi, zero-width or tag characters | removed before the prompt, repeated until nothing changes | `lib.mjs` |
| Prompt injection that succeeds | assumed to happen: no write token, no network, no key in the sandbox | sandbox |
| Data sent out through the model provider's fetch tools, URL images, remote MCP | refused by the proxy; request body is re-serialised | `model-proxy.mjs` |
| Model key stolen | key is in the proxy only | `run-sandboxed.sh` |
| Agent plants git config, hooks, filters or symlinks | tree exported without `.git`; nested `.git` refused; global git config off; output links not followed | `collect-patch.sh` |
| Patch changes CI, hooks, agent rules, approval files (quarantine, baselines, scanner ignores, release gates), lockfiles, deployment | whole patch rejected; App has no `workflows` permission | `validate-patch.mjs`, App |
| Patch neutralises a check without touching it: `package.json` scripts and lifecycle hooks, Makefile, test, lint and type configuration, dependencies, lockfile only | rejected; a person makes that change | `protected-paths.json`, `packageProblem` in `validate-patch.mjs` |
| Symlink, submodule, executable bit, binary, huge or credential-bearing patch | rejected | `validate-patch.mjs` |
| Publish job executes agent code | it only runs git plumbing with hooks off; scripts come from the default branch | `agent.yml` |
| Push to another branch, force push | branch name must match `agent/issue-N-RUN`; fast-forward only | `publish.sh` |
| Agent output renders mentions, tracking images, HTML | shown inside one code block | `lib.mjs` |
| Commit pushed after approval | approval must be on the exact head; `--match-head-commit`; ruleset dismisses stale reviews | `merge-guard.mjs`, ruleset |
| Spoofed or hidden failing check | check runs and commit statuses, all pages; a required name needs a check run from the expected app id; a status never satisfies one | `merge-guard.mjs` |
| Endless loop, runaway cost | daily runs, fix rounds, request, byte, token, turn and time limits; kill switches checked by each job | all |
| Agent code runs in CI before review | CI on pull requests has no secrets and a read-only token | prerequisite, `audit-workflows.sh` |

## Residual risks, to state to the user

- Every account with write access can start runs. A stolen writer account defeats the gate; require two-factor authentication.
- Repository content is sent to the model provider.
- Reviewers can miss a subtle malicious change. Keep patches small (`max_files`, `max_changed_lines`).
- Two runs started at the same moment can pass the daily limit together.
- Container escape through a kernel flaw. Hosted runners are disposable; self-hosted ones must be too.
- A writer can edit variables or approve with a second account. Environments with required reviewers and two approvals reduce this.
- Provider prompt handling: `claude --bare` skips project hooks and settings, but project files are still read as content.
- `merge-guard.mjs` and the merge are two calls: a review dismissed between them is caught only by the ruleset.
