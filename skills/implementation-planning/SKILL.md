---
name: implementation-planning
description: "Use when a spec or multi-step change is ready and needs a plan, task breakdown, estimate of order or 'what do we do first': produces small ordered tasks with files, tests, verification and undo."
license: Apache-2.0
metadata:
  department: engineering-process
  kind: process
  requires: agent-working-agreement engineering-contract software-engineering-architecture-patterns
---

# Implementation Planning

## Purpose & When to Use

Turn a spec or change into tasks another agent could execute without asking what you meant. Use when work needs more than one commit, more than one session, or more than one agent. A single small change needs no plan file.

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

1. **Preconditions.** Spec and architecture recorded, with reasons and assumptions. Missing either: do that first with `requirements-intake-and-spec` or `software-engineering-architecture-patterns`.
2. **Read the code you will change.** Name real files and functions, and what each task reuses or extends instead of building again. For an existing project run the baseline (install, build, lint, tests) and write counts and exit codes in the plan header.
3. **Find the unknowns first.** Anything that could invalidate the plan (an API limit, a library that may not do it) becomes an early task whose only output is an answer with its source. Assumptions the plan rests on are listed in its header, each with the tasks that change if it is wrong.
4. **First task is the walking slice** on a new project: one real user action through every layer, with a test and CI. Breadth depends on it.
5. **Write tasks** from [plan-template.md](assets/plan-template.md) into `docs/plans/<name>.md`:
   - Units split by reason to change, nothing built for an unstated need (`software-engineering-principles`).
   - One outcome, reviewable in one sitting, leaves the project passing its checks.
   - `Covers` requirement IDs. Every `must` and `should` is covered.
   - `Files`: exact files, or folders ending in `/`.
   - `Test first`: the test and the behaviour it proves. `none: <reason>` only for work with no behaviour.
   - `Verify`: a command that can fail, with a project script that exists or that an earlier task creates.
   - `Undo`: how to take this step back. For data, see `database-migration-safety`.
6. **Order** by risk and dependency, in small batches that can each land and be undone (`software-engineering-principles`, Change flow). Two tasks that share a file must depend on one another; otherwise they may run in parallel (`multi-agent-coordination`).
7. **Mark approval stops** in the task title as `[APPROVAL]`: migrations and data changes on shared systems, deploys, cost, public content, deletions, weaker security. Nothing else waits: design choices are stated and recorded in the task that makes them.
8. **Check, show the plan, and start at once.** Order tasks so that work without an approval stop is not held up by one. Update `Status` as tasks finish, never in advance. If the plan proves wrong, change the plan and say why before changing code.

Record it: `manifest.mjs record stage plan --document docs/plans/<name>.md --summary "<task count>" --status passed`.

## Verification

```bash
node <skill-dir>/scripts/check-plan.mjs docs/plans/<name>.md docs/spec.md
```

Exit 1 on missing fields, uncovered requirements, dependency cycles, unordered tasks sharing a file, placeholders, or verify commands that cannot fail. Omit the spec argument for changes without one. Next: `test-first-development`.
