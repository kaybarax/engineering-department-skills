---
name: deployable-service-contract
description: "Use when writing or fixing a Dockerfile, building a service image, pushing to a registry, promoting the same build from staging to production, or preparing a service for any deploy target."
license: Apache-2.0
metadata:
  department: infrastructure-deployment
  requires: agent-working-agreement engineering-contract software-engineering-architecture-patterns
  last-verified: "2026-11-29"
---

# Deployable Service Contract

## Purpose & When to Use

Makes a service deployable the same way on every target: one Dockerfile, one build per commit, one digest that moves through the environments. Deployment skills consume the digest; none of them builds its own image.

## Architecture & Design Pattern Mandate

Consult [software-engineering-architecture-patterns](../software-engineering-architecture-patterns/SKILL.md) and [software-engineering-principles](../software-engineering-principles/SKILL.md) before designing or changing anything, and reuse existing code, modules or configuration before writing new: first an existing Dockerfile, health routes and the shared release gate.

**Usually fits here:**

- **Ports and adapters**: the image contract below is the port; Kubernetes, VPS, Cloud Run, App Service and similar targets are adapters.
- **Immutable artefact, promote by digest**: what was tested is byte-for-byte what runs. Trade-off: environment differences must come from runtime configuration, so frontends that inline values at build time need one image per environment or runtime injection.
- **Multi-stage build**: build tools stay out of the runtime image.
- **Health checks and graceful shutdown**: liveness without dependencies, readiness with them, finish on SIGTERM.
- **Least privilege**: numeric non-root user, read-only filesystem.
- **One release gate (DRY)**: rules in one place, called by every workflow.

**Usually wrong here:**

- Promotion by tag (tags move); one image per environment for a backend (what ran in test is not what ships); several processes under one supervisor (signals and health get lost).

**Explain as you go:** state the choice and reason at the size `software-engineering-architecture-patterns` gives (a rejected alternative from Significant up), in the reply or where the work is recorded, then continue. No approval stop for a design choice; working rule 3 still requires a yes first for: first push to a registry and every production promotion.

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

- **standalone** (default): `Dockerfile` and `.dockerignore` at the repository root. **monorepo**: one per service; the build context is whatever the Dockerfile needs to copy, usually the repository root.
- **greenfield**: copy the asset. **brownfield**: run the smoke script on the current image first and fix only what fails.

## Handoff Contract

- **Consumes**: entry point, `PORT`, `/health/live` and `/health/ready` from the service; `IMAGE_REGISTRY`.
- **Produces**: `<registry>/<service>@sha256:...`, recorded in the manifest with its commit.
- **Next Recommended Skills**: `kubernetes-deployment`, `self-managed-vps-cloud`, `google-cloud-deployment`, `azure-deployment`, `aws-deployment`, `supply-chain-security`.

### The contract

| Item | Rule |
|---|---|
| Listen | `$HOST:$PORT`; the image sets `HOST=0.0.0.0` (the contract default is loopback) |
| Health | `/health/live` without dependencies, `/health/ready` with them; image `HEALTHCHECK` on readiness |
| User | numeric, non-root |
| Filesystem | works read-only with a writable `/tmp` |
| Stop | finishes on SIGTERM within the target's grace period |
| Config | runtime environment or `<NAME>_FILE`; nothing secret in the image |
| Reference | `registry/service@sha256:...`; tags are labels for people |

### The release gate (GitHub)

Every build, deploy and release workflow calls `release-gate.yml`; none repeats its rules. Renaming CI or its check, or adding a rule, changes `release-gate.json` or `release-gate.sh` only.

| Rule | Detail |
|---|---|
| Branch | the run is on the default branch; the gate script comes from it, not from the code being judged |
| Environment | exists, allows only the default branch, accepts this event, and has required reviewers unless listed with `"reviewers": false` (never for names with `prod` or `release`) |
| Commit | on the default branch; otherwise only where `"unmerged": true` is set **and** reviewers exist |
| CI | newest run of `ci.workflow` for the commit succeeded, with job `ci.check` in it; a push waits |
| Image | digest, attested by `build.workflow` on the default branch for exactly this commit; tags are ignored |

Not listed means strictest. Protect `.github/` and the script with CODEOWNERS (`github-iac-governance`). Reviewers need a public repository or GitHub Enterprise, attestations in private repositories need Enterprise Cloud: elsewhere the gate refuses and a person deploys by hand. **Not verified on GitHub**: tested with a stubbed API ([release-gate.test.mjs](assets/release-gate.test.mjs)), linted with actionlint; prove refusals on the first real runs. Expected of `GITHUB_TOKEN`: `actions: read` reads environments.

