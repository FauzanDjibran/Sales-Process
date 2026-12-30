// Kartu Nilai Produksi, a card per No. Stok, and Saldo Nilai Produksi: Saldo Produksi with its values beside the quantities.
import { useState } from "react";
import { useRouter } from "next/navigation";
import { findProductionLot } from "@/app/actions/book-entries";
import { INVALID_RANGE_HINT, PeriodRow, invalidRange } from "@/components/report/period-row";
import { useReportRun } from "@/components/report/report-run";
import { ChosenChips, MultiSelect } from "@/components/ui/multi-select";
import { BlockHead, CountLine, ReportEmpty } from "@/components/report/report-blocks";
import { ReportSummary } from "@/components/report/report-summary";
import { round6 } from "@/components/report/stock-card-reports";
import { reportHref } from "@/lib/erp/reports";
import { formatDate } from "@/lib/format";
import { Doc, Lot, Mono, Partai, PerUnit, Place, Side, money, useBlocks } from "./shared.jsx";

const sumOf = (rows, f) => round6(rows.reduce((s, r) => s + f(r), 0));
const Total = ({ label, meta, figures }) => (
  <div className="cblock"><div className="cbh"><b>{label}</b><span className="cbn">{meta}</span><ReportSummary figures={figures} /></div></div>
);

