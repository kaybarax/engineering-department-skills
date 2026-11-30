---
name: toolchain-version-pinning
description: "Use when Node, pnpm, Python or Go versions differ between laptops, CI and Docker, or when pinning or upgrading a runtime: one source of truth and a drift check."
license: Apache-2.0
metadata:
  department: engineering-foundations
  requires: agent-working-agreement engineering-contract software-engineering-architecture-patterns repository-hygiene
  last-verified: "2026-11-29"
---

# Toolchain Version Pinning

## Purpose & When to Use

One recorded version per tool, used by developers, CI and images. Fixes "works on my machine" and guides runtime upgrades.

## Architecture & Design Pattern Mandate

Consult [software-engineering-architecture-patterns](../software-engineering-architecture-patterns/SKILL.md) and [software-engineering-principles](../software-engineering-principles/SKILL.md) before designing or changing anything, and reuse existing code, modules or configuration before writing new: first the pin files and version manager already in use.

**Usually fits here:** **Single source of truth (DRY) with a drift check**; trade-off: exact pins need regular updates.

**Usually wrong here:** A second literal version in CI or an image (drifts); pin and upgrade in one change (a failure has two causes).

**Explain as you go:** state the choice and reason at the size `software-engineering-architecture-patterns` gives (a rejected alternative from Significant up), in the reply or where the work is recorded, then continue. No approval stop for a design choice; working rule 3 still requires a yes first for: changing what production runs and removing files.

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

- **Standalone and monorepo:** root files. **Greenfield:** pin now. **Brownfield:** record what production runs, then align the rest.

## Handoff Contract

- **Consumes:** manifests, CI, Dockerfiles.
- **Produces:** `.node-version`, `packageManager`, `scripts/check-toolchain.mjs`, `scripts/verify.d/01-toolchain.sh`.
- **Next:** `package-manager-migration`, `github-actions-ci-cd`, `deployable-service-contract`.

## Prerequisites & Latest-Version Check

```bash
curl -s https://nodejs.org/dist/index.json | jq -r '[.[] | select(.lts)][0:3][] | "\(.version) \(.lts)"'
curl -s https://raw.githubusercontent.com/nodejs/Release/main/schedule.json | jq -c '.[] | {codename, end}'
npm view pnpm dist-tags --json; curl -s https://endoflife.date/api/python.json | jq -c '.[0:3][] | {cycle, latest, eol}'
```

Pick a supported LTS that every dependency's `engines` accepts. Corepack is not bundled from Node 25 on.

## Inputs to Confirm

Take the stated default or infer from the project, state the assumption and continue; ask only when no safe default exists or working rule 3 applies.

1. What does production run today? 2. Version manager in use (nvm, fnm, mise, asdf, Volta)? Keep it. 3. Upgrade now, or only pin?

## Step-by-Step Procedure

### Greenfield Path

| Tool | Where | Read by |
|---|---|---|
| Node | `.node-version`, exact | version managers; `actions/setup-node` through `node-version-file` |
| Package manager | `packageManager` in `package.json`, exact (`pnpm@X.Y.Z`) | pnpm, Corepack |
| Bun | `.bun-version`, exact, or `packageManager` (`bun@X.Y.Z`) | `ci.yml`; Bun itself does not enforce it |
| Python | `.python-version` and `requires-python` | uv |
| Go | `go` and `toolchain` lines in `go.mod` | the go command |
| Rust | `rust-toolchain.toml` | rustup |
| Terraform | `required_version` | terraform, tofu |
| Images | tag with version plus digest in `FROM` | Docker |

1. Write the pins. `engines.node` is the supported range; `.node-version` is the one in use.
2. Copy [check-toolchain.mjs](assets/check-toolchain.mjs) to `scripts/` and [verify.d/01-toolchain.sh](assets/verify.d/01-toolchain.sh) to `scripts/verify.d/`. The checker compares `.node-version`, `.nvmrc`, the running Node, `packageManager`, lockfile count, Dockerfiles and workflow `node-version` values. If skills are installed in the project, copy the two installed-skills scripts (`repository-hygiene` step 2). The checker covers Node only; other tools enforce their own pins.
3. CI reads a pin file, never a second literal. `ci.yml` from `github-actions-ci-cd` reads `.node-version`, then `.nvmrc`, then `package.json`. With npm, pin the npm version bundled with that Node (`npm --version`); CI installs no other.

### Brownfield Path

1. Discover:
   ```bash
   cat .node-version .nvmrc .tool-versions mise.toml .python-version rust-toolchain.toml 2>/dev/null
   jq '{engines,packageManager,devEngines,volta}' package.json
   git grep -nE 'FROM .*(node|python|golang):|(node|python|go)-version:' ; node -v; pnpm -v
   ```
2. Show a table: tool, production, CI, Docker, local, end-of-life date. Align to production first.
3. Upgrade separately: one tool per change; read its migration notes; baseline tests before and after; native modules rebuilt. **Stop for a yes** before changing what production runs, with the rollback image named.
4. Conflicting files (`.nvmrc` and `.tool-versions`): keep the one the team uses; remove others only after a yes.

## Owned Files & Environment Contract

Files in Produces. Pins inside Dockerfiles and workflows are proposed to their owners (`deployable-service-contract`, `github-actions-ci-cd`). No environment variables.

## Verification & Smoke Tests

```bash
node scripts/check-toolchain.mjs
# must report the drift; exits 1 if the checker is missing, crashes or stays silent
( cp .node-version /tmp/nv.$$; trap 'cp /tmp/nv.$$ .node-version; rm -f /tmp/nv.$$' EXIT; echo 1.0.0 > .node-version
  node scripts/check-toolchain.mjs 2>&1 | grep 'but .node-version is 1.0.0' )
uv run --locked python --version; go version    # if used; compare with the pins
```

## Common Failure Modes & Rollback

- **Passes locally, fails in CI:** CI has its own literal version.
- **`MISMATCH <Dockerfile>`:** a copied Dockerfile names another Node major than `.node-version`. The gate prints the image to use; the owner skill of that Dockerfile says what else depends on it.
- **`packageManager` ignored:** npm does not switch versions from that field; install the named one.
- **Rollback:** restore the previous pin, reinstall from the unchanged lockfile, rebuild the image.
