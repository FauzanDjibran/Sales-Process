import { PurchaseAdvanceList } from "@/components/finance/purchase-advance-list";
import { QueueTiles } from "@/components/ui/queue-tile";
import { listPurchaseAdvances } from "@/lib/erp/ap-advance";
import { purchaseAdvanceAbilities } from "@/lib/erp/ap-advance-workflow";
import { requirePermission } from "@/lib/erp/auth";
import { plannedAdvanceIds } from "@/lib/erp/purchase-order";
import { plannedAdvanceTile } from "@/lib/erp/purchasing-overview";

export const dynamic = "force-dynamic";

/** The Uang Muka Pembelian register (P126), with the bills a Purchase Order's approval made. */
export default async function Page() {
  const actor = await requirePermission("PURCHASE_ADVANCE_VIEW", "/finance/advance/purchase");
  const [rows, planned] = await Promise.all([listPurchaseAdvances(), plannedAdvanceIds()]);
  // What was paid is kept on each bill (P132).
  const paid = Object.fromEntries(rows.map((r) => [r.id, r.paid]));
  return <PurchaseAdvanceList rows={rows} paid={paid} can={purchaseAdvanceAbilities(actor.permissions)} banner={<QueueTiles tiles={[plannedAdvanceTile(rows, planned)]} />} />;
}
