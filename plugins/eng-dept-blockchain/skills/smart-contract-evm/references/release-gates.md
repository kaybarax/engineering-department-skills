# Release gates

Each gate needs evidence (command, exit code, output) in the release record. A failed gate stops the release.

| # | Gate | Evidence | Who |
|---|---|---|---|
| 1 | Clean commit, `scripts/verify.sh` passes, CI fuzz profile passes | output, commit id | agent |
| 2 | Slither: no medium or high left; each accepted lower finding has a written reason | report | agent, reviewer |
| 3 | Threat model and role table reviewed | document | human |
| 4 | Fork rehearsal on current production state | transcript | agent |
| 5 | Testnet deployment, `record` and `verify` pass, pause and unpause exercised, monitoring saw it | registry file | agent after approval |
| 6 | Independent audit of **this** commit; every finding closed or accepted in writing | report | auditor, owner |
| 7 | Any change after the audit is re-reviewed; bytecode equals the audited build | code hash | human |
| 8 | Mainnet package reviewed; go/no-go recorded | package | owner |
| 9 | Person signs and broadcasts | tx hash | signer |
| 10 | `record` and `verify` on mainnet, source verified, alerts live | registry file | agent (read-only) |

Value at risk decides the audit depth. "No audit" is a decision for the owner, recorded with the maximum value the contract may hold and enforced by a cap in the code; the agent does not make it.

## Gate 4: fork rehearsal

First simulate against the real chain (production checks apply, nothing is sent):

```bash
forge script script/Deploy.s.sol --rpc-url target --sender <deployer> -vvvv      # EVM_RPC_URL = production
```

Then rehearse transactions on a local fork that carries chain ID 31337, so nothing signed there is valid on the real chain and the broadcast files cannot be mistaken for a release:

```bash
anvil --fork-url "$EVM_RPC_URL" --chain-id 31337 --port 8546 --auto-impersonate &
export EVM_RPC_URL=http://127.0.0.1:8546; [ "$(cast chain-id --rpc-url "$EVM_RPC_URL")" = 31337 ]
cast rpc --rpc-url "$EVM_RPC_URL" anvil_setBalance <deployer> 0x56bc75e2d63100000
forge script script/Deploy.s.sol --rpc-url target --unlocked --sender <deployer> --broadcast
```

Run the user journeys, pause, role change and, if upgradeable, the upgrade with `cast send --unlocked --from <multisig>` against this endpoint only. Contracts that put the chain ID in a signature domain behave differently here. Some chain features (precompiles, sequencer fees, predeploys) are missing on a fork: those need the testnet.

## Gate 8: mainnet package

- commit, compiler settings, bytecode hash, audit report hash
- `forge script ... --sender <deployer>` simulation output (no `--broadcast`), and `broadcast/**/dry-run/run-latest.json`
- constructor arguments decoded, owners and threshold of each multisig read on chain, every address with its source URL and `chain-check.mjs` result
- expected control JSON, expected cost with a fee from `eth_maxPriorityFeePerGas`, rollback plan, people on call

For a Safe: produce the transaction as `to`, `value`, `data`, `operation`. Signers decode the data themselves and compare the Safe transaction hash computed independently of the web interface.

## Gate 9: the signer's commands

Run by the person, on their machine, with a hardware wallet:

```bash
git checkout <audited commit> && bash scripts/record-build.sh <Contract>     # clean tree, fresh build, writes the build record
export MAINNET_RELEASE="<chainId>:<audited commit>"                         # typed from the approved package, not from git
forge script script/Deploy.s.sol --rpc-url target --ledger --sender <deployer> --broadcast --slow
```

## Gate 10 source verification

```bash
forge verify-contract --chain <chainId> --watch --guess-constructor-args <address> src/<File>.sol:<Name>
forge verify-contract --chain <chainId> --verifier sourcify <address> src/<File>.sol:<Name>
```

Set `sourceVerified` in the registry only after the explorer shows the match.
