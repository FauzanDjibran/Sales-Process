import { notFound, redirect } from "next/navigation";
import { CreditApplicationForm } from "@/components/finance/credit-application-form";
import { RecordHistoryCard } from "@/components/ui/record-history-card";
import { requirePermission } from "@/lib/erp/auth";
import { purchaseCreditApplicationOptions, getPurchaseCreditApplication } from "@/lib/erp/ap-credit-application";
import { creditApplicationAbilities, creditApplicationIsEditable } from "@/lib/erp/ar-credit-application-workflow";
import { draftRefundsByPurchaseCreditNotes } from "@/lib/erp/cash-bank-tx";

export const dynamic = "force-dynamic";

/** Only a Draft is edited; anything else goes back to its detail. */
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const actor = await requirePermission("PURCHASE_CREDIT_APPLICATION_EDIT", `/finance/invoice/purchase-credit-application/${id}/edit`);
  const application = await getPurchaseCreditApplication(Number(id));
  if (!application) notFound();
  if (!creditApplicationIsEditable(application.status)) redirect(`/finance/invoice/purchase-credit-application/${application.id}`);
  const options = await purchaseCreditApplicationOptions(application, draftRefundsByPurchaseCreditNotes);
  return (
    <>
      <CreditApplicationForm side="purchase" mode="edit" application={application} options={options} can={creditApplicationAbilities(actor.permissions, "purchase")} />
      <RecordHistoryCard entityKey="fin_ap_credit_application" rowId={application.id} />
    </>
  );
}
