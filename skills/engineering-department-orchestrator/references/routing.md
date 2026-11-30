# Routing table

Every skill in the repository, by the need that triggers it. Choose the fewest rows the plan requires. `or` means choose one, with a decision. Stages: RQ requirements, AR architecture, PL plan, WS walking slice, BR breadth, HD hardening, RL release, any = whenever the need appears.

## Process

| Need | Skill | Stage |
|---|---|---|
| Rules every agent follows | `agent-working-agreement` | any |
| Shared values, file ownership, manifest | `engineering-contract` | any |
| Start, resume or modernize a whole project | `engineering-department-orchestrator` | any |
| Change a project that is already set up | `everyday-change-workflow` | any |
| Vague goal, specification | `requirements-intake-and-spec` | RQ |
| Choose a design, pattern, technology | `software-engineering-architecture-patterns` | AR |
| Judge or improve code quality (SOLID, KISS, DRY, YAGNI) | `software-engineering-principles` | any |
| Break specified work into tasks | `implementation-planning` | PL |
| Add or fix behaviour | `test-first-development` | WS on |
| Something is wrong | `systematic-debugging-workflow` | any |
| Review a change | `code-review-workflow` | WS on |
| Before saying done | `completion-verification` | any |
| Several agents at once | `multi-agent-coordination` | BR |
| Production harm, postmortem | `incident-response-postmortem` | any |
| ADRs, service catalogue, runbooks | `engineering-docs-adr-runbooks` | AR on |

## Workspace and toolchain

| Need | Skill | Stage |
|---|---|---|
| Git ignore, attributes, editor, licence files | `repository-hygiene` | WS |
| Pin runtimes and tools | `toolchain-version-pinning` | WS |
| One repository, several packages (requested or present) | `turborepo-monorepo-bootstrap` | WS |
| Reorganize a grown monorepo | `workspace-taxonomy-refactor` | any |
| Run several standalone repositories together | `polyrepo-service-orchestration` | WS |
| Split a codebase or extract a service | `repo-decomposition-assistant` | any |
| Change package manager | `package-manager-migration` | any |
| Shared pure TypeScript helpers (second user exists) | `shared-utils-package` | BR |
| Typed API client package | `shared-sdk-services-package` | BR |

## Code quality and CI

| Need | Skill | Stage |
|---|---|---|
| CI that runs the gate | `github-actions-ci-cd` | WS |
| TypeScript strictness | `typescript-strict-config` | WS |
| Lint TypeScript or JavaScript | `eslint-typescript-setup` | WS |
| Formatting | `prettier-formatting-setup` | WS |
| Shell scripts | `shellcheck-script-linting` | WS |
| Git hooks, commit rules, secret scan | `husky-security-hooks` | BR |
| TypeScript unit and integration tests, Vitest or Jest | `vitest-jest-unit-integration-testing` | WS |
| Python tests, lint, types | `python-quality-testing` | WS |
| Go tests, lint | `go-quality-testing` | WS |
| Browser end-to-end tests (default) | `playwright-web-e2e` | WS |
| Cypress end-to-end tests, an existing Cypress suite, or choosing Cypress or Playwright | `cypress-web-e2e` | WS |
| Mobile end-to-end tests | `maestro-mobile-e2e` | WS |
| Consumer and provider agree on an API | `contract-testing` | BR |
| Unstable tests | `flaky-test-management` | any |
| Repository settings and protection as code | `github-iac-governance` | HD |
| Versions, changelog, package publishing | `release-versioning-publishing` | RL |

## Backend and contracts

