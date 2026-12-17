"use client";

import { Amount } from "@/components/ui/amount";
import { DocumentRegister, rowSteps } from "@/components/ui/document-register";
import { CashBalanceTile } from "@/components/finance/cash-balance-tile";
import type { CashBookSummary } from "@/lib/erp/cash-bank";
import type { MakloonCostPaymentListRow } from "@/lib/erp/makloon-cost-payment";
import type { MakloonIssueListRow } from "@/lib/erp/makloon-issue";
import type { MakloonReceiptListRow } from "@/lib/erp/makloon-receipt";
import {
  MAKLOON_DOC,
  MAKLOON_DOC_STATUS_BADGE,
  MAKLOON_DOC_STATUS_TEXT,
  availableMakloonDocActions,
  makloonDocIsEditable,
  type MakloonDocAbilities,
  type MakloonDocKind,
  type MakloonDocStatus,
} from "@/lib/erp/makloon-doc-workflow";

/** The three Makloon registers (Makloon-Plan.md steps 2–4), on the one DocumentRegister. */

const place = (label: string, name: string) => (
  <span className="idc">
    <span className="lab">{label}</span>
    <span className="nm">{name}</span>
  </span>
);

const common = (kind: MakloonDocKind, statuses: MakloonDocStatus[], can: MakloonDocAbilities) => ({
  module: "Makloon",
  base: MAKLOON_DOC[kind].base,
  canCreate: can.create,
  statuses,
  statusText: MAKLOON_DOC_STATUS_TEXT,
  statusBadge: MAKLOON_DOC_STATUS_BADGE,
});

const rowCommon = (kind: MakloonDocKind, r: { id: number; no: string; status: MakloonDocStatus; date: string }, can: MakloonDocAbilities) => ({
  id: r.id,
  no: r.no,
  status: r.status,
  date: r.date,
  editable: can.edit && makloonDocIsEditable(r.status),
  steps: rowSteps(availableMakloonDocActions(kind, r.status, can), MAKLOON_DOC[kind].transitions),
});

export function MakloonReceiptList({ rows, can }: { rows: MakloonReceiptListRow[]; can: MakloonDocAbilities }) {
  return (
    <DocumentRegister
      {...common("receipt", ["Draft", "Received", "Cancelled"], can)}
      icon="down"
      title="Penerimaan Barang Jadi"
      sub="Barang jadi masuk gudang dengan qty saja; nilainya dibentuk saat penutupan."
      newLabel="Buat Penerimaan Barang Jadi"
      searchHint="Cari nomor, barang atau No. Stok…"
      columns={[
        { key: "group", label: "Kelompok HPP", width: 150 },
        { key: "warehouse", label: "Gudang" },
        { key: "lines", label: "Baris", width: 54, num: true },
      ]}
      empty="Barang jadi diterima di sini setiap kali selesai dibuat."
      rows={rows.map((r) => ({
        ...rowCommon("receipt", r, can),
        cells: { group: r.groups.join(", ") || <span className="dash">—</span>, warehouse: place(r.warehouseLabel, r.warehouseName), lines: r.lines },
        search: [r.warehouseLabel, r.warehouseName, r.search].join(" "),
      }))}
    />
  );
}

export function MakloonIssueList({ rows, can }: { rows: MakloonIssueListRow[]; can: MakloonDocAbilities }) {
  const groups = [...new Map(rows.map((r) => [r.groupId, r.groupName])).entries()];
  return (
    <DocumentRegister
      {...common("issue", ["Draft", "Posted", "Cancelled"], can)}
      icon="send"
      title="Pemakaian Bahan"
      sub="Bahan keluar gudang dan langsung menjadi WIP kelompoknya."
      newLabel="Buat Pemakaian Bahan"
      searchHint="Cari nomor atau barang…"
      facets={[{ key: "group", label: "Kelompok", options: groups.map(([id, name]) => ({ value: String(id), label: name })) }]}
      columns={[
        { key: "group", label: "Kelompok HPP", width: 170 },
        { key: "warehouse", label: "Gudang" },
        { key: "lines", label: "Baris", width: 54, num: true },
      ]}
      valueLabel="Nilai"
      empty="Pemakaian dicatat saat bahan diambil dari gudang."
      rows={rows.map((r) => ({
        ...rowCommon("issue", r, can),
        cells: { group: place(r.groupLabel, r.groupName), warehouse: place(r.warehouseLabel, r.warehouseName), lines: r.lines },
        facets: { group: String(r.groupId) },
        value: r.status === "Posted" ? <Amount value={r.value} /> : null,
        search: [r.groupLabel, r.groupName, r.warehouseLabel, r.search].join(" "),
      }))}
    />
  );
}

export function MakloonCostPaymentList({ rows, can, cash }: { rows: MakloonCostPaymentListRow[]; can: MakloonDocAbilities; cash: CashBookSummary }) {
  return (
    <DocumentRegister
      {...common("cost-payment", ["Draft", "Posted", "Cancelled"], can)}
      icon="send"
      title="Pengeluaran Biaya"
      sub="Biaya produksi makloon yang dibayar langsung dari Kas & Bank."
      newLabel="Buat Pengeluaran Biaya"
      searchHint="Cari nomor, dibayar kepada atau referensi…"
      columns={[
        { key: "to", label: "Dibayar Kepada" },
        { key: "lines", label: "Biaya", width: 60, num: true },
        { key: "cash", label: "Kas & Bank", width: 160 },
      ]}
      valueLabel="Dana Keluar"
      empty="Catat biaya produksi makloon yang langsung dibayar."
      banner={
        <div className="kpis bud line">
          <CashBalanceTile cash={cash} />
        </div>
      }
      rows={rows.map((r) => ({
        ...rowCommon("cost-payment", r, can),
        cells: { to: r.payee ?? <span className="dash">—</span>, lines: r.lines, cash: place(r.cashBankLabel, r.cashBankName) },
        value: r.status !== "Cancelled" ? <Amount value={r.value} /> : null,
        search: [r.payee ?? "", r.reference ?? "", r.cashBankLabel].join(" "),
      }))}
    />
  );
}
