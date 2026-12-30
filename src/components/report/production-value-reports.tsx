"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { loadPartaiEntries, loadProductionValueEntries } from "@/app/actions/book-entries";
import { Icon } from "@/components/icon";
import { LazyRows, useLazyEntries, type Loaded } from "@/components/report/lazy-entries";
import { Place, Source, type ProductionGroupBy } from "@/components/report/production-card-reports";
import { BlockHead, CountLine, ReportEmpty } from "@/components/report/report-blocks";
import { ReportSummary } from "@/components/report/report-summary";
import { expandOf, flip, qty, round6 } from "@/components/report/stock-card-reports";
import { Amount } from "@/components/ui/amount";
import type { PeriodRange } from "@/lib/erp/period";
import type { PartaiCard, PartaiEntry, ProductionValueCard, ProductionValueEntry, WipValueRow } from "@/lib/erp/production-value-report";
import { ENTRY_PAGE_SIZE, type BookCursor } from "@/lib/erp/register-query";
import { reportHref } from "@/lib/erp/reports";
import { formatDate, formatPrice, formatReport } from "@/lib/format";

/**
 * Production's value reports, for finance (P436). A movement is two columns,
 * Nilai Masuk and Nilai Keluar, never a sign: the value is the figure and the
 * quantity stands small under it, in Saldo as well.
 */

const money = (n: number) => formatReport(n, "IDR");
const sumOf = <T,>(rows: T[], f: (r: T) => number) => round6(rows.reduce((s, r) => s + f(r), 0));

/** A value over its quantity, in whole rupiah with the full figure under the pointer. */
const PerUnit = ({ v, q }: { v: number; q: number }) =>
  q && v ? (
    <span className="mny" title={formatPrice(round6(v / q))}>
      {formatPrice(Math.round(v / q))}
    </span>
  ) : (
    <span className="dash">—</span>
  );

/** The one figure cell: a value with its quantity small under it, empty on the side a row does not touch. */
function ValueQty({ v, q, u, always }: { v: number; q: number; u: string; always?: boolean }) {
  if (!v && !q && !always) return null;
  return (
    <>
      <Amount value={v} nil="dash" ledger />
      {q ? <span className="vqty">{`${qty(q)} ${u}`}</span> : null}
    </>
  );
}

const lotHref = (nos: string[]) => reportHref("production-value-card", { lots: nos.join(",") });
const Partai = ({ p }: { p: { id: number; no: string } | null }) =>
  p ? (
    <Link className="mono" href={reportHref("partai-card", { partai: p.id })} title="Buka Kartu Partai">
      {p.no}
    </Link>
  ) : (
    <span className="dash">—</span>
  );
const Day = ({ d }: { d: string }) => (
  <td className="mono mut" style={{ fontSize: "11.5px" }}>
    {formatDate(d)}
  </td>
);

