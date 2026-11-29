// SPDX-License-Identifier: Apache-2.0
pragma solidity ^0.8.24;

import {
    AccessControlDefaultAdminRules
} from "@openzeppelin/contracts/access/extensions/AccessControlDefaultAdminRules.sol";
import {Pausable} from "@openzeppelin/contracts/utils/Pausable.sol";

/// @notice Interface of the verifier that `bb write_solidity_verifier` generates.
interface IHonkVerifier {
    function verify(bytes calldata proof, bytes32[] calldata publicInputs) external view returns (bool);
}

/// @title Gate in front of a generated verifier: root window, freshness, single use.
/// @dev The verifier is immutable. A new circuit means a new gate. The scope contains this address, so
///      nullifiers do not carry over: if an action must stay once-only across gates, the consumer has
///      to record that itself before the new gate opens.
contract CredentialVerifierGate is AccessControlDefaultAdminRules, Pausable {
    bytes32 public constant PAUSER_ROLE = keccak256("PAUSER_ROLE");
    bytes32 public constant ROOT_PUBLISHER_ROLE = keccak256("ROOT_PUBLISHER_ROLE");

    /// @dev BN254 scalar field. Values at or above it alias smaller ones.
    uint256 internal constant FIELD = 21888242871839275222246405745257275088548364400416034343698204186575808495617;

    IHonkVerifier public immutable VERIFIER;
    uint64 public immutable MIN_CLAIM_VALUE;
    uint256 public immutable EPOCH_SECONDS;
    uint256 public immutable ROOT_TTL;
    uint256 public immutable SCOPE_HASH;

    mapping(bytes32 root => uint256 validUntil) public rootValidUntil;
    mapping(bytes32 nullifier => bool used) public nullifierUsed;

    event RootPublished(bytes32 indexed root, uint256 validUntil);
    event RootRevoked(bytes32 indexed root);
    event ProofVerified(bytes32 indexed nullifier, address indexed recipient, uint256 epoch);

    error BadConfig();
    error NotCanonical();
    error UnknownOrExpiredRoot(bytes32 root);
    error StaleEpoch(uint256 epoch, uint256 current);
    error NullifierAlreadyUsed(bytes32 nullifier);
    error InvalidProof();

    constructor(
        IHonkVerifier verifier,
        bytes32 action,
        uint64 minClaimValue,
        uint256 epochSeconds,
        uint256 rootTtl,
        uint48 adminDelay,
        address admin,
        address pauser,
        address rootPublisher
    ) AccessControlDefaultAdminRules(adminDelay, admin) {
        if (address(verifier).code.length == 0 || epochSeconds == 0 || rootTtl == 0) {
            revert BadConfig();
        }
        if (pauser == address(0) || rootPublisher == address(0)) revert BadConfig();
        VERIFIER = verifier;
        MIN_CLAIM_VALUE = minClaimValue;
        EPOCH_SECONDS = epochSeconds;
        ROOT_TTL = rootTtl;
        // Chain, contract and action are all inside the proof, so it cannot be replayed elsewhere.
        SCOPE_HASH = uint256(keccak256(abi.encode(block.chainid, address(this), action))) % FIELD;
        _grantRole(PAUSER_ROLE, pauser);
        _grantRole(ROOT_PUBLISHER_ROLE, rootPublisher);
    }

    function currentEpoch() public view returns (uint256) {
        return block.timestamp / EPOCH_SECONDS;
    }

    function publishRoot(bytes32 root) external onlyRole(ROOT_PUBLISHER_ROLE) whenNotPaused {
        if (root == bytes32(0) || uint256(root) >= FIELD) revert NotCanonical();
        uint256 validUntil = block.timestamp + ROOT_TTL;
        rootValidUntil[root] = validUntil;
        emit RootPublished(root, validUntil);
    }

    function revokeRoot(bytes32 root) external onlyRole(ROOT_PUBLISHER_ROLE) {
        delete rootValidUntil[root];
        emit RootRevoked(root);
    }

    /// @param recipient bound into the proof; a front-runner can only submit it for the same recipient.
    function consume(bytes calldata proof, bytes32 root, uint256 epoch, bytes32 nullifier, address recipient)
        external
        whenNotPaused
    {
        if (uint256(nullifier) >= FIELD) revert NotCanonical();
        if (rootValidUntil[root] < block.timestamp) revert UnknownOrExpiredRoot(root);
        uint256 current = currentEpoch();
        if (epoch > current || epoch + 1 < current) revert StaleEpoch(epoch, current);
        if (nullifierUsed[nullifier]) revert NullifierAlreadyUsed(nullifier);

        bytes32[] memory inputs = new bytes32[](6);
        inputs[0] = root;
        inputs[1] = bytes32(uint256(MIN_CLAIM_VALUE));
        inputs[2] = bytes32(epoch);
        inputs[3] = bytes32(SCOPE_HASH);
        inputs[4] = nullifier;
        inputs[5] = bytes32(uint256(uint160(recipient)));
        if (!VERIFIER.verify(proof, inputs)) revert InvalidProof();

        nullifierUsed[nullifier] = true;
        emit ProofVerified(nullifier, recipient, epoch);
    }

    function pause() external onlyRole(PAUSER_ROLE) {
        _pause();
    }

    function unpause() external onlyRole(DEFAULT_ADMIN_ROLE) {
        _unpause();
    }
}
