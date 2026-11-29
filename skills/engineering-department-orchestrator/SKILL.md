---
name: engineering-department-orchestrator
description: >-
  Entry-point orchestrator for Engineering Department Skills. Use to bootstrap a
  new greenfield project end-to-end OR audit and incrementally modernize an
  existing brownfield codebase across standalone microservices/VPS cloud or
  monorepo topologies, coordinating specialist skills via engineering-manifest.json.
---

# Engineering Department Orchestrator

This is the **Layer 1** entry-point skill for **Engineering Department Skills**. It turns a collection of decoupled specialist skills into a cohesive, end-to-end engineering department—while keeping every underlying skill 100% independent.

## Architecture & Design Pattern Mandate

Before planning or scaffolding anything, consult `software-engineering-architecture-patterns`:
- Select the system-level architecture (e.g., Modular Monolith, Microservices + API Gateway/BFF, Event-Driven, Strangler Fig for brownfield) and component-level design patterns.
- Explicitly explain to the user **which architecture and design patterns are being applied and why** before generating code.

## Supported Modes & Topologies

- **Lifecycle Modes**:
  - `greenfield` — New project from scratch (empty directory or new workspace).
  - `brownfield` — Existing codebase(s); performs a read-only audit first and proposes a safe, incremental, PR-sized adoption plan.
- **Topologies**:
  - `standalone` (default) — Independent, self-standing repositories/services ready to deploy and orchestrate on any VPS or cloud.
  - `monorepo` (optional) — Single pnpm/Turborepo workspace composing the same decoupled skills.
- **Cloud Targets**: Provider-agnostic by default (any VPS/bare-metal, AWS, GCP, Azure, DigitalOcean, Hetzner, Cloudflare, Kubernetes, Vercel, EAS).

## Shared Contract: `engineering-manifest.json`

The orchestrator creates (greenfield) or reverse-engineers (brownfield) a lightweight `engineering-manifest.json` at the project root so every specialist skill shares the same source of truth:

```json
{
  "project": "acme-platform",
  "mode": "greenfield",
  "topology": "standalone",
  "cloudTarget": "self-managed-vps",
  "architecture": {
    "systemStyle": "API Gateway + Modular Services",
    "rationale": "Keeps client contracts stable while allowing independent service deployment."
  },
  "designSystem": {
    "tokensPath": "design-tokens/dist",
    "platforms": ["web", "mobile"]
  },
  "services": [],
  "skillsApplied": []
}
```

## Procedure

### Path A: Greenfield Intake & Orchestration
1. **Confirm Scope** (keep questions short):
   - Project name and domain?
   - Topology: `standalone` (independent services / own VPS or cloud) or `monorepo`?
   - Which layers do you want now? (Design system/tokens, Web, Mobile, Backend APIs, API Gateway, Databases/Workers, Blockchain, Cloud/Terraform/VPS, Observability, QA/CI)
   - Preferred cloud/deployment target (provider-agnostic VPS, AWS, GCP, Azure, Kubernetes, etc.)?
2. **Initialize Manifest & Architecture**:
   - Write `engineering-manifest.json`.
   - Apply `software-engineering-architecture-patterns` and state the chosen architecture + patterns + rationale.
3. **Execute Specialist Skills in Dependency Order** (skipping any layer not requested):
   1. **Topology & Quality**: optional `turborepo-monorepo-bootstrap` or `polyrepo-service-orchestration`, plus `typescript-strict-config`, `eslint-typescript-setup`, `prettier-formatting-setup`, `husky-security-hooks`.
   2. **Design System**: `design-tokens-pipeline` (palette → Style Dictionary artifacts) → `ui-web-component-library` / `ui-mobile-component-library` (Storybook + visual regression).
   3. **Data & Backends**: `mongodb-migrations-seeding` / `redis-caching-layer` → `nestjs-api-bootstrap` / `bun-elysia-api-bootstrap` → `elysia-api-gateway-bootstrap` (+ optional `gateway-graphql-mobile-bff`).
   4. **Clients**: `nextjs-web-bootstrap` / `angular-web-bootstrap` / `react-native-expo-bootstrap` / `flutter-mobile-bootstrap` (consuming design tokens & gateway contracts).
   5. **Async & Blockchain (Optional)**: `blockchain-ingestion-worker`, per-network smart contracts (`smart-contract-*`), and modern blockchain capabilities (`blockchain-*`).
   6. **Infrastructure, Observability & QA**: `docker-compose-local-stack`, `terraform-terragrunt-iac` / `self-managed-vps-cloud` / `kubernetes-deployment`, `opentelemetry-jaeger-tracing`, `prometheus-metrics-alerting`, `playwright-web-e2e`, `github-actions-ci-cd`.
4. **Update `engineering-manifest.json`** after each stage with produced ports, artifact paths, and contracts.

### Path B: Brownfield Audit & Incremental Adoption
1. **Read-Only Discovery**:
   - Inspect existing repos/folders, package managers, runtime versions, databases, linters, hooks, CI workflows, Dockerfiles, and IaC.
   - Do **not** modify any files during discovery.
2. **Reverse-Engineer `engineering-manifest.json`**:
   - Record what already exists, including current conventions and constraints.
3. **Produce a Gap & Adoption Plan**:
   - Categorize recommended skills into safe, PR-sized increments:
     - *Zero-risk guardrails first*: `husky-security-hooks`, `eslint-typescript-setup`, `opentelemetry-jaeger-tracing`.
     - *Additive capabilities*: `design-tokens-pipeline`, `terraform-terragrunt-iac`, `self-managed-vps-cloud`, `playwright-web-e2e`.
     - *Strangler modernizations*: `elysia-api-gateway-bootstrap` in front of legacy APIs, or `repo-decomposition-assistant`.
4. **Confirm & Execute One Increment at a Time**:
   - Run existing tests/build as a baseline before each skill, execute the skill in `brownfield` mode, and re-verify zero regressions.

## Verification
- `engineering-manifest.json` is valid JSON and accurately reflects active services, ports, and artifact paths.
- Every invoked specialist skill passed its own verification and disclosed its architecture + design pattern rationale.
