import deployments from "../contract/deployments.json";

export type NetworkKey = "localhost" | "sepolia";

export interface NetworkConfig {
  key: NetworkKey;
  chainId: number;
  name: string;
  /** Read-only RPC used for every read (works without a wallet). */
  rpcUrl: string;
  /** Block explorer, if any (none for the local chain). */
  explorer?: string;
}

const NETWORKS: Record<NetworkKey, NetworkConfig> = {
  localhost: {
    key: "localhost",
    chainId: 31337,
    name: "Hardhat Local",
    rpcUrl: import.meta.env.VITE_LOCAL_RPC_URL || "http://127.0.0.1:8545",
  },
  sepolia: {
    key: "sepolia",
    chainId: 11155111,
    name: "Sepolia",
    rpcUrl: import.meta.env.VITE_SEPOLIA_RPC_URL || "https://ethereum-sepolia-rpc.publicnode.com",
    explorer: "https://sepolia.etherscan.io",
  },
};

// Target network: VITE_NETWORK if set, otherwise the Vite mode (`vite --mode sepolia`), otherwise local.
const selected = (import.meta.env.VITE_NETWORK || (import.meta.env.MODE === "sepolia" ? "sepolia" : "localhost")) as NetworkKey;
if (!NETWORKS[selected]) throw new Error(`Unknown VITE_NETWORK "${selected}" (use "localhost" or "sepolia")`);

/** The network this build of the app targets. */
export const NETWORK: NetworkConfig = NETWORKS[selected];

const deployment = (deployments as Record<string, { address: string; deployBlock: number }>)[String(NETWORK.chainId)];

/** Address of EvidenceCustody on the target network, or undefined if not deployed yet. */
export const CONTRACT_ADDRESS: string | undefined = deployment?.address;
/** Block of the deployment: events are read from here. */
export const DEPLOY_BLOCK: number = deployment?.deployBlock ?? 0;

export const chainIdHex = (id: number) => "0x" + id.toString(16);

export function txUrl(hash: string): string | undefined {
  return NETWORK.explorer ? `${NETWORK.explorer}/tx/${hash}` : undefined;
}

export function addressUrl(address: string): string | undefined {
  return NETWORK.explorer ? `${NETWORK.explorer}/address/${address}` : undefined;
}
