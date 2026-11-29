---
name: release-versioning-publishing
description: >-
  Automate SemVer versioning, CHANGELOG generation, npm/OCI package publishing
  with provenance and SBOM attestation, and post-publish clean-install
  verification using Changesets or semantic-release.
---

# Release Management, Versioning & Publishing

## Purpose & When to Use

Use this skill to establish deterministic, auditable **SemVer releases and package publishing** using **Changesets** (recommended for multi-package monorepos and human-curated release PRs) or **semantic-release** (recommended for fully automated single-package repos using Conventional Commits)—complete with `CHANGELOG.md`, GitHub Releases, npm/registry **SLSA provenance** (`--provenance`), SBOM generation, and clean-environment install verification.

## Architecture & Design Pattern Mandate

> **Mandatory Companion:** Read and apply [`software-engineering-architecture-patterns`](../software-engineering-architecture-patterns/SKILL.md). Before creating or modifying release pipelines, **explicitly state to the user which architecture and design pattern(s) you are applying and why**, including key trade-offs.

- **Default Architecture:** **Automated Release Train with Signed Provenance** — version bumps, changelog updates, Git tags, and registry publishes are produced exclusively by CI from protected `main`/`release` branches (never ad-hoc laptop `npm publish`), emitting cryptographic OIDC provenance linking each artifact to its exact commit and workflow.
- **Primary Design Patterns:**
  - **Conventional Commits / Intent-Driven Versioning** — `feat` → `minor`, `fix`/`perf` → `patch`, `BREAKING CHANGE` / `!:` → `major`; Changesets separates *intent* (`.changeset/*.md` in PRs) from *release execution* (batched Version PR).
  - **Dry-Run & Clean-Room Verification Gate** — every release runs pack/tarball inspection (`npm pack --dry-run`) and installs the packed artifact in a clean temp directory before publishing to catch missing `files`, broken `exports`, or unbundled `workspace:*` references.

## Topology & Execution Mode

- **Topology:**
  - **Standalone (default):** Root `release.config.js` (`semantic-release`) or `.changeset/config.json`, `CHANGELOG.md`, and `.github/workflows/release.yml`.
  - **Monorepo (optional):** Root `.changeset/config.json` (linked or independent package versioning across `packages/*`) OR shared `packages/config-release/release.config.js` preset extended by publishable packages, using `pnpm publish -r` so `workspace:*` protocols are automatically rewritten to real semver ranges.
- **Execution Mode:**
  - **Greenfield:** Configures Changesets or `semantic-release`, strict `package.json` publish metadata (`exports`, `files`, `publishConfig`, `repository`), `.github/workflows/release.yml` with `id-token: write` provenance, and clean-install smoke test.
  - **Brownfield:** Audits existing `package.json` manifests (`exports`, `types`, `files`, `sideEffects`), `CHANGELOG.md`, and existing Git tags; introduces dry-run release checks first so the first automated bump aligns with existing tags without accidental `1.0.0` or `2.0.0` jumps.

## Handoff Contract

- **Consumes:** Conventional Commit history (from `husky-security-hooks`), built library/service artifacts, target registry (`registry.npmjs.org`, GitHub Packages, private Verdaccio/Artifactory, or OCI registry), and branch policy (`main`, `next`/`beta`).
- **Produces:**
  - `.changeset/config.json` (Changesets) or `release.config.js` (`semantic-release`)
  - `.github/workflows/release.yml` (automated Version PR or tag/publish with OIDC `--provenance`)
  - `scripts/verify-package-install.sh` (clean-room tarball install & import smoke test)
  - `CHANGELOG.md` and SemVer policy documentation
- **Next Recommended Skills:** `github-actions-ci-cd`, `husky-security-hooks`, `shared-sdk-services-package`.

## Prerequisites & Latest-Version Check

- Clean Git history with Conventional Commits (`husky-security-hooks` recommended) and package registry credentials (`NPM_TOKEN` or GitHub OIDC Trusted Publisher).
- Before scaffolding, **verify latest stable versions** of `@changesets/cli` + `changesets/action` (or `semantic-release` + `@semantic-release/{commit-analyzer,release-notes-generator,changelog,npm,git,github}`) and `cyclonedx/cdxgen` (for SBOMs).

## Inputs to Confirm

