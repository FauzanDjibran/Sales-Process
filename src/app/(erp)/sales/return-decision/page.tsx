import { ReturnDecisionList } from "@/components/sales/return-decision-list";
import { QueueTiles } from "@/components/ui/queue-tile";
import { creditedOnReceiptLines } from "@/lib/erp/ar-credit-note";
import { requirePermission } from "@/lib/erp/auth";
import { listReturnDecisions, returnDecisionOptions } from "@/lib/erp/return-decision";
import { returnDecisionAbilities } from "@/lib/erp/return-decision-workflow";
import { returnDecisionTile } from "@/lib/erp/sales-overview";

export const dynamic = "force-dynamic";

/** The Keputusan Retur register (P413), with returned goods still to decide on. */
export default async function Page() {
  const actor = await requirePermission("SALES_RETURN_DECISION_VIEW", "/sales/return-decision");
  const [rows, { receipts }] = await Promise.all([listReturnDecisions(), returnDecisionOptions(creditedOnReceiptLines)]);
  return (
    <ReturnDecisionList rows={rows} can={returnDecisionAbilities(actor.permissions)} banner={<QueueTiles tiles={[returnDecisionTile(receipts, "Retur Menunggu Keputusan")]} />} />
  );
}
