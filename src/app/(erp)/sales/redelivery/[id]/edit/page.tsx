import { notFound, redirect } from "next/navigation";
import { RedeliveryForm } from "@/components/sales/redelivery-form";
import { RecordHistoryCard } from "@/components/ui/record-history-card";
import { requirePermission } from "@/lib/erp/auth";
import { getRedelivery, redeliveryOptions } from "@/lib/erp/sales-redelivery";
import { redeliveryAbilities, redeliveryIsEditable } from "@/lib/erp/sales-redelivery-workflow";

export const dynamic = "force-dynamic";

/** Only a Draft is edited; anything else goes back to its detail. */
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const actor = await requirePermission("SALES_REDELIVERY_EDIT", `/sales/redelivery/${id}/edit`);
  const doc = await getRedelivery(Number(id));
  if (!doc) notFound();
  if (!redeliveryIsEditable(doc.status)) redirect(`/sales/redelivery/${doc.id}`);
  return (
    <>
      <RedeliveryForm mode="edit" doc={doc} options={await redeliveryOptions()} can={redeliveryAbilities(actor.permissions)} />
      <RecordHistoryCard entityKey="sal_return_redelivery" rowId={doc.id} />
    </>
  );
}
