"use client";

import { Fragment, useEffect, useState } from "react";
import Link from "next/link";
import { loadStockCardEntries } from "@/app/actions/book-entries";
import { Icon } from "@/components/icon";
import { BlockHead, CountLine, ReportEmpty } from "@/components/report/report-blocks";
import { Drill } from "@/components/report/drill";
import { LazyRows, useLazyEntries } from "@/components/report/lazy-entries";
import { ReportSummary } from "@/components/report/report-summary";
import { documentHref } from "@/lib/erp/document-links";
import type { PeriodRange } from "@/lib/erp/period";
import type { BookCursor } from "@/lib/erp/register-query";
import { reportHref } from "@/lib/erp/reports";
import type {
  StockCard,
  StockGroupBy,
  StockItemRef,
  StockLedgerEntry,
  StockLotBalance,
  StockPosition,
  StockSourceRef,
  StockWarehouseRef,
} from "@/lib/erp/stock-report";
import { formatDate, formatQty } from "@/lib/format";

/**
 * Kartu Stok and Saldo Stok: a block per item (*where is this item?*) or per
 * warehouse (*what does this warehouse hold?*), and its rows — the places or the
 * items of Saldo Stok, the movements of Kartu Stok. Inside a warehouse the
 * movements, and the lots when shown, are gathered under their item (P434), so
 * different items never interleave and each balance runs on its own. Anything
 * else a row knows (location, lot, status) is a column.
 *
 * A warehouse totals nothing: its items are in different units, so the count of
 * items is its summary.
 */

export const qty = (n: number) => {
  const text = formatQty(Math.abs(n));
  return n === 0 ? "—" : n < 0 ? `(${text})` : text;
};
/** A quantity holds six decimals; adding them as numbers must not leave a tail. */
export const round6 = (n: number) => Math.round(n * 1e6) / 1e6;

type Subjects = { item: StockItemRef; warehouse: StockWarehouseRef };

type Group<T> = { id: number; label: string; name: string; cards: T[] };

/** What goes in first is read first: the subject a row names, opening its card. */
function Subject({ s }: { s: { label: string; name: string } }) {
  return (
    <>
      <span className="lab">{s.label}</span> <span className="nm">{s.name}</span>
    </>
  );
}

/** The groups in label order, each card once; the server already sorts cards by item, then warehouse. */
function groupCards<T extends Subjects>(cards: T[], by: StockGroupBy): Group<T>[] {
  const groups = new Map<number, Group<T>>();
  for (const c of cards) {
    const s = by === "item" ? c.item : c.warehouse;
    let g = groups.get(s.id);
    if (!g) groups.set(s.id, (g = { id: s.id, label: s.label, name: s.name, cards: [] }));
    g.cards.push(c);
  }
  const list = [...groups.values()];
  if (by === "warehouse") list.sort((a, b) => a.label.localeCompare(b.label));
  return list;
}

export function flip<K>(set: Set<K>, k: K) {
  const next = new Set(set);
  if (!next.delete(k)) next.add(k);
  return next;
}

/** Buka / Tutup Semua over a report's blocks, when there is more than one. */
export function expandOf<K>(keys: K[], open: Set<K>, show: (next: Set<K>) => void) {
  if (keys.length < 2) return undefined;
  return { onExpand: () => show(new Set(keys)), onCollapse: () => show(new Set()), allOpen: open.size === keys.length, allClosed: open.size === 0 };
}

const AVAILABLE = "Tersedia";
const Status = ({ name }: { name: string }) => (name === AVAILABLE ? <>{name}</> : <span className="bdg s-warn">{name}</span>);
const Expiry = ({ date }: { date: string | null }) => (date ? <span className="mono">{formatDate(date)}</span> : <span className="dash">—</span>);

/** The location's own label, `—` where the warehouse keeps none. */
function Location({ label, name }: { label: string | null; name: string | null }) {
  if (!label) return <span className="dash">—</span>;
  return (
    <>
      <span className="lab">{label}</span>
      {name && <span className="rsub">{name}</span>}
    </>
  );
}

