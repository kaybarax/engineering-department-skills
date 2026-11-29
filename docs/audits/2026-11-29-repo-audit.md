# Repository audit — 29 November 2026

Full findings from a read of all 79 skills, the two scripts, the catalogue and the bundles. Nothing in the repository was changed by the audit itself.

> **Status:** the findings below describe the repository as imported (first commit). They have since been worked through; see [2026-11-29-fix-report.md](2026-11-29-fix-report.md).

## How to read this file

- A citation such as `husky-security-hooks:93` means line 93 of `skills/husky-security-hooks/SKILL.md` as the file stood on 29 November 2026. Line numbers will drift once skills are edited.
- Every defect has an ID (`F-04`, `B-12`, …) so fixes can refer to it.
- `[certain]` — the reviewer was sure from their own knowledge. `[verify]` — plausible, but must be checked against current official documentation before acting. **No `[verify]` item was checked online.**
- `re-read` — the cited lines were read a second time during the audit and the skill text is as described. It confirms what the skill says; it is not an independent test of the technical claim.
- Grades (A–D) are reviewer judgment, not a measurement.

## Method

1. Mechanical checks by script: validator run, catalogue/bundle/folder cross-check, reference check, pattern counts, description sizes, installer and validator exercised against throwaway folders.
2. The orchestrator, the architecture-patterns companion and `nestjs-api-bootstrap` were read in full directly.
3. The other 76 skills were read line by line by six reviewers, one per domain, each with the same rubric: technical accuracy, executability, guardrails, existing-project safety, contradictions, security.
4. A seventh reviewer read the official documentation of nine agent harnesses to establish how each discovers skills.
5. The cited lines of 40 of the most serious defects were re-read to confirm the reports; those carry a `re-read` marker. Two reviewer claims turned out overstated and are corrected in place (`C-02`, `C-05`).
6. Every line number cited in this file (264) was checked by script to exist in the named skill file.

---

## 1. Summary

The structure is sound: one consistent template, broad coverage, clear separation between new-project and existing-project paths. Three things stand between it and its purpose.

1. **It says what to build, not how to work.** Almost nothing constrains agent behaviour: no evidence requirement, few stop gates, no test integrity rules, nothing on multiple agents.
2. **The skills do not agree with each other.** Health paths, ports, auth model, environment names and file ownership differ between skills, because the shared manifest that should settle them has no schema and no skill writes to it.
3. **The content has 168 listed defects** (section 8), a handful of them dangerous, and the checks that should catch them do not exist. A further 38 findings cover the scripts, the catalogue, harness compatibility and the two core skills (sections 3, 4 and 7), 206 in all.

Reviewer grades for 77 skills: no A, 29 in the B range, 45 in the C range, 3 in the D range.

---

## 2. Inventory

| Item | State |
|---|---|
| Skills | 79 folders, one `SKILL.md` each, 80–151 lines, about 8,900 lines in total |
| Template | 77 skills use the same ten sections; the orchestrator and the architecture companion use their own |
| Supporting files | None. No skill has `references/`, `templates/` or `scripts/`, although the README describes them |
| Catalogue | `catalog.json`: 79 entries, 14 departments, matches the folders exactly |
| Bundles | 3, all resolving to real skills; together they cover 23 of 79 skills |
| Scripts | `validate-skills.sh`, `install-skills.sh`; both pass ShellCheck |
| Repository | No commits, no remote, no LICENSE, no CONTRIBUTING, no CHANGELOG, no CI, no plugin manifest |

Skills per department: foundations 4, workspace topologies 4, Node/TS quality 5, backend and gateway 9, web 3, mobile 2, design system 3, data and workers 6, smart contracts 5, blockchain capabilities 10, infrastructure and deployment 13, observability and security 6, QA and CI/CD 5, AI and platform services 4.

---

## 3. Mechanical findings

### 3.1 Validator

`./scripts/validate-skills.sh` reports 79 skills, 0 errors. It checks four things: `SKILL.md` exists, first line is `---`, a `name:` line equals the folder name, a `description:` line exists, and the text contains the string `software-engineering-architecture-patterns`.

- **M-01** A test skill with an empty description, no sections and a reference to a non-existent skill passes validation.
- **M-02** The `name:` and `description:` checks are not limited to the frontmatter block.
- **M-03** Nothing validates `catalog.json`, the bundles, cross-references between skills, required sections, description length or wording.
- **M-04** `exit "${errors}"` uses the error count as the exit code; 256 errors would exit 0.

### 3.2 Dead skill references

The "Next Recommended Skills" lines name **22 skills that do not exist, 92 times, in 54 of the 79 skills**. These are left over from renames. (An earlier chat summary of this audit said 19; that count came from a looser pattern that both missed real cases and included example service names. This table is the exact count for the handoff lines.)

| Dead name | Uses | Probably means |
|---|---|---|
| `ci-cd-github-actions` | 17 | `github-actions-ci-cd` |
| `opentelemetry-observability` | 13 | `opentelemetry-jaeger-tracing` |
| `docker-compose-local-infra` | 11 | `docker-compose-local-stack` |
| `ci-github-actions-pipeline` | 8 | `github-actions-ci-cd` |
| `opentelemetry-jaeger-setup` | 7 | `opentelemetry-jaeger-tracing` |
| `playwright-e2e-visual-testing` | 4 | `playwright-web-e2e` |
| `docker-production-hardening` | 4 | no equivalent skill |
| `nestjs-backend-service` | 4 | `nestjs-api-bootstrap` |
| `bun-elysia-api-service` | 4 | `bun-elysia-api-bootstrap` |
| `opentelemetry-jaeger-observability` | 3 | `opentelemetry-jaeger-tracing` |
| `vps-production-deploy` | 3 | `self-managed-vps-cloud` |
| `sentry-error-monitoring` | 2 | no equivalent skill |
| `observability-otel-prometheus` | 2 | `prometheus-metrics-alerting` |
| `docker-containerization` | 2 | no equivalent skill |
| `integration-testing-suite` | 1 | `jest-unit-integration-testing` |
| `cdn-reverse-proxy-vps` | 1 | `nginx-reverse-proxy` |
| `vps-cloud-hardening` | 1 | `self-managed-vps-cloud` |
| `k6-load-testing` | 1 | `load-performance-testing` |
| `api-gateway-elysia-bun` | 1 | `elysia-api-gateway-bootstrap` |
| `openapi-contract-governance` | 1 | `openapi-asyncapi-contracts` |
| `testing-vitest-jest` | 1 | `jest-unit-integration-testing` |
| `playwright-e2e-testing` | 1 | `playwright-web-e2e` |

At least one more dead reference sits outside the handoff lines (`ai-agent-github-workflows:35`). Relative markdown links between skills all resolve.

### 3.3 Orchestrator coverage

The orchestrator names 30 skills explicitly and 15 through the `smart-contract-*` / `blockchain-*` wildcards. It never mentions these 33:

`admin-dashboard-bootstrap`, `ai-agent-github-workflows`, `async-queue-workflow-service`, `audit-logging-rbac-service`, `azure-deployment`, `backup-restore-disaster-recovery`, `billing-payments-service`, `cloudflare-web-deployment`, `eas-mobile-deployment`, `engineering-docs-adr-runbooks`, `env-secrets-management`, `github-iac-governance`, `go-service-bootstrap`, `google-cloud-deployment`, `jest-unit-integration-testing`, `load-performance-testing`, `nginx-reverse-proxy`, `notifications-email-service`, `object-storage-media-pipeline`, `openapi-asyncapi-contracts`, `postgresql-migrations-orm`, `python-fastapi-pydantic-bootstrap`, `railway-deployment`, `realtime-websockets-sse`, `release-versioning-publishing`, `search-analytics-feature-flags`, `security-hardening-jwt-auth`, `shared-sdk-services-package`, `shared-utils-package`, `shellcheck-script-linting`, `supabase-deployment`, `vercel-web-deployment`, `workspace-taxonomy-refactor`.

Sixteen skills are not pointed to by any other skill at all.

### 3.4 Shared manifest

`engineering-manifest.json` is defined only as an example inside the orchestrator. Eleven specialist skills list it as an optional input. No specialist skill is told to write to it. It has no schema, no version field, and the shapes of `services` and `skillsApplied` are undefined.

