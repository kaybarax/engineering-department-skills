#!/usr/bin/env bash
# Mobile end-to-end flows of every folder that has .maestro/ (the app itself, apps/mobile, ...). Each needs a config.yaml.
# Always: the static rules, and the YAML syntax when the Maestro CLI is installed. No device is needed for that.
# With MOBILE_E2E_DEVICE (adb serial or simulator UDID) and MOBILE_E2E_APP (.apk or .app, never a build that needs Metro):
# installs the build, runs every flow, and judges the JUnit report against quality-baseline.json.
# Several apps: MOBILE_E2E_DIR=<folder> names the one the build belongs to; the others get the static rules.
set -euo pipefail
export MAESTRO_CLI_NO_ANALYTICS=true MAESTRO_CLI_ANALYSIS_NOTIFICATION_DISABLED=true MAESTRO_DISABLE_UPDATE_CHECK=true
root="$(cd "$(dirname "$0")/../.." && pwd)"
cd "${root}"
fail() { echo "FAIL: $*" >&2; exit 1; }

# -z: without it Git quotes a path that is not ASCII. A file that was deleted and not yet committed is still in the list.
dirs=()
seen=$'\n'
while IFS= read -r -d '' file; do
  [[ -f "${file}" ]] || continue
  dir="/${file}"
  dir="${dir%%/.maestro/*}"
  dir="${dir#/}"
  dir="${dir:-.}"
  [[ "${seen}" != *$'\n'"${dir}"$'\n'* ]] || continue
  seen+="${dir}"$'\n'
  dirs+=("${dir}")
done < <(git ls-files -coz --exclude-standard -- ':(glob)**/.maestro/**/*.yaml' ':(glob)**/.maestro/**/*.yml')
((${#dirs[@]} > 0)) || fail "no .maestro/*.yaml found"
for dir in "${dirs[@]}"; do
  [[ -f "${dir}/.maestro/config.yaml" ]] || fail "${dir}/.maestro has flows and no config.yaml; without it Maestro leaves out the flows in sub-folders (copy config.yaml from maestro-mobile-e2e)"
done

for dir in "${dirs[@]}"; do
  echo "--> ${dir}/.maestro"
  node scripts/check-flows.mjs "${dir}/.maestro"
  if command -v maestro >/dev/null; then
    while IFS= read -r -d '' flow; do
      out="$(maestro check-syntax "${flow}" 2>&1 </dev/null)" || { printf '%s\n' "${out}" >&2; fail "syntax of ${flow}"; }
    done < <(find "${dir}/.maestro" -type f \( -name '*.yaml' -o -name '*.yml' \) ! -name 'config.y*ml' -print0)
  else
    [[ -z "${MOBILE_E2E_DEVICE:-}" ]] || fail "maestro is not installed"
    echo "SKIPPED syntax check: maestro is not installed"
  fi
done

if [[ -z "${MOBILE_E2E_DEVICE:-}" ]]; then
  echo "SKIPPED device run: MOBILE_E2E_DEVICE is not set"
  exit 0
fi

device="${MOBILE_E2E_DEVICE}"
app="${MOBILE_E2E_APP:-}"
dir="${MOBILE_E2E_DIR:-${dirs[0]}}"
[[ -n "${MOBILE_E2E_DIR:-}" || ${#dirs[@]} -eq 1 ]] || fail "several apps have flows; set MOBILE_E2E_DIR to one of: ${dirs[*]}"
[[ -f "${dir}/.maestro/config.yaml" ]] || fail "MOBILE_E2E_DIR ${dir} has no .maestro/config.yaml"
case "${APP_ENV:=test}" in local | test | staging) ;; *) fail "APP_ENV=${APP_ENV}: flows write data; only local, test or staging" ;; esac
[[ -e "${app}" ]] || fail "MOBILE_E2E_APP must be the build to test; an app left on the device would prove nothing"
app="$(cd "$(dirname "${app}")" && pwd)/$(basename "${app}")"

if [[ "${device}" =~ ^[0-9A-Fa-f]{8}(-[0-9A-Fa-f]{4}){3}-[0-9A-Fa-f]{12}$ ]]; then
  [[ "${app}" == *.app && -d "${app}" ]] || fail "a simulator needs a .app folder, got ${app}"
  xcrun simctl install "${device}" "${app}"
elif [[ "${device}" =~ ^([0-9A-Fa-f]{40}|[0-9A-Fa-f]{8}-[0-9A-Fa-f]{16})$ ]]; then
  fail "${device} looks like a physical iPhone or iPad; Maestro does not run on those"
else
  [[ "${app}" == *.apk ]] || fail "an Android device needs an .apk, got ${app}"
  adb -s "${device}" install -r "${app}" >/dev/null
fi

# The test user goes through the environment, not through -e, which every user of the machine can read in the process list.
[[ -z "${E2E_TEST_USER_EMAIL:-}" ]] || export MAESTRO_E2E_TEST_USER_EMAIL="${E2E_TEST_USER_EMAIL}"
[[ -z "${E2E_TEST_USER_PASSWORD:-}" ]] || export MAESTRO_E2E_TEST_USER_PASSWORD="${E2E_TEST_USER_PASSWORD}"
export MAESTRO_DRIVER_STARTUP_TIMEOUT="${MAESTRO_DRIVER_STARTUP_TIMEOUT:-120000}"
cd "${dir}"
# Maestro writes every MAESTRO_* value and all typed text, so also the password, to this folder. Keep it out of Git and CI artifacts.
git check-ignore -q .maestro-output/x || fail "add .maestro-output/ to .gitignore first"
mkdir -p reports
rm -rf .maestro-output reports/mobile-e2e.xml
code=0
maestro --device "${device}" test --no-ansi --format JUNIT --output reports/mobile-e2e.xml \
  --exclude-tags=quarantine --test-output-dir .maestro-output --debug-output .maestro-output .maestro || code=$?
# Flows tagged quarantine are left out (flaky-test-management approves them); check-flows.mjs fails when none is left.
# Judge the report even after a failure, so the failed flow is named; then keep Maestro's own exit code.
node "${root}/scripts/check-tests.mjs" --suite mobile-e2e --junit reports/mobile-e2e.xml
node "${root}/scripts/check-flows.mjs" .maestro --junit reports/mobile-e2e.xml
((code == 0)) || fail "maestro test exited ${code}"
