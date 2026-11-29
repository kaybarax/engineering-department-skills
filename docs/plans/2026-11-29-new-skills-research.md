# New skills research: testing, React SPA, validation, logging

Date: 2026-11-29. Scope: research and design only. Nothing was implemented. The matching plan is [2026-11-29-new-skills-development-plan.md](2026-11-29-new-skills-development-plan.md).

Status labels used below:

- **Verified**: I opened the primary source or queried the registry today.
- **Reported**: a vendor's own claim, a search summary, or a secondary source. Check before relying on it.
- **Unknown**: not found, or sources disagree.

## 1. Summary

| # | Requested | Exists today? | Decision | Name | Reason |
|---|---|---|---|---|---|
| 1 | Cypress beside Playwright | No skill. Only detection patterns | **Add** | `cypress-web-e2e` | Maintained, 6.9 M downloads a week, common in existing projects. Playwright stays the default |
| 2 | Maestro for mobile | Nothing. No mobile end-to-end skill at all | **Add** | `maestro-mobile-e2e` | Real gap. Works for Expo, React Native and Flutter, which the repository already scaffolds |
| 3 | Vitest beside Jest | **Yes, in full.** The "Jest" skill is Vitest first | **Rename and extend**, no new skill | `vitest-jest-unit-integration-testing` | A second skill would duplicate the gates. The current name hid Vitest even from the owner |
| 4a | React without SSR | No skill. Only a tsconfig preset and deploy mentions | **Add** | `react-vite-spa-bootstrap` | Real gap. Vite, React Router data mode, TanStack Query by default; other modes as references |
| 4b | Angular | **Yes, in full** | **Leave**, one small extension | `angular-web-bootstrap` | Scaffold line lacks the analytics and AI-config flags |
| 5 | Backend check | NestJS, Bun/Elysia, FastAPI, Go, Elysia gateway, GraphQL BFF | **Leave**. Gap stated | none now | Real gap: plain Node HTTP (Express, Fastify, Hono). Listed as optional addition 1 |
| 6 | Zod, Joi and similar | Partial: Zod, TypeBox, class-validator used inside assets. No skill, no Joi | **Add one capability skill** | `schema-validation-zod-joi` | One decision rule, one error mapping, one listing entry. Libraries in `references/` |
| 7 | Winston, Pino and similar | Partial: log format and redaction rule in `log-aggregation`. No logger library, no asset | **Add one capability skill** | `structured-logging-pino-winston` | App logger is a different task from log collection. One port, two adapters |
| 8 | "And the ilk" | n/a | **Optional, ranked**, section 7 | 3 candidates | Only where evidence shows a popular gap |

Skill count: 115 today, 120 after this work (5 new, 1 renamed, 0 removed). Full listing grows by about 1,140 characters.

## 2. Coverage audit

Evidence is `path:line` in this repository at commit `e1a0653`.

### 2.1 Cypress: none (detection only)

- No `skills/cypress*` folder. `grep -rniw cypress skills` finds only detection patterns.
- `skills/playwright-web-e2e/SKILL.md:3`: the Playwright description claims "existing Playwright or Cypress tests". `:80` greps for `cypress` during discovery. `:96` says migrating from another framework needs approval. There is no Cypress procedure.
- `skills/completion-verification/scripts/check-integrity.mjs:33,38,63`: treats `cypress/`, `.cy.` and `cypress.*config.*` as tests and runner config.
- `skills/engineering-department-orchestrator/scripts/discover.sh:76`: lists `cypress.config.*`.
- **Gap that matters for design:** `skills/jest-unit-integration-testing/scripts/test-integrity.mjs:63` scans only `.test`, `.spec`, `.e2e` and `.setup` files. `*.cy.ts` files are not scanned. Its assertion rule counts `expect` and `assert` only (`:262-266`), so Cypress `.should()` would be reported as `no-assertion`.

### 2.2 Maestro: none

- `grep -rniwE "maestro|detox|appium" skills` returns nothing.
- `skills/react-native-expo-bootstrap/SKILL.md:95`: device check is manual ("start it on a simulator and an Android emulator ... sign in").
- `bundles/mobile-app.json`: seven skills, none for end-to-end tests.
- `skills/engineering-department-orchestrator/references/routing.md:52`: "Browser end-to-end tests" only.

### 2.3 Vitest: full coverage inside the Jest skill

- `skills/jest-unit-integration-testing/SKILL.md:3`: description says "setting up Vitest or Jest". `:11`: title "Unit and Integration Testing (Vitest / Jest)". `:55`: "Checked 2026-11-29: Vitest 5.1.2, Jest 30.5.2". `:59`: "keep the existing one; otherwise Vitest". `:67-68`: Vitest install and config first.
- Asset: `skills/jest-unit-integration-testing/assets/vitest.config.ts` (unit, integration and quarantine projects).
- `skills/engineering-contract/SKILL.md:113`: "One unit runner per package, recorded in the manifest; Vitest is the TypeScript default."
- Other Vitest assets: `skills/contract-testing/assets/vitest.contract.config.ts`, `skills/nestjs-api-bootstrap/assets/vitest.config.ts`, `skills/identity-provider-auth-contract/assets/auth-module/vitest.config.ts`, `skills/ui-web-component-library/assets/ui-web/vite.config.ts`. Also `skills/angular-web-bootstrap/SKILL.md:48` and `skills/nextjs-web-bootstrap/SKILL.md:72`.
- History: `scripts/lib/config.mjs:69` lists `testing-vitest-jest` as a retired name. The skill was once named for both runners.
- Missing: a Jest to Vitest migration procedure. `SKILL.md:87` only says that migrating the runner needs approval.

### 2.4 React without SSR: none

- No React SPA skill. `routing.md:88-89` routes only "React web with Next.js" and "Angular web".
- Partial pieces: `skills/typescript-strict-config/assets/react.json` and `SKILL.md:75` ("Vite; Next.js: see below"); `skills/vercel-web-deployment/SKILL.md:15` ("Next.js, Vite, Angular or Astro"); `skills/cloudflare-web-deployment/SKILL.md:68` ("static or Vite app"); `skills/ui-web-component-library/assets/ui-web/vite.config.ts` (library build, not an app).
- `skills/admin-dashboard-bootstrap/SKILL.md:7` requires `nextjs-web-bootstrap`. `:47` mentions TanStack Query and Table.
- No mention of React Router, Create React App or TanStack Router anywhere in `skills/`.

### 2.5 Angular: full skill

- `skills/angular-web-bootstrap/SKILL.md` (105 lines, verified 2026-11-29 against Angular 22.3). Scaffold `:63`, session `:66`, upgrades `:82`, port 4200 at `skills/engineering-contract/SKILL.md:51`.
- Assets: interceptor, guard, session service with tests, runtime config, non-root NGINX container.
- `skills/angular-web-bootstrap/assets/container/angular.Dockerfile:15` sets `NG_CLI_ANALYTICS=false`. The scaffold command at `SKILL.md:63` does not, and does not pass `--ai-config`.

