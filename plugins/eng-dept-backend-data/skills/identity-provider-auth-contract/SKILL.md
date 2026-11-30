---
name: identity-provider-auth-contract
description: "Use when adding login, choosing or connecting an identity provider (Keycloak, Auth0, Entra, Cognito, Zitadel), or verifying JWT access tokens with JWKS in TypeScript, Python or Go."
license: Apache-2.0
metadata:
  department: backend-apis-gateway
  requires: agent-working-agreement engineering-contract software-engineering-architecture-patterns
  last-verified: "2026-11-29"
---

# Identity Provider & Auth Contract

## Purpose & When to Use

Defines who issues tokens, what they contain, and how every service checks them. Ships one tested verifier per language and one login module for browsers, so no service writes its own.

Use it before any service handles logged-in users, or when changing provider. To harden an issuer you already run yourself, use `security-hardening-jwt-auth`. For permissions inside the app, use `audit-logging-rbac-service`.

## Architecture & Design Pattern Mandate

Before designing or changing code, consult [software-engineering-architecture-patterns](../software-engineering-architecture-patterns/SKILL.md) (architectures, design patterns) and [software-engineering-principles](../software-engineering-principles/SKILL.md), and look for existing code to reuse first.

**Usually fits here:**

- **Adopt, do not build.** Default: an existing OpenID Connect provider, managed or self-hosted. Passwords, MFA, recovery and key rotation are its job. Build an issuer only if the user rejects every provider after seeing that list.
- **Hexagonal port with an Adapter.** The app depends on one interface, `TokenVerifier.verify(token) -> Principal`. The JWKS verifier is the adapter. Changing provider changes three variables and, if needed, `mapClaims`; no route changes.
- **BFF-style login as a mountable module** (`Request -> Response`): in the gateway, in the backend-for-frontend or as its own service. The choice is stated to the user and can be changed by wiring. Details: [browser-login.md](references/browser-login.md).
- **Defence in depth: verify in every service**, not only at the gateway. A header such as `x-user-id` is never proof of identity.
- **Fail closed**: fixed algorithm list, invalid is 401, unreachable keys are 503.

**Usually wrong here:** tokens in browser storage (any injected script reads them); a shared HS256 secret (every verifier can also issue); a verifier written per service (DRY for security code).

**Explain as you go:** state the choice and reason at the size `software-engineering-architecture-patterns` gives (a rejected alternative from Significant up), in the reply or where the work is recorded, and continue. Working rule 3, `agent-working-agreement` Approval and every stop named in this skill still need a yes first.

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

Standalone (default): copy the verifier into each service. Monorepo: one package per language, same interface. Greenfield and brownfield paths below.

## Handoff Contract

- **Consumes**: user choice of provider, client types, tenant model, `engineering-manifest.json`.
- **Produces**: recorded `AUTH_ISSUER`, `AUTH_AUDIENCE`, `AUTH_JWKS_URL`, claim mapping, the verifier and its tests in each service, the login module (browser clients), `/me` in one shape everywhere.
- **Next Recommended Skills**: `elysia-api-gateway-bootstrap`, `nestjs-api-bootstrap`, `bun-elysia-api-bootstrap`, `python-fastapi-pydantic-bootstrap`, `go-service-bootstrap`, `realtime-websockets-sse`, `audit-logging-rbac-service`.

## Prerequisites & Latest-Version Check

Tested with `openid-client` 6.9.1, `ioredis` 6.1.0, Keycloak 26.8.2, `jose` 6.2.18, `pyjwt[crypto]` 2.15.1, `github.com/lestrrat-go/jwx/v3` v3.5.0 (with `httprc/v3`). Check the registry for newer releases and security advisories before pinning. Read the provider's own documentation for claim names; they differ.

## Inputs to Confirm

Take the stated default or infer it from the project, state the assumption and continue. **No safe default, so ask once, up front, with a recommendation each:** which provider, where its data may be hosted, one or many tenants, and who may sign in. Meanwhile do what holds under every answer: the verifier and its tests, the port, the comparison table.

1. Provider: already in use, or to be chosen? Hosting region and data-residency limits?
2. Clients: browser, mobile, service-to-service?
3. Tenants: one or many, and which claim names the tenant?
4. Browser clients: where does the login module run (gateway, backend-for-frontend, own service)? State the default and why.
5. Which token is sent to APIs? It must be an **access token** whose `aud` is the API. Never an ID token.

## Step-by-Step Procedure

### Greenfield Path

