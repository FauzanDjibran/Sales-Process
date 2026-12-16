"use client";

import { DocumentRegister, rowSteps } from "@/components/ui/document-register";
import type { QcInspectionListRow } from "@/lib/erp/qc-inspection";
import {
  QC_INSPECTION_STATUS_BADGE,
  QC_INSPECTION_STATUS_TEXT,
  QC_INSPECTION_TRANSITIONS,
  availableQcInspectionActions,
  qcInspectionIsEditable,
  type QcInspectionAbilities,
  type QcInspectionStatus,
} from "@/lib/erp/qc-inspection-workflow";

const STATUSES: QcInspectionStatus[] = ["Draft", "Posted", "Cancelled"];

/** The QC Inspection register (P391): stock moved between statuses, with no value to show. */
export function QcInspectionList({ rows, can }: { rows: QcInspectionListRow[]; can: QcInspectionAbilities }) {
  return (
    <DocumentRegister
      module="Persediaan"
      icon="check"
      title="QC Inspection"
      sub="Ubah status stok gudang Anda; qty dan nilai tetap."
      base="/inventory/qc-inspection"
      newLabel="Buat QC Inspection"
      canCreate={can.create}
      searchHint="Cari nomor, gudang atau pemeriksa…"
      statuses={STATUSES}
      statusText={QC_INSPECTION_STATUS_TEXT}
      statusBadge={QC_INSPECTION_STATUS_BADGE}
      columns={[
        { key: "warehouse", label: "Gudang" },
        { key: "inspector", label: "Pemeriksa", width: 160 },
        { key: "lines", label: "Baris", width: 54, num: true },
      ]}
      empty="Pilih gudang, pilih stoknya, lalu isi Status Baru."
      rows={rows.map((r) => ({
        id: r.id,
        no: r.no,
        status: r.status,
        date: r.date,
        cells: {
          warehouse: (
            <span className="idc">
              <span className="lab">{r.warehouseLabel}</span>
              <span className="nm">{r.warehouseName}</span>
            </span>
          ),
          inspector: r.inspector ?? <span className="dash">—</span>,
          lines: r.lines,
        },
        search: [r.warehouseLabel, r.warehouseName, r.inspector ?? ""].join(" "),
        editable: can.edit && qcInspectionIsEditable(r.status),
        steps: rowSteps(availableQcInspectionActions(r.status, can), QC_INSPECTION_TRANSITIONS),
      }))}
    />
  );
}
