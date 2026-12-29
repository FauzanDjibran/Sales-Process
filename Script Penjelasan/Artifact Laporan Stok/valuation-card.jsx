// The one screen that changes: Kartu Nilai Persediaan as blocks per item. Written to move into
// src/components/report/stock-reports.tsx as it is, reading its entries through a Server Action.
import { useEffect, useState } from "react";
import Link from "next/link";
import { LazyRows, useLazyEntries } from "@/components/report/lazy-entries";
import { PeriodRow, INVALID_RANGE_HINT, invalidRange } from "@/components/report/period-row";
import { BlockHead, CountLine, ReportEmpty } from "@/components/report/report-blocks";
import { useReportRun } from "@/components/report/report-run";
import { ReportSummary } from "@/components/report/report-summary";
import { Figure, expandOf, flip, qty, round6 } from "@/components/report/stock-card-reports";
import { Amount } from "@/components/ui/amount";
import { DateInput } from "@/components/ui/date-input";
import { MultiSelect } from "@/components/ui/multi-select";
import { documentHref } from "@/lib/erp/document-links";
import { reportHref } from "@/lib/erp/reports";
import { formatDate, formatPrice, formatReport } from "@/lib/format";
import { useRouter } from "next/navigation";
import { valueEntries } from "./data.js";

const money = (n) => formatReport(n, "IDR");
const Money = ({ n }) => <Amount value={n} nil="dash" ledger />;
const Average = ({ q, v }) => (q && v ? <span className="mny" title={formatPrice(Math.round((v / q) * 1e6) / 1e6)}>{formatPrice(Math.round((v / q) * 100) / 100)}</span> : <span className="dash">—</span>);

/** The filter of both valuation reports: items as chips, then a period or one date. */
export function ValuationParams({ slug, items, itemIds, asOf, range }) {
  const router = useRouter();
  const [ids, setIds] = useState(itemIds);
  const [day, setDay] = useState(asOf);
  const [start, setStart] = useState(range.from);
  const [end, setEnd] = useState(range.to);
  const period = slug === "stock-valuation-ledger";
  const blocked = period && invalidRange(start, end);
  useReportRun(() => router.push(reportHref(slug, { items: ids.join(","), ...(period ? { from: start, to: end } : { asOf: day }) })), { blocked, hint: INVALID_RANGE_HINT, pending: false });
  return (
    <>
      <div className="rrow">
        <span className="rl">Barang</span>
        <div className="rf wide">
          <MultiSelect value={ids} options={items} placeholder="Tambah Barang…" emptyPlaceholder="Semua barang" removeTitle="Keluarkan dari laporan" onChange={setIds} />
        </div>
      </div>
      {period ? (
        <PeriodRow start={start} end={end} onStart={setStart} onEnd={setEnd} />
      ) : (
        <div className="rrow">
          <span className="rl">Per Tanggal</span>
          <div className="rf date">
            <DateInput value={day} onChange={setDay} ariaLabel="Per tanggal" />
          </div>
        </div>
      )}
    </>
  );
}

export function ValuationCardsBody({ cards, range, gl }) {
  const [open, setOpen] = useState(() => new Set(cards.length === 1 ? [cards[0].item.id] : []));
  const lazy = useLazyEntries(async (id) => ({ ok: true, entries: valueEntries(id, range.from, range.to), next: null }));
  const show = (next) => {
    setOpen(next);
    for (const c of cards) if (next.has(c.item.id) && c.entryCount > 0 && !lazy.get(c.item.id)) void lazy.more(c.item.id);
  };
  useEffect(() => {
    if (cards.length === 1 && cards[0].entryCount > 0) void lazy.more(cards[0].item.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  if (!cards.length) return <ReportEmpty icon="layers" title="Tidak ada nilai persediaan" body="Tidak ada saldo maupun mutasi untuk filter dan rentang tanggal ini." />;
  const total = (k) => cards.reduce((s, c) => s + c[k], 0);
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
              ...(gl === null ? [] : [{ label: "Buku Besar", value: money(gl) }, { label: "Selisih", value: money(closing - gl), zero: closing === gl, negative: closing !== gl }]),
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

function CardTable({ c, have, onMore }) {
  const rows = [];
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
          return (
            <tr key={e.id} style={{ cursor: "default" }}>
              <td>
                <span className="mono mut" style={{ fontSize: "11.5px" }}>{formatDate(e.date)}</span>
                <span className="rsub">{e.ledgerNo}·{e.lineNo}</span>
              </td>
              <td>
                <Link className="lab" href={href} title={`Buka ${e.source.docName}`}>{e.source.no}</Link>
                <span className="rsub">{e.source.docName}</span>
              </td>
              <td className="num"><Figure n={e.qtyChange} /></td>
              <td className="num"><Average q={Math.abs(e.qtyChange)} v={Math.abs(e.valueChange)} /></td>
              <td className="num"><Money n={Math.max(e.valueChange, 0)} /></td>
              <td className="num"><Money n={Math.max(-e.valueChange, 0)} /></td>
              <td className="num"><Figure n={e.q} /></td>
              <td className="num"><Money n={e.v} /></td>
              <td className="num"><Average q={e.q} v={e.v} /></td>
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
