import { notFound, redirect } from "next/navigation";
import { MakloonIssueForm } from "@/components/makloon/makloon-issue-form";
import { RecordHistoryCard } from "@/components/ui/record-history-card";
import { requirePermission } from "@/lib/erp/auth";
import { getMakloonIssue, makloonIssueOptions } from "@/lib/erp/makloon-issue";
import { MAKLOON_DOC, makloonDocAbilities, makloonDocIsEditable } from "@/lib/erp/makloon-doc-workflow";
import { requireWarehouse, warehouseIdsOf } from "@/lib/erp/warehouse-access";

export const dynamic = "force-dynamic";

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const actor = await requirePermission(MAKLOON_DOC["issue"].permissions.edit, `/makloon/issue/${id}/edit`);
  const doc = await getMakloonIssue(Number(id));
  if (!doc) notFound();
  await requireWarehouse(actor, doc.warehouse.id);
  if (!makloonDocIsEditable(doc.status)) redirect(`/makloon/issue/${doc.id}`);
  return (
    <>
      <MakloonIssueForm mode="edit" doc={doc} options={await makloonIssueOptions(await warehouseIdsOf(actor), { warehouse: doc.warehouse.id, group: doc.group.id })} can={makloonDocAbilities("issue", actor.permissions)} />
      <RecordHistoryCard entityKey="mkl_issue" rowId={doc.id} />
    </>
  );
}
