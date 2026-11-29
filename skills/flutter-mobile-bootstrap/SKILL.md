---
name: flutter-mobile-bootstrap
description: >-
  Bootstrap or harden a Flutter mobile application sharing API Gateway GraphQL
  and REST contracts, consuming generated Style Dictionary Dart design tokens,
  with secure auth storage, GoRouter navigation, and iOS/Android flavor profiles.
---

# Flutter Mobile Application Bootstrap

## Purpose & When to Use
Use this skill to build a production cross-platform Flutter mobile app (iOS & Android) that shares the exact same API Gateway GraphQL/REST contracts and Style Dictionary design tokens (`design_tokens.dart`) as the rest of your engineering ecosystem.

## Architecture & Design Pattern Mandate
Consult [software-engineering-architecture-patterns](../software-engineering-architecture-patterns/SKILL.md) before authoring files, and explicitly state your architectural choices to the user:
- **Architecture**: **Feature-First Clean Architecture** — organize by domain (`lib/features/<domain>/{data,domain,presentation}/`) with shared infrastructure in `lib/core/` (`theme/`, `network/`, `auth/`, `router/`, `config/`). Domain models stay independent of HTTP/GraphQL transport DTOs.
- **Design Patterns**: **Repository & Adapter** (isolating Dio REST / GraphQL clients behind domain repositories), **Dependency Injection** (via Riverpod `Provider`s or `get_it` for testable mocking), **Interceptor / Chain of Responsibility** (auth token injection, single-flight 401 refresh, correlation-ID logging), and **Immutable State** (`freezed` / sealed classes for UI states).

## Topology & Execution Mode
- **Topology**: Defaults to **standalone** independent Flutter repo (own `pubspec.yaml`, iOS/Android flavor configs, CI workflow). Supports **monorepo** mode (`apps/mobile-flutter`) consuming generated Dart tokens from a sibling `design-tokens-pipeline` package/path when detected.
- **Execution Mode**:
  - **Greenfield**: Scaffolds feature-first Flutter app, `ThemeData` wired to `design_tokens.dart`, typed GraphQL/REST clients, `flutter_secure_storage` auth flow, GoRouter guards, and `dev`/`staging`/`prod` flavors.
  - **Brownfield**: Audits `pubspec.yaml`, Flutter/Dart SDK version, state management (Bloc/Riverpod/Provider), and existing themes; reports dependency conflicts; introduces token-backed `ThemeExtension` and typed Gateway repositories incrementally.

## Handoff Contract
- **Consumes**:
  - `design-tokens-pipeline` Flutter artifact (`dist/tokens/flutter/design_tokens.dart`)
  - API Gateway GraphQL (`/graphql`) and/or REST (`/api/v1/*`) contracts
- **Produces**:
  - Flutter mobile app (`pubspec.yaml`, `lib/core/**`, `lib/features/**`, flavor build scripts, `.env.example`)
  - Token-backed `ThemeData` + `ThemeExtension`, typed API/GraphQL client, secure auth storage, and widget/unit tests
- **Next Recommended Skills**: `ci-cd-github-actions`.

## Prerequisites & Latest-Version Check
- Flutter SDK (`flutter doctor` clean), Dart SDK, Xcode (iOS) and/or Android Studio (Android).
- **Mandatory version check**: Verify the latest stable Flutter SDK and pub.dev versions of `flutter_riverpod` (or `flutter_bloc`), `go_router`, `dio`, `graphql_flutter` (or `ferry`), and `flutter_secure_storage` via web search or `flutter pub outdated` before scaffolding.

## Inputs to Confirm
1. **Topology**: Standalone repo or monorepo (`apps/mobile-flutter`)?
2. **State management**: `flutter_riverpod` (default) or `flutter_bloc`?
3. **Gateway protocol**: REST (`dio`), GraphQL (`graphql_flutter`/`ferry`), or both?
4. **Flavors & identifiers**: App display name, iOS bundle ID, Android applicationId, and required flavors (`dev`, `staging`, `prod`).

## Step-by-Step Procedure

### Greenfield Path
1. **Scaffold Flutter Project**: Run `flutter create --org <reverse.domain> --platforms=ios,android <app_name>` and enforce strict lints (`analysis_options.yaml` with `flutter_lints` / `very_good_analysis`).
2. **Configure Environment & Flavors (`dev`, `staging`, `prod`)**:
   - Pass environment config via `--dart-define-from-file=.env.<flavor>.json` (never commit secrets); validate required keys (`API_GATEWAY_URL`, `GRAPHQL_GATEWAY_URL`, `APP_ENV`) in `lib/core/config/app_config.dart`.
   - Configure Android `productFlavors` (`android/app/build.gradle.kts`) and iOS Xcode schemes (`dev`, `staging`, `prod`) with distinct bundle IDs/app names so environments install side-by-side.
3. **Wire Generated Design Tokens (`lib/core/theme/`)**:
   - Sync or import `design_tokens.dart` from `design-tokens-pipeline`.
   - Build light & dark `ThemeData` (`useMaterial3: true`) plus a custom `ThemeExtension<AppTokens>` exposing semantic brand colors, radii, and spacing scales cleanly across widgets.
4. **Build Network & Secure Auth Layer (`lib/core/network/`, `lib/core/auth/`)**:
   - Persist JWT/refresh tokens in `flutter_secure_storage` (Keychain on iOS, EncryptedSharedPreferences/Keystore on Android).
   - Wire `Dio` interceptors (and/or GraphQL `AuthLink`) for bearer headers, correlation IDs, single-flight token refresh on `401`, and typed `AppFailure` error mapping.
   - Configure `GoRouter` with a reactive `refreshListenable` auth redirect guard.
5. **Scaffold Starter Feature & Tests**: Implement a vertical slice (`lib/features/auth/` + one domain feature) with repository unit tests (mocked HTTP) and widget tests verifying theme & navigation.

### Brownfield Path
1. **Audit (read-only)**: Run `flutter doctor` and `flutter pub outdated`; inspect existing routing, state management, and hardcoded `Color(...)`/`TextStyle(...)` usages. Report conflicts.
2. **Additive adoption**: Add `ThemeExtension<AppTokens>` backed by `design_tokens.dart` alongside existing `ThemeData`; migrate screens incrementally and keep `flutter test` green after each change.

## Owned Files & Environment Contract
- **Owned files**: `lib/core/**`, `lib/features/**`, `lib/main.dart`, `pubspec.yaml`, `analysis_options.yaml`, `test/**`, `.env.example.json`.
- **Environment variables** (`.env.example.json`, passed via `--dart-define-from-file`):
  - `API_GATEWAY_URL`: `"http://localhost:3003"` (`10.0.2.2` on Android emulator)
  - `GRAPHQL_GATEWAY_URL`: `"http://localhost:3003/graphql"`
  - `APP_ENV`: `"dev"`

## Verification & Smoke Tests
```bash
flutter pub get
flutter analyze               # Zero lint/static analysis issues
flutter test                  # Unit + widget tests
# Release/flavor compile smoke checks (platform-dependent)
flutter build apk --debug --dart-define-from-file=.env.example.json
```

## Common Failure Modes & Rollback
- **Android emulator `localhost` connection refused**: Map `localhost` to `10.0.2.2` in `.env.dev.json` or use `adb reverse tcp:3003 tcp:3003`.
- **Stale generated tokens**: Add a pre-build/CI check verifying `design_tokens.dart` matches the latest `design-tokens-pipeline` output.
- **Rollback**: Revert `pubspec.yaml`/`pubspec.lock` and git commit; flavor-isolated bundle IDs ensure staging/dev changes never affect production installs.
