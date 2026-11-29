// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";
import {Pausable} from "@openzeppelin/contracts/utils/Pausable.sol";

/// @title EvidenceCustody
/// @notice Records the chain of custody of digital evidence: registration by SHA-256 hash,
///         two-step custody transfers, action logs and the judge's final ruling.
/// @dev Step 1 skeleton (roles only). Data model, functions, events and custom errors
///      are added in step 2 according to the cahier des charges, section 7.
contract EvidenceCustody is AccessControl, Pausable {
    /// @notice Police officer / first responder: opens cases, registers evidence.
    bytes32 public constant INVESTIGATOR_ROLE = keccak256("INVESTIGATOR_ROLE");
    /// @notice Digital forensics examiner: accepts evidence, logs copies, analysis and reports.
    bytes32 public constant ANALYST_ROLE = keccak256("ANALYST_ROLE");
    /// @notice Judge / court: accepts evidence, admits or rejects it, closes cases.
    bytes32 public constant JUDGE_ROLE = keccak256("JUDGE_ROLE");

    /// @notice The deployer becomes the admin (head of the lab / court registry).
    constructor() {
        _grantRole(DEFAULT_ADMIN_ROLE, msg.sender);
    }
}
