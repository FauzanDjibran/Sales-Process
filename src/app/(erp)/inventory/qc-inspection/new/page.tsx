import { QcInspectionForm } from "@/components/inventory/qc-inspection-form";
import { requirePermission } from "@/lib/erp/auth";
import { qcInspectionOptions } from "@/lib/erp/qc-inspection";
import { qcInspectionAbilities } from "@/lib/erp/qc-inspection-workflow";
import { warehouseIdsOf } from "@/lib/erp/warehouse-access";

export const dynamic = "force-dynamic";

export default async function Page() {
  const actor = await requirePermission("QC_INSPECTION_CREATE", "/inventory/qc-inspection/new");
  return <QcInspectionForm mode="new" doc={null} options={await qcInspectionOptions(await warehouseIdsOf(actor))} can={qcInspectionAbilities(actor.permissions)} />;
}
