import { notFound, redirect } from "next/navigation";
import { ReturnDecisionForm } from "@/components/sales/return-decision-form";
import { RecordHistoryCard } from "@/components/ui/record-history-card";
import { creditedOnReceiptLines } from "@/lib/erp/ar-credit-note";
import { requirePermission } from "@/lib/erp/auth";
import { getReturnDecision, returnDecisionOptions } from "@/lib/erp/return-decision";
import { returnDecisionAbilities, returnDecisionIsEditable } from "@/lib/erp/return-decision-workflow";

export const dynamic = "force-dynamic";

/** Only a Draft is edited; anything else goes back to its detail. */
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const actor = await requirePermission("SALES_RETURN_DECISION_EDIT", `/sales/return-decision/${id}/edit`);
  const doc = await getReturnDecision(Number(id));
  if (!doc) notFound();
  if (!returnDecisionIsEditable(doc.status)) redirect(`/sales/return-decision/${doc.id}`);
  const { receipts } = await returnDecisionOptions(creditedOnReceiptLines, doc);
  return (
    <>
      <ReturnDecisionForm mode="edit" doc={doc} receipts={receipts} can={returnDecisionAbilities(actor.permissions)} />
      <RecordHistoryCard entityKey="sal_return_decision" rowId={doc.id} />
    </>
  );
}
