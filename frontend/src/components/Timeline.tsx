import { ZeroHash } from "ethers";
import type { TimelineEntry } from "../lib/events";
import { formatDate } from "../lib/format";
import { Address, Hash, TxLink } from "./common";

const ICON: Record<TimelineEntry["kind"], string> = {
  registered: "●",
  requested: "→",
  cancelled: "×",
  accepted: "✓",
  action: "✎",
  admitted: "⚖",
  rejected: "⚖",
};

/** Custody timeline rebuilt from events; every entry links to its transaction (FR-11). */
export function Timeline({ entries }: { entries: TimelineEntry[] }) {
  if (!entries.length) return <p className="muted">No events yet.</p>;
  return (
    <ol className="timeline">
      {entries.map((e) => (
        <li key={e.txHash + e.kind + e.title} className={`tl-${e.kind}`}>
          <span className="tl-icon" aria-hidden>
            {ICON[e.kind]}
          </span>
          <div className="tl-body">
            <div className="tl-head">
              <strong>{e.title}</strong>
              <span className="muted small">{formatDate(e.timestamp)}</span>
            </div>
            <div className="small">
              by <Address value={e.actor} />
              {e.other && (
                <>
                  {e.kind === "accepted" ? " from " : " to "}
                  <Address value={e.other} />
                </>
              )}
            </div>
            {e.detail && <div className="tl-detail">“{e.detail}”</div>}
            {e.dataHash && e.dataHash !== ZeroHash && (
              <div className="small">
                {e.kind === "registered" ? "Evidence hash" : "Data hash"}: <Hash value={e.dataHash} short />
              </div>
            )}
            <div className="small muted">
              block {e.blockNumber} · tx <TxLink hash={e.txHash} />
            </div>
          </div>
        </li>
      ))}
    </ol>
  );
}
