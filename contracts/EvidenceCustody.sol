// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";
import {Pausable} from "@openzeppelin/contracts/utils/Pausable.sol";

/// @title EvidenceCustody
/// @author Fares Gara (TEK-UP, Blockchain module)
/// @notice Records the chain of custody of digital evidence on Ethereum: registration by SHA-256
///         hash, two-step custody transfers, an action log, and the judge's final ruling.
/// @dev Design rules (cahier des charges, sections 7 and 9):
///      - Only hashes, neutral references and short texts are stored. Never personal data.
///      - Custody moves only when the receiver signs `acceptTransfer` (two-step transfer).
///      - The admin manages roles and the emergency pause but can never touch evidence.
///      - Every write follows: checks, then effects, then event. No external calls, no ETH.
///      - Timelines are rebuilt off-chain from events instead of storing history arrays.
///      - Not upgradeable: a fixed version is redeployed if a bug is found.
contract EvidenceCustody is AccessControl, Pausable {
    // =============================================================
    //                            ROLES
    // =============================================================

    /// @notice Police officer / first responder: opens cases, registers and hands over evidence.
    bytes32 public constant INVESTIGATOR_ROLE = keccak256("INVESTIGATOR_ROLE");
    /// @notice Digital forensics examiner: accepts evidence, logs copies, analysis and reports.
    bytes32 public constant ANALYST_ROLE = keccak256("ANALYST_ROLE");
    /// @notice Judge / court: accepts evidence, admits or rejects it, closes cases.
    bytes32 public constant JUDGE_ROLE = keccak256("JUDGE_ROLE");

    // =============================================================
    //                          LIMITS
    // =============================================================

    /// @notice Maximum length, in bytes, of a case reference (e.g. "CASE-2026-014").
    uint256 public constant MAX_REFERENCE_LENGTH = 32;
    /// @notice Maximum length, in bytes, of a description, reason or note.
    uint256 public constant MAX_TEXT_LENGTH = 140;

    // =============================================================
    //                         DATA MODEL
    // =============================================================

    /// @notice Lifecycle of an evidence item. `Admitted` and `Rejected` are final.
    enum Status {
        Active,
        PendingTransfer,
        Admitted,
        Rejected
    }

    /// @notice Kind of action logged by the current custodian.
    enum ActionType {
        ImageCopied,
        AnalysisStarted,
        ReportAttached,
        Note
    }

    /// @notice An investigation case, identified by a neutral reference.
    /// @dev The specification names the first field `reference`, which is a reserved keyword
    ///      in Solidity; it is therefore called `caseRef`.
    struct Case {
        string caseRef; // neutral ID, e.g. "CASE-2026-014"
        address openedBy;
        uint64 openedAt;
        bool closed;
    }

    /// @notice A piece of digital evidence, identified by the SHA-256 hash of its file.
    struct Evidence {
        uint256 caseId;
        bytes32 sha256Hash; // SHA-256 of the evidence file (32 bytes)
        string description; // short, no personal data
        address custodian; // current holder
        address pendingTo; // receiver of a pending transfer, or address(0)
        Status status;
        uint64 registeredAt;
    }

    /// @notice Number of cases opened so far. Case IDs run from 1 to `caseCount`.
    uint256 public caseCount;
    /// @notice Number of evidence items registered so far. Evidence IDs run from 1 to `evidenceCount`.
    uint256 public evidenceCount;

    /// @notice Cases by ID (IDs start at 1).
    mapping(uint256 => Case) public cases;
    /// @notice Evidence items by ID (IDs start at 1).
    mapping(uint256 => Evidence) public evidences;
    /// @notice Evidence ID registered for a given hash, or 0 if none (duplicate check and lookup).
    mapping(bytes32 => uint256) public evidenceIdByHash;
    /// @dev Evidence IDs belonging to each case.
    mapping(uint256 => uint256[]) private evidenceIdsByCase;
    /// @dev Number of evidence items of each case currently in `PendingTransfer`.
    ///      Lets `closeCase` check for pending transfers in O(1) instead of looping.
    mapping(uint256 => uint256) private pendingTransfersByCase;

    // =============================================================
    //                           EVENTS
    // =============================================================

    /// @notice A case was opened.
    event CaseOpened(uint256 indexed caseId, address indexed investigator, string caseRef, uint64 timestamp);

    /// @notice A piece of evidence was registered; the investigator is its first custodian.
    event EvidenceRegistered(
        uint256 indexed evidenceId,
        uint256 indexed caseId,
        address indexed investigator,
        bytes32 sha256Hash,
        string description,
        uint64 timestamp
    );

    /// @notice The custodian proposed to hand the evidence over to `to`.
    /// @dev `to` is indexed (instead of the sender) so a receiver can find its pending transfers (Inbox).
    event TransferRequested(
        uint256 indexed evidenceId,
        uint256 indexed caseId,
        address indexed to,
        address from,
        string reason,
        uint64 timestamp
    );

    /// @notice The custodian cancelled a pending transfer to `to`.
    event TransferCancelled(
        uint256 indexed evidenceId,
        uint256 indexed caseId,
        address indexed by,
        address to,
        uint64 timestamp
    );

    /// @notice The receiver accepted the transfer and became the new custodian.
    event TransferAccepted(
        uint256 indexed evidenceId,
        uint256 indexed caseId,
        address indexed to,
        address from,
        uint64 timestamp
    );

    /// @notice The custodian logged an action on the evidence.
    event ActionLogged(
        uint256 indexed evidenceId,
        uint256 indexed caseId,
        address indexed actor,
        ActionType actionType,
        bytes32 dataHash,
        string note,
        uint64 timestamp
    );

    /// @notice The judge admitted the evidence (final).
    event EvidenceAdmitted(
        uint256 indexed evidenceId,
        uint256 indexed caseId,
        address indexed judge,
        string reason,
        uint64 timestamp
    );

    /// @notice The judge rejected the evidence (final).
    event EvidenceRejected(
        uint256 indexed evidenceId,
        uint256 indexed caseId,
        address indexed judge,
        string reason,
        uint64 timestamp
    );

    /// @notice The judge closed a case; its evidence is now read-only.
    event CaseClosed(uint256 indexed caseId, address indexed judge, uint64 timestamp);

    // =============================================================
    //                        CUSTOM ERRORS
    // =============================================================

    /// @notice The case ID does not exist.
    error CaseNotFound();
    /// @notice The case is closed: its evidence is read-only.
    /// @dev Named `CaseClosed` in the specification; renamed because Solidity forbids an error
    ///      and an event (`CaseClosed`) with the same name.
    error CaseIsClosed();
    /// @notice The evidence ID does not exist.
    error EvidenceNotFound();
    /// @notice The hash is zero.
    error ZeroHash();
    /// @notice This hash is already registered.
    error DuplicateHash();
    /// @notice The caller is not the current custodian of the evidence.
    error NotCustodian();
    /// @notice The caller is not the receiver of the pending transfer.
    error NotPendingReceiver();
    /// @notice The receiver does not hold an operational role (investigator, analyst or judge).
    error ReceiverLacksRole();
    /// @notice The custodian tried to transfer the evidence to themselves.
    error SelfTransfer();
    /// @notice The evidence is not in the status required by this action.
    error InvalidStatus();
    /// @notice The case still has evidence in `PendingTransfer`.
    error TransferStillPending();
    /// @notice The case reference is empty.
    error EmptyReference();
    /// @notice The caller does not hold the role required for this custodian action.
    /// @dev Addition to the specification: a custodian whose role was revoked (e.g. stolen key)
    ///      can no longer move or modify the evidence.
    error CallerLacksRole();
    /// @notice A text is longer than allowed.
    /// @dev Addition to the specification: enforces the length limits of section 9 on-chain.
    error StringTooLong(uint256 maxLength);

    // =============================================================
    //                         CONSTRUCTOR
    // =============================================================

    /// @notice Deploys the contract; the deployer becomes the admin (head of the lab or court registry).
    constructor() {
        _grantRole(DEFAULT_ADMIN_ROLE, msg.sender);
    }

    // =============================================================
    //                        ADMIN: PAUSE
    // =============================================================

    /// @notice Emergency stop: blocks every write function. Reads and verification keep working.
    function pause() external onlyRole(DEFAULT_ADMIN_ROLE) {
        _pause();
    }

    /// @notice Lifts the emergency stop.
    function unpause() external onlyRole(DEFAULT_ADMIN_ROLE) {
        _unpause();
    }

    // =============================================================
    //                    INVESTIGATOR: REGISTER
    // =============================================================

    /// @notice Opens a new case.
    /// @param ref Neutral case reference (e.g. "CASE-2026-014"), 1 to 32 bytes, no personal data.
    /// @return caseId ID of the new case.
    function openCase(string calldata ref) external whenNotPaused onlyRole(INVESTIGATOR_ROLE) returns (uint256 caseId) {
        // Checks
        if (bytes(ref).length == 0) revert EmptyReference();
        _checkLength(ref, MAX_REFERENCE_LENGTH);

        // Effects
        caseId = ++caseCount;
        uint64 nowTs = uint64(block.timestamp);
        cases[caseId] = Case({caseRef: ref, openedBy: msg.sender, openedAt: nowTs, closed: false});

        // Event
        emit CaseOpened(caseId, msg.sender, ref, nowTs);
    }

    /// @notice Registers a piece of evidence by its SHA-256 hash, at acquisition.
    ///         The caller becomes its first custodian.
    /// @param caseId ID of an open case.
    /// @param hash SHA-256 hash of the evidence file (computed off-chain, in the browser).
    /// @param desc Short description, up to 140 bytes, no personal data.
    /// @return id ID of the new evidence item.
    function registerEvidence(uint256 caseId, bytes32 hash, string calldata desc)
        external
        whenNotPaused
        onlyRole(INVESTIGATOR_ROLE)
        returns (uint256 id)
    {
        // Checks
        _requireOpenCase(caseId);
        if (hash == bytes32(0)) revert ZeroHash();
        if (evidenceIdByHash[hash] != 0) revert DuplicateHash();
        _checkLength(desc, MAX_TEXT_LENGTH);

        // Effects
        id = ++evidenceCount;
        uint64 nowTs = uint64(block.timestamp);
        evidences[id] = Evidence({
            caseId: caseId,
            sha256Hash: hash,
            description: desc,
            custodian: msg.sender,
            pendingTo: address(0),
            status: Status.Active,
            registeredAt: nowTs
        });
        evidenceIdByHash[hash] = id;
        evidenceIdsByCase[caseId].push(id);

        // Event
        emit EvidenceRegistered(id, caseId, msg.sender, hash, desc, nowTs);
    }

    // =============================================================
    //                    CUSTODY: TWO-STEP TRANSFER
    // =============================================================

    /// @notice Proposes to hand the evidence over to `to`. The caller keeps custody until `to` accepts.
    /// @param id Evidence ID.
    /// @param to Receiver; must hold the investigator, analyst or judge role.
    /// @param reason Short reason for the handover, up to 140 bytes.
    function requestTransfer(uint256 id, address to, string calldata reason) external whenNotPaused {
        // Checks
        Evidence storage ev = _requireCustodianAction(id);
        if (ev.status != Status.Active) revert InvalidStatus();
        if (to == msg.sender) revert SelfTransfer();
        if (!_hasOperationalRole(to)) revert ReceiverLacksRole();
        _checkLength(reason, MAX_TEXT_LENGTH);

        // Effects
        ev.pendingTo = to;
        ev.status = Status.PendingTransfer;
        ++pendingTransfersByCase[ev.caseId];

        // Event
        emit TransferRequested(id, ev.caseId, to, msg.sender, reason, uint64(block.timestamp));
    }

    /// @notice Cancels a pending transfer before it is accepted.
    /// @param id Evidence ID.
    function cancelTransfer(uint256 id) external whenNotPaused {
        // Checks
        Evidence storage ev = _requireCustodianAction(id);
        if (ev.status != Status.PendingTransfer) revert InvalidStatus();

        // Effects
        address to = ev.pendingTo;
        ev.pendingTo = address(0);
        ev.status = Status.Active;
        --pendingTransfersByCase[ev.caseId];

        // Event
        emit TransferCancelled(id, ev.caseId, msg.sender, to, uint64(block.timestamp));
    }

    /// @notice Accepts a pending transfer. Custody moves to the caller only now.
    /// @param id Evidence ID.
    function acceptTransfer(uint256 id) external whenNotPaused {
        // Checks
        Evidence storage ev = _requireEvidence(id);
        if (ev.status != Status.PendingTransfer) revert InvalidStatus();
        if (msg.sender != ev.pendingTo) revert NotPendingReceiver();
        if (!_hasOperationalRole(msg.sender)) revert ReceiverLacksRole();

        // Effects
        address from = ev.custodian;
        ev.custodian = msg.sender;
        ev.pendingTo = address(0);
        ev.status = Status.Active;
        --pendingTransfersByCase[ev.caseId];

        // Event
        emit TransferAccepted(id, ev.caseId, msg.sender, from, uint64(block.timestamp));
    }

    // =============================================================
    //                         ACTION LOG
    // =============================================================

    /// @notice Logs an action on the evidence (copy, analysis, report, note).
    ///         Only the current custodian, as investigator or analyst.
    /// @param id Evidence ID.
    /// @param actionType Kind of action.
    /// @param dataHash Optional hash of related data (e.g. SHA-256 of the analysis report), or zero.
    /// @param note Short note, up to 140 bytes.
    function logAction(uint256 id, ActionType actionType, bytes32 dataHash, string calldata note)
        external
        whenNotPaused
    {
        // Checks
        Evidence storage ev = _requireCustodian(id);
        if (!hasRole(INVESTIGATOR_ROLE, msg.sender) && !hasRole(ANALYST_ROLE, msg.sender)) {
            revert CallerLacksRole();
        }
        if (ev.status != Status.Active) revert InvalidStatus();
        _checkLength(note, MAX_TEXT_LENGTH);

        // Effects: none in storage, the log lives in the event (saves gas).

        // Event
        emit ActionLogged(id, ev.caseId, msg.sender, actionType, dataHash, note, uint64(block.timestamp));
    }

    // =============================================================
    //                       JUDGE: RULING
    // =============================================================

    /// @notice Admits the evidence. Final: the item can no longer change.
    /// @param id Evidence ID; the judge must be its current custodian.
    /// @param reason Short reason for the ruling, up to 140 bytes.
    function admitEvidence(uint256 id, string calldata reason) external whenNotPaused onlyRole(JUDGE_ROLE) {
        Evidence storage ev = _requireJudgeRuling(id, reason);
        ev.status = Status.Admitted;
        emit EvidenceAdmitted(id, ev.caseId, msg.sender, reason, uint64(block.timestamp));
    }

    /// @notice Rejects the evidence. Final: the item can no longer change.
    /// @param id Evidence ID; the judge must be its current custodian.
    /// @param reason Short reason for the ruling, up to 140 bytes.
    function rejectEvidence(uint256 id, string calldata reason) external whenNotPaused onlyRole(JUDGE_ROLE) {
        Evidence storage ev = _requireJudgeRuling(id, reason);
        ev.status = Status.Rejected;
        emit EvidenceRejected(id, ev.caseId, msg.sender, reason, uint64(block.timestamp));
    }

    /// @notice Closes a case. All its evidence becomes read-only.
    /// @param caseId ID of an open case with no pending transfer.
    function closeCase(uint256 caseId) external whenNotPaused onlyRole(JUDGE_ROLE) {
        // Checks
        Case storage c = _requireOpenCase(caseId);
        if (pendingTransfersByCase[caseId] != 0) revert TransferStillPending();

        // Effects
        c.closed = true;

        // Event
        emit CaseClosed(caseId, msg.sender, uint64(block.timestamp));
    }

    // =============================================================
    //                    PUBLIC READS (FREE)
    // =============================================================

    /// @notice Checks a file's hash against the registered hash of an evidence item.
    /// @param id Evidence ID.
    /// @param hash SHA-256 hash of the file to check.
    /// @return True if the evidence exists and the hashes match, false otherwise.
    function verifyEvidence(uint256 id, bytes32 hash) external view returns (bool) {
        bytes32 registered = evidences[id].sha256Hash;
        // Slither false positives, reviewed: an exact hash match IS the integrity check
        // (not a balance comparison), and no timestamp is involved.
        // slither-disable-next-line incorrect-equality,timestamp
        return registered != bytes32(0) && registered == hash;
    }

    /// @notice Returns an evidence item.
    /// @param id Evidence ID.
    /// @return The evidence item (reverts with `EvidenceNotFound` if it does not exist).
    function getEvidence(uint256 id) external view returns (Evidence memory) {
        return _requireEvidence(id);
    }

    /// @notice Returns a case.
    /// @param caseId Case ID.
    /// @return The case (reverts with `CaseNotFound` if it does not exist).
    function getCase(uint256 caseId) external view returns (Case memory) {
        return _requireCase(caseId);
    }

    /// @notice Returns the IDs of the evidence items of a case.
    /// @param caseId Case ID.
    /// @return The evidence IDs, in registration order.
    function getEvidenceIdsByCase(uint256 caseId) external view returns (uint256[] memory) {
        _requireCase(caseId);
        return evidenceIdsByCase[caseId];
    }

    /// @notice Tells whether an address holds an operational role (investigator, analyst or judge).
    /// @param account Address to check.
    /// @return True if the account can hold custody of evidence.
    function hasOperationalRole(address account) external view returns (bool) {
        return _hasOperationalRole(account);
    }

    // =============================================================
    //                     INTERNAL HELPERS
    // =============================================================

    /// @dev Reverts with `CaseNotFound` if the case does not exist.
    function _requireCase(uint256 caseId) private view returns (Case storage c) {
        c = cases[caseId];
        if (c.openedBy == address(0)) revert CaseNotFound();
    }

    /// @dev Reverts if the case does not exist or is closed.
    function _requireOpenCase(uint256 caseId) private view returns (Case storage c) {
        c = _requireCase(caseId);
        if (c.closed) revert CaseIsClosed();
    }

    /// @dev Reverts with `EvidenceNotFound` if the evidence does not exist.
    function _requireEvidence(uint256 id) private view returns (Evidence storage ev) {
        ev = evidences[id];
        if (ev.custodian == address(0)) revert EvidenceNotFound();
    }

    /// @dev Evidence exists, its case is open, and the caller is its custodian.
    function _requireCustodian(uint256 id) private view returns (Evidence storage ev) {
        ev = _requireEvidence(id);
        if (cases[ev.caseId].closed) revert CaseIsClosed();
        if (ev.custodian != msg.sender) revert NotCustodian();
    }

    /// @dev Custodian checks, plus the caller still holds an operational role.
    function _requireCustodianAction(uint256 id) private view returns (Evidence storage ev) {
        ev = _requireCustodian(id);
        if (!_hasOperationalRole(msg.sender)) revert CallerLacksRole();
    }

    /// @dev Shared checks for `admitEvidence` and `rejectEvidence` (role checked by the modifier).
    function _requireJudgeRuling(uint256 id, string calldata reason) private view returns (Evidence storage ev) {
        ev = _requireCustodian(id);
        if (ev.status != Status.Active) revert InvalidStatus();
        _checkLength(reason, MAX_TEXT_LENGTH);
    }

    /// @dev True if `account` holds the investigator, analyst or judge role.
    function _hasOperationalRole(address account) private view returns (bool) {
        return hasRole(INVESTIGATOR_ROLE, account) || hasRole(ANALYST_ROLE, account) || hasRole(JUDGE_ROLE, account);
    }

    /// @dev Reverts with `StringTooLong` if `s` is longer than `maxLength` bytes.
    function _checkLength(string calldata s, uint256 maxLength) private pure {
        if (bytes(s).length > maxLength) revert StringTooLong(maxLength);
    }
}
