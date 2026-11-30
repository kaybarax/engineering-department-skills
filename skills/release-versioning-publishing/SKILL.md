---
name: release-versioning-publishing
description: "Use when choosing a version number, writing a changelog, tagging, publishing a package to npm or another registry, setting up trusted publishing, or recovering from a bad release."
license: Apache-2.0
metadata:
  department: qa-testing-cicd
  requires: agent-working-agreement engineering-contract software-engineering-architecture-patterns github-actions-ci-cd deployable-service-contract
  last-verified: "2026-11-29"
---

# Release, Versioning & Publishing

## Purpose & When to Use

Version, changelog, tag and publish packages from CI with a person approving each publish. **Changesets** is the default (versions are decided in pull requests); **semantic-release** is kept where a project already uses it. Deployed services that are not published as packages need only a tag and changelog; their image belongs to `deployable-service-contract`.

## Architecture & Design Pattern Mandate

Before designing or changing code, consult [software-engineering-architecture-patterns](../software-engineering-architecture-patterns/SKILL.md) (architectures, design patterns) and [software-engineering-principles](../software-engineering-principles/SKILL.md), and look for existing code to reuse first.

**Usually fits here:**

- **Intent separate from execution** (separation of concerns). Pull requests add a change file; CI turns them into a version pull request, then a publish.
- **Build once, promote the same artefact.** `pack` builds with no publish identity; `publish` uploads those tarballs. Trade-off: more jobs, much smaller blast radius.
- **Least privilege, short-lived identity.** npm trusted publishing (OIDC); no stored publish token.
- **Plug-in: attached to CI, not merged with it.** `release.yml` has no lint or test steps. It calls the shared `release-gate.yml`, so changing CI does not touch it.

**Usually wrong here:** publishing from a laptop; a rebuild between test and publish; a second release tool beside the existing one.

**Explain as you go:** state the choice and reason at the size `software-engineering-architecture-patterns` gives (a rejected alternative from Significant up), in the reply or where the work is recorded, and continue. Working rule 3, `agent-working-agreement` Approval and every stop named in this skill still need a yes first.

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

- **Standalone (default):** one package, `.changeset/` at the root. **Monorepo:** the same, with `fixed`/`linked` groups only if packages must move together.
- **Greenfield:** full path. **Brownfield:** record the published state first, dry-run until the next version matches expectation.

## Handoff Contract

- **Consumes:** passing check `verify`, `release-gate.yml` with its script and settings (`deployable-service-contract`), a `build` script, registry and package names.
- **Produces:** `.changeset/config.json`, `.github/workflows/release.yml`, `scripts/verify-package-install.mjs`, `scripts/verify.d/70-package-install.sh`, `CHANGELOG.md`.
- **Next Recommended Skills:** `supply-chain-security`, `shared-sdk-services-package`.

## Prerequisites & Latest-Version Check

- Look up `@changesets/cli` and `changesets/action` together: action v2 needs Changesets v3. Checked 2026-11-29: 3.1.0 and v2.1.2 (Node `^22.11 || ^24 || >=26`).
- npm trusted publishing needs npm 11.5.1+ and Node 22.14+, on GitHub-hosted runners. Self-hosted runners are not supported.
- SBOM: `pnpm sbom` (pnpm 11) or `npm sbom --sbom-format cyclonedx`. If a standalone generator is needed, the npm package is `@cyclonedx/cdxgen`; `cdxgen` does not exist on npm.

## Inputs to Confirm

Take the stated default or infer it from the project, state the assumption and continue; ask only when no safe default exists; approvals named below still hold.

1. Which packages are public; every other one has `"private": true`.
2. Registry and access (`public` / `restricted`), release branches, pre-release tags.
3. Who approves a publish (reviewers of the `npm-release` environment).

## Step-by-Step Procedure

### Greenfield Path

