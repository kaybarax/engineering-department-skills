---
name: nextjs-web-bootstrap
description: "Use when creating, modernizing or auditing a Next.js App Router site: login-protected pages, calling the API gateway, dark mode, runtime config, health checks or a Docker image that runs in every environment."
license: Apache-2.0
metadata:
  department: web-frontends
  requires: agent-working-agreement engineering-contract software-engineering-architecture-patterns identity-provider-auth-contract
  last-verified: "2026-11-29"
---

# Next.js Web Application Bootstrap

## Purpose & When to Use
Create or improve a customer-facing Next.js App Router application that talks to an API gateway and consumes a shared design system. One image runs in every environment. For internal tools use `admin-dashboard-bootstrap`.

## Architecture & Design Pattern Mandate

Before designing or changing code, consult [software-engineering-architecture-patterns](../software-engineering-architecture-patterns/SKILL.md) (architectures, design patterns) and [software-engineering-principles](../software-engineering-principles/SKILL.md), and look for existing code to reuse first.

**Usually fits here:**

- **Server and Client Components, feature-based**: features in `src/features/<domain>/`, React Server Components by default, `'use client'` only at interactive leaves. Trade-off: request-time data needs `<Suspense>` boundaries.
- **BFF**: the browser calls its own origin; a route handler forwards to the gateway. Tokens stay in HttpOnly cookies and no URL is compiled into the bundle. Trade-off: one extra network hop.
- **Data access layer as Proxy** (defence in depth): authorization happens next to the data (`requireSession()`), never only in `proxy.ts` or a layout.
- **Islands / static first** for content pages.
- **Optimistic Update with rollback** only for reversible effects.

**Usually wrong here:** a global client store for server data (Server Components already hold it); **micro-frontends** for one team; business rules in route handlers (the API owns them).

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
- **Standalone** (default): own repository. **Monorepo**: `apps/web`; add `transpilePackages` for workspace packages that ship TypeScript, and `outputFileTracingRoot` at the workspace root for `standalone` output. **Several services in one repository without a workspace**: `services/<name>` (for example `services/api`, `services/web`), each with its own `package.json`, lockfile, `pnpm-workspace.yaml` and `Dockerfile`; `e2e/` with its own lockfile, `scripts/`, Compose file and manifest stay at the root. CI installs every lockfile it finds; each `verify.d` script starts with `cd services/<name>`.
- **Greenfield** scaffolds everything below. **Brownfield** adds one piece at a time, next to what exists.

## Handoff Contract
- **Consumes**: `ui-web-component-library` or `design-tokens-pipeline` CSS; gateway origin and OpenAPI document; `identity-provider-auth-contract` (token verifier, auth contract, login module).
- **Produces**: application, backend-for-frontend route, health routes, Dockerfile, smoke script.
- **Next Recommended Skills**: `playwright-web-e2e`, `accessibility-testing`, `internationalization`, `deployable-service-contract`, `github-actions-ci-cd`, one deployment skill.

## Prerequisites & Latest-Version Check
- Node.js at the version the installed Next.js requires (`npm view next engines`), and the project's package manager.
- Run `npm view next version`. After installing, read the matching guide in `node_modules/next/dist/docs/` before writing code: it ships with the package and fits the installed version.
- Checked on 2026-11-29 with Next.js 16.4: `middleware.ts` is deprecated and renamed `proxy.ts`; Turbopack is the default bundler, so `webpack`/`resolve.fallback` settings are ignored; the generated lint script is plain `eslint`; `typescript-eslint` accepts TypeScript below 6.1, so do not install TypeScript 7 yet.

## Inputs to Confirm

Take the stated default or infer it from the project, state the assumption and continue; ask only when no safe default exists.

1. Topology, package manager, deployment target.
2. Auth: HttpOnly cookies from the login module of `identity-provider-auth-contract` (default), and where it runs: behind the gateway, or in this app when there is no gateway.
3. Design system package or tokens only; locales (`internationalization`).
4. Optional modules (wallet, realtime) and whether they are switched by runtime flags (`search-analytics-feature-flags`).