### 3.5 Behaviour signals

Counts of skills whose text matches a pattern. These are text matches, so treat them as indicators.

| Signal | Skills (of 79) |
|---|---|
| Separate new-project and existing-project paths | 78 |
| Mentions rollback | 78 |
| Shell verification block | 77 |
| Says to check the latest version | 75 |
| Says to baseline or re-run existing tests | 22 |
| Has a confirm, ask or approval step | 18 |
| Asks for evidence or command output | 3 |
| Mentions `AGENTS.md` or `CLAUDE.md` | 2 |
| Says not to invent or guess | 1 |
| Mentions acceptance criteria or definition of done | 1 |
| Mentions test-first | 0 |
| Mentions subagents, swarms or parallel agents | 0 |

### 3.6 Descriptions

- Length is 167–346 characters, median 220; all within the 1,024-character limit of the Agent Skills specification.
- Together the 79 names and descriptions are about 19,900 characters.
- One description of 79 says when to use the skill. The rest list what the skill contains, mostly opening "Bootstrap or harden…".
- All 79 use a folded YAML scalar (`description: >-`). No harness documents whether this is parsed; a single line is the safe form.
- `catalog.json` carries a second, different hand-written summary for every skill (0 of 79 identical to the frontmatter description).
- Thirteen skills contain 19 floating `:latest` / `@latest` references.

### 3.7 Installer

Tested against throwaway folders.

- **M-05** Installing one skill does not install the mandatory architecture companion, so the "Mandatory Companion" link is dead in the target project.
- **M-06** An unknown skill name prints a warning and exits 0.
- **M-07** Reinstalling replaces the skill folder with `rm -rf` and discards local edits without warning.
- **M-08** The `--skill` value is not validated. `--target <project> --dest src --skill ../scripts` deleted the project's `scripts/` folder and replaced it with this repository's `scripts/`.
- **M-09** `--target` with no value crashes with "unbound variable" instead of printing usage.
- **M-10** Bundle installs need Node; single-skill installs do not. Not documented.
- **M-11** Nothing is written to the target's `AGENTS.md`, no version is recorded, and there is no update or uninstall.
- **M-12** The default destination `.agents/skills` is not read by Claude Code (see section 4). The README does not say so.

### 3.8 README and catalogue

- **M-13** README line 15 says "all 61 skills"; lines 3 and 41 say 79.
- **M-14** The README structure diagram shows `references/`, `templates/` and `scripts/` under each skill; none exist.
- **M-15** Every catalogue entry has `status: implemented`, so the field carries no information. The `source` field (`repo`, `roadmap`, `core`, and combinations) describes where the skill came from and means nothing to a consumer.
- **M-16** The catalogue has no dependency, tag, version or last-verified fields.
- **M-17** The `minimal-fullstack` bundle is monorepo-based, while `AGENTS.md` makes standalone the default.

---

## 4. Harness compatibility

From each harness's own documentation, read on 29 November 2026. `unverified` marks what the documentation did not state.

| Harness | Project folder(s) scanned | Reads `.agents/skills` | How skills reach the model | Always-loaded file |
|---|---|---|---|---|
| Claude Code | `.claude/skills/` (also nested and user-level `~/.claude/skills/`) | Not documented; assume no | Every name and description listed, within a budget of 1% of the context window; least-used descriptions dropped first; 1,536 characters per entry | `CLAUDE.md` |
| Codex CLI | `.agents/skills` from the working folder up to the repo root | Yes, native | Name, description and path preloaded within 2% of context (8,000 characters if the window is unknown); descriptions shortened, then skills dropped with a warning | `AGENTS.md` |
| Antigravity | `.agents/skills/` (legacy `.agent/skills`) | Yes, default | Name and description every turn | unverified |
| Gemini CLI | `.gemini/skills/` | Yes, as an alias that takes precedence | Name and description in the system prompt; activation asks the user to confirm | `GEMINI.md` |
| Devin (cloud) | `.agents`, `.devin`, `.github`, `.claude`, `.cognition`, `.windsurf`, `.cursor`, `.codex`, `.codeium`, `.kiro` (each `/skills/`) | Yes, recommended | All skills listed at session start | unverified |
| Windsurf / Devin Desktop | `.devin/skills/`, `.agents/skills/`, legacy `.windsurf/skills/` | Yes | Name and description; body on match | `AGENTS.md` |
| Cursor | `.agents/skills/`, `.cursor/skills/`, also `.claude/skills/`, `.codex/skills/` | Yes | Found at startup; agent picks | unverified |
| VS Code / Copilot | `.github/skills/`; others only in some modes | Partly | Name and description, then body, then referenced files | `.github/copilot-instructions.md`, `AGENTS.md` |
| OpenCode | `.opencode/skills`, `.claude/skills`, `.agents/skills` | Yes | Name and description at every step | `AGENTS.md` (unverified) |

Sources: code.claude.com/docs/en/skills, learn.chatgpt.com/docs/build-skills, antigravity.google/docs/skills, geminicli.com/docs/cli/skills, docs.devin.ai/product-guides/skills.md, docs.devin.ai/desktop/cascade/skills, cursor.com/docs/skills, code.visualstudio.com/docs/agent-customization/agent-skills, opencode.ai/docs/skills, agentskills.io/specification.

What follows from it:

- **H-01** One layout serves nearly everything: `.agents/skills/<name>/SKILL.md`, plus a copy or symlink in `.claude/skills/` for Claude Code.
- **H-02** With all 79 installed, the descriptions (about 19,900 characters) exceed Claude Code's default listing budget on a 200K-context model (roughly 8,000 characters, by conversion from the documented 1%) and are near or over Codex's. Skills then lose their descriptions and stop being selected automatically.
- **H-03** VS Code and Cursor require `name` to equal the folder name and to use only lowercase letters, digits and hyphens. The repository already complies.
- **H-04** No harness documents one skill invoking another, or following a relative link into a sibling skill folder. The mandatory-companion link therefore works only on a best-effort basis, and only when both folders are installed side by side.
- **H-05** The Agent Skills specification recommends a body under 5,000 tokens and 500 lines, with detail moved to `references/`, `scripts/` and `assets/` loaded on demand. All skills are within the size limit; none uses the subfolders.
- **H-06** A cross-harness installer exists: `npx skills add <owner/repo>` from Vercel Labs. The layout it expects was not verified.
- **H-07** DeepSeek is a model, not a harness; it is used through a harness such as OpenCode, so the OpenCode row applies.

---

## 5. Contradictions between skills

