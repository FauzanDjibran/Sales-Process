import { ReturnDecisionForm } from "@/components/sales/return-decision-form";
import { decisionNoteAsSource } from "@/components/sales/return-decision-side";
import { requirePermission } from "@/lib/erp/auth";
import { purchaseReturnDecisionOptions } from "@/lib/erp/purchase-return-decision";
import { returnDecisionAbilities } from "@/lib/erp/return-decision-workflow";

export const dynamic = "force-dynamic";

export default async function Page() {
  const actor = await requirePermission("PURCHASE_RETURN_DECISION_CREATE", "/purchasing/return-decision/new");
  const { notes } = await purchaseReturnDecisionOptions();
  return <ReturnDecisionForm side="purchase" mode="new" doc={null} receipts={notes.map(decisionNoteAsSource)} can={returnDecisionAbilities(actor.permissions, "PURCHASE")} />;
}