1. **Release tool:** `Changesets` (default for monorepos / explicit release PRs) or `semantic-release` (default for zero-touch single-package/app releases)?
2. **Release channels:** `main` only, or pre-release channels (`next` / `beta` / `alpha`)?
3. **Publish target:** Public npm (with `--provenance`), private GitHub Packages / Artifactory, or GitHub Releases + Docker tags only (private app)?

## Step-by-Step Procedure

### Path A: Greenfield

1. **Harden `package.json` Publish Metadata:**
   - Set explicit `"files": ["dist", "README.md", "LICENSE"]`, `"exports"` (ESM/CJS + `"types"` first), `"repository"` (required for npm provenance), `"engines"`, and `"publishConfig": { "access": "public", "provenance": true }` (or `"restricted"` for private packages).
2. **Configure Release Tool:**
   - **Option 1 — Changesets (Monorepo / Curated Releases):**
     ```bash
     pnpm add -D @changesets/cli
     pnpm exec changeset init
     ```
     Configure `.changeset/config.json` (`baseBranch: "main"`, `access`, `ignore` for private apps) and add scripts `"changeset": "changeset"`, `"version-packages": "changeset version"`, `"release": "pnpm build && changeset publish"`.
   - **Option 2 — semantic-release (Single Package / Fully Automated):**
     Install `semantic-release` + `@semantic-release/{commit-analyzer,release-notes-generator,changelog,npm,git,github}` + `conventional-changelog-conventionalcommits`. Configure `release.config.js` with `preset: 'conventionalcommits'`, `CHANGELOG.md`, and `[skip ci]` on the release commit.
3. **Create `.github/workflows/release.yml`:**
   - Permissions: `contents: write`, `pull-requests: write`, `id-token: write` (required for npm OIDC provenance & Sigstore attestation).
   - Run full `lint`, `typecheck`, `build`, `test`, and `scripts/verify-package-install.sh` **before** publishing.
   - Generate CycloneDX SBOM (`sbom.cdx.json`) and attach it to the GitHub Release.
4. **Add Clean-Room Pack & Install Verification (`scripts/verify-package-install.sh`):**
   - Runs `pnpm pack --pack-destination /tmp/pkg-verify`, extracts/installs the `.tgz` in a fresh temp directory, verifies zero `workspace:*` leaks in `package.json`, and executes a Node ESM + CJS import smoke check.

### Path B: Brownfield

1. **Read-Only Audit:** Inspect existing Git tags (`git tag --sort=-v:refname | head`), `package.json` (`version`, `files`, `exports`, `private`), and existing release scripts. Flag missing `files` whitelists (risk of publishing `.env` or source tests) or broken `workspace:*` references.
2. **Dry-Run First:** Run `pnpm exec semantic-release --dry-run` or `pnpm exec changeset status` + `scripts/verify-package-install.sh` in CI before enabling live publishing.

## Owned Files & Environment Contract

- **Owned files:** `.changeset/config.json` or `release.config.js`, `.github/workflows/release.yml`, `scripts/verify-package-install.sh`, `CHANGELOG.md`.
- **Environment contract:** `NPM_TOKEN` (scoped automation token, or npm Trusted Publisher OIDC), `GITHUB_TOKEN` (automatically provided by Actions).

## Verification & Smoke Tests

```bash
# 1. Inspect exact files included in the publishable tarball
pnpm pack --dry-run

# 2. Run clean-room tarball install & import verification
./scripts/verify-package-install.sh

# 3. Dry-run release calculation without publishing
# Changesets:
pnpm exec changeset status
# semantic-release:
pnpm exec semantic-release --dry-run
```

## Common Failure Modes & Rollback

- **Failure Mode:** Published package fails on consumer install with `Unsupported URL Type "workspace:"`.
  - **Mitigation:** Always publish monorepo packages via `pnpm publish` / `changeset publish` (never raw `npm publish`), and enforce `verify-package-install.sh` before release.
- **Failure Mode:** npm provenance fails with `422 Unprocessable Entity`.
  - **Mitigation:** Ensure `permissions: id-token: write` is set in `release.yml` and `package.json` `"repository.url"` matches the exact GitHub repository URL.
- **Rollback:** Never unpublish a live SemVer version beyond registry grace windows; instead deprecate the broken version (`npm deprecate pkg@x.y.z "Broken; use x.y.w"`) and immediately release a forward patch fix.