function Source({ s }: { s: StockSourceRef }) {
  const href = documentHref(s.table, s.id);
  return href ? (
    <Link className="lab" href={href} title={`Buka ${s.docName}`}>
      {s.no}
    </Link>
  ) : (
    <span className="lab">{s.no}</span>
  );
}

export const Figure = ({ n }: { n: number }) => (n ? <span className="mny">{qty(n)}</span> : <span className="dash">—</span>);

const Empty = ({ body }: { body: string }) => <ReportEmpty icon="layers" title="Tidak ada stok" body={body} />;

// ----------------------------------------------------------- Saldo Stok

export function StockBalanceBody({ positions, groupBy, showLots, asOf }: { positions: StockPosition[]; groupBy: StockGroupBy; showLots: boolean; asOf: string }) {
  const groups = groupCards(positions, groupBy);
  const [open, setOpen] = useState<Set<number>>(() => new Set(groups.map((g) => g.id)));
  const byItem = showLots && groupBy === "warehouse";
  if (!positions.length) return <Empty body="Tidak ada barang dengan saldo pada tanggal dan filter ini." />;

  // A position opens its Kartu Stok over its month to date, so the reader sees how it came to be.
  const ledgerHref = (p: StockPosition) =>
    reportHref("stock-ledger", { items: p.item.id, warehouses: p.warehouse.id, group: groupBy, from: `${asOf.slice(0, 8)}01`, to: asOf });
  // One set of columns for every block, so they line up down the page.
  const unavailable = !showLots && positions.some((p) => p.lots.some((l) => l.statusName !== AVAILABLE));

  return (
    <>
      <CountLine
        count={groups.length}
        noun={groupBy === "item" ? "barang" : "gudang"}
        when={`per ${formatDate(asOf)}`}
        expand={expandOf(groups.map((g) => g.id), open, setOpen)}
      />
      {groups.map((g) => (
        <div className="cblock" key={g.id}>
          <BlockHead label={g.label} open={open.has(g.id)} onToggle={() => setOpen(flip(open, g.id))} meta={groupBy === "item" ? `${g.name} · ${g.cards[0].item.uomLabel}` : g.name}>
            <ReportSummary
              figures={[
                groupBy === "item"
                  ? { label: "Jumlah", value: qty(round6(g.cards.reduce((s, c) => s + c.qty, 0))), key: true }
                  : { label: "Barang", value: String(g.cards.length), key: true },
              ]}
            />
          </BlockHead>
          {open.has(g.id) && byItem && (
            <div className="tw">
              <LotsByItem positions={g.cards} />
            </div>
          )}
          {open.has(g.id) && !byItem && (
            <div className="tw">
              <table className="grid" style={{ minWidth: showLots ? 980 : 700, tableLayout: "fixed" }}>
                <thead>
                  <tr>
                    <th>{groupBy === "item" ? "Gudang" : "Barang"}</th>
                    <th style={{ width: 110 }}>Lokasi</th>
                    {showLots && (
                      <>
                        <th style={{ width: 210 }}>No. Stok</th>
                        <th style={{ width: 110 }}>Kadaluarsa</th>
                        <th style={{ width: 130 }}>Status</th>
                      </>
                    )}
                    {unavailable && <th className="num" style={{ width: 140 }}>Tidak Tersedia</th>}
                    <th className="num" style={{ width: 140 }}>Jumlah</th>
                    <th style={{ width: 90 }}>Satuan</th>
                  </tr>
                </thead>
                <tbody>
                  {g.cards.flatMap((p) =>
                    (showLots ? p.lots.map((l) => [l]) : byLocation(p.lots)).map((lots, i) => (
                      <tr key={`${p.item.id}:${p.warehouse.id}:${i}`} style={{ cursor: "default" }}>
                        <td>
                          <Drill href={ledgerHref(p)} title="Buka Kartu Stok barang ini di gudang ini">
                            <Subject s={groupBy === "item" ? p.warehouse : p.item} />
                          </Drill>
                        </td>
                        <td>
                          <Location label={lots[0].locationLabel} name={lots[0].locationName} />
                        </td>
                        {showLots && (
                          <>
                            <td><span className="lab">{lots[0].lotNo}</span></td>
                            <td><Expiry date={lots[0].expiry} /></td>
                            <td><Status name={lots[0].statusName} /></td>
                          </>
                        )}
                        {unavailable && <td className="num"><Figure n={sumQty(lots.filter((l) => l.statusName !== AVAILABLE))} /></td>}
                        <td className="num"><Figure n={sumQty(lots)} /></td>
                        <td><span className="lab">{p.item.uomLabel}</span></td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ))}
    </>
  );
}

/** A warehouse's lots under their items, each item with its total. */
function LotsByItem({ positions }: { positions: StockPosition[] }) {
  return (
    <table className="grid stm" style={{ minWidth: 760, tableLayout: "fixed" }}>
      <thead>
        <tr>
          <th>Barang / No. Stok</th>
          <th style={{ width: 130 }}>Lokasi</th>
          <th style={{ width: 110 }}>Kadaluarsa</th>
          <th style={{ width: 130 }}>Status</th>
          <th className="num" style={{ width: 140 }}>Jumlah</th>
          <th style={{ width: 90 }}>Satuan</th>
        </tr>
      </thead>
      <tbody>
        {positions.map((p) => (
          <Fragment key={p.item.id}>
            <tr className="st-cat st-step" style={{ cursor: "default" }}>
              <td className="stn" colSpan={4}>
                <div className="stc"><span className="lab">{p.item.label}</span><b>{p.item.name}</b></div>
              </td>
              <td className="num"><b><Figure n={p.qty} /></b></td>
              <td><span className="lab">{p.item.uomLabel}</span></td>
            </tr>
            {p.lots.map((l) => (
              <tr key={`${l.lotNo}|${l.locationLabel}|${l.statusName}`} style={{ cursor: "default" }}>
                <td className="stn d1"><span className="lab">{l.lotNo}</span></td>
                <td><Location label={l.locationLabel} name={l.locationName} /></td>
                <td><Expiry date={l.expiry} /></td>
                <td><Status name={l.statusName} /></td>
                <td className="num"><Figure n={l.qty} /></td>
                <td />
              </tr>
            ))}
          </Fragment>
        ))}
      </tbody>
    </table>
  );
}

const sumQty = (lots: StockLotBalance[]) => round6(lots.reduce((s, l) => s + l.qty, 0));

function byLocation(lots: StockLotBalance[]): StockLotBalance[][] {
  const at = new Map<string | null, StockLotBalance[]>();
  for (const l of lots) at.set(l.locationLabel, [...(at.get(l.locationLabel) ?? []), l]);
  return [...at.values()];
}

// ---------------------------------------------------------- Kartu Stok

/** Each entry with the balance after it, carried from the opening. */
function withBalance(entries: StockLedgerEntry[], opening: number) {
  const rows: (StockLedgerEntry & { balance: number })[] = [];
  for (const e of entries) rows.push({ ...e, balance: round6((rows.at(-1)?.balance ?? opening) + e.change) });
  return rows;
}

const cardKey = (c: StockCard) => `${c.item.id}:${c.warehouse.id}`;
const add = (cards: StockCard[], f: "opening" | "totalIn" | "totalOut" | "closing" | "entryCount") => round6(cards.reduce((s, c) => s + c[f], 0));

export function StockLedgerBody({
  cards,
  groupBy,
  range,
  warehouseIds,
  lotNos,
}: {
  cards: StockCard[];
  groupBy: StockGroupBy;
  range: PeriodRange;
  warehouseIds: number[];
  lotNos: string[];
}) {
  const isItem = groupBy === "item";
  const groups = groupCards(cards, groupBy);
  const [open, setOpen] = useState<Set<number>>(() => new Set(groups.length === 1 ? [groups[0].id] : []));
  const [openItems, setOpenItems] = useState<Set<string>>(() => new Set(!isItem && cards.length === 1 ? [cardKey(cards[0])] : []));
  // What is read together: an item over its warehouses (`item`), or one item in one warehouse (`item:warehouse`).
  const lazy = useLazyEntries<StockLedgerEntry, BookCursor, string>((key, cursor) => {
    const [item, warehouse] = key.split(":").map(Number);
    return loadStockCardEntries({ itemIds: [item], warehouseIds: warehouse ? [warehouse] : warehouseIds }, range.from, range.to, lotNos, cursor);
  });
  const load = (key: string, count: number) => {
    if (count > 0 && !lazy.get(key)) void lazy.more(key);
  };
  const showItems = (next: Set<string>) => {
    setOpenItems(next);
    for (const c of cards) if (next.has(cardKey(c))) load(cardKey(c), c.entryCount);
  };
  const show = (next: Set<number>) => {
    setOpen(next);
    if (isItem) for (const g of groups) if (next.has(g.id)) load(String(g.id), add(g.cards, "entryCount"));
  };
  // Buka / Tutup Semua reaches the items inside the warehouses too.
  // shortcut: one request per item that moved, answered in turn; read a warehouse at once when hundreds move in a period.
  const showAll = (next: Set<number>) => {
    show(next);
    if (!isItem) showItems(new Set(next.size ? cards.map(cardKey) : []));
  };
  useEffect(() => {
    // One block has nothing to scan past: its movements open with the page.
    if (isItem && groups.length === 1) load(String(groups[0].id), add(groups[0].cards, "entryCount"));
    if (!isItem && cards.length === 1) load(cardKey(cards[0]), cards[0].entryCount);
    // Once per run: the page remounts this on a new run through its key.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  if (!cards.length) return <Empty body="Tidak ada saldo maupun mutasi untuk filter dan rentang tanggal ini." />;

  return (
    <>
      <CountLine count={groups.length} noun={isItem ? "barang" : "gudang"} when={`${formatDate(range.from)} – ${formatDate(range.to)}`} expand={expandOf(groups.map((g) => g.id), open, showAll)} />
      {groups.map((g) => {
        const n = add(g.cards, "entryCount");
        const total = { opening: add(g.cards, "opening"), in: add(g.cards, "totalIn"), out: add(g.cards, "totalOut"), closing: add(g.cards, "closing") };
        const loaded = isItem ? [lazy.get(String(g.id))] : g.cards.map((c) => lazy.get(cardKey(c)));
        const seen = loaded.flatMap((l) => l?.entries ?? []);
        // A column no row fills is left out.
        const located = seen.some((e) => e.locationLabel), held = seen.some((e) => e.statusName !== AVAILABLE);
        const lead = 5 + [isItem, located, held].filter(Boolean).length;
        const entryRows = (id: string, opening: number, count: number, inset: boolean) => (
          <>
            {withBalance(lazy.get(id)?.entries ?? [], opening).map((e) => (
              <tr key={e.id} style={{ cursor: "default" }}>
                <td className={`mono mut${inset ? " stn d1" : ""}`} style={{ fontSize: "11.5px" }}>{formatDate(e.date)}</td>
                <td><Source s={e.source} /></td>
                <td className="mono mut" style={{ fontSize: "11.5px" }}>{e.ledgerNo}·{e.lineNo}</td>
                <td className="pri wrapok">{e.source.docName}</td>
                {isItem && <td><span className="lab">{e.warehouseLabel}</span></td>}
                {located && <td><Location label={e.locationLabel} name={e.locationName} /></td>}
                <td><span className="lab">{e.lotNo}</span></td>
                {held && <td><Status name={e.statusName} /></td>}
                <td className="num"><Figure n={Math.max(e.change, 0)} /></td>
                <td className="num"><Figure n={Math.max(-e.change, 0)} /></td>
                <td className="num"><Figure n={e.balance} /></td>
              </tr>
            ))}
            <LazyRows colSpan={lead + 3} total={count} have={lazy.get(id)} onMore={() => void lazy.more(id)} />
            {count === 0 && (
              <tr><td colSpan={lead + 3} className="mut" style={{ textAlign: "center" }}>Tidak ada mutasi pada rentang tanggal ini. Saldo akhir sama dengan saldo awal.</td></tr>
            )}
          </>
        );
        return (
          <div className="cblock" key={g.id}>
            <BlockHead label={g.label} open={open.has(g.id)} onToggle={() => show(flip(open, g.id))} meta={`${g.name} · ${n} mutasi${isItem ? ` · ${g.cards[0].item.uomLabel}` : ""}`}>
              <ReportSummary
                figures={
                  isItem
                    ? [
                        { label: "Saldo Awal", value: qty(total.opening), zero: !total.opening },
                        { label: "Masuk", value: qty(total.in), zero: !total.in },
                        { label: "Keluar", value: qty(total.out), zero: !total.out },
                        { label: "Saldo Akhir", value: qty(total.closing), key: true },
                      ]
                    : [{ label: "Barang", value: String(g.cards.length), key: true }]
                }
              />
            </BlockHead>
            {open.has(g.id) && (
              <div className="tw">
                <table className={`grid${isItem ? "" : " stm"}`} style={{ minWidth: 860 }}>
                  <thead>
                    <tr>
                      <th style={{ width: isItem ? 88 : 104 }}>Tanggal</th>
                      <th style={{ width: 150 }}>Dokumen</th>
                      <th style={{ width: 140 }}>No. Ledger</th>
                      <th>Keterangan</th>
                      {isItem && <th style={{ width: 100 }}>Gudang</th>}
                      {located && <th style={{ width: 84 }}>Lokasi</th>}
                      <th style={{ width: 150 }}>No. Stok</th>
                      {held && <th style={{ width: 100 }}>Status</th>}
                      <th className="num" style={{ width: 84 }}>Masuk</th>
                      <th className="num" style={{ width: 84 }}>Keluar</th>
                      <th className="num" style={{ width: 100 }}>Saldo</th>
                    </tr>
                  </thead>
                  <tbody>
                    {isItem ? (
                      entryRows(String(g.id), total.opening, n, false)
                    ) : (
                      g.cards.map((c) => {
                        const key = cardKey(c), isOpen = openItems.has(key);
                        const toggle = () => showItems(flip(openItems, key));
                        return (
                          <Fragment key={key}>
                            <tr className="st-cat st-step" onClick={toggle}>
                              <td className="stn" colSpan={lead}>
                                <div className="stc">
                                  <button type="button" className="tgl" aria-expanded={isOpen} aria-label={`${isOpen ? "Tutup" : "Buka"} ${c.item.label}`} onClick={(e) => { e.stopPropagation(); toggle(); }}>
                                    <span className={`chev${isOpen ? " o" : ""}`}><Icon name="chev" size={11} /></span>
                                  </button>
                                  <span className="lab">{c.item.label}</span>
                                  <b>{c.item.name}</b>
                                  <span className="mut">{c.entryCount} mutasi · {c.item.uomLabel} · saldo awal {qty(c.opening)}</span>
                                </div>
                              </td>
                              <td className="num"><b><Figure n={c.totalIn} /></b></td>
                              <td className="num"><b><Figure n={c.totalOut} /></b></td>
                              <td className="num"><b><Figure n={c.closing} /></b></td>
                            </tr>
                            {isOpen && entryRows(key, c.opening, c.entryCount, true)}
                          </Fragment>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        );
      })}
    </>
  );
}
