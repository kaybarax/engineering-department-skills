#!/usr/bin/env bash
# Prove a test fails without the change and passes with it. Does not touch the working tree or index.
set -euo pipefail

usage() {
  cat >&2 <<'USAGE'
Usage: prove-red.sh --base <git ref> --test-file <path> [--test-file <path> ...]
                    --expect <regex in the failing output> [--setup "<command>"] -- <test command...>
  Copies <ref> to a temporary folder, adds the test files from the working tree, runs --setup
  (for example the dependency install), and requires the test command to fail with --expect in
  its output. Then requires the same command to pass in the working tree.
Exit: 0 proved, 1 not proved, 2 usage or setup problem.
USAGE
  exit 2
}

base='' expect='' setup=''
tests=()
while (($#)); do
  case "$1" in
    --base) base=${2-}; shift 2 || usage ;;
    --test-file) tests+=("${2-}"); shift 2 || usage ;;
    --expect) expect=${2-}; shift 2 || usage ;;
    --setup) setup=${2-}; shift 2 || usage ;;
    --) shift; break ;;
    *) usage ;;
  esac
done
if [[ -z $base || $base == -* || -z $expect || ${#tests[@]} -eq 0 || $# -eq 0 ]]; then usage; fi

root=$(git rev-parse --show-toplevel)
cd "$root"
commit=$(git rev-parse --verify --quiet "${base}^{commit}") || { echo "unknown ref: $base" >&2; exit 2; }
for t in "${tests[@]}"; do
  case "/$t/" in */../*|//*) echo "test file must be relative to the repository root: $t" >&2; exit 2 ;; esac
  [[ -f $t ]] || { echo "no such test file: $t" >&2; exit 2; }
done

tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
GIT_INDEX_FILE="$tmp/index" git read-tree "$commit"
GIT_INDEX_FILE="$tmp/index" git checkout-index --all --prefix="$tmp/tree/"
mkdir -p "$tmp/tree"
for t in "${tests[@]}"; do
  mkdir -p "$tmp/tree/$(dirname "$t")"
  cp "$t" "$tmp/tree/$t"
done
if [[ -n $setup ]]; then
  (cd "$tmp/tree" && bash -c "$setup") >"$tmp/setup.log" 2>&1 || { cat "$tmp/setup.log" >&2; echo "SETUP FAILED: proves nothing" >&2; exit 2; }
fi

code=0
(cd "$tmp/tree" && "$@") >"$tmp/red.log" 2>&1 || code=$?
tail -n 30 "$tmp/red.log"
if ((code == 0)); then
  echo "NOT PROVED: the test passes without the change" >&2
  exit 1
fi
match=0
grep -Eq -- "$expect" "$tmp/red.log" || match=$?
if ((match > 1)); then
  echo "invalid --expect pattern: $expect" >&2
  exit 2
elif ((match == 1)); then
  echo "NOT PROVED: it failed (exit $code) but not with: $expect" >&2
  exit 1
fi
echo "RED ok: exit $code at ${commit:0:12}"

code=0
"$@" >"$tmp/green.log" 2>&1 || code=$?
tail -n 30 "$tmp/green.log"
if ((code != 0)); then
  echo "NOT PROVED: exit $code in the working tree" >&2
  exit 1
fi
echo "GREEN ok: exit 0 in the working tree"
