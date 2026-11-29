#!/usr/bin/env bash
# Regression test for deployment-registry.sh. Local only: starts its own anvil, uses anvil's unlocked accounts.
#   deployment-registry.test.sh [port]
# Needs anvil, forge, cast, jq, python3, git.
set -euo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
registry="$here/deployment-registry.sh"
port="${1:-8798}"
work="$(mktemp -d)"
anvil --chain-id 31337 --port "$port" --slots-in-an-epoch 1 >"$work/anvil.log" 2>&1 &
anvil=$!
trap 'kill "$anvil" 2>/dev/null; rm -rf "$work"' EXIT
export EVM_RPC_URL="http://127.0.0.1:$port"
for _ in $(seq 50); do cast chain-id --rpc-url "$EVM_RPC_URL" >/dev/null 2>&1 && break; sleep 0.2; done
[[ "$(cast chain-id --rpc-url "$EVM_RPC_URL")" == 31337 ]] || { echo "no anvil" >&2; exit 1; }
me="$(cast rpc --rpc-url "$EVM_RPC_URL" eth_accounts | jq -r '.[0]' | tr '[:upper:]' '[:lower:]')"
other=0x00000000000000000000000000000000000000aa
cd "$work"
mkdir src
cat >src/T.sol <<'SOL'
// SPDX-License-Identifier: Apache-2.0
pragma solidity ^0.8.24;
contract Plain { uint256 public x; }
contract Owned {
    address public owner = msg.sender;
    address public pendingOwner;
    function transferOwnership(address to) external { require(msg.sender == owner); pendingOwner = to; }
}
contract Roles {
    event RoleGranted(bytes32 indexed role, address indexed account, address indexed sender);
    event RoleRevoked(bytes32 indexed role, address indexed account, address indexed sender);
    address public pending;
    constructor() { emit RoleGranted(0, msg.sender, msg.sender); }
    function grant(bytes32 r, address a) external { emit RoleGranted(r, a, msg.sender); }
    function revoke(bytes32 r, address a) external { emit RoleRevoked(r, a, msg.sender); }
    function pendingDefaultAdmin() external view returns (address, uint48) { return (pending, 5); }
    function begin(address a) external { pending = a; }
}
contract Proxy {
    constructor(bytes32 implSlot, address impl, bytes32 adminSlot, address admin) {
        assembly { sstore(implSlot, impl) sstore(adminSlot, admin) }
    }
}
SOL
printf '[profile.default]\nsrc="src"\nout="out"\n' >foundry.toml
printf 'out/\ncache/\n*.json\nanvil.log\nlog\n' >.gitignore
git init -q; git add -A; git -c user.name=t -c user.email=t@example.invalid commit -qm t
head="$(git rev-parse HEAD)"
deploy() { # name args... -> sets address tx
  local out name="$1"; shift
  out="$(forge create "src/T.sol:$name" --rpc-url "$EVM_RPC_URL" --from "$me" --unlocked --broadcast --json ${1:+--constructor-args "$@"} 2>/dev/null)"
  address="$(jq -r .deployedTo <<<"$out")"; tx="$(jq -r .transactionHash <<<"$out")"
}
mine() { cast rpc --rpc-url "$EVM_RPC_URL" anvil_mine 0x40 >/dev/null; }
send() { cast send --rpc-url "$EVM_RPC_URL" --unlocked --from "$me" "$@" >/dev/null; mine; }
file() { # name address tx [commit]
  jq -n --arg n "$1" --arg a "$2" --arg t "$3" --arg c "${4-$head}" '{chain:31337,commit:$c,transactions:[{transactionType:"CREATE",contractName:$n,contractAddress:$a,hash:$t}]}' >b.json
}
n=0
expect() { # 0|1 pattern command...
  local want="$1" pattern="$2" code=0; shift 2
  "$@" >log 2>&1 </dev/null || code=$?
  n=$((n + 1))
  if [[ "$code" != "$want" ]] || ! grep -qE "$pattern" log; then echo "not ok $n: exit $code, wanted $want and /$pattern/" >&2; cat log >&2; exit 1; fi
  echo "ok $n $pattern"
}
record() { EXPECTED_CONTROL="$1" bash "$registry" record b.json net d; }
verify() { bash "$registry" verify d/net.json; }

