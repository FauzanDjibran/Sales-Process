// Kartu Partai: one block per partai, opened into its own ledger, with the running quantity, value and HPP.
import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { INVALID_RANGE_HINT, PeriodRow, invalidRange } from "@/components/report/period-row";
import { BlockHead, CountLine, ReportEmpty } from "@/components/report/report-blocks";
import { useReportRun } from "@/components/report/report-run";
import { ReportSummary } from "@/components/report/report-summary";
import { qty } from "@/components/report/stock-card-reports";
import { MultiSelect } from "@/components/ui/multi-select";
import { reportHref } from "@/lib/erp/reports";
import { formatDate } from "@/lib/format";
import { Doc, PerUnit, Side, lotHref, money, useBlocks } from "./shared.jsx";

export function PartaiCardParams({ partai, partaiIds, range }) {
  const router = useRouter();
  const [ids, setIds] = useState(partaiIds);
  const [start, setStart] = useState(range.from);
  const [end, setEnd] = useState(range.to);
  useReportRun(() => router.push(reportHref("partai-card", { partai: ids.join(","), from: start, to: end })), { blocked: invalidRange(start, end), hint: INVALID_RANGE_HINT, pending: false });
  return (
    <>
      <div className="rrow">
        <span className="rl">No. Partai</span>
        <div className="rf wide">
          <MultiSelect value={ids} options={partai} placeholder="Tambah Partai…" emptyPlaceholder="Semua partai" removeTitle="Keluarkan dari laporan" onChange={setIds} />
        </div>
      </div>
      <PeriodRow start={start} end={end} onStart={setStart} onEnd={setEnd} />
    </>
  );
}

export function PartaiCardBody({ cards, range }) {
  const { isOpen, toggle, expand } = useBlocks(cards.map((c) => c.id));
  if (!cards.length) return <ReportEmpty icon="layers" title="Tidak ada partai" body="Tidak ada partai yang bergerak menurut filter dan rentang tanggal ini." />;
  return (
    <>
      <CountLine count={cards.length} noun="partai" when={`${formatDate(range.from)} – ${formatDate(range.to)}`} expand={expand} />
      {cards.map((c) => (
        <div className="cblock" key={c.id}>
          <BlockHead label={c.no} open={isOpen(c.id)} onToggle={() => toggle(c.id)} meta={`${c.type === "start" ? "Persiapan" : `Lanjutan ${c.line}`} · ${c.running ? "Berjalan" : "Selesai"}`}>
            <ReportSummary
              // One question: what does a gram of this partai cost now. How it got there is the ledger below.
              figures={[
                { label: "Qty", value: qty(c.resultQty) },
                { label: "Nilai", value: money(c.resultValue) },
                { label: "HPP / GR", value: money(Math.round(c.resultValue / c.resultQty)), key: true },
              ]}
            />
          </BlockHead>
          {isOpen(c.id) && <div className="tw"><Table c={c} /></div>}
        </div>
      ))}
    </>
  );
}

function Table({ c }) {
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
          <th className="num" style={{ width: 98 }}>HPP / GR</th>
        </tr>
      </thead>
      <tbody>
        {c.rows.map((r) => (
          <tr key={r.id} style={{ cursor: "default" }}>
            <td><span className="mono mut" style={{ fontSize: "11.5px" }}>{formatDate(r.date)}</span></td>
            <td><Doc source={r.source} text={`${r.unit.label} · ${r.text}${r.kind === "work" || r.kind === "qc" ? ` ${qty(r.taken)} GR` : ""}`} /></td>
            <td>{r.jobs.length || r.lots.length ? null : <span className="dash">—</span>}{r.jobs.length ? r.jobs.map((j) => <span className="lab" style={{ display: "block" }} key={j}>{j}</span>) : null}{r.lots.length > 0 && <Link className="rsub" href={lotHref(r.lots.join(","))} title="Buka Kartu Nilai No. Stok ini">{r.lots.length === 1 ? r.lots[0] : `${r.lots.length} No. Stok`}</Link>}</td>
            <td className="num"><Side v={Math.max(r.value, 0)} q={Math.max(r.qty, 0)} u="GR" /></td>
            <td className="num"><Side v={Math.max(-r.value, 0)} q={Math.max(-r.qty, 0)} u="GR" /></td>
            <td className="num"><Side v={r.v} q={r.q} u="GR" always /></td>
            <td className="num"><b><PerUnit v={r.v} q={r.q} /></b></td>
          </tr>
        ))}
      </tbody>
      <tfoot>
        <tr className="totrow">
          <td colSpan={5}>{c.running ? "HPP sekarang" : "HPP hasil"}: nilai ÷ qty</td>
          <td className="num"><b><Side v={c.resultValue} q={c.resultQty} u="GR" /></b></td>
          <td className="num"><b><PerUnit v={c.resultValue} q={c.resultQty} /></b></td>
        </tr>
      </tfoot>
    </table>
  );
}
