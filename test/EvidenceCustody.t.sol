// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {EvidenceCustody} from "../contracts/EvidenceCustody.sol";

/// @notice Solidity unit tests for EvidenceCustody (run with `npx hardhat test solidity`).
contract EvidenceCustodyTest is Test {
    EvidenceCustody internal custody;

    address internal admin = address(this);

    function setUp() public {
        custody = new EvidenceCustody();
    }

    function test_DeployerIsAdmin() public view {
        assertTrue(custody.hasRole(custody.DEFAULT_ADMIN_ROLE(), admin));
    }
}
