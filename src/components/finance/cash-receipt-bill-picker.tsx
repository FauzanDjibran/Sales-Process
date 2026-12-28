"use client";

import { useState } from "react";
import { Icon } from "@/components/icon";
import { Dialog } from "@/components/ui/dialog";
import { cashToClear, taxScale } from "@/lib/erp/sales-tax";
import type { OpenBill } from "@/lib/erp/cash-bank-tx";
import { SETTLED_DOC_TEXT, type SettledDocKind } from "@/lib/erp/cash-bank-purposes";
import { formatDate, formatMoney } from "@/lib/format";

/** A bill on the Penerimaan — an advance bill or an Invoice — and the part of it settled (P302). */
export type PickedLine = { key: string; kind: SettledDocKind; docId: number; settled: string };

/**
 * The partner's open bills — advance bills and Invoices together (P83), oldest
 * due first — to tick the ones being paid. What helps choose —
 * dates, totals, what earlier receipts paid — lives here, so the page holds
 * only the bills being settled. A bill already on the page keeps its figures;
 * a new one starts on what clears it (P243).
 */
export function BillPicker({
  bills,
  currency = "IDR",
  current,
  noun,
  partnerName,
  withhold,
  refund = false,
  onApply,
  onClose,
}: {
  bills: OpenBill[];
  /** The Kas & Bank's currency, which every bill shown is in (MC14). */
  currency?: string;
  current: PickedLine[];
  noun: string;
  partnerName: string;
  withhold: boolean;
  /** Money a supplier gives back, not bills paid (P431). */
  refund?: boolean;
  onApply: (lines: PickedLine[]) => void;
  onClose: () => void;
}) {
  const [on, setOn] = useState<Set<string>>(() => new Set(current.map((l) => l.key)));
  const allOn = bills.length > 0 && bills.every((b) => on.has(b.key));
  const toggle = (id: string, v: boolean) =>
    setOn((x) => {
      const next = new Set(x);
      if (v) next.add(id);
      else next.delete(id);
      return next;
    });

  const kept = (b: OpenBill) => current.find((l) => l.key === b.key);
  const clearOf = (b: OpenBill) => cashToClear(b, b.paid, withhold, taxScale(currency));
  const chosen = bills.filter((b) => on.has(b.key));
  const clearTotal = chosen.reduce((a, b) => a + clearOf(b), 0);

  const apply = () =>
    onApply(chosen.map((b) => kept(b) ?? { key: b.key, kind: b.kind, docId: b.id, settled: String(b.open) }));

  return (
    <Dialog
      open
      icon="wallet"
      title={`Pilih ${noun}`}
      subtitle={`${partnerName} · ${refund ? "saldo yang masih terbuka" : "uang muka diterbitkan dan invoice diposting yang belum lunas"}`}
      width={880}
      onClose={onClose}
      foot={
        <>
          <span className="fnote">
            {chosen.length
              ? `${chosen.length} dipilih · ${refund ? "bila dikembalikan semua diterima" : "lunas bila diterima"} ${formatMoney(clearTotal, currency)}`
              : refund ? "Centang yang dikembalikan supplier." : "Centang tagihan yang dibayar customer."}
          </span>
          <button className="btn" onClick={onClose}>
            Batal
          </button>
          <button className="btn primary" onClick={apply}>
            <Icon name="check" size={15} /> Terapkan
          </button>
        </>
      }
    >
      <div className="tw">
        <table className="grid ltab" style={{ minWidth: 760 }}>
          <thead>
            <tr>
              <th className="pick">
                <input
                  type="checkbox"
                  checked={allOn}
                  aria-label="Pilih semua"
                  onChange={(e) => setOn(new Set(e.target.checked ? bills.map((b) => b.key) : []))}
                />
              </th>
              <th>{noun}</th>
              <th style={{ width: 118 }}>Tanggal</th>
              <th className="num" style={{ width: 130 }}>
                Total
              </th>
              <th className="num" style={{ width: 120 }}>
                {refund ? "Dikembalikan" : "Sudah Dibayar"}
              </th>
              <th className="num" style={{ width: 130 }}>
                Sisa
              </th>
            </tr>
          </thead>
          <tbody>
            {bills.map((b) => {
              const v = on.has(b.key);
              return (
                <tr key={b.key} className={v ? "clk" : "clk unpicked"} onClick={() => toggle(b.key, !v)}>
                  <td className="pick">
                    <input
                      type="checkbox"
                      checked={v}
                      aria-label={`Pilih ${b.no}`}
                      onClick={(e) => e.stopPropagation()}
                      onChange={(e) => toggle(b.key, e.target.checked)}
                    />
                  </td>
                  <td>
                    <span className="dstack">
                      <span className="d1">
                        <span className={`bdg ${b.kind === "fin_ar_invoice" ? "t-info" : "t-vio"}`}>{SETTLED_DOC_TEXT[b.kind]}</span>{" "}
                        <span className="mono">{b.no}</span>
                      </span>
                      <span className="d2">{b.orderNo}</span>
                    </span>
                  </td>
                  <td>
                    <span className="dstack">
                      <span>{formatDate(b.date)}</span>
                      {!refund && <span className="d2">jt {formatDate(b.dueDate)}</span>}
                    </span>
                  </td>
                  <td className="num">
                    <span className="mny">{formatMoney(b.total, currency)}</span>
                  </td>
                  <td className="num">
                    {b.paid ? <span className="mny">{formatMoney(b.paid, currency)}</span> : <span className="dash">—</span>}
                  </td>
                  <td className="num">
                    <span className="mny">{formatMoney(b.open, currency)}</span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </Dialog>
  );
}
