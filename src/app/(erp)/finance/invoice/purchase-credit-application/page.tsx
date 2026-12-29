import { CreditApplicationList } from "@/components/finance/credit-application-list";
import { requirePermission } from "@/lib/erp/auth";
import { listPurchaseCreditApplications } from "@/lib/erp/ap-credit-application";
import { creditApplicationAbilities } from "@/lib/erp/ar-credit-application-workflow";

export const dynamic = "force-dynamic";

/** The Penerapan Kredit Pembelian register (P432). */
export default async function Page() {
  const actor = await requirePermission("PURCHASE_CREDIT_APPLICATION_VIEW", "/finance/invoice/purchase-credit-application");
  return <CreditApplicationList side="purchase" rows={await listPurchaseCreditApplications()} can={creditApplicationAbilities(actor.permissions, "purchase")} />;
}
