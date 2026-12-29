import { notFound } from "next/navigation";
import { CreditApplicationForm } from "@/components/finance/credit-application-form";
import { RecordHistoryCard } from "@/components/ui/record-history-card";
import { requirePermission } from "@/lib/erp/auth";
import { purchaseCreditApplicationOptions, getPurchaseCreditApplication } from "@/lib/erp/ap-credit-application";
import { creditApplicationAbilities } from "@/lib/erp/ar-credit-application-workflow";

export const dynamic = "force-dynamic";

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const actor = await requirePermission("PURCHASE_CREDIT_APPLICATION_VIEW", "/finance/invoice/purchase-credit-application");
  const application = await getPurchaseCreditApplication(Number(id));
  if (!application) notFound();
  const options = await purchaseCreditApplicationOptions(application);
  return (
    <>
      <CreditApplicationForm side="purchase" mode="view" application={application} options={options} can={creditApplicationAbilities(actor.permissions, "purchase")} />
      <RecordHistoryCard entityKey="fin_ap_credit_application" rowId={application.id} />
    </>
  );
}