deploy Owned; mine; file Owned "$address" "$tx"
expect 1 "> owner $me" record '{"Owned":{}}' # an Ownable contract is not "no roles"
expect 1 "no entry for Owned" record '{}'
expect 1 "unknown key" record "{\"Owned\":{\"Owner\":\"$me\"}}"
expect 0 "wrote" record "{\"Owned\":{\"owner\":\"$me\"}}"
expect 0 "PASS .*matches on" verify
if grep -q "exactly" log; then echo "not ok: claims more than it checked" >&2; exit 1; fi
send "$address" 'transferOwnership(address)' "$other"
expect 1 "> pendingOwner $other" verify # a transfer nobody recorded
file Owned "$address" "$tx" 0123456; expect 1 "built from commit" record "{\"Owned\":{\"owner\":\"$me\"}}"
file Owned "$address" "$tx" "";      expect 1 "built from commit" record "{\"Owned\":{\"owner\":\"$me\"}}"

deploy Roles; mine; file Roles "$address" "$tx"
good="{\"Roles\":{\"roles\":{\"DEFAULT_ADMIN_ROLE\":[\"$(tr 'a-f' 'A-F' <<<"${me#0x}" | sed 's/^/0x/')\"]}}}"
expect 1 "> role 0x0" record '{"Roles":{}}'
expect 0 "wrote" record "$good"
expect 0 "PASS" verify
send "$address" 'grant(bytes32,address)' "$(cast keccak MINTER_ROLE)" "$other"; expect 1 "> role .*$other" verify
send "$address" 'revoke(bytes32,address)' "$(cast keccak MINTER_ROLE)" "$other"; expect 0 "PASS" verify
send "$address" 'begin(address)' "$other"; expect 1 "> pendingDefaultAdmin $other" verify

deploy Plain; mine; file Plain "$address" "$tx"; impl="$address"
expect 0 "wrote" record '{"Plain":{}}'
expect 0 "PASS" verify
deploy Owned; admin="$(tr '[:upper:]' '[:lower:]' <<<"$address")"; impl="$(tr '[:upper:]' '[:lower:]' <<<"$impl")"
for slots in "0x360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc 0xb53127684a568b3173ae13b9f8a6016e243e63b6e8ee1178d6a717850b5d6103" \
  "0x7050c9e0f4ca769c69bd3a8ef740bc37934f8e2c036e5a723fd8ee048ed3f8c3 0x10d6a54a4754c8869d6886b5f5d7fbfa5b4522237ea5c60d11bc4e7a1ff9390b"; do
  read -r implslot adminslot <<<"$slots"
  deploy Proxy "$implslot" "$impl" "$adminslot" "$admin"; mine; file Proxy "$address" "$tx"
  expect 1 "> proxyAdmin $admin" record "{\"Proxy\":{\"implementation\":\"$impl\"}}"
  expect 1 "> proxyAdminOwner $me" record "{\"Proxy\":{\"implementation\":\"$impl\",\"proxyAdmin\":\"$admin\"}}"
  expect 0 "wrote" record "{\"Proxy\":{\"implementation\":\"$impl\",\"proxyAdmin\":\"$admin\",\"proxyAdminOwner\":\"$me\"}}"
  expect 0 "PASS" verify
  code="$(cast code --rpc-url "$EVM_RPC_URL" "$impl")"
  cast rpc --rpc-url "$EVM_RPC_URL" anvil_setCode "$impl" 0x6001 >/dev/null; mine; expect 1 "implementation code hash differs" verify
  cast rpc --rpc-url "$EVM_RPC_URL" anvil_setCode "$impl" "$code" >/dev/null; mine
done
jq --arg a "$admin" '.transactions[0].additionalContracts=[{contractName:"Owned",address:$a}]' b.json >b2.json; mv b2.json b.json
expect 1 "no entry for Owned" record '{"Proxy":{"implementation":"'"$impl"'","proxyAdmin":"'"$admin"'","proxyAdminOwner":"'"$me"'"}}'

# An unknown transaction must fail at once, not wait for it to appear.
file Plain "$impl" "0x$(printf '1%.0s' {1..64})"
start=$SECONDS
expect 1 "no receipt" record '{"Plain":{}}'
((SECONDS - start < 20)) || { echo "not ok: waited $((SECONDS - start))s" >&2; exit 1; }
# An RPC that stops answering is a failure, never "nothing found".
deploy Plain; mine; file Plain "$address" "$tx"; record '{"Plain":{}}' >/dev/null
EVM_RPC_URL="http://127.0.0.1:1" expect 1 "." verify
echo "all $n checks passed"
