import { ZeroHash, isAddress } from "ethers";
import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { Address, Card, ErrorBox, Hash, Loading, StatusBadge, TxStatus } from "../components/common";
import { FileHasher } from "../components/FileHasher";
import { Timeline } from "../components/Timeline";
import { ACTION_LABEL, ActionType, type EvidenceInfo, OPERATIONAL_ROLES, ROLE_LABEL, type RoleKey, Status, fetchCase, fetchEvidence } from "../contract";
import { loadTimeline } from "../lib/events";
import { byteLength, formatDate, sameAddress, shortAddress } from "../lib/format";
import { useAsync } from "../lib/useAsync";
import { useTx } from "../web3/useTx";
import { useWeb3 } from "../web3/Web3Context";

type Tx = ReturnType<typeof useTx>;

function TextField({ id, label, value, onChange, placeholder }: { id: string; label: string; value: string; onChange: (v: string) => void; placeholder?: string }) {
  const len = byteLength(value);
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <input id={id} value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} />
      <div className={`hint ${len > 140 ? "bad-text" : ""}`}>No personal data. {len}/140</div>
    </div>
  );
}

/** FR-06: the custodian proposes a handover to someone holding an operational role. */
function RequestTransfer({ ev, tx }: { ev: EvidenceInfo; tx: Tx }) {
  const { directory, account } = useWeb3();
  const [to, setTo] = useState("");
  const [custom, setCustom] = useState("");
  const [reason, setReason] = useState("");
  const candidates = [...directory.entries()].filter(
    ([addr, roles]) => !sameAddress(addr, account) && OPERATIONAL_ROLES.some((r) => roles.has(r)),
  );
  const receiver = to === "other" ? custom.trim() : to;
  const valid = isAddress(receiver) && !sameAddress(receiver, account) && byteLength(reason) <= 140;

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        tx.send("Request transfer", (c) => c.requestTransfer(ev.id, receiver, reason.trim()));
      }}
    >
      <h3>Hand over this evidence</h3>
      <div className="field">
        <label htmlFor="to">Receiver</label>
        <select id="to" value={to} onChange={(e) => setTo(e.target.value)}>
          <option value="">Choose who receives it…</option>
          {candidates.map(([addr, roles]) => (
            <option key={addr} value={addr}>
              {[...roles].map((r) => ROLE_LABEL[r as RoleKey]).join(", ")} — {shortAddress(addr)}
            </option>
          ))}
          <option value="other">Other address…</option>
        </select>
        {to === "other" && <input placeholder="0x…" value={custom} onChange={(e) => setCustom(e.target.value)} />}
      </div>
      <TextField id="reason" label="Reason" value={reason} onChange={setReason} placeholder="Sent to lab for analysis" />
      <button className="btn primary" disabled={!valid || tx.busy}>
        Request transfer
      </button>
      <p className="hint">You keep custody until the receiver accepts.</p>
    </form>
  );
}

/** FR-09: the custodian (investigator or analyst) logs an action, optionally with a data hash. */
function LogAction({ ev, tx }: { ev: EvidenceInfo; tx: Tx }) {
  const [type, setType] = useState<ActionType>(ActionType.ImageCopied);
  const [dataHash, setDataHash] = useState("");
  const [note, setNote] = useState("");
  const [key, setKey] = useState(0);

  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault();
        const ok = await tx.send("Log action", (c) => c.logAction(ev.id, type, dataHash || ZeroHash, note.trim()));
        if (ok) {
          setNote("");
          setDataHash("");
          setKey((k) => k + 1);
        }
      }}
    >
      <h3>Log an action</h3>
      <div className="field">
        <label htmlFor="atype">Action</label>
        <select id="atype" value={type} onChange={(e) => setType(Number(e.target.value) as ActionType)}>
          {Object.entries(ACTION_LABEL).map(([v, l]) => (
            <option key={v} value={v}>
              {l}
            </option>
          ))}
        </select>
      </div>
      <FileHasher key={key} label="Related file, e.g. the analysis report (optional: only its hash is recorded)" onHash={(h) => setDataHash(h)} />
      <TextField id="note" label="Note" value={note} onChange={setNote} placeholder="Final report v1" />
      <button className="btn primary" disabled={tx.busy || byteLength(note) > 140}>
        Log action
      </button>
    </form>
  );
}

/** FR-12: the judge, as custodian, admits or rejects the evidence. Final. */
function Ruling({ ev, tx }: { ev: EvidenceInfo; tx: Tx }) {
  const [reason, setReason] = useState("");
  const rule = (admit: boolean) => {
    if (!confirm(`${admit ? "Admit" : "Reject"} evidence #${ev.id}? This decision is final and permanent.`)) return;
    tx.send(admit ? "Admit evidence" : "Reject evidence", (c) => (admit ? c.admitEvidence(ev.id, reason.trim()) : c.rejectEvidence(ev.id, reason.trim())));
  };
  return (
    <div>
      <h3>Rule on admissibility</h3>
      <TextField id="ruling" label="Reason" value={reason} onChange={setReason} placeholder="Chain of custody complete" />
      <div className="action-row">
        <button className="btn ok" disabled={tx.busy || byteLength(reason) > 140} onClick={() => rule(true)}>
          Admit
        </button>
        <button className="btn danger" disabled={tx.busy || byteLength(reason) > 140} onClick={() => rule(false)}>
          Reject
        </button>
      </div>
    </div>
  );
}

