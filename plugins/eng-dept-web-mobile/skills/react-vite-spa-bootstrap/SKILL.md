---
name: react-vite-spa-bootstrap
description: "Use when creating, modernizing or containerizing a client-side React app without SSR: Vite, React Router or TanStack Router, TanStack Query, cookie session, runtime config, static hosting, or leaving Create React App."
license: Apache-2.0
metadata:
  department: web-frontends
  requires: agent-working-agreement engineering-contract software-engineering-architecture-patterns identity-provider-auth-contract
  last-verified: "2026-11-29"
---

# React Single-Page Application Bootstrap (Vite)

## Purpose & When to Use
Create or modernize a React single-page app that calls the API gateway, holds no tokens, takes its configuration when the container starts, and ships as one image for every environment. For server rendering or server components use `nextjs-web-bootstrap`.

**It needs a gateway with the login module** of `identity-provider-auth-contract` (cookies, `/api/v1/auth/*`), for example `elysia-api-gateway-bootstrap`. An API that only reads `Authorization: Bearer` cannot serve this app: put such a gateway in front of it first.

## Architecture & Design Pattern Mandate

Before designing or changing code, consult [software-engineering-architecture-patterns](../software-engineering-architecture-patterns/SKILL.md) (architectures, design patterns) and [software-engineering-principles](../software-engineering-principles/SKILL.md), and look for existing code to reuse first.

**Usually fits here:**

- **Feature-based folders with thin routes**: `app/` (routes, layout), `features/<domain>/` (lazy pages), `lib/` (infrastructure without UI). Trade-off: shared feature code must move to `lib/`.
- **Server-State Cache** (TanStack Query), no global client store until something needs one.
- **BFF for the session**: the login module at the gateway sets HttpOnly cookies. Rejected: tokens in script, because any injected script could read them.
- **Runtime configuration** instead of build-time variables, so one image is promoted.
- **Dependency Injection** at one composition root (`lib/services.ts`) and one function that calls `fetch` (`lib/http.ts`, a **Facade**): swapping the router or the query library leaves both alone.

Alternatives and when they win (framework mode, TanStack Router, Next.js): [routers.md](references/routers.md). Apply its table first and state the choice.

**Usually wrong here:** Redux-style unidirectional data flow for server data (two sources of truth); **micro-frontends** for one team; a `fetch` call outside `lib/http.ts`.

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
- **Standalone** (default), **`services/<name>`** or **monorepo** (`apps/web`). In a monorepo the container build needs the workspace: give the Dockerfile the repository root as context and adjust its `COPY` lines.
- **Greenfield** scaffolds everything below. **Brownfield** adds one piece at a time.

## Handoff Contract
- **Consumes**: gateway origin and OpenAPI document, login module and `auth-contract.ts` of `identity-provider-auth-contract`, optional `ui-web-component-library` or `design-tokens-pipeline` CSS.
- **Produces**: application, API client and session with tests, runtime configuration, non-root container, smoke script.
- **Next Recommended Skills**: `playwright-web-e2e`, `accessibility-testing`, `internationalization`, `error-monitoring`, `deployable-service-contract`, `github-actions-ci-cd`.

## Prerequisites & Latest-Version Check
- `for p in vite create-vite react react-router @tanstack/react-query @vitejs/plugin-react vitest jsdom; do npm view "$p" name version engines.node; done`
- Checked on 2026-11-29 by scaffolding: `create-vite` 9.4.0, Vite 8.4.0, React 19.3.1, React Router 8.5.3 (needs Node 22.22), TanStack Query 5.108.4, Vitest 5.1.2, jsdom 31.0.1 (needs Node 22.22.2), TypeScript 6.0.3.
  - New React templates use Oxlint unless `--eslint` is given.
  - The scaffold's root `tsconfig.json` has `"files": []`, so `tsc --noEmit` **passes on broken code** and the type-check gate rejects it. The shipped `tsconfig.json` replaces all three files.
  - React Router ships its docs in `node_modules/react-router/docs/`. Read those: they fit the installed version.
  - `typescript-eslint` accepts TypeScript below 6.1.
