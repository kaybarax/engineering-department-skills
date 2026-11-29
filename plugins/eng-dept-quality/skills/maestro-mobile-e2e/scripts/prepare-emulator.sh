#!/usr/bin/env bash
# prepare-emulator.sh <serial>   Makes sign-in through Chrome repeatable on an Android EMULATOR: forgets the provider's
# session (otherwise the second run never sees the form) and turns off Chrome's first-run screens, which need an account
# or accepted terms. Wipes Chrome's data, so it refuses anything that is not an emulator.
set -euo pipefail
serial="${1:-}"
[[ "${serial}" =~ ^emulator-[0-9]+$ ]] || { echo "refusing: \"${serial}\" is not an emulator serial (emulator-NNNN)" >&2; exit 2; }
[[ "$(adb -s "${serial}" shell getprop ro.boot.qemu)" == 1* ]] || { echo "refusing: ${serial} does not report that it is an emulator" >&2; exit 2; }
if [[ -z "$(adb -s "${serial}" shell pm list packages com.android.chrome)" ]]; then
  echo "FAIL: ${serial} has no Chrome; system-browser sign-in needs a google_apis image" >&2
  exit 1
fi
adb -s "${serial}" shell pm clear com.android.chrome >/dev/null
adb -s "${serial}" shell 'echo "chrome --disable-fre --no-first-run --no-default-browser-check" >/data/local/tmp/chrome-command-line'
adb -s "${serial}" shell am set-debug-app --persistent com.android.chrome
echo "OK ${serial}: Chrome is ready"
