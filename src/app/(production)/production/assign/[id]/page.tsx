import { notFound } from "next/navigation";
import { AssignForm } from "@/components/production/assign-form";
import { RecordHistoryCard } from "@/components/ui/record-history-card";
import { requirePermission } from "@/lib/erp/auth";
import { narrowToUnits, requireUnit } from "@/lib/erp/production-access";
import { getAssign, assignOptions } from "@/lib/erp/production-assign";
import { ASSIGN_PATH, ASSIGN_WORKFLOW } from "@/lib/erp/production-execution-workflow";

export const dynamic = "force-dynamic";

/** `?post=1`: the form's *Posting* just saved this Draft, so its confirmation opens (D2). */
export default async function Page({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ post?: string }> }) {
  const { id } = await params;
  const { post } = await searchParams;
  const actor = await requirePermission("PRODUCTION_ASSIGN_VIEW", ASSIGN_PATH);
  const doc = await getAssign(Number(id));
  if (!doc) notFound();
  await requireUnit(actor, doc.unitId);
  const options = await narrowToUnits(actor, await assignOptions([...doc.lines.map((l) => l.bucketId), ...doc.aux.map((a) => a.bucketId)]));
  return (
    <>
      <AssignForm mode="view" assign={doc} options={options} can={ASSIGN_WORKFLOW.abilities(actor.permissions)} autoPost={post === "1"} />
      <RecordHistoryCard entityKey="prd_assign" rowId={doc.id} />
    </>
  );
}
