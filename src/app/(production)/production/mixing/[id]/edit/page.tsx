import { notFound, redirect } from "next/navigation";
import { MixingForm } from "@/components/production/mixing-form";
import { RecordHistoryCard } from "@/components/ui/record-history-card";
import { requirePermission } from "@/lib/erp/auth";
import { narrowToUnits, requireUnit } from "@/lib/erp/production-access";
import { getMixing, mixingOptions } from "@/lib/erp/production-mixing";
import { MIXING_PATH, MIXING_WORKFLOW } from "@/lib/erp/production-execution-workflow";

export const dynamic = "force-dynamic";

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const actor = await requirePermission("PRODUCTION_MIXING_EDIT", `${MIXING_PATH}/${id}/edit`);
  const doc = await getMixing(Number(id));
  if (!doc) notFound();
  await requireUnit(actor, doc.unitId);
  if (doc.status !== "Draft") redirect(`${MIXING_PATH}/${doc.id}`);
  const options = await narrowToUnits(actor, await mixingOptions([...doc.inputs.map((i) => i.bucketId), ...doc.aux.map((a) => a.bucketId)]));
  return (
    <>
      <MixingForm mode="edit" mixing={doc} options={options} can={MIXING_WORKFLOW.abilities(actor.permissions)} />
      <RecordHistoryCard entityKey="prd_mixing" rowId={doc.id} />
    </>
  );
}
