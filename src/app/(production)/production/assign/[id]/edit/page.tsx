import { notFound, redirect } from "next/navigation";
import { AssignForm } from "@/components/production/assign-form";
import { RecordHistoryCard } from "@/components/ui/record-history-card";
import { requirePermission } from "@/lib/erp/auth";
import { narrowToUnits, requireUnit } from "@/lib/erp/production-access";
import { getAssign, assignOptions } from "@/lib/erp/production-assign";
import { ASSIGN_PATH, ASSIGN_WORKFLOW } from "@/lib/erp/production-execution-workflow";

export const dynamic = "force-dynamic";

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const actor = await requirePermission("PRODUCTION_ASSIGN_EDIT", `${ASSIGN_PATH}/${id}/edit`);
  const doc = await getAssign(Number(id));
  if (!doc) notFound();
  await requireUnit(actor, doc.unitId);
  if (doc.status !== "Draft") redirect(`${ASSIGN_PATH}/${doc.id}`);
  const options = await narrowToUnits(actor, await assignOptions([...doc.lines.map((l) => l.bucketId), ...doc.aux.map((a) => a.bucketId)]));
  return (
    <>
      <AssignForm mode="edit" assign={doc} options={options} can={ASSIGN_WORKFLOW.abilities(actor.permissions)} />
      <RecordHistoryCard entityKey="prd_assign" rowId={doc.id} />
    </>
  );
}
