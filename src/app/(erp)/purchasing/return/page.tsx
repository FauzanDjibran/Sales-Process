import { PurchaseReturnList } from "@/components/purchasing/purchase-return-list";
import { requirePermission } from "@/lib/erp/auth";
import { listPurchaseReturns } from "@/lib/erp/purchase-return";
import { purchaseReturnAbilities } from "@/lib/erp/purchase-return-workflow";

export const dynamic = "force-dynamic";

/** The Purchase Return register (P383). */
export default async function Page() {
  const actor = await requirePermission("PURCHASE_RETURN_VIEW", "/purchasing/return");
  return <PurchaseReturnList rows={await listPurchaseReturns()} can={purchaseReturnAbilities(actor.permissions)} />;
}