function ActionPanel({ ev, caseClosed }: { ev: EvidenceInfo; caseClosed: boolean }) {
  const w = useWeb3();
  const tx = useTx();
  const me = w.account;
  const isCustodian = sameAddress(ev.custodian, me);
  const isReceiver = sameAddress(ev.pendingTo, me);
  const final = ev.status === Status.Admitted || ev.status === Status.Rejected;

  let body: React.ReactNode = null;
  let reason = "";
  if (!me) reason = "Connect your wallet to act on this evidence.";
  else if (w.wrongNetwork) reason = "Switch MetaMask to the right network to act.";
  else if (final) reason = "The court has ruled: this evidence is final and can no longer change.";
  else if (caseClosed) reason = "The case is closed: its evidence is read-only.";
  else if (w.paused) reason = "The contract is paused by the admin.";
  else if (isReceiver)
    body = (
      <div>
        <h3>A transfer is waiting for you</h3>
        <p>
          <Address value={ev.custodian} /> wants to hand this evidence over to you. Custody moves only when you sign.
        </p>
        <button className="btn primary" disabled={tx.busy} onClick={() => tx.send("Accept transfer", (c) => c.acceptTransfer(ev.id))}>
          Accept custody
        </button>
      </div>
    );
  else if (isCustodian && ev.status === Status.PendingTransfer)
    body = (
      <div>
        <h3>Transfer pending</h3>
        <p>
          Waiting for <Address value={ev.pendingTo} /> to accept. You still hold the evidence.
        </p>
        <button className="btn" disabled={tx.busy} onClick={() => tx.send("Cancel transfer", (c) => c.cancelTransfer(ev.id))}>
          Cancel transfer
        </button>
      </div>
    );
  else if (isCustodian && ev.status === Status.Active) {
    if (!w.isOperational) reason = "You hold this evidence but your role was revoked: it is frozen.";
    else
      body = (
        <div className="grid two">
          <RequestTransfer ev={ev} tx={tx} />
          {(w.roles.investigator || w.roles.analyst) && <LogAction ev={ev} tx={tx} />}
          {w.roles.judge && <Ruling ev={ev} tx={tx} />}
        </div>
      );
  } else reason = "Only the current custodian (or the designated receiver) can act on this evidence.";

  return (
    <Card title="Actions">
      {reason && <p className="muted">{reason}</p>}
      {body}
      <TxStatus tx={tx} />
    </Card>
  );
}

export default function EvidenceDetail() {
  const id = Number(useParams().id);
  const { readContract, refreshKey, contractStatus } = useWeb3();

  const data = useAsync(async () => {
    if (!readContract || contractStatus !== "ok") return null;
    const ev = await fetchEvidence(readContract, id);
    const [caseInfo, timeline] = await Promise.all([fetchCase(readContract, ev.caseId), loadTimeline(readContract, id)]);
    return { ev, caseInfo, timeline };
  }, [readContract, id, refreshKey, contractStatus]);

  if (data.error) return <ErrorBox message={data.error} />;
  if (!data.data) return <Loading />;
  const { ev, caseInfo, timeline } = data.data;

  return (
    <>
      <div className="page-head">
        <div>
          <div className="muted small">
            Evidence #{ev.id} · <Link to={`/cases/${ev.caseId}`}>{caseInfo.caseRef}</Link>
          </div>
          <h1>{ev.description || "(no description)"}</h1>
        </div>
        <div className="actions">
          <StatusBadge status={ev.status} />
          <Link className="btn" to={`/verify?id=${ev.id}`}>
            Verify a file
          </Link>
        </div>
      </div>

      <Card title="Record">
        <dl className="kv">
          <dt>SHA-256</dt>
          <dd>
            <Hash value={ev.sha256Hash} />
          </dd>
          <dt>Current custodian</dt>
          <dd>
            <Address value={ev.custodian} />
          </dd>
          {ev.pendingTo && (
            <>
              <dt>Pending transfer to</dt>
              <dd>
                <Address value={ev.pendingTo} />
              </dd>
            </>
          )}
          <dt>Registered</dt>
          <dd>{formatDate(ev.registeredAt)}</dd>
          <dt>Case</dt>
          <dd>
            <Link to={`/cases/${ev.caseId}`}>{caseInfo.caseRef}</Link> {caseInfo.closed && <span className="badge">Closed</span>}
          </dd>
        </dl>
      </Card>

      <ActionPanel ev={ev} caseClosed={caseInfo.closed} />

      <Card title={`Custody timeline (${timeline.length} events)`}>
        <Timeline entries={timeline} />
      </Card>
    </>
  );
}
