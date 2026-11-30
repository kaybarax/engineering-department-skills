---
name: maestro-mobile-e2e
description: "Use when a mobile app needs end-to-end UI tests with Maestro on a simulator or emulator: YAML flows for Expo, React Native or Flutter, sign-in flows, CI device runs, JUnit reports, or flaky flows."
license: Apache-2.0
metadata:
  department: qa-testing-cicd
  requires: agent-working-agreement engineering-contract software-engineering-architecture-patterns vitest-jest-unit-integration-testing
  last-verified: "2026-11-29"
---

# Maestro Mobile End-to-End Testing

## Purpose & When to Use

Test the few journeys a user cannot do without (start, sign in, main task) on a real build of a mobile app, with a gate that can fail. Choose first:

1. An existing Detox, Appium or Patrol suite: keep it.
2. A new suite for Expo, React Native or Flutter on emulators and simulators: this skill.
3. Tests must run on a physical iPhone or iPad: not Maestro. Say so and stop.
4. Flutter widget behaviour: `integration_test` (`flutter-mobile-bootstrap`). Logic: unit tests. Web apps: `playwright-web-e2e`. Unstable tests: `flaky-test-management`.

## Architecture & Design Pattern Mandate

Before designing or changing code, consult [software-engineering-architecture-patterns](../software-engineering-architecture-patterns/SKILL.md) (architectures, design patterns) and [software-engineering-principles](../software-engineering-principles/SKILL.md), and look for existing code to reuse first.

**Usually fits here:**

- **Black-box flows against stable identifiers** (low coupling). The app exposes `testID` or semantics identifiers and knows nothing about Maestro. Another tool can replace the flows and one script; the app does not change.
- **Plug-in gate.** One `verify.d` script and one JUnit report, judged by the same `check-tests.mjs` as every other suite. CI settings do not name the flows.
- **Fail fast, static check always, device run on request.** An emulator must not be needed for every local check. Trade-off: the device run has its own workflow, and a release needs it.
- **Composition**: subflows for shared steps.

**Usually wrong here:** a second tool beside a working Detox, Appium or Patrol suite; logic tests as flows (test pyramid); test hooks inside production code.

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

- **Standalone (default):** `.maestro/` at the root. **Monorepo:** `.maestro/` in each app folder, for example `apps/mobile/.maestro/`; the gate finds them. `quality-baseline.json` and `reports/` are in the same folder.
- **Greenfield:** full path below. **Brownfield:** record what exists, static rules in report mode, `config.yaml`, then the gate.

## Handoff Contract

- **Consumes:** an installable build (`react-native-expo-bootstrap`, `flutter-mobile-bootstrap`), a test API and test user, `scripts/check-tests.mjs` from `vitest-jest-unit-integration-testing`.
- **Produces:** `.maestro/**`, `scripts/{check-flows.mjs,check-flows.test.mjs,prepare-emulator.sh}`, `scripts/verify.d/78-mobile-e2e.sh`, `reports/mobile-e2e.xml`, optional `.github/workflows/mobile-e2e.yml`.
- **Next Recommended Skills:** `github-actions-ci-cd`, `accessibility-testing`, `mobile-release-signing`, `flaky-test-management`.

## Prerequisites & Latest-Version Check

