import { notFound } from "next/navigation";
import { PermitRealizationForm } from "@/components/sales/permit-realization-form";
import { RecordHistoryCard } from "@/components/ui/record-history-card";
import { requirePermission } from "@/lib/erp/auth";
import { getPermitRealization, permitRealizationOptions } from "@/lib/erp/permit-realization";
import { permitRealizationAbilities } from "@/lib/erp/permit-realization-workflow";

export const dynamic = "force-dynamic";

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const actor = await requirePermission("PERMIT_REALIZATION_VIEW", "/sales/permit-realization");
  const realization = await getPermitRealization(Number(id));
  if (!realization) notFound();
  const sources = await permitRealizationOptions({ id: realization.id, requestId: realization.input.permit_request_id! });
  return (
    <>
      <PermitRealizationForm mode="view" realization={realization} sources={sources} permitTypes={[]} can={permitRealizationAbilities(actor.permissions)} />
      <RecordHistoryCard entityKey="sal_permit_realization" rowId={realization.id} />
    </>
  );
}
