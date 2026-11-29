---
name: repo-decomposition-assistant
description: >-
  Audit a monolith or overlapping multi-app repository and produce a phased
  decomposition plan into bounded contexts, data ownership rules, contract
  boundaries, and deployable services without flag-day rewrites.
---

# Repo Decomposition Assistant

## Purpose & When to Use

Use this skill when an existing codebase has grown tangled—multiple APIs sharing one database, background workers mutating domain tables directly, blurred client/server libraries, or operational drift across deployment configs—and you need an evidence-based, incremental plan to decompose it into cleanly owned modules or independent services.

Do **not** use this skill to prematurely split a small greenfield project into microservices; start with a well-bounded Modular Monolith or a minimal service map first.

## Architecture & Design Pattern Mandate

> **Mandatory Companion:** Read and apply [`software-engineering-architecture-patterns`](../software-engineering-architecture-patterns/SKILL.md). Before producing the decomposition plan or refactoring code, **explicitly state to the user which architecture and design pattern(s) you are applying and why**, including key trade-offs.

- **Default Architecture:** **Modular Monolith → Incremental Microservices** (Domain-Driven Design bounded contexts, Database-per-Service ownership, API Gateway / Edge composition).
- **Primary Design Patterns:**
  - **Strangler Fig** — incrementally route traffic and migrate writes to new owners behind a gateway without big-bang rewrites.
  - **Anti-Corruption Layer (ACL)** — isolate legacy schemas, third-party protocols, or overlapping APIs during cutover.
  - **Outbox / Event-Driven Projection** — replace direct cross-service database writes with versioned, idempotent domain events.
  - **Ports & Adapters (Hexagonal)** — decouple domain rules from persistence, queues, and external RPCs before network extraction.

## Topology & Execution Mode

- **Topology:** Supports both **standalone polyrepo** (extracting bounded contexts into independent repos with own `Dockerfile`, migrations, and CI) and **monorepo** (enforcing module boundaries first, then extracting deployables). Default recommendation: establish ownership and contracts *before* adding network hops.
- **Execution Mode:** Primarily **brownfield** (read-only evidence audit first, followed by phased non-destructive migration). For **greenfield**, produces an initial bounded-context service map and data-ownership matrix so coupling never takes root.

## Handoff Contract

- **Consumes:** Existing repository tree, `package.json`/build manifests, database schemas/migrations, Docker/IaC configs, and optional `engineering-manifest.json`.
- **Produces:**
  - `docs/architecture/decomposition-assessment.md` (evidence inventory, coupling/drift findings, target bounded-context service map, data-ownership matrix, phased migration roadmap, required decisions).
  - Optional `docs/architecture/service-catalog.yaml` and `contracts/` layout skeleton.
- **Next Recommended Skills:** `engineering-docs-adr-runbooks`, `polyrepo-service-orchestration`, `workspace-taxonomy-refactor`, `api-gateway-elysia-bun`, `openapi-contract-governance`.

## Prerequisites & Latest-Version Check

- Read access to the target repository, CI workflows, Compose/IaC files, and database migration directories.
- No runtime installation required for the audit phase. If recommending new tooling (e.g., OpenAPI diff tools, dependency-cruiser, ArchUnit), verify the **latest stable versions** via web search or package registry before pinning them in docs or scripts.

## Inputs to Confirm

1. **Primary pain point:** Overlapping APIs, shared DB writes, slow deploys, scaling bottleneck, or self-hosted cloud migration?
2. **Target topology:** Independent polyrepo services (default) or modular monorepo?
3. **Canonical runtime & datastore:** Which API runtime and primary database are authoritative for the next 6–12 months?
4. **First deployment target:** Single hardened VPS/droplet with Compose, managed containers, or Kubernetes?

## Step-by-Step Procedure

### Path A: Brownfield (Primary — Evidence-First Audit & Phased Plan)

