import { StockRevaluationForm } from "@/components/inventory/stock-revaluation-form";
import { requirePermission } from "@/lib/erp/auth";
import { stockRevaluationOptions } from "@/lib/erp/stock-revaluation";
import { stockRevaluationAbilities } from "@/lib/erp/stock-revaluation-workflow";

export const dynamic = "force-dynamic";

export default async function Page() {
  const actor = await requirePermission("STOCK_REVALUATION_CREATE", "/inventory/stock-revaluation/new");
  return <StockRevaluationForm mode="new" doc={null} items={(await stockRevaluationOptions()).items} can={stockRevaluationAbilities(actor.permissions)} />;
}