| Topic | What the skills say |
|---|---|
| Liveness path | `/health` (NestJS, Bun/Elysia, FastAPI, Go, gateway, Kubernetes); `/health/live` (ingestion worker, queue service, Prometheus, JWT, tracing, Google Cloud, Azure); `/api/health` (Next.js, Vercel, Cloudflare, Playwright); `/nginx-health` (NGINX). `AGENTS.md` rule 4 names only `/health/ready`. With the NestJS prefix exclusions as written, `/health/live` returns 404 |
| Ports | 3002 is the default for both the Bun/Elysia API and the ingestion worker. Next.js and the admin dashboard both default to 3000. The realtime service defaults to 3005 but its smoke test calls 4000. Prometheus, JWT and tracing skills verify against 3000 while the NestJS API is on 3001. No registry records ports |
| Auth model | Shared `JWT_SECRET` (NestJS, Bun/Elysia, FastAPI, realtime) against public-key JWKS mandated by `security-hardening-jwt-auth`. The gateway says "JWKS/secret" and defines no variable. The audit skill consumes `tenant_id` and `roles` claims no service issues. `JWT_EXPIRES_IN` against `JWT_ACCESS_TTL` |
| Database variable | `DATABASE_URL` holding a MongoDB URI (NestJS, Bun/Elysia) against `MONGODB_URI` + `MONGODB_DATABASE` (MongoDB skill, ingestion worker). Test skill guards `DATABASE_URL` but defines `TEST_DATABASE_URL` |
| Environment name | `NODE_ENV` (TypeScript skills) against `APP_ENV` (Python, Go) |
| CORS variable | `CORS_ORIGIN`, `CORS_ORIGINS` (JSON list), `REALTIME_ALLOWED_ORIGINS` |
| Redis | One `REDIS_URL` against a separate `QUEUE_REDIS_URL`; `REDIS_FALLBACK_ENABLED` against `CACHE_FALLBACK_MEMORY` |
| Error shape | `{error:{code,message,requestId}}` (Bun/Elysia, gateway), `request_id` (FastAPI), unspecified (NestJS, Go), flat-or-nested unclear (OpenAPI skill) |
| API prefix | `/api/v1` everywhere except the media pipeline (`/media/*`) |
| CI workflow files | `github-actions-ci-cd` claims `.github/workflows/*.yml`. Nine deployment skills, Terraform, CodeQL (JWT skill), release and load-testing each write their own, several repeating lint and test gates. An ordinary change to CI rules means editing all of them |
| `.env.example` | Owned by `env-secrets-management`; every skill writes its own block with no merge rule |
| Root `package.json` scripts | Written by six skills with no merge rule. `quality`, `typecheck` and others are called by skills that do not define them |
| `pnpm-workspace.yaml` | Claimed by both `turborepo-monorepo-bootstrap` and `workspace-taxonomy-refactor` |
| `.lintstagedrc.json` | Owned by `husky-security-hooks`, edited by `shellcheck-script-linting` |
| TLS edge | NGINX + Certbot, Caddy or Traefik (VPS), cert-manager (Kubernetes). The NGINX and VPS skills recommend each other with no rule for which owns ports 80 and 443 |
| Secrets | `.env.prod` on disk (VPS), GitHub environment secrets, `wrangler secret`, Secret Manager `:latest`, Key Vault, Railway variables, SOPS. `JWT_PRIVATE_KEY_PEM` and static cloud keys appear in `.env.example` while the secrets skill prefers files, SOPS or OIDC |
| Image registry | GHCR, Artifact Registry and ACR, each skill building its own image; no build-once, promote-by-digest |
| Runtime config | Angular injects at runtime; Next.js and the admin dashboard inline `NEXT_PUBLIC_*` at build time |
| Feature flags | Build-time `NEXT_PUBLIC_ENABLE_*` (Next.js), an OpenFeature mandate (search/analytics/flags skill), and a `feature-flags` module in the admin dashboard |
| Test runner | The testing skill defaults to Vitest and verifies with Jest. Jest `*.spec.ts` for unit tests collides with Playwright `*.spec.ts` |
| Service catalogue path | `docs/service-catalog.yaml` against `docs/architecture/service-catalog.yaml` |
| Type imports | The ESLint `consistent-type-imports` autofix can rewrite NestJS injected classes to `import type`, which the TypeScript skill forbids `[verify]` |
| Unused variables | Enforced twice (TypeScript `noUnusedLocals` and ESLint), with different rules for `_`-prefixed names |
| Alert rules | Prometheus skill owns `rules/slo-alerts.yml`; the backup skill adds `BackupStale` to no named file |
| Token artefacts | UI library exports `./styles.css` and produces `dist/style.css`; no transport defined for the Dart tokens Flutter consumes |
| Idempotency | Notifications skill describes "check, send, then mark sent" at line 77 and "insert pending first" at line 123 |

---

## 6. Grades

| Skill | Grade | Verdict |
|---|---|---|
| engineering-department-orchestrator | C | Read directly; see section 7 |
| software-engineering-architecture-patterns | B | Read directly; see section 7 |
| repo-decomposition-assistant | B | Sound planning skill; its checks prove nothing and there is no sign-off gate on the plan |
| engineering-docs-adr-runbooks | B- | Structure is fine; invites made-up runbook commands; service-catalogue path conflicts |
| polyrepo-service-orchestration | C- | Real Compose and security errors; deploy and smoke-test scripts named but never specified |
| turborepo-monorepo-bootstrap | C+ | Mostly correct; its check hides lockfile drift; Node and pnpm assumptions dated |
| workspace-taxonomy-refactor | C | Good concept; the "expand" step drops the old glob; hardcoded search; one invalid flag |
| shared-utils-package | C | Exports map gives CommonJS consumers wrong types; rollback discards the whole working tree |
| eslint-typescript-setup | B- | Core is correct; promised import and promise rules never configured; weak check command |
| prettier-formatting-setup | B+ | Solid; small gaps only |
| typescript-strict-config | C+ | A flag combination that breaks CommonJS; missing types package for Bun |
| husky-security-hooks | C | Secret scan fails open; branch guard can be bypassed; deprecated command |
| shellcheck-script-linting | C+ | Default severity misses the bugs it targets; ships code it says breaks on macOS |
| nestjs-api-bootstrap | B- | Sound defaults; tracing variable wrong; verification uses a script never created |
| bun-elysia-api-bootstrap | C+ | Lists tracing in owned files and env but no step sets it up |
| python-fastapi-pydantic-bootstrap | B- | Init command contradicts the layout; tracing variable wrong; `PORT` ignored |
| go-service-bootstrap | B+ | Most accurate skill; migration tool never chosen; no gRPC health |
| elysia-api-gateway-bootstrap | B- | Good retry rules; canary fallback replays POSTs; no guard against spoofed identity headers |
| gateway-graphql-mobile-bff | B | Package names right; introspection plugin not named; no health endpoint |
| shared-sdk-services-package | C+ | Build-output claim wrong; exports map lacks types |
| openapi-asyncapi-contracts | B | Commands correct; AsyncAPI 3 linting doubtful; helper scripts never written |
| realtime-websockets-sse | B+ | Strong guidance; port mismatch in the smoke test; shared-secret auth |
| mongodb-migrations-seeding | C | Verification runs `down` against whatever URI is set; relied-on backup never taken |
| postgresql-migrations-orm | C | Prisma baseline incomplete; concurrent-index advice conflicts with transactional migrators |
| redis-caching-layer | C+ | Its own hardening breaks its own verification; rate-limit test cannot trigger |
| object-storage-media-pipeline | C | Key prefix and lifecycle prefix disagree; wrong CLI variables |
| blockchain-ingestion-worker | B- | Reorg rewind leaves orphaned rows; port collides with Bun/Elysia |
| async-queue-workflow-service | C+ | Temporal path has no steps |
| nextjs-web-bootstrap | C | Possibly dated for Next 16; build-time env conflicts with its own claims; no accessibility |
| angular-web-bootstrap | C+ | Best runtime-env story; NGINX port and user mistake |
| admin-dashboard-bootstrap | C | Sound access-control thinking; verification is a comment, not a command |
| react-native-expo-bootstrap | C | Mostly accurate; promises tests and rollback the steps never set up |
| flutter-mobile-bootstrap | C | Flavor build check fails as written |
| design-tokens-pipeline | C- | Confuses built-in and custom formats; light/dark collision not handled |
| ui-web-component-library | C | Storybook add-ons and CSS filename stale; Tailwind 4 not handled |
| ui-mobile-component-library | D | Accessibility method does not test native accessibility; profiling script undefined |
| ai-agent-github-workflows | D | Several serious security holes |
| notifications-email-service | B- | Solid design; unmaintained mail catcher; assumes all providers sign webhooks |
| billing-payments-service | B- | Good webhook and money discipline; schema contradicts itself; "double-entry" claim false |
| search-analytics-feature-flags | C+ | Good patterns; wrong search-engine feature; invented flags |
| docker-compose-local-stack | B- | Sound plan; profile names contradict; database ports open on all interfaces |
| nginx-reverse-proxy | C+ | Good checklist; known NGINX pitfalls; check command fails |
| terraform-terragrunt-iac | C | Old CLI syntax; no human gate on apply; rollback is "apply again" |
| github-iac-governance | B- | Mostly right; secrets land in state; admin lockout not warned |
| kubernetes-deployment | B- | Solid hardening; deploy script left to the agent |
| self-managed-vps-cloud | B- | Best lockout awareness; misses Ubuntu 24.04 socket activation; `:latest` image |
| vercel-web-deployment | C+ | Pull-request runs bind to production; test-skip has no gate |
| eas-mobile-deployment | C+ | Branch and channel names do not match; build result never checked |
| cloudflare-web-deployment | C | Config shape looks dated; fork pull requests get secrets |
| google-cloud-deployment | B | Strongest of the deployment set |
| azure-deployment | B- | Correct primitives; broad role; federated subject covers production only |
| railway-deployment | C | Deprecated variable; token variable never mapped; "verification" deploys |
| supabase-deployment | C+ | Good migration discipline; automatic production push with no dry run or approval |
| opentelemetry-jaeger-tracing | B- | Collector config correct; invented environment flag; verification races the exporter |
| prometheus-metrics-alerting | C+ | Probe split sound; alert rules never written and numbers disagree |
| security-hardening-jwt-auth | B- | Token model solid; no algorithm-confusion warning; tests it runs are never written |
| env-secrets-management | C | Encrypt command fails as written; plaintext production file left trackable |
| backup-restore-disaster-recovery | C+ | Good intent; piped dumps can store a truncated snapshot as latest |
| audit-logging-rbac-service | B- | Sound design; append-only grant bypassed by the table owner |
| playwright-web-e2e | B | Mostly accurate; quarantine with no approval gate |
| jest-unit-integration-testing | D+ | Almost no test-quality guardrails; wrong variable guarded; verification Jest-only |
| load-performance-testing | B- | Good production-safety rule; nothing stops invented numbers |
| github-actions-ci-cd | C+ | Good principles; no workflow given; actions not pinned by default |
| release-versioning-publishing | B | Accurate overall; no gate on publish, retag or force-push |
| smart-contract-polygon | C | Facts mostly right; no mainnet gate; undefined scripts |
| smart-contract-base | C+ | Best of the three EVM skills; still no mainnet or approval gate |
| smart-contract-moonbeam | C | Good precompile idea; vague finality claim; no gate |
| smart-contract-solana | B- | Real commands and a good upgrade-authority policy; hot key used for mainnet |
| smart-contract-polkadot | B- | Correct idioms; migration only compile-checked |
| blockchain-stablecoin-payments | C+ | Sound state machine; payment attribution by "memo" impossible on EVM |
| blockchain-rwa-tokenization | C- | A securities product with no legal-review gate on the offering |
| blockchain-zk-privacy | C | Correct concepts, almost no executable commands |
| blockchain-account-abstraction | C+ | Good policy design; pins an older EntryPoint |
| blockchain-cross-chain-interop | C+ | Solid design; smoke test contradicts itself |
| blockchain-modular-rollups | C | A document generator; tests in a repo with no package file |
| blockchain-restaking-security | C | Monitoring skeleton; fixture never created |
| blockchain-depin | C | Smoke test checks health only, not what it claims |
| blockchain-ai-agent-wallets | B | Strongest guardrails in the set |
| blockchain-compliance-identity | C- | "Regulatory-ready" overclaim; no legal review |

