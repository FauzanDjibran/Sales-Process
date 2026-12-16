"use client";

import { DocumentRegister, rowSteps } from "@/components/ui/document-register";
import type { PurchaseReturnListRow } from "@/lib/erp/purchase-return";
import {
  PURCHASE_RETURN_STATUS_BADGE,
  PURCHASE_RETURN_STATUS_TEXT,
  PURCHASE_RETURN_TRANSITIONS,
  availablePurchaseReturnActions,
  purchaseReturnIsEditable,
  purchaseReturnReasonLabel,
  type PurchaseReturnAbilities,
  type PurchaseReturnStatus,
} from "@/lib/erp/purchase-return-workflow";

const STATUSES: PurchaseReturnStatus[] = ["Draft", "Submitted", "Open", "Closed", "Rejected", "Cancelled"];

/** The Purchase Return register (P383). */
export function PurchaseReturnList({ rows, can, banner }: { rows: PurchaseReturnListRow[]; can: PurchaseReturnAbilities; banner?: React.ReactNode }) {
  return (
    <DocumentRegister
      banner={banner}
      module="Pembelian"
      icon="box"
      title="Purchase Return"
      sub="Barang yang dikembalikan ke supplier dari penerimaan yang sudah diposting."
      base="/purchasing/return"
      newLabel="Buat Purchase Return"
      canCreate={can.create}
      searchHint="Cari nomor retur, Purchase Order atau supplier…"
      statuses={STATUSES}
      statusText={PURCHASE_RETURN_STATUS_TEXT}
      statusBadge={PURCHASE_RETURN_STATUS_BADGE}
      partnerLabel="Supplier"
      sourceLabel="Purchase Order"
      columns={[
        { key: "reason", label: "Alasan", width: 150 },
        { key: "lines", label: "Baris", width: 54, num: true },
      ]}
      empty="Purchase Return dibuat dari Purchase Order yang barangnya sudah diterima."
      rows={rows.map((o) => ({
        id: o.id,
        no: o.returnNo,
        status: o.status,
        date: o.returnDate,
        partner: { label: o.supplierLabel, name: o.supplierName },
        source: { no: o.purchaseOrderNo, href: `/purchasing/order/goods/${o.purchaseOrderId}` },
        cells: { reason: purchaseReturnReasonLabel(o.reason), lines: o.lines },
        editable: can.edit && purchaseReturnIsEditable(o.status),
        steps: rowSteps(availablePurchaseReturnActions(o.status, can), PURCHASE_RETURN_TRANSITIONS),
      }))}
    />
  );
}