1. **Package metadata:** `files` allowlist, `exports` with `types` first, `license`, `engines`, `repository` exactly matching the GitHub repository (case-sensitive), `publishConfig.access`. Do not set `provenance`: with trusted publishing npm adds it for public packages from public repositories. Private repositories get none.
2. **Changesets:** add `@changesets/cli` as a dev dependency, create `.changeset/config.json` (its `init` command waits for input, so an agent writes the file), set `baseBranch`, `access` and, for private apps, `privatePackages`.
3. **Package check:** copy [verify-package-install.mjs](scripts/verify-package-install.mjs) and [70-package-install.sh](assets/verify.d/70-package-install.sh). It packs, rejects secrets, tests and `workspace:` ranges in the tarball, installs it into an empty project and imports every export.
4. **Workflow:** copy [release.yml](assets/release.yml) (pnpm; change the setup and install steps for another manager). Keep each job's permissions. Run the workflow checks from `github-actions-ci-cd`.
5. **Stop — person's work.** Ask the user to create the `npm-release` environment with required reviewers (public repository or GitHub Enterprise) and only the default branch allowed (the gate refuses anything else; not verified on GitHub), allow Actions to create pull requests, and add each package's trusted publisher on npm: exact repository, file name `release.yml`, environment `npm-release`. A trusted publisher is configured in a package's settings, so a brand-new package normally needs its first version published by a person; confirm on npm. Publishers created after 3 September 2026 allow only staged publishing unless `npm publish` is also enabled, and expire if unused for 2 days.
6. **First release.** Show package names, versions, tarball file lists and the version pull request. **Stop:** the user merges it and approves the environment. Then confirm with `npm view <pkg>@<version> dist.integrity` and an install in an empty directory.

### Brownfield Path

1. **Discover (read-only):**
   ```bash
   git tag --sort=-v:refname | head; git ls-files | grep -E 'changeset|release\.config|\.releaserc|CHANGELOG'
   git ls-files 'package.json' '*/package.json' | xargs -I{} node -p '(p=>[p.name,p.version,p.private??false].join(" "))(JSON.parse(require("fs").readFileSync("{}")))'
   npm view <package> versions dist-tags --json
   grep -rnE 'npm publish|semantic-release|changeset publish|NPM_TOKEN' .github package.json
   ```
2. Compare repository version, Git tag and registry version. If they differ, stop and ask which is right.
3. Keep the existing tool. Add the package check first. Then move from `NPM_TOKEN` to trusted publishing in its own change; removing the token is the user's action.
4. semantic-release: run `semantic-release --dry-run` on full history and tags (read its docs for what the dry run skips), and check the next version before enabling publish. Without a tag matching the last release it starts at 1.0.0.

### Everyday Work

- Every user-visible pull request adds a change file (`changeset add`). Breaking API, removed export, raised engine or changed default is **major**; a new capability is **minor**; a fix is **patch**. Below 1.0.0, breaking goes in minor.
- Write the entry for the person upgrading: what changed and what they must do.

### Approval Stops

Show the exact command, package, version and registry, then wait for a yes before: any live publish (including the first), creating, moving or deleting a tag, force-pushing, changing a dist-tag, deprecating, unpublishing, or editing registry access. Never approve an environment gate or enter a one-time code for the user.

## Owned Files & Environment Contract

- **Owned:** the files listed under Produces.
- **Environment:** no publish token. `GITHUB_TOKEN` is provided by Actions. A private registry without OIDC needs a scoped token as an environment secret on `npm-release` only.

## Verification & Smoke Tests

```bash
bash scripts/verify.d/70-package-install.sh     # fails on leaked files, bad ranges, broken exports
npx --no-install changeset status --verbose     # planned versions; exits 1 if changed packages lack a change file
pnpm pack --dry-run --json                      # exact tarball contents (npm: npm pack --dry-run --json)
node scripts/check-workflows.mjs && actionlint
```

Prove the package check once: point an `exports` entry at a missing file, show it fail, undo.

## Common Failure Modes & Rollback

- **`ENEEDAUTH` on publish:** trusted publisher fields do not match. They are case-sensitive, checked only at publish time, and compare the calling workflow's name, so publishing from a reusable workflow must register the caller. `id-token: write` must be on the job.
- **Version pull request has no CI run:** pull requests made with `GITHUB_TOKEN` do not start workflows. Close and reopen it, or use a GitHub App token with approval.
- **`422` on provenance:** `repository.url` does not match the repository.
- **Unwanted 1.0.0 / 2.0.0:** missing tags or a mistaken breaking marker. Stop before publish.
- **Rollback:** a published version cannot be replaced. With approval: move the `latest` dist-tag back, `npm deprecate <pkg>@<bad> "<reason>"`, release a fixed patch. Unpublish is limited (72 hours with no dependents; later only with no dependents, under 300 weekly downloads and a single owner) and the version number is gone for good. Leaked secret in a tarball: rotate it first. Repository files: revert only the owned paths.
