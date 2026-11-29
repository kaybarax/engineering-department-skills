#!/usr/bin/env bash
# Lists every tracked-file reference to the app directories that really exist. Read-only.
# Usage: find-path-refs.sh [parent directory]   (default: apps). Exit 1 if there are no apps.
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
parent="${1:-apps}"
[[ -d "${parent}" ]] || { echo "${parent}/ does not exist" >&2; exit 1; }

names=""
for dir in "${parent}"/*/; do
  [[ -d "${dir}" ]] || continue
  # shellcheck disable=SC2016 # literal regex metacharacters
  name="$(basename "${dir}" | sed 's/[.[\*^$()+?{|]/\\&/g')"
  names="${names:+${names}|}${name}"
done
[[ -n "${names}" ]] || { echo "no directories in ${parent}/" >&2; exit 1; }

# Exit 1 from git grep means no match; anything above is a failed search.
none_or_fail() {
  local code=$?
  ((code == 1)) || exit "${code}"
  echo "# none"
}

# Unmodified installed skills are not part of the project (list-installed-skills.mjs of repository-hygiene).
skip=()
if [[ -f scripts/list-installed-skills.mjs ]]; then
  listed="$(node scripts/list-installed-skills.mjs --format pathspec)"
  while IFS= read -r spec; do
    if [[ -n "${spec}" ]]; then skip+=("${spec}"); fi
  done <<<"${listed}"
fi

echo "# pattern: ${parent}/(${names})"
git grep -nIE "${parent}/(${names})([^A-Za-z0-9_-]|\$)" -- . ':!pnpm-lock.yaml' ':!package-lock.json' ':!yarn.lock' ':!bun.lock' "${skip[@]+"${skip[@]}"}" || none_or_fail
echo "# globs and relative parents to check by hand"
git grep -nIE "${parent}/\*|(\.\./){2,}" -- '*.json' '*.yml' '*.yaml' '*.mjs' '*.js' '*.ts' '*Dockerfile*' ':!pnpm-lock.yaml' ':!package-lock.json' "${skip[@]+"${skip[@]}"}" || none_or_fail
