---
name: engineering-docs-adr-runbooks
description: "Use when writing or repairing engineering docs: architecture decision records (ADR/MADR), runbooks, service catalogue, Mermaid diagrams, stale documentation or broken links."
license: Apache-2.0
metadata:
  department: engineering-foundations
  requires: agent-working-agreement engineering-contract software-engineering-architecture-patterns
  last-verified: "2026-11-29"
---

# Engineering Docs, ADRs & Runbooks

## Purpose & When to Use

Decision records, runbooks people can trust under pressure, a service catalogue and diagrams, all versioned with the code.

## Architecture & Design Pattern Mandate

> **Mandatory companion:** [`software-engineering-architecture-patterns`](../software-engineering-architecture-patterns/SKILL.md). State the pattern and trade-off to the user before editing.

- **Docs as code**, **MADR 4** decision records, **C4** levels in Mermaid. Trade-off: documents need owners or they rot.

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

- **Standalone:** `docs/`. **Monorepo:** root `docs/` plus `apps/<service>/docs/runbooks/`.
- **Greenfield:** templates plus what is already true. **Brownfield:** correct drift, keep ADR numbers.

## Handoff Contract

- **Consumes:** `engineering-manifest.json`, code, configuration, real command output.
- **Produces:** `docs/adr/NNNN-<slug>.md`, `docs/runbooks/*.md`, `docs/service-catalog.yaml`, `docs/architecture/system-overview.md`, `scripts/check-doc-links.mjs`, `scripts/verify.d/50-docs.sh`.
- **Next:** `incident-response-postmortem`, `repo-decomposition-assistant`, `prometheus-metrics-alerting`.

## Prerequisites & Latest-Version Check

Templates follow MADR 4 (`adr/madr`, `template/adr-template.md`): the field is `decision-makers`; older files say `deciders`. Node is needed for the link check only.

## Inputs to Confirm

1. Which decisions were really made, and by whom? Take them from the manifest, commits and code; unknown stays unknown. Never invent a reason or an alternative that nobody considered.
2. Which runbooks matter now? 3. Where may commands be rehearsed (local, staging)?

## Step-by-Step Procedure

### Greenfield Path

1. Copy [adr-template.md](assets/adr-template.md) to `docs/adr/0000-template.md`, [runbook-template.md](assets/runbook-template.md) to `docs/runbooks/_template.md`, [service-catalog.yaml](assets/service-catalog.yaml) to `docs/`, [check-doc-links.mjs](scripts/check-doc-links.mjs) to `scripts/`, [verify.d/50-docs.sh](assets/verify.d/50-docs.sh) to `scripts/verify.d/`.
2. ADRs: one decision each, with reason, alternatives, assumptions and undo. The work follows it: `accepted`, and `decision-makers` names who really decided. Decided by an agent: `decision-makers: [agent]`, no waiting; add a person only after their own words, quoted under *Confirmation*. Only what needs an approval (`agent-working-agreement`) stays `proposed` until it is given.
3. Catalogue: copy values from the manifest; unknown is `null`.
4. **Runbook rule: document only commands verified in this repository.** Each command cites its source file and is either rehearsed (date, environment) or marked **NOT VERIFIED**. No generic steps such as "roll back to the previous tag" unless that script exists here; if it does not, write "no rollback procedure exists" and report the gap.
5. Rehearse read-only steps now. **Stop for a yes** before rehearsing anything that changes data, traffic or access, and never in production.
6. Diagrams: quote Mermaid labels that contain punctuation. Draw only components found in code or configuration.
7. Link the documents from `README.md`.

### Brownfield Path

1. Discover drift:
   ```bash
   git ls-files '*.md' | xargs -n1 -I{} git log -1 --format='%as {}' -- {} | sort | head -30
   node <skill-dir>/scripts/check-doc-links.mjs docs README.md
   git grep -nE ':[0-9]{4,5}|/health[a-z/]*' -- '*.md'     # compare with code and the manifest
   git grep -nhoE '(scripts/[A-Za-z0-9_./-]+|(npm|pnpm|yarn|bun) run [a-z:_-]+)' -- '*.md' | sort -u   # each must exist
   ```
2. Show the list of wrong statements before editing.
3. Never renumber or rewrite an accepted ADR. Supersede it with a new one and set `superseded by ADR-NNNN`.
4. Backfilled ADRs say so and cite commits or people.

## Owned Files & Environment Contract

`docs/adr/`, `docs/runbooks/`, `docs/architecture/system-overview.md`, `docs/service-catalog.yaml` (other skills append), the two scripts. No secrets, tokens, private addresses or personal phone numbers in documents.

## Verification & Smoke Tests

```bash
node scripts/check-doc-links.mjs docs README.md
node -e 'const f=process.argv.slice(1).filter(p=>!/superseded|accepted|proposed|rejected|deprecated/.test(require("fs").readFileSync(p,"utf8").match(/^status:.*$/m)?.[0]??""));if(f.length){console.error("no valid status:",f);process.exit(1)}' docs/adr/[0-9]*.md
# every runbook command block is followed by a Verified or NOT VERIFIED line
( bad=0; for f in docs/runbooks/[!_]*.md; do [ "$(grep -c '```bash' "$f")" -le "$(grep -cE 'Verified: [0-9]{4}|NOT VERIFIED' "$f")" ] || { echo "FAIL unmarked commands: $f"; bad=1; }; done; exit "$bad" )
npx --yes @mermaid-js/mermaid-cli@12.2.0 -i docs/architecture/system-overview.md -o /tmp/overview.md
```

## Common Failure Modes & Rollback

- **Confident, wrong runbook:** commands were written from memory. Mark them NOT VERIFIED or remove them.
- **Docs drift:** update the catalogue and runbooks in the same change as a port, contract or datastore.
- **Rollback:** restore only the documents this skill changed; delete only those it created.