1. Compare at most three providers on: OIDC discovery, asymmetric signing, custom API audience, tenant and role claims, data residency, export of users, cost. Show the table with a recommendation and its reason. The user chooses the provider, tenancy and data region (Inputs); until then go on with the provider-independent steps 5, 7 and 8. **Stop for a yes** before creating an account, tenant or anything billable; the user does the sign-up and keeps the admin credentials.
2. Read the facts from discovery instead of guessing:
   ```bash
   curl -fsS "$AUTH_ISSUER/.well-known/openid-configuration" | jq '{issuer, jwks_uri, id_token_signing_alg_values_supported, code_challenge_methods_supported}'
   curl -fsS "$(curl -fsS "$AUTH_ISSUER/.well-known/openid-configuration" | jq -er .jwks_uri)" | jq -e '.keys | length > 0 and all(.kty != "oct")'
   ```
   `issuer` must equal `AUTH_ISSUER` character for character, trailing slash included.
3. Flows: browser and mobile use Authorization Code with PKCE (`S256`); services use client credentials. No implicit flow, no password grant.
4. Browser clients: read [browser-login.md](references/browser-login.md), then
   - copy [auth-module](assets/auth-module/) and into its `src/`: [auth-contract.ts](assets/contract/auth-contract.ts), [auth-contract.schema.json](assets/contract/auth-contract.schema.json), [token-verifier.ts](assets/typescript/token-verifier.ts);
   - register at the provider: the exact redirect URI and post-logout URI (`PUBLIC_BASE_URL` + `/`), PKCE `S256` required, refresh-token rotation on, an access token whose `aud` is `AUTH_AUDIENCE`. The user does this and places the client secret;
   - create the session key with `openssl rand -base64 32 | tr '+/' '-_' | tr -d '='` into the secret store, then wire one adapter.

   Mobile clients use the native path in the same file, not these endpoints.
5. Copy the verifier and its test, then wire it as below.

| Language | Verifier | Test | Run |
|---|---|---|---|
| TypeScript (Node, Bun) | [token-verifier.ts](assets/typescript/token-verifier.ts) | [test](assets/typescript/token-verifier.test.ts) | `vitest run` |
| Python | [token_verifier.py](assets/python/token_verifier.py) | [test](assets/python/test_token_verifier.py) | `pytest` |
| Go (package `auth`) | [verifier.go](assets/go/verifier.go) | [test](assets/go/verifier_test.go) | `go test -race ./...` |

6. Narrow `algorithms` to what the provider really signs with. The default list is `EdDSA`, `ES256`, `RS256`; anything else is refused at startup.
7. Every `/me` returns `{sub, tenant_id, roles, scope}` (`toMe`, `to_me`, `Principal.Me()`). Map provider claims to the contract (`tenant_id`, `roles`) with `mapClaims` / `map_claims` / `MapClaims`. Prefer configuring the provider to emit the contract names.
8. Answer 401 for an invalid token and 503 when keys cannot be fetched. Both errors are separate types in every verifier.

### Brownfield Path

1. Find current verification and shared secrets (read-only):
   ```bash
   rg -n "JWT_SECRET|HS256|HS512|jwt\.(verify|decode|sign)|jwtVerify|verify_signature|ParseUnverified|algorithms" -g '!node_modules' -g '!*.lock'
   rg -n "x-user-id|x-user-roles|x-tenant-id" -g '!node_modules'
   ```
2. Report every place that trusts a header, decodes without verifying, accepts HS256, or omits issuer or audience.
3. Migrate without an outage: deploy services that accept old **and** new tokens (two verifiers behind the same interface, chosen by the unverified `iss`, each with its own fixed algorithm list), switch issuing, wait one refresh-token lifetime, remove the old one. **Stop for a yes** before each step that reaches users, and before any change that signs people out.
4. Rotate every shared secret found in the repository or its history; report it, do not print it.

Day to day: key rotation needs no deploy (an unknown `kid` triggers one refetch per 30 seconds). Adding a role needs a provider change and a mapping test.

## Owned Files & Environment Contract

