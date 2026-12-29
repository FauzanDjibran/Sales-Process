"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { loadValuationEntries } from "@/app/actions/book-entries";
import { LazyRows, useLazyEntries, type Loaded } from "@/components/report/lazy-entries";
import { BlockHead, CountLine, ReportEmpty } from "@/components/report/report-blocks";
import { ReportSummary } from "@/components/report/report-summary";
import { Figure, expandOf, flip, qty, round6 } from "@/components/report/stock-card-reports";
import { Average, type InventoryGl } from "@/components/report/stock-reports";
import { Amount } from "@/components/ui/amount";
import { documentHref } from "@/lib/erp/document-links";
import type { PeriodRange } from "@/lib/erp/period";
import type { BookCursor } from "@/lib/erp/register-query";
import type { ValuationCard, ValuationLedgerEntry } from "@/lib/erp/stock-report";
import { formatDate, formatReport } from "@/lib/format";

/**
 * Kartu Nilai Persediaan (P434): a block per item, its pool being one over every
 * warehouse, under a total struck against the General Ledger. A block's head
 * states where the pool opened and closed; the rows are only its movements.
 */

const money = (n: number) => formatReport(n, "IDR");
const Money = ({ n }: { n: number }) => <Amount value={n} nil="dash" ledger />;
const PerUnit = ({ q, v }: { q: number; v: number }) => (q && v ? <Average value={round6(v / q)} /> : <span className="dash">—</span>);

