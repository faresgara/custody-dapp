import { Link } from "react-router-dom";
import { RoleBadges, Card, Address } from "../components/common";
import { CONTRACT_ADDRESS, NETWORK } from "../config/networks";
import type { RoleKey } from "../contract";
import { useWeb3 } from "../web3/Web3Context";

const SHORTCUTS: { to: string; title: string; text: string; roles?: RoleKey[] }[] = [
  { to: "/verify", title: "Verify a file", text: "Check that a file still matches its registered fingerprint. No wallet needed." },
  { to: "/cases", title: "Cases", text: "Browse cases and their evidence; open a new case.", roles: ["investigator", "analyst", "judge", "admin"] },
  { to: "/register", title: "Register evidence", text: "Hash a file at acquisition and record it on-chain.", roles: ["investigator"] },
  { to: "/inbox", title: "Inbox", text: "Accept the evidence transfers addressed to you.", roles: ["investigator", "analyst", "judge"] },
  { to: "/admin", title: "Admin", text: "Grant and revoke roles; pause the contract in an emergency.", roles: ["admin"] },
];

export default function Home() {
  const w = useWeb3();
  const myRoles = (Object.keys(w.roles) as RoleKey[]).filter((r) => w.roles[r]);

  return (
    <>
      <section className="hero">
        <h1>Forensic evidence chain of custody</h1>
        <p>
          Every handover of a piece of digital evidence is recorded on Ethereum, signed by both people involved. A court can
          check, without trusting anyone, that the evidence was never altered or held by an unauthorized person.
        </p>
      </section>

      <div className="grid two">
        <Card title="Your wallet">
          {!w.hasWallet && (
            <p>
              MetaMask is not installed. You can still <Link to="/verify">verify a file</Link>; to act on evidence,{" "}
              <a href="https://metamask.io/download/" target="_blank" rel="noreferrer">
                install MetaMask
              </a>
              .
            </p>
          )}
          {w.hasWallet && !w.account && (
            <>
              <p>Connect MetaMask to see your roles and act on evidence.</p>
              <button className="btn primary" onClick={() => w.connect().catch(() => {})}>
                Connect MetaMask
              </button>
            </>
          )}
          {w.account && (
            <dl className="kv">
              <dt>Address</dt>
              <dd>
                <Address value={w.account} full />
              </dd>
              <dt>Network</dt>
              <dd>
                {w.wrongNetwork ? (
                  <button className="btn warn small" onClick={() => w.switchNetwork().catch(() => {})}>
                    Wrong network: switch to {NETWORK.name}
                  </button>
                ) : (
                  <span className="badge ok">{NETWORK.name}</span>
                )}
              </dd>
              <dt>Roles</dt>
              <dd>
                <RoleBadges roles={myRoles} />
              </dd>
            </dl>
          )}
        </Card>

        <Card title="Contract">
          <dl className="kv">
            <dt>Network</dt>
            <dd>
              {NETWORK.name} (chain ID {NETWORK.chainId})
            </dd>
            <dt>Address</dt>
            <dd>{CONTRACT_ADDRESS ? <Address value={CONTRACT_ADDRESS} full /> : "not deployed"}</dd>
            <dt>Status</dt>
            <dd>
              {w.contractStatus === "ok" && (w.paused ? <span className="badge warn">Paused</span> : <span className="badge ok">Running</span>)}
              {w.contractStatus === "checking" && <span className="badge">Checking…</span>}
              {w.contractStatus === "missing" && <span className="badge bad">Not deployed</span>}
              {w.contractStatus === "unreachable" && <span className="badge bad">Node unreachable</span>}
            </dd>
          </dl>
        </Card>
      </div>

      <h2 className="section-title">What you can do</h2>
      <div className="grid three">
        {SHORTCUTS.filter((s) => !s.roles || s.roles.some((r) => w.roles[r])).map((s) => (
          <Link key={s.to} to={s.to} className="tile">
            <strong>{s.title}</strong>
            <span>{s.text}</span>
          </Link>
        ))}
      </div>
    </>
  );
}
