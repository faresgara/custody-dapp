import { Interface, isError } from "ethers";
import { ABI } from "../contract";

const iface = new Interface(ABI);

/** Plain-language messages for every custom error the contract (and OpenZeppelin) can return. */
const MESSAGES: Record<string, string> = {
  CaseNotFound: "This case does not exist.",
  CaseIsClosed: "This case is closed: its evidence is read-only.",
  EvidenceNotFound: "This evidence does not exist.",
  ZeroHash: "The file fingerprint is empty.",
  DuplicateHash: "This file is already registered as evidence.",
  NotCustodian: "You are not the current holder of this evidence.",
  NotPendingReceiver: "This transfer is not addressed to you.",
  ReceiverLacksRole: "The receiver is not an investigator, analyst or judge.",
  SelfTransfer: "You cannot transfer evidence to yourself.",
  InvalidStatus: "This action is not possible in the evidence's current state.",
  TransferStillPending: "A transfer is still pending in this case. It must be accepted or cancelled first.",
  EmptyReference: "The case reference cannot be empty.",
  CallerLacksRole: "Your role does not allow this action.",
  StringTooLong: "The text is too long.",
  AccessControlUnauthorizedAccount: "Your account does not have the role required for this action.",
  AccessControlBadConfirmation: "Role renunciation must be confirmed by the account itself.",
  EnforcedPause: "The contract is paused by the admin: no changes are possible right now.",
  ExpectedPause: "The contract is not paused.",
};

/** Looks for revert data anywhere inside a (possibly nested) wallet / RPC error object. */
function findRevertData(e: unknown, depth = 0): string | undefined {
  if (!e || typeof e !== "object" || depth > 5) return undefined;
  const obj = e as Record<string, unknown>;
  for (const key of ["data", "error", "info", "cause", "payload"]) {
    const v = obj[key];
    if (typeof v === "string" && /^0x[0-9a-fA-F]{8}/.test(v)) return v;
    const nested = findRevertData(v, depth + 1);
    if (nested) return nested;
  }
  return undefined;
}

/** Turns any error from ethers / MetaMask into a sentence a user can understand. */
export function explainError(e: unknown): string {
  if (isError(e, "ACTION_REJECTED")) return "You rejected the request in MetaMask.";
  if (isError(e, "INSUFFICIENT_FUNDS")) return "Not enough ETH in this account to pay the gas fee.";

  // Custom error from the contract
  const anyErr = e as { revert?: { name: string; args: unknown[] } };
  let name = anyErr?.revert?.name;
  let args = anyErr?.revert?.args;
  if (!name) {
    const data = findRevertData(e);
    if (data) {
      try {
        const parsed = iface.parseError(data);
        name = parsed?.name;
        args = parsed ? [...parsed.args] : undefined;
      } catch {
        /* not one of our errors */
      }
    }
  }
  if (name) {
    if (name === "StringTooLong" && args?.length) return `The text is too long (maximum ${args[0]} characters).`;
    return MESSAGES[name] ?? `The contract refused the action (${name}).`;
  }

  const msg = String((e as { shortMessage?: string; message?: string })?.shortMessage ?? (e as Error)?.message ?? e);
  if (/nonce too high|nonce.*expected/i.test(msg)) {
    return "MetaMask's transaction history is out of date (the local chain was restarted). In MetaMask: Settings > Advanced > Clear activity tab data.";
  }
  if (/failed to fetch|ECONNREFUSED|network error|could not detect network/i.test(msg)) {
    return "Cannot reach the blockchain node. Is `npm run node` running?";
  }
  return msg;
}
