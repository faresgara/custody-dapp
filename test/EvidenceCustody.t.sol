// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {IAccessControl} from "@openzeppelin/contracts/access/IAccessControl.sol";
import {Pausable} from "@openzeppelin/contracts/utils/Pausable.sol";
import {EvidenceCustody} from "../contracts/EvidenceCustody.sol";

/// @title EvidenceCustody unit tests
/// @notice Every rule has a test proving it works and a test proving it refuses misuse
///         (cahier des charges, section 12). Run with `npx hardhat test solidity`.
contract EvidenceCustodyTest is Test {
    EvidenceCustody internal custody;

    // Actors
    address internal admin = address(this);
    address internal investigator = makeAddr("investigator");
    address internal investigator2 = makeAddr("investigator2");
    address internal analyst = makeAddr("analyst");
    address internal judge = makeAddr("judge");
    address internal stranger = makeAddr("stranger");

    // Role constants, cached: reading them inside a pranked call would consume the prank.
    bytes32 internal ADMIN_ROLE;
    bytes32 internal INVESTIGATOR_ROLE;
    bytes32 internal ANALYST_ROLE;
    bytes32 internal JUDGE_ROLE;

    // Test data
    string internal constant REF = "CASE-2026-001";
    string internal constant DESC = "Laptop SSD image, 256 GB";
    // `immutable`, not `constant`: a constant `sha256(...)` is re-evaluated at every use through the
    // SHA-256 precompile (an external call), which would consume a pending vm.prank / vm.expectRevert.
    bytes32 internal immutable IMAGE_HASH = sha256("disk-image.dd contents");
    bytes32 internal immutable IMAGE_HASH_2 = sha256("usb-stick.img contents");
    bytes32 internal immutable REPORT_HASH = sha256("analysis report v1");

    function setUp() public {
        custody = new EvidenceCustody();
        ADMIN_ROLE = custody.DEFAULT_ADMIN_ROLE();
        INVESTIGATOR_ROLE = custody.INVESTIGATOR_ROLE();
        ANALYST_ROLE = custody.ANALYST_ROLE();
        JUDGE_ROLE = custody.JUDGE_ROLE();

        custody.grantRole(INVESTIGATOR_ROLE, investigator);
        custody.grantRole(INVESTIGATOR_ROLE, investigator2);
        custody.grantRole(ANALYST_ROLE, analyst);
        custody.grantRole(JUDGE_ROLE, judge);
    }

    // =============================================================
    //                          HELPERS
    // =============================================================

    function _openCase() internal returns (uint256 caseId) {
        vm.prank(investigator);
        caseId = custody.openCase(REF);
    }

    function _register(uint256 caseId, bytes32 hash) internal returns (uint256 id) {
        vm.prank(investigator);
        id = custody.registerEvidence(caseId, hash, DESC);
    }

    /// @dev Opens a case and registers one evidence item held by the investigator.
    function _setupEvidence() internal returns (uint256 caseId, uint256 id) {
        caseId = _openCase();
        id = _register(caseId, IMAGE_HASH);
    }

    /// @dev Full two-step transfer from `from` to `to`.
    function _transfer(uint256 id, address from, address to) internal {
        vm.prank(from);
        custody.requestTransfer(id, to, "handover");
        vm.prank(to);
        custody.acceptTransfer(id);
    }

    function _status(uint256 id) internal view returns (EvidenceCustody.Status) {
        return custody.getEvidence(id).status;
    }

    function _expectUnauthorized(address account, bytes32 role) internal {
        vm.expectRevert(abi.encodeWithSelector(IAccessControl.AccessControlUnauthorizedAccount.selector, account, role));
    }

    function _now() internal view returns (uint64) {
        return uint64(block.timestamp);
    }

    // =============================================================
    //                           ROLES
    // =============================================================

    function test_DeployerIsAdmin() public view {
        assertTrue(custody.hasRole(ADMIN_ROLE, admin));
    }

    function test_AdminGrantsAndRevokesEachRole() public {
        bytes32[3] memory roles = [INVESTIGATOR_ROLE, ANALYST_ROLE, JUDGE_ROLE];
        for (uint256 i = 0; i < roles.length; i++) {
            custody.grantRole(roles[i], stranger);
            assertTrue(custody.hasRole(roles[i], stranger));
            assertTrue(custody.hasOperationalRole(stranger));
            custody.revokeRole(roles[i], stranger);
            assertFalse(custody.hasRole(roles[i], stranger));
        }
        assertFalse(custody.hasOperationalRole(stranger));
    }

    function test_RevertWhen_NonAdminGrantsRole() public {
        _expectUnauthorized(investigator, ADMIN_ROLE);
        vm.prank(investigator);
        custody.grantRole(ANALYST_ROLE, stranger);
    }

    function test_RevertWhen_NonAdminRevokesRole() public {
        _expectUnauthorized(judge, ADMIN_ROLE);
        vm.prank(judge);
        custody.revokeRole(ANALYST_ROLE, analyst);
    }

    /// @notice Separation of duties: the admin (no operational role) cannot touch evidence.
    function test_RevertWhen_AdminTriesToTouchEvidence() public {
        (, uint256 id) = _setupEvidence();

        _expectUnauthorized(admin, INVESTIGATOR_ROLE);
        custody.openCase("CASE-ADMIN");

        vm.expectRevert(EvidenceCustody.NotCustodian.selector);
        custody.requestTransfer(id, analyst, "admin moves it");

        vm.expectRevert(EvidenceCustody.NotCustodian.selector);
        custody.logAction(id, EvidenceCustody.ActionType.Note, bytes32(0), "admin note");
    }

    // =============================================================
    //                           CASES
    // =============================================================

    function test_InvestigatorOpensCase() public {
        vm.expectEmit(true, true, false, true, address(custody));
        emit EvidenceCustody.CaseOpened(1, investigator, REF, _now());

        uint256 caseId = _openCase();

        assertEq(caseId, 1);
        assertEq(custody.caseCount(), 1);
        EvidenceCustody.Case memory c = custody.getCase(caseId);
        assertEq(c.caseRef, REF);
        assertEq(c.openedBy, investigator);
        assertEq(c.openedAt, _now());
        assertFalse(c.closed);
    }

    function test_CaseIdsIncrement() public {
        assertEq(_openCase(), 1);
        assertEq(_openCase(), 2);
        assertEq(custody.caseCount(), 2);
    }

    function test_ReferenceOf32BytesIsAccepted() public {
        vm.prank(investigator);
        uint256 caseId = custody.openCase("12345678901234567890123456789012");
        assertEq(custody.getCase(caseId).caseRef, "12345678901234567890123456789012");
    }

    function test_RevertWhen_NonInvestigatorOpensCase() public {
        _expectUnauthorized(analyst, INVESTIGATOR_ROLE);
        vm.prank(analyst);
        custody.openCase(REF);
    }

    function test_RevertWhen_ReferenceIsEmpty() public {
        vm.expectRevert(EvidenceCustody.EmptyReference.selector);
        vm.prank(investigator);
        custody.openCase("");
    }

    function test_RevertWhen_ReferenceTooLong() public {
        vm.expectRevert(abi.encodeWithSelector(EvidenceCustody.StringTooLong.selector, 32));
        vm.prank(investigator);
        custody.openCase("123456789012345678901234567890123"); // 33 bytes
    }

    // =============================================================
    //                        REGISTRATION
    // =============================================================

    function test_InvestigatorRegistersEvidence() public {
        uint256 caseId = _openCase();

        vm.expectEmit(true, true, true, true, address(custody));
        emit EvidenceCustody.EvidenceRegistered(1, caseId, investigator, IMAGE_HASH, DESC, _now());

        uint256 id = _register(caseId, IMAGE_HASH);

        assertEq(id, 1);
        assertEq(custody.evidenceCount(), 1);
        assertEq(custody.evidenceIdByHash(IMAGE_HASH), id);

        EvidenceCustody.Evidence memory ev = custody.getEvidence(id);
        assertEq(ev.caseId, caseId);
        assertEq(ev.sha256Hash, IMAGE_HASH);
        assertEq(ev.description, DESC);
        assertEq(ev.custodian, investigator);
        assertEq(ev.pendingTo, address(0));
        assertEq(uint8(ev.status), uint8(EvidenceCustody.Status.Active));
        assertEq(ev.registeredAt, _now());

        uint256[] memory ids = custody.getEvidenceIdsByCase(caseId);
        assertEq(ids.length, 1);
        assertEq(ids[0], id);
    }

    function test_SeveralEvidenceItemsInOneCase() public {
        uint256 caseId = _openCase();
        uint256 a = _register(caseId, IMAGE_HASH);
        uint256 b = _register(caseId, IMAGE_HASH_2);

        uint256[] memory ids = custody.getEvidenceIdsByCase(caseId);
        assertEq(ids.length, 2);
        assertEq(ids[0], a);
        assertEq(ids[1], b);
    }

    function test_RevertWhen_NonInvestigatorRegisters() public {
        uint256 caseId = _openCase();
        _expectUnauthorized(analyst, INVESTIGATOR_ROLE);
        vm.prank(analyst);
        custody.registerEvidence(caseId, IMAGE_HASH, DESC);
    }

    function test_RevertWhen_RegisteringZeroHash() public {
        uint256 caseId = _openCase();
        vm.expectRevert(EvidenceCustody.ZeroHash.selector);
        vm.prank(investigator);
        custody.registerEvidence(caseId, bytes32(0), DESC);
    }

    function test_RevertWhen_RegisteringSameHashTwice() public {
        (uint256 caseId,) = _setupEvidence();
        vm.expectRevert(EvidenceCustody.DuplicateHash.selector);
        vm.prank(investigator);
        custody.registerEvidence(caseId, IMAGE_HASH, "same file again");
    }

    function test_RevertWhen_RegisteringSameHashInAnotherCase() public {
        _setupEvidence();
        uint256 otherCase = _openCase();
        vm.expectRevert(EvidenceCustody.DuplicateHash.selector);
        vm.prank(investigator2);
        custody.registerEvidence(otherCase, IMAGE_HASH, "same file, other case");
    }

    function test_RevertWhen_RegisteringInUnknownCase() public {
        vm.expectRevert(EvidenceCustody.CaseNotFound.selector);
        vm.prank(investigator);
        custody.registerEvidence(42, IMAGE_HASH, DESC);
    }

    function test_RevertWhen_RegisteringInClosedCase() public {
        uint256 caseId = _openCase();
        vm.prank(judge);
        custody.closeCase(caseId);

        vm.expectRevert(EvidenceCustody.CaseIsClosed.selector);
        vm.prank(investigator);
        custody.registerEvidence(caseId, IMAGE_HASH, DESC);
    }

    function test_RevertWhen_DescriptionTooLong() public {
        uint256 caseId = _openCase();
        string memory longDesc = string(new bytes(141));
        vm.expectRevert(abi.encodeWithSelector(EvidenceCustody.StringTooLong.selector, 140));
        vm.prank(investigator);
        custody.registerEvidence(caseId, IMAGE_HASH, longDesc);
    }

    // =============================================================
    //                    TRANSFER (REQUEST / ACCEPT)
    // =============================================================

    function test_RequestThenAcceptMovesCustody() public {
        (uint256 caseId, uint256 id) = _setupEvidence();

        vm.expectEmit(true, true, true, true, address(custody));
        emit EvidenceCustody.TransferRequested(id, caseId, analyst, investigator, "Sent to lab", _now());
        vm.prank(investigator);
        custody.requestTransfer(id, analyst, "Sent to lab");

        // During the pending transfer, the sender keeps custody.
        EvidenceCustody.Evidence memory ev = custody.getEvidence(id);
        assertEq(ev.custodian, investigator);
        assertEq(ev.pendingTo, analyst);
        assertEq(uint8(ev.status), uint8(EvidenceCustody.Status.PendingTransfer));

        vm.expectEmit(true, true, true, true, address(custody));
        emit EvidenceCustody.TransferAccepted(id, caseId, analyst, investigator, _now());
        vm.prank(analyst);
        custody.acceptTransfer(id);

        ev = custody.getEvidence(id);
        assertEq(ev.custodian, analyst);
        assertEq(ev.pendingTo, address(0));
        assertEq(uint8(ev.status), uint8(EvidenceCustody.Status.Active));
    }

    function test_TransferToEachOperationalRole() public {
        (, uint256 id) = _setupEvidence();
        _transfer(id, investigator, analyst);
        _transfer(id, analyst, investigator2);
        _transfer(id, investigator2, judge);
        assertEq(custody.getEvidence(id).custodian, judge);
    }

    function test_JudgeCanHandEvidenceBack() public {
        (, uint256 id) = _setupEvidence();
        _transfer(id, investigator, judge);
        _transfer(id, judge, analyst);
        assertEq(custody.getEvidence(id).custodian, analyst);
    }

    function test_RevertWhen_NonCustodianRequestsTransfer() public {
        (, uint256 id) = _setupEvidence();
        vm.expectRevert(EvidenceCustody.NotCustodian.selector);
        vm.prank(analyst);
        custody.requestTransfer(id, judge, "not mine");
    }

    function test_RevertWhen_TransferToAddressWithoutRole() public {
        (, uint256 id) = _setupEvidence();
        vm.expectRevert(EvidenceCustody.ReceiverLacksRole.selector);
        vm.prank(investigator);
        custody.requestTransfer(id, stranger, "to a stranger");
    }

    function test_RevertWhen_TransferToAdminOnly() public {
        (, uint256 id) = _setupEvidence();
        vm.expectRevert(EvidenceCustody.ReceiverLacksRole.selector);
        vm.prank(investigator);
        custody.requestTransfer(id, admin, "to the admin");
    }

    function test_RevertWhen_TransferToSelf() public {
        (, uint256 id) = _setupEvidence();
        vm.expectRevert(EvidenceCustody.SelfTransfer.selector);
        vm.prank(investigator);
        custody.requestTransfer(id, investigator, "to myself");
    }

    function test_RevertWhen_RequestingWhileAlreadyPending() public {
        (, uint256 id) = _setupEvidence();
        vm.prank(investigator);
        custody.requestTransfer(id, analyst, "first");

        vm.expectRevert(EvidenceCustody.InvalidStatus.selector);
        vm.prank(investigator);
        custody.requestTransfer(id, judge, "second");
    }

    function test_RevertWhen_RequestingUnknownEvidence() public {
        vm.expectRevert(EvidenceCustody.EvidenceNotFound.selector);
        vm.prank(investigator);
        custody.requestTransfer(99, analyst, "ghost");
    }

    function test_RevertWhen_CustodianRoleRevoked() public {
        (, uint256 id) = _setupEvidence();
        custody.revokeRole(INVESTIGATOR_ROLE, investigator); // e.g. stolen key

        vm.expectRevert(EvidenceCustody.CallerLacksRole.selector);
        vm.prank(investigator);
        custody.requestTransfer(id, analyst, "thief moves it");
    }

    function test_RevertWhen_TransferReasonTooLong() public {
        (, uint256 id) = _setupEvidence();
        vm.expectRevert(abi.encodeWithSelector(EvidenceCustody.StringTooLong.selector, 140));
        vm.prank(investigator);
        custody.requestTransfer(id, analyst, string(new bytes(141)));
    }

    function test_RevertWhen_WrongAccountAccepts() public {
        (, uint256 id) = _setupEvidence();
        vm.prank(investigator);
        custody.requestTransfer(id, analyst, "to analyst");

        vm.expectRevert(EvidenceCustody.NotPendingReceiver.selector);
        vm.prank(judge);
        custody.acceptTransfer(id);
    }

    function test_RevertWhen_ReceiverRoleRevokedBeforeAccepting() public {
        (, uint256 id) = _setupEvidence();
        vm.prank(investigator);
        custody.requestTransfer(id, analyst, "to analyst");
        custody.revokeRole(ANALYST_ROLE, analyst); // analyst's key reported stolen

        vm.expectRevert(EvidenceCustody.ReceiverLacksRole.selector);
        vm.prank(analyst);
        custody.acceptTransfer(id);
    }

    function test_RevertWhen_AcceptingWithoutPendingTransfer() public {
        (, uint256 id) = _setupEvidence();
        vm.expectRevert(EvidenceCustody.InvalidStatus.selector);
        vm.prank(analyst);
        custody.acceptTransfer(id);
    }

    function test_RevertWhen_AcceptingUnknownEvidence() public {
        vm.expectRevert(EvidenceCustody.EvidenceNotFound.selector);
        vm.prank(analyst);
        custody.acceptTransfer(99);
    }

    // =============================================================
    //                           CANCEL
    // =============================================================

    function test_CustodianCancelsPendingTransfer() public {
        (uint256 caseId, uint256 id) = _setupEvidence();
        vm.prank(investigator);
        custody.requestTransfer(id, analyst, "to analyst");

        vm.expectEmit(true, true, true, true, address(custody));
        emit EvidenceCustody.TransferCancelled(id, caseId, investigator, analyst, _now());
        vm.prank(investigator);
        custody.cancelTransfer(id);

        EvidenceCustody.Evidence memory ev = custody.getEvidence(id);
        assertEq(ev.custodian, investigator);
        assertEq(ev.pendingTo, address(0));
        assertEq(uint8(ev.status), uint8(EvidenceCustody.Status.Active));

        // The former receiver can no longer accept.
        vm.expectRevert(EvidenceCustody.InvalidStatus.selector);
        vm.prank(analyst);
        custody.acceptTransfer(id);
    }

    function test_CancelThenNewRequestAndCloseCase() public {
        (uint256 caseId, uint256 id) = _setupEvidence();
        vm.startPrank(investigator);
        custody.requestTransfer(id, analyst, "first try");
        custody.cancelTransfer(id);
        custody.requestTransfer(id, judge, "second try");
        vm.stopPrank();
        vm.prank(judge);
        custody.acceptTransfer(id);

        // The pending counter is back to zero: the case can be closed.
        vm.prank(judge);
        custody.closeCase(caseId);
        assertTrue(custody.getCase(caseId).closed);
    }

    function test_RevertWhen_CancellingWithNothingPending() public {
        (, uint256 id) = _setupEvidence();
        vm.expectRevert(EvidenceCustody.InvalidStatus.selector);
        vm.prank(investigator);
        custody.cancelTransfer(id);
    }

    function test_RevertWhen_ReceiverCancels() public {
        (, uint256 id) = _setupEvidence();
        vm.prank(investigator);
        custody.requestTransfer(id, analyst, "to analyst");

        vm.expectRevert(EvidenceCustody.NotCustodian.selector);
        vm.prank(analyst);
        custody.cancelTransfer(id);
    }

    // =============================================================
    //                         ACTION LOG
    // =============================================================

    function test_CustodianLogsEachActionType() public {
        (uint256 caseId, uint256 id) = _setupEvidence();
        _transfer(id, investigator, analyst);

        EvidenceCustody.ActionType[4] memory types = [
            EvidenceCustody.ActionType.ImageCopied,
            EvidenceCustody.ActionType.AnalysisStarted,
            EvidenceCustody.ActionType.ReportAttached,
            EvidenceCustody.ActionType.Note
        ];
        for (uint256 i = 0; i < types.length; i++) {
            vm.expectEmit(true, true, true, true, address(custody));
            emit EvidenceCustody.ActionLogged(id, caseId, analyst, types[i], REPORT_HASH, "step", _now());
            vm.prank(analyst);
            custody.logAction(id, types[i], REPORT_HASH, "step");
        }
    }

    function test_InvestigatorCustodianCanLogAction() public {
        (, uint256 id) = _setupEvidence();
        vm.prank(investigator);
        custody.logAction(id, EvidenceCustody.ActionType.ImageCopied, bytes32(0), "Image copied at scene");
    }

    function test_RevertWhen_NonCustodianLogsAction() public {
        (, uint256 id) = _setupEvidence();
        vm.expectRevert(EvidenceCustody.NotCustodian.selector);
        vm.prank(analyst);
        custody.logAction(id, EvidenceCustody.ActionType.Note, bytes32(0), "not mine");
    }

    function test_RevertWhen_JudgeCustodianLogsAction() public {
        (, uint256 id) = _setupEvidence();
        _transfer(id, investigator, judge);

        vm.expectRevert(EvidenceCustody.CallerLacksRole.selector);
        vm.prank(judge);
        custody.logAction(id, EvidenceCustody.ActionType.Note, bytes32(0), "judge note");
    }

    function test_RevertWhen_LoggingDuringPendingTransfer() public {
        (, uint256 id) = _setupEvidence();
        vm.prank(investigator);
        custody.requestTransfer(id, analyst, "to analyst");

        vm.expectRevert(EvidenceCustody.InvalidStatus.selector);
        vm.prank(investigator);
        custody.logAction(id, EvidenceCustody.ActionType.Note, bytes32(0), "while pending");
    }

    function test_RevertWhen_LoggingOnFinalEvidence() public {
        (, uint256 id) = _setupEvidence();
        _transfer(id, investigator, judge);
        vm.prank(judge);
        custody.admitEvidence(id, "ok");
        // Hand-back is impossible on final evidence, so even a former custodian cannot log.
        vm.expectRevert(EvidenceCustody.NotCustodian.selector);
        vm.prank(investigator);
        custody.logAction(id, EvidenceCustody.ActionType.Note, bytes32(0), "after ruling");
    }

    function test_RevertWhen_NoteTooLong() public {
        (, uint256 id) = _setupEvidence();
        vm.expectRevert(abi.encodeWithSelector(EvidenceCustody.StringTooLong.selector, 140));
        vm.prank(investigator);
        custody.logAction(id, EvidenceCustody.ActionType.Note, bytes32(0), string(new bytes(141)));
    }

    // =============================================================
    //                       JUDGE: RULING
    // =============================================================

    function test_JudgeAdmitsAsCustodian() public {
        (uint256 caseId, uint256 id) = _setupEvidence();
        _transfer(id, investigator, judge);

        vm.expectEmit(true, true, true, true, address(custody));
        emit EvidenceCustody.EvidenceAdmitted(id, caseId, judge, "Chain of custody complete", _now());
        vm.prank(judge);
        custody.admitEvidence(id, "Chain of custody complete");

        assertEq(uint8(_status(id)), uint8(EvidenceCustody.Status.Admitted));
    }

    function test_JudgeRejectsAsCustodian() public {
        (uint256 caseId, uint256 id) = _setupEvidence();
        _transfer(id, investigator, judge);

        vm.expectEmit(true, true, true, true, address(custody));
        emit EvidenceCustody.EvidenceRejected(id, caseId, judge, "Gap in custody", _now());
        vm.prank(judge);
        custody.rejectEvidence(id, "Gap in custody");

        assertEq(uint8(_status(id)), uint8(EvidenceCustody.Status.Rejected));
    }

    function test_RevertWhen_NonJudgeAdmits() public {
        (, uint256 id) = _setupEvidence();
        _expectUnauthorized(investigator, JUDGE_ROLE);
        vm.prank(investigator);
        custody.admitEvidence(id, "I admit my own evidence");
    }

    function test_RevertWhen_NonJudgeRejects() public {
        (, uint256 id) = _setupEvidence();
        _expectUnauthorized(analyst, JUDGE_ROLE);
        vm.prank(analyst);
        custody.rejectEvidence(id, "no");
    }

    function test_RevertWhen_JudgeIsNotCustodian() public {
        (, uint256 id) = _setupEvidence();
        vm.expectRevert(EvidenceCustody.NotCustodian.selector);
        vm.prank(judge);
        custody.admitEvidence(id, "without holding it");
    }

    function test_RevertWhen_AdmittingAlreadyFinalEvidence() public {
        (, uint256 id) = _setupEvidence();
        _transfer(id, investigator, judge);
        vm.startPrank(judge);
        custody.admitEvidence(id, "ok");

        vm.expectRevert(EvidenceCustody.InvalidStatus.selector);
        custody.admitEvidence(id, "again");
        vm.expectRevert(EvidenceCustody.InvalidStatus.selector);
        custody.rejectEvidence(id, "changed my mind");
        vm.stopPrank();
    }

    function test_RevertWhen_TransferringFinalEvidence() public {
        (, uint256 id) = _setupEvidence();
        _transfer(id, investigator, judge);
        vm.prank(judge);
        custody.rejectEvidence(id, "rejected");

        vm.expectRevert(EvidenceCustody.InvalidStatus.selector);
        vm.prank(judge);
        custody.requestTransfer(id, analyst, "after ruling");
    }

    function test_RevertWhen_RulingDuringPendingTransfer() public {
        (, uint256 id) = _setupEvidence();
        _transfer(id, investigator, judge);
        vm.startPrank(judge);
        custody.requestTransfer(id, analyst, "back to lab");

        vm.expectRevert(EvidenceCustody.InvalidStatus.selector);
        custody.admitEvidence(id, "while pending");
        vm.stopPrank();
    }

    function test_RevertWhen_RulingReasonTooLong() public {
        (, uint256 id) = _setupEvidence();
        _transfer(id, investigator, judge);
        vm.expectRevert(abi.encodeWithSelector(EvidenceCustody.StringTooLong.selector, 140));
        vm.prank(judge);
        custody.admitEvidence(id, string(new bytes(141)));
    }

    // =============================================================
    //                        CASE CLOSURE
    // =============================================================

    function test_JudgeClosesCaseAndLaterWritesRevert() public {
        (uint256 caseId, uint256 id) = _setupEvidence(); // evidence still Active, held by investigator

        vm.expectEmit(true, true, false, true, address(custody));
        emit EvidenceCustody.CaseClosed(caseId, judge, _now());
        vm.prank(judge);
        custody.closeCase(caseId);
        assertTrue(custody.getCase(caseId).closed);

        // Every write on the case or its evidence now reverts.
        vm.startPrank(investigator);
        vm.expectRevert(EvidenceCustody.CaseIsClosed.selector);
        custody.registerEvidence(caseId, IMAGE_HASH_2, DESC);
        vm.expectRevert(EvidenceCustody.CaseIsClosed.selector);
        custody.requestTransfer(id, analyst, "after closure");
        vm.expectRevert(EvidenceCustody.CaseIsClosed.selector);
        custody.logAction(id, EvidenceCustody.ActionType.Note, bytes32(0), "after closure");
        vm.stopPrank();

        vm.startPrank(judge);
        vm.expectRevert(EvidenceCustody.CaseIsClosed.selector);
        custody.closeCase(caseId);
        vm.stopPrank();

        // Reads and verification stay open to anyone.
        assertTrue(custody.verifyEvidence(id, IMAGE_HASH));
        assertEq(custody.getEvidence(id).custodian, investigator);
    }

    function test_RevertWhen_RulingInClosedCase() public {
        (uint256 caseId, uint256 id) = _setupEvidence();
        _transfer(id, investigator, judge);
        vm.startPrank(judge);
        custody.closeCase(caseId);
        vm.expectRevert(EvidenceCustody.CaseIsClosed.selector);
        custody.admitEvidence(id, "too late");
        vm.stopPrank();
    }

    function test_RevertWhen_ClosingWithPendingTransfer() public {
        (uint256 caseId, uint256 id) = _setupEvidence();
        vm.prank(investigator);
        custody.requestTransfer(id, analyst, "to analyst");

        vm.expectRevert(EvidenceCustody.TransferStillPending.selector);
        vm.prank(judge);
        custody.closeCase(caseId);
    }

    function test_RevertWhen_NonJudgeClosesCase() public {
        uint256 caseId = _openCase();
        _expectUnauthorized(investigator, JUDGE_ROLE);
        vm.prank(investigator);
        custody.closeCase(caseId);
    }

    function test_RevertWhen_ClosingUnknownCase() public {
        vm.expectRevert(EvidenceCustody.CaseNotFound.selector);
        vm.prank(judge);
        custody.closeCase(7);
    }

    // =============================================================
    //                           PAUSE
    // =============================================================

    function test_PauseBlocksWritesButNotReads() public {
        (uint256 caseId, uint256 id) = _setupEvidence();
        vm.prank(investigator);
        custody.requestTransfer(id, analyst, "before pause");

        custody.pause();
        assertTrue(custody.paused());

        bytes4 paused = Pausable.EnforcedPause.selector;

        vm.startPrank(investigator);
        vm.expectRevert(paused);
        custody.openCase("CASE-PAUSED");
        vm.expectRevert(paused);
        custody.registerEvidence(caseId, IMAGE_HASH_2, DESC);
        vm.expectRevert(paused);
        custody.cancelTransfer(id);
        vm.expectRevert(paused);
        custody.requestTransfer(id, judge, "x");
        vm.expectRevert(paused);
        custody.logAction(id, EvidenceCustody.ActionType.Note, bytes32(0), "x");
        vm.stopPrank();

        vm.expectRevert(paused);
        vm.prank(analyst);
        custody.acceptTransfer(id);

        vm.startPrank(judge);
        vm.expectRevert(paused);
        custody.admitEvidence(id, "x");
        vm.expectRevert(paused);
        custody.rejectEvidence(id, "x");
        vm.expectRevert(paused);
        custody.closeCase(caseId);
        vm.stopPrank();

        // Reads still work, and the admin can still manage roles.
        assertTrue(custody.verifyEvidence(id, IMAGE_HASH));
        assertEq(custody.getEvidence(id).custodian, investigator);
        custody.revokeRole(ANALYST_ROLE, analyst);

        // Unpause restores writes.
        custody.unpause();
        assertFalse(custody.paused());
        vm.prank(investigator);
        custody.cancelTransfer(id);
    }

    function test_RevertWhen_NonAdminPauses() public {
        _expectUnauthorized(judge, ADMIN_ROLE);
        vm.prank(judge);
        custody.pause();
    }

    function test_RevertWhen_NonAdminUnpauses() public {
        custody.pause();
        _expectUnauthorized(investigator, ADMIN_ROLE);
        vm.prank(investigator);
        custody.unpause();
    }

    // =============================================================
    //                     VERIFY AND GETTERS
    // =============================================================

    function test_VerifySameHashTrueOneByteChangedFalse() public {
        (, uint256 id) = _setupEvidence();
        assertTrue(custody.verifyEvidence(id, IMAGE_HASH));

        // Flip one bit of the last byte.
        bytes32 tampered = IMAGE_HASH ^ bytes32(uint256(1));
        assertFalse(custody.verifyEvidence(id, tampered));

        // The hash of a file with one character changed is completely different.
        assertFalse(custody.verifyEvidence(id, sha256("disk-image.dd contentS")));
    }

    function test_VerifyUnknownEvidenceReturnsFalse() public view {
        assertFalse(custody.verifyEvidence(99, IMAGE_HASH));
        // Guard: an unknown ID has an empty stored hash; zero must NOT verify.
        assertFalse(custody.verifyEvidence(99, bytes32(0)));
    }

    /// @notice Fuzz test: any hash other than the registered one fails verification.
    function testFuzz_VerifyRejectsAnyOtherHash(bytes32 other) public {
        vm.assume(other != IMAGE_HASH);
        (, uint256 id) = _setupEvidence();
        assertFalse(custody.verifyEvidence(id, other));
    }

    function test_RevertWhen_GettingUnknownEvidence() public {
        vm.expectRevert(EvidenceCustody.EvidenceNotFound.selector);
        custody.getEvidence(1);
    }

    function test_RevertWhen_GettingUnknownCase() public {
        vm.expectRevert(EvidenceCustody.CaseNotFound.selector);
        custody.getCase(1);
    }

    function test_RevertWhen_ListingEvidenceOfUnknownCase() public {
        vm.expectRevert(EvidenceCustody.CaseNotFound.selector);
        custody.getEvidenceIdsByCase(1);
    }

    function test_EvidenceIdByHashLookup() public {
        (, uint256 id) = _setupEvidence();
        assertEq(custody.evidenceIdByHash(IMAGE_HASH), id);
        assertEq(custody.evidenceIdByHash(IMAGE_HASH_2), 0);
    }

    // =============================================================
    //                  FULL SCENARIO (SECTION 13)
    // =============================================================

    function test_FullDemoScenario() public {
        vm.startPrank(investigator);
        uint256 caseId = custody.openCase("CASE-2026-001");
        uint256 id = custody.registerEvidence(caseId, IMAGE_HASH, DESC);
        custody.requestTransfer(id, analyst, "Sent to lab for analysis");
        vm.stopPrank();

        vm.startPrank(analyst);
        custody.acceptTransfer(id);
        custody.logAction(id, EvidenceCustody.ActionType.ImageCopied, bytes32(0), "Working copy made");
        custody.logAction(id, EvidenceCustody.ActionType.ReportAttached, REPORT_HASH, "Final report v1");
        custody.requestTransfer(id, judge, "Analysis complete");
        vm.stopPrank();

        vm.prank(judge);
        custody.acceptTransfer(id);

        assertTrue(custody.verifyEvidence(id, IMAGE_HASH));
        assertFalse(custody.verifyEvidence(id, IMAGE_HASH ^ bytes32(uint256(1))));

        vm.startPrank(judge);
        custody.admitEvidence(id, "Chain of custody complete");
        custody.closeCase(caseId);
        vm.stopPrank();

        assertEq(uint8(_status(id)), uint8(EvidenceCustody.Status.Admitted));
        assertTrue(custody.getCase(caseId).closed);
    }
}