export function ValuationLedgerBody({ cards, range, gl }: { cards: ValuationCard[]; range: PeriodRange; gl: InventoryGl }) {
  const [open, setOpen] = useState<Set<number>>(() => new Set(cards.length === 1 ? [cards[0].item.id] : []));
  const lazy = useLazyEntries<ValuationLedgerEntry, BookCursor, number>((id, cursor) => loadValuationEntries(id, range.from, range.to, cursor));
  /** Opens these blocks, reading the first page of any not read yet. */
  const show = (next: Set<number>) => {
    setOpen(next);
    for (const c of cards) if (next.has(c.item.id) && c.entryCount > 0 && !lazy.get(c.item.id)) void lazy.more(c.item.id);
  };
  useEffect(() => {
    // One block has nothing to scan past: its movements open with the page.
    if (cards.length === 1 && cards[0].entryCount > 0) void lazy.more(cards[0].item.id);
    // Once per run: the page remounts this on a new run through its key.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  if (!cards.length) return <ReportEmpty icon="layers" title="Tidak ada nilai persediaan" body="Tidak ada saldo maupun mutasi untuk filter dan rentang tanggal ini." />;
  const total = (k: "openingValue" | "valueIn" | "valueOut" | "closingValue") => cards.reduce((s, c) => s + c[k], 0);
  const closing = total("closingValue");
  return (
    <>
      <div className="cblock">
        <div className="cbh">
          <b>Total Nilai Persediaan</b>
          <span className="cbn">{cards.length} barang</span>
          <ReportSummary
            figures={[
              { label: "Nilai Awal", value: money(total("openingValue")), zero: !total("openingValue") },
              { label: "Masuk", value: money(total("valueIn")), zero: !total("valueIn") },
              { label: "Keluar", value: money(total("valueOut")), zero: !total("valueOut") },
              { label: "Nilai Akhir", value: money(closing), key: true },
              ...(gl.ok ? [{ label: "Buku Besar", value: money(gl.balance) }, { label: "Selisih", value: money(closing - gl.balance), zero: closing === gl.balance, negative: closing !== gl.balance }] : []),
            ]}
          />
        </div>
      </div>
      <CountLine count={cards.length} noun="barang" when={`${formatDate(range.from)} – ${formatDate(range.to)}`} expand={expandOf(cards.map((c) => c.item.id), open, show)} />
      {cards.map((c) => (
        <div className="cblock" key={c.item.id}>
          <BlockHead label={c.item.label} open={open.has(c.item.id)} onToggle={() => show(flip(open, c.item.id))} meta={`${c.item.name} · ${c.entryCount} mutasi · ${c.item.uomLabel}`}>
            <ReportSummary
              figures={[
                { label: "Qty Awal", value: qty(c.openingQty), zero: !c.openingQty },
                { label: "Qty Akhir", value: qty(c.closingQty), zero: !c.closingQty },
                { label: "Nilai Awal", value: money(c.openingValue), zero: !c.openingValue },
                { label: "Masuk", value: money(c.valueIn), zero: !c.valueIn },
                { label: "Keluar", value: money(c.valueOut), zero: !c.valueOut },
                { label: "Nilai Akhir", value: money(c.closingValue), key: true },
              ]}
            />
          </BlockHead>
          {open.has(c.item.id) && (
            <div className="tw">
              <CardTable c={c} have={lazy.get(c.item.id)} onMore={() => void lazy.more(c.item.id)} />
            </div>
          )}
        </div>
      ))}
    </>
  );
}

function CardTable({ c, have, onMore }: { c: ValuationCard; have: Loaded<ValuationLedgerEntry, BookCursor> | null; onMore: () => void }) {
  // The pool after each movement, carried from the opening.
  const rows: (ValuationLedgerEntry & { q: number; v: number })[] = [];
  for (const e of have?.entries ?? []) {
    const last = rows.at(-1) ?? { q: c.openingQty, v: c.openingValue };
    rows.push({ ...e, q: round6(last.q + e.qtyChange), v: last.v + e.valueChange });
  }
  return (
    <table className="grid" style={{ minWidth: 940 }}>
      <thead>
        <tr>
          <th style={{ width: 118 }}>Tanggal</th>
          <th>Dokumen</th>
          <th className="num" style={{ width: 70 }}>Qty</th>
          <th className="num" style={{ width: 98 }}>Harga Satuan</th>
          <th className="num" style={{ width: 112 }}>Nilai Masuk</th>
          <th className="num" style={{ width: 112 }}>Nilai Keluar</th>
          <th className="num" style={{ width: 70 }}>Saldo Qty</th>
          <th className="num" style={{ width: 118 }}>Saldo Nilai</th>
          <th className="num" style={{ width: 98 }}>Rata-rata</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((e) => {
          const href = documentHref(e.source.table, e.source.id);
          const doc = `Buka ${e.source.docName}`;
          return (
            <tr key={e.id} style={{ cursor: "default" }}>
              <td>
                <span className="mono mut" style={{ fontSize: "11.5px" }}>{formatDate(e.date)}</span>
                <span className="rsub">{e.ledgerNo}·{e.lineNo}</span>
              </td>
              <td>
                {href ? <Link className="lab" href={href} title={doc}>{e.source.no}</Link> : <span className="lab">{e.source.no}</span>}
                <span className="rsub">{e.source.docName}</span>
              </td>
              <td className="num"><Figure n={e.qtyChange} /></td>
              <td className="num"><PerUnit q={Math.abs(e.qtyChange)} v={Math.abs(e.valueChange)} /></td>
              <td className="num"><Money n={Math.max(e.valueChange, 0)} /></td>
              <td className="num"><Money n={Math.max(-e.valueChange, 0)} /></td>
              <td className="num"><Figure n={e.q} /></td>
              <td className="num"><Money n={e.v} /></td>
              <td className="num"><PerUnit q={e.q} v={e.v} /></td>
            </tr>
          );
        })}
        <LazyRows colSpan={9} total={c.entryCount} have={have} onMore={onMore} />
        {c.entryCount === 0 && (
          <tr>
            <td colSpan={9} className="mut" style={{ textAlign: "center" }}>
              Tidak ada mutasi pada rentang tanggal ini. Saldo akhir sama dengan saldo awal.
            </td>
          </tr>
        )}
      </tbody>
    </table>
  );
}
