import { Contract, type ContractRunner, type ContractTransactionReceipt, Interface, ZeroAddress, ZeroHash, id } from "ethers";
import abi from "./EvidenceCustody.abi.json";

export const ABI = abi;

/** Mirrors `enum Status` in EvidenceCustody.sol. */
export enum Status {
  Active = 0,
  PendingTransfer = 1,
  Admitted = 2,
  Rejected = 3,
}

/** Mirrors `enum ActionType` in EvidenceCustody.sol. */
export enum ActionType {
  ImageCopied = 0,
  AnalysisStarted = 1,
  ReportAttached = 2,
  Note = 3,
}

export const STATUS_LABEL: Record<Status, string> = {
  [Status.Active]: "Active",
  [Status.PendingTransfer]: "Pending transfer",
  [Status.Admitted]: "Admitted",
  [Status.Rejected]: "Rejected",
};

export const ACTION_LABEL: Record<ActionType, string> = {
  [ActionType.ImageCopied]: "Image copied",
  [ActionType.AnalysisStarted]: "Analysis started",
  [ActionType.ReportAttached]: "Report attached",
  [ActionType.Note]: "Note",
};

export type RoleKey = "admin" | "investigator" | "analyst" | "judge";

/** Role identifiers, exactly as in the contract: keccak256 of the role name; the admin role is 0x00. */
export const ROLES: Record<RoleKey, string> = {
  admin: ZeroHash,
  investigator: id("INVESTIGATOR_ROLE"),
  analyst: id("ANALYST_ROLE"),
  judge: id("JUDGE_ROLE"),
};

export const OPERATIONAL_ROLES: RoleKey[] = ["investigator", "analyst", "judge"];

export function roleKeyOf(roleId: string): RoleKey | undefined {
  return (Object.keys(ROLES) as RoleKey[]).find((k) => ROLES[k] === roleId);
}

export const ROLE_LABEL: Record<RoleKey, string> = {
  admin: "Admin",
  investigator: "Investigator",
  analyst: "Forensic analyst",
  judge: "Judge",
};

export interface CaseInfo {
  id: number;
  caseRef: string;
  openedBy: string;
  openedAt: number;
  closed: boolean;
}

export interface EvidenceInfo {
  id: number;
  caseId: number;
  sha256Hash: string;
  description: string;
  custodian: string;
  pendingTo: string;
  status: Status;
  registeredAt: number;
}

export const getContract = (address: string, runner: ContractRunner) => new Contract(address, ABI, runner);

const iface = new Interface(ABI);

/** Reads one argument of an event emitted in a transaction receipt (e.g. the new evidence ID). */
export function eventArg(receipt: ContractTransactionReceipt, event: string, arg: string): unknown {
  for (const log of receipt.logs) {
    try {
      const parsed = iface.parseLog(log);
      if (parsed?.name === event) return parsed.args[arg];
    } catch {
      /* log from another contract */
    }
  }
  return undefined;
}

export async function fetchCase(c: Contract, id: number): Promise<CaseInfo> {
  const r = await c.getCase(id);
  return { id, caseRef: r.caseRef, openedBy: r.openedBy, openedAt: Number(r.openedAt), closed: r.closed };
}

export async function fetchEvidence(c: Contract, id: number): Promise<EvidenceInfo> {
  const r = await c.getEvidence(id);
  return {
    id,
    caseId: Number(r.caseId),
    sha256Hash: r.sha256Hash,
    description: r.description,
    custodian: r.custodian,
    pendingTo: r.pendingTo === ZeroAddress ? "" : r.pendingTo,
    status: Number(r.status) as Status,
    registeredAt: Number(r.registeredAt),
  };
}

export async function fetchAllCases(c: Contract): Promise<CaseInfo[]> {
  const count = Number(await c.caseCount());
  return Promise.all(Array.from({ length: count }, (_, i) => fetchCase(c, i + 1)));
}

export async function fetchEvidenceOfCase(c: Contract, caseId: number): Promise<EvidenceInfo[]> {
  const ids: bigint[] = await c.getEvidenceIdsByCase(caseId);
  return Promise.all(ids.map((id) => fetchEvidence(c, Number(id))));
}
