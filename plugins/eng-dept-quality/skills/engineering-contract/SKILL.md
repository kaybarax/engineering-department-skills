---
name: engineering-contract
description: "Use when choosing or checking a port, health path, env variable, auth claim, error shape, CI gate or shared file, or when reading or updating engineering-manifest.json."
license: Apache-2.0
metadata:
  department: engineering-foundations
  requires: agent-working-agreement
---

# Engineering Contract

The single place where skills agree. Project-specific values live in `engineering-manifest.json`; this skill holds the defaults and the rules.

**Precedence:** explicit user decision > `engineering-manifest.json` > what an existing project already does > defaults here. On an existing project, record its current values in the manifest. Do not rename working paths or variables to match the defaults.

Design choices beyond these defaults: [`software-engineering-architecture-patterns`](../software-engineering-architecture-patterns/SKILL.md) (architectures and patterns) and [`software-engineering-principles`](../software-engineering-principles/SKILL.md) (the code inside them).

Pattern: **shared contract with plug-in points**. Skills attach through the manifest, `scripts/verify.d/`, and marked blocks, so changing CI or adding a check does not require editing other skills' files.

## Runtime defaults

| Topic | Default |
|---|---|
| Liveness | `GET /health/live`: 200 while the process runs; checks no dependencies |
| Readiness | `GET /health/ready`: 200 only when required dependencies answer, otherwise 503 |
| Metrics | `GET /metrics`, not exposed publicly |
| Webhooks | `/api/v1/webhooks/<provider>` |
| API prefix | `/api/v1` (health and metrics stay unprefixed) |
| Error body | `{"error":{"code":"STRING","message":"text","requestId":"id","details":{}}}`; `details` optional |
| Idempotency | `Idempotency-Key` request header; `idempotent-replayed: true` on a replay; codes `IDEMPOTENCY_IN_PROGRESS` (409), `IDEMPOTENCY_KEY_REUSED` (422), `OUTCOME_UNKNOWN` (409), `RETRY_LATER` (503); see `idempotency-durable-operations` |
| Validation failure | 422, code `VALIDATION_FAILED`, `details.fields` as `[{"path":"a.b","message":"text"}]`; unknown fields are rejected; the rejected value is never returned |
| Request ID | `x-request-id` header matching `^[\w-]{8,128}$`, plus W3C `traceparent` |
| Log line | one JSON object per line on stdout: `time` (ISO 8601 UTC), `level` (`debug`, `info`, `warn`, `error`), `service`, `msg`; `requestId` inside a request; `trace_id` and `span_id` inside a span; no secrets |
| Listen address | `PORT` and `HOST`; `HOST` defaults to `127.0.0.1`, set `0.0.0.0` in containers |
| Container | non-root user, `HEALTHCHECK` on readiness, image referenced by digest when deployed |

Frontends follow the same health paths (Next.js: `app/health/live/route.ts`). Identity headers such as `x-user-id` are deleted on ingress and set only by the gateway after verification.

## Port registry (local defaults)

| Port | Owner | Port | Owner |
|---|---|---|---|
| 3000 | Next.js web | 3018 | identity provider |
| 3001 | NestJS API | 3020 | stablecoin payments |
| 3002 | Bun/Elysia API | 3021 | account abstraction |
| 3005 | realtime | 3022 | cross-chain |
| 3010 | admin dashboard | 3023 | restaking |
| 3011 | chain ingestion worker | 3024 | DePIN |
| 3012 | queue worker | 3025 | AI-agent wallets |
| 3013 | notifications | 3026 | compliance identity |
| 3014 | billing | 3027 | RWA |
| 3015 | media | 3028 | ZK |
| 3016 | search/flags | 3030 | Grafana |
| 3017 | audit | 4000 | API gateway / GraphQL BFF |
| 4200 | Angular web | 8000 | FastAPI |
| 8080 | Go HTTP | 50051 | Go gRPC |
| 9090 | Prometheus | 3019 | auth module, when run separately |
| 5173 | React SPA (Vite) | | |

Second instance of a service: take the next free port and record it in the manifest.

## Environment names

