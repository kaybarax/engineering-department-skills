---
name: flutter-mobile-bootstrap
description: "Use when creating or fixing a Flutter app: development, staging and production flavors, dart-define config, secure token storage, Dio auth refresh, GoRouter guards, theming from design tokens, widget tests."
license: Apache-2.0
metadata:
  department: mobile-frontends
  requires: agent-working-agreement engineering-contract software-engineering-architecture-patterns identity-provider-auth-contract
  last-verified: "2026-11-29"
---

# Flutter Mobile Application Bootstrap

## Purpose & When to Use
Create or improve a Flutter app for iOS and Android that uses the same gateway contracts and design tokens as the rest of the product.

## Architecture & Design Pattern Mandate

Before designing or changing code, consult [software-engineering-architecture-patterns](../software-engineering-architecture-patterns/SKILL.md) (architectures, design patterns) and [software-engineering-principles](../software-engineering-principles/SKILL.md), and look for existing code to reuse first.

**Usually fits here:**

- **Feature-based with layered dependencies**: `features/<domain>/{data,domain,presentation}`, `core/` for infrastructure; domain models know nothing of transport. Trade-off: more files for tiny features; a small feature may skip the domain layer.
- **Repository**: network and local storage both exist, so storage really varies.
- **Dependency Injection** (Riverpod or the existing choice); **MVVM** / **State** with sealed UI states (illegal states unrepresentable).
- **Chain of Responsibility**: the auth interceptor on the gateway's client only; **Adapter** for token storage.

**Usually wrong here:** a second state-management library beside the existing one; clean architecture layers for a screen without rules; a Singleton `Dio` shared with other hosts (leaks the token).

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
- **Standalone** (default) or **monorepo** `apps/mobile-flutter`. **Greenfield** scaffolds; **Brownfield** keeps the existing state management and adds pieces.

## Handoff Contract
- **Consumes**: the Dart package from `design-tokens-pipeline` (`flutter/`), gateway contract, `identity-provider-auth-contract`.
- **Produces**: app, validated configuration, secure token store, refreshing HTTP client, themed app, accessibility tests.
- **Next Recommended Skills**: `accessibility-testing`, `maestro-mobile-e2e`, `internationalization`, `mobile-release-signing`, `github-actions-ci-cd`.

## Prerequisites & Latest-Version Check
- `flutter --version` and `flutter doctor -v` must work. Pin the version (`toolchain-version-pinning`).
- `flutter pub add <package>` picks compatible versions; check with `flutter pub outdated`. The Dart files here were analyzed and tested on 2026-11-29 with Flutter 3.44.

## Inputs to Confirm

Take the stated default or infer it from the project, state the assumption and continue; ask only when no safe default exists; approvals named below still hold.

1. State management, routing, REST or GraphQL: existing choice first.
2. App name, bundle identifier, application id. **Permanent once published: get a yes.**
3. Flavors (`development`, `staging`, `production`) and the API origin of each.

## Step-by-Step Procedure