## Prerequisites & Latest-Version Check

Docker with the `buildx` plugin. The base images in the assets were current on the date above; check for a newer patch and replace tag and digest together:

```bash
docker buildx imagetools inspect node:26.13.1-trixie-slim | grep '^Digest'
```

Use the runtime version the project already pins (`toolchain-version-pinning`), not the one in the asset. Node 25 and later ship without Corepack, so the Node asset installs the exact pnpm named in `packageManager`.

## Inputs to Confirm

Take the stated default or infer from the project, state the assumption and continue; ask only when no safe default exists or working rule 3 applies.

1. Runtime and entry point; port from the manifest.
2. Registry and whether the package is private.
3. CPU architectures the targets run (`linux/amd64`, `linux/arm64`).

## Step-by-Step Procedure

### Greenfield Path

1. Copy the matching file to `Dockerfile` and [dockerignore](assets/dockerignore) to `.dockerignore`:
   [Node](assets/node.Dockerfile) · [Bun](assets/bun.Dockerfile) · [Python with uv](assets/python.Dockerfile) · [Go](assets/go.Dockerfile) (also copy [healthcheck.go](assets/healthcheck.go) to `cmd/healthcheck/main.go`).
2. Adjust only the lines named in the file's header comment.
3. Build and smoke-test locally (Verification).
4. Copy [build-image.sh](scripts/build-image.sh), [promote-image.sh](scripts/promote-image.sh) and [copy-image.sh](scripts/copy-image.sh) to `scripts/`. Other CI systems call the same scripts.
   **GitHub:** also copy [release-gate.sh](scripts/release-gate.sh) and [unpack-build.sh](scripts/unpack-build.sh) to `scripts/`, [release-gate.yml](assets/release-gate.yml) and [build-image.yml](assets/build-image.yml) to `.github/workflows/`, and [release-gate.json](assets/release-gate.json) to `.github/`. Set one entry per image under `services` (`context`, `dockerfile`, `platforms`, `target`; a migration image is a second entry with `"target": "migrate"`).
5. **Approval stop** before the first push to a registry (creates a public or billable package) and before every production promotion. Show registry, service and digest. `promote-image.sh` refuses production without `PROMOTE_APPROVED=<digest>`.
6. Hand the digest to the deployment skill.

### Brownfield Path

```bash
git ls-files | grep -iE 'dockerfile|\.dockerignore|compose'
grep -rnE 'docker (build|push)|build-push-action|:latest' .github scripts infra k8s 2>/dev/null
bash <skill-dir>/scripts/smoke-image.sh <current-image> <port>
```

Report each FAIL and each place that builds its own image. Fix the Dockerfile first, then replace per-target builds with the digest one target at a time, keeping the old job until the new one has deployed once.

### Day to day

- Changing code: nothing here changes; the image is built once CI passed.
- Updating a base image: change tag and digest in one commit and run the smoke script.
- Rolling back: deploy the previous digest from the manifest. Do not rebuild an old commit; dependencies may resolve differently.

## Owned Files & Environment Contract

`Dockerfile`, `.dockerignore`, `cmd/healthcheck/main.go` (Go), `scripts/{build-image,promote-image,copy-image,release-gate,unpack-build}.sh`, `.github/workflows/{build-image,release-gate}.yml`, `.github/release-gate.json`. Variables: `IMAGE_REGISTRY`, `IMAGE_DIGEST`.

## Verification & Smoke Tests

```bash
docker buildx build --load -t service:local .
node --test <skill-dir>/assets/release-gate.test.mjs
bash <skill-dir>/scripts/smoke-image.sh service:local 3001 --env-file .env.test   # last arguments go to docker run
```

The smoke script fails on a root user, missing health check, secret-looking variables, a read-only start that does not become healthy, health paths that are not 200, and a process that ignores SIGTERM. Services with required dependencies need `--network` and test values for the readiness check to pass.

## Common Failure Modes & Rollback

- **Exit 137 on stop**: the process is not PID 1 (started through `npm run` or a shell without `exec`).
- **Gate refuses**: the message names the rule. Fix the setting; never remove the rule or the call.
- **Digest differs per environment**: something rebuilt. Search for a second build job.
- **`exec format error`**: image built for another architecture; pass `platforms` to `build-image.sh`.
- **Private packages at build time**: use `RUN --mount=type=secret`, never `ARG` or `ENV`.
- **Rollback**: redeploy the previous digest; revert `Dockerfile`, `.dockerignore` and the listed scripts only. Pushed images stay; deleting them needs approval.
