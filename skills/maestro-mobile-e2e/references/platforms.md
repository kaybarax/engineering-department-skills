# Platforms

## What was run (2026-11-29, Maestro 2.11.0, Java 17, macOS arm64)

| Target | Result |
|---|---|
| Android emulator, API 36 `google_apis`, Expo SDK 56 release build | smoke and browser sign-in pass; wrong text, wrong password, left-out flow and stale browser session fail. Device run of the `--exclude-tags=quarantine` gate, of `--include-tags=quarantine`, and of a baseline above the count: not verified |
| iOS simulator, iOS 26.4, Xcode 27.2, the same app as a Release build | smoke and browser sign-in pass; a second run fails while the provider session is kept |
| Other Android API levels (30 booted, flows not run) | not verified. Vendor pages disagree on the supported range |
| Expo SDK 58 | not built here: it needs Android platform 37. Flutter, plain React Native, physical Android, GitHub-hosted runner: not verified |

The provider in these runs was a local page with Keycloak's field ids, not Keycloak itself.

## Builds without Metro

| App | Android | iOS simulator |
|---|---|---|
| Expo | `npx expo prebuild -p android --no-install`, then `./gradlew :app:assembleRelease` in `android/` (add `-PreactNativeArchitectures=arm64-v8a` or `x86_64` for one emulator type) | `npx expo prebuild -p ios --no-install`, `pod install` in `ios/`, then `xcodebuild -workspace <App>.xcworkspace -scheme <App> -configuration Release -sdk iphonesimulator -destination 'generic/platform=iOS Simulator' -derivedDataPath <dir> build` |
| React Native | `./gradlew :app:assembleRelease` | the same `xcodebuild` command |
| Flutter | `flutter build apk --debug` (its debug build holds the Dart code) | `flutter build ios --simulator --debug` |

- With one connected device `npx expo run:android --variant release` builds and installs in one step. Use Gradle where several devices are connected.
- `prebuild` writes `android/` and `ios/`. If the project commits those folders, do not run it; if not, keep them in `.gitignore`.
- `EXPO_PUBLIC_*` and `--dart-define` values are compiled in: set them for the build command. Host machine as seen from the Android emulator: `10.0.2.2`; from the iOS simulator: `localhost`. Android release builds refuse plain HTTP, so an API under test needs HTTPS or a network security rule in the test build only. A sign-in page opened in the browser is not affected.
- The release APK of the Expo and React Native templates is signed with the debug key: good for tests, never for a store.
- Gradle may download SDK packages by itself. To forbid it: `android.builder.sdkDownload=false` in `android/gradle.properties`.

## Devices

```bash
adb devices -l                                              # Android serials
xcrun simctl list devices booted                            # iOS simulator UDIDs
```

Give every command the device (`adb -s`, `maestro --device`). Never `adb kill-server`: other people's emulators share that server. Start an emulator of your own on a free even port with `emulator -avd <name> -port 5580 -no-window -no-snapshot`; its serial is `emulator-5580`.

Physical Android phones work with `adb`, but flows clear the app's data and `prepare-emulator.sh` refuses them. Physical iPhones and iPads are not supported by Maestro; the gate refuses their UDIDs.

## Sign-in in the system browser

The mobile skills sign in through the system browser, so the flow leaves the app.

- **Android:** Chrome exposes HTML `id` attributes, so `id: username` works. Needs an image with Chrome (`google_apis`); the plain `default` image has none. Run `scripts/prepare-emulator.sh` before the gate.
- **iOS:** the system first asks `"App" Wants to Use "host" to Sign In`; the flow taps `Continue` (English). Web fields expose their label, not their id, so every field needs a real `<label for>`. The provider's session stays in the simulator. Use a new simulator per run, or erase one you created yourself (`xcrun simctl shutdown <udid> && xcrun simctl erase <udid>`, ask first otherwise; not verified here), or let the test build ask for an ephemeral browser session.
- `pressKey: Enter` in the password field submits the form on both.
- Identifiers are regular expressions: `id: "a|b"` matches either. Escape dots.

## Maestro facts checked by running

- `maestro check-syntax` exits 1 on an unknown command and on a missing `appId`. There is no `appId` default in `config.yaml`. 2.11.0 does not notice a missing `runFlow` file.
- `maestro test` exited 0 when all flows passed and 1 when the requested device was absent. It exited 1 for a failed flow and for a folder without flows too, but that was one run on an overloaded machine shortly before its emulator was closed: repeat it before relying on it.
- Maestro reads every `MAESTRO_*` environment variable into the flows and writes it, in clear text, to `commands.json` and `maestro.log` in the output folder. Without `--debug-output` a copy of the log also goes to `~/.maestro/tests/`; the gate sets both folders.
- The default `flows` pattern is the top folder only. A flow in a sub-folder is silently left out without `**`.
- Several flows run in no guaranteed order. Each must start by itself.

## EAS

EAS Workflows has a `type: maestro` job that runs the flows in `.maestro/` against a simulator build or an APK ([Expo documentation](https://docs.expo.dev/eas/workflows/pre-packaged-jobs/)). It is a hosted service with an account and a price: a decision for the owner, through `eas-mobile-deployment`. Not used or verified here.

## Alternatives

- [Detox](https://wix.github.io/Detox/): React Native only, synchronises with the app's internals, more set-up.
- [Patrol](https://patrol.leancode.co/): Flutter only, tests in Dart with native dialogs.
- Appium: physical iPhones and many languages, the most to operate.

Sources: [environment variables](https://docs.maestro.dev/maestro-cli/environment-variables), [workspace configuration](https://docs.maestro.dev/reference/workspace-configuration), [React Native](https://docs.maestro.dev/get-started/supported-platform/react-native), [Flutter](https://docs.maestro.dev/get-started/supported-platform/flutter), [iOS](https://docs.maestro.dev/get-started/supported-platform/ios).