### Greenfield Path
1. `flutter create --org <reverse.domain> --platforms=ios,android <name>`; `flutter pub add dio flutter_secure_storage flutter_appauth go_router flutter_riverpod`.
2. **Copy** [assets/lib](assets/lib) and [assets/test](assets/test); replace the package name `demo` in test imports.
3. **Configuration**: copy [config/example.json](assets/config/example.json) to `config/development.json`, `config/staging.json` and `config/production.json`. Commit them only if they hold no secret: every `--dart-define` value can be read from the app. `AppConfig.fromEnvironment()` in `main()` rejects missing values and plain HTTP for staging and production. `APP_ENV` uses the contract names; the `development` flavor uses `local`.
4. **Flavors**: Android from [flavors.gradle.kts](assets/android/flavors.gradle.kts); iOS needs one scheme and one set of build configurations per flavor (Debug/Release/Profile-`<flavor>`), each with its own bundle identifier. From then on every run and build needs `--flavor`.
5. **Tokens**: in a monorepo `flutter pub add 'design_tokens:{path: ../../packages/design-tokens/flutter}'`; otherwise a Git dependency with `path: flutter` and `ref: <tag>`. Never copy the Dart file by hand.
6. **Theme**: `lightTheme()`, `darkTheme()`, `ThemeMode.system` by default; semantic colors through `AppColors`.
7. **Sign-in**: `Oidc` (`flutter_appauth`) uses the system browser with PKCE at the identity provider and refreshes there; register a public native client with this exact redirect URI and refresh-token rotation ("Native apps" in `references/browser-login.md` of `identity-provider-auth-contract`). Follow the plugin's README for the Android `appAuthRedirectScheme` placeholder and the iOS URL scheme. The `/api/v1/auth` cookie endpoints are for browsers, except `GET /auth/me`.
8. **Network**: one `Dio` with `AuthInterceptor(refresh: oidc.refresh, ...)`, timeouts set, errors mapped with `ApiException.fromDio`. Attach auth only to the gateway's client, never to a client used for other hosts.
9. **Routing**: GoRouter `redirect` plus `refreshListenable`. This is navigation; the gateway enforces access. Treat deep-link parameters as untrusted.
10. **Accessibility**: `theme_a11y_test.dart` checks tap targets, labels and contrast in both themes and at 200 % text. Replace its sample screen with your real screens. Use `Semantics` where a widget has no text; keep text scaling on.
11. Add `scripts/verify.d/50-flutter.sh`: format check, analyze, test.

### Brownfield Path
1. **Discover (read-only)**:
   ```bash
   flutter --version; flutter pub outdated; flutter analyze
   grep -nE "productFlavors|flavorDimensions|signingConfig" android/app/build.gradle*; ls ios/Runner.xcodeproj/xcshareddata/xcschemes
   grep -rnE "Color\(0x|Colors\." lib | wc -l; grep -rnE "SharedPreferences.*[tT]oken|textScaler|badCertificateCallback" lib | head
   ```
2. **Baseline**: `flutter analyze`, `flutter test`, one build per flavor; keep counts.
3. **Increment**: token theme extension beside the current theme, then screens one by one. Move tokens from shared preferences to secure storage with a one-time migration that keeps users signed in. Introducing flavors changes every build command and CI job: show the list and the reason, and update them in the same change.
4. `badCertificateCallback` that returns true is a security finding: report it at once.
5. **Every day**: new screen = widget test plus an entry in the accessibility test; new plugin = `flutter build` on both platforms.

## Owned Files & Environment Contract
- **Owns**: `lib/**`, `test/**`, `config/**`, `pubspec.yaml`, `analysis_options.yaml`, flavor blocks in `android/` and `ios/`, `scripts/verify.d/50-flutter.sh`. Signing belongs to `mobile-release-signing`.
- **Environment** (`--dart-define-from-file`): `APP_ENV`, `API_BASE_URL` (origin; local default `http://localhost:4000`).

## Verification & Smoke Tests
```bash
dart format --output=none --set-exit-if-changed lib test
flutter analyze && flutter test
flutter build apk --debug --flavor development --dart-define-from-file=config/development.json
flutter build ios --debug --no-codesign --flavor development --dart-define-from-file=config/development.json   # macOS only
```
Before flavors exist, drop `--flavor`. Prove the accessibility test once by removing a tooltip. Say which builds were run; analysis alone does not prove that a native build works.

## Common Failure Modes & Rollback
- **Build produces no APK, or "no scheme" on iOS**: flavors exist but `--flavor` is missing, or the iOS scheme is not shared.
- **Emulator cannot reach localhost**: `adb reverse tcp:4000 tcp:4000`, or `10.0.2.2` in a local, uncommitted config. Android blocks plain HTTP by default: allow it only in the debug manifest.
- **`StateError: APP_ENV`**: the config file was not passed to this command.
- **Stale tokens**: bump the Git `ref` or rerun the token build; `tokens:check` guards the source.
- **Rollback**: revert the owned paths with `pubspec.yaml` and `pubspec.lock` together. A released build is replaced by a higher build number, never downgraded.
