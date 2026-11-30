---
name: requirements-intake-and-spec
description: "Use when an idea or feature is vague, or someone says 'build me', 'I want an app', 'gather requirements' or 'write a spec': asks the blocking questions, states assumptions for the rest and writes a testable specification before design."
license: Apache-2.0
metadata:
  department: engineering-process
  kind: process
  requires: agent-working-agreement engineering-contract software-engineering-architecture-patterns
---

# Requirements Intake and Specification

## Purpose & When to Use

Turn a request into `docs/spec.md`: numbered requirements, each with testable acceptance criteria, and every assumption stated with its reason. Use before architecture on a new project, and for any feature whose result cannot be stated in one testable sentence. Not for bug fixes or small clear changes (`everyday-change-workflow`).

**Spec before code, without waiting for a yes.** Write it, check it, state what you assumed and why, record it, continue. Only a blocking question (step 2) holds back the part it decides. A user who asked to approve the spec gets to: set `--approval-required true` on the stage.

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

1. **Read first.** Existing docs, manifest, code and earlier decisions. Do not ask what they already answer; state what you found.
2. **Cover all seven topics.** A gap is **blocking** when the likely answers lead to materially different products, or it is a security, personal-data, money or legal question (including who may sign in and do what). Ask the blocking ones once, in one message, at most five, most consequential first, each with a recommended answer and its reason. Meanwhile do what holds under every answer: read, baseline, the other requirements, questions about the platform answered from documentation. Every other gap becomes an assumption (step 3).

   | Topic | Must be known |
   |---|---|
   | Purpose | whose problem; the number that shows it is solved |
   | Users | kinds, how many, what each does, administrators, other systems |
   | Data | kinds, personal or regulated, location, retention, deletion, existing data to migrate |
   | Access | sign-in, roles, who may see or do what, tenant separation |
   | Quality targets | load, response time, availability, acceptable data loss and downtime, accessibility, languages, devices |
   | Budget and constraints | monthly cost, deadline, required or forbidden technology, laws, who will operate it |
   | Out of scope | what a reader would expect and will not get |

3. **Assume, with the reason** under *Assumptions*: "Assumed X, because Y. If wrong: Z changes." Choose the default that is safest and cheapest to reverse; "I don't know" from the user gets one too. Never fill a gap silently. **Security, personal-data, money and legal questions get an answer, not an assumption.** Blocking questions without an answer keep open only what they hold back: move those requirements with their question to a spec and stage of their own, so that this one can pass and the rest goes on.
4. **Write** the spec from [spec-template.md](assets/spec-template.md). Each requirement: `### R-001 Title`, a priority (`must`, `should`, `later`), criteria in *Given, when, then* form. Every `must` has at least one failure or misuse criterion.
5. **Challenge it once** yourself: contradictions, requirements that need one another, criteria nobody could check, a `must` that could be `later`. List what you changed.
6. **Check**, then **show and continue:** the requirement list, the assumptions, what is out of scope, the first user action for the walking slice. Say that you go on now and that a correction is welcome at any time.
7. **Record** your reason and assumptions:
   ```bash
   node <engineering-contract>/scripts/manifest.mjs record stage requirements --document docs/spec.md \
     --summary "<requirement count and scope>" --rationale "<why this scope and priority>" --assumptions "<a>;<b>" --status passed
   ```
   No manifest stage for this feature: add one with `--title`, `--evidence-required document --rationale-required true`. The user did approve: record that too, with their own words (`--approved-by`, `--approval`, `--decision approved`). Never write an approval the user did not give.

**Changes later:** never reuse or renumber an ID. Change the spec first, state why and which tasks and tests are affected, record again. A correction from the user replaces the assumption it corrects.

## Verification

```bash
node <skill-dir>/scripts/check-spec.mjs docs/spec.md   # exit 1 on gaps, placeholders, vague criteria, open (blocking) questions
```

The script checks form, not truth. Content is proved only by the user's own words; what they did not say is listed as assumed. Next: `software-engineering-architecture-patterns`, then `implementation-planning`.
