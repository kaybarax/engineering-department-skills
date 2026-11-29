#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
TARGET_DIR=""
DEST_SUBDIR=".agents/skills"
SKILL_NAME=""
BUNDLE_NAME=""

usage() {
  echo "Usage: $0 --target <project-dir> [--dest <subdir>] (--skill <name> | --bundle <name>)"
  exit 1
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --target) TARGET_DIR="$2"; shift 2 ;;
    --dest) DEST_SUBDIR="$2"; shift 2 ;;
    --skill) SKILL_NAME="$2"; shift 2 ;;
    --bundle) BUNDLE_NAME="$2"; shift 2 ;;
    *) usage ;;
  esac
done

[[ -n "${TARGET_DIR}" ]] || usage
mkdir -p "${TARGET_DIR}/${DEST_SUBDIR}"

install_one() {
  local name="$1"
  local src="${ROOT_DIR}/skills/${name}"
  local dst="${TARGET_DIR}/${DEST_SUBDIR}/${name}"
  if [[ ! -d "${src}" ]]; then
    echo "WARN: Skill '${name}' is not implemented yet in ${src}; skipping."
    return 0
  fi
  rm -rf "${dst}"
  cp -R "${src}" "${dst}"
  echo "Installed ${name} -> ${dst}"
}

if [[ -n "${SKILL_NAME}" ]]; then
  install_one "${SKILL_NAME}"
elif [[ -n "${BUNDLE_NAME}" ]]; then
  bundle_file="${ROOT_DIR}/bundles/${BUNDLE_NAME}.json"
  [[ -f "${bundle_file}" ]] || { echo "Bundle not found: ${bundle_file}"; exit 1; }
  while IFS= read -r skill; do
    [[ -n "${skill}" ]] && install_one "${skill}"
  done < <(node -e "const b = require(process.argv[1]); console.log(b.skills.join('\n'));" "${bundle_file}")
else
  usage
fi