---

## 7. Core skills (read directly)

### engineering-department-orchestrator

- **O-01** Never mentions 33 of the 79 skills (section 3.3), including PostgreSQL, Python, Go, security hardening, secrets and unit testing.
- **O-02** New-project intake asks four things: name and domain, topology, layers, deployment target (lines 56–60). Nothing about what the product does, who uses it, the data, the auth model or non-functional needs. The architecture is then chosen at line 63 without requirements.
- **O-03** The execution order puts infrastructure, observability, end-to-end tests and CI in the sixth and last stage (line 70). Five stages of code are generated before any automated gate exists. Unit testing is not in the order at all.
- **O-04** No stop or confirm point between stages on the new-project path, and no evidence requirement beyond "passed its own verification" (line 89).
- **O-05** The manifest (lines 34–51) has no schema or version. Line 71 says to update it after each stage, but no stage status is recorded, so a later session or a second agent cannot resume.
- **O-06** The existing-project path calls Git hooks, ESLint adoption and tracing "zero-risk guardrails" (line 81). On an existing repository hooks block commits, lint adoption surfaces a backlog and tracing changes start-up order.
- **O-07** Existing-project discovery (lines 74–78) has no concrete commands and no report format.
- **O-08** No rollback, no latest-version check, no shell verification, and none of the standard sections that `AGENTS.md` rule 6 requires.
- **O-09** Nothing on running stages with more than one agent: which stages are independent, who owns which files.

### software-engineering-architecture-patterns

- **P-01** The disclosure rule applies to every skill, including lint and formatting configuration (`eslint-typescript-setup:17` requires stating the architecture and patterns before writing a lint config). There it produces ritual text with no decision behind it.
- **P-02** The rule is "name and justify". It does not ask for alternatives considered, for the design to be checked against an ordinary later change, or for the decision to be recorded through `engineering-docs-adr-runbooks`.
- **P-03** Leftovers from a source project: `@todo/services` (line 73), a `todo` module (line 33), and short names that match no real skill (`nestjs-api`, `bun-elysia-api`, `elysia-api-gateway`, `nextjs-web`, `angular-web`, `react-native-expo`, `flutter-mobile` at lines 33, 37 and 42).
- **P-04** About 11 KB is loaded on every skill use, and a single-skill install does not bring it (M-05).
- **P-05** The decision matrix covers six skill families; data and migrations, observability, testing and platform services are absent.

---

## 8. Defects by domain

### 8.1 Foundations, workspace and code quality

- **F-01** `shared-utils-package:117` — rollback is `git checkout -- .`, which discards every uncommitted change in the repository, not only this skill's. Fix: revert owned paths only, after checking `git status`. `[certain]` re-read
- **F-02** `polyrepo-service-orchestration:106` — says `ufw` protects published ports. Docker writes its own firewall rules, so a published port stays reachable when ufw blocks it. Fix: bind to `127.0.0.1` or do not publish; use the `DOCKER-USER` chain or a cloud firewall. `[certain]` re-read
- **F-03** `husky-security-hooks:80-84` — when gitleaks is missing the pre-commit hook only warns, and no CI step is provided although line 23 claims one. The secret scan fails open. `[certain]` re-read
- **F-04** `husky-security-hooks:93` — the branch guard reads the local branch name, so `git push origin HEAD:main` passes. Fix: read the remote refs that pre-push receives on standard input. `[certain]` re-read
- **F-05** `husky-security-hooks:81,106` — `gitleaks protect` is deprecated in favour of `gitleaks git --staged`. `[verify]`
- **F-06** `shared-utils-package:64-75` — one `.d.ts` serves both `import` and `require` under `type: module`, so CommonJS consumers resolve ESM types. Fix: nested conditions with `require.types` pointing at `index.d.cts`. `[certain]`
- **F-07** `typescript-strict-config:30,66` — `verbatimModuleSyntax: true` with NestJS `module: CommonJS` makes `import` statements a compile error. Line 61 also omits the flag from the base it claims to set. `[certain]` re-read
- **F-08** `typescript-strict-config:65` — `types: ["bun"]` needs `@types/bun`; line 58 installs only `@types/node`. `[certain]` re-read
- **F-09** `polyrepo-service-orchestration:64` — services on an `internal: true` network have no outbound internet, so external APIs and chain RPCs break. Fix: a separate egress network. `[certain]` re-read
- **F-10** `polyrepo-service-orchestration:73` — `no-new-privileges: true` is not a Compose key; the form is `security_opt: ["no-new-privileges:true"]`. `[certain]` re-read
- **F-11** `polyrepo-service-orchestration:67` — uses `${REGISTRY}`; the environment contract at line 87 uses `IMAGE_REGISTRY`. Same mismatch for the tag. `[certain]`
- **F-12** `polyrepo-service-orchestration:75,108` — automatic rollback to old images after the migration already ran leaves old code on the new schema. `.deploy-history`, `deploy.sh` and `smoke-test.sh` are never specified. `[certain]` re-read
- **F-13** `shellcheck-script-linting:65` — `severity=warning` hides unquoted-variable findings (info severity), the bug class the skill exists to catch. The self-test at line 121 probably passes for the wrong reason, and its `&& exit 1` ends the agent's shell. `[certain]` on severity, `[verify]` on the test; re-read
- **F-14** `shellcheck-script-linting:75,98` — ships `mapfile`, then notes it breaks on macOS Bash 3.2. `[certain]`
- **F-15** `turborepo-monorepo-bootstrap:110` — `pnpm install --frozen-lockfile || pnpm install` hides lockfile drift and always passes. `[certain]` re-read
- **F-16** `turborepo-monorepo-bootstrap:60` — `node >=20`; Node 20 reached end of life in April 2026. `[certain]`
- **F-17** `turborepo-monorepo-bootstrap:69-72` — `^5.x`-style placeholders get copied literally. Does not say catalogues need pnpm 9.5+ or that pnpm 10 blocks dependency build scripts by default. `[certain]`
- **F-18** `turborepo-monorepo-bootstrap:76` — the `$schema` URL may have moved to `turborepo.com`. `[verify]`
- **F-19** `workspace-taxonomy-refactor:67-75` — labelled "Expand" but the YAML drops `apps/*`, so there is no expand-and-contract; also omits `apps/smart-contracts/*`, which line 50 lists. `[certain]` re-read
- **F-20** `workspace-taxonomy-refactor:61-63` — the search pattern hardcodes app names and errors on paths that do not exist. Fix: build it from the actual folder listing. `[certain]` re-read
- **F-21** `workspace-taxonomy-refactor:105` — `--dry=summary` is not valid; turbo accepts `text` or `json`. `[verify]`
- **F-22** `husky-security-hooks:98` — `pnpm audit` in pre-push needs the network and blocks pushes for transitive vulnerabilities with no fix; no allowlist or escape. `[certain]` re-read
- **F-23** `eslint-typescript-setup:46` — the description (line 4) promises import ordering and promise safety; neither plugin is configured. `[certain]`
- **F-24** `eslint-typescript-setup:96` — `--print-config package.json` does not show that the TypeScript config is wired. `[verify]`
- **F-25** `engineering-docs-adr-runbooks:70-74` — runbook steps such as "instant previous-tag rollback" invite made-up commands; nothing says to document only commands verified in this repository. Line 64 uses a field name MADR 4 renamed. `[certain]` on the gap, `[verify]` on MADR
- **F-26** Five verification blocks pipe a deliberately failing command into `&& exit 1 ||`, or use checks that cannot fail (`--version`, `--help`, `git status` without comparing output). `[certain]`
- **F-27** `repo-decomposition-assistant:96` — says "links resolve" but never checks a link. `[certain]`
- **F-28** `prettier-formatting-setup:97` — runs a whole-repository format with no confirmation gate. `[certain]`
- **F-29** `prettier-formatting-setup:119` — depends on `.gitattributes`, which no skill creates. `[certain]`
- **F-30** `shared-utils-package:22` — lists a `./ui` subpath the Produces list at line 43 omits. `[certain]`

