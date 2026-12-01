import { StockRevaluationList } from "@/components/inventory/stock-revaluation-list";
import { requirePermission } from "@/lib/erp/auth";
import { listStockRevaluations } from "@/lib/erp/stock-revaluation";
import { stockRevaluationAbilities } from "@/lib/erp/stock-revaluation-workflow";

export const dynamic = "force-dynamic";

/** The Stock Revaluation register (P356). */
export default async function Page() {
  const actor = await requirePermission("STOCK_REVALUATION_VIEW", "/inventory/stock-revaluation");
  return <StockRevaluationList rows={await listStockRevaluations()} can={stockRevaluationAbilities(actor.permissions)} />;
}
