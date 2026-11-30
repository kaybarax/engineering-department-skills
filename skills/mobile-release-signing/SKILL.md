---
name: mobile-release-signing
description: "Use when signing or submitting a mobile app: Android upload key, keystore, Play App Signing, iOS certificates and provisioning profiles, TestFlight or Play upload, lost or expired signing keys, store requirements."
license: Apache-2.0
metadata:
  department: mobile-frontends
  requires: agent-working-agreement engineering-contract software-engineering-architecture-patterns
  last-verified: "2026-11-29"
---

# Mobile Release Signing & Store Submission

## Purpose & When to Use
Set up signing for an iOS or Android app, check a signed artifact before upload, prepare a store submission, or recover from a lost, leaked or expired key. For Expo cloud builds use it together with `eas-mobile-deployment`.

## Architecture & Design Pattern Mandate

Before designing or changing code, consult [software-engineering-architecture-patterns](../software-engineering-architecture-patterns/SKILL.md) (architectures, design patterns) and [software-engineering-principles](../software-engineering-principles/SKILL.md), and look for existing code to reuse first.

**Usually fits here:**

- **Separation of duties, least privilege**: people own accounts and keys; CI holds only what it needs to sign; the agent never sees key material. Trade-off: a person is needed for key steps.
- **Build once, promote** (immutable artifact): the artifact tested is the artifact submitted.
- **Fail closed**: checks refuse debug-signed or wrongly signed artifacts and committed key material.
- **Canary** by staged rollout, so a bad release can be halted.

**The agent must not** create, read, copy or print private keys, keystore passwords, `.p8`/`.p12` files or service-account JSON, sign in to Apple or Google, or accept their terms. It prepares commands, configuration and checks. A person runs the key steps.

**Usually wrong here:** keys in the repository or in build-time variables; rebuilding per track (untested artifact); two signing owners (EAS and CI) at once.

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

**The agent must not** create, read, copy or print private keys, keystore passwords, `.p8`/`.p12` files or service-account JSON, sign in to Apple or Google, or accept their terms. It prepares commands, configuration and checks. A person runs the key steps.

## Topology & Execution Mode
Any topology. **Greenfield**: new identifiers and keys. **Brownfield**: an app that is already in a store; its keys and identifiers must be kept.

## Handoff Contract
- **Consumes**: app from `react-native-expo-bootstrap` or `flutter-mobile-bootstrap`; identifiers; version policy.
- **Produces**: signing configuration without secrets, artifact checks, submission checklist.
- **Next Recommended Skills**: `eas-mobile-deployment`, `env-secrets-management`, `release-versioning-publishing`.

