import { isAddress } from "ethers";
import { useState } from "react";
import { Address, Card, RoleBadges, TxStatus } from "../components/common";
import { RoleGate } from "../components/RoleGate";
import { OPERATIONAL_ROLES, ROLES, ROLE_LABEL, type RoleKey } from "../contract";
import { sameAddress } from "../lib/format";
import { useTx } from "../web3/useTx";
import { useWeb3 } from "../web3/Web3Context";

/** FR-02 (grant / revoke roles) and FR-15 (pause / unpause). The admin never touches evidence. */
export default function Admin() {
  const { directory, paused, account } = useWeb3();
  const tx = useTx();
  const [address, setAddress] = useState("");
  const [role, setRole] = useState<RoleKey>("investigator");

  const members = [...directory.entries()].filter(([, roles]) => roles.size > 0);
  const valid = isAddress(address.trim());

  const grant = () => tx.send(`Grant ${ROLE_LABEL[role]}`, (c) => c.grantRole(ROLES[role], address.trim()));
  const revoke = (who: string, r: RoleKey) => {
    if (r === "admin" && sameAddress(who, account) && !confirm("Revoke your OWN admin role? Nobody could manage roles afterwards.")) return;
    tx.send(`Revoke ${ROLE_LABEL[r]}`, (c) => c.revokeRole(ROLES[r], who));
  };

  return (
    <RoleGate roles={["admin"]}>
      <h1>Administration</h1>
      <p className="lead">The admin manages who may hold evidence. By design, the admin cannot register, move or change evidence.</p>

      <div className="grid two">
        <Card title="Grant or revoke a role">
          <div className="field">
            <label htmlFor="addr">Address</label>
            <input id="addr" placeholder="0x…" value={address} onChange={(e) => setAddress(e.target.value)} />
          </div>
          <div className="field">
            <label htmlFor="role">Role</label>
            <select id="role" value={role} onChange={(e) => setRole(e.target.value as RoleKey)}>
              {OPERATIONAL_ROLES.map((r) => (
                <option key={r} value={r}>
                  {ROLE_LABEL[r]}
                </option>
              ))}
            </select>
          </div>
          <div className="action-row">
            <button className="btn primary" disabled={!valid || tx.busy} onClick={grant}>
              Grant
            </button>
            <button className="btn" disabled={!valid || tx.busy} onClick={() => revoke(address.trim(), role)}>
              Revoke
            </button>
          </div>
        </Card>

        <Card title="Emergency stop">
          <p>
            Status: {paused ? <span className="badge warn">Paused</span> : <span className="badge ok">Running</span>}
          </p>
          <p className="hint">Pausing blocks every write (registration, transfers, logs, rulings). Reading and verification keep working.</p>
          {paused ? (
            <button className="btn primary" disabled={tx.busy} onClick={() => tx.send("Unpause", (c) => c.unpause())}>
              Unpause
            </button>
          ) : (
            <button className="btn danger" disabled={tx.busy} onClick={() => confirm("Pause all write functions?") && tx.send("Pause", (c) => c.pause())}>
              Pause contract
            </button>
          )}
        </Card>
      </div>

      <TxStatus tx={tx} />

      <Card title="Current role holders">
        <table className="table">
          <thead>
            <tr>
              <th>Address</th>
              <th>Roles</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {members.map(([addr, roles]) => (
              <tr key={addr}>
                <td>
                  <Address value={addr} full />
                </td>
                <td>
                  <RoleBadges roles={[...roles]} />
                </td>
                <td className="right">
                  {[...roles]
                    .filter((r) => r !== "admin")
                    .map((r) => (
                      <button key={r} className="link-btn" disabled={tx.busy} onClick={() => revoke(addr, r)}>
                        revoke {ROLE_LABEL[r].toLowerCase()}
                      </button>
                    ))}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
    </RoleGate>
  );
}
