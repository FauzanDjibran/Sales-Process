import { notFound } from "next/navigation";
import { ReturnDecisionForm } from "@/components/sales/return-decision-form";
import { RecordHistoryCard } from "@/components/ui/record-history-card";
import { creditedOnReceiptLines } from "@/lib/erp/ar-credit-note";
import { requirePermission } from "@/lib/erp/auth";
import { getReturnDecision, returnDecisionOptions } from "@/lib/erp/return-decision";
import { returnDecisionAbilities } from "@/lib/erp/return-decision-workflow";

export const dynamic = "force-dynamic";

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const actor = await requirePermission("SALES_RETURN_DECISION_VIEW", "/sales/return-decision");
  const doc = await getReturnDecision(Number(id));
  if (!doc) notFound();
  const { receipts } = await returnDecisionOptions(creditedOnReceiptLines, doc);
  return (
    <>
      <ReturnDecisionForm mode="view" doc={doc} receipts={receipts} can={returnDecisionAbilities(actor.permissions)} />
      <RecordHistoryCard entityKey="sal_return_decision" rowId={doc.id} />
    </>
  );
}