| Variable | Meaning |
|---|---|
| `APP_ENV` | `local`, `test`, `staging`, `production`. Preview deployments use `staging`. `NODE_ENV` is only for Node tooling and never guards anything |
| `DATABASE_URL` / `DATABASE_DIRECT_URL` | SQL, pooled / direct (migrations use direct) |
| `TEST_DATABASE_URL` | SQL database for tests |
| `MONGODB_URI` / `MONGODB_DATABASE` / `TEST_MONGODB_URI` | MongoDB |
| `REDIS_URL` / `QUEUE_REDIS_URL` | cache / queue (queue falls back to `REDIS_URL`) |
| `CORS_ALLOWED_ORIGINS` | comma-separated list |
| `AUTH_ISSUER`, `AUTH_AUDIENCE`, `AUTH_JWKS_URL` | every verifier |
| `AUTH_CLIENT_ID`, `AUTH_CLIENT_SECRET`, `AUTH_REDIRECT_URI`, `AUTH_SCOPE`, `AUTH_SESSION_KEY`, `AUTH_SESSION_TTL_SECONDS`, `PUBLIC_BASE_URL` | auth module |
| `TRUSTED_PROXY_HOPS` | services that read client IPs; default 0 |
| `AUTH_SIGNING_KEY_FILE`, `AUTH_ACCESS_TTL`, `AUTH_REFRESH_TTL` | issuer only |
| `LOG_LEVEL` | `debug`, `info`, `warn`, `error`; default `info` |
| `OTEL_SERVICE_NAME`, `OTEL_EXPORTER_OTLP_ENDPOINT` | endpoint is a base URL without `/v1/traces` |
| `S3_ENDPOINT`, `S3_REGION`, `S3_BUCKET`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY` | object storage; map to `AWS_*` when calling the AWS CLI |
| `API_BASE_URL` | gateway URL for clients, with the framework's own prefix (`NEXT_PUBLIC_`, `EXPO_PUBLIC_`, …) |
| `IMAGE_REGISTRY`, `IMAGE_DIGEST` | deploy inputs: registry and organisation prefix, `sha256:` digest; several services: `<SERVICE>_IMAGE_DIGEST` |
| `DESTRUCTIVE_ALLOWED_HOSTS` | extra hosts the destructive guard accepts (default: loopback only) |
| `S3_FORCE_PATH_STYLE` | S3-compatible servers |
| `EVM_RPC_URL` / `RPC_URL_<chainId>` | one chain / several chains, `_FALLBACK` suffix for a second provider; `ETHERSCAN_API_KEY`, `BUNDLER_RPC_URL` |
| `SENTRY_DSN` | error reporting |
| `E2E_SERVER_COMMAND`, `E2E_READY_PATH`, `E2E_BASE_URL`, `E2E_TEST_USER_EMAIL`, `E2E_TEST_USER_PASSWORD` | browser and mobile end-to-end runners: how to start the app, its readiness path if not `/health/ready`, an already running target, the throwaway test user |
| `VERIFY_BASE_REF` | base that `verify.d` checks compare with |

Secrets are injected at runtime or read from `<NAME>_FILE`. They appear in `.env.example` only as blank entries.

**Destructive-operation guard (default deny).** Reset, seed, down-migrate or wipe only if `APP_ENV` is `local` or `test` **and** the host is on an explicit allowlist (loopback, plus `DESTRUCTIVE_ALLOWED_HOSTS` for compose service names and test containers). Unset `APP_ENV` means refuse.

## Auth

Asymmetric JWT only (EdDSA, ES256 or RS256), verified through JWKS with a fixed algorithm list. No service shares an HMAC secret. Required claims: `iss`, `aud`, `sub`, `exp`, `iat`. Used when the provider issues them, and required by the services that authorise on them: `jti`, `tenant_id`, `roles` (array), `scope`. Browser clients hold tokens in HttpOnly cookies (`access_token` by default) through the gateway or BFF. The auth module of `identity-provider-auth-contract` serves exactly `/api/v1/auth/login`, `/callback`, `/refresh`, `/logout` and `/me`; only login, callback, refresh and logout skip token checks, and cookie writes check `Origin`. The sign-in page is `/login`. `/me` returns `{sub, tenant_id, roles, scope}` (`tenant_id` may be null). The cookie name is one setting, `AUTH_COOKIE_NAME`; mobile clients use secure storage.

## File ownership and plug-in points

| File | Owner | How other skills attach |
|---|---|---|
| `scripts/verify.sh` | `engineering-contract` ([asset](assets/verify.sh)) | add one executable `scripts/verify.d/NN-<name>.sh` |
| `scripts/each-package.mjs` | `engineering-contract` ([asset](assets/each-package.mjs), [tests](assets/each-package.test.mjs)) | `verify.d` scripts call it to run in every package that has a script or file; zero packages fails |
| `.github/workflows/ci.yml` | `github-actions-ci-cd` | nothing: it runs `scripts/verify.sh` |
| `.github/workflows/deploy-<target>.yml` | that deployment skill | takes an image digest or commit already verified by CI; contains no lint or test steps |
| `.github/workflows/release.yml` | `release-versioning-publishing` | no lint or test steps |
| `.env.example` | `env-secrets-management` | append a block between `# >>> <skill>` and `# <<< <skill>` |
| root `package.json` scripts | project | add only missing keys; report conflicts |
| `.gitignore`, `.gitattributes`, `.editorconfig` | `repository-hygiene` | append missing lines |
| `pnpm-workspace.yaml` | `turborepo-monorepo-bootstrap` | additive globs |
| Git hooks, `.lintstagedrc.json` | `husky-security-hooks` | add entries, keep existing |
| ports 80/443 on a host | exactly one edge, recorded as `edge` in the manifest | never install a second |
| `docs/service-catalog.yaml` | `engineering-docs-adr-runbooks` | append entries |
| alert rules | `prometheus-metrics-alerting` | add `rules/<skill>.yml` |
| feature flags | `search-analytics-feature-flags` (OpenFeature) | runtime flags only |
| Dockerfile and image build | `deployable-service-contract` | build once, promote by digest |

