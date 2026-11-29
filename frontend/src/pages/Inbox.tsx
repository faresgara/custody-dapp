import { Link } from "react-router-dom";
import { Address, Card, ErrorBox, Hash, Loading, TxStatus } from "../components/common";
import { RoleGate } from "../components/RoleGate";
import { type EvidenceInfo, Status, fetchEvidence } from "../contract";
import { loadIncomingTransferIds } from "../lib/events";
import { sameAddress } from "../lib/format";
import { useAsync } from "../lib/useAsync";
import { useTx } from "../web3/useTx";
import { useWeb3 } from "../web3/Web3Context";

function InboxItem({ ev }: { ev: EvidenceInfo }) {
  const tx = useTx();
  return (
    <div className="inbox-item">
      <div>
        <Link to={`/evidence/${ev.id}`}>
          <strong>
            #{ev.id} — {ev.description || "(no description)"}
          </strong>
        </Link>
        <div className="small">
          From <Address value={ev.custodian} /> · <Hash value={ev.sha256Hash} short />
        </div>
      </div>
      <button className="btn primary" disabled={tx.busy || tx.phase === "confirmed"} onClick={() => tx.send("Accept transfer", (c) => c.acceptTransfer(ev.id))}>
        Accept custody
      </button>
      <div className="inbox-status">
        <TxStatus tx={tx} />
      </div>
    </div>
  );
}

/**
 * FR-14: pending transfers addressed to the connected user. Candidates come from the
 * TransferRequested events indexed by receiver; the current on-chain state decides what is still pending.
 */
export default function Inbox() {
  const { readContract, account, refreshKey, contractStatus } = useWeb3();
  const items = useAsync(async () => {
    if (!readContract || !account || contractStatus !== "ok") return [];
    const ids = await loadIncomingTransferIds(readContract, account);
    const evidence = await Promise.all(ids.map((id) => fetchEvidence(readContract, id)));
    return evidence.filter((e) => e.status === Status.PendingTransfer && sameAddress(e.pendingTo, account));
  }, [readContract, account, refreshKey, contractStatus]);

  return (
    <RoleGate roles={["investigator", "analyst", "judge"]}>
      <h1>Inbox</h1>
      <p className="lead">Evidence that someone wants to hand over to you. Custody becomes yours only when you accept.</p>
      <Card>
        <ErrorBox message={items.error} />
        {!items.data && items.loading && <Loading />}
        {items.data?.length === 0 && <p className="muted">Nothing waiting for you.</p>}
        {items.data?.map((ev) => <InboxItem key={ev.id} ev={ev} />)}
      </Card>
    </RoleGate>
  );
}