### 2.6 Backend: four stacks plus gateway and BFF

- `routing.md:62-67`: `nestjs-api-bootstrap`, `bun-elysia-api-bootstrap`, `python-fastapi-pydantic-bootstrap`, `go-service-bootstrap`, `elysia-api-gateway-bootstrap`, `gateway-graphql-mobile-bff`.
- Next.js is covered as a web app with a backend-for-frontend route (`skills/nextjs-web-bootstrap/SKILL.md:19,68`), not as a general API.
- Not covered: Express, Fastify, Hono, Koa on Node; Django; Spring Boot; ASP.NET; Rails; Laravel. A word search finds none of them (the only "Express" hits are AWS "ECS Express Mode" in `skills/aws-deployment/SKILL.md`).

### 2.7 Schema validation: partial, inside other skills

- Zod: `skills/env-secrets-management/SKILL.md:54` and `assets/env.ts:5` (env boundary); `skills/nestjs-api-bootstrap/SKILL.md:74` and `assets/src/config/env.ts:4`; `skills/async-queue-workflow-service/assets/contracts.mjs:2`.
- TypeBox: `skills/bun-elysia-api-bootstrap/SKILL.md:3,23,52`, `assets/package.json:16`.
- class-validator: `skills/nestjs-api-bootstrap/SKILL.md:74`, `assets/src/configure-app.ts:18` (`whitelist`, `forbidNonWhitelisted`, 422).
- Pydantic: `skills/python-fastapi-pydantic-bootstrap`. Ajv: `skills/identity-provider-auth-contract/assets/auth-module/package.json:18`.
- Joi, Valibot, ArkType, Yup, Standard Schema: no mention.
- A convention exists but is not written in the contract: HTTP 422, code `VALIDATION_FAILED`, `details.fields` as `[{path, message}]`, unknown fields rejected. See `skills/bun-elysia-api-bootstrap/assets/src/plugins/request-context.ts:23-24`, `skills/python-fastapi-pydantic-bootstrap/assets/app/errors.py:71-72`, `skills/nestjs-api-bootstrap/assets/src/common/error.filter.ts:6,33`.
- **Finding:** NestJS puts class-validator's string messages in `details.fields` (`error.filter.ts:33`), not `{path, message}` objects. The three backends disagree on the shape.

### 2.8 Logging: partial, format and collection only

- `skills/log-aggregation/SKILL.md:64`: log line is `time`, `level`, `service`, `msg`, `requestId`, `trace_id`. `:65`: redact in the logger by allowlist. `:80`: the only mention of `pino|winston`, in a discovery grep. `:92`: `LOG_LEVEL`. `:48` lists "logger setup" as produced, but no logger asset ships.
- `skills/opentelemetry-jaeger-tracing/SKILL.md:78`: "add `trace_id` and `span_id` from the active span to each JSON line".
- Current app-side logging in assets: `console.log(JSON.stringify(...))` behind an injected `log` function in `skills/bun-elysia-api-bootstrap/assets/src/app.ts:15,18` and `skills/elysia-api-gateway-bootstrap/assets/src/app.ts:20,25`; Nest's built-in `Logger` in `skills/nestjs-api-bootstrap/assets/src/common/error.filter.ts:12,43`; `slog` in the Go asset; stdlib `logging` in the FastAPI asset.
- The log line is owned by an infrastructure skill, and `LOG_LEVEL` is not in the contract's environment table.

## 3. Findings per technology

Registry data was read with `npm view` and `api.npmjs.org/downloads` on 2026-11-29 (week 22 to 28 November). All of it is **Verified** unless marked.

### 3.1 Cypress

| Topic | Finding | Status |
|---|---|---|
| Version, runtime | 16.4.0, released 2026-11-25. Node `^22 \|\| ^24 \|\| >=26`. Node 20 and 25 dropped in 16.0.0 (2026-09-01) | Verified (registry, changelog) |
| Maintenance, use | Active. 6.9 M downloads a week against 130.7 M for `@playwright/test` | Verified |
| Licence, paid parts | App is MIT. Cypress Cloud is a separate paid service: free tier 500 results a month, Team from 67 USD a month. `--record` and `--key` send results there | Verified (pricing page) |
| Telemetry | `CYPRESS_CRASH_REPORTS=0` stops exception reports; set it before install. `CYPRESS_COMMERCIAL_RECOMMENDATIONS=0` removes Cloud promotion from CI logs | Verified |
| AI features | `cy.prompt` (beta since 15.13.0) needs a Cloud account or record key, counts against a plan allowance, and sends page data to an AI model. Which provider: not stated | Verified, provider Unknown |
| Scaffolding | No non-interactive scaffold. `cypress open` writes files interactively. Agents write `cypress.config.ts` by hand | Verified (config and CLI pages) |
| Defaults | `specPattern` `cypress/e2e/**/*.cy.{js,jsx,ts,tsx}`, `supportFile` `cypress/support/e2e.*`, `retries` 0, `testIsolation` true, `video` false, reporter `spec`, `defaultBrowser` null (falls back to bundled Electron, which is deprecated) | Verified |
| Headless, CI | `cypress run` is headless by default. Exit code equals the number of failed tests unless `--posix-exit-codes`. `--pass-with-no-tests` exists and must not be used. Linux needs an X server (Cypress starts Xvfb). Images: `cypress/base`, `cypress/browsers`, `cypress/included` | Verified |
| Server start | No `webServer` option. Docs recommend `start-server-and-test` or `wait-on` | Verified |
| 16.0 breaking changes | `Cypress.env()` removed (use `cy.env()` or `Cypress.expose()`); `cy.exec()` and `cy.end()` removed; HTTP/2 and native network interception on Chromium browsers | Verified |
| Sign-in | `cy.session(id, setup, {validate, cacheAcrossSpecs})` caches the session. `cy.origin()` goes inside `setup` for a provider redirect | Verified |
| Permanent limits | One browser at a time; each test bound to one superdomain (`cy.origin` crosses it); tests run inside the browser; limited iframes; no native hover | Verified (trade-offs page) |
| Browsers | Chrome family, Firefox, WebKit listed. Whether WebKit is still experimental: not found | Unknown |
| Flake handling | `retries.experimentalStrategy` exists. A "detect flake but always fail" strategy would match Playwright's `failOnFlakyTests`; current name and state not confirmed | Reported |
| JUnit | Built-in Mocha `junit` reporter. One file per spec, so reports must be merged | Reported (long-standing behaviour, not re-read today) |
| Security | Never put credentials in `cypress.config.*` or `Cypress.expose()`; screenshots and videos can hold personal data; the cached session files hold live cookies | Design rule |

