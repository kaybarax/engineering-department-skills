#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../.."
node_modules/.bin/prettier --check .
# .prettierignore leaves out the skills folders so that --write cannot change installed skills. Files there that are
# not unmodified installed skills are project code and are checked here (list-installed-skills.mjs of repository-hygiene).
if [[ -f scripts/list-installed-skills.mjs ]]; then
  others="$(node scripts/list-installed-skills.mjs --others)"
else
  others="$(git ls-files -co --exclude-standard -- .agents/skills .claude/skills .github/skills)"
fi
files=()
while IFS= read -r file; do
  [[ -f "${file}" ]] && files+=("${file}")
done <<<"${others}"
if ((${#files[@]} > 0)); then
  node_modules/.bin/prettier --check --ignore-unknown --ignore-path .gitignore "${files[@]}"
fi
