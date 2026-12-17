"use client";

import { Fragment, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Amount } from "@/components/ui/amount";
import { Select } from "@/components/ui/select";
import { BlockHead, CountLine, ReportEmpty } from "@/components/report/report-blocks";
import { useReportRun } from "@/components/report/report-run";
import { reportHref } from "@/lib/erp/reports";
import { formatMoney, formatNumber, formatQty } from "@/lib/format";
import type { MakloonHppPeriod } from "@/lib/erp/makloon-close";
import type { CloseFigures } from "@/lib/erp/makloon-close-shape";

type PeriodOpt = { id: number; name: string; yearId: number };
type YearOpt = { id: number; name: string };

/** Tahun Fiskal, Dari and Sampai; choosing a year takes its first and last period. */
export function MakloonHppParams({ years, periods, from, to }: { years: YearOpt[]; periods: PeriodOpt[]; from: number; to: number }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [f, setF] = useState({ from, to });
  const year = periods.find((p) => p.id === f.from)?.yearId ?? years[0]?.id;
  const inYear = periods.filter((p) => p.yearId === year);
  const opts = inYear.map((p) => ({ value: String(p.id), label: p.name }));
  const order = (id: number) => periods.findIndex((p) => p.id === id);
  useReportRun(() => startTransition(() => router.push(reportHref("hpp", { from: f.from, to: f.to }))), { blocked: order(f.from) > order(f.to), pending });
  return (
    <div className="rrow">
      <span className="rl">Tahun Fiskal</span>
      <div className="rf" style={{ minWidth: 110 }}>
        <Select
          value={String(year ?? "")}
          options={years.map((y) => ({ value: String(y.id), label: y.name }))}
          ariaLabel="Tahun Fiskal"
          onChange={(v) => {
            const ps = periods.filter((p) => p.yearId === Number(v));
            if (ps.length) setF({ from: ps[0].id, to: ps[ps.length - 1].id });
          }}
        />
      </div>
      <span className="rl">Dari</span>
      <div className="rf wide">
        <Select value={String(f.from)} options={opts} ariaLabel="Dari" onChange={(v) => setF({ ...f, from: Number(v) })} />
      </div>
      <span className="rl">Sampai</span>
      <div className="rf wide">
        <Select value={String(f.to)} options={opts} ariaLabel="Sampai" onChange={(v) => setF({ ...f, to: Number(v) })} />
      </div>
    </div>
  );
}

function QV({ v, q, u, note }: { v: number; q: number; u: string; note?: string }) {
  return (
    <>
      <Amount value={v} />
      <div className="rsub">
        {formatQty(q)} {u}
        {note ? ` · ${note}` : ""}
      </div>
    </>
  );
}
const Idc = ({ l, n }: { l: string; n: string }) => (
  <span className="idc">
    <span className="lab">{l}</span>
    <span className="nm">{n}</span>
  </span>
);

