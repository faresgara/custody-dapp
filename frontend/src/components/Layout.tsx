import { NavLink, Outlet } from "react-router-dom";
import { CONTRACT_ADDRESS, NETWORK } from "../config/networks";
import type { RoleKey } from "../contract";
import { shortAddress } from "../lib/format";
import { useWeb3 } from "../web3/Web3Context";

interface NavItem {
  to: string;
  label: string;
  /** Visible only to these roles; undefined = everyone. */
  roles?: RoleKey[];
}

const NAV: NavItem[] = [
  { to: "/", label: "Home" },
  { to: "/verify", label: "Verify" },
  { to: "/cases", label: "Cases", roles: ["investigator", "analyst", "judge", "admin"] },
  { to: "/register", label: "Register evidence", roles: ["investigator"] },
  { to: "/inbox", label: "Inbox", roles: ["investigator", "analyst", "judge"] },
  { to: "/admin", label: "Admin", roles: ["admin"] },
];

function WalletButton() {
  const w = useWeb3();
  if (!w.hasWallet)
    return (
      <a className="btn" href="https://metamask.io/download/" target="_blank" rel="noreferrer">
        Install MetaMask
      </a>
    );
  if (!w.account)
    return (
      <button className="btn primary" onClick={() => w.connect().catch(() => {})}>
        Connect wallet
      </button>
    );
  if (w.wrongNetwork)
    return (
      <button className="btn warn" onClick={() => w.switchNetwork().catch(() => {})}>
        Switch to {NETWORK.name}
      </button>
    );
  return (
    <span className="wallet-chip" title={w.account}>
      <span className="dot" /> {shortAddress(w.account)}
    </span>
  );
}

function Banners() {
  const w = useWeb3();
  return (
    <>
      {w.contractStatus === "unreachable" && (
        <div className="banner bad">
          Cannot reach the blockchain at <code>{NETWORK.rpcUrl}</code>.
          {NETWORK.key === "localhost" && (
            <>
              {" "}
              Start it with <code>npm run node</code> in the project root.
            </>
          )}
        </div>
      )}
      {w.contractStatus === "missing" && (
        <div className="banner bad">
          The contract is not deployed on {NETWORK.name}
          {CONTRACT_ADDRESS ? ` at ${shortAddress(CONTRACT_ADDRESS)}` : ""}.
          {NETWORK.key === "localhost" && (
            <>
              {" "}
              Run <code>npm run deploy:local</code> and <code>npm run seed:local</code>, then reload.
            </>
          )}
        </div>
      )}
      {w.wrongNetwork && (
        <div className="banner warn">
          MetaMask is on another network.{" "}
          <button className="link-btn" onClick={() => w.switchNetwork().catch(() => {})}>
            Switch to {NETWORK.name}
          </button>
        </div>
      )}
      {w.paused && <div className="banner warn">The contract is paused by the admin: changes are disabled, reading and verification still work.</div>}
    </>
  );
}

export function Layout() {
  const w = useWeb3();
  const visible = NAV.filter((n) => !n.roles || n.roles.some((r) => w.roles[r]));
  return (
    <div className="app">
      <header className="topbar no-print">
        <NavLink to="/" className="brand">
          <span className="logo">✓</span> Evidence Custody
        </NavLink>
        <nav>
          {visible.map((n) => (
            <NavLink key={n.to} to={n.to} end={n.to === "/"}>
              {n.label}
            </NavLink>
          ))}
        </nav>
        <WalletButton />
      </header>
      <div className="no-print">
        <Banners />
      </div>
      <main>
        <Outlet />
      </main>
      <footer className="footer no-print">
        {NETWORK.name} (chain {NETWORK.chainId}) · contract{" "}
        <code>{CONTRACT_ADDRESS ? shortAddress(CONTRACT_ADDRESS) : "not deployed"}</code>
      </footer>
    </div>
  );
}
