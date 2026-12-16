import { notFound, redirect } from "next/navigation";
import { QcInspectionForm } from "@/components/inventory/qc-inspection-form";
import { RecordHistoryCard } from "@/components/ui/record-history-card";
import { requirePermission } from "@/lib/erp/auth";
import { getQcInspection, qcInspectionOptions } from "@/lib/erp/qc-inspection";
import { qcInspectionAbilities, qcInspectionIsEditable } from "@/lib/erp/qc-inspection-workflow";
import { requireWarehouse, warehouseIdsOf } from "@/lib/erp/warehouse-access";

export const dynamic = "force-dynamic";

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const actor = await requirePermission("QC_INSPECTION_EDIT", `/inventory/qc-inspection/${id}/edit`);
  const doc = await getQcInspection(Number(id));
  if (!doc) notFound();
  await requireWarehouse(actor, doc.warehouse.id);
  if (!qcInspectionIsEditable(doc.status)) redirect(`/inventory/qc-inspection/${doc.id}`);
  const options = await qcInspectionOptions(await warehouseIdsOf(actor), doc.warehouse.id);
  return (
    <>
      <QcInspectionForm mode="edit" doc={doc} options={options} can={qcInspectionAbilities(actor.permissions)} />
      <RecordHistoryCard entityKey="log_qc_inspection" rowId={doc.id} />
    </>
  );
}
