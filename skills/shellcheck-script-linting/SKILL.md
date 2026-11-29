---
name: shellcheck-script-linting
description: >-
  Add static analysis for Bash/POSIX shell scripts and CI automation using
  ShellCheck (.shellcheckrc, local npm/pnpm scripts, pre-commit integration,
  and GitHub Actions CI gates).
---

# ShellCheck Script Linting

## Purpose & When to Use

Use this skill whenever a repository contains shell scripts (`scripts/*.sh`, deploy/backup/migration scripts, Docker entrypoints, or Husky/CI helpers) and you want to prevent silent quoting bugs, word-splitting vulnerabilities, undefined variable expansions, and portability errors via **ShellCheck**.

## Architecture & Design Pattern Mandate

> **Mandatory Companion:** Read and apply [`software-engineering-architecture-patterns`](../software-engineering-architecture-patterns/SKILL.md). Before configuring ShellCheck or refactoring scripts, **explicitly state to the user which architecture and design pattern(s) you are applying and why**, including key trade-offs.

- **Default Architecture:** **Defensive Automation & Fail-Fast Static Analysis** — treat operational scripts as production code subject to strict mode (`set -euo pipefail`) and automated static linting in both local dev and CI.
- **Primary Design Patterns:**
  - **Policy-as-Code (`.shellcheckrc`)** — centralized severity, external-source resolution, and optional strict checks applied uniformly across all scripts.
  - **Container/Binary Portability Wrapper** — run native `shellcheck` when installed, with a deterministic Docker (`koalaman/shellcheck`) fallback for contributors without local installation.

## Topology & Execution Mode

- **Topology:**
  - **Standalone (default):** Root `.shellcheckrc`, `scripts/` lint target, and CI workflow step inside the service repo.
  - **Monorepo (optional):** Single root `.shellcheckrc` scanning root `scripts/**`, `infra/**/*.sh`, and workspace `apps/**/*.sh` / `packages/**/*.sh` (excluding `node_modules`, `dist`, `.git`).
- **Execution Mode:**
  - **Greenfield:** Creates `.shellcheckrc`, adds `lint:shell` script, wires optional `lint-staged` / CI step, and enforces Bash strict headers on all new scripts.
  - **Brownfield:** Runs a read-only ShellCheck audit across all existing `*.sh` files, groups findings by severity (`error`, `warning`, `info`, `style`), fixes high-risk quoting/expansion bugs first, and uses scoped `# shellcheck disable=SCXXXX` comments with a justification only where genuinely required.

## Handoff Contract

- **Consumes:** Existing `*.sh` scripts, `Dockerfile` entrypoints, `package.json` (if Node/TS repo), and CI workflow files.
- **Produces:**
  - `.shellcheckrc`
  - `scripts/lint-shell.sh` (portable runner with native/Docker detection)
  - `package.json` script `"lint:shell": "bash scripts/lint-shell.sh"` (for JS/TS repos)
  - Optional GitHub Actions CI job snippet using `ludeeus/action-shellcheck` or native Ubuntu `shellcheck`
- **Next Recommended Skills:** `husky-security-hooks`, `ci-github-actions-pipeline`, `docker-containerization`.

## Prerequisites & Latest-Version Check

- macOS (`brew install shellcheck`), Debian/Ubuntu (`apt-get install shellcheck`), or Docker (`koalaman/shellcheck:stable`).
- Before pinning CI actions or Docker image tags, **verify the latest stable version** of ShellCheck (`shellcheck --version`, GitHub releases for `koalaman/shellcheck`) and `ludeeus/action-shellcheck` (or equivalent).

## Inputs to Confirm

1. **Minimum severity to fail CI:** `warning` (recommended default) or `style` (strictest)?
2. **Script scope:** Root `scripts/` only, or all `*.sh` across the repo (including `infra/`, `db/`, Docker entrypoints)?
3. **Hook/CI integration:** Wire into `lint-staged` + GitHub Actions CI immediately?

## Step-by-Step Procedure

### Path A: Greenfield

1. **Create `.shellcheckrc` at Repo Root:**
   ```ini
   # Follow sourced files relative to script location
   external-sources=true
   source-path=SCRIPTDIR

   # Fail on warnings and errors (tighten to 'style' if desired)
   severity=warning

   # Opt-in high-value checks
   enable=require-variable-braces,quote-safe-variables
   ```
2. **Create Portable Runner (`scripts/lint-shell.sh`):**
   ```bash
   #!/usr/bin/env bash
   set -euo pipefail

   mapfile -t scripts < <(
     find . -type f -name '*.sh' \
       -not -path './node_modules/*' \
       -not -path './.git/*' \
       -not -path './dist/*' \
       -not -path './build/*' \
       -not -path './.next/*' | sort
   )

   if [[ ${#scripts[@]} -eq 0 ]]; then
     echo "No shell scripts found."
     exit 0
   fi

   if command -v shellcheck >/dev/null 2>&1; then
     shellcheck -x "${scripts[@]}"
   elif command -v docker >/dev/null 2>&1; then
     docker run --rm -v "$PWD:/mnt:ro" -w /mnt koalaman/shellcheck:stable -x "${scripts[@]}"
   else
     echo "ERROR: shellcheck not found. Install via 'brew install shellcheck' or 'apt-get install shellcheck'."
     exit 1
   fi
   ```
   *(Note: on macOS default Bash 3.2, use a `while IFS= read -r` loop instead of `mapfile` for full macOS/Linux portability.)*
3. **Make Executable & Wire Scripts:**
   - `chmod +x scripts/lint-shell.sh`
   - Add `"lint:shell": "bash scripts/lint-shell.sh"` to `package.json` (if present).
   - Optionally add `"*.sh": ["shellcheck -x"]` to `.lintstagedrc.json` and a `shellcheck` job in CI.

### Path B: Brownfield

1. **Read-Only Audit:** Run `shellcheck -x` across discovered `*.sh` files and summarize findings by rule code (`SC2086` unquoted vars, `SC2155` masked return values, `SC2046` unquoted command substitution).
2. **Prioritized Remediation:** Fix `error` and `warning` findings first (especially in deploy/DB/migration scripts). Avoid blanket global disables in `.shellcheckrc`; use inline `# shellcheck disable=SCXXXX -- <reason>` only when intentional.

## Owned Files & Environment Contract

- **Owned files:** `.shellcheckrc`, `scripts/lint-shell.sh`, optional `package.json` (`lint:shell`), optional CI job step.
- **Environment contract:** None.

## Verification & Smoke Tests

```bash
# Lint the runner itself and all repository shell scripts
bash scripts/lint-shell.sh

# Confirm non-zero exit on an intentional quoting bug
printf '#!/usr/bin/env bash\necho $UNQUOTED_VAR\n' | shellcheck -s bash - && exit 1 || echo "ShellCheck caught unquoted variable"
```

## Common Failure Modes & Rollback

- **Failure Mode:** `mapfile: command not found` on macOS default `/bin/bash` (Bash 3.2).
  - **Mitigation:** Use a POSIX/Bash-3.2-safe `while IFS= read -r file; do scripts+=("$file"); done < <(...)` loop in `scripts/lint-shell.sh`.
- **Failure Mode:** `SC1091: Not following sourced file` on dynamic paths.
  - **Mitigation:** Enable `external-sources=true` + `source-path=SCRIPTDIR` in `.shellcheckrc` and pass `-x`, or add an explicit `# shellcheck source=path/to/lib.sh` directive.
- **Rollback:** Remove `.shellcheckrc`, `scripts/lint-shell.sh`, and the `lint:shell` entry from `package.json` / CI.
