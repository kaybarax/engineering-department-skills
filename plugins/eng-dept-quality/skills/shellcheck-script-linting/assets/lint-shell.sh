#!/usr/bin/env bash
# Lints every shell script Git knows about (by extension or shebang). Works on Bash 3.2.
# Zero scripts is a failure: this check exists because the project has scripts.
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"

severity="${SHELLCHECK_SEVERITY:-info}" # info is needed for SC2086 (unquoted variable)
# ShellCheck v0.11.0
image="koalaman/shellcheck@sha256:61862eba1fcf09a484ebcc6feea46f1782532571a34ed51fedf90dd25f925a8d"

# Scripts of unmodified installed skills are not project code (list-installed-skills.mjs of repository-hygiene).
installed=""
if [[ -f scripts/list-installed-skills.mjs ]]; then
  installed="$(node scripts/list-installed-skills.mjs)"
fi
files=()
while IFS= read -r -d '' file; do
  [[ -f "${file}" ]] || continue
  [[ $'\n'"${installed}"$'\n' != *$'\n'"${file}"$'\n'* ]] || continue
  if [[ "${file}" == *.sh ]]; then
    files+=("${file}")
  elif [[ "${file##*/}" != *.* ]] &&
    LC_ALL=C head -n 1 "${file}" 2>/dev/null | LC_ALL=C grep -aqE '^#!.*[/ ](ba|da|k)?sh([[:space:]]|$)'; then
    files+=("${file}")
  fi
done < <(git ls-files -z --cached --others --exclude-standard)

if ((${#files[@]} == 0)); then
  echo "No shell scripts found." >&2
  exit 1
fi

if command -v shellcheck >/dev/null 2>&1; then
  shellcheck -x -S "${severity}" -- "${files[@]}"
elif command -v docker >/dev/null 2>&1; then
  docker run --rm --network none -v "${PWD}:/mnt:ro" "${image}" -x -S "${severity}" -- "${files[@]}"
else
  echo "Neither shellcheck nor docker is available: scripts were NOT linted." >&2
  exit 1
fi
echo "ShellCheck: ${#files[@]} script(s), severity ${severity} and above"
