---
name: engineering-department-orchestrator
description: "Use when starting a whole new project or product, taking over or modernizing an existing codebase, or unsure which engineering skill applies: runs gated stages from requirements to release and routes to the right skills."
license: Apache-2.0
metadata:
  department: engineering-foundations
  requires: agent-working-agreement engineering-contract software-engineering-architecture-patterns requirements-intake-and-spec implementation-planning test-first-development completion-verification everyday-change-workflow
---

# Engineering Department Orchestrator

## Purpose & When to Use

Runs a project through gated stages and picks skills from [references/routing.md](references/routing.md). Use for a new project, for adopting these skills on an existing one, or to resume either. Ordinary work on a project already set up goes to `everyday-change-workflow`. One known need: use that skill directly.

It owns the order and the gates, not the technical content. Every skill stays usable alone.

## Architecture & Design Pattern Mandate

Apply [`software-engineering-architecture-patterns`](../software-engineering-architecture-patterns/SKILL.md) at its decision sizes. This skill itself is a **process manager** over a persisted state (the manifest): alternatives were a fixed script (cannot resume or skip) and free choice by the agent (no gates). Adding or removing a skill changes one row in the routing table.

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

- **Lifecycle:** `greenfield` (nothing worth keeping) or `brownfield` (code, data or users exist). Unsure: brownfield.
- **Topology:** `standalone` (default), `polyrepo` (several standalone services run together), `monorepo` (requested or already present).
- **Cloud:** chosen from requirements and budget in the architecture stage; nothing is provider-specific before that.

## Handoff Contract

- **Consumes:** the user's goal; an existing project or empty folder; `engineering-manifest.json` if present.
- **Produces:** spec, decisions with reasons and assumptions, plan, manifest with stage status and evidence, a working product.
- **Next Recommended Skills:** whatever `next` and the routing table name; afterwards `everyday-change-workflow`.

## Prerequisites & Latest-Version Check

Node 18 or newer for the manifest tool (`node --version`), Git. Each specialist skill checks its own versions. Commands below use this function (a function also works in zsh, a variable with two words does not):

```bash
manifest() { node "<engineering-contract>/scripts/manifest.mjs" "$@"; }
```

A named skill is not installed: say which, and give the install command once (`install-skills.sh --target <project> --skill <name>` from the skills repository; as a plugin, the pack that contains it). Then do the work under `agent-working-agreement`, look the practice up in current documentation, and report that the skill was not followed. A missing skill alone is no reason to do nothing; steps that need a yes still need it. Never pretend to follow it. Before `walking-slice` and before `increments`, list every routed skill that is missing, with one install command for all of them.

## Inputs to Confirm

Only what decides the path: goal, new or existing, where the code lives, who approves (record the name in the discovery report or spec), whether you may commit. Not stated: assume brownfield, this folder, the person you talk to as approver, and **no commits** (keep the work in the tree and save a snapshot); say so and go on. Commits allowed: a new local branch. All product questions belong to `requirements-intake-and-spec`; do not ask them twice.

## Step-by-Step Procedure

**First, always:** `manifest next`. A manifest exists: resume at the stage it names, after re-running that stage's last evidence command. Trust the result, not the recorded status. No manifest: choose a path.

**The gate, after every stage.** A stage is finished only when
1. its exit condition holds and its evidence was captured: `manifest record stage <id> --run "<command>" --summary "<result>" --status passed` (or `--document <file>` for documents);
2. your reason is recorded where the stage needs one (`--rationale "<choice and why>" --assumptions "a;b"`): architecture, pattern and principle followed, alternatives rejected. **Do not wait for a yes on design or scope: state, record, continue.**
3. an approval is recorded where the stage requires one (kind `release` or `other`, a release-like id, or a stage the user asked to approve: set `--approval-required true` as soon as they ask), in the user's own words (`--approved-by`, `--approval`, plus `--decision approved` or `rejected`), naming the stage or document. A rationale never replaces it. Never record an approval the user did not give, or reuse one given for something else;
4. you reported: done, evidence, choices with reasons and assumptions, not verified, next stage, cost or risk ahead.

`record` refuses otherwise. Do not edit the manifest by hand to get past it. Red stays red: fix the cause, or set `--status blocked --reason`, report it and go on with another stage that can start. Skipping a stage drops a check or requested work, so it needs the user's words and a reason. While one stage waits for an approval, do the work that does not depend on it.

### Greenfield Path

`manifest init --project <name> --lifecycle greenfield --topology <t>` creates these stages.

| Stage | Do | Exit condition |
|---|---|---|
| `requirements` | `requirements-intake-and-spec`: users, data, auth, non-functional targets, budget, scope | `check-spec.mjs` exits 0; rationale and assumptions recorded |
| `architecture` | `software-engineering-architecture-patterns`, `threat-modeling`; decisions for data, auth, deploy unit, stack, cloud with monthly cost; ADRs | each `must` is served by a decision; reuse looked for; rationale and assumptions recorded. Creating the paid resources needs a yes, choosing them does not |
| `plan` | `implementation-planning`; list the skills chosen from the routing table and those left out, with reasons | `check-plan.mjs` exits 0 |
| `walking-slice` | the thinnest real path: one user action through client, API and data, deployed locally or to a preview | below |
| `breadth` | one stage per capability | every capability stage passed |
| `hardening` | security, accessibility, backup with a restore drill, load against the targets, alerts with runbooks | each quality target in the spec has a measured result |
| `release` | deployment skill, `release-versioning-publishing`, `dns-domain-cutover` if needed | **user approves target and cost**; running digest equals the verified one; smoke test; rollback tried |