- Java 17+ with `JAVA_HOME` set; Node 22+ for the gate scripts (also in a Flutter project); Android SDK with an emulator image, or Xcode with a simulator.
- Look the CLI version up on the [release page](https://github.com/mobile-dev-inc/Maestro/releases). Release tags are `cli-<version>`; each release has `maestro.zip` and `checksums_sha256.txt`. Checked 2026-11-29: latest 2.13.0; **everything here was run with 2.11.0**. `check-syntax` changed in 2.13.0 (several files, exit 2 for a missing file, referenced files must exist); the gate calls it with one file and needs only its exit code.
- Download the zip of one version and compare it with the checksum, or use the Homebrew tap `mobile-dev-inc/tap`. The vendor's install script takes `MAESTRO_VERSION=<verify: latest stable Maestro CLI>`; running a downloaded script needs a yes.
- The gate turns analytics, the AI notice and the update check off. In your own shell: `export MAESTRO_CLI_NO_ANALYTICS=true MAESTRO_CLI_ANALYSIS_NOTIFICATION_DISABLED=true MAESTRO_DISABLE_UPDATE_CHECK=true`.

What was run on which platform, build commands and the browser sign-in notes: [platforms.md](references/platforms.md).

## Inputs to Confirm

Take the stated default or infer it from the project, state the assumption and continue; ask only when no safe default exists.

1. The journeys, from the acceptance criteria.
2. Platforms. Device and build: which emulator or simulator is yours to use. Never take a device that somebody else started.
3. Which API the test build calls: local or test. **Never production.**
4. Sign-in method and the dedicated test user. Never a real person's account.

## Step-by-Step Procedure

### Greenfield Path

1. **Build** an installable app that needs no Metro server: [platforms.md](references/platforms.md). A debug React Native build waits for Metro and shows a red screen.
2. **Identifiers.** React Native: `testID="sign-in-button"`. Flutter: `Semantics(identifier: 'sign-in-button', child: ...)`; a `Key` is not visible to Maestro. Use text only for words the user must see.
3. **Flows.** Copy [config.yaml](assets/maestro/config.yaml), [smoke.yaml](assets/maestro/smoke.yaml) and [sign-in.yaml](assets/maestro/sign-in.yaml) to `.maestro/`. Replace `appId` (the gate refuses `com.example.app`), identifiers and text. Helpers for `runFlow` go to `.maestro/subflows/`; every other file is a flow and must run.
4. **Write a journey test-first:** the flow fails on the current build for the expected reason, then passes. Start with `launchApp` and `clearState: true`, wait with `extendedWaitUntil` for something that appears, end with `assertVisible`, `assertTrue` or `assertScreenshot`, neither optional nor inside a condition. `assertNotVisible` alone also passes on an empty screen. Differences between platforms go into `runFlow` with `when: platform`.
5. **Gate.** Copy [scripts/](scripts/) to `scripts/` and [78-mobile-e2e.sh](assets/verify.d/78-mobile-e2e.sh) to `scripts/verify.d/`; `scripts/verify.sh` (`engineering-contract`) and `check-tests.mjs` (`vitest-jest-unit-integration-testing`) if missing. Append `reports/` and `.maestro-output/` to `.gitignore`.
6. **Test user.** Put `E2E_TEST_USER_EMAIL` and `E2E_TEST_USER_PASSWORD` in the environment. The script passes them as `MAESTRO_*` variables, which Maestro reads itself; `-e` would show the password in the process list. Maestro writes all these values and all typed text to `.maestro-output/`: never commit or upload it.
7. **First device run**, then the baseline: run the third command of Verification (it ends with `no baseline for this suite`), then `node scripts/check-tests.mjs --suite mobile-e2e --junit reports/mobile-e2e.xml --write` in the app's folder; commit `quality-baseline.json`.
8. **CI (optional).** Copy [mobile-e2e.yml](assets/mobile-e2e.yml). It runs on an Android emulator on a Linux runner with KVM. Set in the repository (ask first): variable `E2E_API_BASE_URL`, the HTTPS address of the test API, never production (the build fails when it is empty); secrets `E2E_TEST_USER_EMAIL` and `E2E_TEST_USER_PASSWORD`. `ci.yml` needs no change: without Maestro there the gate says `SKIPPED` for the syntax and device parts and still enforces the static rules. iOS needs a macOS runner: state the price and wait for a yes.

### Brownfield Path

1. **Discover (read-only):**
   ```bash
   git ls-files | grep -iE '\.maestro/|detox|appium|patrol|integration_test/' | head -50
   git grep -nE 'maestro (cloud|record)|MAESTRO_CLOUD_API_KEY|--analyze|type: maestro' -- . | head
   git grep -nE 'emulator-runner|avdmanager|simctl' -- .github | head
   git grep -cE 'testID=|Semantics\(' | head
   ```
2. **Existing Detox, Appium or Patrol suite:** keep it. Offer only `smoke.yaml` and the gate.
3. **Existing Maestro flows:** run them twice and record passes, failures and time. Then `node <skill>/scripts/check-flows.mjs .maestro` as a report; state the order of fixing and the reason, and continue.
   - **No `.maestro/config.yaml`:** copy [config.yaml](assets/maestro/config.yaml); the gate fails on flows without it. Its `**` also runs flows in sub-folders, which Maestro leaves out by default: list the flows that run for the first time, and run them before you commit it. An existing `config.yaml` or `config.yml` is not overwritten: show the diff, and rename `.yml`.
   - **YAML that the reader refuses** (anchors, tags, explicit keys): write it out in full. [Accepted YAML and limits](references/flow-rules.md).
   - Copy the gate when the list is empty. Keep names and folders, except that helpers move to `.maestro/subflows/`.
4. **Maestro 1.x to 2.x:** Java 17, GraalJS instead of Rhino in scripts, `url` instead of a URL in `appId`. One separate change, with approval; read the changelog of each version in between.
5. A project that uses Maestro Cloud keeps it only on the owner's decision; this skill never calls it.

### Everyday Work

- New screen or journey: identifier, flow, device run, then raise the baseline with `--write`.
- A flow fails: read `.maestro-output/` (screenshot and screen hierarchy), find out whether the app or the flow is wrong. Change an assertion only if the requirement changed, and say which.
- **Quarantine** (only with approval, through `flaky-test-management`): add the tag `quarantine` to the flow. The gate runs `--exclude-tags=quarantine`, prints the number of quarantined flows and fails when every flow is quarantined. The baseline needs its approved decrease. Run only those flows, in the app's folder, with the test user in the environment as in step 6:
  ```bash
  MAESTRO_CLI_NO_ANALYTICS=true MAESTRO_CLI_ANALYSIS_NOTIFICATION_DISABLED=true MAESTRO_DISABLE_UPDATE_CHECK=true \
  MAESTRO_E2E_TEST_USER_EMAIL="$E2E_TEST_USER_EMAIL" MAESTRO_E2E_TEST_USER_PASSWORD="$E2E_TEST_USER_PASSWORD" \
    maestro --device <id> test --include-tags=quarantine --debug-output .maestro-output --test-output-dir .maestro-output .maestro
  ```
  Without both output folders Maestro writes the password to `~/.maestro/tests/`.
- **Release:** a device run on the release candidate's code must pass. A `SKIPPED device run` line is not evidence.

### Approval Stops

Wait for a yes before: installing or upgrading Maestro or SDK packages, accepting SDK licences, a macOS runner or any paid run, Maestro Cloud, EAS jobs or AI commands (they upload the app or screens), adding the third-party action in `mobile-e2e.yml`, adding repository secrets, erasing a simulator or wiping an emulator you did not create, using a physical phone, removing a flow or lowering the baseline.

## Owned Files & Environment Contract

- **Owned:** `.maestro/**`, `scripts/check-flows.mjs`, `scripts/check-flows.test.mjs`, `scripts/prepare-emulator.sh`, `scripts/verify.d/78-mobile-e2e.sh`, `.github/workflows/mobile-e2e.yml`.
- **`.env.example` block:** `E2E_TEST_USER_EMAIL=`, `E2E_TEST_USER_PASSWORD=` (keep one entry if another skill added it), `MOBILE_E2E_DEVICE=` (adb serial or simulator UDID), `MOBILE_E2E_APP=` (path to the `.apk` or `.app`), `MOBILE_E2E_DIR=` (only with several apps). The build reads `API_BASE_URL` with its framework prefix. `APP_ENV` defaults to `test`; a device run refuses `production`.
- **CI only:** repository variable `E2E_API_BASE_URL`.
- **`check-flows.mjs` rules** ([accepted YAML and limits](references/flow-rules.md)): YAML it understands; `appId` present and replaced; one positive assertion that always runs; no `assertTrue` of a constant and no `assertVisible` that matches anything; no literal password or token; no wait above 30 s (`--max-wait`), written as a plain number, and no busy wait; no hosted AI command; unique flow names; after a device run every flow that is not quarantined is in the report; not every flow is quarantined.

## Verification & Smoke Tests

```bash
node --test scripts/check-flows.test.mjs                    # the rules reject every bad fixture
bash scripts/verify.d/78-mobile-e2e.sh                      # no device: OK ..., SKIPPED device run; exit 0
MOBILE_E2E_DEVICE=<id> MOBILE_E2E_APP=<apk or app> bash scripts/verify.d/78-mobile-e2e.sh   # ends with OK mobile-e2e and OK n flow(s)
node scripts/check-flows.mjs .maestro                       # exit 1 and names the flow after its assert command is removed
```

Break it on purpose: change the asserted text in `smoke.yaml`. The device run must exit 1 and print `FAIL mobile-e2e: failed: Smoke`. Undo it. The gate does not rely on Maestro's exit code alone: it also judges the report (exit codes seen: [platforms.md](references/platforms.md)).

Report which platforms and API levels were really run. A platform you did not run is "not verified".

**Not verified on a device** (the date in the header covers the rest; details: [platforms.md](references/platforms.md)):

- Maestro's own exit code for a failed flow and for a folder without flows: seen once, on an overloaded machine. The gate also judges the report.
- `--exclude-tags=quarantine`, `--include-tags=quarantine` and the quarantine command above.
- A device run against a baseline above the count.
- Android API 30 (booted, no flow run) and every level except 36; iOS versions other than 26.4.
- Maestro newer than 2.11.0; Expo SDK 58, plain React Native, Flutter; a physical Android phone; `mobile-e2e.yml` on a GitHub-hosted runner; a real Keycloak (a local page with its field ids was used); erasing a simulator between runs.

## Common Failure Modes & Rollback

- **Driver start timeout:** a slow machine; the gate sets `MAESTRO_DRIVER_STARTUP_TIMEOUT` to 120000 ms unless it is already set. Emulator in CI without KVM: far too slow; keep the KVM step.
- **App shows a red screen or never starts:** a debug build that waits for Metro.
- **Chrome asks to add an account, or the second sign-in never shows the form:** first-run screens, or the provider's session in the browser (`clearState` clears only the app). `bash scripts/prepare-emulator.sh emulator-5554` fixes both on an emulator. iOS: see [platforms.md](references/platforms.md).
- **Text selector breaks under another language:** use an identifier; start the simulator in one fixed language.
- **Permission dialog covers the app:** set `permissions` on `launchApp`, or tap it in an optional step; never make the assertion optional.
- **`INSTALL_FAILED_UPDATE_INCOMPATIBLE`:** another signature is installed; ask before removing that app.
- **`did not run`:** `flows` or tags in `config.yaml` leave a flow out.
- **Rollback:** revert only the owned paths from the restore point. A flaky flow is fixed or goes through `flaky-test-management` with approval; no `retry:` and no `optional: true` to get green.
