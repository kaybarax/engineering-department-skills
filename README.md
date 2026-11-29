# Engineering Department Skills

A modular, **topology-agnostic, lifecycle-agnostic, and cloud-agnostic** collection of **79 standalone, decoupled AI agent skills** representing a full engineering department.

Invoke any skill independently—on a **greenfield** or **brownfield** project—to build **standalone microservices orchestrated on your own VPS or any cloud**, or combine them inside an optional **monorepo**.

Designed for **Antigravity**, **Claude Code**, **Codex**, and any harness supporting `skills/<skill-name>/SKILL.md`.

## Repository Structure

```text
engineering-department-skills/
├── README.md
├── AGENTS.md
├── catalog.json                  # Machine-readable registry of all 61 skills
├── bundles/                      # Composable skill bundles (JSON)
├── scripts/
│   ├── validate-skills.sh        # Validate frontmatter & skill structure
│   └── install-skills.sh         # Install individual skills or bundles into a project
└── skills/                       # Flat 1-level skill folders for direct auto-discovery
    └── <skill-name>/
        ├── SKILL.md
        ├── references/           # Optional checklists, architecture notes, env contracts
        ├── templates/            # Optional starter configs & boilerplate
        └── scripts/              # Optional helper/verification scripts
```

## Quick Usage

```bash
# Validate all implemented skills
./scripts/validate-skills.sh

# Install a single skill into a target project's .agents/skills/
./scripts/install-skills.sh --target /path/to/project --skill eslint-typescript-setup

# Install a bundle into a target project
./scripts/install-skills.sh --target /path/to/project --bundle node-ts-quality
```

## Skill Catalog (79 Skills Across 14 Categories)

See [catalog.json](./catalog.json) for machine-readable metadata (`department`, `source`, `status`, `summary`).

- **Engineering Foundations (4)**: `engineering-department-orchestrator` *(Layer-1 greenfield/brownfield entry point)*, `software-engineering-architecture-patterns` *(cross-cutting core — linked by every skill)*, `repo-decomposition-assistant`, `engineering-docs-adr-runbooks`
- **Workspace Topologies (4 — Optional)**: `polyrepo-service-orchestration` *(own VPS/cloud microservices)*, `turborepo-monorepo-bootstrap` *(optional monorepo)*, `workspace-taxonomy-refactor`, `shared-utils-package`
- **Node.js & TypeScript Code Quality (5)**: `eslint-typescript-setup`, `prettier-formatting-setup`, `typescript-strict-config`, `husky-security-hooks`, `shellcheck-script-linting`
- **Backend APIs & Gateway (9)**: `nestjs-api-bootstrap`, `bun-elysia-api-bootstrap`, `python-fastapi-pydantic-bootstrap`, `go-service-bootstrap`, `elysia-api-gateway-bootstrap`, `gateway-graphql-mobile-bff`, `shared-sdk-services-package`, `openapi-asyncapi-contracts`, `realtime-websockets-sse`
- **Web Frontends (3)**: `nextjs-web-bootstrap`, `angular-web-bootstrap`, `admin-dashboard-bootstrap`
- **Mobile Frontends (2)**: `react-native-expo-bootstrap`, `flutter-mobile-bootstrap`
- **Design System & UI (3)**: `design-tokens-pipeline`, `ui-web-component-library`, `ui-mobile-component-library`
- **Data, Databases & Workers (6)**: `mongodb-migrations-seeding`, `postgresql-migrations-orm`, `redis-caching-layer`, `object-storage-media-pipeline`, `blockchain-ingestion-worker`, `async-queue-workflow-service`
- **Smart Contracts — Per Network (5)**: `smart-contract-polygon`, `smart-contract-base`, `smart-contract-moonbeam`, `smart-contract-solana`, `smart-contract-polkadot`
- **Modern Blockchain Capabilities (10)**: `blockchain-stablecoin-payments`, `blockchain-rwa-tokenization`, `blockchain-zk-privacy`, `blockchain-account-abstraction`, `blockchain-cross-chain-interop`, `blockchain-modular-rollups`, `blockchain-restaking-security`, `blockchain-depin`, `blockchain-ai-agent-wallets`, `blockchain-compliance-identity`
- **Infrastructure & Deployment (13)**: `docker-compose-local-stack`, `nginx-reverse-proxy`, `terraform-terragrunt-iac` *(cloud-agnostic)*, `github-iac-governance`, `kubernetes-deployment`, `self-managed-vps-cloud` *(provider-agnostic)*, `vercel-web-deployment`, `eas-mobile-deployment`, `cloudflare-web-deployment`, `google-cloud-deployment`, `azure-deployment`, `railway-deployment`, `supabase-deployment`
- **Observability & Security (6)**: `opentelemetry-jaeger-tracing`, `prometheus-metrics-alerting`, `security-hardening-jwt-auth`, `env-secrets-management`, `backup-restore-disaster-recovery`, `audit-logging-rbac-service`
- **QA, Testing & CI/CD (5)**: `playwright-web-e2e`, `jest-unit-integration-testing`, `load-performance-testing`, `github-actions-ci-cd`, `release-versioning-publishing`
- **AI Agent & Platform Services (4)**: `ai-agent-github-workflows`, `notifications-email-service`, `billing-payments-service`, `search-analytics-feature-flags`