/** Which blocks are open, their rows read as they open; a single one opens with the page. */
function useOpenBlocks<T>(cards: { id: number }[], load: (id: number) => ReturnType<Parameters<typeof useLazyEntries<T, BookCursor, number>>[0]>) {
  const [open, setOpen] = useState<Set<number>>(() => new Set(cards.length === 1 ? [cards[0].id] : []));
  const lazy = useLazyEntries<T, BookCursor, number>(load);
  const show = (next: Set<number>) => {
    setOpen(next);
    for (const c of cards) if (next.has(c.id) && !lazy.get(c.id)) void lazy.more(c.id);
  };
  useEffect(() => {
    if (cards.length === 1) void lazy.more(cards[0].id);
    // Once per run: the page remounts this on a new run through its key.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return { open, toggle: (id: number) => show(flip(open, id)), expand: expandOf(cards.map((c) => c.id), open, show), lazy };
}

// ------------------------------------------------------------ Kartu Partai

export function PartaiCardBody({ cards, range }: { cards: PartaiCard[]; range: PeriodRange }) {
  const { open, toggle, expand, lazy } = useOpenBlocks<PartaiEntry>(cards, (id) => loadPartaiEntries(id, range.to));
  if (!cards.length) return <ReportEmpty icon="layers" title="Tidak ada partai" body="Tidak ada partai yang bergerak menurut filter dan rentang tanggal ini." />;
  return (
    <>
      <CountLine count={cards.length} noun="partai" when={`${formatDate(range.from)} – ${formatDate(range.to)}`} expand={expand} />
      {cards.map((c) => (
        <div className="cblock" key={c.id}>
          <BlockHead label={c.no} open={open.has(c.id)} onToggle={() => toggle(c.id)} meta={`${c.kind} · ${c.running ? "Berjalan" : "Selesai"}`}>
            <ReportSummary
              // One question: what does this partai cost now. How it got there is the ledger below.
              figures={[
                { label: "Qty", value: qty(c.qty) },
                { label: "Nilai", value: money(c.value) },
                { label: `HPP / ${c.uomLabel}`, value: c.qty ? formatPrice(Math.round(c.value / c.qty)) : "—", key: true },
              ]}
            />
          </BlockHead>
          {open.has(c.id) && (
            <div className="tw">
              <PartaiTable c={c} have={lazy.get(c.id)} onMore={() => void lazy.more(c.id)} />
            </div>
          )}
        </div>
      ))}
    </>
  );
}

function PartaiTable({ c, have, onMore }: { c: PartaiCard; have: Loaded<PartaiEntry, BookCursor> | null; onMore: () => void }) {
  return (
    <table className="grid" style={{ minWidth: 930 }}>
      <thead>
        <tr>
          <th style={{ width: 84 }}>Tanggal</th>
          <th>Dokumen</th>
          <th style={{ width: 160 }}>No. Job / No. Stok</th>
          <th className="num" style={{ width: 124 }}>Nilai Masuk</th>
          <th className="num" style={{ width: 124 }}>Nilai Keluar</th>
          <th className="num" style={{ width: 128 }}>Saldo Nilai</th>
          <th className="num" style={{ width: 98 }}>{`HPP / ${c.uomLabel}`}</th>
        </tr>
      </thead>
      <tbody>
        {(have?.entries ?? []).map((r) => (
          <tr key={r.id} style={{ cursor: "default" }}>
            <Day d={r.date} />
            <td>
              <Source s={r.source} />
              <span className="rsub">{`${r.unitLabel} · ${r.text}`}</span>
            </td>
            <td>
              {r.jobs.map((j) => (
                <span className="lab" style={{ display: "block" }} key={j}>
                  {j}
                </span>
              ))}
              <Link className="rsub" href={lotHref(r.lots)} title="Buka Kartu Nilai No. Stok ini">
                {r.lots.length === 1 ? r.lots[0] : `${r.lots.length} No. Stok`}
              </Link>
            </td>
            <td className="num"><ValueQty v={Math.max(r.value, 0)} q={Math.max(r.qty, 0)} u={c.uomLabel} /></td>
            <td className="num"><ValueQty v={Math.max(-r.value, 0)} q={Math.max(-r.qty, 0)} u={c.uomLabel} /></td>
            <td className="num"><ValueQty v={r.valueAfter} q={r.qtyAfter} u={c.uomLabel} always /></td>
            <td className="num"><b><PerUnit v={r.valueAfter} q={r.qtyAfter} /></b></td>
          </tr>
        ))}
        <LazyRows colSpan={7} total={1} have={have} onMore={onMore} />
      </tbody>
      <tfoot>
        <tr className="totrow">
          <td colSpan={5}>{c.running ? "HPP sekarang" : "HPP hasil"}: nilai ÷ qty</td>
          <td className="num"><b><ValueQty v={c.value} q={c.qty} u={c.uomLabel} always /></b></td>
          <td className="num"><b><PerUnit v={c.value} q={c.qty} /></b></td>
        </tr>
      </tfoot>
    </table>
  );
}

// ---------------------------------------------------- Kartu Nilai Produksi

export function ProductionValueCardBody({ cards, truncated, range }: { cards: ProductionValueCard[]; truncated: boolean; range: PeriodRange }) {
  const { open, toggle, expand, lazy } = useOpenBlocks<ProductionValueEntry>(cards, (id) => loadProductionValueEntries(id, range.from, range.to));
  if (!cards.length) return <ReportEmpty icon="layers" title="Tidak ada No. Stok" body="Tidak ada nilai maupun mutasi untuk filter dan rentang tanggal ini." />;
  const byItem = new Map<number, ProductionValueCard[]>();
  for (const c of cards) byItem.set(c.item.id, [...(byItem.get(c.item.id) ?? []), c]);
  return (
    <>
      <CountLine count={cards.length} noun="No. Stok" when={`${formatDate(range.from)} – ${formatDate(range.to)}`} expand={expand} />
      {truncated && (
        <div className="nbox warn slim">
          <span className="ni">
            <Icon name="warn" size={14} />
          </span>
          <div>
            <b>Hanya {cards.length} No. Stok pertama yang ditampilkan.</b> Persempit dengan Barang atau No. Stok.
          </div>
        </div>
      )}
      {[...byItem.values()].map((of) => (
        <section key={of[0].item.id}>
          <div className="rgrp">
            <b>{of[0].item.label}</b> {of[0].item.name} <span>{of.length} No. Stok</span>
          </div>
          {of.map((c) => (
            <div className="cblock" key={c.id}>
              <BlockHead label={c.no} open={open.has(c.id)} onToggle={() => toggle(c.id)} meta={`${c.entryCount} mutasi`}>
                <ReportSummary
                  figures={[
                    { label: "Nilai Awal", value: money(c.openingValue), zero: !c.openingValue },
                    { label: "Nilai Masuk", value: money(c.valueIn), zero: !c.valueIn },
                    { label: "Nilai Keluar", value: money(c.valueOut), zero: !c.valueOut },
                    { label: "Nilai Akhir", value: money(c.closingValue), key: true, zero: !c.closingValue },
                  ]}
                />
              </BlockHead>
              {open.has(c.id) && (
                <div className="tw">
                  <LotTable c={c} have={lazy.get(c.id)} onMore={() => void lazy.more(c.id)} />
                </div>
              )}
            </div>
          ))}
        </section>
      ))}
    </>
  );
}

function LotTable({ c, have, onMore }: { c: ProductionValueCard; have: Loaded<ProductionValueEntry, BookCursor> | null; onMore: () => void }) {
  const u = c.item.uomLabel;
  const entries = have?.entries ?? [];
  // The balance after each row, carried from the opening.
  const after = entries.reduce<{ q: number; v: number }[]>((list, e) => {
    const last = list[list.length - 1] ?? { q: c.openingQty, v: c.openingValue };
    return [...list, { q: round6(last.q + e.qty), v: round6(last.v + e.value) }];
  }, []);
  return (
    <table className="grid" style={{ minWidth: 860 }}>
      <thead>
        <tr>
          <th style={{ width: 84 }}>Tanggal</th>
          <th>Dokumen</th>
          <th style={{ width: 130 }}>Unit</th>
          <th style={{ width: 170 }}>Partai / No. Job</th>
          <th className="num" style={{ width: 124 }}>Nilai Masuk</th>
          <th className="num" style={{ width: 124 }}>Nilai Keluar</th>
          <th className="num" style={{ width: 128 }}>Saldo Nilai</th>
        </tr>
      </thead>
      <tbody>
        {entries.map((e, i) => (
          <tr key={e.id} style={{ cursor: "default" }}>
            <Day d={e.date} />
            <td>
              <Source s={e.source} />
              <span className="rsub">{e.text}</span>
            </td>
            <td>
              <span className="lab">{e.unit.label}</span> <span className="nm">{e.unit.name}</span>
            </td>
            <td>
              <Partai p={e.partai} />
              {e.jobNo && <span className="rsub">{e.jobNo}</span>}
            </td>
            <td className="num"><ValueQty v={Math.max(e.value, 0)} q={Math.max(e.qty, 0)} u={u} /></td>
            <td className="num"><ValueQty v={Math.max(-e.value, 0)} q={Math.max(-e.qty, 0)} u={u} /></td>
            <td className="num"><ValueQty v={after[i].v} q={after[i].q} u={u} always /></td>
          </tr>
        ))}
        <LazyRows colSpan={7} total={c.entryCount} have={have} onMore={onMore} />
        {c.entryCount === 0 && (
          <tr>
            <td colSpan={7} className="mut" style={{ textAlign: "center" }}>
              Tidak ada mutasi pada rentang tanggal ini. Saldo akhir sama dengan saldo awal.
            </td>
          </tr>
        )}
      </tbody>
    </table>
  );
}

// ---------------------------------------------------- Saldo Nilai Produksi

/** Where the value is: per Unit what it still holds, per item what production still holds of it. */
export function WipValueBody({ rows, groupBy, asOf }: { rows: WipValueRow[]; groupBy: ProductionGroupBy; asOf: string }) {
  const isUnit = groupBy === "unit";
  const groups = new Map<number, { id: number; label: string; name: string; rows: WipValueRow[] }>();
  for (const r of rows) {
    const s = isUnit ? r.unit : r.item;
    const g = groups.get(s.id) ?? { id: s.id, label: s.label, name: s.name, rows: [] };
    g.rows.push(r);
    groups.set(s.id, g);
  }
  const list = isUnit ? [...groups.values()] : [...groups.values()].sort((a, b) => a.label.localeCompare(b.label));
  const [open, setOpen] = useState<Set<number>>(() => new Set(list.length === 1 ? [list[0].id] : []));
  const [shown, setShown] = useState<Record<number, number>>({});
  if (!rows.length) {
    return <ReportEmpty icon="layers" title="Tidak ada nilai di produksi" body={`Pada ${formatDate(asOf)} tidak ada barang bernilai di produksi menurut filter ini.`} />;
  }
  const lots = (of: WipValueRow[]) => new Set(of.map((r) => r.lotNo)).size;
  // A column no row fills is left out.
  const marked = rows.some((r) => r.qcReturn || r.auxiliary);
  const lead = marked ? 5 : 4;
  return (
    <>
      <div className="cblock">
        <div className="cbh">
          <b>Total Nilai WIP</b>
          <span className="cbn">{lots(rows)} No. Stok</span>
          <ReportSummary figures={[{ label: "Nilai WIP", value: money(sumOf(rows, (r) => r.value)), key: true }]} />
        </div>
      </div>
      <CountLine count={list.length} noun={isUnit ? "unit" : "barang"} when={`per ${formatDate(asOf)}`} expand={expandOf(list.map((g) => g.id), open, setOpen)} />
      {list.map((g) => {
        const limit = shown[g.id] ?? ENTRY_PAGE_SIZE;
        return (
          <div className="cblock" key={g.id}>
            <BlockHead label={g.label} open={open.has(g.id)} onToggle={() => setOpen(flip(open, g.id))} meta={`${g.name} · ${lots(g.rows)} No. Stok`}>
              <ReportSummary figures={[{ label: "Nilai WIP", value: money(sumOf(g.rows, (r) => r.value)), key: true }]} />
            </BlockHead>
            {open.has(g.id) && (
              <div className="tw">
                <table className="grid" style={{ minWidth: 930 }}>
                  <thead>
                    <tr>
                      <th>{isUnit ? "Barang" : "No. Stok"}</th>
                      <th style={{ width: 132 }}>Lokasi</th>
                      <th style={{ width: 160 }}>Partai</th>
                      <th style={{ width: 156 }}>No. Job</th>
                      {marked && <th style={{ width: 110 }}>Tanda</th>}
                      <th className="num" style={{ width: 118 }}>Nilai</th>
                      <th className="num" style={{ width: 104 }}>Per Satuan</th>
                    </tr>
                  </thead>
                  <tbody>
                    {g.rows.slice(0, limit).map((r) => (
                      <tr key={r.bucketId} style={{ cursor: "default" }}>
                        <td>
                          {isUnit && (
                            <>
                              <span className="lab">{r.item.label}</span> <span className="nm">{r.item.name}</span>
                            </>
                          )}
                          <Link className={isUnit ? "rsub" : "lab"} href={lotHref([r.lotNo])} title="Buka Kartu Nilai No. Stok ini">
                            {r.lotNo}
                          </Link>
                        </td>
                        <td><Place unit={r.unit.label} stage={r.stage} process={r.process} /></td>
                        <td><Partai p={r.partai} /></td>
                        <td>{r.jobNo ? <span className="mono">{r.jobNo}</span> : <span className="dash">—</span>}</td>
                        {marked && <td>{r.qcReturn ? <span className="bdg s-warn">Balik QC</span> : r.auxiliary ? <span className="bdg s-mute">Bahan Penolong</span> : null}</td>}
                        <td className="num"><ValueQty v={r.value} q={r.qty} u={r.item.uomLabel} /></td>
                        <td className="num"><PerUnit v={r.value} q={r.qty} /></td>
                      </tr>
                    ))}
                    {g.rows.length > limit && (
                      <tr>
                        <td colSpan={lead + 2} style={{ textAlign: "center" }}>
                          <button type="button" className="btn sm" onClick={() => setShown({ ...shown, [g.id]: limit + ENTRY_PAGE_SIZE })}>
                            Tampilkan {Math.min(ENTRY_PAGE_SIZE, g.rows.length - limit)} baris berikutnya ({g.rows.length - limit} tersisa)
                          </button>
                        </td>
                      </tr>
                    )}
                  </tbody>
                  <tfoot>
                    {[...new Set(g.rows.map((r) => r.item.uomLabel))].map((u) => {
                      const of = g.rows.filter((r) => r.item.uomLabel === u);
                      const v = sumOf(of, (r) => r.value);
                      const q = sumOf(of, (r) => r.qty);
                      return (
                        <tr className="totrow" key={u}>
                          <td colSpan={lead}>Jumlah {u}</td>
                          <td className="num"><b><ValueQty v={v} q={q} u={u} /></b></td>
                          <td className="num"><PerUnit v={v} q={q} /></td>
                        </tr>
                      );
                    })}
                  </tfoot>
                </table>
              </div>
            )}
          </div>
        );
      })}
    </>
  );
}
