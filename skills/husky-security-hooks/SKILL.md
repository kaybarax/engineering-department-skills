---
name: husky-security-hooks
description: >-
  Configure Husky v9+ Git hooks (pre-commit, commit-msg, pre-push) with
  lint-staged, commitlint conventional commits, local secret scanning
  (gitleaks/trufflehog), dependency vulnerability audits, and branch protection
  guardrails.
---

# Husky Security & Quality Git Hooks

## Purpose & When to Use

Use this skill to shift quality, commit hygiene, and security left onto every developer workstation using **Husky v9+**—blocking leaked secrets, unformatted/lint-failing staged files, non-conventional commit messages, high-severity dependency vulnerabilities, and accidental direct pushes to protected branches (`main`/`master`/`production`).

## Architecture & Design Pattern Mandate

> **Mandatory Companion:** Read and apply [`software-engineering-architecture-patterns`](../software-engineering-architecture-patterns/SKILL.md). Before creating or modifying Git hooks, **explicitly state to the user which architecture and design pattern(s) you are applying and why**, including key trade-offs.

- **Default Architecture:** **Defense-in-Depth Shift-Left Gate** — fast local hooks (`pre-commit` < 5s, `commit-msg` < 1s) paired with heavier pre-push checks (`pre-push`) and mirrored mandatory CI enforcement (since local hooks can be bypassed with `--no-verify`).
- **Primary Design Patterns:**
  - **Chain of Responsibility (Hook Pipeline)** — ordered, fail-fast checks where the cheapest checks (branch guard, commitlint, secret scan) run before slower checks (lint-staged, audit, typecheck).
  - **Graceful Degradation with Explicit Warning** — optional native binaries (`gitleaks`/`trufflehog`) fail closed in CI and warn clearly with install instructions locally if missing (or fail closed when strict security mode is enabled).

## Topology & Execution Mode

- **Topology:**
  - **Standalone (default):** Root `.husky/`, `.commitlintrc.cjs`, `.lintstagedrc.json` (or `lint-staged` in `package.json`), and `.gitleaks.toml` (optional allowlist).
  - **Monorepo (optional):** Single root `.husky/` orchestrating workspace-aware `lint-staged`, scoped `commitlint` (`scope-enum` matching workspace apps/packages), and root `pnpm audit`.
- **Execution Mode:**
  - **Greenfield:** Installs Husky v9+, `lint-staged`, `@commitlint/cli`, `@commitlint/config-conventional`, and configures `pre-commit`, `commit-msg`, and `pre-push` hooks.
  - **Brownfield:** Audits existing `.husky/` (detects legacy Husky v8 `#!/usr/bin/env sh` + `_. "$(dirname -- "$0")/_/husky.sh"` boilerplate), `.git/hooks`, and existing commitlint/lint-staged configs; upgrades cleanly without clobbering custom team scripts.

## Handoff Contract

- **Consumes:** Package manager (`pnpm`/`npm`/`bun`), ESLint/Prettier scripts, protected branch names (`main`, `master`), and workspace scopes (optional).
- **Produces:**
  - `.husky/pre-commit` (secret scan on staged diff + `lint-staged`)
  - `.husky/commit-msg` (`commitlint --edit "$1"`)
  - `.husky/pre-push` (protected branch guard + `pnpm audit --audit-level=high` + fast typecheck/lint)
  - `.commitlintrc.cjs` and `.lintstagedrc.json`
  - `package.json` `"prepare": "husky"` script
- **Next Recommended Skills:** `eslint-typescript-setup`, `prettier-formatting-setup`, `shellcheck-script-linting`, `ci-github-actions-pipeline`.

## Prerequisites & Latest-Version Check

- Git repository initialized (`.git/` exists) and Node.js LTS.
- Before installing, **verify latest stable versions** of `husky` (v9+), `lint-staged`, `@commitlint/cli`, `@commitlint/config-conventional`, and `gitleaks` (or `trufflehog`) via `npm view` / official release pages.

## Inputs to Confirm

1. **Secret scanner:** `gitleaks` (default, fast Go binary) or `trufflehog`? Fail closed if binary is missing locally, or warn locally + fail closed in CI?
2. **Commit scopes:** Free-form Conventional Commits or strict `scope-enum` list (e.g., `api`, `web`, `infra`, `deps`, `docs`, `ci`)?
3. **Protected branches:** Branches blocked from direct `pre-push` (default: `main`, `master`, `production`).