### 8.2 Backend, gateway and data

- **B-01** `mongodb-migrations-seeding:101-104` — verification runs `up`, `down`, `up` against `$MONGODB_URI` with no check that it is a local or test database. `down` drops collections and indexes. `[certain]` re-read
- **B-02** `mongodb-migrations-seeding:119` — rollback relies on a pre-migration `mongodump`, but no step takes one. `[certain]` re-read
- **B-03** `elysia-api-gateway-bootstrap:70` — "fallback to primary on 5xx/network error" is not limited to safe methods, so a POST that fails on the canary is replayed on the primary. Line 71 limits retries to idempotent methods but not the fallback. `[certain]` re-read
- **B-04** `elysia-api-gateway-bootstrap:54,71` — forwards `x-user-id` and `x-user-roles` without stripping client-supplied copies, so identity can be spoofed. The hop-by-hop list also omits `upgrade`, `te`, `trailer`, `proxy-authorization`. `[certain]`
- **B-05** `nestjs-api-bootstrap:107`, `bun-elysia-api-bootstrap:106`, `python-fastapi-pydantic-bootstrap:103` — `OTEL_EXPORTER_OTLP_ENDPOINT=http://localhost:4318/v1/traces`. The generic variable is a base URL and the SDK appends the path, so traces are sent to `/v1/traces/v1/traces`. `go-service-bootstrap:99` is correct. `[certain]` re-read
- **B-06** `blockchain-ingestion-worker:69,116` — rewinding and re-upserting on a reorg leaves rows from orphaned blocks in place. Fix: delete projections from the fork point in the same transaction as the checkpoint rewind. `[certain]`
- **B-07** `redis-caching-layer:62` — `rename-command CONFIG ""` makes the `CONFIG GET` check at line 96 (and at `async-queue-workflow-service:96`) fail; managed Redis often blocks `CONFIG`; `rename-command` is deprecated in favour of ACLs. `[certain]`
- **B-08** `postgresql-migrations-orm:78` — `prisma migrate resolve --applied` needs a baseline migration folder the skill never creates. `[certain]`
- **B-09** `postgresql-migrations-orm:70` — `CREATE INDEX CONCURRENTLY` cannot run inside a transaction, and the migrators wrap migrations in one. `[verify]`
- **B-10** `postgresql-migrations-orm:63,108` — default driver is `pg`, but the fix given is for postgres.js; PgBouncer 1.21+ also supports prepared statements in transaction mode. `[certain]`
- **B-11** `postgresql-migrations-orm:68` — never says to point `drizzle-kit migrate` at the direct URL instead of the pooled one. `[certain]`
- **B-12** `mongodb-migrations-seeding:117` — "background" index builds have been ignored since MongoDB 4.2. `[certain]` re-read
- **B-13** `mongodb-migrations-seeding:118` — the production guard keys only on `NODE_ENV`, so an unset value in production allows destructive seeds. Fix: default-deny plus a host allowlist. `[certain]` re-read
- **B-14** `object-storage-media-pipeline:64,73` — keys are `uploads/<tenant>/…` but the lifecycle rule expires `pending/`, so orphan cleanup never matches. `[certain]`
- **B-15** `object-storage-media-pipeline:68` — `ContentLength` on a presigned PUT does not reliably enforce a size limit; the confirm-time check is the real control and should be mandatory. `[verify]`
- **B-16** `object-storage-media-pipeline:94` — the `aws` CLI reads `AWS_ACCESS_KEY_ID`, not `S3_*`, so the command fails. The smoke test at lines 97–101 never calls `/confirm` and has no `/api/v1` prefix. `[certain]`
- **B-17** `redis-caching-layer:102` — 15 requests to `/health` cannot reach a limit of 100–120, and health routes are normally exempt. `[certain]`
- **B-18** `nestjs-api-bootstrap:114`, `bun-elysia-api-bootstrap:113`, `elysia-api-gateway-bootstrap:108`, `shared-sdk-services-package:95`, `postgresql-migrations-orm:99`, `blockchain-ingestion-worker:100`, `async-queue-workflow-service:99` — verification calls `typecheck`, `lint`, `db:seed`, `backfill` or `dlq:*` scripts the skill never creates. `[certain]` re-read (NestJS line)
- **B-19** `python-fastapi-pydantic-bootstrap:63` — `uv init --app` produces a flat `main.py`; step 3 at line 71 assumes `src/<pkg>/`. The command at line 81 hardcodes port 8000 and ignores `PORT`. `[certain]`
- **B-20** `python-fastapi-pydantic-bootstrap:46,67` — Motor is deprecated; Beanie 2.x uses the PyMongo async API. `[verify]`
- **B-21** `shared-sdk-services-package:60` — with `"type":"module"` tsup writes ESM as `.js`, not `.mjs`; the exports map needs `types` conditions per format. `[certain]`
- **B-22** `openapi-asyncapi-contracts:79` — Spectral's AsyncAPI ruleset targets 2.x, and one combined ruleset applies OpenAPI rules to AsyncAPI files. Line 104 diffs a file against itself. `[verify]`
- **B-23** `async-queue-workflow-service:46,51` — Temporal is offered with no steps at all. pg-boss 10 requires `createQueue()` before `send`; BullMQ jitter needs an option or custom strategy. `[certain]` for Temporal, `[verify]` for the rest
- **B-24** `bun-elysia-api-bootstrap:126` — Elysia's `normalize` controls stripping of extra fields, not coercion. `[verify]`
- **B-25** `go-service-bootstrap:71` — `middleware.RealIP` trusts forwarded headers from anyone. Line 46 lists two migration tools and never picks one. `[certain]`
- **B-26** `nestjs-api-bootstrap:104` — `JWT_SECRET=change-me-in-production` as a shared secret conflicts with the JWKS mandate in `security-hardening-jwt-auth`. `[certain]` re-read

### 8.3 Web, mobile, design system and platform services

