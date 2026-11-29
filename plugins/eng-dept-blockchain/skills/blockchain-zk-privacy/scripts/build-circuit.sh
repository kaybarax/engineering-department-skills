#!/usr/bin/env bash
# Build one Noir circuit: test, compile, verification key, Solidity verifier, checksums.
#   build-circuit.sh <circuit-dir> <output-dir> [--check]
# --check rebuilds into a temporary directory and fails if it differs from <output-dir>.
# Needs nargo and the bb version that bbup pairs with it.
set -euo pipefail
[[ $# -ge 2 ]] || { sed -n '2,5p' "${BASH_SOURCE[0]}" >&2; exit 2; }
for t in nargo bb; do command -v "$t" >/dev/null || { echo "FAIL: $t is not installed" >&2; exit 1; }; done
circuit="$(cd "$1" && pwd)"
out="$2"
name="$(sed -n 's/^name *= *"\(.*\)"/\1/p' "$circuit/Nargo.toml" | head -n1)"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

(cd "$circuit" && nargo test) | tee "$work/test.log"
grep -Eq '[1-9][0-9]* tests? passed' "$work/test.log" || { echo "FAIL: no circuit tests ran" >&2; exit 1; }
(cd "$circuit" && nargo compile --force)

# evm = keccak transcript with zero-knowledge. Never evm-no-zk: that proof leaks the witness.
bb write_vk -b "$circuit/target/$name.json" -o "$work" -t evm
bb write_solidity_verifier -k "$work/vk" -o "$work/Verifier.sol" -t evm
cp "$circuit/target/$name.json" "$work/circuit.json"
jq -r .bytecode "$work/circuit.json" >"$work/bytecode.b64"
{
  echo "nargo $(nargo --version | sed -n 's/^nargo version = //p')"
  echo "bb $(bb --version)"
  (cd "$work" && shasum -a 256 vk Verifier.sol bytecode.b64)
} >"$work/CHECKSUMS"
rm -f "$work/test.log"

if [[ "${3:-}" == --check ]]; then
  diff "$out/CHECKSUMS" "$work/CHECKSUMS" || { echo "FAIL: build is not reproducible or artifacts are stale" >&2; exit 1; }
  (cd "$out" && sed -n '3,$p' CHECKSUMS | shasum -a 256 -c -)
else
  mkdir -p "$out"
  cp "$work"/{vk,Verifier.sol,bytecode.b64,CHECKSUMS} "$out/"
  cat "$out/CHECKSUMS"
fi
