"use client";

import { DocumentRegister, rowSteps } from "@/components/ui/document-register";
import { DECISION_SIDE, type DecisionSide } from "@/components/sales/return-decision-side";
import type { ReturnDecisionListRow } from "@/lib/erp/return-decision";
import {
  RETURN_DECISION_STATUS_BADGE,
  RETURN_DECISION_STATUS_TEXT,
  RETURN_OUTCOME_TEXT,
  availableReturnDecisionActions,
  returnDecisionIsEditable,
  type ReturnDecisionAbilities,
  type ReturnDecisionStatus,
} from "@/lib/erp/return-decision-workflow";

const STATUSES: ReturnDecisionStatus[] = ["Draft", "Submitted", "Open", "Closed", "Rejected", "Cancelled"];

/** The Keputusan Retur register of either side (P413, P423). */
export function ReturnDecisionList({ rows, can, banner, side = "sales" }: { rows: ReturnDecisionListRow[]; can: ReturnDecisionAbilities; banner?: React.ReactNode; side?: DecisionSide }) {
  const t = DECISION_SIDE[side];
  return (
    <DocumentRegister
      module={t.module}
      icon="clip"
      title={t.title}
      sub={t.sub}
      base={t.path}
      newLabel={`Buat ${t.title}`}
      canCreate={can.create}
      searchHint={`Cari nomor, ${t.source} atau ${t.partner.toLowerCase()}…`}
      statuses={STATUSES}
      statusText={RETURN_DECISION_STATUS_TEXT}
      statusBadge={RETURN_DECISION_STATUS_BADGE}
      partnerLabel={t.partner}
      sourceLabel={t.source}
      banner={banner}
      columns={[
        { key: "outcomes", label: "Hasil", width: 230 },
        { key: "lines", label: "Baris", width: 54, num: true },
      ]}
      empty={t.empty}
      rows={rows.map((o) => ({
        id: o.id,
        no: o.decisionNo,
        status: o.status,
        date: o.decisionDate,
        partner: { label: o.customerLabel, name: o.customerName },
        source: { no: o.rnNo, href: `${t.sourcePath}/${o.receiptNoteId}` },
        cells: { outcomes: o.outcomes.map((x) => RETURN_OUTCOME_TEXT[x]).join(" · "), lines: o.lines },
        editable: can.edit && returnDecisionIsEditable(o.status),
        steps: rowSteps(availableReturnDecisionActions(o.status, can), t.transitions),
      }))}
    />
  );
}
