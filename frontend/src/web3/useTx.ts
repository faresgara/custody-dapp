import type { Contract, ContractTransactionReceipt, ContractTransactionResponse } from "ethers";
import { useCallback, useState } from "react";
import { explainError } from "../lib/errors";
import { useWeb3 } from "./Web3Context";

/** The 4 visible states of every write (spec section 8: pending, confirmed, failed). */
export type TxPhase = "idle" | "signing" | "pending" | "confirmed" | "failed";

export interface TxState {
  phase: TxPhase;
  label?: string;
  hash?: string;
  error?: string;
}

/**
 * Sends one contract transaction and tracks it:
 * signing (waiting for MetaMask) -> pending (mined soon) -> confirmed | failed.
 * Contract errors are translated into plain sentences.
 */
export function useTx() {
  const { getWriteContract, refresh, wrongNetwork, switchNetwork } = useWeb3();
  const [state, setState] = useState<TxState>({ phase: "idle" });

  const send = useCallback(
    async (
      label: string,
      call: (c: Contract) => Promise<ContractTransactionResponse>,
    ): Promise<ContractTransactionReceipt | null> => {
      let hash: string | undefined;
      try {
        if (wrongNetwork) await switchNetwork();
        setState({ phase: "signing", label });
        const contract = await getWriteContract();
        const tx = await call(contract);
        hash = tx.hash;
        setState({ phase: "pending", label, hash });
        const receipt = await tx.wait();
        if (!receipt || receipt.status !== 1) throw new Error("The transaction failed on-chain.");
        setState({ phase: "confirmed", label, hash });
        refresh();
        return receipt;
      } catch (e) {
        setState({ phase: "failed", label, hash, error: explainError(e) });
        return null;
      }
    },
    [getWriteContract, refresh, wrongNetwork, switchNetwork],
  );

  const reset = useCallback(() => setState({ phase: "idle" }), []);
  const busy = state.phase === "signing" || state.phase === "pending";

  return { ...state, busy, send, reset };
}
