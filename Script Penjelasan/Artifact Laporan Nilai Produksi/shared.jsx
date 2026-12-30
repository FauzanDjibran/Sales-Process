import { useState } from "react";
import Link from "next/link";
import { RunToggle } from "@/components/report/report-blocks";
import { expandOf, flip, qty, round6 } from "@/components/report/stock-card-reports";
import { Amount } from "@/components/ui/amount";
import { documentHref } from "@/lib/erp/document-links";
import { reportHref } from "@/lib/erp/reports";
import { formatPrice, formatReport } from "@/lib/format";

export const money = (n) => formatReport(n, "IDR");
export const Money = ({ n }) => <Amount value={n} nil="dash" ledger />;
export const perUnit = (v, q) => (q && v ? formatPrice(Math.round(v / q)) : "—");
export const PerUnit = ({ v, q }) => (q && v ? <span className="mny" title={formatPrice(round6(v / q))}>{perUnit(v, q)}</span> : <span className="dash">—</span>);
/** The one figure cell of these reports: a value with its quantity small under it, empty on the side a row does not touch. */
export const Side = ({ v, q, u, always }) => (v || q || always ? <><Money n={v} />{q ? <span className="rsub" style={{ display: "block", marginTop: 2, fontSize: 10.5, fontWeight: 500, color: "var(--muted-2)", fontFamily: "var(--f-mono)" }}>{qty(q)} {u}</span> : null}</> : null);
export const Mono = ({ text }) => (text ? <span className="mono">{text}</span> : <span className="dash">—</span>);

const STAGE = { Preparation: "Persiapan", Working: "Proses", QcCheck: "QC Check", StandBy: "Stand By", InTransit: "Dalam Perjalanan" };
export const Place = ({ unit, stage, process, to }) => (
  <>
    {unit && <span className="lab">{unit}</span>}
    <span className="rsub">{STAGE[stage]}{process ? ` ${process}` : ""}{to ? ` ke ${to}` : ""}</span>
  </>
);
export const lotHref = (no) => reportHref("production-value-card", { lots: no });
export const partaiHref = (p) => reportHref("partai-card", { partai: p.id });
export const Partai = ({ p }) => (p ? <Link className="mono" href={partaiHref(p)} title="Buka Kartu Partai">{p.no}</Link> : <span className="dash">—</span>);
export const Lot = ({ item, no, withItem = true }) => (
  <>
    {withItem && <><span className="lab">{item.label}</span> <span className="nm">{item.name}</span></>}
    <Link className={withItem ? "rsub" : "lab"} href={lotHref(no)} title="Buka Kartu Nilai No. Stok ini">{no}</Link>
  </>
);
export const Doc = ({ source, text }) => (
  <>
    <Link className="lab" href={documentHref(source.table, source.id)} title="Buka dokumen">{source.no}</Link>
    {text && <span className="rsub">{text}</span>}
  </>
);

/** The two sides of one report: Jumlah for production, Nilai for finance, on the same filter. */
export const PairToggle = ({ value, qtyHref, valueHref }) => (
  <div className="rrow"><RunToggle label="Tampilkan" value={value} options={[{ value: "qty", label: "Jumlah", href: qtyHref }, { value: "value", label: "Nilai", href: valueHref }]} /></div>
);

/** Which blocks are open; a single one opens with the page. */
export function useBlocks(ids, all = false) {
  const [open, setOpen] = useState(() => new Set(all || ids.length === 1 ? ids : []));
  return { isOpen: (id) => open.has(id), toggle: (id) => setOpen(flip(open, id)), expand: expandOf(ids, open, setOpen) };
}
