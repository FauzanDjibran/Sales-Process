import { CreditApplicationForm } from "@/components/finance/credit-application-form";
import { requirePermission } from "@/lib/erp/auth";
import { purchaseCreditApplicationOptions } from "@/lib/erp/ap-credit-application";
import { creditApplicationAbilities } from "@/lib/erp/ar-credit-application-workflow";
import { draftRefundsByPurchaseCreditNotes } from "@/lib/erp/cash-bank-tx";

export const dynamic = "force-dynamic";

/** A new Penerapan Kredit Pembelian: open supplier credit and the open Invoices Pembelian it may lower (P432). */
export default async function Page() {
  const actor = await requirePermission("PURCHASE_CREDIT_APPLICATION_CREATE", "/finance/invoice/purchase-credit-application/new");
  const options = await purchaseCreditApplicationOptions(null, draftRefundsByPurchaseCreditNotes);
  return <CreditApplicationForm side="purchase" mode="new" application={null} options={options} can={creditApplicationAbilities(actor.permissions, "purchase")} />;
}
