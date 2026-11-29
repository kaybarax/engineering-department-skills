#!/usr/bin/env bash
# Make the real proof used by CredentialVerifierGate.t.sol. The witness is a public test fixture.
#   make-proof-fixture.sh <circuit-dir> <vk-file> <fixture-dir>
set -euo pipefail
[[ $# -eq 3 ]] || { sed -n '2,3p' "${BASH_SOURCE[0]}" >&2; exit 2; }
circuit="$(cd "$1" && pwd)"
vk="$(cd "$(dirname "$2")" && pwd)/$(basename "$2")"
mkdir -p "$3"
out="$(cd "$3" && pwd)"
cd "$circuit"
line="$(nargo test --show-output print_fixture | grep -o 'FIXTURE root=[^ ]* nullifier=[^ ]*' | head -n1)"
[[ -n "$line" ]] || { echo "FAIL: print_fixture produced nothing" >&2; exit 1; }
root="${line#*root=}"; root="${root%% *}"
nullifier="${line#*nullifier=}"
python3 -I - "$root" "$nullifier" >Prover.toml <<'PY'
import sys
depth = 20
print('secret = "0x1234567890"\nclaim_value = "21"\nsalt = "0xabcdef"')
print("path = [" + ", ".join(f'"{i + 100}"' for i in range(depth)) + "]")
print("index_bits = [" + ", ".join("true" if i % 2 else "false" for i in range(depth)) + "]")
print(f'merkle_root = "{sys.argv[1]}"\nmin_claim_value = "18"\nepoch = "5"')
print('scope_hash = "968283997664785262794928395228305010662930880968914927672284904114148944693"')
print(f'nullifier = "{sys.argv[2]}"\nrecipient = "0xbeef"')
PY
nargo execute witness
name="$(sed -n 's/^name *= *"\(.*\)"/\1/p' Nargo.toml | head -n1)"
bb prove -b "target/$name.json" -w target/witness.gz -k "$vk" -o "$out" -t evm
bb verify -k "$vk" -p "$out/proof" -i "$out/public_inputs" -t evm
# A verifier that accepts everything would pass the line above, so check a changed input fails too.
cp "$out/public_inputs" "$out/.tampered"
printf '\x01' | dd of="$out/.tampered" bs=1 seek=31 conv=notrunc status=none
if bb verify -k "$vk" -p "$out/proof" -i "$out/.tampered" -t evm >/dev/null 2>&1; then
  echo "FAIL: verifier accepted a changed public input" >&2
  exit 1
fi
rm -f "$out/.tampered" Prover.toml
