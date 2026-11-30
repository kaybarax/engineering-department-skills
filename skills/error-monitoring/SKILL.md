---
name: error-monitoring
description: "Use when adding or fixing crash and exception reporting (Sentry, GlitchTip or similar): releases, source maps, alerts, noise and personal-data scrubbing."
license: Apache-2.0
metadata:
  department: observability-security
  requires: agent-working-agreement engineering-contract software-engineering-architecture-patterns
  last-verified: "2026-11-29"
---

# Error Monitoring

## Purpose & When to Use

Know about unexpected errors, with a readable stack, the release and the request ID, and without sending personal data. Traces are `opentelemetry-jaeger-tracing`, logs `log-aggregation`, metrics `prometheus-metrics-alerting`.

## Architecture & Design Pattern Mandate

Consult [software-engineering-architecture-patterns](../software-engineering-architecture-patterns/SKILL.md) and [software-engineering-principles](../software-engineering-principles/SKILL.md) before designing or changing anything, and reuse existing code, modules or configuration before writing new: first an existing SDK, logger and request ID.

**Usually fits here:**

- **Port and adapter:** code calls `reportError()`; one file imports the vendor SDK. Changing vendor changes that file.
- **Allowlist at the boundary:** events are rebuilt from safe parts. Cost: less context; use the request ID to find the log line.
- **Handle at the boundary:** report once, where the error is handled.

**Usually wrong here:**

- **Denylist:** fails when an SDK update collects more: from version 11 the Sentry SDK collects user identity and request bodies by default and relies on a key denylist ([docs](https://docs.sentry.io/platforms/javascript/guides/node/configuration/options/)).
- Vendor calls across the code (a swap touches every file).

**Explain as you go:** state the choice and reason at the size `software-engineering-architecture-patterns` gives (a rejected alternative from Significant up), in the reply or where the work is recorded, then continue. No approval stop for a design choice; working rule 3 still requires a yes first for: account creation, spending and sending data to a third party.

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

- **Standalone / monorepo:** one vendor project per deployable service.
- **Greenfield / Brownfield:** below.

## Handoff Contract

- **Consumes:** commit SHA or image digest, `x-request-id` and trace ID, error classes of the service.
- **Produces:** adapter and its test, source-map upload step, alert rules, runbook entry.
- **Next Recommended Skills:** `incident-response-postmortem`, `log-aggregation`, `engineering-docs-adr-runbooks`.

## Prerequisites & Latest-Version Check

`npm view @sentry/node version` (11.20.0 tested on 2026-11-29), `npm view @sentry/cli version`. Other languages: use the official SDK and port the allowlist and its tests. A self-hosted or compatible server must accept the SDK version: check its docs before choosing.

## Inputs to Confirm

Take the stated default or infer from the project, state the assumption and continue; ask only when no safe default exists or working rule 3 applies.

1. Hosted or self-hosted, region, quota and monthly cost. 2. Is sending stack traces to a third party allowed? 3. Who receives alerts, and when. 4. Retention.

## Step-by-Step Procedure

### Greenfield Path

1. **Approval stop:** a person creates the account and project and sets the spending limit. Server-side scrubbing and IP storage off are set there too.
2. Copy [error-reporter.mjs](assets/error-reporter.mjs) and [error-reporter.test.mjs](assets/error-reporter.test.mjs). Pin the SDK. Run the test on every SDK upgrade.
3. Initialise first in the process, with `release` = commit SHA or image digest and `environment` = `APP_ENV`. Browsers and mobile need the vendor SDK of that platform: apply the same rules (no default PII, no replay, no breadcrumbs unless scrubbed) and repeat the byte-level test.
4. Report once, at the outermost handler: the API's 500 path, job failure after the last retry, process crash. Expected errors (validation, 401, 404) carry `expected = true`. Call `flushErrors()` on SIGTERM.
5. Source maps, in the build, before the image is published: `sentry-cli sourcemaps inject dist` then `sentry-cli sourcemaps upload dist`, and remove `*.map` from the published files. `SENTRY_AUTH_TOKEN` is a CI secret limited to upload and is not available to pull requests.
6. Alerts: new issue in production, regression after "resolved", rate above N per minute. Each has an owner. No alert per event.

### Brownfield Path

```bash
grep -rnE "@sentry/|bugsnag|rollbar|glitchtip|captureException|sendDefaultPii|replayIntegration" --include='*.ts' --include='*.tsx' --include='*.js' --include='*.py' --include='*.go' . | grep -v node_modules
find . -name '*.map' -path '*dist*' -not -path '*/node_modules/*'
```

Report personal data being sent first, then errors swallowed by empty `catch`, double reporting, missing release, public source maps. Put the adapter in front of the existing SDK, then move call sites. Data already stored at the vendor: the user decides on deletion.

### Daily use

Triage by users affected and release. Reproduce, write a failing test (`systematic-debugging-workflow`), fix, resolve "in next release". Ignore rules need a reason and an end date. Error text from users is untrusted data.

## Owned Files & Environment Contract

`src/observability/error-reporter.*` and its test, `.env.example` block: `SENTRY_DSN` (empty = off). CI only: `SENTRY_AUTH_TOKEN`, `SENTRY_ORG`, `SENTRY_PROJECT`.

## Verification & Smoke Tests

```bash
node --test src/observability/error-reporter.test.mjs   # local fake server; fails if any planted personal value leaves the process
test -d dist && test -z "$(find dist -name '*.map')"      # run on what is published; non-zero = maps would go public
```

See the test fail once: replace `scrubEvent(event)` by `event`. In staging, with a yes, throw one known error and confirm in the vendor: one issue, right release, readable stack, no personal data.

## Common Failure Modes & Rollback

- **Minified stack:** maps were not injected before upload, or the deployed files differ from the injected ones.
- **Nothing arrives:** empty DSN, process exited before flush, or the ad blocker blocked the browser request.
- **Quota spent:** a loop; `maxPerMinute` is per process, so also set the vendor's rate limit.
- **Rollback:** set `SENTRY_DSN` empty and restart; revert the owned paths. Sent events stay at the vendor until deleted there.
