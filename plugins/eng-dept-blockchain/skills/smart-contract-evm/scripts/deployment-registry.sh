#!/usr/bin/env bash
# Record and verify deployments. Read-only on chain; needs cast (Foundry), jq and python3.
#   deployment-registry.sh record <broadcast/.../run-latest.json> <network> <deployments-dir>
#   deployment-registry.sh verify <deployments/network.json>
# Environment: EVM_RPC_URL; EXPECTED_CONTROL (JSON, record only). Optional: LOG_CHUNK (default 5000).
# EXPECTED_CONTROL names every deployed contract; {} means nobody may hold any of these:
#   {"Vault":{"roles":{"DEFAULT_ADMIN_ROLE":["0x.."]},"owner":"0x..","proxyAdmin":"0x..","proxyAdminOwner":"0x..","implementation":"0x.."},"Lib":{}}
# Keys: roles owner pendingOwner pendingDefaultAdmin authority implementation beacon beaconOwner proxyAdmin proxyAdminOwner.
# A key left out must be absent or zero on chain. AccessControlDefaultAdminRules also answers owner() with the
# default admin: list it under both. NOT checked: custom permission functions, the owners of a multisig,
# the inside of an authority contract, proxies with non-standard slots.
# Exit: 0 ok, 1 check failed, 2 wrong usage.
set -euo pipefail
usage() { sed -n '2,12p' "${BASH_SOURCE[0]}" >&2; exit 2; }
fail() { echo "FAIL: $*" >&2; exit 1; }
lower() { tr '[:upper:]' '[:lower:]'; }
for t in cast jq python3; do command -v "$t" >/dev/null || fail "$t is not installed"; done
: "${EVM_RPC_URL:?set EVM_RPC_URL}"
export LC_ALL=C
rpc=(--rpc-url "$EVM_RPC_URL")
KEYS='["roles","owner","pendingOwner","pendingDefaultAdmin","authority","implementation","beacon","beaconOwner","proxyAdmin","proxyAdminOwner"]'
SLOT_IMPL=0x360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc
SLOT_ADMIN=0xb53127684a568b3173ae13b9f8a6016e243e63b6e8ee1178d6a717850b5d6103
SLOT_BEACON=0xa3f0ad74e5423aebfd80d3ef4346578335a9a72aeaee59ff6cb3582b35133d50
# OpenZeppelin before EIP-1967: keccak256("org.zeppelinos.proxy.implementation") and (".admin").
SLOT_IMPL_LEGACY=0x7050c9e0f4ca769c69bd3a8ef740bc37934f8e2c036e5a723fd8ee048ed3f8c3
SLOT_ADMIN_LEGACY=0x10d6a54a4754c8869d6886b5f5d7fbfa5b4522237ea5c60d11bc4e7a1ff9390b

finalized_block() {
  local n
  n="$(cast rpc "${rpc[@]}" eth_getBlockByNumber finalized false | jq -er '.number')" || fail "this RPC does not serve the finalized block"
  cast to-dec "$n"
}

check_receipt() { # tx -> prints block number
  local receipt status block final
  # --async: answer now. Without it cast waits for an unknown hash and the check hangs.
  receipt="$(cast receipt "${rpc[@]}" --async --json "$1")" || fail "no receipt for $1"
  status="$(jq -r .status <<<"$receipt")"
  [[ "$status" == 0x1 || "$status" == 1 ]] || fail "transaction $1 reverted or has no status"
  block="$(jq -er .blockNumber <<<"$receipt")" || fail "no block number for $1"
  block="$(cast to-dec "$block")"
  final="$(finalized_block)" || exit 1
  ((block <= final)) || fail "block $block is not finalized yet (finalized: $final). Wait, do not reduce the check"
  echo "$block"
}