## Prerequisites & Latest-Version Check
Store rules change. Read the current pages before each submission: [Apple upcoming requirements](https://developer.apple.com/news/upcoming-requirements/), [Google target API level](https://developer.android.com/google/play/requirements/target-sdk). As read on 2026-11-29:
- **Apple**: uploads need Xcode 26 or later with the iOS 26 SDK, and must target iOS 13 or later.
- **Google Play**: new apps and updates target API 36; 16 KB page support is enforced for updates from 1 February 2027.

## Inputs to Confirm

Take the stated default or infer it from the project, state the assumption and continue; ask only when no safe default exists.

1. Is the app already published? Under which account, identifier and key?
2. Who owns the Apple and Google accounts, and who is the second person with access?
3. EAS-managed, CI-managed or local signing. Keep one.
4. Tracks, staged rollout percentage, version and build-number policy.

## Step-by-Step Procedure

### Greenfield Path
1. **Android**: enrol in Play App Signing (mandatory for new Play apps). Google keeps the app signing key; the team keeps an *upload key*, which can be reset if lost. The person runs, outside the repository and answering the prompts themselves:
   ```bash
   keytool -genkeypair -v -keystore upload.jks -alias upload -keyalg RSA -keysize 4096 -validity 10000
   keytool -list -v -keystore upload.jks -alias upload    # copy only the SHA-256 fingerprint
   ```
   They store the file and passwords in the team's secret manager plus one offline backup. The fingerprint is public and may be committed (`mobile/upload-cert.sha256`).
2. **Gradle**: use [signing.gradle.kts](assets/signing.gradle.kts). Flutter's template signs release builds with the **debug** key: replace that line. CI decodes the keystore to a temporary file outside the workspace and deletes it at the end.
3. **iOS**: a distribution certificate belongs to the whole team and only an account holder or admin can create it, so check for an existing one first. Prefer automatic or EAS-managed signing; in CI use an App Store Connect API key with the least role. If a certificate expires, published App Store apps keep working while membership is valid, but new uploads need a new one.
4. **Expo**: credentials are managed by EAS by default (`credentialsSource: "remote"`). With `"local"`, `credentials.json` and everything it points to stay out of Git.
5. **Ignore** (`repository-hygiene`): `*.jks`, `*.keystore`, `*.p8`, `*.p12`, `*.mobileprovision`, `keystore.properties`, `key.properties`, `credentials.json`, service-account JSON. Copy [check-no-signing-material.sh](scripts/check-no-signing-material.sh) to `scripts/` and call it from `scripts/verify.d/25-signing.sh`.
6. **Build** a release artifact in CI from a tagged, verified commit, then check it (Verification).
7. **Submission checklist**, filled with the user: privacy labels / data safety matching what the app and its SDKs really collect, privacy policy URL, account deletion, content or age rating, export compliance, permissions with purpose texts, screenshots, test account for reviewers (entered by a person), trader status where required.
8. **Upload**: internal track or TestFlight first. **Stop for a yes** naming app, version, build number and track. Production rollout is a separate yes; start staged.

### Brownfield Path
1. **Discover (read-only)**:
   ```bash
   bash scripts/check-no-signing-material.sh; bash scripts/check-no-signing-material.sh --history
   grep -rnE "signingConfig|applicationId|versionCode" android/app/build.gradle* ; grep -rnE "PRODUCT_BUNDLE_IDENTIFIER|CODE_SIGN_STYLE|DEVELOPMENT_TEAM" ios --include=project.pbxproj | sort -u
   ```
2. Never generate a replacement key for a published app without knowing who holds the current one.
3. **Lost upload key**: the account owner requests a reset in Play Console with a new certificate; the app signing key is unaffected. **Lost app signing key without Play App Signing**: the app cannot be updated; tell the user plainly.
4. **Leaked key or certificate**: revoke or reset first, then clean up. Removing it from Git history is not enough and rewriting history needs its own yes.
5. **Every day**: raise the build number on each upload; check expiry dates of certificates, profiles and API keys monthly.

## Owned Files & Environment Contract
- **Owns**: signing blocks in `android/app/build.gradle*`, `scripts/check-no-signing-material.sh`, `scripts/check-android-bundle.sh`, `scripts/verify.d/25-signing.sh`, `mobile/upload-cert.sha256`.
- **Environment** (CI secrets only): `ANDROID_UPLOAD_KEYSTORE_FILE` (path), `ANDROID_UPLOAD_KEYSTORE_PASSWORD`, `ANDROID_UPLOAD_KEY_ALIAS`, `ANDROID_UPLOAD_KEY_PASSWORD`; App Store Connect key id, issuer id and key file.

## Verification & Smoke Tests
```bash
bash scripts/check-no-signing-material.sh
bash scripts/check-android-bundle.sh app-release.aab "$(cat mobile/upload-cert.sha256)"    # wrong, debug, missing or broken signature fails
zipalign -v -c -P 16 4 app-release.apk                                                      # 16 KB alignment, Build-Tools 35+
codesign --verify --deep --strict --verbose=2 Payload/<App>.app                             # macOS, from the unzipped .ipa
codesign -d --entitlements - Payload/<App>.app                                              # get-task-allow must be absent or false
```
Install the store-signed build from the internal track on a real device and update over the previous version.

## Common Failure Modes & Rollback
- **"Signed with the wrong key"** on upload: compare fingerprints; the upload key and app signing key are different on purpose.
- **Google or Apple sign-in works in debug only**: register the *app signing* certificate fingerprint from Play Console with the provider.
- **Build number already used**: stores never accept a repeated or lower one.
- **Rollback**: halt the staged rollout (ask first), then release the previous code with a higher build number. Uploaded builds, deleted keys and revoked certificates cannot be undone.
