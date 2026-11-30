---
name: threat-modeling
description: "Use when designing or changing something security-sensitive (auth, payments, uploads, webhooks, multi-tenancy, AI agents) and you need a threat model, abuse cases or security requirements."
license: Apache-2.0
metadata:
  department: observability-security
  requires: agent-working-agreement engineering-contract software-engineering-architecture-patterns
  last-verified: "2026-11-29"
---

# Threat Modelling

## Purpose & When to Use

Find what can go wrong before building, and tie every mitigation to a test or file. Run it for a new trust boundary, a new kind of data, a new integration, or after an incident. It is a design activity: attacking a running system is `dynamic-security-testing`.

## Architecture & Design Pattern Mandate

> **Mandatory Companion:** Read [`software-engineering-architecture-patterns`](../software-engineering-architecture-patterns/SKILL.md). State to the user which patterns you apply and why, with trade-offs.

- **STRIDE per trust boundary**, recorded as data so a script can check it. Trade-off: the checker proves completeness of the record, not quality of the thinking.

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

- **Standalone:** one `docs/security/threat-model.yaml` per service. **Monorepo:** one per service plus one for the whole. Greenfield and brownfield paths below.

## Handoff Contract

- **Consumes:** spec from `requirements-intake-and-spec`, architecture notes, the manifest.
- **Produces:** `docs/security/threat-model.yaml`, security requirements for the plan, `scripts/verify.d/45-threat-model.sh`.
- **Next Recommended Skills:** `test-first-development`, `security-hardening-jwt-auth`, `audit-logging-rbac-service`, `dynamic-security-testing`.

## Prerequisites & Latest-Version Check

`yq` v4, `jq`. Check the current OWASP Top 10, API Security Top 10 and, for AI features, the LLM list for the component type.

## Inputs to Confirm

1. Scope, and what is out of scope. 2. Worst outcomes for the business, in the user's words; not given: take them from the spec and the data handled, marked as assumed. 3. Who may accept a risk: a named person, never the agent.

## Step-by-Step Procedure

### Greenfield Path

1. **Draw the flow** (Mermaid in the same folder): actors, processes, stores, external systems. Mark every boundary where trust or privilege changes: internet to edge, service to database, tenant to tenant, CI to production, model output to tool call.
2. **List assets** with impact, including secrets, signing keys, money movement and the build pipeline.
3. **Per boundary, ask STRIDE** and write concrete scenarios: who, through what, to gain what. "SQL injection" is not a scenario; "a tenant edits `orgId` in the export request and downloads another tenant's file" is.
4. **Always consider:** object-level authorization, tenant crossing, replay and double submit, SSRF from URLs users supply, file parsing, webhook forgery, rate and cost exhaustion, log and error leakage, insider and support access, dependency compromise, and for AI: prompt injection through any content the model reads, and the authority of each tool.
5. **Rate** likelihood and impact (low/medium/high) with a reason. Do not compute false precision.
6. **Respond:** mitigate, accept, transfer or avoid. Prefer removing the capability. A mitigation is a control with an owner and later an `evidence` path (a test, a policy file); "we validate input" is not one.
7. **Copy** [threat-model.yaml](assets/threat-model.yaml) and [check-threat-model.sh](scripts/check-threat-model.sh) (to `scripts/`); `scripts/verify.d/45-threat-model.sh` runs `bash scripts/check-threat-model.sh`.
8. **Turn each open mitigation into a task** with an abuse-case test written first: the attack must fail, and must be shown to succeed without the control.

> **STOP - ask first:** accepting any risk (`accepted_by` and `reason` come from the user), publishing the model outside the team, shipping with an open high/high threat. Choosing a mitigation is not on this list: state the control, why it fits and what it assumes, and go on.

### Brownfield Path

1. Build the flow from evidence, not from documents:
   ```bash
   git grep -nE '\.(get|post|put|patch|delete)\(|@(Get|Post|Put|Patch|Delete)\(|@(app|router)\.' -- 'src/**'
   git grep -nE 'fetch\(|axios|requests\.|http\.(Get|Post)|exec\(|spawn\(|eval\(' -- 'src/**'
   git ls-files .github infra | head -50; docker compose config --services
   ```
2. Record existing controls only with evidence that you opened and read. Unknown is `open`.
3. Give the user the top five by risk first.

## Owned Files & Environment Contract

- **Owns:** `docs/security/threat-model.yaml`, diagrams beside it, `scripts/check-threat-model.sh`, `scripts/verify.d/45-threat-model.sh`. **Environment:** optional `THREAT_MODEL_MAX_AGE_DAYS` (180). No secrets or live vulnerability details in a public repository.

## Verification & Smoke Tests

```bash
bash scripts/check-threat-model.sh     # unknown references, missing owner/mitigation/evidence, stale review, open high/high
# each evidence test really runs: list the files, then run them
yq -r '.threats[] | select(.status == "done") | .evidence' docs/security/threat-model.yaml | sort -u
```

Show it failing once: blank an `owner`, expect exit 1, restore. Then ask for an independent read: give a reviewer the design without your threats and compare.

## Common Failure Modes & Rollback

- **Generic list nobody acts on:** delete entries without a scenario for this system.
- **Evidence path exists but does not test the attack:** break the control and see the test fail.
- **Model drifts:** update it in the change that adds a boundary.
- **Rollback:** documents only; revert the owned files.