When not to use it: multi-tab or multi-window journeys, several browsers at once, tests that must drive native events, a requirement for free built-in parallel runs, or when Safari coverage is required and WebKit support cannot be confirmed.

Failure modes: binary missing because the package manager skipped the postinstall script (pnpm: run `cypress install`); exit code above 1 misread by a wrapper; server not ready when tests start; JUnit file overwritten per spec.

### 3.2 Playwright against Cypress

Playwright 1.65.1, Apache-2.0, Node 20 or newer, 130.7 M downloads a week (Verified). It has a `webServer` option, `forbidOnly`, `failOnFlakyTests`, free parallel workers and one process outside the browser. The repository's contract, gates, accessibility spec and sign-in helper are built on it. It stays the default.

### 3.3 Maestro

| Topic | Finding | Status |
|---|---|---|
| Version | CLI 2.13.0, tagged latest on 27 November. Monthly releases since August | Verified (release page; the page shows no year) |
| Runtime | Java 17 or newer, `JAVA_HOME` set. macOS, Linux, Windows (zip or WSL) | Verified |
| Licence, paid parts | CLI is Apache-2.0. Maestro Studio is free but closed source. Maestro Cloud is paid, 7-day trial; `maestro cloud` uploads the app and flows | Verified (README) |
| Platforms | Android emulators and physical devices, iOS simulators, web. **Physical iOS devices are not supported**; 2.11.0 fails early on them | Verified (README, changelog) |
| Frameworks | React Native, Flutter, native, Ionic and hybrid | Verified (README) |
| Install | `curl -fsSL "https://get.maestro.mobile.dev" \| bash`, or Homebrew tap `mobile-dev-inc/tap`. Pin with `export MAESTRO_VERSION=<version>` before the script | Verified |
| Telemetry | `MAESTRO_CLI_NO_ANALYTICS=true` turns analytics off (default: on). `MAESTRO_CLI_ANALYSIS_NOTIFICATION_DISABLED=true` hides the AI analysis notice. `MAESTRO_DISABLE_UPDATE_CHECK` skips the version check | Verified (environment variables page) |
| Running | `maestro test <flows> --format JUNIT --output <file>`, `--include-tags`, `--exclude-tags`, `-e KEY=VALUE`, `--device`, `--shards`. `maestro check-syntax` takes several files and has `--format json` since 2.13.0. `maestro start-device` boots an emulator or simulator | Verified |
| Exit code on failure | Not documented on the options page | Unknown |
| Config | Optional `.maestro/config.yaml` with `flows` globs and tags | Verified |
| Expo | EAS Workflows has a `type: maestro` job; flows in `.maestro/`; needs a simulator build or an APK | Verified (Expo docs). Cost: Unknown |
| Android API levels | Studio page lists API 29 to 34 and says 35 and 36 are not yet supported. Changelog 2.11.0 says `start-device` supports API 37 | Unknown (sources disagree) |
| Popularity | Not on npm. GitHub API was rate limited, so star counts were not read. Detox: 0.54 M downloads a week; Appium: 1.3 M | Verified for npm figures |

When not to use it: tests on a physical iPhone, deep white-box synchronisation with React Native internals (Detox does that), widget-level Flutter tests (`integration_test` or Patrol), or web apps (Playwright or Cypress own those).

Failure modes: driver start timeout (`MAESTRO_DRIVER_STARTUP_TIMEOUT`, default 15 s); a debug build that needs Metro running; text selectors that break under translation (use `testID` or semantics identifiers); Linux CI without KVM; iOS in CI needs a macOS runner, which costs more.

### 3.4 Vitest and Jest

| Topic | Vitest | Jest | Status |
|---|---|---|---|
| Version | 5.1.2 | 30.5.2 | Verified |
| Node | `^22.12 \|\| ^24 \|\| >=26` | `^18.14 \|\| ^20 \|\| ^22 \|\| >=24` | Verified |
| Downloads a week | 177.9 M | 57.5 M | Verified |
| Last publish | 2026-11-25 | 2026-09-18 | Verified |
| Licence | MIT | MIT | Verified |

- Vitest 5 breaking changes that touch existing assets: `clearMocks` is true by default; `json` and `junit` reporters write to files by default and artefacts move under `.vitest`; inline projects inherit the root config; unawaited async assertions fail; hoisted `vi.mock` must be top level. Needs Vite 6.4 or newer. Verified (migration page).
- Jest to Vitest differences (Verified, Vitest guide): no globals unless `globals: true`; a `vi.mock` factory must return every export explicitly; `jest.requireActual` becomes `await vi.importActual`; `mockReset` restores the original implementation; no `done` callback; hooks that return a value are treated as teardown; `JEST_WORKER_ID` becomes `VITEST_POOL_ID`; no legacy fake timers; `jest.setTimeout` becomes `vi.setConfig`; no `jest` type namespace. The guide names no codemod.
- Jest stays right for: Expo and React Native (`jest-expo`, see `skills/react-native-expo-bootstrap/SKILL.md:46`), Node older than 22.12, and large suites built on Jest module-mock hoisting.

### 3.5 React without SSR

| Package | Version | Node | Downloads a week |
|---|---|---|---|
| `react`, `react-dom` | 19.3.1 | any | 252.9 M |
| `vite` | 8.4.0 | `^20.19 \|\| >=22.12` | 268.0 M |
| `create-vite` | 9.4.0 | same | 1.6 M |
| `react-router` | 8.5.3 | `>=22.22` | 75.2 M |
| `@tanstack/react-router` | 1.170.46 | `>=20.19` | 27.7 M |
| `@tanstack/react-query` | 5.108.4 | any | 83.7 M |
| `@tanstack/react-start` | 1.170.0 | `>=22.12` | 14.2 M |
| `swr` | 2.5.1 | any | 24.4 M |
| `react-scripts` (Create React App) | 5.0.1 | `>=14` | 2.7 M |

All MIT. All Verified from the registry.

