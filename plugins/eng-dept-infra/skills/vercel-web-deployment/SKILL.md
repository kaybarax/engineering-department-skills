---
name: vercel-web-deployment
description: "Use when a web app should go live on Vercel: preview links for pull requests, approved production releases, promote or roll back a Vercel deployment, or replace Vercel Git auto-deploy with gated GitHub Actions."
license: Apache-2.0
metadata:
  department: infrastructure-deployment
  requires: agent-working-agreement engineering-contract software-engineering-architecture-patterns deployable-service-contract
  last-verified: "2026-11-29"
---

# Vercel Web Deployment

## Purpose & When to Use

Next.js, Vite, Angular or Astro on Vercel, where CI decides what may ship. For Workers use `cloudflare-web-deployment`.

## Architecture & Design Pattern Mandate

Consult [software-engineering-architecture-patterns](../software-engineering-architecture-patterns/SKILL.md) and [software-engineering-principles](../software-engineering-principles/SKILL.md) before designing or changing anything, and reuse existing code, modules or configuration before writing new: first the existing project, build settings and `ci.yml`.

**Usually fits here:**

- **Separation of concerns, deploy apart from verification**: `ci.yml` verifies, [deploy-vercel.yml](assets/deploy-vercel.yml) only deploys a verified commit. Changing CI rules does not touch this file.
- **Blue/green, staged then promoted**: production is uploaded with `--skip-domain`, smoke-tested on its own URL, and only then given the domain.
- **Same verified commit**: preview and production are separate builds, because client variables are inlined at build time. The deploy token shares a runner with the project's build; use a token scoped to one team.

**Usually wrong here:**

- Git auto-deploy beside the gate (ships unverified commits, deploys twice); secrets under a client prefix (public).

**Explain as you go:** state the choice and reason at the size `software-engineering-architecture-patterns` gives (a rejected alternative from Significant up), in the reply or where the work is recorded, then continue. No approval stop for a design choice; working rule 3 still requires a yes first for: first run, production, domain changes and rollbacks.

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

- **`standalone` (default)**: `vercel.json` and the workflow at the repository root.
- **`monorepo`**: one Vercel project and one copy of the workflow per app, `name:` and concurrency group changed. Set the app folder as Root Directory in the Vercel project and run the CLI from the repository root.
- **`greenfield`**: follow the Greenfield Path. **`brownfield`**: audit first, keep what works, change one thing at a time.

## Handoff Contract

- **Consumes**: a commit accepted by the release gate, the app, `GET /health/ready` (static sites: set `HEALTH_PATH` to `/`).
- **Produces**: `.github/workflows/deploy-vercel.yml`, `vercel.json`, rollback steps.
- **Next Recommended Skills**: `github-actions-ci-cd`, `playwright-web-e2e`, `dns-domain-cutover`, `error-monitoring`.

## Prerequisites & Latest-Version Check

Action SHAs and CLI versions in the asset were looked up on 2026-11-29. Re-check before use: `git ls-remote --tags https://github.com/<owner>/<action>` (use the `^{}` commit of an annotated tag) and `npm view <package> version`. Checked: Vercel CLI 68.0.0 `--help`, Vercel docs on external pipelines, `--skip-domain` and instant rollback.

## Inputs to Confirm

Take the stated default or infer from the project, state the assumption and continue; ask only when no safe default exists or working rule 3 applies. Accounts, targets, recipients and spending have no safe default: ask.

1. Vercel team and project IDs, and who creates the token.
2. Root directory, and health path.
3. Build-time and server variables per environment. Nothing secret may carry a client prefix.
4. Plan and expected cost. Custom environments and rollback depth depend on the plan.

## Step-by-Step Procedure

### Greenfield Path

1. **Config.** Copy [vercel.json](assets/vercel.json). `git.deploymentEnabled: false` stops Vercel from also deploying every push. Add `Strict-Transport-Security` only after the user agrees to HTTPS-only for the domain, and a Content-Security-Policy that fits the app.
2. **Health routes.** Provide `/health/live` and `/health/ready` (Next.js: `app/health/ready/route.ts`).
3. **Workflow.** Copy [deploy-vercel.yml](assets/deploy-vercel.yml). Also copy `scripts/unpack-build.sh` from `deployable-service-contract`. The `build` job runs project code without secrets; the `deploy` job holds the token and only uploads checked output. The build therefore does not run `vercel pull`: put framework and commands in `vercel.json` when detection is not enough, and public build-time values as `KEY=VALUE` lines in the repository variables `BUILD_ENV_PREVIEW` and `BUILD_ENV_PRODUCTION`. Server values stay in Vercel and are read at run time.
4. **GitHub settings (stop for a yes; a person with admin rights makes them).** Create environments `preview` and `production`. Both: deployment branches set to "selected branches" with only the default branch. `production` also: required reviewers and "prevent self-review". Store the values below per environment. GitHub creates a missing environment silently and without protection, so the shared gate refuses to run without these rules. Required reviewers need a public repository or GitHub Enterprise; on another plan stop and tell the user. Do not remove the check. `release-gate.yml` is shared: copy it from `deployable-service-contract` once, with `scripts/release-gate.sh` and `.github/release-gate.json`. Not verified on GitHub: the workflows were linted and the gate was tested against a stubbed API only; prove it on the first run (Verification).
   Variables: `VERCEL_ORG_ID`, `VERCEL_PROJECT_ID`, optional `HEALTH_PATH`. Secrets: `VERCEL_TOKEN`, optional `VERCEL_AUTOMATION_BYPASS_SECRET` (needed when Deployment Protection is on).
