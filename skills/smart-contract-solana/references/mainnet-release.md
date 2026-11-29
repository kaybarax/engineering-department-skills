# Mainnet release through a multisig

Evidence for each gate goes in the release record. A failed gate stops the release.

| # | Gate | Who |
|---|---|---|
| 1 | `scripts/verify.sh` passes on a clean commit | agent |
| 2 | Devnet rehearsal including one upgrade through a devnet multisig with the same threshold | agent after approval |
| 3 | Rehearsal against a local clone of mainnet accounts (`surfpool start`, or `solana-test-validator --url mainnet-beta --clone <account> --clone-upgradeable-program <program>`) | agent |
| 4 | Independent audit of this commit; findings closed or accepted in writing by the owner | auditor, owner |
| 5 | Verifiable build: hash recorded and reproduced on a second machine | agent, reviewer |
| 6 | Package reviewed, go/no-go recorded | owner |
| 7 | People sign and execute | multisig members |
| 8 | `program-registry.mjs record` and `verify`, verified-build record, alerts live | agent (read-only) |

## Gate 5

Set `[workspace.metadata.cli] solana = "x.y.z"` in the root `Cargo.toml` so the pinned build image is chosen, and use the same SBPF `--arch` as the tested build. Then run the tests again: they load this exact `target/deploy` file.

```bash
solana-verify build --arch v3
cargo test --workspace --locked
solana-verify get-executable-hash target/deploy/<name>.so
```

## First deployment (run by a person with a hardware wallet)

```bash
solana program deploy -u mainnet-beta --keypair usb://ledger --program-id <program-keypair> target/deploy/<name>.so
solana program set-upgrade-authority <PROGRAM_ID> -u mainnet-beta --upgrade-authority usb://ledger \
  --new-upgrade-authority <SQUADS_VAULT> --skip-new-upgrade-authority-signer-check
```

The vault is a PDA and cannot sign, which is why the check is skipped. That removes the protection against a typo, and a wrong address loses the program for ever. So: rehearse on devnet, have two people compare the address with the Squads interface, and use the **vault** address, not the multisig account. Squads v4 is `SQDS4ep65T869zMMBKyuUq6aD6EgTu8psMjkvj52pCf` according to its repository; on 2026-11-29 it existed on mainnet and its own upgrade authority was `none`. Check again.

Then call `initialize` in the same session with the role keys, and check the config account.

## Upgrade

1. A person writes the buffer and hands it to the vault:
   ```bash
   solana program write-buffer -u mainnet-beta --keypair usb://ledger target/deploy/<name>.so
   solana-verify get-buffer-hash -u mainnet-beta <BUFFER>      # must equal the gate 5 hash
   solana program set-buffer-authority <BUFFER> -u mainnet-beta --buffer-authority usb://ledger --new-buffer-authority <SQUADS_VAULT>
   ```
2. Members create the upgrade proposal in Squads; each member compares the buffer hash independently before approving.
3. After execution:
   ```bash
   solana-verify get-program-hash -u mainnet-beta <PROGRAM_ID>
   solana-verify export-pda-tx <repo-url> --program-id <PROGRAM_ID> --uploader <SQUADS_VAULT> --commit-hash <sha>   # unsigned; members approve it
   solana-verify remote submit-job -u mainnet-beta --program-id <PROGRAM_ID> --uploader <SQUADS_VAULT>
   ```

Check each flag with `--help` of the installed version.
