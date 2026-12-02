"use client";

import { Amount } from "@/components/ui/amount";
import { DocumentRegister, rowSteps } from "@/components/ui/document-register";
import type { SalesAdvanceListRow } from "@/lib/erp/ar-advance";
import {
  ADVANCE_STATUS_BADGE,
  ADVANCE_STATUS_TEXT,
  ADVANCE_TRANSITIONS_OF,
  advanceIsEditable,
  availableAdvanceActions,
  type AdvanceAbilities,
  type AdvanceStatus,
  type AdvanceVariant,
} from "@/lib/erp/ar-advance-workflow";
import { AR_ADVANCE_TYPE_TEXT, type ArAdvanceType } from "@/lib/erp/ar-advance-workflow";
import { Icon } from "@/components/icon";
import Link from "next/link";
import { formatMoney, todayIso } from "@/lib/format";

const LIST_TEXT = {
  sales: {
    title: "Uang Muka Penjualan",
    base: "/finance/advance/sales",
    source: "PO Customer",
    sourceBase: "/sales/customer-order",
    sub: "Tagihan uang muka ke customer atas PO Customer yang Open.",
    empty: "Buat tagihan uang muka dari PO Customer berstatus Open.",
  },
  permit: {
    title: "Uang Muka Perizinan",
    base: "/finance/advance/permit",
    source: "Pengajuan",
    sourceBase: "/sales/permit",
    sub: "Tagihan uang muka ke customer atas Pengajuan Perizinan yang Open.",
    empty: "Buat tagihan uang muka dari Pengajuan Perizinan yang sudah Open.",
  },
} as const;

export type PayState = "Belum Dibayar" | "Sebagian" | "Lunas";

export function payStateOf(total: number, paid: number): PayState {
  return paid >= total ? "Lunas" : paid > 0 ? "Sebagian" : "Belum Dibayar";
}

const PAY_TAG: Record<PayState, string> = { "Belum Dibayar": "t-warn", Sebagian: "t-info", Lunas: "t-ok" };
const STATUSES: AdvanceStatus[] = ["Draft", "Issued", "Closed", "Cancelled"];
const TYPES: ArAdvanceType[] = ["Advance", "Proforma"];

/**
 * The Uang Muka Penjualan and Perizinan registers. An issued bill carries its
 * payment state from what posted receipts settled of it (P132), and one not
 * fully paid past its due date is marked.
 */
export function AdvanceList({
  rows,
  paid,
  can,
  variant = "sales",
}: {
  /** A Perizinan row has no type: only Uang Muka Penjualan has a Proforma (P361). */
  rows: (Omit<SalesAdvanceListRow, "advanceType"> & { advanceType?: ArAdvanceType })[];
  /** Settled by posted receipts, per bill id. */
  paid: Record<number, number>;
  can: AdvanceAbilities;
  variant?: AdvanceVariant;
}) {
  const T = LIST_TEXT[variant];
  const today = todayIso();
  // Uang Muka Penjualan holds two titles of one bill (P361): a Jenis column,
  // its filter, and a second Buat.
  const typed = variant === "sales";
  return (
    <DocumentRegister
      module="Finance"
      icon="wallet"
      title={T.title}
      sub={T.sub}
      base={T.base}
      newLabel={typed ? "Buat Uang Muka" : `Buat ${T.title}`}
      canCreate={can.create}
      moreActions={
        typed && can.create ? (
          <Link className="btn" href={`${T.base}/new?type=proforma`}>
            <Icon name="plus" size={15} /> Buat Proforma Invoice
          </Link>
        ) : undefined
      }
      columns={typed ? [{ key: "type", label: "Jenis", width: 130 }] : undefined}
      facets={typed ? [{ key: "type", label: "Jenis", options: TYPES.map((t) => ({ value: t, label: AR_ADVANCE_TYPE_TEXT[t] })) }] : undefined}
      searchHint={`Cari nomor, ${T.source} atau customer…`}
      statuses={typed ? STATUSES : STATUSES.filter((s) => s !== "Closed")}
      statusText={ADVANCE_STATUS_TEXT}
      statusBadge={ADVANCE_STATUS_BADGE}
      partnerLabel="Customer"
      sourceLabel={T.source}
      valueLabel="Nilai"
      payment
      empty={T.empty}
      rows={rows.map((r) => {
        const state = payStateOf(r.total, paid[r.id] ?? 0);
        const issued = r.status === "Issued";
        return {
          id: r.id,
          no: r.advanceNo,
          status: r.status,
          date: r.advanceDate,
          due: r.dueDate,
          overdue: issued && r.dueDate < today && state !== "Lunas",
          partner: { label: r.customerLabel, name: r.customerName },
          source: { no: r.orderNo, href: `${T.sourceBase}/${r.orderId}` },
          ...(typed && r.advanceType
            ? { cells: { type: AR_ADVANCE_TYPE_TEXT[r.advanceType] }, facets: { type: r.advanceType } }
            : {}),
          value: <Amount value={r.total} currency={r.currency} />,
          pay: issued
            ? { state, text: state, tone: PAY_TAG[state], note: paid[r.id] && state !== "Lunas" ? `dibayar ${formatMoney(paid[r.id], r.currency)}` : undefined }
            : null,
          editable: can.edit && advanceIsEditable(r.status),
          steps: rowSteps(availableAdvanceActions(r.status, can), ADVANCE_TRANSITIONS_OF[variant]),
        };
      })}
    />
  );
}