/** Bahan per kelompok: WIP awal + pemakaian = tersedia; terpakai and WIP akhir. */
function WipTable({ f }: { f: CloseFigures }) {
  return (
    <div className="tw">
      <table className="grid" style={{ minWidth: 940 }}>
        <thead>
          <tr>
            <th>Kelompok HPP</th>
            <th className="num" style={{ width: 140 }}>WIP Awal</th>
            <th className="num" style={{ width: 140 }}>Pemakaian Bahan</th>
            <th className="num" style={{ width: 140 }}>WIP Tersedia</th>
            <th className="num" style={{ width: 150 }}>Bahan Terpakai</th>
            <th className="num" style={{ width: 140 }}>WIP Akhir</th>
          </tr>
        </thead>
        <tbody>
          {f.rows.map((r) => (
            <tr key={r.group.id}>
              <td>
                <Idc l={r.group.label} n={r.group.name} />
                {!r.q && r.avail ? <div className="rsub">Tanpa barang jadi: seluruh bahan terbawa</div> : null}
              </td>
              <td className="num"><Amount value={r.wipOpen} /></td>
              <td className="num"><Amount value={r.issued} /></td>
              <td className="num"><b><Amount value={r.avail} /></b></td>
              <td className="num"><Amount value={r.used} /></td>
              <td className="num"><Amount value={r.wipEnd} /></td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr className="totrow">
            <td style={{ textAlign: "right" }}>Total</td>
            <td className="num"><Amount value={f.wipOpen} /></td>
            <td className="num"><Amount value={f.issued} /></td>
            <td className="num"><Amount value={f.avail} /></td>
            <td className="num"><Amount value={f.used} /></td>
            <td className="num"><Amount value={f.wipEnd} /></td>
          </tr>
        </tfoot>
      </table>
    </div>
  );
}

type Stock = { openV: number; openQ: number; cost: number; avV: number; avQ: number; sold: number; hpp: number; endV: number; endQ: number };

/** Barang jadi per kelompok and item: awal + biaya produksi = tersedia; terjual, HPP and akhir. */
function StockTable({ f }: { f: CloseFigures }) {
  const avg = (v: number, q: number) => `rata-rata ${q ? `Rp ${formatNumber(v / q, 2)}` : "—"}`;
  const cells = (x: Stock, prodQ: number, u: string, head: boolean) => (
    <>
      <td className="num"><QV v={x.openV} q={x.openQ} u={u} /></td>
      <td className="num"><QV v={x.cost} q={prodQ} u={u} /></td>
      <td className="num"><QV v={x.avV} q={x.avQ} u={u} note={avg(x.avV, x.avQ)} /></td>
      <td className="num"><span className="mny">{formatQty(x.sold)}</span> <span className="lab">{u}</span></td>
      <td className="num">{head ? <b><Amount value={x.hpp} /></b> : <Amount value={x.hpp} />}</td>
      <td className="num"><QV v={x.endV} q={x.endQ} u={u} /></td>
    </>
  );
  const units = new Set(f.rows.map((r) => r.group.uom));
  return (
    <div className="tw">
      <table className="grid ltab" style={{ minWidth: 940, tableLayout: "fixed" }}>
        <thead>
          <tr>
            <th>Kelompok / Barang Jadi</th>
            <th className="num" style={{ width: 125 }}>Persediaan Awal</th>
            <th className="num" style={{ width: 125 }}>Biaya Produksi</th>
            <th className="num" style={{ width: 180 }}>Tersedia</th>
            <th className="num" style={{ width: 100 }}>Terjual</th>
            <th className="num" style={{ width: 120 }}>HPP</th>
            <th className="num" style={{ width: 130 }}>Persediaan Akhir</th>
          </tr>
        </thead>
        <tbody>
          {f.rows.map((r) => (
            <Fragment key={r.group.id}>
              <tr className="grp">
                <td><b><Idc l={r.group.label} n={r.group.name} /></b></td>
                {cells(r, r.q, r.group.uom, true)}
              </tr>
              {r.items.map((i) => (
                <tr key={i.id}>
                  <td className="wrapok" style={{ paddingLeft: 30 }}><Idc l={i.label} n={i.name} /></td>
                  {cells(i, i.prod, r.group.uom, false)}
                </tr>
              ))}
            </Fragment>
          ))}
        </tbody>
        <tfoot>
          <tr className="totrow">
            <td style={{ textAlign: "right" }}>Total</td>
            <td className="num"><Amount value={f.openV} /></td>
            <td className="num"><Amount value={f.cost} /></td>
            <td />
            {/* Quantities add up only when every group shares a unit. */}
            <td className="num">{units.size === 1 ? <><span className="mny">{formatQty(f.sold)}</span> <span className="lab">{[...units][0]}</span></> : null}</td>
            <td className="num"><Amount value={f.hpp} /></td>
            <td className="num"><Amount value={f.endV} /></td>
          </tr>
        </tfoot>
      </table>
    </div>
  );
}

/** One block per fiscal period, open; a closed one as stored, the others *Sementara*. */
export function MakloonHppBody({ periods, when }: { periods: MakloonHppPeriod[]; when: string }) {
  const [shut, setShut] = useState<Set<number>>(new Set());
  if (!periods.length) return <ReportEmpty icon="trend" title="Tidak ada data" body="Belum ada aktivitas Makloon di rentang fiscal period ini." />;
  const flip = (id: number) => setShut((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  return (
    <>
      <CountLine
        count={periods.length}
        noun="fiscal period"
        when={when}
        expand={{ onExpand: () => setShut(new Set()), onCollapse: () => setShut(new Set(periods.map((p) => p.id))), allOpen: shut.size === 0, allClosed: shut.size === periods.length }}
      />
      {periods.map((p) => {
        const f = p.figures;
        const units = new Set(f.rows.map((r) => r.group.uom));
        const q = (n: number) => (units.size === 1 ? `${formatQty(n)} ${[...units][0]}` : null);
        const meta = [`Biaya produksi ${formatMoney(f.cost)}`, `WIP akhir ${formatMoney(f.wipEnd)}`, q(f.tq), q(f.sold) && `terjual ${q(f.sold)}`].filter(Boolean).join(" · ");
        return (
          <div className="cblock" key={p.id}>
            <BlockHead open={!shut.has(p.id)} onToggle={() => flip(p.id)} label={p.name} meta={meta}>
              <span className={`bdg ${p.closed ? "s-ok" : "t-warn"}`}>{p.closed ? "Ditutup" : "Sementara"}</span>
              <span className="cbo2">{f.rows.map((r) => `HPP ${r.group.label} ${formatMoney(r.hpp)}`).join("   ")}</span>
            </BlockHead>
            {shut.has(p.id) ? null : (
              <>
                <WipTable f={f} />
                <StockTable f={f} />
              </>
            )}
          </div>
        );
      })}
    </>
  );
}
