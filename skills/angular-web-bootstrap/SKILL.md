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

## Architecture & Design Pattern Mandate
Consult [software-engineering-architecture-patterns](../software-engineering-architecture-patterns/SKILL.md) and tell the user which patterns you use and why:
- **Feature-sliced standalone components**: `core/` (infrastructure), `features/<domain>/` (lazy routes), `shared/` (presentational). Trade-off: cross-feature reuse must go through `shared/` or a facade.
- **Dependency injection** for configuration and adapters, **chain of responsibility** for HTTP, **facade with signals** for feature state, **container/presentational** components.

<!-- working-rules:start -->
## Working Rules

These apply to every step below. Full version: `agent-working-agreement`.

1. **Look it up.** Take versions, flags, API names, config keys and addresses from current official docs or the installed tool's `--help`, never from memory. Cannot confirm it? Say so.
2. **Read before writing.** Detect the package manager, conventions and existing files first. Never overwrite an existing file without showing the diff.
3. **Stop for a yes** before anything destructive, costly, public, or aimed at a shared or production system. Show the exact command and target first.
4. **Prove it.** Report the command, its exit code and the relevant output. "No tests found" is a failure.
5. **When a check fails, fix the cause or stop and report.** Never skip, delete, weaken or quarantine a test, lower a threshold, or bypass a hook to get a pass.
6. **Undo only your own changes.** Never use `git checkout -- .`, `git reset --hard` or `git clean` as rollback.
7. **Use the shared contract** in `engineering-contract` for ports, health paths, env names, auth, errors and file ownership. Read `engineering-manifest.json` first if present and record what you did in it.
8. **Apply the principles** in `software-engineering-principles` to code you write or review: correct and safe first, then the simplest thing that meets the requirement (KISS, YAGNI), then SOLID and DRY where a concrete cost justifies them.
<!-- working-rules:end -->

## Topology & Execution Mode
- **Standalone** (default) or **monorepo** (`apps/web-angular`).
- **Greenfield** scaffolds; **Brownfield** adds standalone features beside `NgModule`s and migrates in approved steps.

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
1. Topology, package manager, project name in `angular.json`.
2. Single-page app on NGINX (default) or server rendering on Node.js. The container files here are for the first.
3. Styling: tokens with SCSS, Tailwind CSS, or Angular Material themed from tokens.
4. Session: HttpOnly cookies from the login module of `identity-provider-auth-contract` (default). App and gateway share one registrable domain.

## Step-by-Step Procedure

