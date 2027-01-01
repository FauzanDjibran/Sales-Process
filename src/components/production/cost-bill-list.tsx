"use client";

import { Amount } from "@/components/ui/amount";
import { DocumentRegister, rowSteps } from "@/components/ui/document-register";
import type { CostBillListRow } from "@/lib/erp/production-cost-bill";
import {
  COST_BILL_PATH,
  COST_BILL_PAYMENT_BADGE,
  COST_BILL_PAYMENT_TEXT,
  COST_BILL_STATUS_BADGE,
  COST_BILL_STATUS_TEXT,
  COST_BILL_TRANSITIONS,
  availableCostBillActions,
  costBillIsEditable,
  costBillPayment,
  type CostBillAbilities,
  type CostBillStatus,
} from "@/lib/erp/production-cost-bill-workflow";
import { todayIso } from "@/lib/format";

const STATUSES: CostBillStatus[] = ["Draft", "Posted", "Cancelled"];

/** The Tagihan Biaya register (R9), in the shape of Tagihan Lain-lain (P439). */
export function CostBillList({ rows, can }: { rows: CostBillListRow[]; can: CostBillAbilities }) {
  const today = todayIso();
  return (
    <DocumentRegister
      module="Produksi"
      icon="file"
      title="Tagihan Biaya"
      sub="Upah dan overhead pabrik per Jenis Biaya; penyusutan dicatat lewat Journal manual."
      base={COST_BILL_PATH}
      newLabel="Buat Tagihan Biaya"
      canCreate={can.create}
      searchHint="Cari nomor, supplier, uraian atau jenis biaya…"
      statuses={STATUSES}
      statusText={COST_BILL_STATUS_TEXT}
      statusBadge={COST_BILL_STATUS_BADGE}
      partnerLabel="Supplier"
      sourceLabel="No. Tagihan Supplier"
      columns={[{ key: "types", label: "Jenis Biaya", width: 200 }]}
      valueLabel="Nilai"
      payment
      empty="Catat upah, listrik pabrik dan biaya produksi lain bulan ini."
      rows={rows.map((r) => {
        const state = costBillPayment(r.total, r.paid);
        const payable = r.isPayable && r.status === "Posted";
        return {
          id: r.id,
          no: r.billNo,
          status: r.status,
          date: r.billDate,
          due: r.dueDate ?? undefined,
          overdue: payable && state !== "Paid" && r.dueDate !== null && r.dueDate < today,
          partner: r.partnerLabel && r.partnerName ? { label: r.partnerLabel, name: r.partnerName } : null,
          source: r.supplierRef ? { no: r.supplierRef } : null,
          cells: { types: <span>{r.types}</span> },
          value: <Amount value={r.total} />,
          pay: payable ? { state, text: COST_BILL_PAYMENT_TEXT[state], tone: COST_BILL_PAYMENT_BADGE[state] } : null,
          search: `${r.types} ${r.description}`,
          editable: can.edit && costBillIsEditable(r.status),
          steps: rowSteps(availableCostBillActions(r.status, can), COST_BILL_TRANSITIONS),
        };
      })}
    />
  );
}
