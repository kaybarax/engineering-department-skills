#!/usr/bin/env bash
# Record which commit the release bytecode was built from. Deploy.s.sol refuses a production broadcast without it.
#   record-build.sh PullPaymentVault [OtherContract...]
# Writes out/release-build/<Contract>.txt: "<full commit> <Contract> <keccak256 of creation code>".
set -euo pipefail
[[ $# -gt 0 ]] || { sed -n '2,4p' "${BASH_SOURCE[0]}" >&2; exit 2; }
cd "${CONTRACTS_DIR:-$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)}"
dir=out/release-build
rm -rf "$dir" # a failed run must not leave an old record behind
changes="$(git -c core.fsmonitor=false status --porcelain --untracked-files=normal --ignore-submodules=none)" || { echo "FAIL: not a git repository" >&2; exit 1; }
# Git ignores changes of assume-unchanged and skip-worktree entries, so a clean status proves nothing about them.
hidden="$(git ls-files -v | grep '^[a-zS]' || true)"
[[ -z "$hidden" ]] || { echo "FAIL: Git is told to ignore changes of these files:" >&2; echo "$hidden" >&2; exit 1; }
[[ -z "$changes" ]] || { echo "FAIL: the working tree is not clean; the record would not describe the commit" >&2; echo "$changes" >&2; exit 1; }
commit="$(git rev-parse --verify HEAD)"
[[ "$commit" =~ ^[0-9a-f]{40}$ ]] || { echo "FAIL: no commit" >&2; exit 1; }
forge build --force
mkdir -p "$dir"
for name in "$@"; do
  code="$(forge inspect "$name" bytecode)"
  [[ "$code" =~ ^0x[0-9a-f]+$ ]] || { echo "FAIL: $name has no linked creation code" >&2; exit 1; }
  printf '%s %s %s\n' "$commit" "$name" "$(cast keccak "$code")" | tee "$dir/$name.txt"
done
