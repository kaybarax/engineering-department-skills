// SPDX-License-Identifier: Apache-2.0
pragma solidity ^0.8.24;

import {
    AccessControlDefaultAdminRules
} from "@openzeppelin/contracts/access/extensions/AccessControlDefaultAdminRules.sol";
import {Pausable} from "@openzeppelin/contracts/utils/Pausable.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

/// @title Reference vault: pull payments, role separation, checks-effects-interactions.
/// @notice Roles go straight to the addresses passed in. The deployer never holds one, so there is
///         nothing to renounce and no window in which a hot key controls the contract.
/// @dev Pausing stops new credits only. Withdrawals stay open so a pauser cannot freeze user funds.
///      If a product needs a full freeze, that is a product and legal decision to record in an ADR.
contract PullPaymentVault is AccessControlDefaultAdminRules, Pausable, ReentrancyGuard {
    bytes32 public constant PAUSER_ROLE = keccak256("PAUSER_ROLE");
    bytes32 public constant OPERATOR_ROLE = keccak256("OPERATOR_ROLE");

    mapping(address account => uint256 amount) public pendingWithdrawals;
    uint256 public totalPending;

    event Credited(address indexed account, uint256 amount, uint256 newBalance);
    event Withdrawn(address indexed account, address indexed to, uint256 amount);

    error ZeroAddress();
    error ZeroAmount();
    error TransferFailed();

    /// @param adminDelay seconds a pending admin must wait before accepting (multi-day in production).
    constructor(uint48 adminDelay, address admin, address pauser, address operator)
        AccessControlDefaultAdminRules(adminDelay, admin)
    {
        if (pauser == address(0) || operator == address(0)) revert ZeroAddress();
        _grantRole(PAUSER_ROLE, pauser);
        _grantRole(OPERATOR_ROLE, operator);
    }

    function credit(address account) external payable onlyRole(OPERATOR_ROLE) whenNotPaused {
        if (account == address(0)) revert ZeroAddress();
        if (msg.value == 0) revert ZeroAmount();
        uint256 newBalance = pendingWithdrawals[account] + msg.value;
        pendingWithdrawals[account] = newBalance;
        totalPending += msg.value;
        emit Credited(account, msg.value, newBalance);
    }

    /// @param to recipient chosen by the owner of the balance, so a contract that cannot receive
    ///        native currency is not locked out.
    function withdraw(address payable to) external nonReentrant {
        if (to == address(0)) revert ZeroAddress();
        uint256 amount = pendingWithdrawals[msg.sender];
        if (amount == 0) revert ZeroAmount();

        // effects
        pendingWithdrawals[msg.sender] = 0;
        totalPending -= amount;
        emit Withdrawn(msg.sender, to, amount);

        // interaction, last; the owner of the balance chooses the recipient on purpose
        // forge-lint: disable-next-line(arbitrary-send-eth)
        (bool ok,) = to.call{value: amount}("");
        if (!ok) revert TransferFailed();
    }

    function pause() external onlyRole(PAUSER_ROLE) {
        _pause();
    }

    /// @dev Unpausing is deliberately the admin's decision, not the pauser's.
    function unpause() external onlyRole(DEFAULT_ADMIN_ROLE) {
        _unpause();
    }
}
