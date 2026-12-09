import { notFound, redirect } from "next/navigation";
import { PackingForm } from "@/components/production/packing-form";
import { RecordHistoryCard } from "@/components/ui/record-history-card";
import { requirePermission } from "@/lib/erp/auth";
import { narrowToUnits, requireUnit } from "@/lib/erp/production-access";
import { getPacking, packingOptions } from "@/lib/erp/production-packing";
import { PACKING_PATH, PACKING_WORKFLOW } from "@/lib/erp/production-execution-workflow";

export const dynamic = "force-dynamic";

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const actor = await requirePermission("PRODUCTION_PACKING_EDIT", `${PACKING_PATH}/${id}/edit`);
  const doc = await getPacking(Number(id));
  if (!doc) notFound();
  await requireUnit(actor, doc.unitId);
  if (doc.status !== "Draft") redirect(`${PACKING_PATH}/${doc.id}`);
  const options = await narrowToUnits(actor, await packingOptions([...doc.lines.flatMap((l) => l.inputs.map((i) => i.bucketId)), ...doc.aux.map((a) => a.bucketId)]));
  return (
    <>
      <PackingForm mode="edit" packing={doc} options={options} can={PACKING_WORKFLOW.abilities(actor.permissions)} />
      <RecordHistoryCard entityKey="prd_packing" rowId={doc.id} />
    </>
  );
}
