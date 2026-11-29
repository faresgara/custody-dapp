import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { Card, ErrorBox, Hash } from "../components/common";
import { FileHasher } from "../components/FileHasher";
import { type EvidenceInfo, fetchEvidence } from "../contract";
import { explainError } from "../lib/errors";
import { useWeb3 } from "../web3/Web3Context";

type Result =
  | { kind: "match"; evidence: EvidenceInfo }
  | { kind: "tampered"; evidence: EvidenceInfo; computed: string }
  | { kind: "unknown"; computed: string };

/**
 * Public integrity check (FR-10): no wallet, no transaction, no gas.
 * With an evidence ID: compares the file with that item's registered hash.
 * Without an ID: looks the file's hash up among all registered evidence.
 */
export default function Verify() {
  const { readContract } = useWeb3();
  const [params] = useSearchParams();
  const [evidenceId, setEvidenceId] = useState(params.get("id") ?? "");
  const [hash, setHash] = useState("");
  const [result, setResult] = useState<Result | null>(null);
  const [error, setError] = useState("");
  const [checking, setChecking] = useState(false);

  async function check() {
    if (!readContract || !hash) return;
    setChecking(true);
    setError("");
    setResult(null);
    try {
      if (evidenceId.trim()) {
        const id = Number(evidenceId);
        const evidence = await fetchEvidence(readContract, id);
        const ok: boolean = await readContract.verifyEvidence(id, hash);
        setResult(ok ? { kind: "match", evidence } : { kind: "tampered", evidence, computed: hash });
      } else {
        const id = Number(await readContract.evidenceIdByHash(hash));
        setResult(id ? { kind: "match", evidence: await fetchEvidence(readContract, id) } : { kind: "unknown", computed: hash });
      }
    } catch (e) {
      setError(explainError(e));
    } finally {
      setChecking(false);
    }
  }

  return (
    <>
      <h1>Verify a file</h1>
      <p className="lead">
        Anyone (a judge, a defense lawyer, an auditor) can check that a file is exactly the one registered. The fingerprint
        is computed in your browser; the file is never uploaded. No wallet needed.
      </p>

      <Card>
        <div className="field">
          <label htmlFor="eid">Evidence ID (optional)</label>
          <input
            id="eid"
            inputMode="numeric"
            placeholder="e.g. 1 — leave empty to search by fingerprint"
            value={evidenceId}
            onChange={(e) => {
              setEvidenceId(e.target.value.replace(/\D/g, ""));
              setResult(null);
            }}
          />
        </div>
        <FileHasher
          label="File to check"
          onHash={(h) => {
            setHash(h);
            setResult(null);
          }}
        />
        <button className="btn primary" disabled={!hash || checking || !readContract} onClick={check}>
          {checking ? "Checking…" : "Verify"}
        </button>
        <ErrorBox message={error} />
      </Card>

      {result?.kind === "match" && (
        <div className="verdict ok">
          <div className="verdict-title">✓ Match</div>
          <p>
            This file is identical to{" "}
            <Link to={`/evidence/${result.evidence.id}`}>
              evidence #{result.evidence.id} — {result.evidence.description}
            </Link>
            . Not a single byte has changed since it was registered.
          </p>
          <div className="small">
            Registered fingerprint: <Hash value={result.evidence.sha256Hash} />
          </div>
        </div>
      )}
      {result?.kind === "tampered" && (
        <div className="verdict bad">
          <div className="verdict-title">✗ Tampered</div>
          <p>
            This file does <strong>not</strong> match{" "}
            <Link to={`/evidence/${result.evidence.id}`}>evidence #{result.evidence.id}</Link>. It is not the registered
            file, or it was altered.
          </p>
          <div className="small">
            Registered: <Hash value={result.evidence.sha256Hash} />
          </div>
          <div className="small">
            This file: <Hash value={result.computed} />
          </div>
        </div>
      )}
      {result?.kind === "unknown" && (
        <div className="verdict bad">
          <div className="verdict-title">✗ Not registered</div>
          <p>No evidence with this fingerprint exists on-chain.</p>
          <div className="small">
            This file: <Hash value={result.computed} />
          </div>
        </div>
      )}
    </>
  );
}
