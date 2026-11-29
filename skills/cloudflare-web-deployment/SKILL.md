---
name: cloudflare-web-deployment
description: >-
  Deploy modern web applications (Next.js via OpenNext, Vite/React, Angular,
  Astro, or static SPAs) to Cloudflare Workers with Static Assets using
  wrangler.jsonc, R2/Durable Objects caching, GitHub Actions, preview URLs, and
  instant rollbacks.
---

# Cloudflare Web Deployment

## Purpose & When to Use

Use this skill when deploying static or full-stack SSR/ISR web applications to Cloudflare's global edge network. Follows Cloudflare's modern standard: **Workers with Static Assets** (`assets.directory`) and **OpenNext (`@opennextjs/cloudflare`)** for Next.js App Router, replacing legacy `@cloudflare/next-on-pages` and standalone Cloudflare Pages setups.

## Architecture & Design Pattern Mandate

MANDATORY: Consult [software-engineering-architecture-patterns](../software-engineering-architecture-patterns/SKILL.md) before authoring configs or workflows, and explicitly report to the user **which architecture and design patterns you are applying and why**.

- **Recommended Default Architecture**: **Edge Static-First + Serverless Compute Fallthrough (Workers Static Assets)** — serve static bundles directly from Cloudflare's CDN with zero Worker invocations, falling through to `workerd` only for SSR, Server Actions, or API routes.
- **Recommended Design Patterns**:
  - **Adapter Pattern (`@opennextjs/cloudflare`)**: Translate standard framework builds (`next build`) into `workerd`-compatible Worker + asset outputs without locking app code to proprietary APIs.
  - **Strongly Consistent Edge Caching (R2 + Durable Objects)**: Use Cloudflare R2 for ISR incremental cache and Durable Objects (or D1) for on-demand revalidation tags—avoiding eventually consistent KV for ISR.
  - **Build-Once CI Pipeline with Preview Versions**: Run lint/typecheck/build in GitHub Actions (Linux) and publish preview/production versions via `cloudflare/wrangler-action`.

## Topology & Execution Mode

- **Topology**:
  - **`standalone` (Default)**: Web app at repository root (`wrangler.jsonc`, optional `open-next.config.ts`, `.github/workflows/deploy-web-cloudflare.yml`).
  - **`monorepo` (Optional)**: Web app under `apps/<web-app>` with path-filtered CI triggers and `workingDirectory: apps/<web-app>`.
- **Execution Mode**:
  - **`greenfield`**: Create `wrangler.jsonc`, `open-next.config.ts` (for Next.js), `.github/workflows/deploy-web-cloudflare.yml`, and `.dev.vars.example`.
  - **`brownfield`**: Run a read-only audit of existing `wrangler.toml`/`wrangler.jsonc`, Pages configs, or `@cloudflare/next-on-pages` usage. Flag deprecated Pages/next-on-pages adapters, missing `nodejs_compat`, or KV-based ISR caches; migrate incrementally.

## Handoff Contract

- **Consumes**: Web framework & app root path, `CLOUDFLARE_API_TOKEN` & `CLOUDFLARE_ACCOUNT_ID` (GitHub secrets), custom domain/routes, and public/server env contract.
- **Produces**: `wrangler.jsonc`, optional `open-next.config.ts`, `.github/workflows/deploy-web-cloudflare.yml`, `.dev.vars.example`, and rollback runbook.
- **Next Recommended Skills**: `nextjs-web-bootstrap`, `angular-web-bootstrap`, `playwright-web-e2e`, `terraform-terragrunt-iac`.

## Prerequisites & Latest-Version Check

Before scaffolding, **verify the latest stable versions on the web** (Cloudflare Docs / OpenNext / npm):
- `wrangler` latest stable version and current `compatibility_date`
- `@opennextjs/cloudflare` latest stable version and supported Next.js matrix
- `cloudflare/wrangler-action` latest major version

## Inputs to Confirm