- **U-01** `ai-agent-github-workflows:79-81` — the `issue_comment` trigger for `@agent-fix` has no author check (line 75 has one, for a different workflow, and only "on public repos"), and the agent pushes to the pull-request branch. Any commenter can start a run with write access and secrets. `[certain]` re-read
- **U-02** `ai-agent-github-workflows:77,80` — issue and pull-request text goes into the prompt with no untrusted-input marking, tool allowlist, egress limit or ban on secrets in the agent step. `[certain]` re-read
- **U-03** `ai-agent-github-workflows:90` — `gh pr merge --squash` without `--match-head-commit`; commits pushed after the check verification get merged. `[certain]` re-read
- **U-04** `ai-agent-github-workflows:87-88` — the auto-merge label survives new pushes and no human approving review is required. `[certain]` re-read
- **U-05** `ai-agent-github-workflows:103` — pull requests created with the built-in `GITHUB_TOKEN` do not trigger other workflows, so CI never runs on agent pull requests. Fix: a narrowly scoped GitHub App token. `[certain]` re-read
- **U-06** `ai-agent-github-workflows:89,125` — the check-runs API is paginated and omits legacy commit statuses. `[certain]`
- **U-07** `ai-agent-github-workflows` (whole file) — no per-workflow `permissions:` example and no cap on fix-loop iterations or cost. `[certain]`
- **U-08** `billing-payments-service:69` — `provider_event_id` alone is the primary key; line 21 says the pair `(provider, provider_event_id)` is unique. `[certain]`
- **U-09** `billing-payments-service:5,68` — claims "double-entry", but the ledger is single-amount rows with no accounts or debit/credit legs. `[certain]`
- **U-10** `billing-payments-service:22,68` — `BIGINT` overflows for 18-decimal tokens (about 9.22 whole units). Fix: `NUMERIC(78,0)` for on-chain amounts. `[certain]`
- **U-11** `billing-payments-service:78` — ordering by event `created` is unreliable at one-second resolution. Fix: re-fetch the provider's current state. `[certain]`
- **U-12** `billing-payments-service` (missing) — no live-key guard, no statement that only hosted checkout is in scope, no dispute or refund flow. `[certain]`
- **U-13** `design-tokens-pipeline:53-59` — calls every format "custom". Four are built in; three are not, and no code is given for those. `[certain]`
- **U-14** `design-tokens-pipeline:49,54` — light and dark files define the same token paths and collide in one build. `[certain]`
- **U-15** `design-tokens-pipeline:59` — the built-in Flutter format does not emit `abstract final class`. `[verify]`
- **U-16** `ui-web-component-library:51,74` — two Storybook add-ons were folded into core in Storybook 9; `test-storybook` has been superseded. `[certain]`
- **U-17** `ui-web-component-library:28,46,72` — Vite 6+ names the CSS file after the package; line 46 exports `./styles.css` while lines 28 and 72 say `dist/style.css`. `[certain]`
- **U-18** `ui-web-component-library:48,63` — assumes a Tailwind config file and JavaScript DaisyUI themes; Tailwind 4 and DaisyUI 5 are CSS-first. `[certain]`
- **U-19** `ui-web-component-library:55` — `exitZeroOnChanges: true` means visual regressions never fail CI. `[certain]`
- **U-20** `flutter-mobile-bootstrap:77` — once flavors exist, `flutter build apk` without `--flavor` fails; `.env.example.json` mismatches `.env.dev.json` at line 81. `[certain]`
- **U-21** `angular-web-bootstrap:58,79` — `nginx:alpine` runs as root on port 80 while line 79 maps 8080 and the skill says non-root. `[certain]`. Line 75: Angular 21 defaults to Vitest, which would make the browser flag invalid. `[verify]`
- **U-22** `nextjs-web-bootstrap:17,57,68` — relies on middleware alone for auth. `[certain]`. Next 16 renamed `middleware.ts` to `proxy.ts`. `[verify]`
- **U-23** `nextjs-web-bootstrap:70-72,93` — `NEXT_PUBLIC_*` values are inlined at build time, which breaks "one image, any cloud" and the runtime-disable rollback claim. `[certain]`. Line 91 uses a webpack-only option. `[verify]`
- **U-24** `ui-mobile-component-library:55` — accessibility testing on the web rendering does not verify iOS or Android accessibility; line 56 profiling is meaningless in Node and the script is unspecified. `[certain]`
- **U-25** `search-analytics-feature-flags:23,70` — Meilisearch has no aliases (it swaps indexes). Line 111 uses a Mocha flag; line 108 uses an undefined `--dry-run`; line 76 uses a denylist for personal data where an allowlist is needed. `[certain]`
- **U-26** `notifications-email-service:86,111` — MailHog has been unmaintained since about 2020; Mailpit should be the default. `[certain]`
- **U-27** `notifications-email-service:82` — Postmark webhooks are not signature-signed and SES needs SNS verification. `[verify]`
- **U-28** `notifications-email-service:113` — the "tampered" test only sends an unsigned request. `[certain]`
- **U-29** `notifications-email-service` (missing) — no one-click unsubscribe endpoint. `[certain]`
- **U-30** `react-native-expo-bootstrap:22,84` — mentions Playwright tests and over-the-air rollback that no step sets up. `[certain]`. Line 83 Metro advice may now be harmful. `[verify]`
- **U-31** `nextjs-web-bootstrap:83` starts a background server with no wait and no stop; `admin-dashboard-bootstrap:79` is a comment where a command should be. `[certain]`
- **U-32** Accessibility is absent from the Next.js, Angular, admin, Expo and Flutter skills, and the token validator has no contrast check. `[certain]`

### 8.4 Infrastructure and deployment

- **I-01** `vercel-web-deployment:64` — `environment: ${{ inputs.environment || 'production' }}` resolves to `production` on pull requests and pushes. Same pattern at `eas-mobile-deployment:72`. `[certain]` re-read
- **I-02** All 13 skills — none requires the agent to stop for human approval before it runs apply, deploy, database push, DNS change, firewall enable or volume removal itself. The only gates are GitHub Environment approvals inside CI. No cost warnings. `[certain]`
- **I-03** `vercel-web-deployment:63,65` — the `skip_tests` input works for production with no extra approval. `[certain]` re-read
- **I-04** `supabase-deployment:68-76` — `supabase db push` to production runs on push to `main` with no dry run and no approval; line 72 uses `version: latest`. `[certain]` re-read
- **I-05** `supabase-deployment:81` — self-hosted push from a hosted runner needs the database reachable from the internet, against "never expose 5432". `[certain]`
- **I-06** `github-iac-governance:74` — secret values are stored in Terraform state in plaintext; nothing says to encrypt or restrict state. `[certain]`
- **I-07** `github-iac-governance:65-67` — admin enforcement plus required reviews locks out a single maintainer; no warning or bypass. `[certain]`
- **I-08** `self-managed-vps-cloud:62-63` — on Ubuntu 24.04 SSH uses socket activation, so a custom port in the daemon config is ignored; closing 22 then locks the agent out. `[certain]`
- **I-09** `terraform-terragrunt-iac:46,92,120,123,126` — uses Terragrunt CLI forms the redesign deprecated. `[certain]`
- **I-10** `terraform-terragrunt-iac:110` — DynamoDB state locking is deprecated in favour of `use_lockfile = true`. `[certain]`
- **I-11** `terraform-terragrunt-iac:92` — a pull-request plan with cloud credentials runs fork code with real credentials; line 126 plans with locking off. `[certain]`
- **I-12** `terraform-terragrunt-iac:134` — rollback is "revert and apply", which recreates deleted stateful resources empty. `[certain]`
- **I-13** `railway-deployment:78,97` — `DATABASE_PRIVATE_URL` is a legacy variable. `[verify]`
- **I-14** `railway-deployment:81,95` — the CLI reads `RAILWAY_TOKEN`; the skill names the secret differently and never maps it. `[certain]`
- **I-15** `railway-deployment:105` — "Verification" runs `railway up`, a real deploy. Line 82 uses a mutable CLI image; line 115 redeploys the latest deployment, not the previous one. `[certain]`
- **I-16** `nginx-reverse-proxy:76` — an `add_header` in a location block drops all server-level headers, so static assets lose HSTS. `[certain]`
- **I-17** `nginx-reverse-proxy:68,118` — `resolver` does not re-resolve hosts in an `upstream` block. `[certain]`
- **I-18** `nginx-reverse-proxy:103-105` — `nginx -t` in a standalone container fails on unresolved upstreams. `[certain]`
- **I-19** `nginx-reverse-proxy:5` — brotli is promised; the stock image has no brotli module and no step adds one. `[certain]`
- **I-20** `cloudflare-web-deployment:75` — config keys belong to the AWS adapter. `[verify]`. Line 33 wrongly calls Pages deprecated; line 81 gives fork pull requests the API token; line 65 hardcodes a compatibility date. `[certain]`
- **I-21** `eas-mobile-deployment:81` — updates are published to `dev`/`staging` branches while the channels at lines 66–68 are `development`/`preview`. Line 77 never checks the build result, and submit never runs despite line 69. `[certain]`
- **I-22** `self-managed-vps-cloud:92` — `:latest` image contradicts the immutable release at line 24 and breaks the rollback at line 119. Line 98 keeps the backup password on the same host. Line 61 grants root-equivalent access without saying so. `[certain]`
- **I-23** `docker-compose-local-stack:22,65-67` — profile names contradict. Lines 48 and 71 default to MailHog. Line 69 exposes a port removed in Jaeger 2. Lines 93–99 bind to all interfaces with weak credentials. `[certain]`
- **I-24** `kubernetes-deployment:82` — `preStop sleep 5` fails on distroless images. Lines 120–121 hardcode names; line 90 names an undefined `cleanup`. `[certain]`. Line 87 defaults to an ingress controller upstream is retiring. `[verify]`
- **I-25** `github-iac-governance:106` — the protection check returns 404 when rulesets are used. Line 113 misstates Free-plan limits. Line 91 reuses the name of the built-in token. `[certain]`
- **I-26** Provider-agnostic claim: holds in vocabulary only. No shared deployable contract is consumed the same way by every target. AWS has no deployment skill; DigitalOcean and Hetzner are covered only as a generic VPS. Every CI file assumes GitHub Actions. `[certain]`