- The code uses `URL.parse` and `AbortSignal.any` (all current browsers since 2024). Older browsers need a polyfill.

## Inputs to Confirm

Take the stated default or infer it from the project, state the assumption and continue; ask only when no safe default exists.

1. Topology, package manager, existing router or data library (keep them).
2. Which pages are public, and must any be pre-rendered?
3. Session: cookies from the login module at the gateway (default). App and gateway share one registrable domain.
4. One host for app and API behind an edge, or two origins? Both work without code changes; only `API_BASE_URL` differs.
5. Styling: tokens, component library, or plain CSS.

## Step-by-Step Procedure

### Greenfield Path
1. **Scaffold**: `npm create vite@<version> <name> --yes -- --template react-ts --no-interactive --eslint`, then `npm i -E react-router@<version> @tanstack/react-query@<version>` and `npm i -DE vitest@<version> jsdom@<version> @testing-library/react@<version> @testing-library/dom@<version>`. With pnpm set `packageManager` to the exact version. pnpm 11 refuses to run any script while a dependency's build script is undecided (`ERR_PNPM_IGNORED_BUILDS`). After installing: `perl -pi -e 's/: set this to true or false/: false/' pnpm-workspace.yaml`, read the list, set `true` only for a package that fails without its script, commit the file, and repeat after adding dependencies.
2. **Copy** [assets/src](assets/src), [assets/public](assets/public), [vite.config.ts](assets/vite.config.ts) and [tsconfig.json](assets/tsconfig.json). Copy `assets/contract/auth-contract.ts` from `identity-provider-auth-contract` to `src/lib/auth/`. Delete `src/App.tsx`, `src/App.css`, `src/assets/`, `public/icons.svg`, `tsconfig.app.json`, `tsconfig.node.json`, and replace the demo rules in `src/index.css`. Set the `<title>` and `lang` in `index.html`.
3. **Scripts**: `"typecheck": "tsc --noEmit"`, `"lint": "eslint . --max-warnings 0"`, `"test": "vitest run"`, `"build": "vite build"` (types are checked by the gate), `"start": "bash scripts/e2e-server.sh"`.
4. **With other skills**: `eslint-typescript-setup` replaces `eslint.config.js` (add `reactHooks.configs.flat.recommended` before `prettier`); `typescript-strict-config`: extend its `react.json` and keep `include` and `types` of the shipped file; `vitest-jest-unit-integration-testing`: its `vitest.config.ts` works unchanged, then `"test": "vitest run --project unit"` and its `test:unit`. Tests that need a DOM say so in their first line.
5. **Session**: `lib/auth/session.ts` loads `/me`, refreshes once on 401 and tells three cases apart: signed in, signed out, unknown (provider down or origin refused: error page, session kept). When the tab gets focus again it asks `/me` again, because all tabs share the cookies: after a sign-out elsewhere private content goes away, for another user or tenant the page reloads. A second window that is visible without focus learns it at its next focus. Private routes go below `requireSession` in `app/router.tsx`. It is route middleware, because a parent loader runs beside its children and not on every navigation. It is convenience: the gateway enforces access. `/login` never starts a sign-in by itself, so there is no redirect loop.
6. **Gateway settings** (local): `CORS_ALLOWED_ORIGINS=http://localhost:5173`, `PUBLIC_BASE_URL=http://localhost:5173`, `AUTH_REDIRECT_URI=http://localhost:4000/api/v1/auth/callback`. Register that redirect URI and `http://localhost:5173/` as post-logout URI at the provider. Open the app as `http://localhost:5173`: for cookies `127.0.0.1` is another site.
7. **API calls**: `const { api } = useServices()`, then `api<Item[]>('/items')` inside `useQuery`, or `queryClient.ensureQueryData` in a route loader. It sends cookies only to the gateway's `/api/v1/`, shares one refresh between parallel 401 responses, retries once, times out after 15 s and throws `ApiError`. Never call `fetch` elsewhere. Generated OpenAPI types go in as `T`.
8. **Configuration**: a value that differs between environments goes into `lib/config.ts`, `public/app-config.json` (local default) and `container/10-app-config.sh`, with validation in both. `VITE_*` is compiled into the bundle: public constants only, never a secret or URL.
9. **Accessibility**: every page renders `<Page title>` once: it sets the `h1`, the document title and focus after navigation. Labels tied to inputs, errors announced. No `dangerouslySetInnerHTML` with data. Then apply `accessibility-testing`.
10. **Container**: move `spa.Dockerfile` of [assets/container](assets/container) to `Dockerfile` (no second copy), the other files to `container/`, and copy `dockerignore` of `deployable-service-contract` to `.dockerignore`. Set the Node image to the version the project pins (`.node-version`), tag and digest together (`docker buildx imagetools inspect node:<version>-trixie-slim`); without a pin, pin the version of the Dockerfile. Keep `10-app-config.sh` executable in Git; a variable added to `NGINX_ENVSUBST_FILTER` needs its check there.
11. **Wire checks**: copy [smoke.sh](scripts/smoke.sh) and [e2e-server.sh](scripts/e2e-server.sh) to `scripts/`, [70-react-spa.sh](assets/verify.d/70-react-spa.sh) to `scripts/verify.d/`, and `verify.sh` and `each-package.mjs` (`assets/` of `engineering-contract`) to `scripts/` if missing. The gate finds the app by `public/app-config.json`, builds it, and runs `typecheck`, `lint` and `test` only where no installed gate runs them for that package. Record service, port 5173, runner (`vitest`) and evidence in the manifest.

