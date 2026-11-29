# Security review — EvidenceCustody.sol

Milestone 3 of the specification: static analysis, coverage, and a review of every check and error.

| Item | Result |
|---|---|
| Contract | `contracts/EvidenceCustody.sol` (Solidity 0.8.28, OpenZeppelin 5.6.1) |
| Tests | **75 passing** — 71 Solidity unit tests (incl. 1 fuzz test × 256 runs) + 4 TypeScript end-to-end tests |
| Line / statement coverage | **100% / 100%** (requirement: ≥ 90%) |
| Slither 0.11.6 (102 detectors) | **0 findings** — 2 false positives reviewed and suppressed (see §4) |
| Bytecode size | 14,336 bytes (limit 24,576) |

Reproduce: `npm test`, `npm run coverage`, `npm run slither`, `npm run gas`.

## 1. Permissions matrix — implementation and tests

Y = allowed, C = only as current custodian, R = only as designated receiver.

| Function | Allowed | How it is enforced | Misuse tests |
|---|---|---|---|
| `grantRole` / `revokeRole` | Admin | OpenZeppelin `onlyRole(getRoleAdmin(role))` | `NonAdminGrantsRole`, `NonAdminRevokesRole` |
| `pause` / `unpause` | Admin | `onlyRole(DEFAULT_ADMIN_ROLE)` | `NonAdminPauses`, `NonAdminUnpauses` |
| `openCase` | Investigator | `onlyRole(INVESTIGATOR_ROLE)` | `NonInvestigatorOpensCase`, `AdminTriesToTouchEvidence` |
| `registerEvidence` | Investigator | `onlyRole(INVESTIGATOR_ROLE)` | `NonInvestigatorRegisters` |
| `requestTransfer` / `cancelTransfer` | C (Inv., Analyst, Judge) | `custodian == msg.sender` + caller holds an operational role | `NonCustodianRequestsTransfer`, `ReceiverCancels`, `CustodianRoleRevoked` |
| `acceptTransfer` | R | `msg.sender == pendingTo` + receiver still holds a role | `WrongAccountAccepts`, `ReceiverRoleRevokedBeforeAccepting` |
| `logAction` | C (Inv., Analyst) | custodian + `INVESTIGATOR_ROLE` or `ANALYST_ROLE` | `NonCustodianLogsAction`, `JudgeCustodianLogsAction` |
| `admitEvidence` / `rejectEvidence` | C (Judge) | `onlyRole(JUDGE_ROLE)` + custodian | `NonJudgeAdmits`, `NonJudgeRejects`, `JudgeIsNotCustodian` |
| `closeCase` | Judge | `onlyRole(JUDGE_ROLE)` | `NonJudgeClosesCase` |
| `verifyEvidence`, getters | Anyone | `view`, no state change | `VerifyUnknownEvidenceReturnsFalse`, fuzz test |

Separation of duties: the admin holds no operational role, so it cannot open cases, register, move or log evidence (`test_RevertWhen_AdminTriesToTouchEvidence`).

## 2. Threats and controls (specification §9)

| Threat | Control in the contract | Proven by |
|---|---|---|
| Unauthorized user registers or moves evidence | Role checks and custodian checks on every write | Section 1 tests |
| Evidence pushed onto someone without their knowledge | Two-step transfer; custody moves only in `acceptTransfer` | `RequestThenAcceptMovesCustody` (custodian unchanged while pending) |
| Same file registered twice | `evidenceIdByHash` → `DuplicateHash`, across all cases | `RegisteringSameHashTwice`, `…InAnotherCase` |
| Changes after the judge's decision | `Admitted` / `Rejected` final; closed case blocks every write | `AdmittingAlreadyFinalEvidence`, `TransferringFinalEvidence`, `JudgeClosesCaseAndLaterWritesRevert` |
| Personal data on a public chain | Only hashes, neutral references, short texts; lengths capped on-chain (32 / 140 bytes) | `ReferenceTooLong`, `DescriptionTooLong`, `…ReasonTooLong`, `NoteTooLong` |
| Stolen key of an actor | Admin revokes the role: a revoked receiver cannot accept, a revoked custodian cannot move or modify | `ReceiverRoleRevokedBeforeAccepting`, `CustodianRoleRevoked` |
| Bug found after deployment | `Pausable` blocks every write, reads keep working | `PauseBlocksWritesButNotReads` (all 9 write functions) |
| Verification fooled by an unknown ID | `verifyEvidence` returns `false` when nothing is registered (zero hash never matches) | `VerifyUnknownEvidenceReturnsFalse`, fuzz test |

