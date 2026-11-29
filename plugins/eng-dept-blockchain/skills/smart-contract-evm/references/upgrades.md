# Upgradeable contracts

Only after approval. Upgrade authority is the largest risk in the system: a timelock behind a multisig holds it, never an EOA.

Required:

1. Implementation constructor calls `_disableInitializers()`:
   ```solidity
   /// @custom:oz-upgrades-unsafe-allow constructor
   constructor() {
       _disableInitializers();
   }
   ```
   The static check below does **not** notice if this line is missing (tested with upgrades-core 1.48.0), so add the test:
   ```solidity
   vm.expectRevert(Initializable.InvalidInitialization.selector);
   implementation.initialize(admin, upgrader);
   ```
2. Deploy the proxy with the initializer call in its constructor data (`new ERC1967Proxy(impl, abi.encodeCall(...))`). Two transactions can be front-run.
3. ERC-7201 namespaced storage. Get the slot with `cast index-erc7201 <namespace>`; do not compute it by hand. With namespaces, storage gaps are not needed.
4. `_authorizeUpgrade` restricted to an upgrader role, with a test that others are refused.
5. Layout check in CI. In `foundry.toml`: `build_info = true`, `extra_output = ["storageLayout"]`. Mark the new version with `/// @custom:oz-upgrades-from VaultV1` and keep the old source.
   ```bash
   forge clean && forge build
   npx @openzeppelin/upgrades-core@1.48.0 validate out/build-info
   ```
   It exits 1 if a variable is inserted, removed or retyped. "0 contracts detected" is a failure: check the output lists both versions.
6. Fork rehearsal: upgrade the real proxy on a fork through the real timelock, compare reads before and after, then run the tests of the previous version.
7. The upgrade is a release: every gate in [release-gates.md](release-gates.md) applies again.

Check a live proxy: `cast implementation <proxy>` and `cast admin <proxy>` (both take `--rpc-url`), then verify the implementation's code hash.