export function WipValueBody({ rows, groupBy, asOf }) {
  const isUnit = groupBy === "unit";
  const list = [...Map.groupBy(rows, (r) => (isUnit ? r.unit : r.item).id).entries()].map(([id, of]) => ({ id, ...(isUnit ? of[0].unit : of[0].item), rows: of }));
  if (!isUnit) list.sort((a, b) => a.label.localeCompare(b.label));
  const { isOpen, toggle, expand } = useBlocks(list.map((g) => g.id));
  if (!rows.length) return <ReportEmpty icon="layers" title="Tidak ada barang di produksi" body={`Pada ${formatDate(asOf)} tidak ada barang di produksi menurut filter ini.`} />;
  const marked = rows.some((r) => r.qcReturn);
  const lead = 4 + marked;
  return (
    <>
      <Total label="Total Nilai WIP" meta={`${new Set(rows.map((r) => r.lotNo)).size} No. Stok`} figures={[{ label: "Nilai WIP", value: money(sumOf(rows, (r) => r.value)), key: true }]} />
      <CountLine count={list.length} noun={isUnit ? "unit" : "barang"} when={`per ${formatDate(asOf)}`} expand={expand} />
      {list.map((g) => {
        const uoms = [...new Set(g.rows.map((r) => r.item.uomLabel))], value = sumOf(g.rows, (r) => r.value);
        const inUom = (u) => g.rows.filter((r) => r.item.uomLabel === u);
        return (
          <div className="cblock" key={g.id}>
            <BlockHead label={g.label} open={isOpen(g.id)} onToggle={() => toggle(g.id)} meta={`${g.name} · ${g.rows.length} No. Stok`}>
              <ReportSummary figures={[{ label: "Nilai WIP", value: money(value), key: true }]} />
            </BlockHead>
            {isOpen(g.id) && (
              <div className="tw">
                <table className="grid" style={{ minWidth: 930 }}>
                  <thead>
                    <tr>
                      <th>{isUnit ? "Barang" : "No. Stok"}</th>
                      <th style={{ width: 132 }}>Lokasi</th>
                      <th style={{ width: 160 }}>Partai</th>
                      <th style={{ width: 156 }}>No. Job</th>
                      {marked && <th style={{ width: 90 }}>Tanda</th>}
                      <th className="num" style={{ width: 118 }}>Nilai</th>
                      <th className="num" style={{ width: 104 }}>Per Satuan</th>
                    </tr>
                  </thead>
                  <tbody>
                    {g.rows.map((r) => (
                      <tr key={r.bucketId} style={{ cursor: "default" }}>
                        <td><Lot item={r.item} no={r.lotNo} withItem={isUnit} /></td>
                        <td>
                          <Place unit={r.unit.label} stage={r.stage} process={r.process} to={r.to} />
                        </td>
                        <td><Partai p={r.partai} /></td>
                        <td><Mono text={r.jobNo} /></td>
                        {marked && <td>{r.qcReturn && <span className="bdg s-warn">Balik QC</span>}</td>}
                        <td className="num"><Side v={r.value} q={r.qty} u={r.item.uomLabel} /></td>
                        <td className="num"><PerUnit v={r.value} q={r.qty} /></td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    {uoms.map((u) => {
                      const q = sumOf(inUom(u), (r) => r.qty), v = sumOf(inUom(u), (r) => r.value);
                      return (
                        <tr className="totrow" key={u}>
                          <td colSpan={lead}>Jumlah {u}</td>
                          <td className="num"><b><Side v={v} q={q} u={u} /></b></td>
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

const headline = (c) => [
  { label: "Nilai Awal", value: money(c.openingValue), zero: !c.openingValue },
  { label: "Nilai Masuk", value: money(c.valueIn), zero: !c.valueIn },
  { label: "Nilai Keluar", value: money(c.valueOut), zero: !c.valueOut },
  { label: "Nilai Akhir", value: money(c.closingValue), key: true, zero: !c.closingValue },
];
/** Barang, then No. Stok, typed or scanned: a chosen number reads its whole life. */
export function ProductionValueCardParams({ items, itemIds, lots: first, range }) {
  const router = useRouter();
  const [ids, setIds] = useState(itemIds);
  const [lots, setLots] = useState(first);
  const [text, setText] = useState("");
  const [error, setError] = useState(null);
  const [start, setStart] = useState(range.from);
  const [end, setEnd] = useState(range.to);
  const run = (chosen = lots) => {
    const fresh = chosen.length > 0 && !first.length;
    router.push(reportHref("production-value-card", { items: ids.join(","), lots: chosen.join(","), from: fresh ? null : start, to: fresh ? null : end }));
  };
  const add = async () => {
    if (!text.trim()) return run();
    const found = await findProductionLot(text);
    if (!found.ok) return setError(found.error);
    run(lots.includes(found.no) ? lots : [...lots, found.no]);
  };
  useReportRun(() => void add(), { blocked: invalidRange(start, end), hint: INVALID_RANGE_HINT, pending: false });
  return (
    <>
      <div className="rrow">
        <span className="rl">Barang</span>
        <div className="rf wide">
          <MultiSelect value={ids} options={items} placeholder="Tambah Barang…" emptyPlaceholder="Semua barang" removeTitle="Keluarkan dari laporan" onChange={setIds} />
        </div>
      </div>
      <div className="rrow">
        <span className="rl">No. Stok</span>
        <div className="rf wide">
          <input className={`inp mono${error ? " err" : ""}`} value={text} placeholder="Scan atau ketik" aria-label="No. Stok" aria-invalid={Boolean(error)} onChange={(e) => { setText(e.target.value); setError(null); }} onKeyDown={(e) => { if (e.key === "Enter") void add(); }} />
          {lots.length > 0 && <ChosenChips chips={lots.map((no) => ({ key: no, label: no }))} title="Keluarkan dari laporan" onRemove={(no) => setLots(lots.filter((l) => l !== no))} />}
        </div>
        {error && <span className="err">{error}</span>}
      </div>
      <PeriodRow start={start} end={end} onStart={setStart} onEnd={setEnd} />
    </>
  );
}

export function ProductionValueCardBody({ cards, range }) {
  const { isOpen, toggle, expand } = useBlocks(cards.map((c) => c.id));
  if (!cards.length) return <ReportEmpty icon="layers" title="Tidak ada No. Stok" body="Tidak ada nilai maupun mutasi untuk filter dan rentang tanggal ini." />;
  return (
    <>
      <CountLine count={cards.length} noun="No. Stok" when={`${formatDate(range.from)} – ${formatDate(range.to)}`} expand={expand} />
      {[...Map.groupBy(cards, (c) => c.item).entries()].map(([item, of]) => (
        <section key={item.id} style={{ marginBottom: 18 }}>
          <div style={{ display: "flex", alignItems: "baseline", gap: 8, margin: "14px 2px 8px" }}>
            <span className="lab">{item.label}</span> <b>{item.name}</b> <span className="mut">{of.length} No. Stok</span>
          </div>
          {of.map((c) => (
            <div className="cblock" key={c.id}>
              <BlockHead label={c.no} open={isOpen(c.id)} onToggle={() => toggle(c.id)} meta={`${c.rows.length} mutasi`}>
                <ReportSummary figures={headline(c)} />
              </BlockHead>
              {isOpen(c.id) && <div className="tw"><CardTable c={c} u={item.uomLabel} /></div>}
            </div>
          ))}
        </section>
      ))}
    </>
  );
}

function CardTable({ c, u }) {
  let q = c.openingQty, v = c.openingValue;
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
        {c.rows.map((e) => {
          q = round6(q + e.qty);
          v = round6(v + e.value);
          return (
            <tr key={e.id} style={{ cursor: "default" }}>
              <td><span className="mono mut" style={{ fontSize: "11.5px" }}>{formatDate(e.date)}</span></td>
              <td><Doc source={e.source} text={e.text} /></td>
              <td><span className="lab">{e.unit.label}</span> <span className="nm">{e.unit.name}</span></td>
              <td><Partai p={e.partai} />{e.jobNo && <span className="rsub">{e.jobNo}</span>}</td>
              <td className="num"><Side v={Math.max(e.value, 0)} q={Math.max(e.qty, 0)} u={u} /></td>
              <td className="num"><Side v={Math.max(-e.value, 0)} q={Math.max(-e.qty, 0)} u={u} /></td>
              <td className="num"><Side v={v} q={q} u={u} always /></td>
            </tr>
          );
        })}
        {!c.rows.length && <tr><td colSpan={7} className="mut" style={{ textAlign: "center" }}>Tidak ada mutasi pada rentang tanggal ini. Saldo akhir sama dengan saldo awal.</td></tr>}
      </tbody>
    </table>
  );
}
