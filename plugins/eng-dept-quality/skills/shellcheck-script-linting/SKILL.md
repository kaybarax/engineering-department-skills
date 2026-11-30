---
name: shellcheck-script-linting
description: "Use when a repository has Bash or sh scripts (deploy, backup, entrypoints, hooks) to lint, quote safely or make portable to macOS: adds ShellCheck locally and in CI."
license: Apache-2.0
metadata:
  department: node-ts-code-quality
  requires: agent-working-agreement engineering-contract software-engineering-architecture-patterns repository-hygiene
  last-verified: "2026-11-29"
---

# ShellCheck Script Linting

## Purpose & When to Use

Static analysis for every shell script in a repository: unquoted variables, masked failures, portability. Any language stack.

## Architecture & Design Pattern Mandate

Before designing or changing code, consult [software-engineering-architecture-patterns](../software-engineering-architecture-patterns/SKILL.md) (architectures, design patterns) and [software-engineering-principles](../software-engineering-principles/SKILL.md), and look for existing code to reuse first.

**Usually fits here:** **policy as code**: one runner used by people, hooks and CI (DRY). Trade-off: a Docker fallback is slower than a native binary. **Fail fast**: zero scripts found is a failure.

**Usually wrong here:** global disables (they hide the next real defect); a home-made shell parser.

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

- **Standalone and monorepo:** one root runner covering all scripts Git knows about, including extensionless files with a shell shebang.
- **Greenfield:** fail from the first commit. **Brownfield:** fix errors first, then warnings, then info.

## Handoff Contract

- **Consumes:** tracked scripts.
- **Produces:** `.shellcheckrc`, `scripts/lint-shell.sh`, `scripts/verify.d/20-shell.sh`.
- **Next:** `husky-security-hooks`, `github-actions-ci-cd`.

## Prerequisites & Latest-Version Check

`shellcheck --version`, or Docker. The runner pins ShellCheck v0.11.0 by digest; check newer releases at github.com/koalaman/shellcheck/releases.

## Inputs to Confirm

Take the stated default or infer it from the project, state the assumption and continue; ask only when no safe default exists.

1. Must scripts run on macOS system Bash 3.2? If yes: no `mapfile`, associative arrays, `${x,,}` or `wait -n`.
2. Minimum severity. Default `info`: the unquoted-variable finding (SC2086) is info, so `warning` hides it.

## Step-by-Step Procedure

### Greenfield Path

1. Copy [assets/shellcheckrc](assets/shellcheckrc) to `.shellcheckrc`, [assets/lint-shell.sh](assets/lint-shell.sh) to `scripts/`, [assets/verify.d/20-shell.sh](assets/verify.d/20-shell.sh) to `scripts/verify.d/`. If skills are installed in the project, copy the two installed-skills scripts (`repository-hygiene` step 2).
2. If `.lintstagedrc.json` exists, add `"*.sh": "shellcheck -x -S info"`, keeping other entries.
3. Scripts start with `#!/usr/bin/env bash` and `set -euo pipefail`. Sourced libraries need a shebang or `# shellcheck shell=bash`.

`severity` is **not** a valid `.shellcheckrc` key: ShellCheck 0.11.0 ignores it silently. Severity is set with `-S`.

### Brownfield Path

1. If this skill was installed earlier, delete its old `scripts/verify.d/40-shell.sh` (renumbered to match the contract). Baseline, without edits:
   ```bash
   git ls-files -z '*.sh' | xargs -0 shellcheck -x -f json1 > /tmp/sc-before.json; echo "exit $?"
   jq -r '.comments[] | "\(.level) SC\(.code)"' /tmp/sc-before.json | sort | uniq -c | sort -rn
   ```
2. Fix by severity. Adding quotes or `set -e` changes behaviour: scripts may rely on word splitting. Run each changed script, or its dry-run mode, before and after.
3. Deploy, backup, restore and migration scripts, and any script that cron, CI or another host runs: **stop for a yes** before editing them, with the diff and the behaviour before and after; then a separate commit. Their next scheduled run uses the edit. Another yes before running them outside local or test.
4. Disable inline only, with a reason: `# shellcheck disable=SC2086 # flags must split`. No global disables.

## Owned Files & Environment Contract

`.shellcheckrc`, `scripts/lint-shell.sh`, `scripts/verify.d/20-shell.sh`. `SHELLCHECK_SEVERITY` overrides the level (`error`, `warning`, `info`, `style`); CI must not lower it.

## Verification & Smoke Tests

```bash
bash scripts/verify.d/20-shell.sh
/bin/bash -n scripts/lint-shell.sh          # parses on the system Bash
# the runner must report an unquoted variable: exits 1 if it is missing, crashes or stays silent
( f=scripts/canary-$$.sh; trap 'rm -f "$f"' EXIT; printf '#!/usr/bin/env bash\nls $1\n' > "$f"
  out="$(bash scripts/lint-shell.sh 2>&1)"; grep "In $f line 2" <<<"$out" && grep 'SC2086' <<<"$out" )
```

## Common Failure Modes & Rollback

- **SC1091 not following:** add `# shellcheck source=path/to/lib.sh`.
- **`mapfile: command not found`:** Bash 3.2; use a `while IFS= read -r -d ''` loop as the runner does.
- **Zero scripts:** the runner fails on purpose; remove the check if the project has none.
- **Rollback:** remove the owned files and the lint-staged entry.