1. Web framework: Next.js (OpenNext), Vite/React/Astro/Angular (Workers Static Assets), or pure static site?
2. Topology: `standalone` (root) or `monorepo` (`apps/<web-app>`)?
3. Bindings needed: R2 (ISR cache / storage), Durable Objects (tag cache), D1, KV, or Hyperdrive?
4. Custom domain / route pattern and whether PR preview URLs (`wrangler versions upload`) are required?

## Step-by-Step Procedure

### Greenfield Path

1. **Create `wrangler.jsonc`** (preferred over `.toml` for comments + JSON schema validation):
   ```jsonc
   {
     "$schema": "node_modules/wrangler/config-schema.json",
     "name": "my-web-app",
     "main": ".open-next/worker.js", // omit for pure static sites
     "compatibility_date": "2026-06-15",
     "compatibility_flags": ["nodejs_compat", "global_fetch_strictly_public"],
     "assets": {
       "directory": ".open-next/assets", // or "dist" for Vite/Angular SPA
       "binding": "ASSETS"
     }
   }
   ```
2. **Configure Next.js via OpenNext** (if Next.js):
   - Install `@opennextjs/cloudflare` and `wrangler`.
   - Create `open-next.config.ts` using `wrapper: "cloudflare-node"`, `converter: "edge"`, `incrementalCache: "r2"`, and `tagCache: "durable-object"` for SSR/ISR apps.
   - Add scripts: `"build:cf": "opennextjs-cloudflare build"`, `"preview:cf": "opennextjs-cloudflare preview"`, `"deploy:cf": "opennextjs-cloudflare deploy"`.
3. **Configure Secrets & Runtime Env**:
   - Store local dev secrets in `.dev.vars` (gitignored) and document keys in `.dev.vars.example`.
   - Push production secrets via `wrangler secret put <KEY>` (never commit secrets in `wrangler.jsonc`).
4. **Author `.github/workflows/deploy-web-cloudflare.yml`**:
   - Trigger on `push` to `main` (production deploy) and `pull_request` (preview upload via `wrangler versions upload`).
   - Run `typecheck`, `lint`, unit tests, and framework/OpenNext build on `ubuntu-latest`.
   - Deploy using `cloudflare/wrangler-action@v3` with `apiToken`, `accountId`, and `workingDirectory`.
   - Run post-deploy HTTP smoke check against the deployed URL (`/api/health` or `/`).

### Brownfield Path

1. **Read-only audit**: Inspect `wrangler.toml`/`wrangler.jsonc`, `package.json` (`@cloudflare/next-on-pages`?), and CI workflows.
2. **Conflict report**: Flag deprecated `@cloudflare/next-on-pages`, missing `nodejs_compat`, plaintext secrets in `vars`, or KV-backed ISR caches.
3. **Incremental migration**: Convert `wrangler.toml` → `wrangler.jsonc`, test `wrangler versions upload` preview before cutting over production routes.

## Owned Files & Environment Contract

- **Owned Files**: `wrangler.jsonc`, `open-next.config.ts` (if Next.js), `.dev.vars.example`, `.github/workflows/deploy-web-cloudflare.yml`.
- **Environment Contract**:
  ```dotenv
  CLOUDFLARE_API_TOKEN=cf_scoped_token    # GitHub Secret (Workers Edit + R2/D1 if used)
  CLOUDFLARE_ACCOUNT_ID=xxxxxxxxxxxxxxxx  # GitHub Secret / Variable
  ```

## Verification & Smoke Tests

```bash
# Local edge runtime preview
pnpm exec wrangler dev

# Verify build & dry-run deploy
pnpm build:cf
pnpm exec wrangler deploy --dry-run

# Smoke-test deployed endpoint
curl -fsSI "https://${APP_DOMAIN}/"
```

## Common Failure Modes & Rollback

- **`Node.js built-in module not found` in Worker**: Add `"nodejs_compat"` to `compatibility_flags` and update `compatibility_date`.
- **Stale ISR pages on KV**: Switch incremental cache from KV to R2 + Durable Objects tag cache.
- **Rollback**: List recent versions with `wrangler deployments list` and roll back instantly via `wrangler rollback` (or `wrangler versions deploy <previous-version-id>@100%`).