A new feature: `features/<domain>/<page>.tsx`, one lazy route below `requireSession`, a test that opens it signed out, an entry in the accessibility page list.

### Brownfield Path
1. **Discover (read-only)**:
   ```bash
   node -p "const p=require('./package.json'); JSON.stringify({...p.dependencies,...p.devDependencies,scripts:p.scripts},null,1)"
   git ls-files | grep -E '(vite|webpack|craco|rsbuild)\.config|setupProxy|\.env'
   code=(-- ':(exclude,glob)**/node_modules/**' ':(exclude,glob)**/dist/**' ':(exclude,glob)**/build/**')   # every workspace
   git grep -nE "(local|session)Storage.*([tT]oken|jwt)|dangerouslySetInnerHTML|Authorization.*Bearer" "${code[@]}"
   git grep -nE "(REACT_APP|VITE)_[A-Z0-9_]+" "${code[@]}" | grep -iE "secret|token|key|password|url|https?:" | cut -c1-160
   ```
   Report names of secrets, never values.
2. **Baseline**: existing lint, test and build with exit codes and counts; bundle size (`du -sk` of the output folder).
3. **Report before changing**: tokens readable by script, secrets in the bundle (already public: rotate), `react-scripts`, environment URLs frozen at build, guards that are not enforced by the API.
4. **Increments, each with its reason and its own commit**, baseline after each:
   - health, runtime configuration and CSP in the container. Send the CSP as `Content-Security-Policy-Report-Only` first and read the reports;
   - `lib/` beside the existing fetch calls, one feature at a time;
   - cookies instead of tokens in script. Needs the login module at the gateway first; signs users out once: **stop for a yes**;
   - Create React App to Vite, or a router major: [routers.md](references/routers.md). Keep the router and the test runner while changing the bundler.

## Owned Files & Environment Contract
- **Owns**: `src/**`, `index.html`, `vite.config.ts`, `public/app-config.json` (local defaults only), `container/**`, `scripts/smoke.sh`, `scripts/e2e-server.sh`, `scripts/verify.d/70-react-spa.sh`.
- **Shared**: `Dockerfile` follows `deployable-service-contract`; `tsconfig.json` belongs to `typescript-strict-config` when that is used.
- **Environment** (container start; missing or malformed values stop the container). `.env.example` block:
```dotenv
# >>> react-vite-spa-bootstrap
PORT=5173
APP_ENV=local
API_BASE_URL=http://localhost:4000
# <<< react-vite-spa-bootstrap
```
`API_BASE_URL` is an origin, and https in `staging` and `production`. The local dev server reads `PORT` and `HOST` only; its API origin is in `public/app-config.json`. `E2E_SERVER_COMMAND` (contract name) and the optional `E2E_SERVER_NAME` (container, default `e2e-web-<PORT>`): see below.

