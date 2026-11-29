#!/usr/bin/env bash
# Install as scripts/verify.d/40-python.sh. Run from the repository root.
# PY_PROJECT_DIRS: space-separated project folders, default "."
# PY_COVERAGE_MIN: percent, optional.
set -euo pipefail

# A fresh CI runner may have no uv (ci.yml installs it only for a root uv.lock).
if ! command -v uv >/dev/null; then
  command -v python3 >/dev/null || { echo "neither uv nor python3 is installed" >&2; exit 2; }
  bootstrap=$(mktemp -d)
  trap 'rm -rf "${bootstrap}"' EXIT
  python3 -m venv "${bootstrap}"
  "${bootstrap}/bin/pip" install --quiet --disable-pip-version-check "uv==0.13.10"
  PATH="${bootstrap}/bin:${PATH}"
fi
root=$PWD
# pyproject.quality.toml leaves the skills folders out of Ruff. Python files there that are not unmodified installed
# skills are project code and are checked below (list-installed-skills.mjs of repository-hygiene).
if [[ -f scripts/list-installed-skills.mjs ]]; then
  others=$(node scripts/list-installed-skills.mjs --others)
else
  others=$(git ls-files -co --exclude-standard -- .agents/skills .claude/skills .github/skills)
fi
skill_code=()
while IFS= read -r file; do
  if [[ ${file} == *.py && -f ${file} ]]; then skill_code+=("${root}/${file}"); fi
done <<<"${others}"
read -r -a projects <<<"${PY_PROJECT_DIRS:-.}"
for dir in "${projects[@]}"; do
  echo "--- ${dir}"
  cd "${root}/${dir}"
  [[ -f uv.lock ]] || { echo "no uv.lock in ${dir}; run uv lock and commit it" >&2; exit 2; }
  uv lock --check
  uv sync --locked --all-groups --quiet
  uv run --no-sync ruff format --check .
  uv run --no-sync ruff check .
  if ((${#skill_code[@]} > 0)); then
    uv run --no-sync ruff format --check "${skill_code[@]}"
    uv run --no-sync ruff check "${skill_code[@]}"
    skill_code=()
  fi
  uv run --no-sync mypy .
  cover=(--cov --cov-report=term-missing:skip-covered)
  [[ -z ${PY_COVERAGE_MIN:-} ]] || cover+=("--cov-fail-under=${PY_COVERAGE_MIN}")
  # pytest exits 5 when nothing is collected, which fails here.
  uv run --no-sync pytest -q -ra "${cover[@]}"
  uv run --no-sync pip-audit --skip-editable --progress-spinner off
done
