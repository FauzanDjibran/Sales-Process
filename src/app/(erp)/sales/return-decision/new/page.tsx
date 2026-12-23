import { ReturnDecisionForm } from "@/components/sales/return-decision-form";
import { creditedOnReceiptLines } from "@/lib/erp/ar-credit-note";
import { requirePermission } from "@/lib/erp/auth";
import { returnDecisionOptions } from "@/lib/erp/return-decision";
import { returnDecisionAbilities } from "@/lib/erp/return-decision-workflow";

export const dynamic = "force-dynamic";

export default async function Page() {
  const actor = await requirePermission("SALES_RETURN_DECISION_CREATE", "/sales/return-decision/new");
  const { receipts } = await returnDecisionOptions(creditedOnReceiptLines);
  return <ReturnDecisionForm mode="new" doc={null} receipts={receipts} can={returnDecisionAbilities(actor.permissions)} />;
}
