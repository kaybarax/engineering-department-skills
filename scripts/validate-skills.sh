#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SKILLS_DIR="${ROOT_DIR}/skills"

errors=0
count=0

if [[ ! -d "${SKILLS_DIR}" ]]; then
  echo "No skills/ directory found at ${SKILLS_DIR}"
  exit 1
fi

for dir in "${SKILLS_DIR}"/*/; do
  [[ -d "${dir}" ]] || continue
  name="$(basename "${dir}")"
  skill_file="${dir}SKILL.md"
  count=$((count + 1))

  if [[ ! -f "${skill_file}" ]]; then
    echo "ERROR: ${name} is missing SKILL.md"
    errors=$((errors + 1))
    continue
  fi

  if ! head -n 1 "${skill_file}" | grep -q '^---$'; then
    echo "ERROR: ${name}/SKILL.md is missing YAML frontmatter"
    errors=$((errors + 1))
  fi

  if ! grep -q "^name: ${name}$" "${skill_file}"; then
    echo "ERROR: ${name}/SKILL.md frontmatter 'name' must match folder name '${name}'"
    errors=$((errors + 1))
  fi

  if ! grep -q "^description:" "${skill_file}"; then
    echo "ERROR: ${name}/SKILL.md is missing frontmatter 'description'"
    errors=$((errors + 1))
  fi

  if [[ "${name}" != "software-engineering-architecture-patterns" ]] && ! grep -q "software-engineering-architecture-patterns" "${skill_file}"; then
    echo "ERROR: ${name}/SKILL.md must reference 'software-engineering-architecture-patterns'"
    errors=$((errors + 1))
  fi
done

echo "Validated ${count} skill(s) with ${errors} error(s)."
exit "${errors}"
