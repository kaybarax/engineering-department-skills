---
name: eas-mobile-deployment
description: >-
  Configure Expo Application Services (EAS) Build, Submit, and Update (OTA)
  profiles for development, preview, and production mobile releases with CI/CD
  automation, store credential management, runtime versioning, and rollback.
---

# EAS Mobile Deployment

## Purpose & When to Use

Use this skill when setting up or hardening iOS and Android build, store submission, and Over-The-Air (OTA) update pipelines for React Native / Expo apps using Expo Application Services (EAS). Standardizes `eas.json` profiles (`development`, `preview`, `production`), GitHub Actions automation, runtime version policies, and safe rollback procedures.

## Architecture & Design Pattern Mandate

MANDATORY: Consult [software-engineering-architecture-patterns](../software-engineering-architecture-patterns/SKILL.md) before authoring configs or workflows, and explicitly report to the user **which architecture and design patterns you are applying and why**.

- **Recommended Default Architecture**: **Multi-Channel Mobile Release Pipeline (Native Build + OTA Update Tracks)** — separate native binary builds (`eas build`) from JavaScript/asset OTA updates (`eas update`) using matching channels (`development`, `preview`, `production`) and strict `runtimeVersion` compatibility gates.
- **Recommended Design Patterns**:
  - **Environment Profile Matrix**: Map GitHub Environments (`dev` → `development`, `staging` → `preview`, `production` → `production`) to isolated bundle IDs/app variants so all three builds can be installed side-by-side on one device.
  - **Fingerprint / App-Version Runtime Policy**: Prevent broken OTA updates from loading onto incompatible native binaries via `runtimeVersion: { policy: "appVersion" }` or `"fingerprint"`.
  - **Serialized Release Gate**: Use GitHub Environment approvals + `concurrency` locks to avoid overlapping store submissions or channel overwrites.
  - **Zero-Secret-in-Repo Credentials**: Manage iOS provisioning/distribution certs and Android keystores in EAS Credentials (or encrypted CI secrets) rather than committing `.p12`/`.jks` files to Git.

## Topology & Execution Mode

- **Topology**:
  - **`standalone` (Default)**: Expo app at repository root (`eas.json`, `app.config.ts`, `.github/workflows/deploy-mobile-eas.yml`).
  - **`monorepo` (Optional)**: Expo app under `apps/<mobile-app>` with path-filtered CI triggers (`apps/<mobile-app>/**`, `packages/ui-mobile/**`, `packages/services/**`) and `working-directory: apps/<mobile-app>`.
- **Execution Mode**:
  - **`greenfield`**: Author `eas.json` (build + submit profiles), dynamic `app.config.ts` (variant bundle IDs + `runtimeVersion`), `.github/workflows/deploy-mobile-eas.yml`, and OTA update/rollback workflow.
  - **`brownfield`**: Run a read-only audit of existing `app.json`/`app.config.*`, `eas.json`, and CI workflows. Report hardcoded API URLs, missing `runtimeVersion`, missing `autoIncrement`, or committed signing keys; migrate additively without disrupting live store tracks.

## Handoff Contract

- **Consumes**: Expo project slug/ID, iOS Bundle Identifier & Android Application ID (per variant), `EXPO_TOKEN` (GitHub secret), Apple App Store Connect / Google Play service account metadata, and API base URLs per environment.
- **Produces**: `eas.json`, `app.config.ts` release/channel config, `.github/workflows/deploy-mobile-eas.yml`, deployment metadata artifact (`deployment-metadata/mobile.json`), and OTA rollback commands.
- **Next Recommended Skills**: `react-native-expo-bootstrap`, `github-iac-governance`, `sentry-error-monitoring`, `ci-cd-github-actions`.

## Prerequisites & Latest-Version Check

Before scaffolding, **verify the latest stable versions on the web** (Expo Docs / npm):
- `eas-cli` latest stable version and CLI flags (`eas build`, `eas submit`, `eas update`, `eas update:republish`)
- `expo-updates` compatible with the project's Expo SDK version
- Current Apple Xcode / iOS SDK and Android `compileSdkVersion` / `targetSdkVersion` store requirements

## Inputs to Confirm

1. Topology: `standalone` (repo root) or `monorepo` (`apps/<mobile-app>`)?
2. Target platforms: `all` (iOS + Android), `ios`, or `android`?
3. Distribution targets: Internal distribution (ad-hoc/APK) for `preview`, and App Store / Google Play tracks for `production`?
4. Enable `eas update` (OTA JS updates) on `preview` and `production` channels?

## Step-by-Step Procedure

### Greenfield Path

