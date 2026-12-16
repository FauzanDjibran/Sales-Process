"use client";

import { Amount } from "@/components/ui/amount";
import { DocumentRegister, rowSteps } from "@/components/ui/document-register";
import type { ChargeListRow } from "@/lib/erp/ar-charge";
import { CHARGE_BASE, CHARGE_TITLE, CHARGE_TRANSITIONS, type ChargeSide } from "@/lib/erp/charge-shape";
import {
  INVOICE_PAY_BADGE,
  INVOICE_PAY_TEXT,
  INVOICE_STATUS_BADGE,
  INVOICE_STATUS_TEXT,
  availableInvoiceActions,
  invoiceIsEditable,
  type InvoiceAbilities,
  type InvoicePayState,
  type InvoiceStatus,
} from "@/lib/erp/ar-invoice-workflow";
import { todayIso } from "@/lib/format";

const STATUSES: InvoiceStatus[] = ["Draft", "Posted", "Cancelled"];

/** The Tagihan Lain-lain register of either side. */
export function ChargeList({ side, rows, can }: { side: ChargeSide; rows: ChargeListRow[]; can: InvoiceAbilities }) {
  const today = todayIso();
  const sales = side === "sales";
  return (
    <DocumentRegister
      module="Finance"
      icon="file"
      title={CHARGE_TITLE[side]}
      sub={sales ? "Ongkir dan tagihan lain ke customer, di luar invoice barang." : "Tagihan supplier di luar Purchase Order: kurir, ekspedisi, sewa, listrik."}
      base={CHARGE_BASE[side]}
      newLabel={`Buat ${CHARGE_TITLE[side]}`}
      canCreate={can.create}
      searchHint={sales ? "Cari nomor, customer atau jenis tagihan…" : "Cari nomor, supplier, no. tagihan supplier…"}
      statuses={STATUSES}
      statusText={INVOICE_STATUS_TEXT}
      statusBadge={INVOICE_STATUS_BADGE}
      partnerLabel={sales ? "Customer" : "Supplier"}
      sourceLabel={sales ? undefined : "No. Tagihan Supplier"}
      columns={[{ key: "types", label: "Jenis Tagihan", width: 200 }]}
      valueLabel="Nilai"
      payment
      empty={sales ? "Belum ada tagihan lain-lain ke customer." : "Belum ada tagihan lain-lain dari supplier."}
      rows={rows.map((r) => {
        const state: InvoicePayState = r.paid >= r.total ? "Paid" : r.paid > 0 ? "Partial" : "Unpaid";
        const posted = r.status === "Posted";
        return {
          id: r.id,
          no: r.chargeNo,
          status: r.status,
          date: r.chargeDate,
          due: r.dueDate,
          overdue: posted && state !== "Paid" && r.dueDate < today,
          partner: { label: r.partnerLabel, name: r.partnerName },
          source: r.reference ? { no: r.reference } : null,
          cells: { types: <span>{r.types}</span> },
          value: <Amount value={r.total} />,
          pay: posted ? { state, text: INVOICE_PAY_TEXT[state], tone: INVOICE_PAY_BADGE[state] } : null,
          search: `${r.types} ${r.reference ?? ""}`,
          editable: can.edit && invoiceIsEditable(r.status),
          steps: rowSteps(availableInvoiceActions(r.status, can), CHARGE_TRANSITIONS[side]),
        };
      })}
    />
  );
}