## 3. Code-quality rules (specification §9)

| Rule | Status |
|---|---|
| Solidity 0.8.x overflow checks; no `unchecked`, `delegatecall`, `selfdestruct`, `payable` | ✅ none present; the contract holds no ETH |
| Checks → effects → events in every function | ✅ no external calls at all, so no reentrancy surface |
| NatSpec on every public function | ✅ `@notice` / `@param` / `@return` |
| Custom errors instead of revert strings | ✅ 14 errors |
| No unbounded loops | ✅ `closeCase` uses a per-case pending counter instead of iterating evidence |

## 4. Slither findings reviewed

| Detector | Severity | Location | Verdict |
|---|---|---|---|
| `incorrect-equality` | Medium | `verifyEvidence`: `registered == hash` | **False positive.** The detector targets strict equality on balances or timestamps, which an attacker can manipulate. Here an exact hash match *is* the integrity check. |
| `timestamp` | Low | same line | **False positive.** No timestamp is compared; Slither associates the hash with `registeredAt`, which is stored in the same struct. |

Both are suppressed on that single line with `// slither-disable-next-line incorrect-equality,timestamp` and a justification comment.

## 5. Deviations from the specification

| # | Change | Reason |
|---|---|---|
| 1 | Error `CaseClosed` → `CaseIsClosed` | Name clash with the `CaseClosed` event (`Identifier already declared`). |
| 2 | `Case.reference` → `Case.caseRef` | `reference` is a reserved keyword in Solidity. |
| 3 | New error `CallerLacksRole` | A custodian whose role is revoked can no longer act; enforces "judge cannot `logAction`". |
| 4 | New error `StringTooLong(maxLength)` | Enforces the §9 length limits on-chain, not only in the UI. |
| 5 | `TransferRequested` indexes the receiver (`to`) | Lets the Inbox (FR-14) query transfers addressed to a user directly. |

## 6. Gas cost per action (Hardhat, unoptimized test build)

| Action | Gas |
|---|---|
| `openCase` | ~98,400 |
| `registerEvidence` | ~236,000 |
| `requestTransfer` | ~71,600 – 76,400 |
| `acceptTransfer` | ~45,500 – 47,800 |
| `logAction` | ~43,600 |
| `admitEvidence` / `rejectEvidence` | ~43,200 |
| `closeCase` | ~36,200 |
| `verifyEvidence` and getters | free when called off-chain |

Deployments use the optimized `production` profile, so on-chain costs are slightly lower.

## 7. Residual risks (accepted, documented)

- **Frozen evidence after a role revocation.** If a custodian's role is revoked, that evidence can no longer move. This is deliberate: freezing is safer than letting a stolen key move it, and the admin is by design unable to reassign custody.
- **Admin key.** The admin cannot touch evidence, but it can grant roles to new addresses, which could then register *new* items. History already on-chain cannot be altered. In production, the admin should be a multisig.
- **Role renunciation.** OpenZeppelin lets any account renounce its own roles, including the admin. Renouncing the last admin role would make role management impossible; operating procedure: never renounce the admin role.
- **Off-chain limits** (stated in the report): integrity is proven from registration onward only; the physical handover is not observed; Sepolia is public (a real deployment would use a permissioned network).
