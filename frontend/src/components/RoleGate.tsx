import type { ReactNode } from "react";
import { NETWORK } from "../config/networks";
import { ROLE_LABEL, type RoleKey } from "../contract";
import { useWeb3 } from "../web3/Web3Context";
import { Card } from "./common";

/**
 * Shows its children only if the connected wallet holds one of `roles`.
 * Otherwise explains what is missing (wallet, network or role).
 * This is a convenience: the contract enforces every rule anyway.
 */
export function RoleGate({ roles, children }: { roles: RoleKey[]; children: ReactNode }) {
  const w = useWeb3();
  const need = roles.map((r) => ROLE_LABEL[r]).join(" or ");

  if (!w.account)
    return (
      <Card title="Wallet required">
        <p>This page needs a connected wallet with the {need} role.</p>
        {w.hasWallet ? (
          <button className="btn primary" onClick={() => w.connect().catch(() => {})}>
            Connect MetaMask
          </button>
        ) : (
          <p>
            Install <a href="https://metamask.io/download/">MetaMask</a> first.
          </p>
        )}
      </Card>
    );
  if (w.wrongNetwork)
    return (
      <Card title="Wrong network">
        <p>MetaMask is connected to another network.</p>
        <button className="btn primary" onClick={() => w.switchNetwork().catch(() => {})}>
          Switch to {NETWORK.name}
        </button>
      </Card>
    );
  if (!roles.some((r) => w.roles[r]))
    return (
      <Card title="Access restricted">
        <p>
          This page is for the <strong>{need}</strong> role. Your account does not hold it. Ask the admin to grant it.
        </p>
      </Card>
    );
  return <>{children}</>;
}
