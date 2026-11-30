---
name: angular-web-bootstrap
description: "Use when creating, upgrading or containerizing an Angular app: signals, standalone components, interceptors, route guards, runtime config, NgModule or zone.js migration, or a non-root NGINX image."
license: Apache-2.0
metadata:
  department: web-frontends
  requires: agent-working-agreement engineering-contract software-engineering-architecture-patterns identity-provider-auth-contract
  last-verified: "2026-11-29"
---

# Angular Web Application Bootstrap

## Purpose & When to Use
Create or modernize an Angular single-page application that calls the API gateway and uses the shared design tokens, with configuration injected when the container starts.

**It needs a gateway with the login module** of `identity-provider-auth-contract` (cookies, `/api/v1/auth/*`), for example `elysia-api-gateway-bootstrap`. An API that only reads `Authorization: Bearer` cannot serve this app: put such a gateway in front of it first.

## Architecture & Design Pattern Mandate

Before designing or changing code, consult [software-engineering-architecture-patterns](../software-engineering-architecture-patterns/SKILL.md) (architectures, design patterns) and [software-engineering-principles](../software-engineering-principles/SKILL.md), and look for existing code to reuse first.

**Usually fits here:**

- **Feature-based standalone components**: `core/` (infrastructure), `features/<domain>/` (lazy routes), `shared/` (presentational). Trade-off: cross-feature reuse must go through `shared/` or a facade.
- **Dependency Injection** for configuration and adapters.
- **Chain of Responsibility** for HTTP interceptors.
- **Facade** with signals for feature state (**Observer** built in); **Container and Presentational** components.
- **Strangler** for moving off `NgModule`s in an existing app.

**Usually wrong here:** a global store for server data or local state (YAGNI); **micro-frontends** for one team; tokens in script (the login module holds the session).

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
- **Standalone** (default) or **monorepo** (`apps/web-angular`).
- **Greenfield** scaffolds; **Brownfield** adds standalone features beside `NgModule`s and migrates in small steps, each with its reason.

## Handoff Contract
- **Consumes**: `design-tokens-pipeline` CSS (`variables.css`, optional `tailwind-theme.css`), gateway origin and OpenAPI document, cookie session from `identity-provider-auth-contract`.
- **Produces**: application, interceptor and guard with tests, runtime configuration, non-root container.
- **Next Recommended Skills**: `playwright-web-e2e`, `accessibility-testing`, `internationalization`, `deployable-service-contract`, `github-actions-ci-cd`.

## Prerequisites & Latest-Version Check
- `npm view @angular/cli version`, then `npm view @angular/cli@<version> engines` for Node.js.
- Checked on 2026-11-29 by scaffolding Angular 22.3:
  - Vitest is the default runner. `--browsers=ChromeHeadless` is a Karma name and fails unless a Vitest browser provider is installed.
  - New apps contain no `zone.js` (zoneless) and components are `OnPush` by default; `ChangeDetectionStrategy.Default` is deprecated in favour of `Eager`.
  - The root `tsconfig.json` has `"files": []`, so `tsc --noEmit` **passes on broken code**. Use `-p tsconfig.app.json` and `-p tsconfig.spec.json`.
  - There is no `lint` target until you run `ng add angular-eslint`. The output folder is `dist/<name>/browser`.
- On another version, check these points again with `ng <command> --help`.

## Inputs to Confirm

Take the stated default or infer it from the project, state the assumption and continue; ask only when no safe default exists.

1. Topology, package manager, project name in `angular.json`.
2. Single-page app on NGINX (default) or server rendering on Node.js. The container files here are for the first.
3. Styling: tokens with SCSS, Tailwind CSS, or Angular Material themed from tokens.
4. Session: HttpOnly cookies from the login module of `identity-provider-auth-contract` (default). App and gateway share one registrable domain.

## Step-by-Step Procedure

