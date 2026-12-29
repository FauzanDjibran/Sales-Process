// Kartu Stok without Kadaluarsa and grouped per item inside a warehouse, and Saldo Stok's lots grouped
// the same way. Written to replace their parts of src/components/report/stock-card-reports.tsx.
import { Fragment, useEffect, useState } from "react";
import Link from "next/link";
import { loadStockCardEntries } from "@/app/actions/book-entries";
import { Icon } from "@/components/icon";
import { LazyRows, useLazyEntries } from "@/components/report/lazy-entries";
import { BlockHead, CountLine, ReportEmpty } from "@/components/report/report-blocks";
import { ReportSummary } from "@/components/report/report-summary";
import { Figure, expandOf, flip, qty, round6 } from "@/components/report/stock-card-reports";
import { documentHref } from "@/lib/erp/document-links";
import { formatDate } from "@/lib/format";

const AVAILABLE = "Tersedia";
const Status = ({ name }) => (name === AVAILABLE ? <>{name}</> : <span className="bdg s-warn">{name}</span>);
const Location = ({ label, name }) => (label ? <><span className="lab">{label}</span>{name && <span className="rsub">{name}</span>}</> : <span className="dash">—</span>);
const Empty = ({ body }) => <ReportEmpty icon="layers" title="Tidak ada stok" body={body} />;
const add = (cards, k) => round6(cards.reduce((s, c) => s + c[k], 0));
const cardKey = (c) => `${c.item.id}:${c.warehouse.id}`;

function groupCards(cards, by) {
  const groups = new Map();
  for (const c of cards) {
    const s = c[by];
    if (!groups.has(s.id)) groups.set(s.id, { ...s, cards: [] });
    groups.get(s.id).cards.push(c);
  }
  const list = [...groups.values()];
  return by === "warehouse" ? list.sort((a, b) => a.label.localeCompare(b.label)) : list;
}

/** Each entry with the balance after it, carried from the opening. */
function withBalance(entries, opening) {
  const rows = [];
  for (const e of entries) rows.push({ ...e, balance: round6((rows.at(-1)?.balance ?? opening) + e.change) });
  return rows;
}

export function StockLedgerBody({ cards, groupBy, range, warehouseIds, lotNos }) {
  const isItem = groupBy === "item";
  const groups = groupCards(cards, groupBy);
  // What loads and opens together: an item over its warehouses, or one item in one warehouse.
  const [open, setOpen] = useState(() => new Set(groups.length === 1 ? [groups[0].id] : []));
  const [openItems, setOpenItems] = useState(() => new Set(!isItem && cards.length === 1 ? [cardKey(cards[0])] : []));
  const lazy = useLazyEntries((key, cursor) => {
    const [item, warehouse] = String(key).split(":").map(Number);
    return loadStockCardEntries({ itemIds: [item], warehouseIds: warehouse ? [warehouse] : warehouseIds }, range.from, range.to, lotNos, cursor);
  });
  const load = (key, count) => { if (count > 0 && !lazy.get(key)) void lazy.more(key); };
  const showItems = (next) => {
    setOpenItems(next);
    for (const c of cards) if (next.has(cardKey(c))) load(cardKey(c), c.entryCount);
  };
  const show = (next) => {
    setOpen(next);
    if (isItem) for (const g of groups) if (next.has(g.id)) load(g.id, add(g.cards, "entryCount"));
  };
  // Buka / Tutup Semua reaches the items inside the warehouses too.
  const showAll = (next) => {
    show(next);
    if (!isItem) showItems(new Set(next.size ? cards.map(cardKey) : []));
  };
  useEffect(() => {
    if (isItem && groups.length === 1) load(groups[0].id, add(groups[0].cards, "entryCount"));
    if (!isItem && cards.length === 1) load(cardKey(cards[0]), cards[0].entryCount);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  if (!cards.length) return <Empty body="Tidak ada saldo maupun mutasi untuk filter dan rentang tanggal ini." />;

  return (
    <>
      <CountLine count={groups.length} noun={isItem ? "barang" : "gudang"} when={`${formatDate(range.from)} – ${formatDate(range.to)}`} expand={expandOf(groups.map((g) => g.id), open, showAll)} />
      {groups.map((g) => {
        const n = add(g.cards, "entryCount");
        const total = { opening: add(g.cards, "opening"), in: add(g.cards, "totalIn"), out: add(g.cards, "totalOut"), closing: add(g.cards, "closing") };
        const loaded = isItem ? [lazy.get(g.id)] : g.cards.map((c) => lazy.get(cardKey(c)));
        const seen = loaded.flatMap((l) => l?.entries ?? []);
        // A column no row fills is left out.
        const located = seen.some((e) => e.locationLabel), held = seen.some((e) => e.statusName !== AVAILABLE);
        const lead = 5 + [isItem, located, held].filter(Boolean).length;
        const Entries = ({ id, opening, count, inset }) => (
          <>
            {withBalance(lazy.get(id)?.entries ?? [], opening).map((e) => (
              <tr key={e.id} style={{ cursor: "default" }}>
                <td className={`mono mut${inset ? " stn d1" : ""}`} style={{ fontSize: "11.5px" }}>{formatDate(e.date)}</td>
                <td><Link className="lab" href={documentHref(e.source.table, e.source.id)} title={`Buka ${e.source.docName}`}>{e.source.no}</Link></td>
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
            <BlockHead label={g.label} open={open.has(g.id)} onToggle={() => show(flip(open, g.id))} meta={`${g.name} · ${n} mutasi${isItem ? ` · ${g.uomLabel}` : ""}`}>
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
                      Entries({ id: g.id, opening: total.opening, count: n })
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
                            {isOpen && Entries({ id: key, opening: c.opening, count: c.entryCount, inset: true })}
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

/** Saldo Stok Per Gudang with its No. Stok shown: an item row with its total, its lots under it. */
export function StockLotsByWarehouse({ positions, asOf }) {
  const groups = groupCards(positions, "warehouse");
  const [open, setOpen] = useState(() => new Set(groups.map((g) => g.id)));
  if (!positions.length) return <Empty body="Tidak ada barang dengan saldo pada tanggal dan filter ini." />;
  return (
    <>
      <CountLine count={groups.length} noun="gudang" when={`per ${formatDate(asOf)}`} expand={expandOf(groups.map((g) => g.id), open, setOpen)} />
      {groups.map((g) => (
        <div className="cblock" key={g.id}>
          <BlockHead label={g.label} open={open.has(g.id)} onToggle={() => setOpen(flip(open, g.id))} meta={g.name}>
            <ReportSummary figures={[{ label: "Barang", value: String(g.cards.length), key: true }]} />
          </BlockHead>
          {open.has(g.id) && (
            <div className="tw">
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
                  {g.cards.map((p) => (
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
                          <td>{l.expiry ? <span className="mono">{formatDate(l.expiry)}</span> : <span className="dash">—</span>}</td>
                          <td><Status name={l.statusName} /></td>
                          <td className="num"><Figure n={l.qty} /></td>
                          <td />
                        </tr>
                      ))}
                    </Fragment>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ))}
    </>
  );
}
