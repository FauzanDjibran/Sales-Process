import { notFound, redirect } from "next/navigation";
import { StockRevaluationForm } from "@/components/inventory/stock-revaluation-form";
import { RecordHistoryCard } from "@/components/ui/record-history-card";
import { requirePermission } from "@/lib/erp/auth";
import { getStockRevaluation, stockRevaluationOptions } from "@/lib/erp/stock-revaluation";
import { stockRevaluationAbilities, stockRevaluationIsEditable } from "@/lib/erp/stock-revaluation-workflow";

export const dynamic = "force-dynamic";

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const actor = await requirePermission("STOCK_REVALUATION_EDIT", `/inventory/stock-revaluation/${id}/edit`);
  const doc = await getStockRevaluation(Number(id));
  if (!doc) notFound();
  if (!stockRevaluationIsEditable(doc.status)) redirect(`/inventory/stock-revaluation/${doc.id}`);
  return (
    <>
      <StockRevaluationForm mode="edit" doc={doc} items={(await stockRevaluationOptions()).items} can={stockRevaluationAbilities(actor.permissions)} />
      <RecordHistoryCard entityKey="log_stock_revaluation" rowId={doc.id} />
    </>
  );
}