| Need | Skill | Stage |
|---|---|---|
| Validate input, choose a validation library (the framework's own first) | `schema-validation-zod-joi` | WS |
| NestJS API | `nestjs-api-bootstrap` | WS |
| Bun API | `bun-elysia-api-bootstrap` | WS |
| Python API | `python-fastapi-pydantic-bootstrap` | WS |
| Go service | `go-service-bootstrap` | WS |
| One entry in front of several backends | `elysia-api-gateway-bootstrap` | BR |
| GraphQL for mobile or web clients | `gateway-graphql-mobile-bff` | BR |
| API or event schemas, breaking-change check | `openapi-asyncapi-contracts` | WS |
| Live updates | `realtime-websockets-sse` | BR |
| Jobs, schedules, long workflows | `async-queue-workflow-service` | BR |

## Data

| Need | Skill | Stage |
|---|---|---|
| PostgreSQL | `postgresql-migrations-orm` | WS |
| MongoDB | `mongodb-migrations-seeding` | WS |
| Change a schema or data that is in use | `database-migration-safety` | BR on |
| Retries, webhooks, payments, jobs, long or multi-step operations: safe to repeat and to crash | `idempotency-durable-operations` | WS on |
| Cache, rate limits | `redis-caching-layer` | BR |
| Files, images, uploads | `object-storage-media-pipeline` | BR |
| Backup, restore drill | `backup-restore-disaster-recovery` | HD |

## Clients and design

| Need | Skill | Stage |
|---|---|---|
| React web with Next.js | `nextjs-web-bootstrap` | WS |
| React web without SSR | `react-vite-spa-bootstrap` | WS |
| Angular web | `angular-web-bootstrap` | WS |
| Internal admin | `admin-dashboard-bootstrap` | BR |
| Mobile with React Native | `react-native-expo-bootstrap` | WS |
| Mobile with Flutter | `flutter-mobile-bootstrap` | WS |
| Design tokens | `design-tokens-pipeline` | BR |
| Web components | `ui-web-component-library` | BR |
| Mobile components | `ui-mobile-component-library` | BR |
| Languages and formats | `internationalization` | BR (decide in RQ) |
| Accessibility checks | `accessibility-testing` | WS on |

## Platform services

| Need | Skill | Stage |
|---|---|---|
| Email, push, in-app messages | `notifications-email-service` | BR |
| Subscriptions, payments | `billing-payments-service` | BR |
| Search, analytics, feature flags | `search-analytics-feature-flags` | BR |
| Audit log, roles, tenants | `audit-logging-rbac-service` | BR |

## Security

| Need | Skill | Stage |
|---|---|---|
| What can go wrong, who attacks | `threat-modeling` | AR |
| Sign-in and token contract | `identity-provider-auth-contract` | AR, WS |
| Token issuing and verification, headers, code scanning | `security-hardening-jwt-auth` | WS on |
| Env validation, secrets | `env-secrets-management` | WS |
| Dependencies, SBOM, provenance | `supply-chain-security` | WS on |
| Scan a running application | `dynamic-security-testing` | HD |

## Build, deploy, operate

| Need | Skill | Stage |
|---|---|---|
| Container, digest, health contract | `deployable-service-contract` | WS |
| Local databases and services | `docker-compose-local-stack` | WS |
| Infrastructure as code | `terraform-terragrunt-iac` | AR, BR |
| Own server | `self-managed-vps-cloud` | WS or RL |
| Edge on a host: only if the server skill does not own 80/443 | `nginx-reverse-proxy` | RL |
| Kubernetes | `kubernetes-deployment` | RL |
| AWS | `aws-deployment` | RL |
| Google Cloud | `google-cloud-deployment` | RL |
| Azure | `azure-deployment` | RL |
| Cloudflare | `cloudflare-web-deployment` | RL |
| Vercel | `vercel-web-deployment` | RL |
| Railway | `railway-deployment` | RL |
| Supabase | `supabase-deployment` | RL |
| Expo builds, store, updates | `eas-mobile-deployment` | RL |
| Signing keys and store submission | `mobile-release-signing` | RL |
| Domain move | `dns-domain-cutover` | RL |
| Budget and cost alarms | `cost-budget-alerts` | before the first paid resource |
| Traces | `opentelemetry-jaeger-tracing` | BR |
| Metrics, alerts | `prometheus-metrics-alerting` | BR, HD |
| Application logging: Pino, Winston, redaction | `structured-logging-pino-winston` | WS on |
| Logs in one place | `log-aggregation` | HD |
| Crash and error reports | `error-monitoring` | BR |
| Load and capacity | `load-performance-testing` | HD |

## AI agents

| Need | Skill | Stage |
|---|---|---|
| Agent identity, tokens, sandbox in GitHub | `github-app-agent-sandboxing` | before any agent workflow |
| Spec-to-PR and review workflows | `ai-agent-github-workflows` | BR |

## Blockchain (only if a requirement needs a chain)

| Need | Skill | Stage |
|---|---|---|
| Solidity contracts, shared base for EVM networks | `smart-contract-evm` | WS |
| Polygon | `smart-contract-polygon` | BR |
| Base | `smart-contract-base` | BR |
| Moonbeam or Moonriver (retired network): retire or migrate | `smart-contract-moonbeam` | BR |
| Solana | `smart-contract-solana` | WS |
| Polkadot | `smart-contract-polkadot` | WS |
| Read chain events into a database | `blockchain-ingestion-worker` | BR |
| Stablecoin payments | `blockchain-stablecoin-payments` | BR |
| Smart accounts, gas sponsoring | `blockchain-account-abstraction` | BR |
| Bridges, several chains | `blockchain-cross-chain-interop` | BR |
| Wallet proof, KYC, sanctions | `blockchain-compliance-identity` | AR, BR |
| Real-world assets | `blockchain-rwa-tokenization` | BR |
| Zero-knowledge proofs | `blockchain-zk-privacy` | BR |
| Rollup or appchain choice | `blockchain-modular-rollups` | AR |
| Restaking, shared security | `blockchain-restaking-security` | BR |
| Device networks | `blockchain-depin` | BR |
| Wallets for AI agents | `blockchain-ai-agent-wallets` | BR |

## Order when several apply

contracts and schema → data → service → gateway → client → observability → deploy. Auth contract before the first protected endpoint. `env-secrets-management` before the first secret. `cost-budget-alerts` before the first paid resource. Tokens before components before screens. One mainnet or value-moving step never follows another without a person.
