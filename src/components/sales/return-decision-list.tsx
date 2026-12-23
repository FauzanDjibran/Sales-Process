"use client";

import { DocumentRegister, rowSteps } from "@/components/ui/document-register";
import type { ReturnDecisionListRow } from "@/lib/erp/return-decision";
import {
  RETURN_DECISION_STATUS_BADGE,
  RETURN_DECISION_STATUS_TEXT,
  RETURN_DECISION_TRANSITIONS,
  RETURN_OUTCOME_TEXT,
  availableReturnDecisionActions,
  returnDecisionIsEditable,
  type ReturnDecisionAbilities,
  type ReturnDecisionStatus,
} from "@/lib/erp/return-decision-workflow";

const STATUSES: ReturnDecisionStatus[] = ["Draft", "Submitted", "Open", "Closed", "Rejected", "Cancelled"];

/** The Keputusan Retur register (P413). */
export function ReturnDecisionList({ rows, can, banner }: { rows: ReturnDecisionListRow[]; can: ReturnDecisionAbilities; banner?: React.ReactNode }) {
  return (
    <DocumentRegister
      module="Penjualan"
      icon="clip"
      title="Keputusan Retur"
      sub="Hasil barang retur yang diterima setelah ditagih."
      base="/sales/return-decision"
      newLabel="Buat Keputusan Retur"
      canCreate={can.create}
      searchHint="Cari nomor, Receipt Note atau customer…"
      statuses={STATUSES}
      statusText={RETURN_DECISION_STATUS_TEXT}
      statusBadge={RETURN_DECISION_STATUS_BADGE}
      partnerLabel="Customer"
      sourceLabel="Receipt Note"
      banner={banner}
      columns={[
        { key: "outcomes", label: "Hasil", width: 230 },
        { key: "lines", label: "Baris", width: 54, num: true },
      ]}
      empty="Keputusan dibuat bila barang yang sudah ditagih dikembalikan customer."
      rows={rows.map((o) => ({
        id: o.id,
        no: o.decisionNo,
        status: o.status,
        date: o.decisionDate,
        partner: { label: o.customerLabel, name: o.customerName },
        source: { no: o.rnNo, href: `/inventory/receipt-note/${o.receiptNoteId}` },
        cells: { outcomes: o.outcomes.map((x) => RETURN_OUTCOME_TEXT[x]).join(" · "), lines: o.lines },
        editable: can.edit && returnDecisionIsEditable(o.status),
        steps: rowSteps(availableReturnDecisionActions(o.status, can), RETURN_DECISION_TRANSITIONS),
      }))}
    />
  );
}
