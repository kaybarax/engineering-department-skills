---
name: env-secrets-management
description: >-
  Implement fail-fast runtime environment validation (Zod, TypeBox, or
  Pydantic), deterministic .env.example generation, secret rotation runbooks,
  and provider-agnostic secret stores (SOPS/age for VPS, Vault, AWS Secrets
  Manager, Doppler).
---

# Environment Validation & Secrets Management

## Purpose & When to Use

Use this skill to eliminate silent misconfiguration and leaked credentials by enforcing **schema-validated, fail-fast environment loading** at startup, maintaining a synced `.env.example` contract, and wiring a **provider-agnostic secret store** (SOPS + `age` for bare-metal/VPS, HashiCorp Vault, AWS Secrets Manager, GCP Secret Manager, or Doppler).

## Architecture & Design Pattern Mandate

> **Mandatory Companion:** Read and apply [`software-engineering-architecture-patterns`](../software-engineering-architecture-patterns/SKILL.md). Before creating or modifying config loaders or secret workflows, **explicitly state to the user which architecture and design pattern(s) you are applying and why**, including key trade-offs.

- **Default Architecture:** **Twelve-Factor Config + Fail-Fast Configuration Boundary** — application code never reads `process.env` / `os.environ` directly across business logic; a single typed `config` module parses, coerces, validates, and freezes configuration at process boot, crashing immediately with actionable error messages if any required variable is missing or malformed.
- **Primary Design Patterns:**
  - **Ports and Adapters (Secret Provider Adapter)** — application consumes standard environment variables or mounted secret files (`*_FILE`), while deployment infrastructure injects them from SOPS/`age`, Vault, AWS Secrets Manager, or Doppler without changing app code.
  - **Single Source of Truth (Schema-Driven Contract)** — the runtime validation schema (Zod / TypeBox / Pydantic `BaseSettings`) drives TypeScript/Python types, startup validation, and `.env.example` drift checks.

## Topology & Execution Mode

- **Topology:**
  - **Standalone (default):** `src/config/env.ts` (or `src/config/settings.py` / `internal/config/config.go`), `.env.example`, `.gitignore` rules for `.env*` (except `.env.example` and `*.enc.yaml`), and optional `secrets/*.enc.yaml` + `.sops.yaml`.
  - **Monorepo (optional):** Shared `@<org>/env` schemas composed per app (`baseEnvSchema.merge(dbEnvSchema).merge(authEnvSchema)`) so each service only validates and receives the secrets it actually needs (least privilege).
- **Execution Mode:**
  - **Greenfield:** Creates typed env schema, fail-fast loader, `.env.example`, drift-check script, secret-redaction helper for logs, and chosen secret store setup.
  - **Brownfield:** Scans codebase for scattered `process.env.*` / `os.getenv(...)` calls, inventories every variable, identifies unvalidated or committed secrets, and wraps them into a central typed `env` module incrementally without renaming existing env keys.

## Handoff Contract

- **Consumes:** Required variables from all active service skills (DB URIs, Redis, JWT keys, OTEL endpoints, third-party API keys) and deployment target (VPS, AWS, GCP, K8s).
- **Produces:**
  - Typed runtime env validator (`src/config/env.ts` / `settings.py` / `config.go`)
  - `.env.example` (documented, zero real secrets) + CI drift check (`scripts/check-env-example.sh`)
  - Secret store config (`.sops.yaml` for SOPS+`age`, or Vault/AWS/Doppler injection guide)
  - Secret rotation runbook (`docs/runbooks/secret-rotation.md`)
- **Next Recommended Skills:** `security-hardening-jwt-auth`, `husky-security-hooks`, `backup-restore-disaster-recovery`, `github-actions-ci-cd`.

## Prerequisites & Latest-Version Check

- Runtime validator library (`zod`, `@sinclair/typebox`, `pydantic-settings`, or `caarlos0/env`).
- Before scaffolding, **verify latest stable versions** of `zod`, `pydantic-settings`, `sops`, `age`, and your chosen secret manager CLI (`aws`, `vault`, `doppler`).

## Inputs to Confirm

1. **Runtime stack:** Node/TypeScript (`zod` default, or `TypeBox`), Python (`pydantic-settings`), or Go (`caarlos0/env`).
2. **Target secret store:** SOPS + `age` (default for VPS / GitOps / zero-SaaS lock-in), AWS Secrets Manager, HashiCorp Vault, GCP Secret Manager, or Doppler.
3. **Secret file mounting:** Support Docker/K8s `*_FILE` convention (e.g., `DB_PASSWORD_FILE=/run/secrets/db_password`)? (Recommended: yes.)

