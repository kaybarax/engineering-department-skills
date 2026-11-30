---
name: completion-verification
description: "Use when about to say done, fixed, passing or ready, before committing, opening a pull request or handing over: runs the checks fresh, looks for weakened tests and reports only what evidence supports."
license: Apache-2.0
metadata:
  department: engineering-process
  kind: process
  requires: agent-working-agreement engineering-contract software-engineering-architecture-patterns
---

# Completion Verification

## Purpose & When to Use

The last step of every task. **No claim without a command run in this session after the last edit.** Words such as "should", "probably" and "looks good" mean it has not been verified.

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

## Procedure

1. **List the claims** you are about to make, and the acceptance criteria. For each, name the command that would prove it false.
2. **Run** them in full, not from cache, and read the whole output: exit code, number of tests run, skipped, warnings.

   | Claim | Needs | Not enough |
   |---|---|---|
   | Tests pass | full run, count above zero, count not below baseline | earlier run, one file, "no tests found" |
   | Bug fixed | original reproduction passes, regression test proved red | code changed |
   | Builds | clean build, exit 0 | linter passed |
   | Service works | started, `/health/ready` 200, one real request with checked body | process is running |
   | Interface works | opened, action performed, result seen, console without errors | component renders in a test |
   | Deployed | digest or commit running equals the one verified, smoke test on the target | pipeline is green |
   | Migration safe | ran up on a copy, data checked, undo tried | SQL parses |
   | Delegated work done | you re-ran its checks and read its diff | the agent said so |
   | Requirement met | each criterion mapped to evidence | tests pass |

3. **Integrity:** look for weakened checks.
   ```bash
   node <skill-dir>/scripts/check-integrity.mjs --base <branch-or-commit-before-the-work>
   ```
   | Exit | Meaning | Do |
   |---|---|---|
   | 0 | nothing known found | go on |
   | 1 | at least one FAIL | remove it, or the user approves that exact line |
   | 2 | cannot judge, also when Git was told to ignore changes of a file (assume-unchanged, skip-worktree) | fix the base or the environment; not a pass |
   | 3 | only REVIEW lines | show every line to the user, or to a reviewer who did not write the change, and quote their answer |

   You never clear a FAIL or REVIEW line yourself. Skill folders recorded by the installer and unchanged since are left out, and so are exact copies of their files in the project; an edited or reformatted copy is project code and is judged.
4. **Compare with the baseline.** A failure that existed before counts as such only if the user agreed and it is recorded as a known failure (`engineering-contract`, `references/manifest.md`): same or smaller set of failing tests, no fewer tests. Otherwise it is a failure.
   - **Hooks can be skipped without a trace.** So step 2 runs the same checks again: the whole `bash scripts/verify.sh` or `commands.verify` on the final commit, with a clean `git status`. Never rely on a hook having run.
   - **CI is the backstop** for a local run nobody else saw: a required check on the branch that runs the same command. No CI, or not required: say "not independently verified".
   - **The user's uncommitted work** is still there: `worktree-snapshot.mjs check <folder>` from `everyday-change-workflow`, if a snapshot was saved.
5. **Read the diff** once as a stranger: `git status --short`, `git diff --text --no-textconv --no-ext-diff <base>` (attributes can hide a file from a plain diff). Leftovers, secrets, unrelated files, files written outside your scope.
6. **Failed?** Fix the cause and start again at 2, or report it as failing. Never relabel it.
7. **Reasons:** each design choice in the diff has its reason and assumptions written down (`software-engineering-architecture-patterns`, Disclose), with what was reused. Missing: write it now, marked as written afterwards (`agent-working-agreement`, Choose deliberately). No record claims an approval the user did not give.
8. **Record** it, so a reviewer can repeat it:
   ```bash
   node <engineering-contract>/scripts/manifest.mjs record skill <skill> --files <a,b> --run "<verify command>" --summary "<result>"
   ```
9. **Report:** what changed; the `Why this path:` line of working rule 8 (missing: not done); other choices with reason and assumptions; each claim with command, exit code and the decisive line; not verified and why; approvals waiting. Every number comes from shown output.

Commit, push, merge, deploy and publish are separate actions that need their own approval.

## Verification

`check-integrity.mjs` exits 0, or a person answered each FAIL and REVIEW line. The project's `bash scripts/verify.sh` or recorded `commands.verify` exits 0; with agreed known failures, the test command stayed within them in `manifest.mjs record` (exit 0) and every other check exits 0 by itself. And `git status --short` lists only files you can explain. The script detects known patterns only; it does not prove that tests are good.
