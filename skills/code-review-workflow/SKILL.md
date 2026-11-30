---
name: code-review-workflow
description: "Use when asked to review a diff, branch or pull request, before merging, or when responding to review comments: checks requirements, correctness, security, tests and contract, and reports findings with evidence."
license: Apache-2.0
metadata:
  department: engineering-process
  kind: process
  requires: agent-working-agreement engineering-contract software-engineering-architecture-patterns
---

# Code Review Workflow

## Purpose & When to Use

Before any merge to a shared branch, for your own work (as a separate pass) or someone else's. Prefer a reviewer that did not write the code and is given the spec and diff, not the author's conclusions.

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

### Reviewing

1. **Intent:** read the requirement or issue and the plan task. No stated intent: take it from the commits and the code, say what you assumed, and list it as a question.
2. **Scope:**
   ```bash
   base=$(git merge-base <target-branch> HEAD)
   git diff --stat "$base"...HEAD && git diff --text --no-textconv --no-ext-diff "$base"...HEAD
   ```
   Unrelated changes, or a diff too large to hold in mind: review it in parts, commit by commit or folder by folder, and report the size as a finding with a proposed split.
3. **Run it.** The project's verify command and `check-integrity.mjs` from `completion-verification`, on the commit itself: a hook may have been skipped. A FAIL is a blocker. Answer each REVIEW line as accepted with the reason, or as a finding. Do not review by reading alone. Known failures: compare the approval in `engineering-manifest.json` with what fails, and check that the change did not edit that record.
4. **Pass in this order.** Open the callers and the called code, not only the diff.
   1. Does it do what was asked, and nothing unasked? Map each acceptance criterion to code and test.
   2. Correctness: errors, empty and boundary input, concurrency, retries and duplicates, crash between side effects (`idempotency-durable-operations`), time zones, partial failure, resource release.
   3. Security: authorisation on every path, input validation, injection, secrets, personal data in logs, new dependencies (`supply-chain-security`), untrusted text reaching commands or prompts.
   4. Data: migration is backward compatible and reversible (`database-migration-safety`), queries bounded and indexed.
   5. Contract: ports, paths, env names, errors, file ownership in `engineering-contract`; API compatibility.
   6. Tests: would each fail if the code were wrong? Break the code once locally for the riskiest one, confirm, and restore it.
   7. Operability: logs, metrics, timeouts, rollback.
   8. Reasons: are the architecture, pattern and principle stated with a reason, alternatives and assumptions at the size `software-engineering-architecture-patterns` gives (commit, pull request, decision entry, ADR)? Does the code do what they say, and is each assumption still true? Missing for a significant or hard-to-reverse choice: major. A rationale recorded as the user's approval: blocker.
   9. Reuse: search for an existing class, function, factory, component or dependency that does this. A duplicate, or no sign that anyone looked: finding, with the path of what should be reused or extended.
   10. Design and principles (`software-engineering-principles`): simpler option, duplicated knowledge, mixed responsibilities, wrong-way dependencies, unused abstraction; does an ordinary later change break it? Name the cost, not only the principle.
5. **Prove each finding** with a failing input, a trace through named lines, or a run. Cannot prove it: mark it as a question.

   `[blocker|major|minor|question] file:line - what happens, for which input - evidence - smallest fix`

   Blocker: wrong result, data loss, security hole, failing or weakened check, missing requirement. Style already enforced by a tool is not a finding.
6. **Verdict** (approve what clearly improves code health; perfection is not the bar, a drop in health is a blocker): `approve`, `approve after minors`, `changes required`. State what you ran, what you did not review, and say plainly when you found nothing. Posting comments publicly needs the user's yes.

### Responding to review

1. Read all comments before changing anything. Unclear: state how you read it, act on that reading and say so in the reply.
2. Check each claim in the code. Correct: fix, with a test where behaviour changed. Wrong: answer with evidence. Do not agree to please, and do not implement what you cannot explain.
3. One commit per topic. Re-run verify after the last edit. Reply with the commit and the evidence; the reviewer resolves the thread.

## Verification

Every blocker and major finding is fixed and re-checked by the reviewer, or the user accepted it in writing. The verify command exits 0 on the exact commit to be merged, or the test command stays within the recorded known failures and every other check exits 0: `git rev-parse HEAD` is in the report. Merging itself needs the user's approval.
