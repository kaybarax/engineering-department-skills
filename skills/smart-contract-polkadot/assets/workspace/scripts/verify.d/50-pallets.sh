#!/usr/bin/env bash
# Pallet gate. Attaches to scripts/verify.sh. RELEASE=1 also enforces release-only checks.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/../.."

cargo fmt --all --check
cargo clippy --workspace --lib --locked -- -D warnings
# sp-* crates select their no_std dependencies with this cfg (substrate-wasm-builder sets it for a runtime).
while IFS= read -r name; do
  RUSTFLAGS='--cfg substrate_runtime' cargo check --locked -p "$name" --no-default-features --target wasm32v1-none
done < <(cargo metadata --no-deps --format-version 1 --locked | jq -r '.packages[].name')

# The migration tests exist only under try-runtime, benchmarks only under runtime-benchmarks.
for features in try-runtime runtime-benchmarks; do
  log="$(mktemp)"
  cargo test --workspace --locked --features "$features" 2>&1 | tee "$log"
  passed="$(sed -n 's/^test result: ok\. \([0-9]*\) passed.*/\1/p' "$log" | paste -sd+ - | bc)"
  rm -f "$log"
  ((passed > 0)) || { echo "FAIL: no tests ran with $features" >&2; exit 1; }
done

if [[ "${RELEASE:-0}" == 1 ]] && grep -rl 'WEIGHTS-NOT-BENCHMARKED' pallets; then
  echo "FAIL: placeholder weights; generate them with frame-omni-bencher" >&2
  exit 1
fi
