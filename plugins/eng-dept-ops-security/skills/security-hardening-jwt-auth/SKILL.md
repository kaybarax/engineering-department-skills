---
name: security-hardening-jwt-auth
description: "Use when verifying JWTs, adding JWKS or refresh-token rotation, moving off HS256 or a shared JWT_SECRET, or fixing CORS, cookies, CSRF, security headers, login rate limits or CodeQL scanning."
license: Apache-2.0
metadata:
  department: observability-security
  requires: agent-working-agreement engineering-contract software-engineering-architecture-patterns
  last-verified: "2026-11-29"
---

# Security Hardening & Asymmetric JWT Authentication

## Purpose & When to Use

Token verification, refresh rotation and HTTP hardening for APIs and gateways. Choosing or running the identity provider is `identity-provider-auth-contract`; permissions and tenant isolation are `audit-logging-rbac-service`. Prefer an existing identity provider over writing a login system.

## Architecture & Design Pattern Mandate

Consult [software-engineering-architecture-patterns](../software-engineering-architecture-patterns/SKILL.md) and [software-engineering-principles](../software-engineering-principles/SKILL.md) before designing or changing anything, and reuse existing code, modules or configuration before writing new: first the existing identity provider and middleware chain.

**Usually fits here:**

- **Local verification against JWKS:** one issuer holds the private key; every service verifies with cached public keys. Trade-off: a revoked access token lives until `exp`, so keep it short.
- **Token family with reuse detection:** rotation plus a bounded grace window; replay revokes the family.
- **Chain of Responsibility:** TLS, headers, CORS, rate limit, token, CSRF, authorization.
- **Key registry by `kid`:** publish the next key before signing with it.
- **Defence in depth:** the gateway check does not replace the service check.

**Usually wrong here:**

- Own login system (an identity provider does it better); symmetric signing shared by services (each could issue tokens); algorithm taken from the token.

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

- **Standalone (default):** verifier and middleware in the service; issuer separate.
- **Monorepo:** one shared verifier package; only the auth service can read the signing key.

## Handoff Contract

- **Consumes:** `AUTH_*` values, identity provider, session store, allowed origins.
- **Produces:** verifier and its tests, refresh rotation (issuer only), header and CORS middleware, `.github/workflows/codeql.yml`.
- **Next Recommended Skills:** `audit-logging-rbac-service`, `env-secrets-management`, `dynamic-security-testing`, `threat-modeling`.

## Prerequisites & Latest-Version Check

