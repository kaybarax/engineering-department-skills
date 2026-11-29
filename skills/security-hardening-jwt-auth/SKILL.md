---
name: security-hardening-jwt-auth
description: >-
  Implement asymmetric JWKS JWT authentication (EdDSA/RS256), short-lived access
  tokens with rotating HttpOnly refresh tokens and revocation, strict CORS
  allowlists, OWASP security headers, rate limiting, and CodeQL/secret scanning.
---

# Security Hardening & Asymmetric JWT Authentication

## Purpose & When to Use

Use this skill to harden web/mobile APIs and gateways with production-grade authentication and defense-in-depth controls: asymmetric **JWKS** JWT signing (`EdDSA` or `RS256`) with key rotation (`kid`), short-lived access tokens (`5–15m`), rotating refresh tokens with reuse detection and revocation, strict CORS allowlists, OWASP security headers, and automated CI security scanning (CodeQL + secret scanning).

## Architecture & Design Pattern Mandate

> **Mandatory Companion:** Read and apply [`software-engineering-architecture-patterns`](../software-engineering-architecture-patterns/SKILL.md). Before implementing auth or security middleware, **explicitly state to the user which architecture and design pattern(s) you are applying and why**, including key trade-offs.

- **Default Architecture:** **Zero-Trust Token Verification + Defense-in-Depth Perimeter** — the auth issuer holds private signing keys and publishes public keys at `/.well-known/jwks.json`; downstream microservices and gateways verify JWTs locally against cached JWKS without sharing symmetric secrets.
- **Primary Design Patterns:**
  - **Token Rotation with Reuse Detection (Refresh Token Family)** — every refresh mints a new token and invalidates the previous one; presenting an already-rotated token revokes the entire session family.
  - **Chain of Responsibility (Security Middleware Pipeline)** — ordered perimeter layers: TLS/HSTS → Security Headers → Strict CORS → Rate Limiter → JWT Signature/Claims Verification → RBAC/ABAC Guard.
  - **Key Rotation via `kid` Registry** — maintain at least two keys (active + previous) in JWKS so zero-downtime rotation never invalidates in-flight access tokens.

## Topology & Execution Mode

- **Topology:**
  - **Standalone (default):** Auth module inside a single service (`src/auth/`) exposing `/auth/login`, `/auth/refresh`, `/auth/logout`, and `/.well-known/jwks.json`, plus middleware in `src/middleware/security.*`.
  - **Monorepo (optional):** Shared `@<org>/auth-verifier` package (JWKS client + claim validator) consumed by gateways and APIs, while a single auth service owns key signing and session storage.
- **Execution Mode:**
  - **Greenfield:** Generates asymmetric keypair workflow, JWKS endpoint, access/refresh token lifecycle, Redis/DB revocation store, Helmet/security headers, strict CORS, and `.github/workflows/codeql.yml`.
  - **Brownfield:** Audits existing auth (flags HS256 shared secrets, `localStorage` refresh tokens, wildcard `Access-Control-Allow-Origin: *` with credentials, missing `iss`/`aud`/`exp` checks, or missing CSP/HSTS) and provides a dual-verify strangler migration from HS256 to JWKS (`RS256`/`EdDSA`).

## Handoff Contract

- **Consumes:** User/identity store, Redis (or DB) session/revocation store, allowed frontend/mobile origins, and service URLs.
- **Produces:**
  - `/.well-known/jwks.json` endpoint + key rotation helper script
  - Access/refresh token issuer & verifier (`jose` / `jsonwebtoken` / `PyJWT` / `lestrrat-go/jwx`)
  - Security headers & strict CORS middleware + auth endpoint rate limiter
  - `.github/workflows/codeql.yml` and secret-scanning config
- **Next Recommended Skills:** `audit-logging-rbac-service`, `env-secrets-management`, `husky-security-hooks`, `github-actions-ci-cd`.

## Prerequisites & Latest-Version Check

- Redis (or relational/document DB table) for refresh-token family tracking and JTI revocation list.
- Before scaffolding, **verify latest stable versions** of `jose` (preferred modern JWS/JWKS library for Node/Bun/Edge), `helmet`, `argon2` (or `bcryptjs`), `github/codeql-action`, and `gitleaks`.

## Inputs to Confirm

1. **Signing algorithm:** `EdDSA` (Ed25519, compact & fast, default) or `RS256` (broadest legacy/enterprise compatibility).
2. **Client transport:** Web (`HttpOnly; Secure; SameSite=Lax` cookie for refresh token) and/or Mobile (secure keychain + Bearer token).
3. **Allowed CORS origins:** Explicit comma-separated origins per environment (never `*` with credentials).

## Step-by-Step Procedure

