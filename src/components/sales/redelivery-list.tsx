"use client";

import { DocumentRegister, rowSteps } from "@/components/ui/document-register";
import type { RedeliveryListRow } from "@/lib/erp/sales-redelivery";
import {
  REDELIVERY_STATUS_BADGE,
  REDELIVERY_STATUS_TEXT,
  REDELIVERY_TRANSITIONS,
  availableRedeliveryActions,
  redeliveryIsEditable,
  type RedeliveryAbilities,
  type RedeliveryStatus,
} from "@/lib/erp/sales-redelivery-workflow";
import { formatDate } from "@/lib/format";

const STATUSES: RedeliveryStatus[] = ["Draft", "Submitted", "Open", "Closed", "Rejected", "Cancelled"];

/** The Pengajuan Pengiriman Kembali register (P402). */
export function RedeliveryList({ rows, can }: { rows: RedeliveryListRow[]; can: RedeliveryAbilities }) {
  return (
    <DocumentRegister
      module="Penjualan"
      icon="truck"
      title="Pengajuan Pengiriman Kembali"
      sub="Barang yang dikirim lagi kepada customer sebagai pengganti barang retur."
      base="/sales/redelivery"
      newLabel="Buat Pengajuan Pengiriman Kembali"
      canCreate={can.create}
      searchHint="Cari nomor, customer atau referensi retur…"
      statuses={STATUSES}
      statusText={REDELIVERY_STATUS_TEXT}
      statusBadge={REDELIVERY_STATUS_BADGE}
      partnerLabel="Customer"
      columns={[
        { key: "ship", label: "Tanggal Kirim", width: 110 },
        { key: "ref", label: "Referensi Retur", width: 160 },
        { key: "lines", label: "Baris", width: 54, num: true },
      ]}
      empty="Pengajuan dibuat bila barang retur diganti dengan barang, bukan uang."
      rows={rows.map((o) => ({
        id: o.id,
        no: o.redeliveryNo,
        status: o.status,
        date: o.redeliveryDate,
        partner: { label: o.customerLabel, name: o.customerName },
        search: o.returnRef ?? undefined,
        cells: { ship: formatDate(o.shipDate), ref: o.returnRef ?? "—", lines: o.lines },
        editable: can.edit && redeliveryIsEditable(o.status),
        steps: rowSteps(availableRedeliveryActions(o.status, can), REDELIVERY_TRANSITIONS),
      }))}
    />
  );
}