## Step-by-Step Procedure

### Greenfield Path
1. **Scaffold** with the pinned version you looked up: `npx create-next-app@<version> web --ts --eslint --tailwind --app --src-dir --import-alias '@/*' --use-<npm|pnpm> --disable-git --yes`. Its `.gitignore` ignores `.env*`, which hides `.env.example` from every clone: `printf '!.env.example\n' >> .gitignore`, then `git check-ignore -q --no-index .env.example` must exit 1. Merge the keys of [next.config.ts](assets/next.config.ts) into the generated one; keep generated keys such as `cacheComponents` and `turbopack.rules`.
2. **Copy** [assets/src](assets/src) into `src/`. Copy `assets/typescript/token-verifier.ts` and `assets/contract/auth-contract.ts` from `identity-provider-auth-contract` to `src/lib/auth/`. Install `jose` and `server-only`. With pnpm set `packageManager` to the exact version (`npm pkg set packageManager="pnpm@$(pnpm -v)"`). pnpm 11 refuses to run any script while a dependency's build script is undecided (`ERR_PNPM_IGNORED_BUILDS`). After installing: `perl -pi -e 's/: set this to true or false/: false/' pnpm-workspace.yaml`, read the list, set `true` only for a package that fails without its script, commit the file, and repeat after adding dependencies.
3. **Auth**
   - `src/lib/server/session.ts`: call `requireSession()` or `requireRole()` in every protected page, Server Action, Route Handler and data function. With Cache Components put the call inside `<Suspense>`; a signed-out visitor then gets a 200 shell plus a client redirect, so never render private data outside it.
   - `src/proxy.ts`: list protected prefixes. It only checks that a cookie exists, to redirect early.
   - The cookie name is `AUTH_COOKIE_NAME`, read in one function (`authCookieName`); set it to the same value at the gateway.
   - `/login` is the sign-in page: it continues an existing session, otherwise links to `/api/v1/auth/login`. `safeReturnPath` accepts only a path on this origin. `signOut()` ends the session here and at the provider.
   - No gateway: mount the login module with its `adapters/next-route.ts`; it needs `ioredis` and `openid-client`. Copy [auth-ready.ts](assets/optional/login-module/auth-ready.ts) to `src/lib/server/` and add `auth: authReady` to `checks` in `src/lib/server/readiness.ts`, so `/health/ready` is 503 without auth configuration, session store or provider; the smoke script fails if this is missing.
4. **API calls**: the browser uses `api('/items')` from `src/lib/api-client.ts`. Server components call the gateway with `apiBaseUrl()` and the cookie token. The backend-for-frontend route forwards an allowlist of headers, so `x-user-id` and similar are dropped, and rejects cross-site writes. It sends the visitor's address to the gateway only when `TRUSTED_PROXY_HOPS` says how many proxies in front append to `x-forwarded-for` (0 sends none, because the entry could be forged). It times out at 30 s; give streaming endpoints their own route.
5. **Runtime configuration**: never use `NEXT_PUBLIC_*` for anything that differs between environments, because `next build` freezes it. Add browser-visible values to `publicConfig()` and read `/runtime-config`.
6. **Theme**: import `@<scope>/design-tokens/variables.css` and `tailwind-theme.css` in `globals.css`. Without `data-theme` the system preference applies with no script. For a saved choice follow `preventing-flash-before-hydration.md` in the bundled docs: inline script plus `suppressHydrationWarning` on `<html>`.
7. **Accessibility**: `<html lang>`, one `<main>`, one `<h1>` per page, a skip link, labels tied to inputs, form errors linked with `aria-describedby` and announced, focus moved on dialog open and close, no removed focus outlines. Then apply `accessibility-testing`.
8. **Tests**: install Vitest for units (`*.test.ts`). Async Server Components are covered by end-to-end tests. Add scripts: `"typecheck": "next typegen && tsc --noEmit"`, `"test": "vitest run"`.
9. **Container**: copy [nextjs.Dockerfile](assets/nextjs.Dockerfile) to `Dockerfile` and the `dockerignore` from `deployable-service-contract`, adding `node_modules` and `.next`.
10. **Wire checks**: copy [smoke.sh](scripts/smoke.sh) to `scripts/`, add `scripts/verify.d/50-web-smoke.sh` that builds and runs it. Record service, port 3000 and evidence in the manifest.

