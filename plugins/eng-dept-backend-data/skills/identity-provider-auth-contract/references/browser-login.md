# Browser login module

Pattern: **backend for frontend with a ports-and-adapters module**. The module is one function, `Request -> Response`, so where it runs is a wiring choice, not a rewrite. Trade-off: it holds server-side sessions, so production needs Redis.

## Endpoints

| Path | Method | Token check | Result |
|---|---|---|---|
| `/api/v1/auth/login?return_to=/path` | GET, navigation | none | 303 to the provider |
| `/api/v1/auth/callback` | GET, navigation | none | 303 to `PUBLIC_BASE_URL` + path, or to `/login?error=<code>` |
| `/api/v1/auth/refresh` | POST, cookie + origin | none | 204 and new cookies; 401 ends the session; 503 keeps it |
| `/api/v1/auth/logout` | POST, cookie + origin | none | 200 `{logout_url}`; the client navigates there when it is not null |
| `/api/v1/auth/me` | GET, cookie or Bearer | yes | 200 `Me`, 401, 503 |

Error codes for `/login`: `access_denied`, `state_mismatch`, `login_failed`, `provider_unavailable`. The sign-in page of every web app is `/login`; end-to-end tests go there. Bodies: [auth-contract.schema.json](../assets/contract/auth-contract.schema.json). TypeScript copies [auth-contract.ts](../assets/contract/auth-contract.ts); Python uses `to_me`, Go uses `Principal.Me()`.

## Where it runs

| Place | Choose when | Wire |
|---|---|---|
| Inside the gateway (default when there is one) | one process less to run | copy `src/` to the gateway's `src/auth/`; `createApp({ ..., authHandler: authModuleFromEnv(process.env, redis).handle })` |
| Inside the Next.js backend-for-frontend (default without a gateway) | one web app and one API | [next-route.ts](../assets/auth-module/adapters/next-route.ts) |
| Own service | the gateway must not hold the client secret, or is not TypeScript | [bun-service.ts](../assets/auth-module/adapters/bun-service.ts), port 3019, record it in the manifest; `GATEWAY_ROUTES=/api/v1/auth=http://auth:3019` |

Log lines: pass the service's own log as the third argument of `authModuleFromEnv`; without one they carry `OTEL_SERVICE_NAME`, or `auth` when that is unset.

Moving it later changes wiring only: paths, cookies and session data stay. One instance serves one app origin and one redirect URI; a second web app (admin) runs a second instance with its own provider client, `AUTH_COOKIE_NAME` and `AUTH_SESSION_KEY`. Cookies are not separated by port, so on localhost two apps need different names.

The browser must see the cookies on the origin it calls: through a same-origin backend-for-frontend set only `PUBLIC_BASE_URL`; when the browser calls a gateway on another subdomain, also set `AUTH_REDIRECT_URI=https://api.example.com/api/v1/auth/callback`, and keep both on one registrable domain.

## Cookies

| Cookie | Holds | Attributes |
|---|---|---|
| `AUTH_COOKIE_NAME` (`access_token`) | access token | `Path=/`, `SameSite=Lax` |
| `auth_session` | signed session handle, rotated on every refresh | `Path=/api/v1/auth`, `SameSite=Strict` |
| `auth_login_<state>` | encrypted state, nonce, PKCE verifier; ten minutes, one use | `Path=/api/v1/auth`, `SameSite=Lax` |

All are `HttpOnly`, without `Domain`, and `Secure` whenever the redirect URI is https; plain http is accepted only for loopback and only in `local` or `test`. The last two carry the `__Secure-` prefix on https. For the first, `AUTH_COOKIE_NAME=__Host-access_token` works on https. Refresh and ID tokens stay in the session store, encrypted.

## Refresh rules

- One refresh per session at a time, across replicas (a Redis lock). Parallel tabs get the same result; the provider sees one call.
- The previous handle is accepted for `AUTH_REFRESH_GRACE_SECONDS` (10). A handle older than that is a replay: the session is deleted, its refresh token revoked, and a security event logged.
- Only `invalid_grant` or a token that fails verification ends a session. A provider outage answers 503 and keeps it.
- The rotated refresh token is stored (with retries) as soon as the provider answers, before the new tokens are checked, and never leaves the server; access token and handle change only after the checks.
- Remaining window: a crash, or a store that stays down, between the provider's answer and that first write loses the rotated token. That user signs in again.
- `security-hardening-jwt-auth` ships rotation for an issuer you run yourself (PostgreSQL). Do not use both for the same token: here the provider issues and rotates.

## Native apps

They never call login, callback, refresh or logout.

1. System browser (`ASWebAuthenticationSession`, Custom Tabs), authorization code with PKCE `S256` and state, straight to the provider. Own public client, no secret.
2. Redirect: a claimed https link, or a private-use scheme in reverse-domain form.
3. Tokens in Keychain or Keystore, this device only. Refresh at the provider's token endpoint, one at a time; store the rotated token before using the new access token. Only `invalid_grant` signs out.
4. The gateway gets `Authorization: Bearer`; `GET /api/v1/auth/me` works the same.
5. Sign-out: revoke the refresh token if the provider offers it, clear the store, forget user data.

Shipped in `react-native-expo-bootstrap` (`oidc.ts`) and `flutter-mobile-bootstrap` (`oidc.dart`).
