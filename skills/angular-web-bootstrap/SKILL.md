---
name: angular-web-bootstrap
description: >-
  Bootstrap or modernize a standalone-component Angular web application using
  Signals, functional HTTP interceptors and route guards, wired to API Gateway
  REST endpoints (/api/v1/*) and Style Dictionary design tokens.
---

# Angular Web Application Bootstrap

## Purpose & When to Use
Use this skill to scaffold or modernize a production Angular web frontend using modern standalone components, Signals, lazy-loaded feature routes, and functional HTTP interceptors wired to an API Gateway (`/api/v1/*`) and design system tokens.

## Architecture & Design Pattern Mandate
Consult [software-engineering-architecture-patterns](../software-engineering-architecture-patterns/SKILL.md) before authoring files, and explicitly state your architectural choices to the user:
- **Architecture**: **Feature-Sliced Standalone Architecture** — organize by domain under `src/app/features/<domain>/` with lazy `loadChildren`/`loadComponent` boundaries, `src/app/core/` for singleton infrastructure (auth, HTTP, config, theme), and `src/app/shared/` for pure presentational UI components.
- **Design Patterns**: **Dependency Injection (DI)** with typed `InjectionToken`s for runtime config and adapters, **Chain of Responsibility** via functional `HttpInterceptorFn` (request ID -> auth bearer -> error normalization -> retry/backoff), **Container / Presentational** using Signals (`input()`, `output()`, `computed()`), and **Facade** services isolating feature state from raw HTTP calls.

## Topology & Execution Mode
- **Topology**: Defaults to **standalone** independent repo (own `angular.json`, `package.json`, multi-stage `Dockerfile` with Nginx SPA or Node SSR, `/health` endpoint, `.env.example`). Supports **monorepo** mode (Nx/pnpm workspace under `apps/web-angular`) when detected.
- **Execution Mode**:
  - **Greenfield**: Scaffolds modern standalone Angular app (`provideRouter`, `provideHttpClient(withInterceptors([...]))`, Signals state, design token integration, auth guards, Dockerfile).
  - **Brownfield**: Audits existing `NgModule` vs. standalone usage, Angular version, RxJS/Signals patterns, and CSS/SCSS setup; reports migration gaps; adds standalone features, functional interceptors, and CSS custom property tokens incrementally without breaking legacy modules.

## Handoff Contract
- **Consumes**:
  - `design-tokens-pipeline` artifacts (`dist/tokens/variables.css`, `tailwind-tokens.js` if Tailwind enabled)
  - API Gateway REST contract (`API_GATEWAY_URL`, `/api/v1/*`, OpenAPI spec)
- **Produces**:
  - Deployable Angular app (`Dockerfile`, `nginx.conf` with `/health` and SPA fallback or SSR server, runtime `env.js` template)
  - Auth/error interceptors, route guards, theme service, and unit + E2E smoke tests
- **Next Recommended Skills**: `playwright-e2e-visual-testing`, `ci-cd-github-actions`.

## Prerequisites & Latest-Version Check
- Node.js LTS (`>= 20`) and `pnpm` (or `npm`).
- **Mandatory version check**: Verify the latest stable `@angular/cli`, `@angular/core`, TypeScript, and zoneless change detection / SSR defaults via web search or `npm view @angular/cli version` before running `ng new`.

## Inputs to Confirm
1. **Topology**: Standalone repo or monorepo (`apps/web-angular`)?
2. **Rendering mode**: Pure SPA (Nginx container) or Angular SSR (Node container)?
3. **Styling**: Design tokens CSS variables + SCSS, Tailwind CSS, or Angular Material themed with design tokens?
4. **Auth flow**: OIDC/OAuth2 PKCE, HttpOnly session cookies, or JWT bearer via Gateway?

## Step-by-Step Procedure

### Greenfield Path
1. **Scaffold Angular workspace**: Run `npx @angular/cli@latest new <app-name> --standalone --routing --style=scss --strict` (enable `--ssr` if SSR chosen).
2. **Wire Design Tokens & Theme Service**:
   - Import `variables.css` from `design-tokens-pipeline` in `src/styles.scss` (and `tailwind-tokens.js` if using Tailwind).
   - Create `core/theme/theme.service.ts` using a Signal (`theme = signal<'light' | 'dark'>(...)`) that syncs `document.documentElement.dataset['theme']` and persists preference safely.
3. **Configure Runtime Environment Injection**:
   - Avoid baking environment URLs into static JS bundles: inject `APP_CONFIG` via `InjectionToken` reading `/assets/env.js` (generated from env vars at container startup) with build-time defaults for local dev.
4. **Build Core HTTP & Auth Layer (`src/app/core/`)**:
   - Register functional interceptors in `app.config.ts`: `correlationIdInterceptor`, `authInterceptor` (attaches token / handles 401 refresh), and `errorInterceptor` (maps Gateway error envelopes).
   - Implement functional `authGuard` (`CanActivateFn`) protecting private feature routes.
5. **Scaffold Feature Slice**: Create `features/<domain>/` with a typed API adapter, Signal-based facade store, smart container component (`ChangeDetectionStrategy.OnPush`), and pure presentational components.
6. **Containerize & Health Check**:
   - Add multi-stage `Dockerfile`: build stage (`pnpm run build`) + runtime stage (`nginx:alpine` non-root with `nginx.conf` serving `GET /health` -> `200 OK`, security headers, immutable asset caching, and SPA `try_files`).

### Brownfield Path
1. **Audit (read-only)**: Inspect `angular.json`, `package.json`, `NgModule` tree, and existing `HttpInterceptor` classes. Produce a conflict/upgrade report.
2. **Incremental modernization**: Introduce new features as standalone components with `ChangeDetectionStrategy.OnPush`; import `variables.css` additively; bridge legacy services via DI tokens without rewriting working modules.

## Owned Files & Environment Contract
- **Owned files**: `src/app/core/**`, `src/app/features/**`, `src/app/shared/**`, `src/styles.scss`, `angular.json`, `Dockerfile`, `nginx.conf`, `public/assets/env.template.js`, `.env.example`.
- **Environment variables** (`.env.example`):
  - `API_GATEWAY_URL=http://localhost:3003`
  - `WS_GATEWAY_URL=ws://localhost:3003`
  - `APP_ENV=development`

## Verification & Smoke Tests
```bash
pnpm run lint
pnpm exec tsc --noEmit
pnpm run test -- --watch=false --browsers=ChromeHeadless
pnpm run build -- --configuration=production
# Container & health check
docker build -t angular-web:local .
docker run -d --rm -p 8080:8080 -e API_GATEWAY_URL=http://localhost:3003 --name ng-smoke angular-web:local
curl -fsS http://localhost:8080/health && docker stop ng-smoke
```

## Common Failure Modes & Rollback
- **Hardcoded build-time API URLs failing across dev/staging/prod**: Always render `env.js` at container entrypoint via `envsubst` rather than rebuilding the Angular bundle per environment.
- **NG0100 / excessive change detection**: Enforce `ChangeDetectionStrategy.OnPush` and Signals on all new components.
- **Rollback**: Redeploy previous container image tag; in brownfield repos, route traffic back to legacy `NgModule` paths via router config.
