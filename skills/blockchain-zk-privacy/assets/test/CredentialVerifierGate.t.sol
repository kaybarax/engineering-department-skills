// SPDX-License-Identifier: Apache-2.0
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {IAccessControl} from "@openzeppelin/contracts/access/IAccessControl.sol";
import {Pausable} from "@openzeppelin/contracts/utils/Pausable.sol";
import {CredentialVerifierGate, IHonkVerifier} from "../contracts/CredentialVerifierGate.sol";
import {HonkVerifier} from "../contracts/generated/Verifier.sol";

/// Uses a real proof from scripts/make-proof-fixture.sh. No mock verifier: a mock would hide an input-order bug.
contract CredentialVerifierGateTest is Test {
    uint256 internal constant FIELD = 21888242871839275222246405745257275088548364400416034343698204186575808495617;
    bytes32 internal constant ACTION = keccak256("demo.claim");
    // The proof is bound to the gate address, so the gate is deployed at a fixed one.
    address internal constant GATE = address(0x6A7E);
    uint256 internal constant EPOCH = 5;
    address internal constant RECIPIENT = address(0xbeef);

    CredentialVerifierGate internal gate;
    bytes internal proof;
    bytes32 internal root;
    bytes32 internal nullifier;

    function setUp() public {
        vm.chainId(31_337);
        vm.warp(EPOCH * 1 days + 1);
        HonkVerifier verifier = new HonkVerifier();
        deployCodeTo(
            "CredentialVerifierGate.sol:CredentialVerifierGate",
            abi.encode(
                IHonkVerifier(address(verifier)),
                ACTION,
                uint64(18),
                uint256(1 days),
                uint256(1 hours),
                uint48(2 days),
                address(0xAD),
                address(0xBA),
                address(0xCC)
            ),
            GATE
        );
        gate = CredentialVerifierGate(GATE);
        proof = vm.readFileBinary("test/fixture/proof");
        bytes memory inputs = vm.readFileBinary("test/fixture/public_inputs");
        assertEq(inputs.length, 6 * 32, "public input count changed");
        bytes32[6] memory p = abi.decode(inputs, (bytes32[6]));
        root = p[0];
        nullifier = p[4];
        assertEq(uint256(p[1]), 18);
        assertEq(uint256(p[2]), EPOCH);
        assertEq(uint256(p[3]), gate.SCOPE_HASH(), "fixture was made for another scope");
        assertEq(uint256(p[5]), uint256(uint160(RECIPIENT)));
        vm.prank(address(0xCC));
        gate.publishRoot(root);
    }

    function _consume() internal {
        gate.consume(proof, root, EPOCH, nullifier, RECIPIENT);
    }

    function test_ValidProofIsAcceptedOnce() public {
        vm.expectEmit(address(gate));
        emit CredentialVerifierGate.ProofVerified(nullifier, RECIPIENT, EPOCH);
        _consume();
        vm.expectRevert(abi.encodeWithSelector(CredentialVerifierGate.NullifierAlreadyUsed.selector, nullifier));
        _consume();
    }

    function test_RevertWhen_RecipientChanged() public {
        vm.expectRevert();
        gate.consume(proof, root, EPOCH, nullifier, address(0xBAD));
        assertFalse(gate.nullifierUsed(nullifier));
    }

    function test_RevertWhen_NullifierChangedOrAliased() public {
        vm.expectRevert();
        gate.consume(proof, root, EPOCH, bytes32(uint256(nullifier) ^ 1), RECIPIENT);
        _consume();
        // nullifier + FIELD is the same field element and must not be a second use.
        vm.expectRevert(CredentialVerifierGate.NotCanonical.selector);
        gate.consume(proof, root, EPOCH, bytes32(uint256(nullifier) + FIELD), RECIPIENT);
    }

    function test_RevertWhen_ProofTampered() public {
        proof[proof.length / 2] ^= 0x01;
        vm.expectRevert();
        _consume();
    }

    function test_RevertWhen_RootUnknownExpiredOrRevoked() public {
        bytes32 other = bytes32(uint256(root) ^ 1);
        vm.expectRevert(abi.encodeWithSelector(CredentialVerifierGate.UnknownOrExpiredRoot.selector, other));
        gate.consume(proof, other, EPOCH, nullifier, RECIPIENT);

        vm.warp(block.timestamp + 1 hours + 1);
        vm.expectRevert(abi.encodeWithSelector(CredentialVerifierGate.UnknownOrExpiredRoot.selector, root));
        _consume();

        vm.startPrank(address(0xCC));
        gate.publishRoot(root);
        gate.revokeRoot(root);
        vm.stopPrank();
        vm.expectRevert(abi.encodeWithSelector(CredentialVerifierGate.UnknownOrExpiredRoot.selector, root));
        _consume();
    }

    function test_RevertWhen_EpochStaleOrFuture() public {
        vm.expectRevert(abi.encodeWithSelector(CredentialVerifierGate.StaleEpoch.selector, EPOCH + 1, EPOCH));
        gate.consume(proof, root, EPOCH + 1, nullifier, RECIPIENT);
        vm.warp((EPOCH + 2) * 1 days);
        vm.prank(address(0xCC));
        gate.publishRoot(root);
        vm.expectRevert(abi.encodeWithSelector(CredentialVerifierGate.StaleEpoch.selector, EPOCH, EPOCH + 2));
        _consume();
    }

    function test_RevertWhen_Paused() public {
        vm.prank(address(0xBA));
        gate.pause();
        vm.expectRevert(Pausable.EnforcedPause.selector);
        _consume();
    }

    function test_RevertWhen_StrangerPublishesRoot() public {
        bytes32 role = gate.ROOT_PUBLISHER_ROLE();
        vm.expectRevert(
            abi.encodeWithSelector(IAccessControl.AccessControlUnauthorizedAccount.selector, address(this), role)
        );
        gate.publishRoot(root);
    }
}