### Path A: Greenfield

1. **Key Generation & JWKS Publication:**
   - Generate asymmetric keys per environment (never commit private keys). Assign a unique `kid` (e.g., `auth-2026-q1`).
   - Publish only public JWK fields (`kty`, `crv`/`n`/`e`, `kid`, `use: "sig"`, `alg`) at `GET /.well-known/jwks.json` with `Cache-Control: public, max-age=300`.
2. **Access & Refresh Token Lifecycle:**
   - **Access JWT:** `10m–15m` TTL, claims: `sub`, `iss`, `aud`, `exp`, `iat`, `jti`, `tenant_id`, `roles`. Always pin allowed `algorithms` on verification (reject `alg: "none"`).
   - **Refresh Token:** Opaque high-entropy random token (256-bit) stored hashed (SHA-256) in Redis/DB with `family_id`, `user_id`, `expires_at`, and `used_at`.
   - On `/auth/refresh`: validate hash, mark token used, issue new access + refresh token in the same `family_id`. If an already-used token is replayed, **revoke the entire `family_id`** and log a security event.
   - On `/auth/logout`: revoke `family_id` and optionally add active access `jti` to a short-lived Redis denylist (TTL = remaining `exp`).
3. **Password Hashing & Brute-Force Protection:**
   - Hash passwords with `argon2id` (memory >= 64 MiB, iterations >= 3).
   - Apply strict IP + account rate limiting on `/auth/login`, `/auth/refresh`, and password reset routes.
4. **CORS Allowlist & Security Headers:**
   - Enforce an explicit `CORS_ALLOWED_ORIGINS` allowlist; reject unknown origins with `403`/omitted header.
   - Set `Strict-Transport-Security`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`, and a baseline `Content-Security-Policy`.
5. **Automated Static & Secret Scanning:**
   - Add `.github/workflows/codeql.yml` (`queries: security-and-quality`, weekly schedule + PRs to `main`) and CI `gitleaks` scan.

### Path B: Brownfield

1. **Read-Only Audit:** Inspect existing JWT signing/verification, cookie flags, CORS config, password hashing, and CI workflows. Report critical findings (e.g., `alg` confusion, unrotated refresh tokens, missing `aud`/`iss`, permissive CORS).
2. **Strangler Migration (HS256 → JWKS):** Accept both legacy HS256 and new `EdDSA`/`RS256` tokens during one access-token TTL window while minting only asymmetric tokens; once old tokens expire, remove HS256 verification.

## Owned Files & Environment Contract

- **Owned files:** `src/auth/*`, `src/middleware/security.*`, `.github/workflows/codeql.yml`.
- **Environment contract (`.env.example`):**
  ```env
  JWT_ALG=EdDSA
  JWT_ISSUER=https://auth.example.com
  JWT_AUDIENCE=https://api.example.com
  JWT_ACCESS_TTL=15m
  JWT_REFRESH_TTL=7d
  JWT_PRIVATE_KEY_PEM=
  JWT_KEY_ID=auth-key-1
  JWKS_URI=http://localhost:3000/.well-known/jwks.json
  CORS_ALLOWED_ORIGINS=http://localhost:3001
  COOKIE_SECURE=true
  ```

## Verification & Smoke Tests

```bash
# 1. Verify JWKS exposes only public keys (no private 'd' parameter)
curl -fsS http://localhost:3000/.well-known/jwks.json | tee /dev/stderr | grep -q '"d":' && exit 1 || echo "JWKS public-only OK"

# 2. Verify security headers and CORS rejection for untrusted origin
curl -fsSI http://localhost:3000/health/live | grep -iE "(x-content-type-options|x-frame-options|strict-transport-security)"
curl -sI -H "Origin: https://evil.example.com" http://localhost:3000/health/live | grep -i "access-control-allow-origin" && exit 1 || echo "CORS allowlist OK"

# 3. Verify refresh token replay triggers family revocation (integration test)
pnpm test -- auth.refresh-replay
```

## Common Failure Modes & Rollback

- **Failure Mode:** `ERR_JWKS_NO_MATCHING_KEY` after key rotation.
  - **Mitigation:** Publish the new public key in JWKS **before** switching the signing key, and keep the previous public key published for at least `JWT_ACCESS_TTL + jwks_cache_ttl`.
- **Failure Mode:** Refresh cookies dropped on cross-subdomain web apps.
  - **Mitigation:** Align API and web under the same parent site (e.g., `app.example.com` + `api.example.com`) with `SameSite=Lax; Domain=.example.com; Secure; HttpOnly`.
- **Rollback:** Revert `JWT_KEY_ID` to the previous active key (still in JWKS) or re-enable dual-algorithm verification during brownfield migration.