### Greenfield Path
1. **Scaffold**: `NG_CLI_ANALYTICS=false npx @angular/cli@<version> new <name> --style=scss --ssr=false --skip-git --defaults --ai-config none --package-manager=<npm|pnpm>`, then `npx ng add angular-eslint --skip-confirmation`. With pnpm set `packageManager` to the exact version. pnpm 11 refuses to run any script while a dependency's build script is undecided (`ERR_PNPM_IGNORED_BUILDS`). After installing: `perl -pi -e 's/: set this to true or false/: false/' pnpm-workspace.yaml`, read the list, set `true` only for a package that fails without its script, commit the file, and repeat after adding dependencies.
2. **Copy** [assets/src](assets/src) and [assets/public](assets/public). Copy `assets/contract/auth-contract.ts` from `identity-provider-auth-contract` to `src/app/core/auth/`. `main.ts` fetches `/app-config.json` before bootstrap and provides `APP_CONFIG`.
3. **Register** in `app.config.ts`: `provideHttpClient(withInterceptors([apiInterceptor]))` and `provideRouter(routes)`. Add the routes shown in `login.component.ts` and `unavailable.component.ts` and put `canActivate: [authGuard]` on private routes. The guard is convenience: the gateway enforces access.
4. **Session**: paths and the `/me` shape come from `auth-contract.ts`; `load()` refreshes once when only the access cookie expired and fails, instead of reporting a signed-out user, on any other answer than 401 (the guard shows `unavailable`); `logout()` also ends the provider session. Set `AUTH_REDIRECT_URI` of the login module to the gateway's origin and `PUBLIC_BASE_URL` to this app's. The interceptor sends cookies only to the configured gateway origin, refreshes once for parallel 401s, and maps the error envelope to `ApiError`. The gateway needs CORS with credentials for this exact origin and CSRF protection on writes.
5. **Theme**: import `@<scope>/design-tokens/variables.css` in `styles.scss`. Set `document.documentElement.dataset['theme']` only for a saved choice; otherwise the system preference applies.
6. **Feature slice**: `ng generate component features/<domain>/...`; a facade with signals, typed API adapter, lazy `loadComponent`.
7. **Accessibility**: keep angular-eslint's template accessibility rules on; set a route `title` on every route; move focus to the new page's `<h1>` after navigation; use Angular CDK or Angular Aria primitives for dialogs, menus and listboxes. Then apply `accessibility-testing`.
8. **Container**: copy [assets/container](assets/container) to `container/`, use `angular.Dockerfile` as `Dockerfile`, add the `dockerignore` from `deployable-service-contract` plus `node_modules`, `dist`, `.angular`. Keep `10-app-config.sh` executable in Git.
9. **Scripts**: `"typecheck": "tsc --noEmit -p tsconfig.app.json && tsc --noEmit -p tsconfig.spec.json"`. Add `scripts/verify.d/50-angular.sh` with typecheck, lint, test and build. Record the runner (`vitest`, `*.spec.ts`, Angular's default) and port 4200 in the manifest.

### Brownfield Path
1. **Discover (read-only)**:
   ```bash
   npx ng version; npx ng update    # lists available updates, changes nothing without a package name
   grep -rlE "@NgModule" src | wc -l; grep -rlE "implements HttpInterceptor" src; grep -n "zone.js" package.json angular.json
   grep -nE '"builder"' angular.json; grep -rnE "localStorage.*[tT]oken|bypassSecurityTrust|innerHTML" src | head -30
   ```
2. **Baseline**: run existing lint, test and build; keep counts. Note which runner is configured: if it is Karma, keep it.
3. **Increment**: new features standalone; import token CSS additively; bridge old services through injection tokens.
4. **Ask first**, one at a time and each on its own commit: `ng update <package>` one major at a time, official migrations (`ng generate @angular/core:standalone`, control flow, signals), Karma to Vitest, zone.js to zoneless. Re-run the baseline after each. An upgrade to 22 changes the change-detection default, so check components that relied on the old one.
5. **Every day**: a new private route gets the guard and a page entry in the accessibility list; new HTTP calls go through `HttpClient`, never raw `fetch`.

## Owned Files & Environment Contract
- **Owns**: `src/**`, `angular.json`, `public/app-config.json` (local defaults only), `container/**`, `scripts/verify.d/50-angular.sh`.
- **Shared**: `Dockerfile` follows `deployable-service-contract`; `.env.example` block between `# >>> angular-web-bootstrap` markers.
- **Environment** (container start): `PORT=4200`, `APP_ENV` (`local`, `test`, `staging`, `production`), `API_BASE_URL` (origin only). Missing or malformed values stop the container.

## Verification & Smoke Tests
```bash
npm run typecheck && npx ng lint && npx ng test --watch=false && npx ng build
if grep -q 'onload=' dist/*/browser/index.html; then echo "inline handler breaks the CSP: set optimization.styles.inlineCritical=false"; exit 1; fi
docker build --build-arg APP_NAME=<project name> -t angular-web:local .
bash <deployable-service-contract>/scripts/smoke-image.sh angular-web:local 4200 -e APP_ENV=test -e API_BASE_URL=http://localhost:4000
if docker run --rm -e APP_ENV=test angular-web:local; then echo "started without API_BASE_URL"; exit 1; fi
```
Then run the container and check that `/deep/link` returns 200, `/missing-ABCDEFGH.js` and `/api/v1/x` return 404, and `/app-config.json` shows the injected values. `docker run --rm --entrypoint ls angular-web:local /usr/share/nginx/html/app-config.json` must fail: local defaults are not in the image.

## Common Failure Modes & Rollback
- **Container exits at once**: configuration is missing or is not an origin; the message names the variable.
- **Readiness 503**: `10-app-config.sh` lost its executable bit, or `APP_NAME` did not match `angular.json`.
- **Blank page after a deploy**: an old tab asked for a removed bundle. The 404 rule makes that visible; reload on chunk-load errors.
- **View does not update**: state changed outside a signal. Use signals or `markForCheck()`.
- **Rollback**: redeploy the previous image digest (ask first); in a brownfield repository point the route back to the old module. Revert only owned paths.