### 8.5 Observability, security, testing and CI

- **Q-01** `env-secrets-management:64,69` — the ignore patterns do not match `secrets/prod.env`, which step 69 tells the agent to create in plaintext. The check at line 90 misses it too. `[certain]` re-read
- **Q-02** `env-secrets-management:68-69` — SOPS matches creation rules against the input path, which does not match the rule given, so the command fails. `[verify]`
- **Q-03** `security-hardening-jwt-auth:79` — the dual shared-secret/public-key window has no algorithm-confusion guard. Fix: one verifier per algorithm with a fixed key. `[certain]`
- **Q-04** `backup-restore-disaster-recovery:67-68` — `pg_dump | restic backup --stdin` commits a truncated snapshot if the dump fails mid-stream. Fix: `--stdin-from-command`. `[certain]`
- **Q-05** `backup-restore-disaster-recovery:70` — `forget` groups by hostname, which changes on every container run, so retention never prunes. `[certain]`
- **Q-06** `backup-restore-disaster-recovery:63` — scoped append-only credentials plus object lock contradict `forget --prune`. `[certain]`
- **Q-07** `backup-restore-disaster-recovery:74` — the restore drill may select the wrong snapshot and has no pass criteria. `[certain]`
- **Q-08** `audit-logging-rbac-service:71` — revoking update and delete does nothing if the application role owns the table; owners also bypass row security (line 64) unless it is forced. `[certain]`
- **Q-09** `audit-logging-rbac-service:86` — retention requires the deletes line 71 forbids; the hash chain (line 23) needs serialised inserts; the rollback at line 108 silently breaks the chain. `[certain]`
- **Q-10** `jest-unit-integration-testing:68` — the production-wipe guard checks `DATABASE_URL` and `MONGODB_URI`; the contract at line 86 defines only `TEST_DATABASE_URL`. `[certain]` re-read
- **Q-11** `jest-unit-integration-testing:70` — `maxConcurrency` limits only concurrent tests, not files. `[certain]` re-read
- **Q-12** `jest-unit-integration-testing` (whole file) — nothing forbids assertion-free tests, mocking the unit under test, skipping or deleting failing tests, or lowering thresholds. No test-first step. Line 111 offers moving failing tests to a non-blocking nightly job with no confirmation. `[certain]` re-read (line 111)
- **Q-13** `jest-unit-integration-testing:102` — verification hardcodes Jest when Vitest is the stated default; line 61 omits a package line 63 needs. `[certain]`
- **Q-14** `playwright-web-e2e:113` — quarantine with `test.fixme()` has no approval gate; `retries: 2` at line 66 hides flakiness. `[certain]` re-read
- **Q-15** `github-actions-ci-cd:21,48` — pinning actions to a commit is "for high-security repos" only; nothing on `persist-credentials`, script injection, or a ban on `pull_request_target`. `[certain]`
- **Q-16** `github-actions-ci-cd:91-92` — the comment says "verify no workflow lacks explicit permissions"; the command only searches for a deprecated workflow command. No workflow file is given. `[certain]` re-read
- **Q-17** `opentelemetry-jaeger-tracing:112,119` — `OTEL_ENABLED` is not a standard variable (the standard is `OTEL_SDK_DISABLED`); the app must implement it and the skill does not say so. `[certain]`
- **Q-18** `opentelemetry-jaeger-tracing:104` — ESM preload is under-specified. `[verify]`
- **Q-19** `opentelemetry-jaeger-tracing:141-142` — queries Jaeger immediately after the request, before the batch exporter flushes; line 132 uses `:latest`. `[certain]`
- **Q-20** `prometheus-metrics-alerting:23,90` — the burn-rate figure implies a 1.44% error ratio; line 90 says 2%. No rule file is given; line 128 passes if any one target is up. `[certain]`
- **Q-21** `load-performance-testing:75` — remote write needs a Prometheus flag not mentioned; lines 28 and 38–39 give two file layouts. `[certain]`
- **Q-22** `load-performance-testing:76-77` — no rule that every figure in the capacity report must come from an attached result file, so numbers can be invented. `[certain]`
- **Q-23** `security-hardening-jwt-auth:65` — strict reuse detection with no grace window revokes sessions on legitimate concurrent refreshes. `[certain]`. Line 74's action needs a licence on organisation accounts. `[verify]`
- **Q-24** `env-secrets-management:93,96,104` — the fail-fast check ignores the exit code; the "round-trip" only runs `sops --version`; line 104 rewrites Git history with no confirmation gate. `[certain]`
- **Q-25** `release-versioning-publishing:45,84,90` — trusted publishing details, a package name and a pnpm flag need checking; no gate before the first live publish or a retag. `[verify]`
- **Q-26** In the JWT and audit skills, verification runs named tests the skills never tell the agent to write, so "no tests found" can be reported as success. `[certain]`

### 8.6 Smart contracts and blockchain

