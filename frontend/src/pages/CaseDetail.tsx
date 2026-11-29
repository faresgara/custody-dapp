import { Link, useParams } from "react-router-dom";
import { Address, Card, ErrorBox, Hash, Loading, StatusBadge, TxStatus } from "../components/common";
import { Status, fetchCase, fetchEvidenceOfCase } from "../contract";
import { formatDate } from "../lib/format";
import { useAsync } from "../lib/useAsync";
import { useTx } from "../web3/useTx";
import { useWeb3 } from "../web3/Web3Context";

export default function CaseDetail() {
  const caseId = Number(useParams().id);
  const { readContract, refreshKey, roles, contractStatus } = useWeb3();
  const tx = useTx();

  const data = useAsync(async () => {
    if (!readContract || contractStatus !== "ok") return null;
    const [info, evidence] = await Promise.all([fetchCase(readContract, caseId), fetchEvidenceOfCase(readContract, caseId)]);
    return { info, evidence };
  }, [readContract, caseId, refreshKey, contractStatus]);

  if (data.error) return <ErrorBox message={data.error} />;
  if (!data.data) return <Loading />;
  const { info, evidence } = data.data;
  const pending = evidence.filter((e) => e.status === Status.PendingTransfer).length;

  async function closeCase() {
    if (!confirm(`Close ${info.caseRef}? All its evidence becomes read-only. This cannot be undone.`)) return;
    await tx.send("Close case", (c) => c.closeCase(caseId));
  }

  return (
    <>
      <div className="page-head">
        <div>
          <div className="muted small">Case #{info.id}</div>
          <h1>{info.caseRef}</h1>
        </div>
        <div className="actions">
          <Link className="btn" to={`/report/${caseId}`}>
            Printable report
          </Link>
          {roles.investigator && !info.closed && (
            <Link className="btn primary" to={`/register?case=${caseId}`}>
              Register evidence
            </Link>
          )}
        </div>
      </div>

      <Card title="Case">
        <dl className="kv">
          <dt>Status</dt>
          <dd>{info.closed ? <span className="badge">Closed: evidence is read-only</span> : <span className="badge ok">Open</span>}</dd>
          <dt>Opened by</dt>
          <dd>
            <Address value={info.openedBy} />
          </dd>
          <dt>Opened</dt>
          <dd>{formatDate(info.openedAt)}</dd>
        </dl>
        {roles.judge && !info.closed && (
          <div className="action-row">
            <button className="btn danger" disabled={tx.busy || pending > 0} onClick={closeCase}>
              Close case
            </button>
            {pending > 0 && <span className="hint">{pending} transfer(s) still pending: they must be accepted or cancelled first.</span>}
          </div>
        )}
        <TxStatus tx={tx} />
      </Card>

      <Card title={`Evidence (${evidence.length})`}>
        {evidence.length === 0 ? (
          <p className="muted">No evidence registered in this case yet.</p>
        ) : (
          <table className="table">
            <thead>
              <tr>
                <th>#</th>
                <th>Description</th>
                <th>SHA-256</th>
                <th>Custodian</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {evidence.map((e) => (
                <tr key={e.id}>
                  <td>{e.id}</td>
                  <td>
                    <Link to={`/evidence/${e.id}`}>{e.description || "(no description)"}</Link>
                  </td>
                  <td>
                    <Hash value={e.sha256Hash} short />
                  </td>
                  <td>
                    <Address value={e.custodian} />
                  </td>
                  <td>
                    <StatusBadge status={e.status} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
    </>
  );
}
