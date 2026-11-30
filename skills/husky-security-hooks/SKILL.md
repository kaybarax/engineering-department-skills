---
name: husky-security-hooks
description: "Use when adding or fixing Git hooks: block secrets before commit, enforce commit messages, stop direct pushes to main (including HEAD:main), lint staged files, upgrade Husky."
license: Apache-2.0
metadata:
  department: node-ts-code-quality
  requires: agent-working-agreement engineering-contract software-engineering-architecture-patterns
  last-verified: "2026-11-29"
---

# Husky Security Hooks

## Purpose & When to Use

Local hooks for JavaScript/TypeScript repositories that catch secrets, bad commit messages and pushes to protected branches, with the same checks in CI. Hooks are convenience: anyone can skip them, so CI checks and server-side branch rules (`github-iac-governance`) are the real control.

## Architecture & Design Pattern Mandate

Before designing or changing code, consult [software-engineering-architecture-patterns](../software-engineering-architecture-patterns/SKILL.md) (architectures, design patterns) and [software-engineering-principles](../software-engineering-principles/SKILL.md), and look for existing code to reuse first.

**Usually fits here:**

- **Defence in depth**: hook, CI, server rule, because hooks can be skipped. Trade-off: every contributor must install gitleaks.
- **Fail closed** (fail fast): a missing scanner, a scan that errors, or a scan of zero commits is a failure. gitleaks exits 0 when its git call fails; the shipped files check for that.
- **Chain of Responsibility**: small checks in order, the first failure stops.

**Usually wrong here:** a second hook manager beside an existing one; network checks such as dependency audits in a hook (they block pushes for issues with no fix).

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

- **Standalone and monorepo:** one root `.husky/`. Non-JavaScript repositories: use the CI scripts only, or their own hook manager.
- **Greenfield:** copy. **Brownfield:** merge into existing hooks line by line.

## Handoff Contract

- **Consumes:** `lint-staged` tools from `eslint-typescript-setup` and `prettier-formatting-setup`; optional `scripts/verify.d/30-typecheck.sh`.
- **Produces:** `.husky/{pre-commit,commit-msg,pre-push}`, `.lintstagedrc.json`, `.commitlintrc.json`, `.gitleaks.toml`, `scripts/verify.d/05-secrets.sh`, `scripts/verify.d/06-commits.sh`.
- **Next:** `github-actions-ci-cd`, `github-iac-governance`, `supply-chain-security`.

## Prerequisites & Latest-Version Check

```bash
for p in husky lint-staged @commitlint/cli; do npm view "$p" version engines.node; done
gitleaks version
```

Check `engines.node`: current lint-staged and commitlint need a recent Node 22 or later. gitleaks is installed by each contributor; the CI script falls back to a digest-pinned image.

## Inputs to Confirm

Take the stated default or infer it from the project, state the assumption and continue; ask only when no safe default exists.

1. Protected branches (default `main master production`, edit the list in `pre-push`).
2. Allowed commit scopes, if any.
3. Is gitleaks acceptable for all contributors? If not, record that secrets are caught only in CI.

## Step-by-Step Procedure

### Greenfield Path

1. Install, then `npx husky init` (adds `"prepare": "husky"`):
   ```bash
   pnpm add -D husky lint-staged @commitlint/cli @commitlint/config-conventional
   ```
2. Copy from `assets/`: [husky/](assets/husky) to `.husky/`, [lintstagedrc.json](assets/lintstagedrc.json) to `.lintstagedrc.json`, [commitlintrc.json](assets/commitlintrc.json) to `.commitlintrc.json`, [gitleaks.toml](assets/gitleaks.toml) to `.gitleaks.toml`, [verify.d/](assets/verify.d) to `scripts/verify.d/`. Remove lint-staged entries for tools the project does not have.
3. Tell the CI owner: the checkout needs full history (`fetch-depth: 0`) and `origin/<base>`; `05-secrets.sh` refuses a shallow clone.
4. Scan existing history now: `bash scripts/verify.d/05-secrets.sh`. A finding means **rotate the secret first**, then report. Never allowlist a real secret. Rewriting history needs approval and does not replace rotation.

How `pre-push` works: it reads the **remote** refs Git sends on standard input, so `git push origin HEAD:main`, `x:refs/heads/main` and `:main` are all blocked. Only the first push to an empty remote may create a protected branch.

Dependency audits are not in the hook: they need the network and block pushes for issues with no fix. They belong to `supply-chain-security`.

### Brownfield Path

1. Discover:
   ```bash
   git config --get core.hooksPath; ls -la .husky .git/hooks 2>/dev/null | grep -v sample
   cat .husky/* 2>/dev/null; ls -a | grep -E 'lintstaged|commitlint|gitleaks|lefthook|pre-commit'
   ```
   Another hook manager in use (lefthook, pre-commit)? Port the checks into it instead of adding Husky, and say why.
2. Husky 8 files: remove the `. "$(dirname -- "$0")/_/husky.sh"` line, keep the team's own lines.
3. Show the diff of each hook. **Stop for a yes** before removing or weakening any existing check.
4. Existing findings: create a baseline only with the user's approval (`gitleaks git --report-path <file>`, then `--baseline-path`), after the real ones are rotated.

Daily use: a blocked commit is a result to act on. Never use `--no-verify`, `HUSKY=0` or an allowlist entry to get past it.

## Owned Files & Environment Contract

The files in Produces plus the `prepare` script. `HUSKY=0` disables hooks; for CI install steps only. `06-commits.sh` checks `VERIFY_BASE_REF..HEAD`; without it, `origin/$GITHUB_BASE_REF`, then `origin/main`. An all-zero base (first push of a branch) checks the last commit.

## Verification & Smoke Tests

```bash
bash <skill-dir>/scripts/test-hooks.sh     # blocks HEAD:main, missing gitleaks, a planted token and a bad message
bash scripts/verify.d/05-secrets.sh
bash scripts/verify.d/06-commits.sh
```

`test-hooks.sh` works in temporary repositories and pushes nothing real. A `FAIL` for missing gitleaks means the scan itself is untested; report it so.

## Common Failure Modes & Rollback

- **Hooks do not run after cloning:** install was not run, so `core.hooksPath` is unset.
- **Production image build fails with `husky: not found`:** dev dependencies are omitted. Husky's docs suggest `"prepare": "husky || true"`. It also hides a real install failure, so `test-hooks.sh` is what proves hooks are active.
- **`05-secrets.sh` says nothing was scanned:** the Docker engine cannot see the folder. Install gitleaks natively.
- **Rollback:** remove only the owned files, delete the `prepare` key, then `git config --unset core.hooksPath`.
