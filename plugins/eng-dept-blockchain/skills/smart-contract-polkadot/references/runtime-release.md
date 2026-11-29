# Runtime upgrade release

| # | Gate | Who |
|---|---|---|
| 1 | `RELEASE=1 scripts/verify.d/50-pallets.sh` passes on a clean commit; weights benchmarked on reference hardware | agent |
| 2 | `try-runtime on-runtime-upgrade --blocktime <ms> --checks=all` passes on a fresh snapshot of the target chain | agent |
| 3 | Fork rehearsal: run the upgrade on a local fork of the chain (for example Chopsticks), then call each extrinsic, the pause and a claim | agent |
| 4 | Testnet: upgraded through the same governance path; indexer and wallets decode the new metadata | agent after approval |
| 5 | Audit of this commit; findings closed or accepted in writing | auditor, owner |
| 6 | Deterministic build (srtool or the project's equivalent) reproduced by a second person; same blake2-256 hash | reviewer |
| 7 | Call data and hash published for voters, who check them independently | owner |
| 8 | People submit, vote, and apply the authorized upgrade | governance |
| 9 | After enactment: `spec_version`, code hash, `StorageVersion` and `try_state` checked at a finalized block; registry updated | agent (read-only) |

Checks that are often missed:

- `spec_version` raised; `transaction_version` raised if any call index or argument changed.
- Metadata diff reviewed for removed or renumbered calls, events, errors and storage.
- The migration is in the runtime's migrations tuple and is removed in the release after next, not immediately.
- Pause works on the fork after the upgrade, not only before.
- Wasm size and proof size are inside the parachain limits.
