---
name: requirements-intake-and-spec
description: "Use when an idea or feature is vague, or someone says 'build me', 'I want an app', 'gather requirements' or 'write a spec': asks the missing questions and produces a testable, approved specification before design."
license: Apache-2.0
metadata:
  department: engineering-process
  kind: process
  requires: agent-working-agreement engineering-contract software-engineering-architecture-patterns
---

# Requirements Intake and Specification

## Purpose & When to Use

Turn a request into `docs/spec.md`: numbered requirements, each with testable acceptance criteria, approved by the user. Use before architecture on a new project, and for any feature whose result cannot be stated in one testable sentence. Not for bug fixes or small clear changes (`everyday-change-workflow`).

**Hard stop: no architecture, dependency, scaffold or code until the user approves the spec.**

<!-- working-rules:start -->
## Working Rules

These apply to every step below. Full version: `agent-working-agreement`.

1. **Look it up.** Take versions, flags, API names, config keys and addresses from current official docs or the installed tool's `--help`, never from memory. Cannot confirm it? Say so.
2. **Read before writing.** Detect the package manager, conventions and existing files first. Never overwrite an existing file without showing the diff.
3. **Stop for a yes** before anything destructive, costly, public, or aimed at a shared or production system. Show the exact command and target first.
4. **Prove it.** Report the command, its exit code and the relevant output. "No tests found" is a failure.
5. **When a check fails, fix the cause or stop and report.** Never skip, delete, weaken or quarantine a test, lower a threshold, or bypass a hook to get a pass.
6. **Undo only your own changes.** Never use `git checkout -- .`, `git reset --hard` or `git clean` as rollback.
7. **Use the shared contract** in `engineering-contract` for ports, health paths, env names, auth, errors and file ownership. Read `engineering-manifest.json` first if present and record what you did in it.
8. **Choose deliberately and say why.** Before designing or changing code, consult `software-engineering-architecture-patterns` (architectures and design patterns) and `software-engineering-principles`. State which architecture, pattern and principle you follow and the reason, at the size the first skill gives. Order: correct and safe, then the simplest thing that meets the requirement (KISS, YAGNI), then SOLID and DRY where a concrete cost justifies them.
<!-- working-rules:end -->

## Procedure

1. **Read first.** Existing docs, manifest, code and earlier decisions. Do not ask what they already answer; state what you found.
2. **Ask** for what is missing, at most five questions per message, most consequential first. Offer a recommended answer with its reason. Cover all seven:

   | Topic | Must be known |
   |---|---|
   | Purpose | whose problem; the number that shows it is solved |
   | Users | kinds, how many, what each does, administrators, other systems |
   | Data | kinds, personal or regulated, location, retention, deletion, existing data to migrate |
   | Access | sign-in, roles, who may see or do what, tenant separation |
   | Quality targets | load, response time, availability, acceptable data loss and downtime, accessibility, languages, devices |
   | Budget and constraints | monthly cost, deadline, required or forbidden technology, laws, who will operate it |
   | Out of scope | what a reader would expect and will not get |

3. **Unanswered?** "I don't know" becomes a proposed default under *Assumptions*, shown to the user with its consequence. Never fill a gap silently. Security, personal-data, money and legal questions get an answer, not an assumption.
4. **Write** the spec from [spec-template.md](assets/spec-template.md). Each requirement: `### R-001 Title`, a priority (`must`, `should`, `later`), criteria in *Given, when, then* form. Every `must` has at least one failure or misuse criterion.
5. **Challenge it once** yourself: contradictions, requirements that need one another, criteria nobody could check, a `must` that could be `later`. List what you changed.
6. **Check**, then **ask for approval** naming: the requirement list, the assumptions, what is out of scope, and the first user action for the walking slice. Silence, "looks interesting" or a new question is not approval.
7. **Record** the approval with the user's own words:
   ```bash
   node <engineering-contract>/scripts/manifest.mjs record stage requirements --document docs/spec.md \
     --summary "<requirement count and scope>" --approved-by "<name>" --approval "<their words>" --decision approved --status passed
   ```
   No manifest stage for this feature: add one with `--title`, `--evidence-required document --approval-required true`.

**Changes later:** never reuse or renumber an ID. Change the spec first, state which tasks and tests are affected, get approval, record again.

## Verification

```bash
node <skill-dir>/scripts/check-spec.mjs docs/spec.md   # exit 1 on gaps, placeholders, vague criteria, open questions
```

The script checks form, not truth. Approval by the user is the only proof of content. Next: `software-engineering-architecture-patterns`, then `implementation-planning`.
