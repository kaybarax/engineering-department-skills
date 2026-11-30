---
name: dynamic-security-testing
description: "Use when scanning a running web app or API for vulnerabilities with OWASP ZAP, fuzzing an OpenAPI service, checking authorization between users, or preparing for a penetration test."
license: Apache-2.0
metadata:
  department: observability-security
  requires: agent-working-agreement engineering-contract software-engineering-architecture-patterns
  last-verified: "2026-11-29"
---

# Dynamic Security Testing

## Purpose & When to Use

Test a running instance you own for exploitable problems: passive scan, API fuzzing, and authorization tests between two users. Static analysis is in `security-hardening-jwt-auth`, dependencies in `supply-chain-security`. It does not replace a professional penetration test.

## Architecture & Design Pattern Mandate

Consult [software-engineering-architecture-patterns](../software-engineering-architecture-patterns/SKILL.md) and [software-engineering-principles](../software-engineering-principles/SKILL.md) before designing or changing anything, and reuse existing code, modules or configuration before writing new: first existing end-to-end seeds and test environments.

**Usually fits here:**

- **Disposable target:** scan an ephemeral local or CI instance with seed data. Trade-off: edge and CDN behaviour needs a separate passive check in staging.
- **Allowlist guard:** the script refuses hosts that are not named.
- **Regression test first:** each confirmed finding becomes a failing test.

**Usually wrong here:**

- Active scans of shared environments (they change data); a scanner as the only authorization test (it does not know your rules).

**Explain as you go:** state the choice and reason at the size `software-engineering-architecture-patterns` gives (a rejected alternative from Significant up), in the reply or where the work is recorded, then continue. No approval stop for a design choice; working rule 3 still requires a yes first for: everything under STOP.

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

- **Standalone** or **monorepo:** one scan job per public entry point. Greenfield and brownfield paths below.

## Handoff Contract

- **Consumes:** running service, OpenAPI document, two seeded users in different tenants, `docs/security/threat-model.yaml`.
- **Produces:** `scripts/dast-baseline.sh`, `.zap/rules.tsv`, authorization tests, triaged findings.
- **Next Recommended Skills:** `security-hardening-jwt-auth`, `audit-logging-rbac-service`, `systematic-debugging-workflow`.

## Prerequisites & Latest-Version Check

Docker, `jq`. Look up the ZAP image digest (tested: 2.17.0) and the current Schemathesis version and flags.

## Inputs to Confirm

Take the stated default or infer from the project, state the assumption and continue; ask only when no safe default exists or working rule 3 applies. Target hosts and permission to test have no safe default: ask.

1. Exact hosts allowed, and that the user owns them or has written permission. 2. Environment is local, CI or an isolated staging. 3. Which severities block.

## Step-by-Step Procedure

### Greenfield Path

1. Copy [dast-baseline.sh](scripts/dast-baseline.sh) to `scripts/` and [rules.tsv](assets/rules.tsv) to `.zap/`. Run against a local stack:
   ```bash
   export ZAP_IMAGE=ghcr.io/zaproxy/zaproxy@sha256:<verify: index digest>
   DAST_ALLOWED_HOSTS=host.docker.internal bash scripts/dast-baseline.sh http://host.docker.internal:3000/
   # Compose: DAST_DOCKER_NETWORK=<network> and the service name as host
   ```
   Exit 0 clean, 1 failing alerts, 2 warnings, 3 or more: the scan did not happen. An unreachable target is never a pass.
2. **Authenticated coverage:** the baseline sees only what a visitor sees. Use a ZAP automation plan with a test user's session, created for that run and discarded.
3. **API fuzzing** from the OpenAPI document with Schemathesis (`uvx schemathesis@<verify: version> run ...`; take flags from `--help`). Server errors and responses that break the schema are findings.
4. **Authorization tests**, where scanners are weak. For each resource and method, as tenant A with a valid token: read, update, delete B's object; a lower role on an admin action; no token; expired token; mass assignment of `role` and `tenantId`. Expect 401/403/404 **and an unchanged row**. Write them as integration tests so they stay.
5. **Abuse tests** from the threat model: replay, double submit, oversized body, SSRF to the metadata address (block it and prove it), forged webhook.
6. **Triage each finding:** reproduce with one `curl`, then fix with a failing test first. False positives go into `.zap/rules.tsv` as `IGNORE` with an issue link and the user's agreement.
7. **CI:** scheduled job against an ephemeral stack in `.github/workflows/dast.yml`, read-only permissions, actions pinned, report uploaded with short retention.

> **STOP - ask first:** any active or full scan (it submits forms, sends mail, deletes data), any target that is not local or CI, production in every case, third-party hosts, load or lockout tests, publishing a report. Never scan a system without written permission from its owner; hosting providers may also require notice.

### Brownfield Path

1. Discover: `git ls-files | grep -Ei 'zap|nuclei|schemathesis|dast'`; list public entry points from the manifest and edge config; read earlier reports.
2. First run is report only. Give counts by rule, then make rules `FAIL` one at a time as they reach zero, so the gate only tightens.

### A finding in production

Do not exploit further. Record the minimal evidence without personal data, tell the user at once, follow `incident-response-postmortem`.

## Owned Files & Environment Contract

- **Owns:** `scripts/dast-baseline.sh`, `.zap/**`, `.github/workflows/dast.yml`, authorization tests (`*.int.test.*`). Add `dast-report/` to `.gitignore`.
- **Environment:** `DAST_ALLOWED_HOSTS`, `ZAP_IMAGE`; optional `DAST_DOCKER_NETWORK`, `DAST_SPIDER_MINUTES`, `DAST_ALLOW_WARN`, `DAST_REPORT_DIR`.

## Verification & Smoke Tests

```bash
# 1. The guard refuses an unlisted host (exit 64) and an unreachable one is an error (exit 3 or more)
code=0; DAST_ALLOWED_HOSTS=none bash scripts/dast-baseline.sh https://example.com/ || code=$?; test "$code" = 64
# 2. The scanner can find something: against a local instance with X-Content-Type-Options removed, expect exit 1
# 3. Real scan, and what it covered
bash scripts/dast-baseline.sh "$TARGET"; jq '[.site[].alerts[] | {alert, riskdesc, count}]' dast-report/zap.json
# 4. Authorization tests report a non-zero number of tests
pnpm exec vitest run --project integration authz
```

Check 4 uses the project's own integration command from the manifest; adjust it. Remove the tenant check in a branch and see the tests fail.

## Common Failure Modes & Rollback

- **Green because the spider saw one page:** compare URLs in the report with the route list.
- **Single-page app not crawled:** use the AJAX spider or an automation plan.
- **Scan changed data:** recreate the ephemeral stack; that is why it is disposable.
- **Rollback:** delete the workflow and the owned files; a scan has no state. Data altered by an approved active scan returns only from a backup.