- **C-01** All five `smart-contract-*` skills (for example `smart-contract-polygon:75`, `smart-contract-base:75`, `smart-contract-solana:75`) — no gate before a mainnet deploy: no human approval, no mandatory testnet or fork rehearsal, no audit requirement. Static analysis is optional ("when installed", `smart-contract-polygon:72`). `[certain]` re-read (Polygon and Solana lines)
- **C-02** `smart-contract-polygon:66,87` — line 66 loads `PRIVATE_KEY` from the environment for any non-local network; line 87 restricts it to testnet and names hardware wallet, Safe or KMS for mainnet. The two lines disagree and nothing enforces the restriction. Same at `smart-contract-moonbeam:89`. *Corrected: the reviewer reported this without the line-87 restriction.* `[certain]` re-read
- **C-03** `smart-contract-solana:89` — a keypair file on disk is the deploy wallet, and line 75 deploys to any cluster with it. Fix: mainnet through a multisig proposal or hardware wallet. `[certain]` re-read
- **C-04** `smart-contract-base:74`, `blockchain-rwa-tokenization:68` — admin roles move to the multisig but the deployer is never told to renounce its own, and nothing verifies it on chain. `[certain]`
- **C-05** `blockchain-compliance-identity:13` — describes its output as "regulatory-ready" and never mentions legal review. `blockchain-rwa-tokenization:107` mentions legal sign-off once, for lost-key re-issuance, not for the offering. `blockchain-stablecoin-payments` has no licensing note. *Corrected: the reviewer reported no mention of legal review in any of the three.* `[certain]` re-read
- **C-06** `blockchain-compliance-identity:104` — a cached sanctions list covers designated addresses only; it is not screening, and travel-rule obligations are absent. `[certain]`
- **C-07** `blockchain-stablecoin-payments:53,65` — "unique deposit/memo reference": a token transfer carries no memo. Fix: per-intent deposit addresses or a checkout contract. `[certain]`
- **C-08** `smart-contract-polygon:25`, `smart-contract-base:25` — upgradeable-proxy guidance without `_disableInitializers()` or storage-layout validation. `[certain]`
- **C-09** `smart-contract-polygon:48,64,96-102`, `smart-contract-moonbeam:47,96-105` — assumes Hardhat 2; Hardhat 3 changed configuration and tooling. `compile`, `test` and `lint:sol` scripts are never defined. `[certain]`
- **C-10** `smart-contract-polygon:89`, `smart-contract-base:88`, `smart-contract-moonbeam:88` — per-explorer API keys; the explorer API moved to a single key plus chain ID. `[verify]`
- **C-11** `blockchain-account-abstraction:28,36,62` — pins EntryPoint 0.7 while its own EIP-7702 path needs a later one; no address given and no rule to verify one on chain. `[certain]`
- **C-12** `smart-contract-polygon:113` — hardcoded minimum priority fee. Fix: query the node. `[verify]`
- **C-13** `smart-contract-moonbeam:75` — "relay finality ~2-3 blocks" is vague. Fix: poll the finalized head. `[verify]`
- **C-14** `smart-contract-moonbeam:64` — giving the in-process test network Moonbeam's chain ID makes tests look like Moonbeam without its precompiles. `[certain]`
- **C-15** `smart-contract-polkadot:47,108` — build target may be outdated `[verify]`; `sp_std` is deprecated `[certain]`
- **C-16** `smart-contract-polkadot:103` — verification only compiles with the try-runtime feature; a migration can ship untested. `[certain]`
- **C-17** `smart-contract-polkadot:29` — path `pallets/<name>/` against `pallet-<name>/` at line 85. `[certain]`
- **C-18** `smart-contract-solana:76,105`, `blockchain-modular-rollups:97`, `blockchain-restaking-security:96`, `blockchain-stablecoin-payments:106`, `blockchain-rwa-tokenization:101` — verification depends on scripts and fixtures never specified. `[certain]` re-read (Solana line 76)
- **C-19** `blockchain-cross-chain-interop:99-102` — the comment says a disallowed route is rejected; the request is an allowed route and the command cannot pass on a rejection. Same pattern at `blockchain-ai-agent-wallets:104` and `blockchain-account-abstraction:104`. `[certain]`
- **C-20** `blockchain-depin:96-97` — the comment says it tests replay rejection; the command only calls the readiness endpoint. `[certain]`
- **C-21** `blockchain-zk-privacy:21` — a different nullifier formula from line 62; no commands to generate a verifier. `[certain]`. A tool name needs checking. `[verify]`
- **C-22** `blockchain-zk-privacy:105` — external audit appears only under failure modes, not as a gate; trusted-setup steps are absent. `[certain]`
- **C-23** `blockchain-rwa-tokenization:46` — cites a draft, single-vendor standard as a reference interface. `[verify]`
- **C-24** `blockchain-ai-agent-wallets:109` — freeze exists but unfreeze and policy-change endpoints, and who may call them, are undefined. `[certain]`
- **C-25** `blockchain-compliance-identity:24` — the example rule hardcodes a legal conclusion. `[certain]`
- **C-26** Duplication: the three EVM skills share their mandate, topology, registry format, test lists and rollback, differing only in chain IDs, gas notes and a few network specifics. One reviewer put the overlap at about 70% by content; a strict line-for-line comparison gives 21–25%, so the duplication is rephrased, not copied. One skill with per-chain profile files would cover all three. `[certain]`
- **C-27** Depth: for zero-knowledge, rollups, restaking, tokenisation and cross-chain, about 100 lines gives correct vocabulary and good failure lists but no interfaces, provider APIs, circuit code or key-ceremony steps. `[certain]`
- **C-28** No canonical contract address is given anywhere, and no rule requires verifying an address on chain against official documentation before use. `[certain]`

---

## 9. Gaps

### Missing rules that apply to every skill

- Look things up; do not write versions, flags, addresses or API names from memory.
- Show command output and exit codes as proof; no claim of success without them.
- Stop and get an explicit yes before anything destructive, costly, public or pointed at production.
- What to do when a check fails: stop and report, do not work around.
- Never skip, delete, weaken or quarantine a test, or lower a threshold, to get a pass.
- On an existing project: capture a baseline first, show the planned changes, do not overwrite an existing file without a diff.
- Detect the package manager and existing conventions instead of assuming pnpm.
- Before a migration, backfill or index change: confirm the target is not production and take a backup.

### Missing process skills

Requirements intake and specification; planning; test-first development; systematic debugging; code review; verification before completion; splitting work across several agents with file ownership; incident response and post-mortem.

### Missing technical skills

- AWS deployment (named as a target throughout).
- A shared deployable contract with build-once, promote-by-digest.
- Identity provider and the auth contract every service and client depends on.
- Dependency and supply-chain security; threat modelling; dynamic security testing.
- Accessibility testing; contract testing; non-JavaScript test runners; flaky-test management.
- Database migration safety (expand and contract).
- DNS and domain cutover; cost and budget alerts; log aggregation.
- Package-manager migration; tool-version pinning; repository hygiene files.
- Internationalisation; mobile release signing and store submission.
- Git provider token provisioning and agent sandboxing, on which the agent workflows depend.

### What an agent still has to invent

The bodies of every named script (`deploy.sh`, `smoke-test.sh`, `verify.sh`, `backup.sh`, `bootstrap-vps.sh`, `check-breaking.sh`, `check-env-example.sh` and others), every CI workflow file, every Dockerfile the deployment skills consume, the alert rules, custom token formats, collector configuration, and the tests named in verification steps.

### Coverage balance

Fifteen of 79 skills are blockchain. The stack is mostly TypeScript; Python and Go each have one bootstrap skill and no testing or quality skills.

---

## 10. Recommended order of work

1. **Make it true and safe.** Fix the dangerous items (U-01 to U-05, I-01 to I-04, Q-01, B-01 to B-03, F-01, C-01 to C-03), replace the 22 dead names, correct the README, add a LICENSE, make a first commit. Extend the validator to catch dead names, catalogue drift, missing sections and description form, and run it in CI. Harden the installer (M-05 to M-09).
2. **Define one shared contract.** A schema for the manifest covering ports, health paths, environment names, auth model, error shape, and ownership of CI files and `.env.example`. Every skill reads it and records what it did. Generate the catalogue from the frontmatter instead of maintaining two descriptions.
3. **Add working rules.** One short block every skill links to (section 9), plus the process skills.
4. **Ship files, not descriptions.** Vetted scripts, Dockerfiles, workflows and configuration templates inside each skill folder, with a last-verified date.
5. **Fix packaging.** Dependency resolution, a `.claude/skills` destination, an index written to the project's `AGENTS.md`, no silent overwrite. Rewrite descriptions as "Use when…". Add guidance for day-to-day work in projects that are already set up.
6. **Redesign the orchestrator.** Requirements first, then a thin end-to-end slice with CI and tests, then breadth; an evidence gate after each stage; progress recorded in the manifest.
7. **Test the skills.** Run each in an empty sandbox and check the result builds and passes.

---

## 11. Items to check against current documentation before acting

F-05, F-13 (self-test part), F-18, F-21, F-24, F-25 (MADR part), B-09, B-15, B-20, B-22, B-23 (pg-boss and BullMQ parts), B-24, U-15, U-21 (Angular part), U-22 (rename part), U-23 (Turbopack part), U-27, U-30 (Metro part), I-13, I-20 (config part), I-24 (ingress part), Q-02, Q-18, Q-23 (licence part), Q-25, C-10, C-12, C-13, C-15 (target part), C-21 (tool name), C-23, and the folded-scalar question in section 3.6.

## 12. Limits of this audit

- Reviewers capped their lists at about 25 defects per domain, so lower-severity issues exist that are not listed.
- No skill was executed end to end; findings come from reading.
- Harness behaviour is taken from documentation, not tested.
- Pattern counts in section 3.5 are text matches.
