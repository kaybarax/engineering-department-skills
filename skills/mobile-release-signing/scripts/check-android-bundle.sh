#!/usr/bin/env bash
# Check that an .aab is signed with the expected upload certificate and not with a debug key.
#   check-android-bundle.sh <app.aab> <expected SHA-256, with or without colons>
# Needs a JDK (keytool, jarsigner).
set -euo pipefail
if (($# != 2)); then echo "usage: $0 <app.aab> <expected-sha256>" >&2; exit 2; fi
bundle=$1
normalize() { tr -d ': \n' | tr '[:lower:]' '[:upper:]'; }
expected=$(printf '%s' "$2" | normalize)
if [[ ! "$expected" =~ ^[0-9A-F]{64}$ ]]; then echo "expected SHA-256 must be 64 hex digits" >&2; exit 2; fi
if [[ ! -s "$bundle" ]]; then echo "missing or empty: $bundle" >&2; exit 2; fi

verify=$(jarsigner -verify "$bundle" 2>&1) || true
if ! grep -q '^jar verified' <<<"$verify"; then
  echo "bundle is unsigned or was changed after signing:" >&2
  echo "$verify" >&2
  exit 1
fi
cert=$(keytool -printcert -jarfile "$bundle")
if grep -qi 'CN=Android Debug' <<<"$cert"; then echo "signed with the Android debug key" >&2; exit 1; fi
actual=$(sed -n 's/^[[:space:]]*SHA256:[[:space:]]*//p' <<<"$cert" | head -1 | normalize)
if [[ "$actual" != "$expected" ]]; then
  echo "wrong certificate: expected $expected, found ${actual:-none}" >&2
  exit 1
fi
echo "ok: signed with the expected upload certificate"