### Greenfield Path
1. **Scaffold**: `NG_CLI_ANALYTICS=false npx @angular/cli@<version> new <name> --style=scss --ssr=false --skip-git --defaults --ai-config none --package-manager=<npm|pnpm>`, then `npx ng add angular-eslint --skip-confirmation`. With pnpm set `packageManager` to the exact version. pnpm 11 refuses to run any script while a dependency's build script is undecided (`ERR_PNPM_IGNORED_BUILDS`). After installing: `perl -pi -e 's/: set this to true or false/: false/' pnpm-workspace.yaml`, read the list, set `true` only for a package that fails without its script, commit the file, and repeat after adding dependencies.
2. **Copy** [assets/src](assets/src) and [assets/public](assets/public). Copy `assets/contract/auth-contract.ts` from `identity-provider-auth-contract` to `src/app/core/auth/`. `main.ts` fetches `/app-config.json` before bootstrap and provides `APP_CONFIG`.
3. **Register** in `app.config.ts`: `provideHttpClient(withInterceptors([apiInterceptor]))` and `provideRouter(routes)`. Add the routes shown in `login.component.ts` and `unavailable.component.ts` and put `canActivate: [authGuard]` on private routes. The guard is convenience: the gateway enforces access.
4. **Session**: paths and the `/me` shape come from `auth-contract.ts`; `load()` refreshes once when only the access cookie expired and fails, instead of reporting a signed-out user, on any other answer than 401 (the guard shows `unavailable`); `logout()` also ends the provider session. When the tab gets focus again the service asks `/me` again, because all tabs share the cookies: after a sign-out or another user elsewhere the page reloads and the guard decides. A second window that is visible without focus learns it at its next focus. Set `AUTH_REDIRECT_URI` of the login module to the gateway's origin and `PUBLIC_BASE_URL` to this app's. The interceptor sends cookies only to the configured gateway origin, refreshes once for parallel 401s, and maps the error envelope to `ApiError`. The gateway needs CORS with credentials for this exact origin and CSRF protection on writes.
5. **Theme**: import `@<scope>/design-tokens/variables.css` in `styles.scss`. Set `document.documentElement.dataset['theme']` only for a saved choice; otherwise the system preference applies.
6. **Feature slice**: `ng generate component features/<domain>/...`; a facade with signals, typed API adapter, lazy `loadComponent`.
7. **Accessibility**: keep angular-eslint's template accessibility rules on; set a route `title` on every route; move focus to the new page's `<h1>` after navigation; use Angular CDK or Angular Aria primitives for dialogs, menus and listboxes. Then apply `accessibility-testing`.
8. **Container**: move `angular.Dockerfile` of [assets/container](assets/container) to `Dockerfile` (no second copy), the other files to `container/`. Set the Node image to the version the project pins (`.node-version`), tag and digest together (`docker buildx imagetools inspect node:<version>-trixie-slim`); without a pin, pin the version of the Dockerfile. Add the `dockerignore` from `deployable-service-contract` plus `node_modules`, `dist`, `.angular`. Keep `10-app-config.sh` executable in Git; a variable added to `NGINX_ENVSUBST_FILTER` needs its check there.
9. **Scripts**: `"typecheck": "tsc --noEmit -p tsconfig.app.json && tsc --noEmit -p tsconfig.spec.json"`. `"test": "ng test --watch=false"`, `"dev": "ng serve"`, `"start": "bash scripts/e2e-server.sh --build-arg APP_NAME=<project name> ."`. Copy [e2e-server.sh](scripts/e2e-server.sh) to `scripts/`, [70-angular.sh](assets/verify.d/70-angular.sh) to `scripts/verify.d/`, and `verify.sh` and `each-package.mjs` (`assets/` of `engineering-contract`) to `scripts/` if missing. The gate finds the workspace by `angular.json`, builds it, and runs typecheck, lint and tests only where no installed gate runs them for that package. Record the runner (`vitest`, `*.spec.ts`, Angular's default) and port 4200 in the manifest.
10. **With other skills**: `typescript-strict-config`'s gate refuses a `tsconfig.json` that selects no files: replace `"files": []` and `"references"` in it by `"include": ["src/**/*.ts"]` and add `"types": ["vitest/globals"]` (the app and spec files override both). `vitest-jest-unit-integration-testing`'s gate needs `@vitest/coverage-v8` and `"test:unit": "ng test --watch=false --reporters=default --reporters=junit --output-file=reports/unit.xml --coverage --coverage-reporters=json-summary && cp coverage/<project name>/coverage-summary.json coverage/"`.

### Brownfield Path
1. **Discover (read-only)**:
   ```bash
   npx ng version; npx ng update    # lists available updates, changes nothing without a package name
   code=(-- ':(exclude,glob)**/node_modules/**' ':(exclude,glob)**/dist/**')   # every workspace
   git grep -lE "@NgModule" "${code[@]}" | wc -l; git grep -lE "implements HttpInterceptor" "${code[@]}"; git grep -nF zone.js -- '*package.json' '*angular.json'
   git grep -nE '"builder"' -- '*angular.json'; git grep -nE "(local|session)Storage.*[tT]oken|bypassSecurityTrust|innerHTML" "${code[@]}" | head -30
   ```
2. **Baseline**: run existing lint, test and build; keep counts. Note which runner is configured: if it is Karma, keep it.
3. **Increment**: new features standalone; import token CSS additively; bridge old services through injection tokens.
4. One at a time, each on its own commit with its reason: `ng update <package>` one major at a time, official migrations (`ng generate @angular/core:standalone`, control flow, signals), Karma to Vitest, zone.js to zoneless. Re-run the baseline after each. An upgrade to 22 changes the change-detection default, so check components that relied on the old one.
5. **Every day**: a new private route gets the guard and a page entry in the accessibility list; new HTTP calls go through `HttpClient`, never raw `fetch`.

## Owned Files & Environment Contract
- **Owns**: `src/**`, `angular.json`, `public/app-config.json` (local defaults only), `container/**`, `scripts/e2e-server.sh`, `scripts/verify.d/70-angular.sh`.
- **Shared**: `Dockerfile` follows `deployable-service-contract`; `.env.example` block between `# >>> angular-web-bootstrap` markers.
- **Environment** (container start): `PORT=4200`, `APP_ENV` (`local`, `test`, `staging`, `production`), `API_BASE_URL` (origin only). Missing or malformed values stop the container. `API_BASE_URL` is an origin, and https in `staging` and `production`. End to end: `E2E_SERVER_COMMAND` (contract name), optional `E2E_SERVER_NAME` (container, default `e2e-web-<PORT>`).

## Verification & Smoke Tests
```bash
npm run typecheck && npm run lint && npm test && npm run build
if grep -q 'onload=' dist/*/browser/index.html; then echo "inline handler breaks the CSP: set optimization.styles.inlineCritical=false"; exit 1; fi
docker build --build-arg APP_NAME=<project name> -t angular-web:local .
bash <deployable-service-contract>/scripts/smoke-image.sh angular-web:local 4200 -e APP_ENV=test -e API_BASE_URL=http://localhost:4000
if docker run --rm --name angular-refused -e APP_ENV=test angular-web:local; then echo "started without API_BASE_URL"; exit 1; fi
if docker run --rm --name angular-refused -e APP_ENV=test -e API_BASE_URL=http://localhost:4000 -e PORT='4200; x' angular-web:local; then echo "started with a bad PORT"; exit 1; fi
```
Then run the container and check that `/deep/link` returns 200, `/missing-ABCDEFGH.js` and `/api/v1/x` return 404, and `/app-config.json` shows the injected values. `docker run --rm --entrypoint ls angular-web:local /usr/share/nginx/html/app-config.json` must fail: local defaults are not in the image.

**End-to-end start command** for `playwright-web-e2e` and `cypress-web-e2e`: `start` builds the image and serves it on `127.0.0.1:$PORT` with the real `/health/*`, CSP and configuration; a broken build, a refused configuration or a sick API never becomes ready. Never use `ng serve` for it: it answers `/health/ready` with the page and 200. An existing project that keeps `start` for `ng serve` sets `E2E_SERVER_COMMAND` to that command instead. With the API: `E2E_SERVER_COMMAND="bash scripts/e2e-server.sh --build-arg APP_NAME=<project name> . -- <command that starts the API>"` and `API_BASE_URL=http://127.0.0.1:4000`. Two origins, sign-in callback: `AUTH_REDIRECT_URI` as in `playwright-web-e2e`.

## Common Failure Modes & Rollback
- **Container exits at once**: configuration is missing or is not an origin; the message names the variable.
- **Readiness 503**: `10-app-config.sh` lost its executable bit, or `APP_NAME` did not match `angular.json`.
- **Blank page after a deploy**: an old tab asked for a removed bundle. The 404 rule makes that visible; reload on chunk-load errors.
- **View does not update**: state changed outside a signal. Use signals or `markForCheck()`.
- **Rollback**: redeploy the previous image digest (ask first); in a brownfield repository point the route back to the old module. Revert only owned paths.
