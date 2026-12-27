import { notFound, redirect } from "next/navigation";
import { ReturnDecisionForm } from "@/components/sales/return-decision-form";
import { decisionNoteAsSource, purchaseDecisionAsView } from "@/components/sales/return-decision-side";
import { RecordHistoryCard } from "@/components/ui/record-history-card";
import { requirePermission } from "@/lib/erp/auth";
import { getPurchaseReturnDecision, purchaseReturnDecisionOptions } from "@/lib/erp/purchase-return-decision";
import { returnDecisionAbilities, returnDecisionIsEditable } from "@/lib/erp/return-decision-workflow";

export const dynamic = "force-dynamic";

/** Only a Draft is edited; anything else goes back to its detail. */
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const actor = await requirePermission("PURCHASE_RETURN_DECISION_EDIT", `/purchasing/return-decision/${id}/edit`);
  const doc = await getPurchaseReturnDecision(Number(id));
  if (!doc) notFound();
  if (!returnDecisionIsEditable(doc.status)) redirect(`/purchasing/return-decision/${doc.id}`);
  const { notes } = await purchaseReturnDecisionOptions(doc);
  return (
    <>
      <ReturnDecisionForm side="purchase" mode="edit" doc={purchaseDecisionAsView(doc)} receipts={notes.map(decisionNoteAsSource)} can={returnDecisionAbilities(actor.permissions, "PURCHASE")} />
      <RecordHistoryCard entityKey="pur_return_decision" rowId={doc.id} />
    </>
  );
}