## Verification & Smoke Tests
```bash
npm run typecheck && npm run lint && npm test && npm run build          # or the project's package manager
docker build -t spa:local .
bash <deployable-service-contract>/scripts/smoke-image.sh spa:local 5173 -e APP_ENV=test -e API_BASE_URL=http://localhost:4000
if docker run --rm --name spa-refused -e APP_ENV=test spa:local; then echo "started without API_BASE_URL"; exit 1; fi
SMOKE_NAME=<prefix>-smoke bash scripts/smoke.sh spa:local <free port>    # 37 checks: deep links, caching, CSP, configuration, bundle, refused starts (<name>-r1, ...)
```
Show one failing once: change the last entry of `try_files` in `location /` to `=404` (deep link check), add `'unsafe-inline'` to `script-src` (CSP check), replace `refreshing ??=` by `refreshing =` (unit tests). Undo each.

Then in a real browser, signed in through a test provider: after sign-in the deep link opens; `document.cookie`, both storages and IndexedDB hold no token and no request carries `Authorization`; delete only the access cookie and reload data in parallel: exactly one `POST /api/v1/auth/refresh`; sign in as someone else in another tab and come back: the new user, nothing of the old one; stop the provider: error page, not a loop; sign out: the next private page asks again.

**End-to-end start command** for `playwright-web-e2e` and `cypress-web-e2e`: `start` (above) builds the image and serves it on `127.0.0.1:$PORT` with the real `/health/*`, CSP and configuration; a broken build, a refused configuration or a sick API never becomes ready. `vite` and `vite preview` answer 404 on `/health/*`, so they cannot pass for it. With the API: `E2E_SERVER_COMMAND="bash scripts/e2e-server.sh . -- <command that starts the API>"` and `API_BASE_URL=http://127.0.0.1:4000`. Everything before `--` goes to `docker build`.

End-to-end runs with two origins: `playwright-web-e2e` follows `AUTH_REDIRECT_URI`; use `127.0.0.1` for app and gateway everywhere. The sign-in command of `cypress-web-e2e` expects the API on the app's own origin: put an edge (`nginx-reverse-proxy`) in front of both and set `API_BASE_URL`, `PUBLIC_BASE_URL` and `CORS_ALLOWED_ORIGINS` to its origin.

## Common Failure Modes & Rollback
- **Container exits at once**: configuration is missing or is not an origin; the message names the variable. **Readiness 503 or no start**: `10-app-config.sh` lost its executable bit.
- **Blank or error page after a deploy**: an old tab asked for a removed chunk. It gets 404 and the app reloads once; keep the previous assets for a while if users lose form input.
- **Wrong API URL after promotion**: a value was compiled in through `VITE_*`. Move it to the runtime configuration.
- **Signed out at once, cookies not sent**: app and gateway are on different registrable domains, `localhost` is mixed with `127.0.0.1`, or CORS lacks credentials for this exact origin (`NETWORK` in `ApiError`).
- **"Something went wrong" instead of the sign-in page**: refresh was answered 403 or 503. The origin is missing in `CORS_ALLOWED_ORIGINS`, or the provider is down.
- **Sign-in ends on the wrong host or in a loop at the provider**: wrong `PUBLIC_BASE_URL` or `AUTH_REDIRECT_URI` at the login module.
- **Styles missing in the container only**: a library inserts `<style>` elements, which the CSP blocks. Prefer its static CSS; otherwise decide about `style-src` with the user.
- **`Missing script: lint` (or `typecheck`, `test`) in `70-react-spa.sh`**: no other gate covers that check here. Add the script.
- **Two linters**: scaffolded without `--eslint`. Remove the Oxlint config and script.
- **Rollback**: redeploy the previous image digest (ask first). In the repository revert only the owned paths above; in a brownfield project point the route or call back to the old code.