## Step-by-Step Procedure

### Path A: Greenfield

1. **Define Typed Fail-Fast Schema (`src/config/env.ts` or `settings.py`):**
   - Validate types, formats (`url()`, `int().min(1).max(65535)`), enums (`development | test | staging | production`), and cross-field invariants (e.g., `COOKIE_SECURE=true` required in `production`).
   - Support `*_FILE` fallback: if `FOO` is unset and `FOO_FILE` is set, read and trim the file content.
   - Redact secret keys in `toSafeConfig()` so startup logs never print passwords, private keys, or API tokens.
2. **Maintain `.env.example` & Guard `.gitignore`:**
   - Ensure `.gitignore` ignores `.env`, `.env.local`, `.env.*.local`, `*.key`, `*.pem`, while allowing `!.env.example` and `!.sops.yaml`.
   - Document every variable in `.env.example` grouped by subsystem with safe local defaults and blank placeholders for secrets.
3. **Wire Provider-Agnostic Secret Store (Default: SOPS + `age` for VPS):**
   - Generate an `age` keypair (`age-keygen -o ~/.config/sops/age/keys.txt`); never commit private keys.
   - Create `.sops.yaml` specifying creation rules (`path_regex: secrets/.*\.enc\.(yaml|json|env)$`, `age: <public-key>`).
   - Encrypt environment secrets: `sops --encrypt secrets/prod.env > secrets/prod.enc.env`.
   - At deploy time, decrypt into tmpfs (`/run/secrets/`) or inject via `sops exec-env secrets/prod.enc.env -- <cmd>`.
   - *(For AWS/Vault/Doppler: inject secrets at container start via ECS `secrets`, External Secrets Operator, Vault Agent, or `doppler run --`, keeping the app code identical.)*
4. **Add Rotation Policy & CI Drift Check:**
   - Document dual-key / zero-downtime rotation steps for DB passwords, JWT signing keys, webhook secrets, and API keys in `docs/runbooks/secret-rotation.md`.
   - Add a CI check verifying every key referenced in the env schema exists in `.env.example` and no plaintext `.env` is tracked by Git.

### Path B: Brownfield

1. **Read-Only Audit:** Grep for `process.env`, `import.meta.env`, `os.environ`, and `os.getenv`; check `git ls-files '*.env*'` for accidentally tracked secrets. Report every undocumented or unvalidated variable.
2. **Incremental Adoption:** Introduce `src/config/env.*` covering all discovered variables with exact existing names, enforce it at boot, and migrate modules off direct `process.env` reads incrementally (optionally adding an ESLint `no-restricted-properties` rule for `process.env`).

## Owned Files & Environment Contract

- **Owned files:** `src/config/env.*`, `.env.example`, `.sops.yaml` (if SOPS), `scripts/check-env-example.sh`, `docs/runbooks/secret-rotation.md`.
- **Environment contract:** `NODE_ENV` / `APP_ENV`, `SOPS_AGE_KEY_FILE` (for SOPS deployments), and service-specific variables declared in `.env.example`.

## Verification & Smoke Tests

```bash
# 1. Confirm no real .env files are tracked in Git
git ls-files | grep -E '(^|/)\.env($|\.(local|prod|staging))' && exit 1 || echo "No tracked plaintext .env files"

# 2. Verify fail-fast boot when a required variable is missing
env -i PATH="$PATH" NODE_ENV=production node -e "import('./dist/config/env.js')" 2>&1 | grep -qi "invalid\|required" && echo "Fail-fast validation OK"

# 3. Verify SOPS round-trip (if using SOPS/age)
command -v sops >/dev/null && sops --version
```

## Common Failure Modes & Rollback

- **Failure Mode:** App prints entire `env` object on validation error, leaking other secrets into CI/production logs.
  - **Mitigation:** Format Zod/Pydantic errors to log only `field path + error message`, never the raw input values.
- **Failure Mode:** Secret accidentally committed to Git history.
  - **Mitigation:** Treat the secret as immediately compromised—**rotate it first**, then purge history (`git filter-repo`) and verify `gitleaks` hooks are active.
- **Rollback:** Revert to the previous encrypted secret revision in Git (SOPS) or secret version in Vault/AWS Secrets Manager and restart the service.