**No code before `architecture` passed. No second capability before `walking-slice` passed.**

**Walking slice, in this order:**
1. `repository-hygiene`, `toolchain-version-pinning`; topology skill only if not standalone.
2. `scripts/verify.sh` from `engineering-contract` with one check in `scripts/verify.d/`, and `github-actions-ci-cd` running it. Prove the gate: make it fail once, locally and in CI, then fix.
3. Formatting, lint, types and unit runner for the languages used.
4. One failing end-to-end test for the first `must` (`test-first-development`).
5. The smallest service, data model with its first migration, real sign-in if the requirement needs it, and client, until that test passes. Health paths, env contract, container (`deployable-service-contract`), local stack (`docker-compose-local-stack`).
6. Exit: a fresh clone passes `bash scripts/verify.sh`; the end-to-end test passes; CI is green on that commit (`gh run view <id> --exit-status`, if a remote exists and pushing was approved; otherwise report CI as not verified). Show it to the user with the assumptions it rests on, and go on to breadth; a correction changes the spec first.

**Breadth:** for each capability
```bash
manifest record stage <capability> --title "<title>" --depends-on walking-slice --required-by breadth --kind build --skills <a,b> --owner <who> --files <paths>
```
then plan tasks, build test-first (applying `software-engineering-principles`), verify, review (`code-review-workflow`), record. Order by risk and user value. Each capability leaves the whole verify green.

### Brownfield Path

`manifest init --project <name> --lifecycle brownfield` **after** discovery: discovery writes nothing to the project.

| Stage | Do | Exit condition |
|---|---|---|
| `discovery` | `bash <skill-dir>/scripts/discover.sh <project> > <scratch>/discovery.md`, then the manual reads and report format in [references/brownfield-discovery.md](references/brownfield-discovery.md) | report complete, unknowns listed; stored in `docs/discovery/` (a public repository: ask first, it lists weaknesses) |
| `baseline` | run the project's own install, build, lint, test; record command, exit code, counts, time, existing failures; save the user's uncommitted work (`worktree-snapshot.mjs save`, `everyday-change-workflow`; before installing skills, or commit them first, so they do not count as user work); note production state read-only | baseline file exists; failures are named, not fixed; tests the user lets fail for now are in `manifest record known-failures` (needs TAP or JUnit output; Jest: add a JUnit reporter as a command-line option, not to the config) |
| `adoption-plan` | gaps ranked by risk reduced per effort; PR-sized increments; what will not be touched | list and order stated with reasons and assumptions, recorded as the rationale |
| `increments` | one stage per increment, `--kind build --depends-on adoption-plan --required-by increments`; an increment that changes a shared system is `--kind release` | baseline re-run and compared each time |
| `final-check` | full comparison with the baseline, documents and manifest true | `completion-verification` passes |

Record existing ports, paths, env names and runners as they are. The manifest describes the project; the project is not changed to match defaults.

**No change is risk-free.** Usual order, each with its effect stated before it starts:
1. Read-only or documentation: manifest, catalogue, ADRs of decisions already made.
2. Safety net: backup verified by a restore, characterisation tests for the parts to be changed, secret scan report.
3. CI running existing checks as they are; new checks report first; making one block other people's merges or commits needs a yes. Hooks block commits, lint adoption surfaces a backlog, tracing changes start-up: each is its own increment.
4. Critical fixes found. Security fixes move to the front.
5. Additive capabilities. 6. Strangler changes with comparison and a removal date.

### Several Agents

Only from `breadth` or `increments` on, with `multi-agent-coordination`. Requirements, architecture, plan and walking slice have one owner.

| Can run at once, after contracts are merged | Must be one after another |
|---|---|
| separate services; web, mobile and admin clients; independent capabilities; documentation; observability dashboards; contract workspaces | migrations on one database; lockfile and root manifest; CI and `scripts/verify.d` numbering; `.env.example`; auth contract; edge; release |

Each stage records `--owner` and `--files`; `check-lanes.mjs` enforces them. The integrator alone writes the manifest.

## Owned Files & Environment Contract

None in the project except `docs/discovery/` on brownfield. The manifest belongs to `engineering-contract`, specs and plans to their skills. No environment variables.

## Verification & Smoke Tests

```bash
manifest validate engineering-manifest.json   # invalid state or false "passed": exit 1
manifest next                                 # must print COMPLETE at the end
bash scripts/verify.sh
```

Before saying a stage or the project is complete, use `completion-verification`.

## Common Failure Modes & Rollback

- **Scaffolding before the architecture stage:** say so, finish the stage, then keep or redo your own files as the decision says. Files of the user are never removed.
- **Scope grows:** asked for by the user: change the spec, state why, re-plan. Your own idea: list it for later, do not absorb it.
- **Waiting for a yes nobody owes:** a design choice is stated and recorded, not asked. Check the exception list in `agent-working-agreement`.
- **Lost session:** `manifest next`, `git status`, plan `Status` lines; re-run the last evidence. Disagreement: the repository is right, correct the manifest through `record`.
- **Stale or wrong manifest:** `validate`, then `discover.sh`, then correct entries. Restore an older copy only with `git show <commit>:engineering-manifest.json` after showing the difference.
- **Failed stage:** revert that stage's own commits or files (`files` on the stage), reopen it with `--status in-progress`. Data: follow `database-migration-safety`; state what cannot be undone.
