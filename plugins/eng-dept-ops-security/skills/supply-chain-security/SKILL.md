---
name: supply-chain-security
description: "Use when checking dependencies for vulnerabilities, adding or updating a package safely, pinning actions and images, producing an SBOM, signing or attesting builds, or reacting to a compromised package."
license: Apache-2.0
metadata:
  department: observability-security
  requires: agent-working-agreement engineering-contract software-engineering-architecture-patterns deployable-service-contract
  last-verified: "2026-11-29"
---

# Dependency & Supply-Chain Security

## Purpose & When to Use

Know what is in the build, keep known-bad and unexpected code out, and prove where an image came from. Secrets scanning hooks are `husky-security-hooks`; workflow design is `github-actions-ci-cd`.

## Architecture & Design Pattern Mandate

Consult [software-engineering-architecture-patterns](../software-engineering-architecture-patterns/SKILL.md) and [software-engineering-principles](../software-engineering-principles/SKILL.md) before designing or changing anything, and reuse existing code, modules or configuration before writing new: first what is already installed or in the standard library.

**Usually fits here:**

- **Immutable references:** lockfiles, commit SHAs, image digests. Trade-off: updates need an automated bot.
- **Policy gate (plug-in)** in `scripts/verify.d/` and one workflow; nothing is added to other skills' workflows.
- **Provenance:** build once, attest the digest, verify before deploy.
- **YAGNI for dependencies:** the safest package is the one not added.

**Usually wrong here:**

- Blanket `audit fix --force` (unreviewed majors); undated exceptions (they stay for ever).

**Explain as you go:** state the choice and reason at the size `software-engineering-architecture-patterns` gives (a rejected alternative from Significant up), in the reply or where the work is recorded, then continue. No approval stop for a design choice; working rule 3 still requires a yes first for: everything under STOP.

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

- **Standalone** or **monorepo:** one policy at the repository root. Greenfield and brownfield paths below.

## Handoff Contract

- **Consumes:** lockfiles, workflows, Dockerfiles, the image digest from `deployable-service-contract`.
- **Produces:** `scripts/check-pins.sh`, `scripts/verify.d/60-pins.sh`, `.github/workflows/supply-chain.yml`, `scripts/skill-dirs.mjs`, SBOM per release.
- **Next Recommended Skills:** `github-actions-ci-cd`, `release-versioning-publishing`, `threat-modeling`.

## Prerequisites & Latest-Version Check

`git`, `jq`, Docker, `gh`. Look up current releases of `osv-scanner`, `syft`, and resolve SHAs and digests yourself (`git ls-remote --tags`, `docker buildx imagetools inspect`).

## Inputs to Confirm

Take the stated default or infer from the project, state the assumption and continue; ask only when no safe default exists or working rule 3 applies.

1. Severity that blocks (default high) and who approves exceptions, with expiry dates.
2. GitHub plan: dependency review on private organisation repositories needs a Code Security licence; check which plan artifact attestations need for private repositories.
3. Update bot (Dependabot or Renovate) and cool-down days.

## Step-by-Step Procedure

### Greenfield Path

1. **Adding a package:** confirm the exact name on its official page (agents invent names; attackers register them), then maintainers, age, downloads, licence, install scripts. Prefer what is already installed or the standard library. Show the user the package and the lockfile diff.
2. **Install in CI from the lockfile only:** `pnpm install --frozen-lockfile`, `npm ci`, `uv sync --locked`, `go mod verify`, `cargo build --locked`.
3. **Install scripts off by default**, with a short allowlist; set a minimum release age. Look up the setting names for the package manager version in use.
4. **Pins:** copy [check-pins.sh](scripts/check-pins.sh) and [skill-dirs.mjs](scripts/skill-dirs.mjs) to `scripts/`; `scripts/verify.d/60-pins.sh` runs `bash scripts/check-pins.sh .`.
5. **Scans:** copy [supply-chain.yml](assets/supply-chain.yml). `osv-scanner` exits 1 on findings and 128 when it found no packages: neither is a pass.
6. **SBOM for the shipped artefact:** `syft <image@digest> -o spdx-json=sbom.spdx.json`, stored with the release.
7. **Provenance:** `build-image.yml` (`deployable-service-contract`) attests what it pushes, and `release-gate.sh` verifies repository, workflow, branch **and** commit before any deploy. Do not add a second mechanism. Attestations for private repositories need GitHub Enterprise Cloud; without it the gate refuses images, so tell the user. Another build system must produce an equal, verified statement.
8. **Update bot:** weekly groups, security updates at once, cool-down for the rest. Never auto-merge majors.

> **STOP - ask first:** adding a dependency with install scripts or native code, ignoring a finding (record ID, reason, expiry), removing a lockfile, major upgrades, publishing, buying a licence, enabling auto-merge.

### Brownfield Path

1. Discover:
   ```bash
   bash scripts/check-pins.sh . ; git ls-files | grep -E 'lock|go\.sum|requirements.*\.txt$'
   docker run --rm -v "$PWD:/src:ro" <verify: osv-scanner image digest> scan source --recursive /src
   git grep -nE 'curl .*\| *(ba)?sh|pull_request_target|npx -y' -- .github scripts '*Dockerfile*'
   ```
2. Order: exploitable and reachable first, then direct dependencies, then the rest. One upgrade per change, with the baseline tests before and after. Do not run a blanket `audit fix --force`.
3. Cannot upgrade? Override the transitive version, remove the feature, or ask for a dated exception.

### Compromised package

1. Freeze deploys (ask). Find exposure: `git log -S'<name>' -- <lockfile>`, plus CI logs for the window.
2. Anything that ran it is suspect: list the secrets those machines held and have the user rotate them **before** cleaning up.
3. Pin to a known-good version, rebuild without caches, verify, redeploy. Then `incident-response-postmortem`.

## Owned Files & Environment Contract

- **Owns:** `.github/workflows/supply-chain.yml`, `scripts/check-pins.sh`, `scripts/verify.d/60-pins.sh`, `osv-scanner.toml`. **Environment:** none.

## Verification & Smoke Tests

```bash
bash scripts/check-pins.sh .                       # every action, image and lockfile
actionlint .github/workflows/supply-chain.yml
docker run --rm -v "$PWD:/src:ro" <verify: osv-scanner image digest> scan source --recursive /src   # exit 0 only
export GITHUB_REPOSITORY=<owner>/<repo>
bash scripts/release-gate.sh verify-image "$IMAGE_REGISTRY/app@$IMAGE_DIGEST" <commit>
# must be refused: another commit
if out=$(bash scripts/release-gate.sh verify-image "$IMAGE_REGISTRY/app@$IMAGE_DIGEST" "$(printf 'a%.0s' {1..40})" 2>&1); then exit 1; fi; grep -q 'no valid attestation' <<<"$out"
```

Show `check-pins.sh` failing once with `FROM node:22`, then restore.

## Common Failure Modes & Rollback

- **SHA pinned to a fork's commit:** GitHub resolves commits across forks; check the SHA belongs to a tag of that repository.
- **Digest of one architecture:** pin the index digest, not a platform manifest.
- **Scanner green, package list empty:** exit 128; the path or lockfile is wrong.
- **Rollback:** revert the manifest and lockfile together, reinstall frozen, redeploy the previous attested digest. Rotated secrets stay rotated.
