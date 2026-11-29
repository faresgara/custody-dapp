import { useParams } from "react-router-dom";
import { Address, ErrorBox, Hash, Loading, StatusBadge } from "../components/common";
import { Timeline } from "../components/Timeline";
import { CONTRACT_ADDRESS, NETWORK } from "../config/networks";
import { fetchCase, fetchEvidenceOfCase } from "../contract";
import { loadTimeline } from "../lib/events";
import { formatDate } from "../lib/format";
import { useAsync } from "../lib/useAsync";
import { useWeb3 } from "../web3/Web3Context";

/** FR-16: printable chain-of-custody report for a case, built only from on-chain data. */
export default function Report() {
  const caseId = Number(useParams().id);
  const { readContract, contractStatus } = useWeb3();

  // No refreshKey dependency: a report is a snapshot.
  const data = useAsync(async () => {
    if (!readContract || contractStatus !== "ok") return null;
    const [info, evidence] = await Promise.all([fetchCase(readContract, caseId), fetchEvidenceOfCase(readContract, caseId)]);
    const timelines = await Promise.all(evidence.map((e) => loadTimeline(readContract, e.id)));
    return { info, evidence, timelines, generatedAt: Math.floor(Date.now() / 1000) };
  }, [readContract, caseId, contractStatus]);

  if (data.error) return <ErrorBox message={data.error} />;
  if (!data.data) return <Loading />;
  const { info, evidence, timelines, generatedAt } = data.data;

  return (
    <article className="report">
      <div className="no-print action-row">
        <button className="btn primary" onClick={() => window.print()}>
          Print / save as PDF
        </button>
      </div>

      <header className="report-head">
        <div className="muted small">Chain of custody report</div>
        <h1>{info.caseRef}</h1>
        <dl className="kv">
          <dt>Case status</dt>
          <dd>{info.closed ? "Closed" : "Open"}</dd>
          <dt>Opened</dt>
          <dd>
            {formatDate(info.openedAt)} by <Address value={info.openedBy} full />
          </dd>
          <dt>Source</dt>
          <dd>
            EvidenceCustody contract <code>{CONTRACT_ADDRESS}</code> on {NETWORK.name} (chain ID {NETWORK.chainId})
          </dd>
          <dt>Generated</dt>
          <dd>{formatDate(generatedAt)}</dd>
        </dl>
      </header>

      {evidence.map((ev, i) => (
        <section key={ev.id} className="report-item">
          <h2>
            Evidence #{ev.id} — {ev.description || "(no description)"} <StatusBadge status={ev.status} />
          </h2>
          <dl className="kv">
            <dt>SHA-256</dt>
            <dd>
              <Hash value={ev.sha256Hash} />
            </dd>
            <dt>Registered</dt>
            <dd>{formatDate(ev.registeredAt)}</dd>
            <dt>Current custodian</dt>
            <dd>
              <Address value={ev.custodian} full />
            </dd>
          </dl>
          <h3>Custody timeline</h3>
          <Timeline entries={timelines[i]} />
        </section>
      ))}
      {evidence.length === 0 && <p>No evidence registered in this case.</p>}

      <footer className="report-foot small">
        Every entry above is read from public blockchain events and can be checked independently on a block explorer. To
        verify a file, recompute its SHA-256 and compare it with the registered hash, or use the Verify page of this application.
      </footer>
    </article>
  );
}
