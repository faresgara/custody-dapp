import { type ReactNode, useState } from "react";
import { addressUrl, txUrl } from "../config/networks";
import { ROLE_LABEL, STATUS_LABEL, type RoleKey, Status } from "../contract";
import { sameAddress, shortAddress, shortHash } from "../lib/format";
import { useWeb3 } from "../web3/Web3Context";
import type { TxState } from "../web3/useTx";

/** An address with the roles it holds (from the role directory) and a "you" marker. */
export function Address({ value, full = false }: { value: string; full?: boolean }) {
  const { directory, account } = useWeb3();
  if (!value) return <span className="muted">—</span>;
  const roles = [...(directory.get(value.toLowerCase()) ?? [])] as RoleKey[];
  const label = roles.length ? roles.map((r) => ROLE_LABEL[r]).join(", ") : null;
  const url = addressUrl(value);
  const text = full ? value : shortAddress(value);
  return (
    <span className="address" title={value}>
      {label && <span className="address-role">{label}</span>}
      {url ? (
        <a href={url} target="_blank" rel="noreferrer" className="mono">
          {text}
        </a>
      ) : (
        <span className="mono">{text}</span>
      )}
      {sameAddress(value, account) && <span className="you">you</span>}
    </span>
  );
}

export function StatusBadge({ status }: { status: Status }) {
  const cls = { [Status.Active]: "info", [Status.PendingTransfer]: "warn", [Status.Admitted]: "ok", [Status.Rejected]: "bad" }[status];
  return <span className={`badge ${cls}`}>{STATUS_LABEL[status]}</span>;
}

export function RoleBadges({ roles }: { roles: RoleKey[] }) {
  if (!roles.length) return <span className="badge">No role (public)</span>;
  return (
    <>
      {roles.map((r) => (
        <span key={r} className={`badge role-${r}`}>
          {ROLE_LABEL[r]}
        </span>
      ))}
    </>
  );
}

/** A hash in monospace with a copy button. */
export function Hash({ value, short = false }: { value: string; short?: boolean }) {
  const [copied, setCopied] = useState(false);
  return (
    <span className="hash">
      <code title={value}>{short ? shortHash(value) : value}</code>
      <button
        type="button"
        className="link-btn"
        onClick={() => navigator.clipboard.writeText(value).then(() => (setCopied(true), setTimeout(() => setCopied(false), 1200)))}
      >
        {copied ? "copied" : "copy"}
      </button>
    </span>
  );
}

export function TxLink({ hash }: { hash: string }) {
  const url = txUrl(hash);
  return url ? (
    <a href={url} target="_blank" rel="noreferrer" className="mono">
      {shortHash(hash)} ↗
    </a>
  ) : (
    <code title={hash}>{shortHash(hash)}</code>
  );
}

/** Shows the state of a transaction: waiting for signature, pending, confirmed or failed. */
export function TxStatus({ tx, success }: { tx: TxState; success?: ReactNode }) {
  if (tx.phase === "idle") return null;
  const map = {
    signing: ["info", "Waiting for your signature in MetaMask…"],
    pending: ["info", "Transaction sent, waiting for confirmation…"],
    confirmed: ["ok", "Confirmed on-chain."],
    failed: ["bad", tx.error ?? "The transaction failed."],
  } as const;
  const [cls, text] = map[tx.phase];
  return (
    <div className={`alert ${cls}`} role="status">
      {(tx.phase === "signing" || tx.phase === "pending") && <span className="spinner" />}
      <div>
        <div>
          {tx.label && <strong>{tx.label}: </strong>}
          {text}
        </div>
        {tx.phase === "confirmed" && success}
        {tx.hash && (
          <div className="small">
            Transaction: <TxLink hash={tx.hash} />
          </div>
        )}
      </div>
    </div>
  );
}

export function Loading({ text = "Loading from the blockchain…" }: { text?: string }) {
  return (
    <p className="muted">
      <span className="spinner" /> {text}
    </p>
  );
}

export function ErrorBox({ message }: { message?: string }) {
  return message ? <div className="alert bad">{message}</div> : null;
}

export function Card({ title, children, actions }: { title?: ReactNode; children: ReactNode; actions?: ReactNode }) {
  return (
    <section className="card">
      {(title || actions) && (
        <header className="card-head">
          {title && <h2>{title}</h2>}
          {actions}
        </header>
      )}
      {children}
    </section>
  );
}
