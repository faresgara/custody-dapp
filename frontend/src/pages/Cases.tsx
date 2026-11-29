import { useState } from "react";
import { Link } from "react-router-dom";
import { Address, Card, ErrorBox, Loading, TxStatus } from "../components/common";
import { RoleGate } from "../components/RoleGate";
import { eventArg, fetchAllCases, fetchEvidenceOfCase } from "../contract";
import { byteLength, formatDate } from "../lib/format";
import { useAsync } from "../lib/useAsync";
import { useTx } from "../web3/useTx";
import { useWeb3 } from "../web3/Web3Context";

function OpenCaseForm() {
  const tx = useTx();
  const [ref, setRef] = useState("");
  const [newId, setNewId] = useState<number | null>(null);
  const tooLong = byteLength(ref) > 32;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const receipt = await tx.send("Open case", (c) => c.openCase(ref.trim()));
    if (receipt) {
      setNewId(Number(eventArg(receipt, "CaseOpened", "caseId")));
      setRef("");
    }
  }

  return (
    <Card title="Open a new case">
      <form onSubmit={submit}>
        <div className="field">
          <label htmlFor="ref">Case reference</label>
          <input id="ref" placeholder="CASE-2026-001" value={ref} onChange={(e) => setRef(e.target.value)} />
          <div className={`hint ${tooLong ? "bad-text" : ""}`}>
            Neutral reference only, <strong>no names or personal data</strong>: it is public forever. {byteLength(ref)}/32
          </div>
        </div>
        <button className="btn primary" disabled={!ref.trim() || tooLong || tx.busy}>
          Open case
        </button>
      </form>
      <TxStatus tx={tx} success={newId ? <Link to={`/cases/${newId}`}>Go to case #{newId} →</Link> : null} />
    </Card>
  );
}

export default function Cases() {
  const { readContract, refreshKey, roles, contractStatus } = useWeb3();
  const cases = useAsync(async () => {
    if (!readContract || contractStatus !== "ok") return [];
    const list = await fetchAllCases(readContract);
    const counts = await Promise.all(list.map((c) => fetchEvidenceOfCase(readContract, c.id).then((e) => e.length)));
    return list.map((c, i) => ({ ...c, evidenceCount: counts[i] })).reverse();
  }, [readContract, refreshKey, contractStatus]);

  return (
    <RoleGate roles={["investigator", "analyst", "judge", "admin"]}>
      <h1>Cases</h1>
      {roles.investigator && <OpenCaseForm />}
      <Card title="All cases">
        <ErrorBox message={cases.error} />
        {!cases.data && cases.loading && <Loading />}
        {cases.data && cases.data.length === 0 && <p className="muted">No case yet.</p>}
        {cases.data && cases.data.length > 0 && (
          <table className="table">
            <thead>
              <tr>
                <th>#</th>
                <th>Reference</th>
                <th>Opened by</th>
                <th>Opened</th>
                <th>Evidence</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {cases.data.map((c) => (
                <tr key={c.id}>
                  <td>{c.id}</td>
                  <td>
                    <Link to={`/cases/${c.id}`}>{c.caseRef}</Link>
                  </td>
                  <td>
                    <Address value={c.openedBy} />
                  </td>
                  <td>{formatDate(c.openedAt)}</td>
                  <td>{c.evidenceCount}</td>
                  <td>{c.closed ? <span className="badge">Closed</span> : <span className="badge ok">Open</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
    </RoleGate>
  );
}