`verify.d` numbers: 01-09 repository and secrets, 10-19 format, 20-29 lint and test integrity, 30-39 types and architecture, 40-49 tests by language, 50-59 contracts, docs and workflows, 60-69 accessibility and security, 70-89 integration and end to end. Names must differ; numbers may repeat.

Workflows besides these are owned by the skill that ships them (`build-image.yml`: `deployable-service-contract`; `supply-chain.yml`: `supply-chain-security`; `codeql.yml`: `security-hardening-jwt-auth`; `infra-plan.yml`, `deploy-infra.yml`: `terraform-terragrunt-iac`; agent workflows and `.github/agent/`: `ai-agent-github-workflows`). Files holding approvals (`quality-baseline.json`, `quarantine.json`, the manifest) and everything under `scripts/verify*` and `.github/` should be CODEOWNERS-protected (`github-iac-governance`), because an agent could otherwise approve itself.

Tests: unit `*.test.*`, integration `*.int.test.*`, end-to-end `e2e/**/*.e2e.*`. Cypress specs keep `cypress/e2e/**/*.cy.*`; mobile flows live in `.maestro/`. One unit runner per package, recorded in the manifest; Vitest is the TypeScript default.

## Manifest

`engineering-manifest.json` at the project root. Schema: [engineering-manifest.schema.json](assets/engineering-manifest.schema.json). Use [manifest.mjs](scripts/manifest.mjs) (`init`, `validate`, `record`, `next`; Node 18+); run it with `--help` for arguments. Examples: [manifest.md](references/manifest.md). Each skill records its services, ports, files and verification evidence when it finishes. Design stages pass on a recorded rationale with assumptions; stages of kind `release` or `other`, with a release-like id, or that the user asked to approve pass only on the user's approval; the two are separate fields and one never stands in for the other. The manifest holds no secrets. New files are `schemaVersion` 2, which older copies of the tool refuse: update this skill everywhere it is installed, plugins included ([manifest.md](references/manifest.md), Versions).

## Verification

```bash
node <skill-dir>/scripts/manifest.mjs validate engineering-manifest.json
bash scripts/verify.sh
```
