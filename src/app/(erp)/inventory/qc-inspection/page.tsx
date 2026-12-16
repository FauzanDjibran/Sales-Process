import { QcInspectionList } from "@/components/inventory/qc-inspection-list";
import { requirePermission } from "@/lib/erp/auth";
import { listQcInspections } from "@/lib/erp/qc-inspection";
import { qcInspectionAbilities } from "@/lib/erp/qc-inspection-workflow";
import { warehouseIdsOf } from "@/lib/erp/warehouse-access";

export const dynamic = "force-dynamic";

/** The QC Inspection register (P391), narrowed to the user's warehouses (OD-9). */
export default async function Page() {
  const actor = await requirePermission("QC_INSPECTION_VIEW", "/inventory/qc-inspection");
  return <QcInspectionList rows={await listQcInspections(await warehouseIdsOf(actor))} can={qcInspectionAbilities(actor.permissions)} />;
}
