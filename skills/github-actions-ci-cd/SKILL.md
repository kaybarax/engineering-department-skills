---
name: github-actions-ci-cd
description: "Use when setting up, speeding up, securing or fixing GitHub Actions: pull request checks, required status checks, workflow permissions, action pinning, or a CI job that hangs or fails."
license: Apache-2.0
metadata:
  department: qa-testing-cicd
  requires: agent-working-agreement engineering-contract software-engineering-architecture-patterns
  last-verified: "2026-11-29"
---

# GitHub Actions CI

## Purpose & When to Use

Own `.github/workflows/ci.yml`: the one workflow that installs tools and runs `scripts/verify.sh`. Also own the security rules every workflow must meet. Image builds belong to `deployable-service-contract`, deploys to each deployment skill, releases to `release-versioning-publishing`, dependency and code scanning to `supply-chain-security`.

## Architecture & Design Pattern Mandate

Before designing or changing code, consult [software-engineering-architecture-patterns](../software-engineering-architecture-patterns/SKILL.md) (architectures, design patterns) and [software-engineering-principles](../software-engineering-principles/SKILL.md), and look for existing code to reuse first.

**Usually fits here:**

- **Single gate, Plug-in checks** (open/closed). CI, hooks and people run the same script. Adding a check means adding `scripts/verify.d/NN-name.sh`; `ci.yml` does not change. Trade-off: one job runs everything, so split only when measured time demands it.
- **Least privilege.** Read-only token by default, write scopes on the one job that needs them, OIDC instead of stored cloud keys.
- **Immutable infrastructure: verify once, promote.** Build, deploy and release workflows call `release-gate.yml` (`deployable-service-contract`), which requires this workflow green for the exact commit. They never repeat lint or tests. CI file and check name are set once, in `.github/release-gate.json`.
- **Fail closed**: the gate job has no `if`, `needs` or path filter.

**Usually wrong here:** a pipeline per check or per folder (required checks stop reporting); repeated lint and tests in deploy workflows (DRY); split jobs or caches before time is measured.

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

- **Standalone (default)** and **monorepo:** the same `ci.yml`. Affected-only runs live inside a `verify.d` script and use `$VERIFY_BASE_REF`, for example `turbo run test --filter="...[$VERIFY_BASE_REF]"`.
- **Greenfield:** copy the assets. **Brownfield:** audit, then one fix per change, keeping required check names.

## Handoff Contract

- **Consumes:** `scripts/verify.sh` and `scripts/verify.d/`, lockfiles, tool version files.
- **Produces:** `.github/workflows/ci.yml` (check name `verify`), `.github/dependabot.yml`, `scripts/{check-workflows.mjs,selftest-workflows.mjs}`, `scripts/verify.d/50-workflows.sh`.
- **Next Recommended Skills:** `github-iac-governance`, `supply-chain-security`, `release-versioning-publishing`, `deployable-service-contract`.

## Prerequisites & Latest-Version Check

