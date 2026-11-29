// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {EvidenceCustody} from "../contracts/EvidenceCustody.sol";

/// @notice Solidity unit tests for EvidenceCustody (run with `npx hardhat test solidity`).
/// @dev Step 2: happy path of the demo scenario (cahier des charges, section 6).
///      Step 3 adds one "must revert" test for every rule.
contract EvidenceCustodyTest is Test {
    EvidenceCustody internal custody;

    address internal admin = address(this);
    address internal investigator = makeAddr("investigator");
    address internal analyst = makeAddr("analyst");
    address internal judge = makeAddr("judge");

    bytes32 internal constant IMAGE_HASH = sha256("disk-image.dd contents");
    bytes32 internal constant REPORT_HASH = sha256("analysis report v1");

    function setUp() public {
        custody = new EvidenceCustody();
        custody.grantRole(custody.INVESTIGATOR_ROLE(), investigator);
        custody.grantRole(custody.ANALYST_ROLE(), analyst);
        custody.grantRole(custody.JUDGE_ROLE(), judge);
    }

    function test_DeployerIsAdmin() public view {
        assertTrue(custody.hasRole(custody.DEFAULT_ADMIN_ROLE(), admin));
    }

    function test_FullDemoScenario() public {
        // Investigator opens a case and registers the disk image.
        vm.startPrank(investigator);
        uint256 caseId = custody.openCase("CASE-2026-001");
        uint256 id = custody.registerEvidence(caseId, IMAGE_HASH, "Laptop SSD image, 256 GB");
        assertEq(caseId, 1);
        assertEq(id, 1);
        assertEq(custody.evidenceIdByHash(IMAGE_HASH), id);

        // Investigator hands it over to the lab: custody does NOT move yet.
        custody.requestTransfer(id, analyst, "Sent to lab for analysis");
        vm.stopPrank();
        EvidenceCustody.Evidence memory ev = custody.getEvidence(id);
        assertEq(ev.custodian, investigator);
        assertEq(ev.pendingTo, analyst);
        assertEq(uint8(ev.status), uint8(EvidenceCustody.Status.PendingTransfer));

        // Analyst accepts: custody moves now.
        vm.prank(analyst);
        custody.acceptTransfer(id);
        ev = custody.getEvidence(id);
        assertEq(ev.custodian, analyst);
        assertEq(ev.pendingTo, address(0));
        assertEq(uint8(ev.status), uint8(EvidenceCustody.Status.Active));

        // Analyst logs the copy and attaches the report hash.
        vm.startPrank(analyst);
        custody.logAction(id, EvidenceCustody.ActionType.ImageCopied, bytes32(0), "Working copy made");
        custody.logAction(id, EvidenceCustody.ActionType.ReportAttached, REPORT_HASH, "Final report v1");

        // Analyst hands it to the judge, who accepts.
        custody.requestTransfer(id, judge, "Analysis complete");
        vm.stopPrank();
        vm.prank(judge);
        custody.acceptTransfer(id);

        // Anyone verifies the file: original matches, a tampered hash does not.
        assertTrue(custody.verifyEvidence(id, IMAGE_HASH));
        assertFalse(custody.verifyEvidence(id, sha256("disk-image.dd contents tampered")));

        // Judge admits the evidence and closes the case.
        vm.startPrank(judge);
        custody.admitEvidence(id, "Chain of custody complete");
        custody.closeCase(caseId);
        vm.stopPrank();

        ev = custody.getEvidence(id);
        assertEq(uint8(ev.status), uint8(EvidenceCustody.Status.Admitted));
        assertTrue(custody.getCase(caseId).closed);
        assertEq(custody.getEvidenceIdsByCase(caseId).length, 1);
    }
}
