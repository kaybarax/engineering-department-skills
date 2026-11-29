#!/usr/bin/env bash
# Checks the messages of commits that are not in VERIFY_BASE_REF yet (default: origin/$GITHUB_BASE_REF, then origin/main).
set -euo pipefail

base="${VERIFY_BASE_REF:-origin/${GITHUB_BASE_REF:-main}}"
if [[ "${base}" =~ ^0+$ ]]; then
  # First push of a branch: the push event names no earlier commit.
  exec node_modules/.bin/commitlint --last
fi
if ! base_sha="$(git rev-parse --verify --quiet --end-of-options "${base}^{commit}")"; then
  echo "${base} not found: fetch full history (fetch-depth: 0) or set VERIFY_BASE_REF." >&2
  exit 1
fi
if [[ "$(git rev-list --count "${base_sha}..HEAD")" == "0" ]]; then
  echo "No commits ahead of ${base}."
  exit 0
fi
node_modules/.bin/commitlint --from "${base_sha}" --to HEAD
