// SPDX-License-Identifier: Apache-2.0
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {Deploy} from "../script/Deploy.s.sol";
import {PullPaymentVault} from "../src/PullPaymentVault.sol";

/// The production checks of Deploy.s.sol, run with production chain IDs inside the test EVM. Sends nothing.
contract DeployTest is Test {
    Deploy internal deploy;
    address internal admin = address(0xAD01);
    address internal pauser = address(0xBA02);
    address internal operator = address(0x0B03);
    bytes32 internal constant CODE_HASH = keccak256(type(PullPaymentVault).creationCode);

    function setUp() public {
        deploy = new Deploy();
        vm.chainId(137);
        for (uint256 i; i < 3; ++i) {
            vm.etch([admin, pauser, operator][i], hex"6001");
        }
    }

    function _check() internal view {
        deploy.checkPrivileged(true, address(0xDE), admin, pauser, operator);
    }

    function test_ContractsPass() public view {
        _check();
    }

    function test_RevertWhen_AnyPrivilegedAddressIsAnEoaOrDelegatedEoa() public {
        address[3] memory who = [admin, pauser, operator];
        string[3] memory names = ["CONTRACT_ADMIN", "CONTRACT_PAUSER", "CONTRACT_OPERATOR"];
        for (uint256 i; i < 3; ++i) {
            vm.etch(who[i], "");
            vm.expectRevert(abi.encodeWithSelector(Deploy.PrivilegedAddressIsEoa.selector, names[i], who[i]));
            _check();
            // EIP-7702: an EOA that points at code. code.length is 23, but one key still controls it.
            vm.etch(who[i], abi.encodePacked(hex"ef0100", address(0xBEEF)));
            vm.expectRevert(abi.encodeWithSelector(Deploy.PrivilegedAddressIsEoa.selector, names[i], who[i]));
            _check();
            vm.etch(who[i], hex"6001");
        }
    }

    function test_RevertWhen_DeployerHoldsARole() public {
        address[3] memory who = [admin, pauser, operator];
        string[3] memory names = ["CONTRACT_ADMIN", "CONTRACT_PAUSER", "CONTRACT_OPERATOR"];
        for (uint256 i; i < 3; ++i) {
            vm.expectRevert(abi.encodeWithSelector(Deploy.DeployerMustNotHoldRole.selector, names[i]));
            deploy.checkPrivileged(false, who[i], admin, pauser, operator);
        }
    }

    function test_TestChainsAcceptEoas() public {
        vm.etch(pauser, "");
        deploy.checkPrivileged(false, address(0xDE), admin, pauser, operator);
    }

    function test_UnknownChainsAreProduction() public view {
        assertFalse(deploy.isTestChain(1));
        assertFalse(deploy.isTestChain(137));
        assertFalse(deploy.isTestChain(8453));
        assertFalse(deploy.isTestChain(424_242));
    }

    function test_ReleaseMustNameTheCommitThatWasBuilt() public {
        string memory commit = "1111111111111111111111111111111111111111";
        string memory record = string.concat(commit, " PullPaymentVault ", vm.toString(CODE_HASH));
        deploy.checkRelease(record, string.concat("137:", commit), CODE_HASH);

        // The signer names another commit than the one that was built.
        vm.expectRevert(abi.encodeWithSelector(Deploy.MainnetReleaseNotConfirmed.selector, 137));
        deploy.checkRelease(record, "137:2222222222222222222222222222222222222222", CODE_HASH);
        // Another chain, or no confirmation.
        vm.expectRevert(abi.encodeWithSelector(Deploy.MainnetReleaseNotConfirmed.selector, 137));
        deploy.checkRelease(record, string.concat("8453:", commit), CODE_HASH);
        vm.expectRevert(abi.encodeWithSelector(Deploy.MainnetReleaseNotConfirmed.selector, 137));
        deploy.checkRelease(record, "", CODE_HASH);
        // The source changed after the record was written.
        vm.expectRevert(Deploy.BuildDiffersFromRecord.selector);
        deploy.checkRelease(record, string.concat("137:", commit), bytes32(uint256(1)));
        // No record, a short commit, trailing text.
        string[3] memory bad = ["", "1111111 PullPaymentVault 0x00", string.concat(record, " dirty")];
        for (uint256 i; i < 3; ++i) {
            vm.expectRevert(Deploy.BuildDiffersFromRecord.selector);
            deploy.checkRelease(bad[i], string.concat("137:", commit), CODE_HASH);
        }
    }
}
