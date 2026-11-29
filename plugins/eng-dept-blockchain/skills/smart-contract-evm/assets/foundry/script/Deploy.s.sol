// SPDX-License-Identifier: Apache-2.0
pragma solidity ^0.8.24;

import {Script, console2} from "forge-std/Script.sol";
import {VmSafe} from "forge-std/Vm.sol";
import {PullPaymentVault} from "../src/PullPaymentVault.sol";

/// Never reads a private key. Signer comes from the CLI: --account (test networks), --ledger, or a Safe.
/// Simulating (no --broadcast) sends nothing; it writes only broadcast/**/dry-run and cache/.
/// Broadcasting to a chain outside TEST_CHAINS needs MAINNET_RELEASE="<chainId>:<git commit>", set by
/// the person signing. The commit is compared with the one scripts/record-build.sh built from a clean tree,
/// and the creation code in this script with the code that was built then. This is a tripwire against
/// accidents, not access control: the real control is that the agent has no mainnet signer.
contract Deploy is Script {
    error MainnetReleaseNotConfirmed(uint256 chainId);
    error BuildDiffersFromRecord();
    error RawPrivateKeyInEnvironment();
    error PrivilegedAddressIsEoa(string name, address value);
    error DeployerMustNotHoldRole(string name);
    error AdminDelayTooShort(uint256 delay);

    string internal constant RECORD = "out/release-build/PullPaymentVault.txt";

    /// Extend from the chain profile's `testnet: true` entries. Unknown chains count as production.
    function isTestChain(uint256 id) public pure virtual returns (bool) {
        return id == 31_337 || id == 80_002 || id == 84_532 || id == 11_155_111;
    }

    /// No code, or the 23-byte EIP-7702 designator (0xef0100 + address): one key controls the account.
    /// Code is not proof of a multisig: gate 3 checks owners and threshold.
    function _requireNotEoa(string memory name, address who) internal view {
        bytes memory code = who.code;
        if (code.length == 0 || (code.length >= 3 && code[0] == 0xef && code[1] == 0x01 && code[2] == 0x00)) {
            revert PrivilegedAddressIsEoa(name, who);
        }
    }

    function checkPrivileged(bool production, address deployer, address admin, address pauser, address operator)
        public
        view
    {
        if (production) {
            _requireNotEoa("CONTRACT_ADMIN", admin);
            _requireNotEoa("CONTRACT_PAUSER", pauser);
            _requireNotEoa("CONTRACT_OPERATOR", operator);
        }
        if (deployer == admin) revert DeployerMustNotHoldRole("CONTRACT_ADMIN");
        if (deployer == pauser) revert DeployerMustNotHoldRole("CONTRACT_PAUSER");
        if (deployer == operator) revert DeployerMustNotHoldRole("CONTRACT_OPERATOR");
    }

    /// @param record text written by scripts/record-build.sh
    /// @param confirmation MAINNET_RELEASE as typed by the signer
    /// @param creationCodeHash of the code this script would deploy
    function checkRelease(string memory record, string memory confirmation, bytes32 creationCodeHash) public view {
        bytes memory text = bytes(record);
        if (text.length < 40) revert BuildDiffersFromRecord();
        bytes memory commit = new bytes(40);
        for (uint256 i; i < 40; ++i) {
            commit[i] = text[i];
        }
        string memory expected = string.concat(string(commit), " PullPaymentVault ", vm.toString(creationCodeHash));
        if (keccak256(bytes(vm.trim(record))) != keccak256(bytes(expected))) revert BuildDiffersFromRecord();
        string memory release = string.concat(vm.toString(block.chainid), ":", string(commit));
        if (keccak256(bytes(confirmation)) != keccak256(bytes(release))) {
            revert MainnetReleaseNotConfirmed(block.chainid);
        }
    }

    function run() external returns (PullPaymentVault vault) {
        address admin = vm.envAddress("CONTRACT_ADMIN");
        address pauser = vm.envAddress("CONTRACT_PAUSER");
        address operator = vm.envAddress("CONTRACT_OPERATOR");
        uint256 adminDelay = vm.envUint("CONTRACT_ADMIN_DELAY_SECONDS");
        require(adminDelay <= type(uint48).max, "admin delay overflow");
        bool production = !isTestChain(block.chainid);

        checkPrivileged(production, msg.sender, admin, pauser, operator);
        if (production) {
            if (bytes(vm.envOr("PRIVATE_KEY", string(""))).length != 0) revert RawPrivateKeyInEnvironment();
            if (adminDelay < 1 days) revert AdminDelayTooShort(adminDelay);
            if (!vm.isContext(VmSafe.ForgeContext.ScriptDryRun)) {
                checkRelease(
                    vm.readFile(RECORD),
                    vm.envOr("MAINNET_RELEASE", string("")),
                    keccak256(type(PullPaymentVault).creationCode)
                );
            }
        }

        vm.startBroadcast();
        // forge-lint: disable-next-line(unsafe-typecast) bounded above
        vault = new PullPaymentVault(uint48(adminDelay), admin, pauser, operator);
        vm.stopBroadcast();

        require(vault.defaultAdmin() == admin, "admin mismatch");
        require(!vault.hasRole(vault.DEFAULT_ADMIN_ROLE(), msg.sender), "deployer is admin");
        console2.log("vault", address(vault));
    }
}
