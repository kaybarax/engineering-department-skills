// SPDX-License-Identifier: Apache-2.0
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {IAccessControl} from "@openzeppelin/contracts/access/IAccessControl.sol";
import {Pausable} from "@openzeppelin/contracts/utils/Pausable.sol";
import {PullPaymentVault} from "../src/PullPaymentVault.sol";

/// Re-enters withdraw() while receiving. `reentered` proves the attack path actually ran.
contract Reenterer {
    PullPaymentVault internal immutable VAULT;
    bool public reentered;
    bool public reentrySucceeded;

    constructor(PullPaymentVault vault) {
        VAULT = vault;
    }

    function attack() external {
        VAULT.withdraw(payable(address(this)));
    }

    receive() external payable {
        reentered = true;
        (reentrySucceeded,) = address(VAULT).call(abi.encodeCall(VAULT.withdraw, (payable(address(this)))));
    }
}

contract RejectsEther {
    function withdrawTo(PullPaymentVault vault, address payable to) external {
        vault.withdraw(to);
    }
}

contract PullPaymentVaultTest is Test {
    PullPaymentVault internal vault;
    address internal admin = makeAddr("admin");
    address internal pauser = makeAddr("pauser");
    address internal operator = makeAddr("operator");
    address internal alice = makeAddr("alice");
    address internal mallory = makeAddr("mallory");

    function setUp() public {
        vault = new PullPaymentVault(2 days, admin, pauser, operator);
        vm.deal(operator, type(uint128).max);
    }

    function _credit(address who, uint256 amount) internal {
        vm.prank(operator);
        vault.credit{value: amount}(who);
    }

    function test_DeployerHoldsNoRole() public view {
        assertFalse(vault.hasRole(vault.DEFAULT_ADMIN_ROLE(), address(this)));
        assertFalse(vault.hasRole(vault.PAUSER_ROLE(), address(this)));
        assertFalse(vault.hasRole(vault.OPERATOR_ROLE(), address(this)));
        assertEq(vault.defaultAdmin(), admin);
        assertEq(vault.defaultAdminDelay(), 2 days);
    }

    function test_RevertWhen_ConstructorGetsZeroAddress() public {
        vm.expectRevert(PullPaymentVault.ZeroAddress.selector);
        new PullPaymentVault(2 days, admin, address(0), operator);
        vm.expectRevert(PullPaymentVault.ZeroAddress.selector);
        new PullPaymentVault(2 days, admin, pauser, address(0));
    }

    function test_RevertWhen_NonOperatorCredits() public {
        vm.deal(mallory, 1 ether);
        bytes32 role = vault.OPERATOR_ROLE();
        vm.expectRevert(abi.encodeWithSelector(IAccessControl.AccessControlUnauthorizedAccount.selector, mallory, role));
        vm.prank(mallory);
        vault.credit{value: 1}(mallory);
    }

    function test_RevertWhen_NonPauserPauses() public {
        bytes32 role = vault.PAUSER_ROLE();
        vm.expectRevert(abi.encodeWithSelector(IAccessControl.AccessControlUnauthorizedAccount.selector, mallory, role));
        vm.prank(mallory);
        vault.pause();
    }

    function test_RevertWhen_PauserUnpauses() public {
        vm.prank(pauser);
        vault.pause();
        bytes32 role = vault.DEFAULT_ADMIN_ROLE();
        vm.expectRevert(abi.encodeWithSelector(IAccessControl.AccessControlUnauthorizedAccount.selector, pauser, role));
        vm.prank(pauser);
        vault.unpause();
        vm.prank(admin);
        vault.unpause();
        assertFalse(vault.paused());
    }

    function test_PauseStopsCreditsButNotWithdrawals() public {
        _credit(alice, 1 ether);
        vm.prank(pauser);
        vault.pause();

        vm.expectRevert(Pausable.EnforcedPause.selector);
        vm.prank(operator);
        vault.credit{value: 1 ether}(alice);

        vm.prank(alice);
        vault.withdraw(payable(alice));
        assertEq(alice.balance, 1 ether);
    }

    function test_ReentrancyIsBlocked() public {
        Reenterer attacker = new Reenterer(vault);
        _credit(address(attacker), 1 ether);
        _credit(alice, 5 ether);
        attacker.attack();
        assertTrue(attacker.reentered(), "attack path did not run");
        assertFalse(attacker.reentrySucceeded(), "re-entry succeeded");
        assertEq(address(attacker).balance, 1 ether);
        assertEq(address(vault).balance, 5 ether);
    }

    function test_FailedTransferRevertsAndKeepsBalance() public {
        RejectsEther recipient = new RejectsEther();
        _credit(address(recipient), 1 ether);
        vm.expectRevert(PullPaymentVault.TransferFailed.selector);
        recipient.withdrawTo(vault, payable(address(recipient)));
        assertEq(vault.pendingWithdrawals(address(recipient)), 1 ether);
        recipient.withdrawTo(vault, payable(alice));
        assertEq(alice.balance, 1 ether);
    }

    function test_RevertWhen_NothingToWithdraw() public {
        vm.expectRevert(PullPaymentVault.ZeroAmount.selector);
        vm.prank(alice);
        vault.withdraw(payable(alice));
    }

    function test_AdminTransferIsTwoStepAndDelayed() public {
        address next = makeAddr("next");
        vm.prank(admin);
        vault.beginDefaultAdminTransfer(next);
        vm.prank(next);
        vm.expectRevert();
        vault.acceptDefaultAdminTransfer();
        vm.warp(block.timestamp + 2 days + 1);
        vm.prank(next);
        vault.acceptDefaultAdminTransfer();
        assertEq(vault.defaultAdmin(), next);
        assertFalse(vault.hasRole(vault.DEFAULT_ADMIN_ROLE(), admin));
    }

    function testFuzz_CreditThenWithdraw(address account, uint96 amount) public {
        vm.assume(account != address(0) && account.code.length == 0);
        amount = uint96(bound(amount, 1, type(uint96).max));
        address payable sink = payable(makeAddr("sink"));
        _credit(account, amount);
        vm.prank(account);
        vault.withdraw(sink);
        assertEq(sink.balance, amount);
        assertEq(vault.totalPending(), 0);
    }
}

