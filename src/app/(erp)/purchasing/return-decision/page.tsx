import { ReturnDecisionList } from "@/components/sales/return-decision-list";
import { purchaseDecisionAsRow } from "@/components/sales/return-decision-side";
import { QueueTiles } from "@/components/ui/queue-tile";
import { requirePermission } from "@/lib/erp/auth";
import { listPurchaseReturnDecisions, purchaseReturnDecisionOptions } from "@/lib/erp/purchase-return-decision";
import { purchaseReturnDecisionTile } from "@/lib/erp/purchasing-overview";
import { returnDecisionAbilities } from "@/lib/erp/return-decision-workflow";

export const dynamic = "force-dynamic";

/** The Keputusan Retur Pembelian register (P423), with goods sent back still to decide on. */
export default async function Page() {
  const actor = await requirePermission("PURCHASE_RETURN_DECISION_VIEW", "/purchasing/return-decision");
  const [rows, { notes }] = await Promise.all([listPurchaseReturnDecisions(), purchaseReturnDecisionOptions()]);
  return (
    <ReturnDecisionList
      side="purchase"
      rows={rows.map(purchaseDecisionAsRow)}
      can={returnDecisionAbilities(actor.permissions, "PURCHASE")}
      banner={<QueueTiles tiles={[purchaseReturnDecisionTile(notes, "Retur Menunggu Keputusan")]} />}
    />
  );
}
