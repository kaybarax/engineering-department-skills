---
name: everyday-change-workflow
description: "Use when changing an existing project: add a feature, fix, refactor, upgrade a dependency, change config or CI, or 'just make this small change'. Sizes the work and picks only the needed steps and skills."
license: Apache-2.0
metadata:
  department: engineering-process
  kind: process
  requires: agent-working-agreement engineering-contract software-engineering-architecture-patterns
---

# Everyday Change Workflow

## Purpose & When to Use

The main entry for work on a project that is already running. New project, or adopting this skill set on an existing one: `engineering-department-orchestrator`. Production broken now: `incident-response-postmortem`.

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

1. **Orient** (read only). `AGENTS.md` or `CLAUDE.md`, `engineering-manifest.json` (`manifest.mjs next` if present), `git status --short`, `git log --oneline -10`, the files and tests involved. Uncommitted work that is not yours: leave it, tell the user, and save a copy before the first edit (outside the project):
   ```bash
   node <skill-dir>/scripts/worktree-snapshot.mjs save <scratch>/worktree-before
   ```
2. **Say it back** in one sentence with how it will be proved. State what you assume and why, and proceed. Ask first, once, only if the likely readings lead to materially different products or it is a security, personal-data, money, legal or access question; meanwhile do the safe part (`agent-working-agreement`, Assume or ask).
3. **Size it** by the worst row that applies:

   | Size | When | Steps |
   |---|---|---|
   | **Tiny** | text, comment, config value without logic, one obvious line | 4, 6, 8 |
   | **Small** | one behaviour, few files, no contract, data or security effect | 4-8 |
   | **Medium** | several tasks, new dependency, API addition, user-visible flow | 4-9, short plan (`implementation-planning`), review |
   | **Large** | schema or data change, auth, payments, breaking contract, new service, infrastructure, unclear requirement | spec (`requirements-intake-and-spec`), design with stated reasons and an ADR (`software-engineering-architecture-patterns`), plan, 4-9 |

   Work grows past its size: say so, re-size and go on with the steps of the larger size. Do not finish a Large change under Small rules.
4. **Baseline.** A new local branch if the user allows commits; otherwise the working tree, and say so. Run the recorded `commands.verify` or `bash scripts/verify.sh`; otherwise the project's own build, lint and test. Keep counts and exit codes. Already red: report it and go on, comparing with this state; do not fix it unasked. Only if the user accepts the failing tests for now, record them (`manifest.mjs record known-failures`).
5. **Load only what applies:**

   | Change | Use |
   |---|---|
   | Behaviour | `test-first-development` |
   | Something wrong | `systematic-debugging-workflow` |
   | Table, index, backfill | `database-migration-safety` + the project's database skill |
   | API or event shape | `openapi-asyncapi-contracts`, `contract-testing`; additive first, then migrate callers, then remove |
   | Dependency or runtime upgrade | `supply-chain-security`, `toolchain-version-pinning`; read the changelog, one upgrade per commit, lockfile diff reviewed |
   | Sign-in, roles, tokens | `identity-provider-auth-contract`, `security-hardening-jwt-auth`, `threat-modeling` |
   | Payment, webhook, job, retry, multi-step or long-running operation | `idempotency-durable-operations` |
   | Env variable or secret | `env-secrets-management` |
   | New port, service or health path | `engineering-contract`, then `manifest.mjs record service` |
   | A check or CI rule | add `scripts/verify.d/NN-<name>.sh`; `github-actions-ci-cd` only if the workflow itself changes |
   | User interface | `accessibility-testing`, `playwright-web-e2e`, `internationalization` if text changes |
   | Refactor | `software-engineering-principles`; characterisation tests first, no behaviour change, separate commit |
   | Slow | measure, change one thing, measure again (`load-performance-testing`) |
   | Deploy, release, DNS | the project's deployment skill, `release-versioning-publishing`, `dns-domain-cutover` |
   | Delete a feature | find every caller, flag, job, data and document; remove use before definition; data deletion is its own approval |
   | Several agents | `multi-agent-coordination` |

   Anything else: the routing table in `engineering-department-orchestrator`. A named skill is not installed: say which, and give the install command once (`install-skills.sh --target <project> --skill <name>` from the skills repository; as a plugin, the pack that contains it). Then do the work under `agent-working-agreement`, look the practice up in current documentation, and report that the skill was not followed. A missing skill alone is no reason to do nothing; steps that need a yes still need it. Never pretend to follow it.
6. **Look for reuse, then change the smallest thing** that meets the criterion: search for an existing function, class, factory or component first, reuse or extend it, and say what you found. In the project's own style, applying `software-engineering-principles`. Name the pattern and principle you follow and why with the `Why this path:` line of working rule 8, while working, in the final reply and in the commit message. No drive-by edits; list other problems for later. Commit per step if the user allows commits. A file that already held the user's edits: stage only your own hunks, check both diffs, then commit without `-a`. If it refuses, the hunks cannot be separated: leave that file uncommitted, commit nothing that depends on it, and say so.
   ```bash
   node <skill-dir>/scripts/worktree-snapshot.mjs stage <scratch>/worktree-before <file>
   git diff --cached -- <file>   # yours only
   git diff -- <file>            # the user's, still uncommitted
   ```
7. **Design test:** would an ordinary later change (a new CI rule, a renamed path, a swapped provider) break this? If yes, change the design now.
8. **Verify** with `completion-verification`: same commands as the baseline, compared; `worktree-snapshot.mjs check <scratch>/worktree-before` (1: something of the user's is lost, stop and tell them; 3: a person looks). Update what the change made untrue: docs, `.env.example`, manifest, runbook, changelog.
9. **Review** with `code-review-workflow`, then reply in this form and ask before push, merge or deploy. The second line is never left out:

   ```text
   Changed: <what>
   Why this path: <architecture or pattern> + <principle>, because <reason>; reuses <what>; assumes <what>
   Verified: <command, exit code, count>
   Not verified: <what, or nothing>
   ```

**Stop and ask** before everything in working rule 3 and `agent-working-agreement` Approval, and at every stop a skill names. Here that includes: data or schema changes on shared systems, new paid services, new dependencies with install scripts or unusual licences, breaking a published contract, smart contract upgradeability, security settings, DNS, publishing, value transfer, deleting anything you did not create, force-push. Every other choice: state it with its reason, record it, continue.

## Verification

Baseline and final results side by side (same commands, exit codes, test counts), the criterion from step 2 shown to hold, and `git diff --stat <base>` containing only files this change explains. A Tiny change still runs the check that covers the file.