1. **Configure dynamic `app.config.ts`**:
   - Vary `name`, `ios.bundleIdentifier`, and `android.package` based on `APP_VARIANT` (`development` → `.dev`, `preview` → `.preview`, `production` → base ID).
   - Set `runtimeVersion: { policy: "appVersion" }` (or `"fingerprint"` for Expo SDK 51+) and `updates.url` pointing to `https://u.expo.dev/<projectId>`.
   - Pass public runtime config (`EXPO_PUBLIC_API_URL`, `EXPO_PUBLIC_ENV`) via environment variables.
2. **Author `eas.json`**:
   - Set `cli.version` and `cli.appVersionSource: "remote"` so EAS manages `autoIncrement` cleanly.
   - Define `build` profiles:
     - `development`: `developmentClient: true`, `distribution: "internal"`, `channel: "development"`.
     - `preview`: `distribution: "internal"`, `channel: "preview"`, `android.buildType: "apk"` (for easy QA sideloading).
     - `production`: `autoIncrement: true`, `channel: "production"`, `android.buildType: "app-bundle"`.
   - Define `submit.production` with `ios` (`ascAppId`, `appleTeamId`) and `android` (`serviceAccountKeyPath` injected at CI runtime from secret, `track: "internal"` or `"production"`).
3. **Author `.github/workflows/deploy-mobile-eas.yml`**:
   - **Triggers**: `push` to `main` (with path filters in monorepo) + `workflow_dispatch` (`environment`: `dev` | `staging` | `production`, `release_tag`, `skip_tests`).
   - **Environment & Concurrency**: Bind job to `environment: ${{ inputs.environment || 'production' }}` and `concurrency: { group: deploy-mobile-<env>, cancel-in-progress: false }`.
   - **Pre-deploy validation**: Run `typecheck`, `lint`, and unit tests (`jest` / `vitest`).
   - **Profile mapping**: `dev` → `development`, `staging` → `preview`, `production` → `production`.
   - **Trigger EAS Build**:
     ```bash
     pnpm dlx eas-cli build --platform all --profile "$EAS_PROFILE" --non-interactive --no-wait
     ```
   - **Metadata artifact**: Write `deployment-metadata/mobile.json` (`service`, `environment`, `eas_profile`, `git_sha`, `release_tag`) and upload via `actions/upload-artifact`.
4. **Configure OTA updates (`eas update`)**:
   - Add an optional `eas update --branch <env> --message "<sha>"` workflow/step for JS-only hotfixes that do not change native dependencies.

### Brownfield Path

1. **Read-only audit**: Inspect `app.json`/`app.config.*`, `eas.json`, installed `expo`/`expo-updates` versions, and existing CI files.
2. **Conflict report**: Flag committed signing credentials, missing `runtimeVersion`, mismatched channel/branch names, or hardcoded production URLs.
3. **Incremental integration**:
   - Add `eas.json` profiles and CI workflow targeting `preview` first; validate an internal build before enabling `production` builds or store submissions.

## Owned Files & Environment Contract

- **Owned Files**: `eas.json`, `app.config.ts` (release/updates/variant config), `.github/workflows/deploy-mobile-eas.yml`, `.env.example`.
- **Environment Contract**:
  ```dotenv
  EXPO_TOKEN=expo_robot_access_token     # GitHub Secret only
  APP_VARIANT=development                # development | preview | production
  EXPO_PUBLIC_API_URL=https://api.example.com
  ```

## Verification & Smoke Tests

```bash
# Verify EAS authentication and resolved config
pnpm dlx eas-cli whoami
pnpm dlx eas-cli config --platform all --profile preview

# Run pre-build validation
pnpm typecheck && pnpm test

# Verify dry-run/local config evaluation
npx expo config --type public
```

## Common Failure Modes & Rollback

- **`EXPO_TOKEN` authentication failure in CI**: Ensure a Robot Access Token is created in Expo Dashboard and stored as `EXPO_TOKEN` in the target GitHub Environment.
- **OTA update not received by devices**: Verify `channel` in `eas.json` matches the EAS Update branch mapping and `runtimeVersion` matches the installed binary.
- **Monorepo workspace dependency resolution fails on EAS servers**: Ensure `pnpm-lock.yaml` is up to date and `package.json` / `metro.config.js` resolves workspace roots cleanly.
- **Rollback**:
  - **OTA Update**: Republish the prior known-good update group via `pnpm dlx eas-cli update:republish --group <previous-group-id>` or `eas update:rollback`.
  - **Native Binary**: Halt staged rollout in App Store Connect / Google Play Console and promote the prior verified build artifact.
