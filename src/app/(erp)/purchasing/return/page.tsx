import { PurchaseReturnList } from "@/components/purchasing/purchase-return-list";
import { QueueTiles } from "@/components/ui/queue-tile";
import { requirePermission } from "@/lib/erp/auth";
import { listPurchaseReturns } from "@/lib/erp/purchase-return";
import { purchaseReturnAbilities } from "@/lib/erp/purchase-return-workflow";
import { purchaseReturnTile, purchaseReturnsToShip } from "@/lib/erp/purchasing-overview";

export const dynamic = "force-dynamic";

/** The Purchase Return register (P383), with the goods still to send back. */
export default async function Page() {
  const actor = await requirePermission("PURCHASE_RETURN_VIEW", "/purchasing/return");
  const [rows, waiting] = await Promise.all([listPurchaseReturns(), purchaseReturnsToShip()]);
  return <PurchaseReturnList rows={rows} can={purchaseReturnAbilities(actor.permissions)} banner={<QueueTiles tiles={[purchaseReturnTile(waiting, "Menunggu Dikirim ke Supplier")]} />} />;
}
