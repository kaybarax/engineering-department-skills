---
name: cloudflare-web-deployment
description: "Use when a web app or static site should run on Cloudflare Workers (including Next.js through OpenNext), or when adding a preview Worker, wrangler config, version rollout or rollback on Cloudflare."
license: Apache-2.0
metadata:
  department: infrastructure-deployment
  requires: agent-working-agreement engineering-contract software-engineering-architecture-patterns deployable-service-contract
  last-verified: "2026-11-29"
---

# Cloudflare Web Deployment

## Purpose & When to Use

Static sites, SPAs and SSR apps on Workers with static assets. An existing Cloudflare Pages project may stay on Pages: the docs describe Workers as having a broader feature set and offer a migration guide; they do not say Pages is deprecated. `@cloudflare/next-on-pages` is the part to replace (with `@opennextjs/cloudflare`).

## Architecture & Design Pattern Mandate

Consult [software-engineering-architecture-patterns](../software-engineering-architecture-patterns/SKILL.md) and [software-engineering-principles](../software-engineering-principles/SKILL.md) before designing or changing anything, and reuse existing code, modules or configuration before writing new: first the existing framework build and `wrangler` configuration.

**Usually fits here:**

- **Edge static-first with compute fallthrough**: assets are served without running the Worker; only SSR and API paths run code.
- **Adapter** (`@opennextjs/cloudflare`): keeps Next.js code portable.
- **Separate preview Worker (bulkhead)**: a version URL of the production Worker runs against production bindings, so preview is its own Worker with its own data.
- **Automatic restore**: production cannot be tested on a private URL when the Worker has Durable Objects (no version URLs are generated), so the workflow releases, tests, and restores the previous version on failure.

**Usually wrong here:**

- KV as the Next.js cache (eventually consistent); preview sharing production data.

**Explain as you go:** state the choice and reason at the size `software-engineering-architecture-patterns` gives (a rejected alternative from Significant up), in the reply or where the work is recorded, then continue. No approval stop for a design choice; working rule 3 still requires a yes first for: resource creation, deploys, route and domain changes, rollbacks.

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

- **`standalone` (default)**: `wrangler.jsonc` at the root.
- **`monorepo`**: one config and one workflow copy per app; run the steps in the app folder.
- **`greenfield`**: follow the Greenfield Path. **`brownfield`**: audit first, keep what works, change one thing at a time.

## Handoff Contract

- **Consumes**: a commit accepted by the release gate, the build script, `GET /health/ready` (static: `HEALTH_PATH=/`).
- **Produces**: `wrangler.jsonc`, `open-next.config.ts` (Next.js), `.github/workflows/deploy-cloudflare.yml`.
- **Next Recommended Skills**: `nextjs-web-bootstrap`, `dns-domain-cutover`, `playwright-web-e2e`, `cost-budget-alerts`.

## Prerequisites & Latest-Version Check

Action SHAs and CLI versions in the asset were looked up on 2026-11-29. Re-check before use: `git ls-remote --tags https://github.com/<owner>/<action>` (use the `^{}` commit of an annotated tag) and `npm view <package> version`. Checked: wrangler 4.169.0 and `@opennextjs/cloudflare` 1.20.19 `--help` and types, Cloudflare preview-URL and Pages-migration docs, OpenNext caching docs. Confirm the Next.js versions OpenNext supports.

## Inputs to Confirm

Take the stated default or infer from the project, state the assumption and continue; ask only when no safe default exists or working rule 3 applies. Accounts, targets, recipients and spending have no safe default: ask.

1. Framework and build output folder.
2. Bindings (R2, D1, KV, Durable Objects) and one copy of each for preview.
3. Domain, and who owns the DNS zone.
4. Workers plan and expected request, R2 and Durable Object cost.

## Step-by-Step Procedure

### Greenfield Path