### Brownfield Path
1. **Discover (read-only)**:
   ```bash
   cat package.json next.config.* 2>/dev/null; ls app src/app pages src/pages middleware.* src/middleware.* proxy.* src/proxy.* 2>/dev/null
   grep -rnE "NEXT_PUBLIC_[A-Z_]+" --include='*.ts' --include='*.tsx' --include='*.js' . --exclude-dir=node_modules --exclude-dir=.next | head -50
   grep -rnE "localStorage.*[tT]oken|dangerouslySetInnerHTML|use server" src app 2>/dev/null | head -50
   ```
2. **Baseline**: run the existing lint, typecheck, test and build scripts; keep exit codes and counts.
3. **Report before changing**: protected routes and Server Actions without their own check; tokens in `localStorage`; environment values baked at build; major-version gap.
4. **Increment**: health routes, then the backend-for-frontend next to existing fetchers, then one feature at a time. For a major upgrade, when the task needs it, run the official codemod (for example `npx @next/codemod@<version> middleware-to-proxy .`) on its own commit and state the reason.
5. **Every day**: a new protected page or Server Action needs `requireSession()` and a test that calls it signed out; a new page goes into the accessibility page list.

## Owned Files & Environment Contract
- **Owns**: `src/app/**`, `src/features/**`, `src/lib/**`, `src/proxy.ts`, `next.config.*`, `scripts/smoke.sh`, `scripts/verify.d/50-web-smoke.sh`.
- **Shared**: `Dockerfile` follows `deployable-service-contract`; `.env.example` block between `# >>> nextjs-web-bootstrap` markers.
- **Environment**: `PORT=3000`, `APP_ENV`, `API_BASE_URL=http://localhost:4000` (server only, origin without path), `CORS_ALLOWED_ORIGINS`, `AUTH_ISSUER`, `AUTH_AUDIENCE`, `AUTH_JWKS_URL`, `AUTH_COOKIE_NAME=access_token`, `TRUSTED_PROXY_HOPS=0`.

## Verification & Smoke Tests
```bash
npm run typecheck && npm run lint && npm test && npm run build   # or the project's package manager
bash scripts/smoke.sh . 3999        # starts the built server and a stub gateway, checks 22 behaviours (25 with the login module in this app), stops both; third argument: a protected path, default the first in src/proxy.ts
docker build -t web:local .
bash <deployable-service-contract>/scripts/smoke-image.sh web:local 3000 -e API_BASE_URL=<reachable gateway or stub>
```
Expect all `PASS`. Also request a protected page with an invalid cookie and confirm the response contains no private data.

## Common Failure Modes & Rollback
- **Wrong API URL after promotion**: a `NEXT_PUBLIC_*` value was frozen at build. Move it to `publicConfig()`.
- **Node built-in in a client bundle**: the import crossed a client boundary. Mark the module `import 'server-only'`, load it with `next/dynamic`, or use `turbopack.resolveAlias`; do not stub it blindly.
- **`Date.now()` error while prerendering**: something reads the clock before `await connection()`; `getSession()` already awaits it.
- **Hydration mismatch**: no `localStorage`, time zone or `Date.now()` during render.
- **403 `CSRF_REJECTED`**: the client sent neither `Sec-Fetch-Site: same-origin` nor an `Origin` in `CORS_ALLOWED_ORIGINS`.
- **Rollback**: redeploy the previous image digest (ask first). Optional modules are switched off through runtime flags, never through build-time variables. In the repository, revert only the owned paths above.
