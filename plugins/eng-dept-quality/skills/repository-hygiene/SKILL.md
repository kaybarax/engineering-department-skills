---
name: repository-hygiene
description: "Use when starting a repository or cleaning one up: .gitignore, .gitattributes, .editorconfig, README, licence, committed .env or node_modules, line-ending churn, huge files."
license: Apache-2.0
metadata:
  department: engineering-foundations
  requires: agent-working-agreement engineering-contract software-engineering-architecture-patterns completion-verification
---

# Repository Hygiene

## Purpose & When to Use

Baseline files every repository needs and a check that keeps junk out. Owns `.gitignore`, `.gitattributes` and `.editorconfig`; other skills append to them.

## Architecture & Design Pattern Mandate

Consult [software-engineering-architecture-patterns](../software-engineering-architecture-patterns/SKILL.md) and [software-engineering-principles](../software-engineering-principles/SKILL.md) before designing or changing anything, and reuse existing code, modules or configuration before writing new: first the project's own ignore, attribute and editor files.

**Usually fits here:** **Policy as code**: the rules run in `scripts/verify.sh` (trade-off: some legitimate large files need Git LFS or a raised limit); **additive marked blocks**, so other skills extend the files without conflict.

**Usually wrong here:** Replacing existing files with the template (loses project rules).

**Explain as you go:** state the choice and reason at the size `software-engineering-architecture-patterns` gives (a rejected alternative from Significant up), in the reply or where the work is recorded, then continue. No approval stop for a design choice; working rule 3 still requires a yes first for: history rewrites and untracking secrets.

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

- **Standalone and monorepo:** root files only. **Greenfield:** copy. **Brownfield:** append missing lines, clean in separate steps; approval where the step says so.

## Handoff Contract

- **Consumes:** languages and tools in use.
- **Produces:** `.gitignore`, `.gitattributes`, `.editorconfig`, `README.md`, optional `LICENSE`, `scripts/verify.sh`, `scripts/verify.d/02-hygiene.sh`, with installed skills also `scripts/list-installed-skills.mjs` and `scripts/installed-skills.mjs`.
- **Next:** `toolchain-version-pinning`, `prettier-formatting-setup`, `husky-security-hooks`.

## Prerequisites & Latest-Version Check

Git only. Extra ignore patterns come from github.com/github/gitignore, not memory.

## Inputs to Confirm

Take the stated default or infer from the project, state the assumption and continue; ask only when no safe default exists or working rule 3 applies. The licence has no default: leave it out until the user chooses.

1. Licence: the user chooses; never add one by default. 2. Are large binaries needed (Git LFS)? 3. Default branch name.

## Step-by-Step Procedure

### Greenfield Path

1. Copy from `assets/`: [gitignore](assets/gitignore), [gitattributes](assets/gitattributes), [editorconfig](assets/editorconfig) (add the leading dot) and [verify.d/02-hygiene.sh](assets/verify.d/02-hygiene.sh). Copy `verify.sh` from `engineering-contract` if missing.
2. If `.engineering-skills.lock.json` exists, copy [list-installed-skills.mjs](scripts/list-installed-skills.mjs) and `installed-skills.mjs` (from `scripts/` of `completion-verification`) to `scripts/`. Scanners use them to leave out skill files that are listed in the lock file **and** still have the recorded hash. Anything else in a skills folder, such as a project's own or an edited skill, is checked as project code. Without the two files everything is scanned.
3. `README.md`: what it is, how to run, test and deploy it. Only commands you ran.

### Brownfield Path

1. Discover:
   ```bash
   bash <skill-dir>/assets/verify.d/02-hygiene.sh      # read-only report
   git ls-files -ci --exclude-standard                 # tracked although ignored
   git ls-files --eol | awk '$1 ~ /crlf|mixed/' | wc -l
   ```
2. Append missing lines between the marker comments. Show the diff.
3. A tracked `.env`: treat its secrets as exposed. Report, recommend rotation first; then, with a yes, `git rm --cached <file>` (keeps the local copy). Removing it from history rewrites shared history and needs separate approval.
   Tracked sign-in state (`**/.auth/*.json`): the same, and the user ends those sessions at the identity provider.
4. Line endings: adding `.gitattributes` marks files changed. State the file count and the reason, then make one commit containing only `git add --renormalize .`. Stop for a yes if it would conflict with other people's open branches.
5. Untrack generated folders with `git rm -r --cached <path>` after showing the list. Never `git clean`.

## Owned Files & Environment Contract

Files in Produces. `HYGIENE_MAX_BYTES` sets the size limit (default 5 MiB).

## Verification & Smoke Tests

```bash
bash scripts/verify.d/02-hygiene.sh
[ "$(git check-ignore --no-index .env .env.example)" = .env ]       # .env ignored, .env.example not
git check-ignore --no-index -q services/web/playwright/.auth/user.json
git check-attr eol -- README.md | grep 'eol: lf'
```

Each line must exit 0.

## Common Failure Modes & Rollback

- **A needed file is ignored:** `git check-ignore -v <file>` names the rule; add a `!` exception after it.
- **`*.key` or `*.pem` are public fixtures:** add an explicit exception with a comment.
- **Rollback:** remove the marked blocks; files untracked with `--cached` are still on disk and can be added again.