Owned: the verifier file and its test in each service, the auth module directory. `.env.example` block (verifiers need the first three only; no client secret belongs in a verifier):
```dotenv
# >>> identity-provider-auth-contract
AUTH_ISSUER=
AUTH_AUDIENCE=
AUTH_JWKS_URL=
AUTH_COOKIE_NAME=access_token
PUBLIC_BASE_URL=http://localhost:3000
AUTH_REDIRECT_URI=
AUTH_CLIENT_ID=
AUTH_CLIENT_SECRET=
AUTH_CLIENT_AUTH_METHOD=client_secret_post
AUTH_SCOPE=openid
AUTH_AUTHORIZATION_PARAMS=
AUTH_ID_TOKEN_ALG=RS256
AUTH_SESSION_KEY=
AUTH_SESSION_TTL_SECONDS=604800
AUTH_REFRESH_GRACE_SECONDS=10
REDIS_URL=
# <<< identity-provider-auth-contract
```
`AUTH_CLIENT_SECRET_FILE` and `AUTH_SESSION_KEY_FILE` are read too. `CORS_ALLOWED_ORIGINS` adds origins that may send cookie writes. `AUTH_SCOPE` usually needs `offline_access` for a refresh token; `AUTH_AUTHORIZATION_PARAMS` is a query string such as `audience=https://api.example.com`. Changing `AUTH_SESSION_KEY` signs everyone out: **stop for a yes**.

Revocation: JWTs stay valid until `exp`. Keep `AUTH_ACCESS_TTL` short (5 to 15 minutes); for actions that cannot wait, use provider introspection on that route.

## Verification & Smoke Tests

The shipped tests start a real JWKS server and assert rejection of: wrong issuer, audience, signature, `kid` or algorithm, `alg: none`, HS256 signed with the public key, expired, not yet valid, missing or empty `sub`, missing `exp`. They also prove that an unreachable key set is "unavailable" and that forged `kid` values do not flood the provider (Python, Go).

Login module (70 unit tests with a misbehaving provider; then Redis with two replicas, and a real Keycloak in a container). Vitest 5 needs Node 22.12 or newer; `typecheck` runs without and with the DOM types, because the files go into servers and into Next.js:
```bash
npm install && npm run typecheck && npm test
docker run -d --rm --name auth-test-redis -p 127.0.0.1:6390:6379 redis:8-alpine
REDIS_URL=redis://127.0.0.1:6390 npm run test:int; docker stop auth-test-redis
docker create --name auth-test-kc -p 127.0.0.1:18080:8080 quay.io/keycloak/keycloak:26.8.2 start-dev --import-realm
docker cp test/keycloak/import auth-test-kc:/opt/keycloak/data/import && docker start auth-test-kc   # ready after about 20 s
KEYCLOAK_URL=http://127.0.0.1:18080 npx vitest run test/keycloak.int.test.ts; docker rm -f auth-test-kc
```
They cover state and nonce mismatch, PKCE code injection, foreign audience, rogue ID-token key, open redirects, forged Host, evil and missing origin, parallel refresh, replayed and forged handles, logout racing refresh, provider outage. Show one failing once: remove `expectedNonce`, expect failures, restore.

Then, against the real provider in a non-production tenant (token obtained by the user, passed by variable, never printed):
```bash
curl -s -o /dev/null -w '%{http_code}\n' "$API_BASE_URL/api/v1/me"                                         # 401
curl -s -o /dev/null -w '%{http_code}\n' -H "Authorization: Bearer $TOKEN" "$API_BASE_URL/api/v1/me"       # 200
curl -s -o /dev/null -w '%{http_code}\n' -X POST -H 'origin: https://evil.example' -H 'cookie: auth_session=x' "$API_BASE_URL/api/v1/auth/logout"   # 403
curl -s -o /dev/null -w '%{http_code}\n' -H "Authorization: Bearer $TOKEN_OTHER_AUDIENCE" "$API_BASE_URL/api/v1/me"  # 401
```

## Common Failure Modes & Rollback

- **All tokens rejected**: trailing slash in `AUTH_ISSUER`, or the provider issues an opaque or ID token because no API audience was requested.
- **ID tokens accepted**: API audience equals the client ID. Give the API its own audience.
- **Go: key type errors**: JWKS entries without `kid` are refused by design; enable key IDs at the provider.
- **Python event loop stalls**: the verifier blocks while fetching keys; call it through a thread pool (the FastAPI asset does).
- **Login loops**: the cookie is missing on the origin the browser calls (wrong `PUBLIC_BASE_URL` or `AUTH_REDIRECT_URI`), or services reject the token; the log names the reason.
- **`TOKEN_TOO_LARGE`**: the provider puts too many groups or roles into the access token; filter them there.
- **Signed out after minutes**: no refresh token was issued; add the provider's scope to `AUTH_SCOPE`.
- **Rollback**: restore the previous verifier file and the three variables. Tokens issued meanwhile stay valid until `exp`.