1. **Config.** Copy [wrangler.nextjs.jsonc](assets/wrangler.nextjs.jsonc) to `wrangler.jsonc`; its first comment says what to drop for a static or Vite app. Replace the names and set `compatibility_date` to today. Bindings are not inherited by `env.preview`; repeat each one with a preview resource.
2. **Next.js only.** Install exact versions of `@opennextjs/cloudflare` and `wrangler`, copy [open-next.config.ts](assets/open-next.config.ts), and add the script `"build:cf": "opennextjs-cloudflare build"`. Set `BUILD_SCRIPT=build:cf`. Other frameworks keep their build script and install `wrangler`.
3. **Workflow.** Copy [deploy-cloudflare.yml](assets/deploy-cloudflare.yml), [worker-config.mjs](scripts/worker-config.mjs) to `scripts/`, and `scripts/unpack-build.sh` from `deployable-service-contract`. `build` runs project code without secrets and bundles with the `wrangler` in the lockfile. `deploy` holds the token, runs a pinned `wrangler` on the finished bundle with `no_bundle`, and drops or refuses configuration that runs commands or reads other files (`build`, `containers`, `site`, …). Needs `wrangler.jsonc`, not TOML. Next.js: to fill the OpenNext cache set the repository variable `POPULATE_CACHE=true` and `CLOUDFLARE_CACHE_TOKEN` per environment, limited to that cache bucket; that job runs project code, so it never gets the deploy token. Without it the first request renders each page. The scope that `populateCache` needs was not verified.
4. **GitHub settings (stop for a yes; a person with admin rights makes them).** Create environments `preview` and `production`. Both: deployment branches set to "selected branches" with only the default branch. `production` also: required reviewers and "prevent self-review". Store the values below per environment. GitHub creates a missing environment silently and without protection, so the shared gate refuses to run without these rules. Required reviewers need a public repository or GitHub Enterprise; on another plan stop and tell the user. Do not remove the check. `release-gate.yml` is shared: copy it from `deployable-service-contract` once, with `scripts/release-gate.sh` and `.github/release-gate.json`. Not verified on GitHub: the workflows were linted and the gate was tested against a stubbed API only; prove it on the first run (Verification).
   Variables: `CLOUDFLARE_ACCOUNT_ID`, `APP_URL` (that environment's URL), `BUILD_SCRIPT`, `HEALTH_PATH`. Secret: `CLOUDFLARE_API_TOKEN`, one token per environment with only the permissions its bindings need.
5. **Stop for a yes**, then create resources and deploy both Workers once by hand: `wrangler r2 bucket create ...`, `wrangler deploy --env preview`, `wrangler deploy --env ""`. The first deploy creates the Worker and applies Durable Object migrations, which `wrangler versions upload` cannot do. State the cost first.
6. **Secrets.** A person runs `wrangler secret put <NAME> --env preview` and `--env ""`. Never in `vars`.
7. Record target, environments and evidence in `engineering-manifest.json` with the `engineering-contract` script.

### Brownfield Path

```bash
ls wrangler.* open-next.config.* .dev.vars 2>/dev/null; git check-ignore .dev.vars || echo "FAIL .dev.vars is not ignored"
grep -nE 'next-on-pages|opennextjs|"wrangler"' package.json; grep -rnE 'pages deploy|wrangler' .github/workflows package.json
grep -nE 'compatibility_date|nodejs_compat|kv_namespaces|\[vars\]|"vars"' wrangler.*
```
Report: `next-on-pages`, plaintext secrets in `vars`, a deploy token available to pull-request jobs, preview sharing production data, KV used as the Next.js cache. Do not raise an existing `compatibility_date` as a side effect. Deploy the preview Worker first; move routes only after a yes. Moving from Pages changes the domain binding, so use `dns-domain-cutover`.

### Day-to-day

Preview deploys for pushes to the default branch, after CI. Preview of an unmerged commit: dispatch it from the default branch; the gate then requires reviewers on `preview`. Production is dispatched and approved. A change that adds a Durable Object migration is deployed by a person with `wrangler deploy --env ""` after a yes.

## Owned Files & Environment Contract

`wrangler.jsonc`, `open-next.config.ts`, `.dev.vars.example`, `scripts/worker-config.mjs`, `.github/workflows/deploy-cloudflare.yml`.

Values are in step 4. `.dev.vars` is git-ignored; `.dev.vars.example` lists names with blank values.

## Verification & Smoke Tests

```bash
npm run build:cf && npx wrangler deploy --dry-run --env "" && npx wrangler deploy --dry-run --env preview   # no upload; fails on bad config
```
```bash
actionlint .github/workflows/deploy-cloudflare.yml                # exit 0
gh workflow run deploy-cloudflare.yml --ref <default-branch> -f environment=preview -f commit=$(git rev-parse HEAD)    # stop for a yes first
gh run watch --exit-status "$(gh run list --workflow deploy-cloudflare.yml --limit 1 --json databaseId --jq '.[0].databaseId')"
```

Prove the gate can fail before trusting it: dispatch with a commit that has no green CI run, and with `environment=production` while `production` has no reviewers. Both runs must stop in the `gate` job (locally: `node --test <deployable-service-contract>/assets/release-gate.test.mjs`).

`curl -fsS https://<domain>/health/ready` must return 200 after a release.

## Common Failure Modes & Rollback

- **Node built-in not found**: add `nodejs_compat`, and check the compatibility date.
- **Binding undefined in preview**: it is missing from `env.preview`.
- **`traffic is split`**: finish or undo the earlier gradual rollout.
- **Versions upload rejects a migration**: see Day-to-day.
- **Deploy works, site is old**: the custom domain still points at Pages or another Worker.

**Rollback** (stop for a yes): `npx wrangler deployments list --env ""`, then `npx wrangler rollback <version-id> --env "" --message "<reason>"`. The workflow does this itself when its smoke test fails. Rollback does not revert R2, D1, KV or Durable Object data, nor secrets. Files: `wrangler.jsonc`, `open-next.config.ts`, `.dev.vars.example`, `.github/workflows/deploy-cloudflare.yml`.
