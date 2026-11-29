#!/usr/bin/env bash
# Scans the whole Git history for secrets. Fails closed when nothing was scanned.
set -euo pipefail

# gitleaks v8.30.1
image="ghcr.io/gitleaks/gitleaks@sha256:c00b6bd0aeb3071cbcb79009cb16a60dd9e0a7c60e2be9ab65d25e6bc8abbb7f"

if [[ "$(git rev-parse --is-shallow-repository)" == "true" ]]; then
  echo "Shallow clone: history cannot be scanned. Check out with full history (fetch-depth: 0)." >&2
  exit 1
fi

if command -v gitleaks >/dev/null 2>&1; then
  scan=(gitleaks)
elif command -v docker >/dev/null 2>&1; then
  root="$(git rev-parse --show-toplevel)"
  scan=(docker run --rm --network none -v "${root}:/repo:ro" -w /repo
    -e GIT_CONFIG_COUNT=1 -e GIT_CONFIG_KEY_0=safe.directory -e GIT_CONFIG_VALUE_0=/repo
    "${image}")
else
  echo "Neither gitleaks nor docker is available: secrets were NOT scanned." >&2
  exit 1
fi

code=0
out="$("${scan[@]}" git --redact --no-banner --no-color --verbose . 2>&1)" || code=$?
printf '%s\n' "${out}"
if ((code != 0)); then
  exit "${code}"
fi
# gitleaks exits 0 when its git call fails (for example an empty container mount), so require proof of work.
if [[ "${out}" == *" ERR "* ]] || ! [[ "${out}" =~ [1-9][0-9]*\ commits\ scanned ]]; then
  echo "gitleaks did not scan any commit: treated as a failure." >&2
  exit 1
fi
