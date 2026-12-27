import { ReceiptNoteList } from "@/components/inventory/receipt-note-list";
import { QueueTiles } from "@/components/ui/queue-tile";
import { requirePermission } from "@/lib/erp/auth";
import { orderLinesToReceive } from "@/lib/erp/purchase-order";
import { purchaseDecisionReceiveTile, receiptTiles } from "@/lib/erp/purchasing-overview";
import { decisionsToReceive, listReceiptNotes } from "@/lib/erp/receipt-note";
import { receiptNoteAbilities } from "@/lib/erp/receipt-note-workflow";
import { salesReturnTile, salesReturnsToReceive } from "@/lib/erp/sales-overview";

export const dynamic = "force-dynamic";

/** The Receipt Note register (P125), with the Purchase Orders, Sales Returns and supplier decisions waiting to be received. */
export default async function Page() {
  const actor = await requirePermission("RECEIPT_NOTE_VIEW", "/inventory/receipt-note");
  const [rows, arrivals, returns, decisions] = await Promise.all([listReceiptNotes(), orderLinesToReceive(), salesReturnsToReceive(), decisionsToReceive()]);
  const tiles = [
    ...receiptTiles(arrivals, actor.permissions.has("PURCHASE_ORDER_VIEW")),
    salesReturnTile(returns, "Retur Penjualan Menunggu Diterima"),
    purchaseDecisionReceiveTile(decisions, "Keputusan Retur, Belum Diterima"),
  ];
  return <ReceiptNoteList rows={rows} can={receiptNoteAbilities(actor.permissions)} banner={<QueueTiles tiles={tiles} />} />;
}
