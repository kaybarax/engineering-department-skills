---
name: eas-mobile-deployment
description: "Use when building, submitting or over-the-air updating an Expo or React Native app with EAS: eas.json profiles, TestFlight or Play internal track, EAS Update channels, staged rollout, or undoing a bad mobile update."
license: Apache-2.0
metadata:
  department: infrastructure-deployment
  requires: agent-working-agreement engineering-contract software-engineering-architecture-patterns deployable-service-contract
  last-verified: "2026-11-29"
---

# EAS Mobile Deployment

## Purpose & When to Use

Expo apps built and delivered with EAS. Signing keys and store accounts belong to `mobile-release-signing`. Flutter apps do not use EAS.

## Architecture & Design Pattern Mandate

Consult [software-engineering-architecture-patterns](../software-engineering-architecture-patterns/SKILL.md) and [software-engineering-principles](../software-engineering-principles/SKILL.md) before designing or changing anything, and reuse existing code, modules or configuration before writing new: first existing build profiles, channels and credentials.

**Usually fits here:**

- **Single source of truth, one name per environment**: build profile, update channel, EAS environment and GitHub environment are all `preview` or `production`. The workflow checks this, so an update cannot go to a channel no binary listens to.
- **Two release paths**: native binary (slow, store review) and JavaScript update (fast, same runtime only).
- **Fingerprint runtime version**: an update reaches only binaries with identical native code. Trade-off against `appVersion`: more builds, far fewer incompatible updates.
- **Canary rollout** by percentage for a risky production update.

**Usually wrong here:**

- An over-the-air update for native changes (it cannot reach or it breaks old binaries); a hand-bumped runtime version where the fingerprint works (people forget).

**Explain as you go:** state the choice and reason at the size `software-engineering-architecture-patterns` gives (a rejected alternative from Significant up), in the reply or where the work is recorded, then continue. No approval stop for a design choice; working rule 3 still requires a yes first for: first build, production updates, submissions and rollbacks.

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

- **`standalone` (default)**: `eas.json` and `app.config.ts` at the root.
- **`monorepo`**: set the variable `APP_DIR=apps/<mobile-app>`; the lockfile stays at the repository root.
- **`greenfield`**: follow the Greenfield Path. **`brownfield`**: audit first, keep what works, change one thing at a time.

## Handoff Contract

- **Consumes**: a green `ci` run, the Expo project ID, store records, signing credentials held by EAS.
- **Produces**: `eas.json`, `app.config.ts` changes, `.github/workflows/deploy-eas.yml`.
- **Next Recommended Skills**: `mobile-release-signing`, `react-native-expo-bootstrap`, `error-monitoring`.

## Prerequisites & Latest-Version Check

Action SHAs and CLI versions in the asset were looked up on 2026-11-29. Re-check before use: `git ls-remote --tags https://github.com/<owner>/<action>` (use the `^{}` commit of an annotated tag) and `npm view <package> version`. Checked: eas-cli 27.11.0 `--help`, its `eas.json` parser, Expo runtime-version docs. `eas update` needs `--environment` from Expo SDK 55. Check the current store SDK requirements.

## Inputs to Confirm

Take the stated default or infer from the project, state the assumption and continue; ask only when no safe default exists or working rule 3 applies. Accounts, targets, recipients and spending have no safe default: ask.

1. Identifiers for the three variants. Store identifiers are permanent.
2. Platforms, and internal or public track.
3. May JavaScript updates go to production, and who approves them?
4. EAS plan and build-minute cost.

## Step-by-Step Procedure

### Greenfield Path

1. **App config.** Merge [app.config.ts](assets/app.config.ts) into the existing config.
2. **Profiles.** Copy [eas.json](assets/eas.json). Set `node` to the project version. Android submits to the `internal` track as a draft; changing that is a separate decision.
3. **Credentials.** A person runs `eas credentials` and stores the App Store Connect key and Play service account in EAS. No `.p8`, `.p12`, `.jks` or service-account JSON in the repository or in CI.
4. **Variables.** Create EAS environment variables for `preview` and `production`. `EXPO_PUBLIC_*` values are readable in the app; none may be secret.
5. **Workflow.** Copy [deploy-eas.yml](assets/deploy-eas.yml). It is manual only, waits for the build result, and checks status and commit of each build.
6. **GitHub settings (stop for a yes; a person with admin rights makes them).** Create environments `preview` and `production`. Both: deployment branches set to "selected branches" with only the default branch. `production` also: required reviewers and "prevent self-review". Store the values below per environment. GitHub creates a missing environment silently and without protection, so the shared gate refuses to run without these rules. Required reviewers need a public repository or GitHub Enterprise; on another plan stop and tell the user. Do not remove the check. `release-gate.yml` is shared: copy it from `deployable-service-contract` once, with `scripts/release-gate.sh` and `.github/release-gate.json`. Not verified on GitHub: the workflows were linted and the gate was tested against a stubbed API only; prove it on the first run (Verification).
   Secret: `EXPO_TOKEN`, a robot-user token per environment. Variable: `APP_DIR` if needed.