## Step-by-Step Procedure

### Path A: Greenfield

1. **Install Dev Dependencies & Initialize Husky v9+:**
   ```bash
   pnpm add -D husky lint-staged @commitlint/cli @commitlint/config-conventional
   pnpm exec husky init
   ```
   Verify `"prepare": "husky"` is present in `package.json` (in CI/Docker builds, skip via `HUSKY=0`).
2. **Configure `.lintstagedrc.json`:**
   ```json
   {
     "*.{ts,tsx,js,jsx,mjs,cjs}": ["eslint --fix --max-warnings=0", "prettier --write"],
     "*.{json,md,yml,yaml,css,scss}": ["prettier --write"],
     "*.sh": ["shellcheck -x"]
   }
   ```
   *(Include `*.sh` only when `shellcheck` is installed or enabled.)*
3. **Configure `.commitlintrc.cjs`:**
   - Extend `@commitlint/config-conventional`, enforce `header-max-length: 100`, `body-max-line-length: 100`, and optional `scope-enum` matching the repo's domains/apps.
4. **Author Husky v9 Hooks (no legacy v8 header needed):**
   - **`.husky/pre-commit`:**
     ```sh
     if command -v gitleaks >/dev/null 2>&1; then
       gitleaks protect --staged --redact --verbose
     else
       echo "WARNING: gitleaks not installed; install via 'brew install gitleaks' for local secret scanning."
     fi
     pnpm exec lint-staged
     ```
   - **`.husky/commit-msg`:**
     ```sh
     pnpm exec commitlint --edit "$1"
     ```
   - **`.husky/pre-push`:**
     ```sh
     branch="$(git rev-parse --abbrev-ref HEAD)"
     if [ "$branch" = "main" ] || [ "$branch" = "master" ] || [ "$branch" = "production" ]; then
       echo "ERROR: Direct push to protected branch '$branch' is blocked. Open a PR instead."
       exit 1
     fi
     pnpm audit --audit-level=high
     pnpm run typecheck
     ```
5. **Ensure Executable Permissions:** `chmod +x .husky/pre-commit .husky/commit-msg .husky/pre-push`.

### Path B: Brownfield

1. **Read-Only Audit:** Inspect `.husky/`, `package.json` (`prepare`, `husky`, `lint-staged`), and `.commitlintrc.*`. Report legacy Husky v8 syntax or overly slow `pre-commit` hooks (e.g., running full test suites on every commit).
2. **Incremental Upgrade:** Migrate to Husky v9 hook format, move heavy checks (`audit`, `typecheck`) to `pre-push`, add `gitleaks protect --staged`, and preserve existing custom hook lines.

## Owned Files & Environment Contract

- **Owned files:** `.husky/pre-commit`, `.husky/commit-msg`, `.husky/pre-push`, `.commitlintrc.cjs`, `.lintstagedrc.json`, optional `.gitleaks.toml`, `package.json` (`prepare`).
- **Environment contract:** `HUSKY=0` disables hook installation in CI/Docker builds (`HUSKY=0 pnpm install --frozen-lockfile`).

## Verification & Smoke Tests

```bash
# Test commitlint against a valid and invalid message
echo "feat(api): add health endpoint" | pnpm exec commitlint
echo "bad commit msg" | pnpm exec commitlint && exit 1 || echo "Rejected invalid commit as expected"

# Test lint-staged dry run / secret scanner availability
pnpm exec lint-staged --help > /dev/null
command -v gitleaks && gitleaks version || echo "gitleaks not installed locally"

# Confirm Git core.hooksPath is set to .husky/_
git config --get core.hooksPath
```

## Common Failure Modes & Rollback

- **Failure Mode:** Hooks silently do not execute after `git clone`.
  - **Mitigation:** Ensure `"prepare": "husky"` is in root `package.json` and `pnpm install` has been run so `git config core.hooksPath` points to `.husky/_`.
- **Failure Mode:** `pnpm install` fails inside Docker build because `.git` is absent.
  - **Mitigation:** Set `ENV HUSKY=0` in `Dockerfile` or use `"prepare": "husky || true"`.
- **Rollback:** Remove `.husky/` and restore `git config --unset core.hooksPath`, plus revert `package.json`, `.commitlintrc.cjs`, and `.lintstagedrc.json`.
