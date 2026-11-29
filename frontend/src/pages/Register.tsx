import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { Card, ErrorBox, TxStatus } from "../components/common";
import { FileHasher } from "../components/FileHasher";
import { RoleGate } from "../components/RoleGate";
import { eventArg, fetchAllCases } from "../contract";
import { byteLength } from "../lib/format";
import { useAsync } from "../lib/useAsync";
import { useTx } from "../web3/useTx";
import { useWeb3 } from "../web3/Web3Context";

/**
 * Evidence registration (FR-04, FR-05), following the key flow of spec section 8:
 * 1. pick the file, hashed locally; 2. choose the case and describe it;
 * 3. MetaMask signs registerEvidence; 4. show the new ID and the transaction.
 */
export default function Register() {
  const { readContract, refreshKey, contractStatus } = useWeb3();
  const [params] = useSearchParams();
  const tx = useTx();
  const [caseId, setCaseId] = useState(params.get("case") ?? "");
  const [hash, setHash] = useState("");
  const [description, setDescription] = useState("");
  const [duplicateOf, setDuplicateOf] = useState(0);
  const [newId, setNewId] = useState<number | null>(null);

  const openCases = useAsync(async () => {
    if (!readContract || contractStatus !== "ok") return [];
    return (await fetchAllCases(readContract)).filter((c) => !c.closed);
  }, [readContract, refreshKey, contractStatus]);

  async function onHash(h: string) {
    setHash(h);
    setNewId(null);
    tx.reset();
    // Friendly early check (FR-05); the contract enforces it anyway with DuplicateHash.
    setDuplicateOf(readContract ? Number(await readContract.evidenceIdByHash(h)) : 0);
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const receipt = await tx.send("Register evidence", (c) => c.registerEvidence(Number(caseId), hash, description.trim()));
    if (receipt) setNewId(Number(eventArg(receipt, "EvidenceRegistered", "evidenceId")));
  }

  const descTooLong = byteLength(description) > 140;
  const canSubmit = !!caseId && !!hash && !duplicateOf && !descTooLong && !tx.busy;

  return (
    <RoleGate roles={["investigator"]}>
      <h1>Register evidence</h1>
      <p className="lead">
        Do this at acquisition, ideally behind a write blocker: the blockchain proves integrity from this moment on.
      </p>
      <Card>
        <form onSubmit={submit}>
          <FileHasher onHash={onHash} label="1. Evidence file (e.g. the disk image)" />
          {duplicateOf > 0 && (
            <div className="alert bad">
              This file is already registered as <Link to={`/evidence/${duplicateOf}`}>evidence #{duplicateOf}</Link>.
            </div>
          )}

          <div className="field">
            <label htmlFor="case">2. Case</label>
            <select id="case" value={caseId} onChange={(e) => setCaseId(e.target.value)}>
              <option value="">Choose an open case…</option>
              {openCases.data?.map((c) => (
                <option key={c.id} value={c.id}>
                  #{c.id} — {c.caseRef}
                </option>
              ))}
            </select>
            {openCases.data?.length === 0 && (
              <div className="hint">
                No open case. <Link to="/cases">Open one first.</Link>
              </div>
            )}
          </div>

          <div className="field">
            <label htmlFor="desc">3. Short description</label>
            <input
              id="desc"
              placeholder="Laptop SSD image, 256 GB"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
            <div className={`hint ${descTooLong ? "bad-text" : ""}`}>
              Describe the item, <strong>never the people</strong>: it is public forever. {byteLength(description)}/140
            </div>
          </div>

          <button className="btn primary" disabled={!canSubmit}>
            4. Sign and register
          </button>
        </form>
        <ErrorBox message={openCases.error} />
        <TxStatus
          tx={tx}
          success={
            newId ? (
              <div>
                Evidence <Link to={`/evidence/${newId}`}>#{newId}</Link> registered. You are its first custodian.
              </div>
            ) : null
          }
        />
      </Card>
    </RoleGate>
  );
}