- `actionlint` or Docker; `yq` v4 (mikefarah; preinstalled on GitHub's Ubuntu runners); Node 22+.
- Look up each action's release and its commit: `git ls-remote https://github.com/<owner>/<repo> 'refs/tags/<tag>' 'refs/tags/<tag>^{}'`. If a `^{}` line appears, use that SHA; the other one is the tag object. Never write a SHA from memory. Asset pins were looked up on 2026-11-29.

## Inputs to Confirm

Take the stated default or infer it from the project, state the assumption and continue; ask only when no safe default exists.

1. Default branch name (asset assumes `main`) and existing required checks.
2. Package manager. The asset handles pnpm, npm, Bun, uv and Go; add a pinned setup step for anything else.
3. Tool version source: `.node-version` (`toolchain-version-pinning`), else `.nvmrc`, else `package.json`; `packageManager` for pnpm; `.bun-version` or `packageManager` for Bun, where a Bun lockfile without either fails instead of using the newest Bun. `ci.yml` finds and installs every project by its lockfile, so a new service needs no edit; the one Node version serves all.

## Step-by-Step Procedure

### Greenfield Path

1. Copy `scripts/verify.sh` from `engineering-contract` if missing, and make at least one real check in `scripts/verify.d/`.
2. Copy [ci.yml](assets/ci.yml) and [dependabot.yml](assets/dependabot.yml). Remove setup steps for languages the project does not have.
3. Copy [scripts/](scripts/) into the project's `scripts/` and [50-workflows.sh](assets/verify.d/50-workflows.sh) into `scripts/verify.d/`.
4. Run the Verification commands locally and show the output.
5. Open a pull request. Show the run URL and conclusion (`gh run list --workflow ci.yml --limit 3`), then push a deliberately failing check on a throwaway branch and show `verify` go red.
6. **Stop:** making `verify` a required check and protecting the branch are setting changes. Propose them through `github-iac-governance`.
7. Put `.github/`, `scripts/` and `quality-baseline.json` in `CODEOWNERS`.

### Brownfield Path

1. **Discover (read-only):**
   ```bash
   ls .github/workflows .github/actions 2>/dev/null
   actionlint
   node <skill>/scripts/check-workflows.mjs --root .
   git grep -nE 'pull_request_target|workflow_run|self-hosted|continue-on-error|secrets: inherit' -- .github
   gh api "repos/{owner}/{repo}/rules/branches/<default-branch>" --jq '.[] | select(.type=="required_status_checks")'
   ```
2. Show findings ordered by risk: injection and `pull_request_target`, permissions, unpinned actions, kept credentials, then the rest.
3. Fix one class per pull request. Pin each action to the version already in use; upgrading is a separate change.
4. Move existing check commands into `verify.d` one at a time. Keep the old job until the new one has passed on a real pull request, because required check names must keep reporting. Rename a required check only with approval.

### Everyday Work

- New check: add a `verify.d` script and show it failing on bad input. Do not edit `ci.yml`.
- CI red: read the failing step (`gh run view <id> --log-failed`), reproduce with `bash scripts/verify.sh`, fix the cause. A rerun is for infrastructure failures only, and is reported.
- Slow CI: measure per-check time first, then cache, then affected-only, then split jobs. A split-off job becomes its own required check. `verify` never gets `needs` or `if`: a skipped job counts as passed.

### Optional parts

- **Repeated setup in several jobs:** move it to `.github/actions/setup/action.yml` (`runs.using: composite`, every `run` step with `shell: bash`); the checker reads it too.
- **Service containers** for integration checks: `services:` on the `verify` job, image by digest, `--health-cmd` in `options`, a port mapping, and only test credentials in `env`.
- **Image layer cache:** only in a throwaway build of a pull request: `docker buildx build --cache-from type=gha,scope=<service> --cache-to type=gha,mode=max,scope=<service> .`. The attested `build-image.yml` builds without cache, so a poisoned layer cannot be signed.

### Rules (enforced by check-workflows.mjs)

Top-level `permissions` read-only and explicit · every action and reusable workflow at a full commit SHA with a version comment · images by digest · `persist-credentials: false` on checkout · no `pull_request_target` · no untrusted `${{ }}` inside scripts (pass through `env`, quote it) · no secrets in script text · no `secrets: inherit` · no `continue-on-error` · a timeout on every job · no self-hosted runner on pull requests · the CI workflow runs the gate unconditionally: triggers `pull_request`, `push`, `merge_group` without filters, exactly one job with the check name and without `if`, `needs`, matrix, `defaults` or `container`, and one step whose whole command is the gate · no `workflow_run` · no empty `permissions:`.

For a second opinion run `uvx zizmor@<verify: latest stable zizmor> --offline .github`.

### Approval Stops

Wait for a yes before: changing branch protection, required checks, repository secrets, environments or runner settings; granting a new write scope; adding a third-party action from a new owner; allowing any exception to the rules above.

## Owned Files & Environment Contract

- **Owned:** the files listed under Produces. Other `.github/workflows/*` belong to the skill named in `engineering-contract`; this skill only checks them.
- **CI environment:** `APP_ENV=test`, `VERIFY_BASE_REF` (commit to compare with). No repository secret is needed for `ci.yml`. Pull requests from forks must be able to pass.

## Verification & Smoke Tests

```bash
actionlint
node scripts/check-workflows.mjs
node scripts/selftest-workflows.mjs .github/workflows/ci.yml   # unsafe variants are rejected; every lockfile kind is installed
bash scripts/verify.sh
```

## Common Failure Modes & Rollback

- **Check stuck on "Expected — waiting":** the workflow has a path or branch filter. Remove it and decide inside `verify.d`.
- **Merge queue never finishes:** the `merge_group` trigger is missing.
- **`base ref … not found`:** shallow checkout; keep `fetch-depth: 0`. After a force-push the old commit may be gone; report it.
- **Passes locally, fails in CI:** compare tool versions, `APP_ENV`, and files ignored by Git.
- **Rollback:** revert the commit that changed the owned files. Restore the old job before removing a new one so required checks keep reporting.
