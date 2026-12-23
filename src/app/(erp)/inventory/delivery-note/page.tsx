import { DeliveryNoteList } from "@/components/inventory/delivery-note-list";
import { QueueTiles } from "@/components/ui/queue-tile";
import { requirePermission } from "@/lib/erp/auth";
import { decisionsToShip, listDeliveryNotes } from "@/lib/erp/delivery-note";
import { deliveryNoteAbilities } from "@/lib/erp/delivery-note-workflow";
import { purchaseReturnTile, purchaseReturnsToShip } from "@/lib/erp/purchasing-overview";
import { decisionShipTile, deliveryLinesToSend, deliveryWaitingTile } from "@/lib/erp/sales-overview";

export const dynamic = "force-dynamic";

/** The Delivery Note register (C28), with the Delivery Orders, Purchase Returns and Keputusan Retur waiting to leave. */
export default async function Page() {
  const actor = await requirePermission("DELIVERY_NOTE_VIEW", "/inventory/delivery-note");
  const [orders, toSend, returns, decisions] = await Promise.all([listDeliveryNotes(), deliveryLinesToSend(), purchaseReturnsToShip(), decisionsToShip()]);
  return (
    <DeliveryNoteList
      orders={orders}
      can={deliveryNoteAbilities(actor.permissions)}
      banner={<QueueTiles tiles={[deliveryWaitingTile(toSend), purchaseReturnTile(returns, "Retur Pembelian Menunggu Dikirim"), decisionShipTile(decisions, "Keputusan Retur, Belum Dikirim")]} />}
    />
  );
}
