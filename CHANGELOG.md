# Changelog

## 0.1.0 (unreleased)

- Validator rewritten: strict frontmatter, required sections, working-rules block, references, links, contract conflicts, forbidden patterns, bundles and catalogue.
- Installer rewritten: dependency resolution, per-harness folders, lock file, protection of local edits, update, uninstall, dry run and `AGENTS.md` index.
- Added: working-rules sync, generated catalogue, tests, CI, Claude Code plugin manifests.
- `catalog.json` format changed: generated from frontmatter; `status`, `source` and `summary` removed; `description`, `requires`, `bundles`, `kind`, `path` and `lastVerified` added.
- Bundle `minimal-fullstack` replaced by `minimal-fullstack-standalone` and `minimal-fullstack-monorepo`; new lifecycle bundles added.
- Skills reworked after the audit; new foundation, process and technical skills. See `docs/audits/2026-11-29-fix-report.md`.
- Licence: Apache-2.0 with NOTICE.
