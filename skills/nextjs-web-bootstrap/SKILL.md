---
name: nextjs-web-bootstrap
description: >-
  Bootstrap or modernize a production Next.js App Router web application wired
  to a design system and API Gateway REST endpoints (/api/v1/*), with auth flows,
  FOUC-free theme switching, optional WalletConnect, health endpoint, and Docker/Vercel configs.
---

# Next.js Web Application Bootstrap

## Purpose & When to Use
Use this skill to create a customer-facing Next.js App Router web application consuming an API Gateway (`/api/v1/*`) and a shared design system. Ready for containerized deployment (Docker standalone output on any cloud/VPS) or Vercel.

## Architecture & Design Pattern Mandate
Consult [software-engineering-architecture-patterns](../software-engineering-architecture-patterns/SKILL.md) before authoring files, and explicitly state your architectural choices to the user:
- **Architecture**: **Feature-Sliced / Server-First App Router Architecture** — co-locate feature UI, validation schemas, and API hooks under `src/features/<domain>/`; default to React Server Components (RSC) and push `'use client'` boundaries to interactive leaves.
- **Design Patterns**: **Container / Presentational (Server / Client Components)** for clean data/UI separation, **Facade / Adapter** for the typed Gateway REST client (consistent error envelopes, auth headers, trace propagation), **Proxy / Middleware** (`middleware.ts`) for route protection, and **Optimistic UI with Rollback** for snappy mutations.

## Topology & Execution Mode
- **Topology**: Defaults to **standalone** independent service repo (own `package.json`, `Dockerfile`, `.env.example`, `/api/health`, CI workflow). Supports **monorepo** mode (`apps/web`) with `transpilePackages` for workspace libraries when detected.
- **Execution Mode**:
  - **Greenfield**: Scaffolds Next.js App Router, design system integration, typed Gateway client, auth flows, theme switching, optional Web3/WalletConnect provider, `/api/health`, Dockerfile, and Playwright smoke tests.
  - **Brownfield**: Audits existing `app/` or `pages/` router, Next.js version, auth mechanism, and CSS setup; reports gaps/conflicts; adopts App Router features, Gateway client, and design tokens incrementally via Strangler Fig routes.

## Handoff Contract
- **Consumes**:
  - `ui-web-component-library` (or `design-tokens-pipeline` CSS/Tailwind artifacts)
  - API Gateway REST contract (`NEXT_PUBLIC_API_GATEWAY_URL`, `/api/v1/*`, OpenAPI spec)
- **Produces**:
  - Deployable Next.js App Router service (`Dockerfile` with `output: 'standalone'`, optional `vercel.json`)
  - Health endpoint (`GET /api/health`), `.env.example`, auth flows, theme switcher, and unit + Playwright smoke tests
- **Next Recommended Skills**: `playwright-e2e-visual-testing`, `opentelemetry-jaeger-observability`, `ci-cd-github-actions`.

## Prerequisites & Latest-Version Check
- Node.js LTS (`>= 20`), `pnpm`, and target API Gateway URL (or mock server via MSW).
- **Mandatory version check**: Verify latest stable `next`, `react`, `react-dom`, `tailwindcss`, `zod`, and (if enabled) `@walletconnect/ethereum-provider` or `wagmi`/`viem` versions on the web before scaffolding.

## Inputs to Confirm
1. **Topology**: Standalone repo or monorepo (`apps/web`)?
2. **Design system**: Consume `ui-web-component-library` or `design-tokens-pipeline` directly?
3. **Auth strategy**: HttpOnly session cookies via Gateway BFF, JWT bearer + refresh, or OAuth/OIDC?
4. **Optional features**: Enable Web3/WalletConnect provider? Enable browser OpenTelemetry tracing?
5. **Deployment target**: Containerized (`Dockerfile` standalone for any cloud/VPS), Vercel, or both?

## Step-by-Step Procedure

### Greenfield Path
1. **Scaffold Next.js App Router**: Initialize with TypeScript strict mode, `src/app/` layout, and `next.config.mjs` configured with `output: 'standalone'` (for lean Docker images) and `transpilePackages` (if consuming workspace UI packages).
2. **Wire Design System & FOUC-Free Theme Switching**:
   - Import design tokens (`variables.css`) and UI library stylesheet in `src/app/layout.tsx`.
   - Inject a minimal blocking script or cookie-backed `data-theme` attribute on `<html>` so `light`/`dark`/brand themes render on SSR with zero flash of unstyled content.
3. **Build Typed Gateway API Client (`src/lib/api-client.ts`)**:
   - Validate public/server env vars at startup with `zod`.
   - Route all REST calls to `${NEXT_PUBLIC_API_GATEWAY_URL}/api/v1/*` with correlation/trace headers, typed `ApiError` normalization, and automatic 401 refresh/redirect handling.
4. **Implement Auth Flows & Route Protection**:
   - Scaffold `/login`, `/register`, and `/logout` routes with Zod-validated forms.
   - Add `src/middleware.ts` to protect authenticated routes and attach security headers (CSP, `X-Frame-Options`, `Referrer-Policy`).
5. **Optional WalletConnect / Web3 Adapter**: Isolate wallet providers behind a lazy-loaded client boundary (`src/features/wallet/`) gated by `NEXT_PUBLIC_ENABLE_BLOCKCHAIN=true` so non-Web3 pages pay zero bundle cost.
6. **Add Health Endpoint & Deployment Artifacts**:
   - Create `src/app/api/health/route.ts` returning `{ status: 'ok', service, version, timestamp }` (200 OK).
   - Add multi-stage `Dockerfile` (non-root `nextjs` user, `.next/standalone` + `.next/static`) and optional `vercel.json`.

### Brownfield Path
1. **Audit (read-only)**: Inspect `next.config.*`, `pages/` vs. `app/`, auth cookies/tokens, and existing API fetchers. Report breaking upgrades or CSS conflicts.
2. **Incremental integration**: Add `/api/health`, env validation, and the typed Gateway client alongside existing fetchers; migrate routes one feature at a time while keeping existing tests green.

## Owned Files & Environment Contract
- **Owned files**: `src/app/**`, `src/features/**`, `src/lib/api-client.ts`, `src/middleware.ts`, `next.config.*`, `Dockerfile`, `.env.example`, `e2e/smoke.spec.ts`.
- **Environment variables** (`.env.example`):
  - `NEXT_PUBLIC_API_GATEWAY_URL=http://localhost:3003`
  - `NEXT_PUBLIC_WS_GATEWAY_URL=ws://localhost:3003`
  - `NEXT_PUBLIC_ENABLE_BLOCKCHAIN=false`
  - `NEXT_PUBLIC_WALLETCONNECT_PROJECT_ID=` (optional)
  - `NEXT_PUBLIC_OTEL_EXPORTER_OTLP_ENDPOINT=` (optional)

## Verification & Smoke Tests
```bash
pnpm run typecheck
pnpm run lint
pnpm run test
pnpm run build
# Runtime & health smoke check
pnpm run start &
curl -fsS http://localhost:3000/api/health
# Container build check
docker build -t web-app:local .
```

## Common Failure Modes & Rollback
- **Hydration mismatch on theme or auth state**: Read initial theme from cookies or use `suppressHydrationWarning` on `<html>`; never read `localStorage` during SSR render.
- **Node builtins (`fs`, `net`, `tls`) pulled in by Web3 SDKs**: Keep Web3 adapters client-only and set `resolve.fallback` in `next.config.*` if using webpack.
- **Rollback**: Redeploy previous container image tag or Vercel deployment; feature flags (`NEXT_PUBLIC_ENABLE_*`) allow instant runtime disabling of optional modules.