- **Create React App is deprecated** for new apps since 2025-02-14: "no active maintainers". React points existing apps to a framework or to Vite, Parcel or Rsbuild. `create-react-app` was last published 2025-05. Verified (react.dev blog, registry).
- **What React recommends today.** Frameworks first (Next.js, React Router, Expo). "Build a React app from scratch" names Vite, Parcel, Rsbuild; routers React Router and TanStack Router; data libraries TanStack Query, SWR, RTK Query; and says the rendering strategy should be chosen per route. Verified. The react.dev page still says "React Router (v7)" and "TanStack Start (Beta)"; the registry and the TanStack docs ("TanStack Start is stable") are newer. Verified, pages disagree.
- **React Router 8 has three modes** (Verified): declarative (`BrowserRouter`), data (`createBrowserRouter`, loaders, actions), framework (`@react-router/dev` Vite plugin, typed route modules, SPA, SSR and static rendering).
- **Framework mode can be a SPA**: `ssr: false` in `react-router.config.ts`. The build pre-renders the root route to `build/client/index.html`; data comes from `clientLoader`. Routes must still be safe to render at build time (no `window` in the first render). `prerender` adds static pages. The host must send every path to `index.html`. Verified.
- **Scaffolding without prompts** (Verified from the CLIs' `--help`):
  - `npm create vite@<version> <name> -- --template react-ts --no-interactive --eslint`. Flags: `--template`, `--no-interactive`, `--overwrite`, `--immediate`, `--eslint` ("use ESLint instead of Oxlint (only for React templates)"), `--devtools`. **New React templates default to Oxlint**, so `--eslint` is needed where `eslint-typescript-setup` owns linting.
  - `npx create-react-router@<version> <dir> --yes --no-git-init --no-install --no-agent-skills --package-manager <pm> --template <t>`. `--agent-skills` would add the vendor's own agent skill to the project.
  - TanStack Router: `@tanstack/cli create --router-only`; the docs show prompts and no non-interactive flag. Unknown.
- **Options for "more than a SPA" today:**
  1. Vite + React Router data mode + TanStack Query. Static `dist/`. Fewest parts.
  2. React Router framework mode with `ssr: false`, optionally `prerender`. Static `build/client`. Typed routes and automatic code splitting. SSR later by one setting.
  3. Vite + TanStack Router (file-based routes, typed search parameters) + TanStack Query.
  4. Full SSR or server components: Next.js (covered), React Router framework with SSR, TanStack Start. Outside this skill.
- **Security.** Tokens never in `localStorage` or `sessionStorage`: the contract requires HttpOnly cookies through the gateway (`skills/engineering-contract/SKILL.md:87`). `VITE_*` variables are compiled into the bundle and public (Reported, long-standing Vite behaviour). No `dangerouslySetInnerHTML` with untrusted data. A strict CSP is possible because a Vite build has no inline scripts by default (Reported; check on the built `index.html`).

When not to use a SPA: public pages that need search indexing or a fast first paint on slow devices, or per-request personalisation on the server. Use pre-rendering or `nextjs-web-bootstrap`.

### 3.6 Angular

Angular 22.3.0, Node `^22.22.3 || ^24.15 || >=26`, MIT, 7.3 M CLI downloads a week (Verified). The existing skill is current. Two additions from today's check:

- Analytics is opt-in, with a prompt at install. `ng analytics disable` turns it off (Verified). `NG_CLI_ANALYTICS=false` as an environment variable comes from the CLI source and community answers, not from an angular.dev page (Reported).
- `ng new` has `--ai-config` (`claude-code`, `cursor`, `gemini-cli`, `none`, `open-ai-codex`, `vscode`), `--test-runner` (default `vitest`), `--zoneless`, `--file-name-style-guide` (default `2025`) (Verified, v22.3 page). Whether `--defaults` suppresses the AI-config prompt: Unknown.

### 3.7 Backend frameworks

| Package | Version | Downloads a week | In the repository |
|---|---|---|---|
| `express` | 5.3.0 | 194.7 M | no |
| `hono` | 4.13.23 | 105.9 M | no |
| `@nestjs/core` | 12.6.3 | 23.5 M | yes |
| `fastify` | 5.12.8 | 22.5 M | no |
| `koa` | 3.3.0 | 9.1 M | no |
| `elysia` | 1.4.32 | 2.1 M | yes |

Verified. Download counts include indirect installs, so they show presence, not choice. The largest uncovered base of existing Node projects is Express. Python (FastAPI) and Go are covered. Django, Spring Boot, ASP.NET, Rails and Laravel are not, and were not researched: no request and no registry evidence gathered.

NestJS 12 facts that affect items 6 and 7 (Verified, docs.nestjs.com): a `StandardSchemaValidationPipe` accepts Zod, Valibot, ArkType or any Standard Schema library, beside `ValidationPipe`; the built-in `ConsoleLogger` has `json: true`; the docs say to use Pino or Winston for transports, serializers or very high volume.

### 3.8 Schema validation

| Library | Version | Downloads a week | Last publish | Licence | Notes |
|---|---|---|---|---|---|
| `zod` | 4.6.7 | 434.9 M | 2026-10 | MIT | TypeScript 5.5+, `strict` required, built-in JSON Schema output |
| `ajv` | 8.20.0 | 504.4 M | 2026-04 | MIT | JSON Schema validator, mostly indirect installs |
| `@standard-schema/spec` | 1.1.0 | 190.6 M | 2025-12 | MIT | Shared interface, not a validator |
| `@sinclair/typebox` | 0.34.52 | 157.0 M | 2026-07 | MIT | Elysia's peer range is `>=0.34 <1` |
| `typebox` (new package name) | 1.4.7 | 16.4 M | 2026-11 | MIT | Same project, 1.x line |
| `valibot` | 1.5.0 | 32.8 M | 2026-09 | MIT | Modular, small bundles |
| `joi` | 18.3.2 | 31.2 M | 2026-11 | BSD-3-Clause | Node 20+. Depends on `@standard-schema/spec` |
| `class-validator` | 0.15.1 | 16.9 M | 2026-02 | MIT | Decorators; needs `class-transformer` |
| `class-transformer` | 0.5.1 | 17.3 M | **2022-12** | MIT | No release in almost four years |
| `yup` | 1.7.1 | 15.1 M | 2025-09 | MIT | Mostly forms |
| `arktype` | 2.2.10 | 3.0 M | 2026-11 | MIT | Small user base |

All Verified from the registry.

- **Standard Schema** (Verified): a schema exposes `~standard` with `version: 1`, `vendor`, optional `types`, and `validate(value)` returning `{value}` or `{issues: [{message, path?}]}`. A second spec, Standard JSON Schema, covers conversion to JSON Schema. Which libraries implement it: Joi 18 depends on the spec package (Verified); Zod, Valibot and ArkType are named by the NestJS docs as accepted by its Standard Schema pipe (Verified there); TypeBox: Unknown.
- **Zod 4** (Verified): unknown object keys are stripped by default; `z.strictObject` rejects them; `z.looseObject` passes them through. `z.record` rejects keys that do not match. Errors: `z.treeifyError`, `z.flattenError`, `z.prettifyError`; issues carry `code`, `path`, `message`. Whether issues include the input value by default: Unknown. Handling of `__proto__` keys: not documented, Unknown.
- **Joi 18** (Verified, API.md): defaults are `abortEarly: true`, `allowUnknown: false`, `stripUnknown: false`, `convert: true`, `presence: 'optional'`, `errors.escapeHtml: false`. So Joi coerces types by default and rejects unknown keys by default. Static type inference from a Joi schema: not found in the part of the API read. Unknown.
- **class-validator** (Verified, README): `forbidUnknownValues` defaults to true and must stay true; `whitelist` strips undecorated properties; plain objects must be turned into class instances first.
- **Valibot** (Reported, its own comparison page): 1.37 kB for a login form against 15 to 18 kB for Zod and 4 to 7 kB for Zod Mini; runtime speed similar to Zod 4.
- **Security rules that apply to every library:**
  - Mass assignment: reject or strip unknown keys at the boundary, then map to the domain object by name. Never spread a parsed body into a database write.
  - Prototype pollution: never merge parsed input into an existing object; test with a `__proto__` and a `constructor` key.
  - Coercion: off unless a query string or form needs it; Joi's default `convert: true` is the trap when moving to Zod.
  - Limits: maximum string length, array length and nesting depth in the schema, plus the body size limit of the server.
  - Error bodies: return `path` and `message`, never the rejected value (it may be a password).
  - Do not build schemas from user input (regular expressions and deep recursion can exhaust the CPU).

When not to add a validation library: a framework already validates at that boundary (Elysia with TypeBox, FastAPI with Pydantic, NestJS DTOs). Use the framework's path.

### 3.9 Logging

| Library | Version | Downloads a week | Last publish | Notes |
|---|---|---|---|---|
| `pino` | 10.4.0 | 75.9 M | 2026-10-02 | Redaction built in (`@pinojs/redact`), transports in worker threads |
| `winston` | 3.19.0 | 33.8 M | 2025-12-07 | No built-in redaction; formats through `logform` |
| `pino-http` | 11.0.0 | 9.0 M | 2026-08 | Request logger |
| `nestjs-pino` | 5.3.2 | 4.5 M | 2026-11 | NestJS 11.0.8+ or 12.0.2+, pino 10, Node 22.12+ |
| `nest-winston` | 2.0.0 | 1.2 M | 2026-09 | NestJS 11 or 12, winston 3 |
| `bunyan` | 1.8.15 | 5.4 M | old | Version unchanged for years |
| `log4js` | 6.9.1 | 8.2 M | 2026-06 | Apache-2.0 |
| `@logtape/logtape` | 2.4.3 | 1.0 M | 2026-11 | New, small user base |
| `@opentelemetry/instrumentation-pino` | 0.71.0 | n/a | 2026-11 | pino `>=5.14 <11` |
| `@opentelemetry/instrumentation-winston` | 0.70.0 | n/a | 2026-11 | winston 1 to 3 |

All MIT unless noted. Verified from the registry.

- **Pino redaction** (Verified, repository docs): `redact: { paths, censor, remove }`; default replacement `[Redacted]`; `*` wildcard; paths are case-sensitive; about 2 % overhead for explicit paths, more for wildcards; **paths must never come from user input**.
- **Pino transports** run off the main thread; `pino-pretty` is for development only (Verified, README). Pino on Bun: Unknown.
- **Winston** (Verified, README): default format JSON, default keys `message` and `timestamp` (through formats), `child()` for bound fields, exception and rejection handlers, no redaction feature. No maintenance notice in the README; one release in the last twelve months.
- **OpenTelemetry** (Verified, instrumentation READMEs): both instrumentations add `trace_id`, `span_id` and `trace_flags` inside an active span, and can forward records to the Logs SDK (`disableLogSending` turns that off). These names match the repository's log line.
- **Field mismatches to solve in the adapters:** Pino writes a numeric `level` and epoch `time` by default; Winston writes `message` and `timestamp`. The repository's line needs string `level`, ISO `time`, `msg`, `service`, `requestId`.
- **Security rules:** allowlist what a request log contains (method, route, status, duration, request ID); never log bodies, headers, cookies, tokens, connection strings or whole HTTP-client error objects; redaction is the second line, not the first; log injection is prevented by JSON encoding and the request-ID pattern in the contract; `LOG_LEVEL=debug` in production is a data-exposure decision.

When not to add a library: a small NestJS service can use the built-in JSON console logger; Bun and Elysia assets already take an injected `log` function; Go uses `slog`; Python uses its own logging. The log line is the contract, not the library.

## 4. Decision rules

Each rule is applied top down. The first match wins. Rule 1 is always: **an existing project keeps what it has**, unless the user approves a migration.

### 4.1 Web end-to-end: Playwright or Cypress

1. The project has one of them: keep it. It has both: keep both, add new tests to the one recorded in the manifest.
2. New project: Playwright.
3. Choose Cypress for a new suite only if the team already works in Cypress and the app is single-origin apart from sign-in.
4. Never Cypress if a journey needs two tabs, two browsers at once or native events.
5. Cypress Cloud, `--record`, `cy.prompt`: only after a yes that names the cost and that data leaves the project.
6. Moving between them: one journey at a time, both gates green, old spec deleted only after the new one failed once on a deliberate break. Needs approval.

### 4.2 Unit runner: Vitest or Jest

1. Keep the runner recorded for the package.
2. New TypeScript or JavaScript package: Vitest.
3. Expo and React Native: Jest with `jest-expo`.
4. Node older than 22.12 and no upgrade planned: Jest.
5. Jest to Vitest: one package at a time, test count and names compared before and after, with approval.

### 4.3 Mobile end-to-end

1. Existing Detox, Appium or Patrol suite: keep it.
2. New suite for Expo, React Native or Flutter on simulators and emulators: Maestro.
3. Tests must run on a physical iPhone: not Maestro. Say so and stop.
4. Flutter widget behaviour: `integration_test`, not this skill.

### 4.4 React client app

1. Existing router and data library: keep them.
2. Needs SSR, server components or per-request server rendering now: `nextjs-web-bootstrap`.
3. New SPA behind a sign-in: Vite + React Router data mode + TanStack Query.
4. Public pages that must be pre-rendered, or SSR is likely later: React Router framework mode with `ssr: false` and `prerender`.
5. Heavy use of typed search parameters, or the team already uses TanStack Router: Vite + TanStack Router.
6. Create React App project: move to Vite and keep its router. No new feature work on `react-scripts`.

### 4.5 Schema validation

1. The framework validates at this boundary (Elysia and TypeBox, FastAPI and Pydantic, NestJS DTOs): use that.
2. The project already uses a library: keep it.
3. New TypeScript code: Zod 4.
4. Browser bundle size is a measured problem: Valibot.
5. JSON Schema or OpenAPI is the source of truth: TypeBox.
6. Plain JavaScript on Node with hapi or an existing Joi habit: Joi.
7. Joi to Zod: only with approval, route by route, behind the same port, with characterisation tests first. Watch coercion and unknown-key defaults.

### 4.6 Application logging

1. The service already writes the contract line: keep its logger.
2. It uses a logger that can be configured to write the line (Winston, Bunyan, log4js): configure it. Replace it only if it cannot redact or correlate.
3. New Node service: Pino.
4. Small NestJS service with no transport or redaction need: built-in logger with `json: true`. Otherwise `nestjs-pino`.
5. Bun and Elysia: the injected `log` function, with Pino behind it only after it is shown to work on that Bun version.
6. Bunyan: plan a move to Pino; it is no longer released.

## 5. Design

Method: `skills/software-engineering-architecture-patterns/SKILL.md` (size, alternatives, change test, plug-and-play test) and the owner's standing rules. Sizes: every item below is "Significant" (new dependency or cross-skill rule). None is hard to reverse.

### 5.1 Add, extend, rename, leave

| Action | Skill | What |
|---|---|---|
| Add | `cypress-web-e2e` | Cypress as a second web end-to-end runner on the same gates |
| Add | `maestro-mobile-e2e` | Mobile end-to-end flows and a gate |
| Add | `react-vite-spa-bootstrap` | Client-side React app, mirrors the Angular skill's contract |
| Add | `schema-validation-zod-joi` | Validation port, error mapping, decision rule, migration |
| Add | `structured-logging-pino-winston` | Logger port, two adapters, conformance check |
| Rename + extend | `jest-unit-integration-testing` to `vitest-jest-unit-integration-testing` | Name shows both runners; add Jest to Vitest reference; integrity gate learns Cypress files |
| Extend (small) | `angular-web-bootstrap` | Scaffold flags for analytics and AI config |
| Extend (small) | `log-aggregation`, `opentelemetry-jaeger-tracing` | Point to the contract's log line and the new logging skill; stop restating the format |
| Extend (small) | `playwright-web-e2e` | Drop "or Cypress" from the description; point to `cypress-web-e2e` |
| Extend (small) | `flaky-test-management` | Rows for Cypress and Maestro in the runner table |
| Extend (small) | `react-native-expo-bootstrap`, `flutter-mobile-bootstrap`, `accessibility-testing` | Name the new test skills as next skills |
| Extend (small, own approval) | `nestjs-api-bootstrap` | `details.fields` as `{path, message}` objects, see 5.7 |
| Extend | `engineering-contract` | Port row, log line, `LOG_LEVEL`, validation failure line, test file line |
| Leave | all backend skills | Gap stated; optional addition 1 |

Not chosen:

- **A separate Vitest skill.** Rejected: it would own the same config, the same gates and the same `verify.d` files as the existing skill. Two owners for one file breaks the contract.
- **One skill per validation library (Zod, Joi, Valibot, ...).** Rejected: four or more listing entries for one decision; the decision rule and the error mapping would be repeated in each; a project uses one library per boundary.
- **One skill per logger.** Rejected for the same reasons. The log line is shared; only an adapter differs.
- **Logger assets inside `log-aggregation`.** Rejected: that skill is infrastructure (Loki, Alloy, retention). A service bundle needs the logger without the collector.
- **A generic `web-e2e` skill with Playwright and Cypress references.** Rejected: users ask for the tool by name, the two tools share almost no configuration, and the Playwright skill is already verified. The shared part is the gate, which is already separate.

### 5.2 Listing budget and discovery

- README: harnesses list every name and description within about 8,000 characters. The whole repository is already at 23,993, so nobody installs everything; bundles matter.
- Each new skill adds 214 to 241 characters. Capability skills keep validation and logging at one entry each instead of two to four.
- Names carry the words users type: `cypress`, `maestro`, `vitest`, `jest`, `react`, `vite`, `spa`, `zod`, `joi`, `pino`, `winston`. Descriptions carry the rest (Valibot, ArkType, TypeBox, class-validator, Bunyan, TanStack, Create React App).

### 5.3 Plug-in points

How competing tools attach, and what a swap changes.

| Capability | Stable attachment point (project side) | Options that plug in | A swap changes | Does not change |
|---|---|---|---|---|
| Unit and integration tests | package scripts `test:unit`, `test:integration`; JUnit in `reports/`; manifest `testRunner` | Vitest, Jest | runner config, dev dependencies, mock syntax in tests | `verify.d` scripts, `check-tests.mjs`, baseline file, CI |
| Web end-to-end | one `scripts/verify.d/75-*.sh` per runner, found by its config file; JUnit judged by `check-tests.mjs`; app side: `E2E_SERVER_COMMAND`, `/health/ready`, `/login`, `e2e/oidc.sh`, test user variables | Playwright (`75-e2e.sh`, suite `e2e`), Cypress (`75-e2e-cypress.sh`, suite `e2e-cypress`) | runner config, spec files, one `verify.d` file | the app, the sign-in helper, CI, the other runner |
| Mobile end-to-end | `.maestro/` flows; `scripts/verify.d/78-mobile-e2e.sh`; JUnit `reports/mobile-e2e.xml`; app side: stable `testID` or semantics identifiers | Maestro now; Detox or Patrol later | flows and that one script | the app's identifiers, CI entry point |
| Validation | `src/validation/parse.ts`: takes any Standard Schema, returns a typed value or throws one `ValidationError` with `fields: [{path, message}]`; one mapper to the contract error body | Zod, Valibot, ArkType, Joi 18 directly; TypeBox or class-validator through the framework's own path | schema files | handlers, error mapper, clients |
| Logging | `src/logging/logger.ts`: a five-method `Logger` port and `createLogger()`; the contract log line; `scripts/check-log-line.mjs` | Pino adapter, Winston adapter, Nest built-in, the Elysia `log` function | one adapter file and one dependency | call sites, log line, collector, alerts |
| Web client | `API_BASE_URL`, `/app-config.json` at container start, `auth-contract.ts`, health paths, NGINX container | Angular (exists), React SPA (new), Next.js (exists) | the client app | gateway, auth module, deployment |

Change test, applied to each new attachment (three ordinary later changes):

1. *CI rule added or made conditional.* CI runs only `scripts/verify.sh` (`skills/engineering-contract/SKILL.md:95`). New skills add files under `scripts/verify.d/` and never edit `ci.yml`. Passes.
2. *A check is removed.* Delete that skill's `verify.d` file. Nothing else refers to it. Passes.
3. *A tool is replaced* (Cypress by Playwright, Winston by Pino, Joi by Zod). See the "A swap changes" column: the change stays inside the tool's own files. Passes.

One place failed the test before the fix proposed here: the test-integrity gate reads only Playwright-style names and `expect` assertions, so adding Cypress would have needed a manual exception. The plan extends the gate once, in its owner skill, by file pattern.

### 5.4 Fit with `engineering-contract`

| Topic | Fit | Change needed |
|---|---|---|
| Ports | Vite's default dev port 5173 is free in the registry (`SKILL.md:37-53`) | New row "React SPA (Vite)" 5173, and a `PORT_OWNERS` entry in `scripts/lib/config.mjs` |
| Health | "Frontends follow the same health paths" (`:33`). The SPA container answers `/health/live` and `/health/ready` like the Angular one | none |
| Environment | `API_BASE_URL`, `APP_ENV`, `PORT` exist. `LOG_LEVEL` is used by two skills but is not in the table | Add `LOG_LEVEL` |
| Auth | Browser tokens in HttpOnly cookies through the gateway or BFF (`:87`). A SPA has no server, so the login module runs in the gateway (default) or as its own service on 3019. This is already the Angular design | none |
| Errors | Error body exists (`:27`). The validation failure shape is a convention in three assets, not in the contract | Add one line: 422, `VALIDATION_FAILED`, `details.fields: [{path, message}]`, unknown fields rejected |
| Log line | Stated in `log-aggregation`, repeated in the tracing skill | Add one row "Log line" to Runtime defaults; both skills link to it |
| `verify.d` numbers | 70 to 89 is integration and end to end (`:109`) | `75-e2e-cypress.sh`, `78-mobile-e2e.sh`. Frontend build check follows the Angular precedent: `50-react-spa.sh` |
| Test files | "end-to-end `e2e/**/*.e2e.*`" (`:113`) | Add: Cypress keeps `cypress/e2e/**/*.cy.*`; mobile flows live in `.maestro/` |
| File ownership | New owned paths are inside each skill's own folders | Table unchanged; each skill lists its paths |
| Manifest | `testRunner` records the unit runner. End-to-end runner, validator and logger choices are recorded with `record decision` | No schema change |

Why Cypress keeps its own file names: if Cypress specs were named `e2e/**/*.e2e.ts`, the shipped Playwright config (`testMatch: '**/*.e2e.ts'`) would pick them up when both runners are present during a migration.

### 5.5 Browser auth and the SPA

- `skills/identity-provider-auth-contract/references/browser-login.md:17-27` already covers a client on another origin: set `AUTH_REDIRECT_URI` to the gateway's callback, keep app and gateway on one registrable domain, CORS with credentials for the exact origin, `Origin` checked on cookie writes.
- The SPA needs: `credentials: 'include'` only towards the configured gateway origin; one shared refresh on parallel 401 responses; `/me` for the session; `/login` as the sign-in page; no token ever readable by script. The Angular assets implement exactly this and are the model.
- No change to the auth skill is needed. A "backend for frontend" for a SPA means the login module at the gateway, not a server inside the SPA.
- Local development: the Vite dev server origin (`http://localhost:5173`) must be in the gateway's `CORS_ALLOWED_ORIGINS` and be the login module's `PUBLIC_BASE_URL`.

### 5.6 OpenTelemetry and logging

- One owner per concern after the change: the contract owns the log line; `structured-logging-pino-winston` owns the logger module in each service; `log-aggregation` owns collection, labels and retention; `opentelemetry-jaeger-tracing` owns spans.
- Correlation without editing the tracing skill's files: the adapters read the active span through `@opentelemetry/api` (`trace.getActiveSpan()`) in a Pino `mixin` or a Winston format. With no SDK loaded this is a no-op. If the project also loads the Pino or Winston instrumentation, it writes the same three keys with the same values.
- Log sending through the Logs SDK stays off by default. Logs go to stdout and the collector ships them (`skills/log-aggregation/SKILL.md:21`). Two paths would duplicate lines.
- Redaction stays twice: logger first, collector second (`skills/log-aggregation/SKILL.md:23`).

### 5.7 Validation and the error shape

- The port throws one error type. One mapper turns it into the contract body with status 422 and `details.fields`. Issue `path` arrays are joined with dots, as the Elysia and FastAPI assets already do.
- API boundaries use strict objects, matching `forbidNonWhitelisted` in NestJS and `normalize: false` in Elysia.
- `env-secrets-management` keeps the environment boundary. `openapi-asyncapi-contracts` keeps API documents. The new skill links to both and does not restate them.
- Follow-up for the NestJS skill's owner: emit `{path, message}` objects in `details.fields`. Listed in the plan as a small cross-reference task, since it changes a response body and needs a yes.

### 5.8 Validator, catalogue, bundles, tests

| Item | Change |
|---|---|
| `scripts/lib/config.mjs` | `PORT_OWNERS['React SPA (Vite)']`; `RETIRED_NAMES` gains `jest-unit-integration-testing` if the rename is approved. No logic change |
| `scripts/lib/validate.mjs` | none |
| `catalog.json` | regenerated |
| `bundles/` | `mobile-app` gains `maestro-mobile-e2e`; new `react-spa-web`; two bundles follow the rename |
| `tests/repository.test.mjs` | routing test passes once rows exist; self-contained tests of new skills added to the list; the renamed name in two places; one new test that the two copies of `oidc.sh` are identical |
| Routing table | five new rows; one renamed |
| `skills/software-engineering-architecture-patterns/references/catalog.md` | new skill names added where a row lists skills |
| README, CHANGELOG | one line each for the new bundle and the changes |

### 5.9 Plugin packaging

A separate effort packages skills as plugins. This work changes the total from 115 to 120 skills and renames one. If plugins are cut by bundle, `mobile-app` and the new `react-spa-web` change content. Nothing else here depends on that effort.

## 6. Risks

| Risk | Effect | Handling |
|---|---|---|
| Integrity gate does not understand Cypress | Focused or assertion-free Cypress specs pass, or every spec is flagged | Extend the gate in its owner skill before the Cypress skill is accepted; prove with fixtures |
| Mobile device runs in `verify.sh` | Every developer and every CI run would need an emulator | Static flow checks always; device run only when a device variable is set; own workflow |
| `curl \| bash` installer for Maestro | Unpinned remote code | Pin `MAESTRO_VERSION`; prefer Homebrew or the release zip; never run in a skill without a yes |
| Hosted services promoted by the tools | Data leaves the project, cost | Cypress Cloud, `cy.prompt`, Maestro Cloud, EAS: approval stops in each skill; telemetry variables set off |
| Scaffolders add vendor agent files or telemetry | Unreviewed instructions land in the project | `--no-agent-skills` (React Router), `--ai-config none` (Angular), as the NestJS skill already does |
| React templates default to Oxlint | Two linters, or none wired to the gate | `--eslint` on `create-vite` unless the project chose Oxlint |
| Rename of the unit-testing skill | 32 lines in 15 files (one is the audit document, which stays as history) | One mechanical commit by the integrator before lanes start; old name retired in the validator |
| Two copies of `oidc.sh` | Drift in a security-relevant script | Repository test that both copies are identical |
| Versions move fast | Pins age within weeks | `last-verified` only when checked; every skill has a version lookup step |
| Duplicate NGINX container assets (Angular, React) | Two copies | Accepted at two copies; extract at a third (`skills/software-engineering-principles/SKILL.md:44`) |

## 7. Optional additions, ranked

Proposed separately. Each needs a yes. Evidence is from the registry on 2026-11-29.

| Rank | Addition | Evidence | Why it is a gap | Size |
|---|---|---|---|---|
| 1 | `node-http-api-bootstrap` (Express, Fastify or Hono behind one composition root) | `express` 194.7 M, `hono` 105.9 M, `fastify` 22.5 M a week; no skill | Largest base of existing Node services has no hardening path (health, error body, token check, validation, shutdown). Would reuse the new validation and logging skills | L |
| 2 | Oxlint or Biome as a lint and format option | `oxlint` 49.3 M, `@biomejs/biome` 27.5 M a week; `create-vite` and NestJS 12 scaffolds default to Oxlint (`skills/nestjs-api-bootstrap/SKILL.md:52`) | The lint owner assumes ESLint. Scaffolds now produce something else. Could be an extension of `eslint-typescript-setup` instead of a new skill | M |
| 3 | API mocking with MSW for client and integration tests | `msw` 33.2 M a week, v3.0.8, Node 22.12+ | The React SPA and Expo skills test API clients with hand-written stubs. One reference inside the unit-testing skill may be enough | S |

Considered and not proposed: Vue, Nuxt, Svelte, Astro frontends (no request, would add four skills); tRPC (7.7 M, niche beside OpenAPI and GraphQL already covered); Storybook (already inside the component library skills); state libraries such as Zustand or Redux (a choice inside an app, not a skill); mutation testing with Stryker (7.7 M, useful later as a reference).

## 8. Unknowns

1. Cypress: whether WebKit support is still experimental; the current flake-detection strategy names; whether the built-in JUnit reporter still writes one file per spec; which AI provider `cy.prompt` uses.
2. Cypress 15.0.0 breaking changes: the changelog is 651,000 characters; only the first 100,000 were read.
3. Maestro: exit code on a failed flow; supported Android API levels (two official pages disagree); release tag format for a pinned zip download; cost of the EAS `maestro` job; whether checksums are published.
4. Maestro star count and issue activity: the GitHub API was rate limited.
5. TanStack Router: a non-interactive scaffold command.
6. Angular: whether `--defaults` answers the AI-config prompt; official documentation of `NG_CLI_ANALYTICS`.
7. Zod: whether issues contain the input value by default; behaviour with a `__proto__` key. Both get a test in the plan.
8. Joi: static type inference from a schema in version 18.
9. TypeBox: Standard Schema support; the relation between `@sinclair/typebox` 0.34 and `typebox` 1.x for Elysia users.
10. Pino on Bun (worker-thread transports).
11. Whether any harness picks a renamed skill correctly from an old lock file. The installer's `update` path is not specified for renames.

## 9. Sources

Opened on 2026-11-29 unless noted.

Registry (Verified): `npm view <package> version engines license time dependencies` and `https://api.npmjs.org/downloads/point/last-week/<package>` for every package named above.

Cypress
- https://docs.cypress.io/app/references/changelog (first 100,000 characters)
- https://docs.cypress.io/app/references/advanced-installation
- https://docs.cypress.io/app/references/command-line
- https://docs.cypress.io/app/references/configuration
- https://docs.cypress.io/api/commands/session
- https://docs.cypress.io/api/commands/prompt
- https://docs.cypress.io/app/guides/authentication-testing/social-authentication
- https://docs.cypress.io/app/references/trade-offs
- https://docs.cypress.io/app/guides/cross-browser-testing
- https://docs.cypress.io/app/continuous-integration/overview
- https://www.cypress.io/pricing

Maestro
- https://github.com/mobile-dev-inc/Maestro/releases
- https://raw.githubusercontent.com/mobile-dev-inc/Maestro/main/CHANGELOG.md
- https://raw.githubusercontent.com/mobile-dev-inc/Maestro/main/README.md
- https://docs.maestro.dev/maestro-cli/how-to-install-maestro-cli
- https://docs.maestro.dev/maestro-cli/how-to-install-maestro-cli/update-the-maestro-cli
- https://docs.maestro.dev/maestro-cli/environment-variables
- https://docs.maestro.dev/maestro-cli/maestro-cli-commands-and-options
- https://docs.maestro.dev/maestro-cli/run-your-first-test-with-the-maestro-cli
- https://docs.maestro.dev/maestro-flows/workspace-management/project-configuration
- https://docs.maestro.dev/getting-started/installing-maestro (Studio requirements)
- https://docs.expo.dev/eas/workflows/examples/e2e-tests/

Vitest
- https://vitest.dev/guide/migration.html
- https://vitest.dev/guide/migration/jest

React, Vite, routers
- https://react.dev/learn/creating-a-react-app
- https://react.dev/learn/build-a-react-app-from-scratch
- https://react.dev/blog/2025/02/14/sunsetting-create-react-app
- https://reactrouter.com/start/modes
- https://reactrouter.com/how-to/spa
- https://reactrouter.com/start/framework/installation
- https://vite.dev/guide/
- https://tanstack.com/start/latest/docs/framework/react/overview
- https://tanstack.com/router/latest/docs/framework/react/quick-start
- `create-vite@9.4.0 --help` and `create-react-router@8.5.3 --help`, run through `npx` in a scratch folder (downloaded to the npm cache only)

Angular, NestJS
- https://angular.dev/cli/new
- https://angular.dev/cli/analytics and https://angular.dev/cli/analytics/disable
- https://docs.nestjs.com/techniques/validation
- https://docs.nestjs.com/techniques/logger

Validation
- https://zod.dev/ , https://zod.dev/api , https://zod.dev/error-formatting
- https://raw.githubusercontent.com/hapijs/joi/master/API.md (first 100,000 characters)
- https://standardschema.dev/
- https://valibot.dev/guides/comparison/
- https://raw.githubusercontent.com/typestack/class-validator/develop/README.md

Logging
- https://raw.githubusercontent.com/pinojs/pino/main/README.md
- https://raw.githubusercontent.com/pinojs/pino/main/docs/redaction.md
- https://raw.githubusercontent.com/winstonjs/winston/master/README.md
- https://raw.githubusercontent.com/iamolegga/nestjs-pino/master/README.md
- https://raw.githubusercontent.com/open-telemetry/opentelemetry-js-contrib/main/packages/instrumentation-pino/README.md
- https://raw.githubusercontent.com/open-telemetry/opentelemetry-js-contrib/main/packages/instrumentation-winston/README.md

Could not be opened or gave no content
- https://docs.cypress.io/ai/overview (404)
- https://docs.cypress.io/app/guides/cross-browser-testing/launching-browsers (404)
- https://joi.dev/api/ (404; the repository's API.md was used)
- https://getpino.io/#/docs/redaction (rendered in the browser only; the repository file was used)
- https://angular.dev/cli/environment-variables (served the home page)
- https://api.github.com/repos/... (rate limited; release page and raw files were used)
- Context7 was available but not needed: the official pages answered the questions.
