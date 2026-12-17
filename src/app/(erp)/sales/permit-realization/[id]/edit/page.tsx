import { notFound, redirect } from "next/navigation";
import { PermitRealizationForm } from "@/components/sales/permit-realization-form";
import { RecordHistoryCard } from "@/components/ui/record-history-card";
import { requirePermission } from "@/lib/erp/auth";
import { getPermitRealization, permitRealizationOptions } from "@/lib/erp/permit-realization";
import { permitRealizationAbilities, permitRealizationIsEditable } from "@/lib/erp/permit-realization-workflow";
import { permitRequestOptions } from "@/lib/erp/permit-request";

export const dynamic = "force-dynamic";

/** Only a Draft is edited; anything else goes back to its detail. */
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const actor = await requirePermission("PERMIT_REALIZATION_EDIT", `/sales/permit-realization/${id}/edit`);
  const realization = await getPermitRealization(Number(id));
  if (!realization) notFound();
  if (!permitRealizationIsEditable(realization.status)) redirect(`/sales/permit-realization/${realization.id}`);
  const [sources, options] = await Promise.all([
    permitRealizationOptions({ id: realization.id, requestId: realization.input.permit_request_id! }),
    permitRequestOptions(),
  ]);
  return (
    <>
      <PermitRealizationForm mode="edit" realization={realization} sources={sources} permitTypes={options.permitTypes} can={permitRealizationAbilities(actor.permissions)} />
      <RecordHistoryCard entityKey="sal_permit_realization" rowId={realization.id} />
    </>
  );
}
