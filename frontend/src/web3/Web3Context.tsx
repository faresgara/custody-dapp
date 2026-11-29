import { BrowserProvider, type Contract, JsonRpcProvider, Network } from "ethers";
import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { CONTRACT_ADDRESS, NETWORK, chainIdHex } from "../config/networks";
import { ROLES, type RoleKey, getContract } from "../contract";
import { type RoleDirectory, loadRoleDirectory } from "../lib/events";

export type ContractStatus = "checking" | "ok" | "missing" | "unreachable";
export type Roles = Record<RoleKey, boolean>;

const NO_ROLES: Roles = { admin: false, investigator: false, analyst: false, judge: false };

interface Web3State {
  /** Read-only contract (no wallet needed). Null when no deployment is configured. */
  readContract: Contract | null;
  contractStatus: ContractStatus;
  paused: boolean;
  hasWallet: boolean;
  account: string | null;
  walletChainId: number | null;
  wrongNetwork: boolean;
  roles: Roles;
  isOperational: boolean;
  directory: RoleDirectory;
  /** Increments on every new block or after a transaction: pages reload their data. */
  refreshKey: number;
  connect(): Promise<void>;
  switchNetwork(): Promise<void>;
  getWriteContract(): Promise<Contract>;
  refresh(): void;
}

const Web3Ctx = createContext<Web3State | null>(null);

// One read-only provider for the whole app. `staticNetwork` avoids repeated network detection.
const readProvider = new JsonRpcProvider(NETWORK.rpcUrl, Network.from(NETWORK.chainId), { staticNetwork: true });
const readContract = CONTRACT_ADDRESS ? getContract(CONTRACT_ADDRESS, readProvider) : null;

export function Web3Provider({ children }: { children: ReactNode }) {
  const eth = typeof window !== "undefined" ? window.ethereum : undefined;
  const [account, setAccount] = useState<string | null>(null);
  const [walletChainId, setWalletChainId] = useState<number | null>(null);
  const [roles, setRoles] = useState<Roles>(NO_ROLES);
  const [contractStatus, setContractStatus] = useState<ContractStatus>(readContract ? "checking" : "missing");
  const [paused, setPaused] = useState(false);
  const [directory, setDirectory] = useState<RoleDirectory>(new Map());
  const [refreshKey, setRefreshKey] = useState(0);

  const refresh = useCallback(() => setRefreshKey((k) => k + 1), []);

  // --- Wallet: restore an existing connection silently and follow account / network changes.
  useEffect(() => {
    if (!eth) return;
    const onAccounts = (accs: string[]) => setAccount(accs[0] ?? null);
    const onChain = (hex: string) => setWalletChainId(parseInt(hex, 16));
    eth.request({ method: "eth_accounts" }).then((a) => onAccounts(a as string[])).catch(() => {});
    eth.request({ method: "eth_chainId" }).then((c) => onChain(c as string)).catch(() => {});
    eth.on?.("accountsChanged", onAccounts);
    eth.on?.("chainChanged", onChain);
    return () => {
      eth.removeListener?.("accountsChanged", onAccounts);
      eth.removeListener?.("chainChanged", onChain);
    };
  }, [eth]);

  // --- Live refresh: reload data whenever a new block is mined.
  useEffect(() => {
    if (!readContract) return;
    let last = -1;
    const timer = setInterval(async () => {
      try {
        const n = await readProvider.getBlockNumber();
        if (last !== -1 && n !== last) refresh();
        last = n;
      } catch {
        /* reported by the status check below */
      }
    }, 4000);
    return () => clearInterval(timer);
  }, [refresh]);

  // --- Contract status, pause flag and role directory.
  useEffect(() => {
    if (!readContract || !CONTRACT_ADDRESS) return;
    let live = true;
    (async () => {
      try {
        const code = await readProvider.getCode(CONTRACT_ADDRESS);
        if (!live) return;
        if (code === "0x") return setContractStatus("missing");
        const [isPaused, dir] = await Promise.all([readContract.paused(), loadRoleDirectory(readContract)]);
        if (!live) return;
        setPaused(isPaused);
        setDirectory(dir);
        setContractStatus("ok");
      } catch {
        if (live) setContractStatus("unreachable");
      }
    })();
    return () => {
      live = false;
    };
  }, [refreshKey]);

  // --- Roles of the connected account (read with hasRole, FR-01).
  useEffect(() => {
    if (!readContract || !account || contractStatus !== "ok") return setRoles(NO_ROLES);
    let live = true;
    const keys = Object.keys(ROLES) as RoleKey[];
    Promise.all(keys.map((k) => readContract.hasRole(ROLES[k], account)))
      .then((res) => live && setRoles(Object.fromEntries(keys.map((k, i) => [k, res[i]])) as Roles))
      .catch(() => live && setRoles(NO_ROLES));
    return () => {
      live = false;
    };
  }, [account, contractStatus, refreshKey]);

  const switchNetwork = useCallback(async () => {
    if (!eth) throw new Error("MetaMask is not installed.");
    const chainId = chainIdHex(NETWORK.chainId);
    try {
      await eth.request({ method: "wallet_switchEthereumChain", params: [{ chainId }] });
    } catch (e) {
      // 4902: MetaMask does not know this network yet: add it, then it switches.
      if ((e as { code?: number }).code !== 4902) throw e;
      await eth.request({
        method: "wallet_addEthereumChain",
        params: [
          {
            chainId,
            chainName: NETWORK.name,
            rpcUrls: [NETWORK.rpcUrl],
            nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
            blockExplorerUrls: NETWORK.explorer ? [NETWORK.explorer] : undefined,
          },
        ],
      });
    }
  }, [eth]);

  const connect = useCallback(async () => {
    if (!eth) throw new Error("MetaMask is not installed.");
    const accs = (await eth.request({ method: "eth_requestAccounts" })) as string[];
    setAccount(accs[0] ?? null);
    const chain = parseInt((await eth.request({ method: "eth_chainId" })) as string, 16);
    setWalletChainId(chain);
    if (chain !== NETWORK.chainId) await switchNetwork();
  }, [eth, switchNetwork]);

  const getWriteContract = useCallback(async () => {
    if (!eth || !account) throw new Error("Connect your wallet first.");
    if (!CONTRACT_ADDRESS) throw new Error("No contract deployed on this network.");
    const signer = await new BrowserProvider(eth).getSigner(account);
    return getContract(CONTRACT_ADDRESS, signer);
  }, [eth, account]);

  const value = useMemo<Web3State>(
    () => ({
      readContract,
      contractStatus,
      paused,
      hasWallet: !!eth,
      account,
      walletChainId,
      wrongNetwork: !!account && walletChainId !== null && walletChainId !== NETWORK.chainId,
      roles,
      isOperational: roles.investigator || roles.analyst || roles.judge,
      directory,
      refreshKey,
      connect,
      switchNetwork,
      getWriteContract,
      refresh,
    }),
    [contractStatus, paused, eth, account, walletChainId, roles, directory, refreshKey, connect, switchNetwork, getWriteContract, refresh],
  );

  return <Web3Ctx.Provider value={value}>{children}</Web3Ctx.Provider>;
}

export function useWeb3(): Web3State {
  const ctx = useContext(Web3Ctx);
  if (!ctx) throw new Error("useWeb3 must be used inside <Web3Provider>");
  return ctx;
}
