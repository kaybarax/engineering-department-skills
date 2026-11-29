#!/usr/bin/env bash
# Proves the installed hooks block what they must. Uses temporary repositories; pushes nothing real.
# Run from the project root: bash <skill-dir>/scripts/test-hooks.sh
set -euo pipefail

root="$(git rev-parse --show-toplevel)"
hooks="${root}/.husky"
tmp="$(mktemp -d)"
trap 'rm -rf "${tmp}"' EXIT
failed=0
pass() { echo "PASS $*"; }
flunk() { echo "FAIL $*" >&2; failed=$((failed + 1)); }

if [[ "$(git -C "${root}" config --get core.hooksPath || true)" == .husky/_ ]]; then
  pass "core.hooksPath"
else
  flunk "core.hooksPath is not .husky/_ (run the install step)"
fi

git init -q --bare "${tmp}/remote.git"
git init -q "${tmp}/repo"
git -C "${tmp}/repo" -c user.email=t@example.com -c user.name=t -c core.hooksPath=/dev/null commit -q --allow-empty -m "chore: base"
git -C "${tmp}/repo" -c core.hooksPath=/dev/null push -q "${tmp}/remote.git" HEAD:refs/heads/main

# push <remote ref>: exit code of the pre-push hook for that destination
push() { (cd "${tmp}/repo" && printf 'HEAD 1 %s 2\n' "$1" | sh -e "${hooks}/pre-push" origin "${tmp}/remote.git" >/dev/null 2>&1); }
if push refs/heads/main; then flunk "pre-push allowed HEAD:main"; else pass "pre-push blocks HEAD:main"; fi
if push refs/heads/feat/x; then pass "pre-push allows a feature branch"; else flunk "pre-push blocked a feature branch"; fi

# pre-commit with no gitleaks on PATH; only an otherwise passing lint-staged is available
mkdir "${tmp}/bin"
printf '#!/bin/sh\nexit 0\n' >"${tmp}/bin/lint-staged"
chmod +x "${tmp}/bin/lint-staged"
# The reason is checked too: a missing or broken hook also exits non-zero.
if out="$(cd "${tmp}/repo" && PATH="${tmp}/bin" /bin/sh -e "${hooks}/pre-commit" 2>&1)"; then
  flunk "pre-commit passed without gitleaks"
elif [[ "${out}" == *"gitleaks is not installed"* ]]; then
  pass "pre-commit fails closed without gitleaks"
else
  flunk "pre-commit failed for another reason: ${out}"
fi

if command -v gitleaks >/dev/null 2>&1; then
  printf 'ok\n' >"${tmp}/repo/clean.txt"
  git -C "${tmp}/repo" add clean.txt
  if (cd "${tmp}/repo" && PATH="${tmp}/bin:${PATH}" sh -e "${hooks}/pre-commit" >/dev/null 2>&1); then
    pass "pre-commit allows a clean file"
  else
    flunk "pre-commit blocked a clean file"
  fi
  token="ghp_$(LC_ALL=C tr -dc 'A-Za-z0-9' </dev/urandom | head -c 36 || true)"
  printf 'token = "%s"\n' "${token}" >"${tmp}/repo/leak.txt"
  git -C "${tmp}/repo" add leak.txt
  if (cd "${tmp}/repo" && PATH="${tmp}/bin:${PATH}" sh -e "${hooks}/pre-commit" >/dev/null 2>&1); then
    flunk "pre-commit let a token through"
  else
    pass "pre-commit blocks a token"
  fi
else
  flunk "gitleaks is not installed, so the scan itself was not tested"
fi

lint() { (cd "${root}" && node_modules/.bin/commitlint >/dev/null 2>&1); }
if echo "feat: add health endpoint" | lint; then pass "commitlint accepts a valid message"; else flunk "commitlint rejected a valid message"; fi
if echo "bad commit msg" | lint; then flunk "commitlint accepted an invalid message"; else pass "commitlint rejects an invalid message"; fi

((failed == 0))
