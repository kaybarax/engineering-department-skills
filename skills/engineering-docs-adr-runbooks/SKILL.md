---
name: engineering-docs-adr-runbooks
description: >-
  Create and maintain structured engineering documentation including
  Architecture Decision Records (ADRs), service catalogs, Mermaid architecture
  diagrams, and operational incident/deploy runbooks.
---

# Engineering Docs, ADRs & Runbooks

## Purpose & When to Use

Use this skill whenever a service, platform, or repository needs durable architectural memory and operational readiness: recording irreversible/high-impact decisions (ADRs), maintaining a machine-readable service catalog, visualizing system boundaries with Mermaid diagrams, or authoring deploy/rollback/backup/incident runbooks.

## Architecture & Design Pattern Mandate

> **Mandatory Companion:** Read and apply [`software-engineering-architecture-patterns`](../software-engineering-architecture-patterns/SKILL.md). Before authoring docs or templates, **explicitly state to the user which architecture and design pattern(s) you are applying and why**, including key trade-offs.

- **Default Architecture:** **Docs-as-Code** co-located with source control (versioned alongside code changes in PRs, reviewed via the same CI gates).
- **Primary Design Patterns:**
  - **MADR (Markdown Architectural Decision Records)** — immutable decision log capturing Context, Decision Drivers, Considered Options, Decision Outcome, and Consequences/Trade-offs.
  - **C4 Model (Context, Container, Component)** via Mermaid — progressive-disclosure diagrams that stay in sync with code.
  - **Template Method** — standardized runbook sections (Trigger, Triage, Mitigation, Rollback, Verification, Escalation) so on-call engineers execute under pressure without guesswork.

## Topology & Execution Mode

- **Topology:**
  - **Standalone (default):** `docs/` inside the service repo (`docs/adr/`, `docs/runbooks/`, `docs/architecture.md`, `service-catalog.yaml`).
  - **Monorepo (optional):** Root `docs/` for cross-service ADRs and platform catalog, plus per-app `apps/<service>/docs/runbooks/` for service-specific operations.
- **Execution Mode:**
  - **Greenfield:** Scaffolds `docs/` hierarchy, `ADR-0001`, architecture diagram, service catalog, and baseline deploy/rollback/backup runbooks.
  - **Brownfield:** Audits existing `README.md` and `docs/` for drift (stale ports, dead links, missing runbooks), preserves existing ADR numbering, and adds missing artifacts non-destructively.

## Handoff Contract

- **Consumes:** `engineering-manifest.json` (optional), `docs/architecture/decomposition-assessment.md` (optional), service `package.json`/`Dockerfile`/IaC manifests.
- **Produces:**
  - `docs/adr/0000-template.md` and numbered `docs/adr/NNNN-<slug>.md`
  - `docs/architecture/system-overview.md` (with Mermaid C4/sequence diagrams)
  - `docs/service-catalog.yaml` (owner, runtime, port, health endpoints, datastores, contracts, runbook links)
  - `docs/runbooks/{deploy-rollback,backup-restore,secret-rotation,incident-triage}.md`
- **Next Recommended Skills:** `repo-decomposition-assistant`, `polyrepo-service-orchestration`, `ci-github-actions-pipeline`, `observability-otel-prometheus`.

## Prerequisites & Latest-Version Check

- Git repository initialized.
- Optional lint tooling: check latest stable versions of `markdownlint-cli2` and `lychee` (link checker) before adding CI doc checks.

## Inputs to Confirm

1. **Scope:** Single standalone service or multi-service platform/monorepo?
2. **Initial ADRs needed:** Which decisions should be captured immediately (e.g., runtime choice, datastore, auth/JWKS, deployment target)?
3. **Operational SLA / Runbook focus:** Which runbooks are critical now (deploy/rollback, DB backup/restore, secret rotation, incident triage)?

## Step-by-Step Procedure

### Path A: Greenfield

1. **Create Documentation Structure:**
   ```bash
   mkdir -p docs/adr docs/architecture docs/runbooks
   ```
2. **Add MADR Template (`docs/adr/0000-template.md`):**
   - Include YAML/metadata header: `Status` (`Proposed | Accepted | Deprecated | Superseded by ADR-XXXX`), `Date`, `Deciders`.
   - Sections: *Context & Problem Statement*, *Decision Drivers*, *Considered Options*, *Decision Outcome*, *Positive & Negative Consequences*, *Architecture/Design Patterns Applied*.
3. **Author `docs/service-catalog.yaml`:**
   - Capture `name`, `owner`, `repo`, `runtime`, `port`, `health: { live, ready, metrics }`, `datastores`, `contracts`, `deploy_target`, and `runbooks`.
4. **Author `docs/architecture/system-overview.md`:**
   - Include a Mermaid `flowchart LR` (System Context & Containers) and a Mermaid `sequenceDiagram` for the primary request/event flow. Quote any node labels containing parentheses or brackets.
5. **Author Operational Runbooks (`docs/runbooks/`):**
   - `deploy-rollback.md`: image tag promotion, migration execution, health smoke checks, instant previous-tag rollback.
   - `backup-restore.md`: automated snapshot verification, off-host encrypted backup location, periodic restore drill steps.
   - `secret-rotation.md`: zero-downtime dual-key rotation (JWT/JWKS, DB credentials, API keys).
   - `incident-triage.md`: alert-to-dashboard links, log/trace correlation by `request_id`/`trace_id`, severity escalation.
6. **Link from Root `README.md`:** Add a concise *Documentation Index* table pointing to ADRs, architecture, catalog, and runbooks.

### Path B: Brownfield

1. **Read-Only Audit:** Scan existing `docs/`, `README.md`, Compose/K8s/Terraform files, and API routes. List stale ports, deprecated endpoints, unrecorded major decisions, and missing runbooks.
2. **Preserve History:** Never renumber or rewrite accepted ADRs; supersede outdated ADRs with a new numbered ADR (`Superseded by ADR-000X`).
3. **Incremental Backfill:** Reconcile `docs/service-catalog.yaml` against actual running ports/health endpoints, add missing runbooks, and fix broken internal links.

## Owned Files & Environment Contract

- **Owned files:** `docs/adr/*`, `docs/architecture/*`, `docs/runbooks/*`, `docs/service-catalog.yaml`.
- **Environment contract:** None. Never commit real secrets, tokens, or private IPs into runbooks or diagrams—use placeholder variables (e.g., `${API_BASE_URL}`, `<PROD_HOST>`).

## Verification & Smoke Tests

```bash
# Verify required documentation structure exists
ls -la docs/adr docs/architecture docs/runbooks docs/service-catalog.yaml

# Optional: lint Markdown and verify links
npx --yes markdownlint-cli2 "docs/**/*.md"
```

## Common Failure Modes & Rollback

- **Failure Mode:** Documentation drifts immediately after initial authoring.
  - **Mitigation:** Add a PR checklist item requiring ADR/catalog updates for any port, contract, or datastore change.
- **Failure Mode:** Mermaid syntax errors from unquoted special characters (`()`, `[]`) or HTML tags.
  - **Mitigation:** Always quote Mermaid node labels containing punctuation and render-check in GitHub/IDE preview.
- **Rollback:** Documentation files are isolated under `docs/`; revert via `git checkout -- docs/` or delete newly added files.