7. **Stop for a yes** before each: the first build (quota), each production update (reaches users in minutes), each submission (public or testers).
8. Record target, environments and evidence in `engineering-manifest.json` with the `engineering-contract` script.

### Brownfield Path

```bash
ls eas.json app.json app.config.* 2>/dev/null; jq '.build | map_values(.channel)' eas.json
grep -nE 'runtimeVersion|channel|updates' app.json app.config.* ; grep -nE '"(expo|expo-updates)"' package.json
git ls-files | grep -E '\.(p8|p12|jks|keystore|mobileprovision)$|service-account.*\.json' && echo "FAIL signing material in Git"
grep -rnE 'eas (build|update|submit)|no-wait' .github/workflows
```
Committed signing material: stop, report, recommend rotation. Never change an existing bundle identifier, package name or `runtimeVersion` policy without a yes: a new policy cuts installed binaries off from updates until they are rebuilt. Start with a preview build.

### Day-to-day

JavaScript-only change: `update`. Anything native, or any dependency with native code: `build`. Check with `eas fingerprint:compare --build-id <installed-build>`. For a risky production update, publish by hand with `--rollout-percentage` after a yes and watch the crash rate.

## Owned Files & Environment Contract

`eas.json`, `app.config.ts` (variant, runtime and update keys), `.github/workflows/deploy-eas.yml`.

`EXPO_TOKEN` (environment secret), `APP_VARIANT` (set by the profile), `EXPO_PUBLIC_API_BASE_URL` (EAS environment variable, per `engineering-contract`).

## Verification & Smoke Tests

```bash
APP_VARIANT=preview npx expo config --type public --json | jq -e '.ios.bundleIdentifier | endswith(".preview")'
if out=$(APP_VARIANT=wrong npx expo config --type public 2>&1); then echo "FAIL: accepted"; exit 1; fi; grep -q APP_VARIANT <<<"$out"   # refused for the right reason
jq -e 'all(.build | to_entries[] | select(.key | IN("development","preview","production")); .key == .value.channel)' eas.json
```
```bash
actionlint .github/workflows/deploy-eas.yml                # exit 0
gh workflow run deploy-eas.yml --ref <default-branch> -f environment=preview \
  -f commit=$(git rev-parse HEAD) -f action=build -f platform=android   # stop for a yes first
gh run watch --exit-status "$(gh run list --workflow deploy-eas.yml --limit 1 --json databaseId --jq '.[0].databaseId')"
```

Prove the gate can fail before trusting it: dispatch with a commit that has no green CI run, and with `environment=production` while `production` has no reviewers. Both runs must stop in the `gate` job (locally: `node --test <deployable-service-contract>/assets/release-gate.test.mjs`). Install the preview build on a device, publish an update, and confirm it loads.

## Common Failure Modes & Rollback

- **Update published, devices do not get it**: different runtime version, or the channel is not linked to the branch (`eas channel:view preview`).
- **`--environment` required**: SDK 55 or newer.
- **Build uses another commit**: the workflow fails on a `gitCommitHash` mismatch; check `requireCommit`.
- **Submit fails**: store credentials not stored in EAS, or the app record does not exist. The first Play release must be uploaded by hand.

**Rollback** (production, stop for a yes): latest bad update: `eas update:rollback <group-id>` republishes the one before it, or the embedded bundle if there is none. Older good update: `eas update:republish --group <group-id> --destination-channel production`. Embedded bundle: `eas update:roll-back-to-embedded --channel production --runtime-version <v>`. A released binary cannot be recalled: halt the phased release in the store and ship a new build. Files: `eas.json`, `app.config.ts` keys listed above, `.github/workflows/deploy-eas.yml`.
