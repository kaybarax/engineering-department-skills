---
name: repo-decomposition-assistant
description: "Use when a monolith or tangled repository needs a split plan: shared databases, overlapping APIs, unclear ownership. Produces an evidence-based, phased plan; does not move code."
license: Apache-2.0
metadata:
  department: engineering-foundations
  requires: agent-working-agreement engineering-contract software-engineering-architecture-patterns engineering-docs-adr-runbooks
---

# Repo Decomposition Assistant

## Purpose & When to Use

Audit a tangled codebase and write a phased plan with service boundaries and data owners. Not for splitting a small new project: start with a modular monolith.

## Architecture & Design Pattern Mandate

> **Mandatory companion:** [`software-engineering-architecture-patterns`](../software-engineering-architecture-patterns/SKILL.md). State the pattern and trade-off to the user before writing the plan.

- **Modular monolith first, services second**, **Strangler Fig** for cut-over, **anti-corruption layer** for old schemas, **outbox** instead of cross-service writes. Trade-off: slower than a rewrite, reversible at each step.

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

- **Standalone or monorepo target.** **Brownfield (primary):** read-only audit, then a plan. **Greenfield:** a first service map.

## Handoff Contract

- **Consumes:** repository, schemas, deployment configuration, access logs if available.
- **Produces:** `docs/architecture/decomposition-assessment.md`; entries appended to `docs/service-catalog.yaml`; ADRs.
- **Next:** `engineering-docs-adr-runbooks`, `openapi-asyncapi-contracts`, `database-migration-safety`, `polyrepo-service-orchestration`.

## Prerequisites & Latest-Version Check

Read access. Installs nothing. If proposing a tool such as `dependency-cruiser`, check its current version and configuration format first.

## Inputs to Confirm

1. The pain: deploy speed, scaling, ownership, incidents? Look for an example of each in history and code; not found: say so and state the pain you assume.
2. Constraints: team size, downtime allowed, deadlines. 3. Target topology. 4. Which datastore is authoritative?

## Step-by-Step Procedure

### Greenfield Path

1. List capabilities and the data each owns. Default shape: gateway, one modular API, one worker, one datastore.
2. Write the service map and ownership table; record boundaries as ADRs.

### Brownfield Path

1. Inventory (read-only):
   ```bash
   bash <skill-dir>/scripts/inventory.sh > /tmp/inventory.txt; git status --short
   ```
   With skills installed in the project, the two installed-skills scripts (`repository-hygiene` step 2) keep them out of the result. These are text matches. Open each file you rely on; a claim in the assessment cites `path:line`.
2. Ownership table: every table or collection, its writers, its readers. More than one writing process is a finding.
3. Coupling: imports across apps, shared ORM models, shared secrets, files that change together.
4. Service map: `Service | Owns | Contract | Persistence | First extraction trigger | Evidence`. A service without its own data or a measured reason stays a module.
5. Boundary rules:
   - each service owns its writes, migrations and cache keys
   - shared packages hold transport types and pure utilities only
   - the gateway never reads a domain database
   - requests carry request ID and trace context; events carry `eventId`, `correlationId`, `causationId`, `occurredAt`, `producer`, `schemaVersion`
6. Phases, each with entry condition, exit measurement and undo:
   - **0 Truth:** contract fixtures, one writer per domain, characterisation tests
   - **1 Edge:** one gateway; shared health, error and metrics shape (`engineering-contract`)
   - **2 Modules:** split ownership inside the process; replace direct writes with commands or events
   - **3 Extraction:** one service, shadow reads, reconciliation counts, cut-over flag, then remove the old path
7. List decisions with options, the one chosen, its reason, assumptions and cost; record them as decisions and ADRs. This skill ends with the plan. Asked to carry it out as well: go on with the reversible local phases without waiting. **Stop for a yes** at each step on a shared or production system: routing cut-over, schema or data move (also a verified backup and reconciliation), removal of the old path.

## Owned Files & Environment Contract

`docs/architecture/decomposition-assessment.md`. Catalogue entries are appended to the file `engineering-docs-adr-runbooks` owns. No environment variables.

## Verification & Smoke Tests

```bash
f=docs/architecture/decomposition-assessment.md
node <engineering-docs-adr-runbooks-dir>/scripts/check-doc-links.mjs "$f"
# at least one path:line is cited, and each exists (a missing file, or one shorter than the line, fails)
cited="$(grep -oE '[A-Za-z0-9_./-]+\.[a-z]+:[0-9]+' "$f" | sort -u)"
broken="$(while IFS=: read -r p n; do { [ -f "$p" ] && [ "$(awk 'END{print NR}' "$p")" -ge "$n" ]; } || echo "BROKEN $p:$n"; done <<<"$cited")"
echo "$broken"; [ -n "$cited" ] && [ -z "$broken" ]
changed="$(git status --short -- . ':!docs')" && { echo "$changed"; [ -z "$changed" ]; }   # the audit changed only docs/
```

Each line must exit 0.

## Common Failure Modes & Rollback

- **Distributed monolith:** extraction before fixing shared writes. Finish phase 2 first.
- **Two equal writers:** choose one authority in phase 0.
- **Plan from names, not code:** a finding without `path:line` is an assumption; label it.
- **Rollback:** delete the assessment file and the catalogue entries this skill added.
