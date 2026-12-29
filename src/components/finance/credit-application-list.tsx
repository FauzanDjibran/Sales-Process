"use client";

import { Amount } from "@/components/ui/amount";
import { DocumentRegister, rowSteps } from "@/components/ui/document-register";
import { CREDIT_APPLICATION_SIDE, type CreditApplicationSide } from "@/components/finance/credit-application-side";
import type { CreditApplicationListRow } from "@/lib/erp/ar-credit-application";
import {
  CREDIT_APPLICATION_STATUS_BADGE,
  CREDIT_APPLICATION_STATUS_TEXT,
  availableCreditApplicationActions,
  creditApplicationIsEditable,
  type CreditApplicationAbilities,
  type CreditApplicationStatus,
} from "@/lib/erp/ar-credit-application-workflow";

const STATUSES: CreditApplicationStatus[] = ["Draft", "Posted", "Cancelled"];

/** The Penerapan Kredit register of either side (P332, P432). */
export function CreditApplicationList({ side = "sales", rows, can }: { side?: CreditApplicationSide; rows: CreditApplicationListRow[]; can: CreditApplicationAbilities }) {
  const words = CREDIT_APPLICATION_SIDE[side];
  return (
    <DocumentRegister
      module="Finance"
      icon="file"
      title={words.title}
      sub={words.sub}
      base={words.path}
      newLabel={`Buat ${words.title}`}
      canCreate={can.create}
      searchHint={`Cari nomor atau ${words.partner.toLowerCase()}…`}
      statuses={STATUSES}
      statusText={CREDIT_APPLICATION_STATUS_TEXT}
      statusBadge={CREDIT_APPLICATION_STATUS_BADGE}
      partnerLabel={words.partner}
      columns={[{ key: "lines", label: "Baris", width: 54, num: true }]}
      valueLabel="Nilai"
      empty={words.empty}
      rows={rows.map((o) => ({
        id: o.id,
        no: o.applicationNo,
        status: o.status,
        date: o.date,
        partner: { label: o.partnerLabel, name: o.partnerName },
        cells: { lines: o.lines },
        value: <Amount value={o.total} currency={o.currency} />,
        editable: can.edit && creditApplicationIsEditable(o.status),
        steps: rowSteps(availableCreditApplicationActions(o.status, can), words.transitions),
      }))}
    />
  );
}
