import { notFound } from "next/navigation";
import { QcInspectionForm } from "@/components/inventory/qc-inspection-form";
import { RecordHistoryCard } from "@/components/ui/record-history-card";
import { requirePermission } from "@/lib/erp/auth";
import { getQcInspection, qcInspectionOptions } from "@/lib/erp/qc-inspection";
import { qcInspectionAbilities } from "@/lib/erp/qc-inspection-workflow";
import { requireWarehouse, warehouseIdsOf } from "@/lib/erp/warehouse-access";

export const dynamic = "force-dynamic";

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const actor = await requirePermission("QC_INSPECTION_VIEW", `/inventory/qc-inspection/${id}`);
  const doc = await getQcInspection(Number(id));
  if (!doc) notFound();
  await requireWarehouse(actor, doc.warehouse.id);
  const options = await qcInspectionOptions(await warehouseIdsOf(actor), doc.warehouse.id);
  return (
    <>
      <QcInspectionForm mode="view" doc={doc} options={options} can={qcInspectionAbilities(actor.permissions)} />
      <RecordHistoryCard entityKey="log_qc_inspection" rowId={doc.id} />
    </>
  );
}