Look up current stable `jose` (or the language's JOSE library), `helmet` or equivalent, and an Argon2 binding. Assets were tested with jose 6.2 and PostgreSQL 18.

## Inputs to Confirm

Take the stated default or infer from the project, state the assumption and continue; ask only when no safe default exists or working rule 3 applies.

1. Issuer: existing provider (default) or own service.
2. The algorithms the issuer signs with: exactly those go in the list (EdDSA, ES256 or RS256).
3. Clients: browser (cookies through gateway or BFF) or mobile (secure storage).
4. Exact allowed origins per environment, and access/refresh lifetimes (defaults 10 min / 7 days).

## Step-by-Step Procedure

### Greenfield Path

1. **Verifier.** Copy [verify-token.ts](assets/verify-token.ts) and [verify-token.test.ts](assets/verify-token.test.ts) (change the `.ts` import suffix if your build needs it). The algorithm list is fixed in code; the token header never selects an algorithm or a key source. Other languages: port every test case, including the control case that shows the attack works on a naive verifier.
2. **Issuer (only if you own it).** The user creates the key on the host that uses it (`AUTH_SIGNING_KEY_FILE`); the agent never sees it. Claims as in `engineering-contract`. Publish only public fields at `/.well-known/jwks.json` with `use`, `alg`, unique `kid`, `Cache-Control: max-age=300`.
3. **Key rotation:** publish new key; wait at least the JWKS cache time; sign with it; keep the old key published for access TTL + cache time + clock skew; remove it.
4. **Refresh tokens.** Copy [refresh-tokens.sql](assets/refresh-tokens.sql), [refresh-tokens.ts](assets/refresh-tokens.ts), [refresh-tokens.int.test.ts](assets/refresh-tokens.int.test.ts). Strict reuse detection signs people out when two tabs or a retry refresh together; here callers inside the window (10 s) get the *same* successor, so the chain cannot fork, and any later replay revokes the family. Store the successor key as a secret file. On `reuse_detected` write a security event.
5. **Cookies:** the name is the one setting `AUTH_COOKIE_NAME` (contract default `access_token`). A `__Host-` prefix is stronger and allowed only when the name is recorded in `engineering-manifest.json`, because every service that reads the cookie must use the same name. Attributes: `HttpOnly; Secure; SameSite=Lax; Path=/`, no `Domain`. A `Domain=.example.com` cookie is readable by every subdomain; send API calls through the gateway instead.
6. **CSRF:** cookie authentication needs it. On unsafe methods require `Origin` in the allowlist (or `Sec-Fetch-Site: same-origin`) and a JSON content type; `SameSite` alone does not cover same-site subdomains. Cookie-writing endpoints are `/api/v1/auth/login`, `/callback`, `/refresh` and `/logout`.
7. **Passwords (only if you store them):** Argon2id, at least 19 MiB, t=2, p=1, higher where latency allows; check length and breached lists, not composition rules. Same response and timing for unknown user and wrong password.
8. **Rate limits** per account and per IP: strict on `/api/v1/auth/login`, reset and code entry; looser on `/refresh` and `/me`, which run on normal page loads; all, shared across replicas. The client IP comes only from the trusted proxy hop.
9. **CORS and headers:** exact string match on `CORS_ALLOWED_ORIGINS`, `Vary: Origin`, never `*` or a reflected origin with credentials. CSP starts in report-only, then enforce. Send HSTS once every subdomain covered is HTTPS; `includeSubDomains` and `preload` are separate decisions.
10. **Strip identity headers** (`x-user-id`, `x-tenant-id`) at ingress.
11. **CodeQL.** Copy [codeql.yml](assets/codeql.yml). Private organisation repositories need a GitHub Code Security licence; public ones do not. Without it, use another scanner via `supply-chain-security` and tell the user.

> **STOP - ask first:** key rotation or revocation in a shared environment, revoking sessions, HSTS `preload`, enforcing CSP in production, buying a GitHub licence, loosening any control, or accepting a legacy algorithm.

### Brownfield Path

1. Discover:
   ```bash
   git grep -nEi 'HS256|JWT_SECRET|jwt\.(decode|verify)|algorithms?\s*[:=]|verify_signature|ignoreExpiration' -- ':!*.lock'
   git grep -nEi 'localStorage|sessionStorage' -- '*.ts' '*.tsx' '*.js' | grep -i token
   git grep -nEi 'access-control-allow-origin|cors\(|credentials:\s*true|SameSite|httpOnly' -- ':!*.lock'
   bash scripts/check-http-hardening.sh "$BASE_URL" "$ALLOWED_ORIGIN" "$JWKS_URL"
   ```
2. **HS256 to JWKS** without algorithm confusion: use `createMigrationVerifier`. Two complete verifiers, each with its own key, one-algorithm list and **different issuer**; a fixed end date. Never pass `['HS256','RS256']` to one verifier. Order: verifiers accept both, issuer switches, wait one full legacy lifetime (refresh included), delete the legacy branch, rotate the old secret.
3. Report cookies, storage and CORS problems with severity; fix one at a time with a test.

## Owned Files & Environment Contract

- **Owns:** `src/auth/**`, `src/middleware/security.*`, `scripts/check-http-hardening.sh`, `.github/workflows/codeql.yml`.
- **Environment:** verifiers use `AUTH_ISSUER`, `AUTH_AUDIENCE`, `AUTH_JWKS_URL`, `AUTH_COOKIE_NAME`, `CORS_ALLOWED_ORIGINS`; the issuer adds `AUTH_SIGNING_KEY_FILE`, `AUTH_ACCESS_TTL`, `AUTH_REFRESH_TTL`, `AUTH_REFRESH_SUCCESSOR_KEY_FILE`. No key value appears in `.env.example`.

## Verification & Smoke Tests

```bash
# 1. Token attacks (26 tests in the shipped file) and refresh rotation; the runner must report them
pnpm exec vitest run src/auth/verify-token.test.ts
TEST_DATABASE_URL="postgres://localhost:5432/app_test" pnpm exec vitest run src/auth/refresh-tokens.int.test.ts
# 2. Headers, CORS lookalikes, JWKS public-only (copy scripts/check-http-hardening.sh first)
bash scripts/check-http-hardening.sh "$BASE_URL" http://localhost:3000 "$AUTH_JWKS_URL"
# 3. A protected route rejects a missing and a broken token
for auth in '' 'Bearer x.y.z'; do
  test "$(curl -s -o /dev/null -w '%{http_code}' -H "Authorization: $auth" "$BASE_URL/api/v1/me")" = 401
done
# 4. Workflow
actionlint .github/workflows/codeql.yml
```

Replace `/api/v1/me` with a real protected route (a 404 is not a pass). Show the tests failing once: remove the `algorithms` line from the verifier, expect a failure, restore.

## Common Failure Modes & Rollback

- **`ERR_JWKS_NO_MATCHING_KEY` after rotation:** signing started before caches refreshed. Sign with the old key again, wait, retry.
- **JWKS unreachable:** serve from cache, alert, and fail closed for unknown `kid`.
- **Issuer mismatch by a trailing slash:** compare the exact string the issuer emits.
- **Rollback:** switch signing back to the previous still-published `kid`, or redeploy the previous image digest. Never roll back to a verifier that accepts more algorithms. Revoked families cannot be restored; users sign in again.
