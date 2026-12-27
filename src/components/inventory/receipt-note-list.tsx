"use client";

import { Amount } from "@/components/ui/amount";
import { DocumentRegister, rowSteps } from "@/components/ui/document-register";
import { RECEIPT_NOTE_PURPOSES, RECEIPT_NOTE_PURPOSE_KEYS } from "@/lib/erp/receipt-note-purposes";
import { documentHref } from "@/lib/erp/document-links";
import type { ReceiptNoteListRow } from "@/lib/erp/receipt-note";
import {
  RECEIPT_NOTE_STATUS_BADGE,
  RECEIPT_NOTE_STATUS_TEXT,
  RECEIPT_NOTE_TRANSITIONS,
  availableReceiptNoteActions,
  receiptNoteIsEditable,
  type ReceiptNoteAbilities,
  type ReceiptNoteStatus,
} from "@/lib/erp/receipt-note-workflow";

const STATUSES: ReceiptNoteStatus[] = ["Draft", "Posted", "Cancelled"];

/** The Receipt Note register (P125): receipts from suppliers, returns from customers, and what suppliers settle returns with. */
export function ReceiptNoteList({ rows, can, banner }: { rows: ReceiptNoteListRow[]; can: ReceiptNoteAbilities; banner?: React.ReactNode }) {
  return (
    <DocumentRegister
      banner={banner}
      module="Persediaan"
      icon="box"
      title="Receipt Note"
      sub="Penerimaan barang atau jasa dari supplier, dan barang retur dari customer."
      base="/inventory/receipt-note"
      newLabel="Buat Receipt Note"
      canCreate={can.create}
      searchHint="Cari nomor RN, sumber atau partner…"
      statuses={STATUSES}
      statusText={RECEIPT_NOTE_STATUS_TEXT}
      statusBadge={RECEIPT_NOTE_STATUS_BADGE}
      partnerLabel="Partner"
      sourceLabel="Dokumen Sumber"
      columns={[
        { key: "warehouse", label: "Gudang", width: 90 },
        { key: "lines", label: "Baris", width: 54, num: true },
      ]}
      valueLabel="Nilai"
      facets={[{ key: "kind", label: "Jenis", options: RECEIPT_NOTE_PURPOSE_KEYS.map((k) => ({ value: k, label: RECEIPT_NOTE_PURPOSES[k].label })) }]}
      empty="Catat barang atau jasa yang diterima dari Purchase Order yang Open."
      rows={rows.map((r) => ({
        id: r.id,
        no: r.rnNo,
        status: r.status,
        date: r.rnDate,
        partner: { label: r.supplierLabel, name: r.supplierName },
        source: { no: r.sourceNo, href: documentHref(RECEIPT_NOTE_PURPOSES[r.purpose].sourceTable, r.sourceId) ?? undefined },
        cells: { warehouse: r.warehouseLabel && <span className="lab">{r.warehouseLabel}</span>, lines: r.lines },
        value: r.status === "Posted" ? <Amount value={r.value} /> : null,
        facets: { kind: r.purpose },
        editable: can.edit && receiptNoteIsEditable(r.status),
        steps: rowSteps(availableReceiptNoteActions(r.status, can), RECEIPT_NOTE_TRANSITIONS),
      }))}
    />
  );
}
