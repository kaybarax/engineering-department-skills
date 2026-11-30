# Changelog

## 0.2.0 (2026-11-30)

- `software-engineering-architecture-patterns`: all 23 classic design patterns by name (an earlier rewrite had dropped most of them), application and data, domain, integration, cloud, concurrency, frontend, testing and smart contract patterns, anti-patterns, code signals that point to a pattern, and the architecture styles with quality attributes. A test guards the names.
- `software-engineering-principles`: every principle by name, with misuse and which one wins; design vocabulary; distributed systems, security, testing and delivery principles and laws.
- Working rule 8, in every working-rules block: consult both core skills, look for code to reuse, do not write a third copy, and write one `Why this path:` line in the final reply. Technical skills list what usually fits and what is usually wrong for them.
- Agents state design choices and assumptions and continue. They ask before actions that are destructive, costly, public, on a shared or production system, weaken security, move money or cannot be undone, at every stop a skill names, and once up front before a guess about money, personal data or auth.
- Manifest: stage kinds and rationale; design stages pass on a recorded rationale, release-like stages always need the user's approval, and an approval the user asked for cannot be switched off. Files that use this get `schemaVersion` 2, which older copies refuse: update all plugins together.

## 0.1.2 (2026-11-30)

- `TERMS.md` and a terms link in the OpenAI listing data; `PRIVACY.md` goes through the list OpenAI asks for.
- `docs/PLUGINS.md`: install commands tested in Antigravity, and what each directory asks for.

## 0.1.1 (2026-11-30)

- Plugins: homepage is https://ai.kibora.org/engineering-department. The version change lets installed 0.1.0 plugins update, including copies installed from a commit before the `v0.1.0` tag.
- `completion-verification`: the Git LFS pointer check compares a plain prefix instead of an escaped pattern. Same result, now covered by a test.
- `docs/PLUGINS.md`: Claude's directory does not accept the plugins from a publisher that is not Verified, because they ship scripts. The earlier checklist missed this rule.

## 0.1.0 (2026-11-30)

- Validator rewritten: strict frontmatter, required sections, working-rules block, references, links, contract conflicts, forbidden patterns, bundles and catalogue.
- Installer rewritten: dependency resolution, per-harness folders, lock file, protection of local edits, update, uninstall, dry run and `AGENTS.md` index.
- Added: working-rules sync, generated catalogue, tests, CI.
- `catalog.json` format changed: generated from frontmatter; `status`, `source` and `summary` removed; `description`, `requires`, `bundles`, `kind`, `path` and `lastVerified` added.
- Bundle `minimal-fullstack` replaced by `minimal-fullstack-standalone` and `minimal-fullstack-monorepo`; new lifecycle bundles added.
- Skills reworked after the audit; new foundation, process and technical skills. See `docs/audits/2026-11-29-fix-report.md`.
- Licence: Apache-2.0 with NOTICE.
- New skills: `cypress-web-e2e`, `maestro-mobile-e2e`, `react-vite-spa-bootstrap`, `schema-validation-zod-joi`, `structured-logging-pino-winston`. New bundle `react-spa-web`; `mobile-app` gains Maestro.
- The unit-testing skill is renamed to `vitest-jest-unit-integration-testing` and gains a Jest to Vitest migration; its integrity gate reads Cypress specs.
- Contract: log line, `LOG_LEVEL`, validation failure shape, port 5173. The NestJS skill now returns `details.fields` as `{path, message}` objects.
- Plugins: seven self-contained plugins generated from the skills into `plugins/`, with one marketplace file. The root plugin that loaded every skill is removed.
- Evaluation suite and results (`docs/EVALUATION.md`). Plugin icon, privacy statement, and manifests for OpenAI, Cursor and Antigravity. A missing skill no longer makes an agent wait.
