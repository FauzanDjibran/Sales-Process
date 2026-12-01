"use client";

import { Amount } from "@/components/ui/amount";
import { DocumentRegister, rowSteps } from "@/components/ui/document-register";
import type { StockRevaluationListRow } from "@/lib/erp/stock-revaluation";
import {
  STOCK_REVALUATION_STATUS_BADGE,
  STOCK_REVALUATION_STATUS_TEXT,
  STOCK_REVALUATION_TRANSITIONS,
  availableStockRevaluationActions,
  stockRevaluationIsEditable,
  type StockRevaluationAbilities,
  type StockRevaluationStatus,
} from "@/lib/erp/stock-revaluation-workflow";

const STATUSES: StockRevaluationStatus[] = ["Draft", "Posted", "Cancelled"];

/** The Stock Revaluation register (P356): each value correction and its net. */
export function StockRevaluationList({ rows, can }: { rows: StockRevaluationListRow[]; can: StockRevaluationAbilities }) {
  return (
    <DocumentRegister
      module="Persediaan"
      icon="scale"
      title="Stock Revaluation"
      sub="Nilai persediaan yang dinaikkan atau diturunkan tanpa kuantitas."
      base="/inventory/stock-revaluation"
      newLabel="Buat Stock Revaluation"
      canCreate={can.create}
      searchHint="Cari nomor atau alasan…"
      statuses={STATUSES}
      statusText={STOCK_REVALUATION_STATUS_TEXT}
      statusBadge={STOCK_REVALUATION_STATUS_BADGE}
      columns={[
        { key: "note", label: "Alasan" },
        { key: "lines", label: "Baris", width: 54, num: true },
      ]}
      valueLabel="Penyesuaian"
      empty="Pilih barang dan isi berapa nilainya naik atau turun."
      rows={rows.map((r) => ({
        id: r.id,
        no: r.no,
        status: r.status,
        date: r.date,
        cells: { note: r.note, lines: r.lines },
        value: <Amount value={r.net} ledger />,
        search: r.note,
        editable: can.edit && stockRevaluationIsEditable(r.status),
        steps: rowSteps(availableStockRevaluationActions(r.status, can), STOCK_REVALUATION_TRANSITIONS),
      }))}
    />
  );
}