5. **Variables in Vercel.** The user enters values in Vercel project settings. Do not pull or print production values.
6. **Stop for a yes** before the first run: it creates deployments and may use paid build and bandwidth quota. Then run preview, show the result, and ask again for production.
7. Record target, environments and evidence in `engineering-manifest.json` with the `engineering-contract` script.

### Brownfield Path

```bash
ls vercel.json .vercel 2>/dev/null; grep -rnE 'vercel|VERCEL_' .github/workflows package.json
grep -nE 'deploymentEnabled' vercel.json                       # absent: Vercel Git deploys are on
grep -rnE '(NEXT_PUBLIC|VITE)_[A-Z_]*(SECRET|TOKEN|PRIVATE|PASSWORD)' --include='*.ts' --include='*.tsx' --include='.env*' . --exclude-dir=node_modules
gh api "repos/{owner}/{repo}/environments" --jq '.environments[] | {name, rules: [.protection_rules[].type]}'
```
Report: deploys without a CI gate, double deploys, test-skipping inputs, secrets with client prefixes, missing reviewers. Run the new workflow for preview beside the old one. Set `deploymentEnabled: false` and delete the old workflow only after a yes, in that order, so there is always one way to ship.

### Day-to-day

Preview deploys itself for pushes to the default branch, after CI. Preview of an unmerged commit: dispatch it from the default branch; the gate then requires reviewers on `preview`. Production: `gh workflow run deploy-vercel.yml -f environment=production -f commit=<sha>`, then a reviewer approves. An agent may dispatch after a yes; it never approves its own run.

## Owned Files & Environment Contract

`.github/workflows/deploy-vercel.yml`, `vercel.json`. `.env.example` entries go in the `# >>> vercel-web-deployment` block.

GitHub-side names are listed in step 4. The app reads `API_BASE_URL` with its framework prefix, as in `engineering-contract`.

## Verification & Smoke Tests

```bash
actionlint .github/workflows/deploy-vercel.yml                # exit 0
gh workflow run deploy-vercel.yml --ref <default-branch> -f environment=preview -f commit=$(git rev-parse HEAD)    # stop for a yes first
gh run watch --exit-status "$(gh run list --workflow deploy-vercel.yml --limit 1 --json databaseId --jq '.[0].databaseId')"
```

Prove the gate can fail before trusting it: dispatch with a commit that has no green CI run, and with `environment=production` while `production` has no reviewers. Both runs must stop in the `gate` job (locally: `node --test <deployable-service-contract>/assets/release-gate.test.mjs`). Then check the live URL: `curl -fsS https://<domain>/health/ready`, and run the project's Playwright suite against the preview URL from the run summary.

## Common Failure Modes & Rollback

- **`Project Settings` not found**: `VERCEL_ORG_ID` or `VERCEL_PROJECT_ID` missing on that environment, or wrong Root Directory.
- **Smoke test returns 401**: Deployment Protection is on and the bypass secret is missing.
- **Wrong API URL in the browser bundle**: client variables are inlined at build; fix `BUILD_ENV_PREVIEW` or `BUILD_ENV_PRODUCTION` and redeploy.
- **Gate says `missing` or `unfinished`**: CI did not run for that commit, or `ci.workflow` in `.github/release-gate.json` names another file.
- **A needed server value is missing while building**: pages that read secrets at build time must read them at run time; the build has none by design.
- **Promotion did not happen**: expected when the smoke test failed. The old deployment still serves.

**Rollback** (production, stop for a yes): `npx vercel@68.0.0 rollback <deployment-url>`, then `npx vercel@68.0.0 rollback status`. A rollback turns off automatic domain assignment until `vercel promote <deployment-url>`. It does not restore changed environment variables or database schema. To remove this skill's files: `.github/workflows/deploy-vercel.yml`, `vercel.json`.
