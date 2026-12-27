"use client";

import { Amount } from "@/components/ui/amount";
import { DocumentRegister, rowSteps } from "@/components/ui/document-register";
import type { PurchaseCreditNoteListRow } from "@/lib/erp/ap-credit-note";
import {
  CREDIT_NOTE_STATUS_BADGE,
  CREDIT_NOTE_STATUS_TEXT,
  PURCHASE_CREDIT_NOTE_TRANSITIONS,
  availablePurchaseCreditNoteActions,
  creditNoteIsEditable,
  type PurchaseCreditNoteAbilities,
  type CreditNoteStatus,
} from "@/lib/erp/ap-credit-note-workflow";

const STATUSES: CreditNoteStatus[] = ["Draft", "Posted", "Cancelled"];

/** The Credit Note Pembelian register (P393). */
export function PurchaseCreditNoteList({ rows, can, banner }: { rows: PurchaseCreditNoteListRow[]; can: PurchaseCreditNoteAbilities; banner?: React.ReactNode }) {
  return (
    <DocumentRegister
      banner={banner}
      module="Finance"
      icon="file"
      title="Credit Note Pembelian"
      sub="Pengurang hutang atas barang yang dikirim balik setelah Invoice diposting."
      base="/finance/invoice/purchase-credit-note"
      newLabel="Buat Credit Note Pembelian"
      canCreate={can.create}
      searchHint="Cari nomor, Invoice atau supplier…"
      statuses={STATUSES}
      statusText={CREDIT_NOTE_STATUS_TEXT}
      statusBadge={CREDIT_NOTE_STATUS_BADGE}
      partnerLabel="Supplier"
      sourceLabel="Invoice"
      columns={[{ key: "lines", label: "Baris", width: 54, num: true }]}
      valueLabel="Nilai"
      empty="Credit Note dibuat dari Keputusan Retur Pembelian yang hasilnya Ganti Uang."
      rows={rows.map((o) => ({
        id: o.id,
        no: o.creditNo,
        status: o.status,
        date: o.creditDate,
        partner: { label: o.supplierLabel, name: o.supplierName },
        source: { no: o.invoiceNo, href: `/finance/invoice/purchase/${o.invoiceId}` },
        cells: { lines: o.lines },
        value: <Amount value={o.total} currency={o.currency} />,
        editable: can.edit && creditNoteIsEditable(o.status),
        steps: rowSteps(availablePurchaseCreditNoteActions(o.status, can), PURCHASE_CREDIT_NOTE_TRANSITIONS),
      }))}
    />
  );
}