contract VaultHandler is Test {
    PullPaymentVault internal immutable VAULT;
    address internal immutable OPERATOR;
    address[3] internal actors = [address(0xA11CE), address(0xB0B), address(0xCA401)];
    uint256 public credits;
    uint256 public withdrawals;

    constructor(PullPaymentVault vault, address operator) {
        VAULT = vault;
        OPERATOR = operator;
    }

    function credit(uint256 seed, uint96 amount) external {
        amount = uint96(bound(amount, 1, 1000 ether));
        vm.deal(OPERATOR, amount);
        vm.prank(OPERATOR);
        VAULT.credit{value: amount}(actors[seed % 3]);
        ++credits;
    }

    function withdraw(uint256 seed) external {
        address actor = actors[seed % 3];
        if (VAULT.pendingWithdrawals(actor) == 0) return;
        vm.prank(actor);
        VAULT.withdraw(payable(actor));
        ++withdrawals;
    }

    function sumPending() external view returns (uint256 total) {
        for (uint256 i; i < 3; ++i) {
            total += VAULT.pendingWithdrawals(actors[i]);
        }
    }
}

contract PullPaymentVaultInvariantTest is Test {
    PullPaymentVault internal vault;
    VaultHandler internal handler;

    function setUp() public {
        vault = new PullPaymentVault(2 days, address(0xAD), address(0xBA), address(0x0B));
        handler = new VaultHandler(vault, address(0x0B));
        targetContract(address(handler));
    }

    function invariant_VaultIsSolvent() public view {
        assertEq(vault.totalPending(), handler.sumPending());
        assertGe(address(vault).balance, vault.totalPending());
    }

    /// Guards against a vacuous campaign in which every handler call returned early.
    function afterInvariant() public view {
        assertGt(handler.credits(), 0);
    }
}
