import type { Contract, ContractEventName, EventLog, Log } from "ethers";
import { DEPLOY_BLOCK } from "../config/networks";
import { ACTION_LABEL, type ActionType, type RoleKey, roleKeyOf } from "../contract";

/**
 * Reads every log matching `filter` since the deployment block.
 * Public RPC providers limit the block range of one query, so on error the range is split in two
 * and retried (adaptive chunking). Local chains answer in a single query.
 */
export async function queryAll(contract: Contract, filter: ContractEventName, fromBlock = DEPLOY_BLOCK): Promise<EventLog[]> {
  const provider = contract.runner?.provider;
  if (!provider) throw new Error("No provider");
  const latest = await provider.getBlockNumber();

  async function range(from: number, to: number): Promise<(EventLog | Log)[]> {
    try {
      return await contract.queryFilter(filter, from, to);
    } catch (e) {
      if (to - from < 10) throw e;
      const mid = Math.floor((from + to) / 2);
      return [...(await range(from, mid)), ...(await range(mid + 1, to))];
    }
  }

  const logs = await range(fromBlock, latest);
  return logs.filter((l): l is EventLog => "args" in l);
}

const byChainOrder = (a: Log, b: Log) => a.blockNumber - b.blockNumber || a.index - b.index;

// ---------------------------------------------------------------- timeline

export type TimelineKind =
  | "registered"
  | "requested"
  | "cancelled"
  | "accepted"
  | "action"
  | "admitted"
  | "rejected";

export interface TimelineEntry {
  kind: TimelineKind;
  title: string;
  actor: string;
  /** Counterpart address (receiver or previous custodian), if any. */
  other?: string;
  detail?: string;
  dataHash?: string;
  timestamp: number;
  txHash: string;
  blockNumber: number;
}

/** Rebuilds the custody timeline of one evidence item from the contract events (FR-11). */
export async function loadTimeline(c: Contract, evidenceId: number): Promise<TimelineEntry[]> {
  const f = c.filters;
  const groups = await Promise.all([
    queryAll(c, f.EvidenceRegistered(evidenceId)),
    queryAll(c, f.TransferRequested(evidenceId)),
    queryAll(c, f.TransferCancelled(evidenceId)),
    queryAll(c, f.TransferAccepted(evidenceId)),
    queryAll(c, f.ActionLogged(evidenceId)),
    queryAll(c, f.EvidenceAdmitted(evidenceId)),
    queryAll(c, f.EvidenceRejected(evidenceId)),
  ]);

  return groups
    .flat()
    .sort(byChainOrder)
    .map((log): TimelineEntry => {
      const a = log.args;
      const base = { timestamp: Number(a.timestamp), txHash: log.transactionHash, blockNumber: log.blockNumber };
      switch (log.eventName) {
        case "EvidenceRegistered":
          return { ...base, kind: "registered", title: "Registered at acquisition", actor: a.investigator, detail: a.description, dataHash: a.sha256Hash };
        case "TransferRequested":
          return { ...base, kind: "requested", title: "Transfer requested", actor: a.from, other: a.to, detail: a.reason };
        case "TransferCancelled":
          return { ...base, kind: "cancelled", title: "Transfer cancelled", actor: a.by, other: a.to };
        case "TransferAccepted":
          return { ...base, kind: "accepted", title: "Custody accepted", actor: a.to, other: a.from };
        case "ActionLogged":
          return {
            ...base,
            kind: "action",
            title: ACTION_LABEL[Number(a.actionType) as ActionType],
            actor: a.actor,
            detail: a.note,
            dataHash: a.dataHash,
          };
        case "EvidenceAdmitted":
          return { ...base, kind: "admitted", title: "Admitted by the court", actor: a.judge, detail: a.reason };
        default:
          return { ...base, kind: "rejected", title: "Rejected by the court", actor: a.judge, detail: a.reason };
      }
    });
}

// ---------------------------------------------------------------- role directory

/** Current roles of every address that ever received one, rebuilt from OpenZeppelin's role events. */
export type RoleDirectory = Map<string, Set<RoleKey>>;

export async function loadRoleDirectory(c: Contract): Promise<RoleDirectory> {
  const [granted, revoked] = await Promise.all([queryAll(c, c.filters.RoleGranted()), queryAll(c, c.filters.RoleRevoked())]);
  const dir: RoleDirectory = new Map();
  for (const log of [...granted, ...revoked].sort(byChainOrder)) {
    const role = roleKeyOf(log.args.role);
    if (!role) continue;
    const account = String(log.args.account).toLowerCase();
    const set = dir.get(account) ?? new Set<RoleKey>();
    if (log.eventName === "RoleGranted") set.add(role);
    else set.delete(role);
    dir.set(account, set);
  }
  return dir;
}

/** Evidence IDs with a transfer ever addressed to `account` (indexed `to` topic) — used by the Inbox. */
export async function loadIncomingTransferIds(c: Contract, account: string): Promise<number[]> {
  const logs = await queryAll(c, c.filters.TransferRequested(null, null, account));
  return [...new Set(logs.map((l) => Number(l.args.evidenceId)))];
}