1. **Read-Only Repository Discovery:**
   - Inventory all runnable entrypoints (APIs, gateways, workers, frontends, smart contracts), shared packages, DB migration paths, Dockerfiles, Compose files, and IaC modules.
   - Classify each component as: *already service-like*, *tightly coupled/duplicated*, or *operational drift* (missing Dockerfile, port mismatches, stale docs/workflows).
2. **Map Data & Contract Coupling:**
   - Identify shared tables/collections written by >1 process (e.g., worker writing directly to API collections, dual API runtimes mutating one DB).
   - Identify shared libraries leaking server domain models, ORM schemas, or secrets into clients.
3. **Define Target Bounded Contexts & Boundary Rules:**
   - Produce a **Service Map Table** (`Service | Owns | Public/Internal Contract | Persistence | First Extraction Trigger`).
   - Enforce core rules:
     1. Each service owns its write model, migrations, indexes, and cache key namespace.
     2. Shared packages hold only transport DTOs, generated clients, telemetry primitives, and pure utilities—never another service's repository or ORM model.
     3. The gateway owns public compatibility, auth policy, rate limiting, and composition—never domain DB access.
     4. Long-running/flaky workloads (indexers, ingestion, notifications, chain RPCs) communicate via idempotent async events with checkpoints and DLQs.
     5. Every request carries Request ID + W3C Trace Context; every event carries `eventId`, `correlationId`, `causationId`, `occurredAt`, `producer`, `schemaVersion`.
4. **Author the Phased Migration Roadmap (0 → N):**
   - **Phase 0 (Establish Truth):** Freeze contract fixtures, pick one canonical writer per domain, create service catalog & data-ownership matrix, unify local dev behind the gateway.
   - **Phase 1 (Gateway-First Edge):** Route clients through one public gateway; make internal APIs private; standardize `/health/live`, `/health/ready`, `/metrics`, and error envelopes.
   - **Phase 2 (In-Process Modularization):** Split code ownership, migrations, and cache prefixes per bounded context; replace direct worker DB writes with authenticated commands/events.
   - **Phase 3+ (Targeted Extraction):** Extract highest-isolation workloads first (e.g., ingestion/external integrations, then identity/auth with JWKS) using Strangler Fig cutover flags and reconciliation counts.
5. **Document Required Decisions:** List unresolved architectural decisions (canonical runtime, queue tech, DB isolation, key management) with concrete recommendations and trade-offs.

### Path B: Greenfield (Initial Bounded-Context Blueprint)

1. Define the minimal initial production shape (e.g., Edge Gateway + 1 Modular API + 1 Worker + Datastore + Observability).
2. Create the Service Map, Data Ownership Matrix, and `contracts/<domain>/v1/` skeleton before writing feature code.
3. Record initial boundaries as ADRs via `engineering-docs-adr-runbooks`.

## Owned Files & Environment Contract

- **Owned files:**
  - `docs/architecture/decomposition-assessment.md`
  - `docs/architecture/service-catalog.yaml` (optional)
  - `contracts/README.md` (optional boundary contract conventions)
- **Environment contract:** No new runtime env vars; audit flags any conflicting port/URL/secret names across services and standardizes them.

## Verification & Smoke Tests

```bash
# Verify assessment doc exists and links resolve
test -f docs/architecture/decomposition-assessment.md
# Confirm no source files were mutated during read-only audit
git status --short
# Optional: check circular/boundary imports if dependency-cruiser is configured
npx --yes dependency-cruiser --version
```

## Common Failure Modes & Rollback

- **Failure Mode:** Extracting services before fixing shared-database writes, creating a distributed monolith.
  - **Mitigation:** Enforce Phase 2 (schema/migration ownership + event/API boundaries) before any network split.
- **Failure Mode:** Operating two API implementations as equal writers against one DB.
  - **Mitigation:** Declare one canonical authority in Phase 0; demote the other to read-only shadow or retire it behind the gateway.
- **Rollback:** Assessment artifacts are purely additive Markdown/YAML docs; revert cleanly via `git checkout -- docs/architecture/` or remove the untracked files.