word_to_address() { # 32-byte word(s), or 0x -> address or none
  local w="${1#0x}"
  if [[ -z "$w" ]]; then echo none; return; fi
  [[ ${#w} -ge 64 ]] || fail "unreadable answer 0x$w"
  w="$(lower <<<"${w:0:64}")"
  [[ "${w:0:24}" == 000000000000000000000000 ]] || fail "answer is not an address: 0x$w"
  if [[ "${w:24}" == 0000000000000000000000000000000000000000 ]]; then echo none; else echo "0x${w:24}"; fi
}

view() { # address selector -> address or none. A revert means "no such function"; any other error stops the check.
  local out
  if out="$(cast rpc "${rpc[@]}" eth_call "{\"to\":\"$1\",\"data\":\"$2\"}" finalized 2>&1)"; then
    word_to_address "$(jq -r . <<<"$out")"
  elif grep -qiE 'revert|invalid ?(fe)? ?opcode|opcode ?not ?found|invalid ?jump|stack ?(under|over)flow|out of ?gas' <<<"$out"; then
    echo none
  else
    fail "eth_call $2 on $1: $out"
  fi
}

slot() { # address slot -> address or none
  local out
  out="$(cast rpc "${rpc[@]}" eth_getStorageAt "$1" "$2" finalized)" || fail "cannot read storage of $1"
  word_to_address "$(jq -r . <<<"$out")"
}

either() { # two readings of the same thing -> the one that is set
  if [[ "$1" == none ]]; then echo "$2"; elif [[ "$2" == none || "$1" == "$2" ]]; then echo "$1"; else fail "two different proxy slots are set: $1 $2"; fi
}

# Replays RoleGranted/RoleRevoked, so a holder nobody expected is found too.
actual_roles() { # address fromBlock -> lines "role <hash> <holder>"
  local from="$2" to last chunk="${LOG_CHUNK:-5000}" logs sig
  last="$(finalized_block)" || exit 1
  [[ "$last" =~ ^[0-9]+$ && "$from" =~ ^[0-9]+$ && "$chunk" =~ ^[1-9][0-9]*$ ]] || fail "bad block range"
  while ((from <= last)); do
    to=$((from + chunk - 1)); ((to <= last)) || to=$last
    for sig in 'RoleGranted(bytes32,address,address)' 'RoleRevoked(bytes32,address,address)'; do
      logs="$(cast logs "${rpc[@]}" --json --from-block "$from" --to-block "$to" --address "$1" "$sig")" \
        || fail "log query $from-$to failed; lower LOG_CHUNK or use another RPC"
      jq -r --arg s "${sig%%(*}" '.[] | [.blockNumber, .logIndex, $s, .topics[1], ("0x" + .topics[2][26:])] | @tsv' <<<"$logs"
    done
    from=$((to + 1))
  done | python3 -I -c '
import sys
rows = [l.split() for l in sys.stdin if l.strip()]
rows.sort(key=lambda r: (int(r[0], 0), int(r[1], 0)))
held = set()
for _, _, kind, role, who in rows:
    (held.add if kind == "RoleGranted" else held.discard)((role.lower(), who.lower()))
for role, who in sorted(held):
    print("role", role, who)'
}

actual_control() { # address fromBlock -> sorted lines "<key> <value>"
  local a="$1" key value beacon admin impl
  actual_roles "$a" "$2" || exit 1
  beacon="$(slot "$a" "$SLOT_BEACON")" || exit 1
  impl="$(slot "$a" "$SLOT_IMPL")" || exit 1
  value="$(slot "$a" "$SLOT_IMPL_LEGACY")" || exit 1
  impl="$(either "$impl" "$value")" || exit 1
  admin="$(slot "$a" "$SLOT_ADMIN")" || exit 1
  value="$(slot "$a" "$SLOT_ADMIN_LEGACY")" || exit 1
  admin="$(either "$admin" "$value")" || exit 1
  [[ "$impl" == none ]] || echo "implementation $impl"
  [[ "$beacon" == none ]] || echo "beacon $beacon"
  [[ "$admin" == none ]] || echo "proxyAdmin $admin"
  for key in owner:0x8da5cb5b pendingOwner:0xe30c3978 pendingDefaultAdmin:0xcf6eefb7 authority:0xbf7e214f; do
    value="$(view "$a" "${key#*:}")" || exit 1
    [[ "$value" == none ]] || echo "${key%%:*} $value"
  done
  if [[ "$beacon" != none ]]; then
    value="$(view "$beacon" 0x8da5cb5b)" || exit 1
    [[ "$value" == none ]] || echo "beaconOwner $value"
  fi
  if [[ "$admin" != none ]]; then
    value="$(view "$admin" 0x8da5cb5b)" || exit 1
    [[ "$value" == none ]] || echo "proxyAdminOwner $value"
  fi
}

expected_control() { # control JSON -> lines "<key> <value>"
  local role who id
  jq -e --argjson k "$KEYS" '(type=="object") and ((keys - $k) | length == 0)
    and ((.roles // {}) | type=="object" and all(.[]; type=="array" and all(.[]; test("^0x[0-9a-fA-F]{40}$"))))
    and (del(.roles) | all(.[]; type=="string" and test("^0x[0-9a-fA-F]{40}$")))' <<<"$1" >/dev/null \
    || fail "expected control is malformed or has an unknown key: $1"
  jq -r 'del(.roles) | to_entries[] | select(.value | test("^0x0{40}$") | not) | "\(.key) \(.value | ascii_downcase)"' <<<"$1"
  while IFS=$'\t' read -r -u 3 role who; do # own descriptor: a tool in the loop must not eat the list
    [[ -n "$role" ]] || continue
    if [[ "$role" == DEFAULT_ADMIN_ROLE ]]; then id="0x$(printf '0%.0s' {1..64})"; elif [[ "$role" =~ ^0x[0-9a-fA-F]{64}$ ]]; then id="$(lower <<<"$role")"; else id="$(cast keccak "$role")" || exit 1; fi
    echo "role $id $(lower <<<"$who")"
  done 3<<<"$(jq -r '(.roles // {}) | to_entries[] | .key as $k | .value[] | [$k, .] | @tsv' <<<"$1")"
}

check_control() { # address fromBlock control-JSON
  local expected actual
  expected="$(expected_control "$3" | sort)" || exit 1
  actual="$(actual_control "$1" "$2" | sort)" || exit 1
  if [[ "$expected" != "$actual" ]]; then
    diff <(echo "$expected") <(echo "$actual") >&2 || true
    fail "$1 is controlled differently from what is expected (< expected, > on chain)"
  fi
  echo "PASS $1 matches on: AccessControl holders, pending default admin, owner, pending owner, authority, implementation, beacon, proxy admin and its owner"
}

code_hash() { # address -> code hash; an empty account fails
  local h
  h="$(cast codehash "${rpc[@]}" --block finalized "$1")" || fail "cannot read code of $1"
  [[ "$h" =~ ^0x[0-9a-f]{64}$ && "$h" != 0xc5d2460186f7233c927e7db2dcc703c0e500b653ca82273b7bfad8045d85a470 && ! "$h" =~ ^0x0+$ ]] || fail "$1 has no code"
  echo "$h"
}

case "${1:-}" in
record)
  [[ $# -eq 4 ]] || usage
  : "${EXPECTED_CONTROL:?set EXPECTED_CONTROL: one entry per deployed contract}"
  chain="$(cast chain-id "${rpc[@]}")"
  [[ "$(jq -r .chain "$2")" == "$chain" ]] || fail "broadcast file is for another chain than the RPC ($chain)"
  commit="$(git rev-parse HEAD)"
  [[ -z "$(git ls-files -v | grep '^[a-zS]' || true)" ]] || fail "Git is told to ignore changes of some files (git ls-files -v); the registry must point at a commit"
  [[ -z "$(git -c core.fsmonitor=false status --porcelain --untracked-files=no --ignore-submodules=none)" ]] || fail "working tree has changes; the registry must point at a commit"
  built="$(jq -r '.commit // empty' "$2")"
  [[ ${#built} -ge 7 && "$commit" == "$built"* ]] || fail "the broadcast was built from commit '${built:-unknown}', HEAD is $commit; check out the commit that was deployed"
  out='[]'
  list="$(jq -r '.transactions[] | .hash as $h
    | (select(.transactionType=="CREATE" or .transactionType=="CREATE2") | [.contractName, .contractAddress, $h]),
      ((.additionalContracts // [])[] | [(.contractName // .address), .address, $h]) | @tsv' "$2")" || fail "cannot read $2"
  [[ -n "$list" ]] || fail "no contract creation in $2"
  while IFS=$'\t' read -r -u 3 name address tx; do
    control="$(jq -ec --arg n "$name" --arg a "$(lower <<<"$address")" '.[$n] // .[$a] // empty' <<<"$EXPECTED_CONTROL")" \
      || fail "EXPECTED_CONTROL has no entry for $name ($address); use {} only if nobody controls it"
    block="$(check_receipt "$tx")" || exit 1
    hash="$(code_hash "$address")" || exit 1
    check_control "$address" "$block" "$control"
    impl="$(jq -r '.implementation // empty' <<<"$control")"
    implhash=null
    if [[ -n "$impl" ]]; then implhash="\"$(code_hash "$impl")\"" || exit 1; fi
    out="$(jq --arg n "$name" --arg a "$address" --arg t "$tx" --argjson b "$block" --arg h "$hash" --argjson i "$implhash" --argjson control "$control" \
      '. + [{contractName:$n,address:$a,deployTxHash:$t,blockNumber:$b,codeHash:$h,implementationCodeHash:$i,abiPath:("out/"+$n+".sol/"+$n+".json"),sourceVerified:false,control:$control}]' <<<"$out")"
  done 3<<<"$list"
  mkdir -p "$4"
  tmp="$(mktemp "$4/.registry.XXXXXX")"
  jq -n --arg n "$3" --argjson c "$chain" --arg g "$commit" --arg d "$(date -u +%Y-%m-%dT%H:%M:%SZ)" --argjson x "$out" \
    '{network:$n,chainId:$c,gitCommit:$g,recordedAt:$d,contracts:$x}' >"$tmp"
  mv "$tmp" "$4/$3.json"
  echo "wrote $4/$3.json"
  ;;
verify)
  [[ $# -eq 2 ]] || usage
  [[ "$(cast chain-id "${rpc[@]}")" == "$(jq -r .chainId "$2")" ]] || fail "wrong chain"
  count="$(jq '.contracts|length' "$2")"
  ((count > 0)) || fail "registry lists no contracts"
  for ((i = 0; i < count; i++)); do
    c="$(jq -c ".contracts[$i]" "$2")"
    addr="$(jq -r .address <<<"$c")"
    block="$(check_receipt "$(jq -r .deployTxHash <<<"$c")")" || exit 1
    hash="$(code_hash "$addr")" || exit 1
    [[ "$hash" == "$(jq -r .codeHash <<<"$c")" ]] || fail "$addr code hash differs from the registry"
    # Registries written before `control` existed hold only roles; everything else must then be absent.
    control="$(jq -ec '.control // (if .roles then {roles} else empty end)' <<<"$c")" || fail "$addr has no control entry; record it again"
    impl="$(jq -r '.implementation // empty' <<<"$control")"
    if [[ -n "$impl" ]]; then
      hash="$(code_hash "$impl")" || exit 1
      [[ "$hash" == "$(jq -r .implementationCodeHash <<<"$c")" ]] || fail "$addr implementation code hash differs from the registry"
    fi
    echo "PASS $addr code hash and finality"
    check_control "$addr" "$block" "$control"
  done
  ;;
*) usage ;;
esac
