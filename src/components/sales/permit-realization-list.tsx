"use client";

import { Amount } from "@/components/ui/amount";
import { DocumentRegister, rowSteps } from "@/components/ui/document-register";
import type { PermitRealizationListRow } from "@/lib/erp/permit-realization";
import {
  PERMIT_REALIZATION_STATUS_BADGE,
  PERMIT_REALIZATION_STATUS_TEXT,
  PERMIT_REALIZATION_TRANSITIONS,
  availablePermitRealizationActions,
  permitRealizationIsEditable,
  type PermitRealizationAbilities,
  type PermitRealizationStatus,
} from "@/lib/erp/permit-realization-workflow";

const STATUSES: PermitRealizationStatus[] = ["Draft", "Issued", "Cancelled"];

/** The Realisasi Perizinan register (P397). */
export function PermitRealizationList({
  rows,
  can,
  banner,
}: {
  rows: PermitRealizationListRow[];
  can: PermitRealizationAbilities;
  banner?: React.ReactNode;
}) {
  return (
    <DocumentRegister
      banner={banner}
      module="Penjualan"
      icon="check"
      title="Realisasi Perizinan"
      sub="Perizinan yang sudah dikerjakan dari Pengajuan, dengan harga sebenarnya."
      base="/sales/permit-realization"
      newLabel="Buat Realisasi Perizinan"
      canCreate={can.create}
      searchHint="Cari nomor, Pengajuan, customer atau produk…"
      statuses={STATUSES}
      statusText={PERMIT_REALIZATION_STATUS_TEXT}
      statusBadge={PERMIT_REALIZATION_STATUS_BADGE}
      partnerLabel="Customer"
      sourceLabel="Pengajuan"
      columns={[
        { key: "product", label: "Produk", width: 150 },
        { key: "lines", label: "Baris", width: 54, num: true },
      ]}
      valueLabel="Nilai"
      empty="Realisasi dibuat dari Pengajuan Perizinan berstatus Open."
      rows={rows.map((o) => ({
        id: o.id,
        no: o.realizationNo,
        status: o.status,
        date: o.realizationDate,
        partner: { label: o.customerLabel, name: o.customerName },
        source: { no: o.requestNo, href: `/sales/permit/${o.requestId}` },
        cells: { product: o.productName, lines: o.lines },
        value: <Amount value={o.total} />,
        search: `${o.productName} ${o.requestNo}`,
        editable: can.edit && permitRealizationIsEditable(o.status),
        steps: rowSteps(availablePermitRealizationActions(o.status, can), PERMIT_REALIZATION_TRANSITIONS),
      }))}
    />
  );
}
