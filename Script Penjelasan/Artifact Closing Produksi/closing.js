// ================================================================ helpers
const fd = (s) => (s ? s.split("-").reverse().join("/") : "");
const qty = (x) => Number(x || 0).toLocaleString("id-ID", { maximumFractionDigits: 4 });
const rp = (n) => (n < 0 ? "-Rp " : "Rp ") + Math.abs(Math.round(n)).toLocaleString("id-ID");
const sum = (a, f) => a.reduce((t, x) => t + (f ? f(x) : x), 0);
/** A cost per gram: two decimals, because the difference between the two is small. */
const perGr = (n) => (n < 0 ? "-Rp " : "Rp ") + Math.abs(n).toLocaleString("id-ID", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const Dash = () => html`<span className="dash">—</span>`;
const Idc = ({ l, n }) => html`<span className="idc"><span className="lab">${l}</span><span className="nm">${n}</span></span>`;
const Mny = ({ n }) => html`<span className="mny">${n < 0 ? "(" + rp(-n) + ")" : rp(n)}</span>`;
const Badge = ({ s }) => html`<span className=${"bdg " + ({ Ditutup: "s-ok", "Siap Ditutup": "t-info", "Belum Bisa Ditutup": "t-warn", Berjalan: "t-slate", "Tanpa Aktivitas": "s-mute", Draft: "s-warn", Diposting: "s-ok" }[s] || "s-mute")}>${s}</span>`;
const MONTH_N = ["Januari", "Februari", "Maret", "April", "Mei", "Juni", "Juli", "Agustus", "September", "Oktober", "November", "Desember"];
const pname = (p) => MONTH_N[+p.slice(5, 7) - 1] + " " + p.slice(0, 4);
const pend = (p) => { const [y, m] = p.split("-").map(Number); return `${p}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, "0")}`; };
const PERIODS = Array.from({ length: 12 }, (_, i) => `2026-${String(i + 1).padStart(2, "0")}`);
const TODAY = "2026-12-23";

// ================================================================ master data
const LINES = [{ id: "REG", label: "REG-1", n: "Reguler" }, { id: "MIE", label: "MIE-1", n: "Mie" }];
/** Each Unit's processes in order; only the first one carries the Unit's rate (P370). */
const UNITS = {
  UGH: { n: "Grading Halus", procs: ["Grading", "QC"], rate: 20 }, UPC: { n: "Pre Cleaning", procs: ["Assign", "QC"], rate: 15 },
  UPY: { n: "Penyebaran", procs: ["Grading"], rate: 10 }, UPW: { n: "Pre Wash", procs: ["Assign", "QC"], rate: 10 },
  UCL: { n: "Cleaning", procs: ["Cabut", "QC"], rate: 120 }, UDA: { n: "Dry A", procs: ["Grading", "QC"], rate: 25 },
  UML: { n: "Moulding", procs: ["Mixing", "Job Order", "Assign", "QC"], rate: 80 }, UBC: { n: "Barcoding", procs: ["Grading", "QC"], rate: 10 },
  UP5: { n: "Packing 95", procs: ["Packing"], rate: 40 },
};
const PRE = { Grading: "NG", Assign: "ASG", Cabut: "CBT", Mixing: "MIX", "Job Order": "JOD", Packing: "PCK" };
/** unit, process, day, line, qty (gram), rework */
const NOV = [
  ["UGH", "Grading", 3, "REG", 60000], ["UGH", "Grading", 17, "REG", 40000], ["UGH", "Grading", 4, "MIE", 30000],
  ["UPC", "Assign", 4, "REG", 58000], ["UPC", "Assign", 5, "MIE", 29000],
  ["UPY", "Grading", 5, "REG", 57000], ["UPY", "Grading", 6, "MIE", 28500],
  ["UPW", "Assign", 6, "REG", 57000], ["UPW", "Assign", 7, "MIE", 28500],
  ["UCL", "Cabut", 10, "REG", 30000], ["UCL", "Cabut", 18, "REG", 26000], ["UCL", "Cabut", 12, "MIE", 28000],
  ["UCL", "Cabut", 20, "REG", 2000, true],
  ["UDA", "Grading", 21, "REG", 54000], ["UDA", "Grading", 21, "MIE", 27000],
  ["UML", "Mixing", 23, "REG", 50000], ["UML", "Job Order", 24, "REG", 50000], ["UML", "Assign", 25, "REG", 50000],
  ["UBC", "Grading", 27, "REG", 46000], ["UBC", "Grading", 27, "MIE", 25000],
  ["UP5", "Packing", 28, "REG", 40000], ["UP5", "Packing", 28, "MIE", 22000],
];
const FACTOR = { "2026-10": 0.9, "2026-11": 1, "2026-12": 0.55 };
function docsOf(p) {
  const f = FACTOR[p]; if (!f) return [];
  const seq = {};
  return NOV.map(([unit, proc, day, line, q, rework]) => {
    const n = (seq[unit + proc] = (seq[unit + proc] ?? 0) + 1), m = p.slice(5, 7);
    return { no: `${PRE[proc]}_${unit}_${String(day).padStart(2, "0")}${m}26_${String(n).padStart(5, "0")}`, unit, proc, line, rework: Boolean(rework), date: `${p}-${String(day).padStart(2, "0")}`, qty: Math.round((q * f) / 100) * 100 };
  }).sort((a, b) => a.date.localeCompare(b.date));
}
const firstProc = (d) => UNITS[d.unit].procs[0] === d.proc;
const rateOf = (d) => (firstProc(d) ? UNITS[d.unit].rate : 0);
const stdOf = (d) => Math.round(d.qty * rateOf(d));

/** Actual cost on the Jenis Biaya accounts, from any posted journal (Tagihan Biaya or manual). */
const COSTS = [
  { k: "UPAH-L", n: "Upah Tenaga Kerja Langsung", acc: "5.1.2.1", src: "Tagihan Biaya", no: "TBP/2026/11/0001", amt: 17000000 },
  { k: "UPAH-TL", n: "Upah Tidak Langsung", acc: "5.1.2.2", src: "Tagihan Biaya", no: "TBP/2026/11/0002", amt: 3500000 },
  { k: "LISTRIK", n: "Listrik & Utilitas Pabrik", acc: "5.1.2.3", src: "Tagihan Biaya", no: "TBP/2026/11/0005", amt: 3200000, draft: true },
  { k: "SUSUT", n: "Penyusutan Mesin", acc: "5.1.2.4", src: "Jurnal Manual", no: "JV/2026/11/0014", amt: 2000000 },
  { k: "PELIHARA", n: "Pemeliharaan Mesin", acc: "5.1.2.5", src: "Tagihan Biaya", no: "TBP/2026/11/0003", amt: 900000 },
  { k: "OVERHEAD", n: "Overhead Pabrik Lain", acc: "5.1.2.6", src: "Tagihan Biaya", no: "TBP/2026/11/0004", amt: 1050000 },
];
const costsOf = (p, st) => {
  const f = FACTOR[p]; if (!f) return [];
  return COSTS.map((c) => ({ ...c, date: pend(p), no: c.no.replace("/11/", `/${p.slice(5, 7)}/`), amt: Math.round((c.amt * f) / 1000) * 1000, draft: Boolean(c.draft) && p === "2026-11" && !st.posted }));
};
/** Value flow of the month per Line, from the production book. outQty: gram sent by Production Issue ke Finish Goods. */
const FLOW = {
  REG: { open: 40000000, issued: 510000000, out: 520000000, outQty: 40000, scrap: 0 },
  MIE: { open: 10000000, issued: 172000000, out: 176000000, outQty: 22000, scrap: 1000000 },
};

// ================================================================ the calculation (the same one Tutup posts from)
/** Largest remainder, so the shares add up to the total exactly. */
function share(total, weights) {
  const w = sum(weights);
  if (!w) return weights.map(() => 0);
  const abs = Math.abs(total), raw = weights.map((x) => (abs * x) / w), out = raw.map(Math.floor);
  let left = abs - sum(out);
  [...raw.keys()].sort((a, b) => raw[b] - out[b] - (raw[a] - out[a])).forEach((i) => { if (left > 0) { out[i] += 1; left -= 1; } });
  return out.map((x) => (total < 0 ? -x : x));
}
/**
 * What each Line bears of the actual cost. The one place that knows the basis: for now each Line's standard cost.
 * shortcut: one basis for every Jenis Biaya, replace when the user decides another way to share the cost.
 */
const ALLOC = { label: "porsi biaya standar", weights: (stds) => stds };
const splitActual = (total, stds) => share(total, ALLOC.weights(stds));
/** WIP awal of a month is the month before's WIP akhir. */
function wipOpen(p, i) {
  const x = FLOW[LINES[i].id];
  return PERIODS.filter((m) => m < p && FACTOR[m]).reduce((w, m) => {
    const f = FACTOR[m], std = sum(docsOf(m).filter((d) => d.line === LINES[i].id), stdOf);
    return w + Math.round(x.issued * f) + std - Math.round(x.out * f) - Math.round(x.scrap * f);
  }, x.open);
}
function figures(p, st) {
  const docs = docsOf(p), costs = costsOf(p, st);
  const S = sum(docs, stdOf), A = sum(costs.filter((c) => !c.draft), (c) => c.amt), V = A - S;
  const perLine = LINES.map((l) => sum(docs.filter((d) => d.line === l.id), stdOf));
  const acts = splitActual(A, perLine);
  const f = FACTOR[p] || 0;
  const lines = LINES.map((l, i) => {
    const x = FLOW[l.id], s = perLine[i], open = wipOpen(p, i), issued = Math.round(x.issued * f), out = Math.round(x.out * f), scrap = Math.round(x.scrap * f), outQty = Math.round(x.outQty * f);
    const close = open + issued + s - out - scrap, material = open + issued - scrap - close, actual = acts[i];
    const hppStd = outQty ? (material + s) / outQty : null, hppAct = outQty ? (material + actual) / outQty : null;
    return { ...l, std: s, pct: A ? actual / A : 0, variance: actual - s, actual, open, issued, out, scrap, close, outQty, material, hppStd, hppAct };
  });
  return { p, docs, costs, S, A, V, lines };
}
function periodState(p, st) {
  if (st.closed[p]) return "Ditutup";
  if (!FACTOR[p]) return "Tanpa Aktivitas";
  if (pend(p) >= TODAY) return "Berjalan";
  return checklist(p, st).every((c) => c.ok) ? "Siap Ditutup" : "Belum Bisa Ditutup";
}
function checklist(p, st) {
  const drafts = costsOf(p, st).filter((c) => c.draft), open = PERIODS.filter((x) => x < p && FACTOR[x] && !st.closed[x]);
  return [
    { ok: pend(p) < TODAY, t: "Fiscal period sudah berakhir", d: `berakhir ${fd(pend(p))}` },
    { ok: !open.length, t: "Period sebelumnya sudah ditutup", d: open.length ? `${open.map(pname).join(", ")} belum ditutup` : "berurutan" },
    { ok: !drafts.length, t: "Tidak ada biaya yang masih Draft", d: drafts.length ? `${drafts.map((c) => c.no).join(", ")} masih Draft` : "semua Tagihan Biaya dan jurnal biaya sudah diposting" },
    { ok: true, t: "Tidak ada dokumen produksi Draft yang membawa biaya", d: "Grading, Assign, Mixing, Packing bertanggal di period ini sudah diposting" },
    { ok: true, t: "Account sudah di-mapping", d: "Biaya Produksi Dibebankan, Varians Produksi" },
  ];
}
const journalOf = (f) => {
  if (!f.V) return [];
  const up = f.V > 0;
  const perLine = f.lines.filter((l) => l.variance).map((l) => ({ acc: "5.1.1.9", n: "Varians Produksi", desc: `Varians ${pname(f.p)} · ${l.label}`, d: Math.max(l.variance, 0), c: Math.max(-l.variance, 0) }));
  const total = { acc: "5.1.1.8", n: "Biaya Produksi Dibebankan", desc: `Varians ${pname(f.p)}`, d: up ? 0 : -f.V, c: up ? f.V : 0 };
  return up ? [...perLine, total] : [total, ...perLine];
};

// ================================================================ state
const LS = "sim-closing-prod-v1";
const fresh = () => ({ posted: false, closed: { "2026-10": { at: "2026-11-05", jv: "JV/2026/10/0031", no: "PBP/2026/10/0001", note: "" } } });
let initial; try { initial = JSON.parse(localStorage.getItem(LS)); } catch { initial = null; }
const go = (to) => { location.hash = to; };
const M = "Produksi";

function JournalTable({ lines }) {
  if (!lines.length) return html`<div className="apmap">Varians nol: tidak ada journal.</div>`;
  return html`<div className="tw boxed"><table className="grid"><thead><tr><th>Account</th><th className="num" style=${{ width: 136 }}>Debit</th><th className="num" style=${{ width: 136 }}>Kredit</th></tr></thead>
    <tbody>${lines.map((l, i) => html`<tr key=${i}><td className="wrapok"><span className="dstack"><span className="d1"><span className="lab">${l.acc}</span> ${l.n}</span><span className="d2">${l.desc}</span></span></td><td className="num">${l.d ? html`<${Mny} n=${l.d} />` : ""}</td><td className="num">${l.c ? html`<${Mny} n=${l.c} />` : ""}</td></tr>`)}</tbody>
    <tfoot><tr className="totrow"><td style=${{ textAlign: "right" }}>Total</td><td className="num"><${Mny} n=${sum(lines, (l) => l.d)} /></td><td className="num"><${Mny} n=${sum(lines, (l) => l.c)} /></td></tr></tfoot></table></div>`;
}

// ================================================================ list
function CloseList({ st, reset }) {
  const rows = PERIODS.map((p) => { const s = periodState(p, st); return { p, s, f: s === "Tanpa Aktivitas" ? null : figures(p, st) }; });
  const cell = (f, fn) => html`<td className="num">${f ? fn(f) : html`<${Dash} />`}</td>`;
  return html`<${DocumentHeader} module=${M} icon="lock" title="Penutupan Biaya Produksi" sub="Selisih biaya aktual dan biaya standar tiap fiscal period menjadi Varians Produksi."><button className="btn" onClick=${reset}><${Icon} name="hist" size=${15} /> Reset Simulasi</button><//>
  <div className="card"><div className="toolbar"><${Select} variant="toolbar" value="2026" options=${[{ value: "2026", label: "Tahun Fiskal: 2026" }]} onChange=${() => {}} /><span className="tspace" /><span className="count"><b>${rows.filter((r) => r.s === "Ditutup").length}</b> dari 12 fiscal period ditutup</span></div>
  <div className="tw"><table className="grid reg" style=${{ minWidth: 980 }}><thead><tr><th style=${{ width: 150 }}>Fiscal Period</th><th style=${{ width: 150 }}>Status</th><th className="num">Biaya Standar</th><th className="num">Biaya Aktual</th><th className="num">Varians</th><th style=${{ width: 160 }}>Journal</th><th className="ra" style=${{ width: 48 }} /></tr></thead>
  <tbody>${rows.map(({ p, s, f }) => html`<tr key=${p} onClick=${() => go("tutup-" + p)}><td><a className="lab" href=${"#tutup-" + p}>${pname(p)}</a></td><td><${Badge} s=${s} /></td>${cell(f, (x) => html`<${Mny} n=${x.S} />`)}${cell(f, (x) => html`<${Mny} n=${x.A} />`)}${cell(f, (x) => html`<b><${Mny} n=${x.V} /></b>`)}<td>${st.closed[p] ? html`<span className="lab">${st.closed[p].jv}</span>` : html`<${Dash} />`}</td><td className="acts ra"><span className="ract"><a className="iact" title="Lihat detail" href=${"#tutup-" + p}><${Icon} name="eye" size=${15} /></a></span></td></tr>`)}</tbody></table></div></div>`;
}

// ================================================================ one period
const card = (icon, title, sub, body) => html`<div className="card" style=${{ marginBottom: 14 }}><div className="card-h"><span className="ci"><${Icon} name=${icon} size=${15} /></span><div className="ct"><h3>${title}</h3>${sub ? html`<p>${sub}</p>` : null}</div></div>${body}</div>`;
const num = (cells) => cells.map((x, i) => html`<td key=${i} className="num">${x}</td>`);
const row = (cls, name, cells, d = "d1") => html`<tr className=${cls}><td className=${"stn " + d}><span className="stc"><span className="nm">${name}</span></span></td>${num(cells)}</tr>`;
const step = (title, cols) => html`<tr className="st-step"><td className="stn" colSpan=${cols}><span className="stc"><span className="nm">${title}</span></span></td></tr>`;
const linesTable = (f, body) => html`<div className="tw"><table className="grid stm" style=${{ minWidth: 700, tableLayout: "fixed" }}><colgroup><col />${f.lines.map((l) => html`<col key=${l.id} style=${{ width: 145 }} />`)}<col style=${{ width: 145 }} /></colgroup>
  <thead><tr><th>Alur</th>${f.lines.map((l) => html`<th key=${l.id} className="num"><${Idc} l=${l.label} n=${l.n} /></th>`)}<th className="num">Total</th></tr></thead><tbody>${body}</tbody></table></div>`;
const both = (f, k) => [...f.lines.map((l) => html`<${Mny} n=${l[k]} />`), html`<${Mny} n=${sum(f.lines, (l) => l[k])} />`];

function CloseFlow({ f }) {
  return linesTable(f, html`
    ${step("1 · Standar (sudah dibebankan dokumen produksi)", 4)}
    ${Object.entries(UNITS).map(([u, x]) => { const c = [...f.lines.map((l) => sum(f.docs.filter((d) => d.unit === u && d.line === l.id), stdOf)), sum(f.docs.filter((d) => d.unit === u), stdOf)]; return c[c.length - 1] ? html`<${Fragment} key=${u}>${row("", `${u} · ${x.n}`, c.map((v) => html`<${Mny} n=${v} />`))}<//>` : null; })}
    ${row("totrow st-res", "Biaya standar", both(f, "std"), "")}
    ${step("2 · Aktual (akun Jenis Biaya, semua Line)", 4)}
    ${f.costs.filter((c) => !c.draft).map((c) => html`<${Fragment} key=${c.k}>${row("", c.n, [...f.lines.map(() => ""), html`<${Mny} n=${c.amt} />`])}<//>`)}
    ${row("totrow st-res", "Biaya aktual", [...f.lines.map(() => ""), html`<${Mny} n=${f.A} />`], "")}
    ${step(`3 · Pembagian biaya aktual ke Line (sementara: ${ALLOC.label})`, 4)}
    ${row("", "Porsi", [...f.lines.map((l) => html`<span className="mono">${(l.pct * 100).toLocaleString("id-ID", { maximumFractionDigits: 2 })}%</span>`), html`<span className="mono">100%</span>`])}
    ${row("", "Biaya aktual", both(f, "actual"))}
    ${row("totrow st-res", "Varians (aktual − standar)", both(f, "variance"), "")}
  `);
}
function WipFlow({ f }) {
  return linesTable(f, html`
    ${step("1 · Arus WIP (nilai di buku, tidak diubah closing)", 4)}
    ${row("", "WIP awal", both(f, "open"))}
    ${row("", "Bahan masuk produksi (Stock Issue)", both(f, "issued"))}
    ${row("", "Biaya standar dibebankan", both(f, "std"))}
    ${row("", "Hasil (Production Issue ke Finish Goods)", both(f, "out"))}
    ${row("", "Beban Pemusnahan Produksi", both(f, "scrap"))}
    ${row("totrow st-res", "WIP akhir", both(f, "close"), "")}
    ${step("2 · Nilai bahan untuk hasil", 4)}
    ${row("", "WIP awal + bahan masuk − pemusnahan − WIP akhir", both(f, "material"))}
  `);
}
/** Two answers per Line: the same material and quantity, at the standard cost and at the actual one. */
function HppTable({ f }) {
  const g = (l, n) => (l.outQty ? html`<span className="mny">${perGr(n)}</span>` : html`<${Dash} />`);
  const tot = (k) => html`<td className="num"><${Mny} n=${sum(f.lines, (l) => l[k])} /></td>`;
  return html`<div className="tw"><table className="grid" style=${{ minWidth: 900 }}><thead><tr><th>Line</th><th className="num">Hasil (gr)</th><th className="num">Nilai Bahan</th><th className="num">Biaya Standar</th><th className="num">Biaya Aktual</th><th className="num">HPP Standar</th><th className="num">HPP Aktual</th><th className="num">Selisih</th><th className="num">Varians</th></tr></thead>
  <tbody>${f.lines.map((l) => html`<tr key=${l.id}><td><${Idc} l=${l.label} n=${l.n} /></td><td className="num"><span className="mono">${qty(l.outQty)}</span></td><td className="num"><${Mny} n=${l.material} /></td><td className="num"><${Mny} n=${l.std} /></td><td className="num"><${Mny} n=${l.actual} /></td><td className="num"><b>${g(l, l.hppStd)}</b></td><td className="num"><b>${g(l, l.hppAct)}</b></td><td className="num"><span className="dstack"><span className="d1">${g(l, l.hppAct - l.hppStd)}</span>${l.outQty ? html`<span className="d2">${(((l.hppAct - l.hppStd) / l.hppStd) * 100).toLocaleString("id-ID", { maximumFractionDigits: 2 })}%</span>` : null}</span></td><td className="num"><${Mny} n=${l.variance} /></td></tr>`)}</tbody>
  <tfoot><tr className="totrow"><td>Total</td><td />${tot("material")}${tot("std")}${tot("actual")}<td /><td /><td />${tot("variance")}</tr></tfoot></table></div>`;
}
function DocTab({ f }) {
  const [u, setU] = useState("");
  const list = f.docs.filter((d) => !u || d.unit === u);
  return html`<div className="card"><div className="toolbar"><${Select} variant="toolbar" value=${u} set=${Boolean(u)} ariaLabel="Filter Unit" options=${[{ value: "", label: "Unit: semua" }, ...Object.entries(UNITS).map(([k, x]) => ({ value: k, label: `${k} · ${x.n}` }))]} onChange=${setU} /><span className="tspace" /><span className="count"><b>${list.length}</b> dokumen · standar <b className="mono">${rp(sum(list, stdOf))}</b></span></div>
  <div className="tw"><table className="grid" style=${{ minWidth: 900 }}><thead><tr><th style=${{ width: 210 }}>Dokumen</th><th style=${{ width: 92 }}>Tanggal</th><th style=${{ width: 140 }}>Unit · Proses</th><th style=${{ width: 70 }}>Line</th><th className="num" style=${{ width: 100 }}>Qty (gr)</th><th className="num" style=${{ width: 90 }}>Rate</th><th className="num" style=${{ width: 130 }}>Standar</th><th>Keterangan</th></tr></thead>
  <tbody>${list.map((d) => html`<tr key=${d.no}><td><span className="lab">${d.no}</span></td><td>${fd(d.date)}</td><td><span className="lab">${d.unit}</span> ${d.proc}</td><td><span className="lab">${LINES.find((l) => l.id === d.line).label}</span></td><td className="num"><span className="mono">${qty(d.qty)}</span></td><td className="num">${rateOf(d) ? html`<${Mny} n=${rateOf(d)} />` : html`<${Dash} />`}</td><td className="num">${stdOf(d) ? html`<${Mny} n=${stdOf(d)} />` : html`<${Dash} />`}</td><td className="mut">${!firstProc(d) ? "bukan proses pertama Unit: tidak dibebankan" : d.rework ? "QC Balik, dikerjakan ulang" : ""}</td></tr>`)}</tbody></table></div></div>`;
}
function CostTab({ f, post }) {
  return html`<div className="card"><div className="tw"><table className="grid" style=${{ minWidth: 820 }}><thead><tr><th style=${{ width: 170 }}>Dokumen</th><th style=${{ width: 92 }}>Tanggal</th><th style=${{ width: 130 }}>Sumber</th><th>Jenis Biaya · Account</th><th style=${{ width: 90 }}>Status</th><th className="num" style=${{ width: 140 }}>Nilai</th><th style=${{ width: 100 }} /></tr></thead>
  <tbody>${f.costs.map((c) => html`<tr key=${c.no}><td><span className="lab">${c.no}</span></td><td>${fd(c.date)}</td><td>${c.src}</td><td>${c.n} <span className="lab">${c.acc}</span></td><td><${Badge} s=${c.draft ? "Draft" : "Diposting"} /></td><td className="num"><${Mny} n=${c.amt} /></td><td>${c.draft ? html`<button className="btn sm" onClick=${post}><${Icon} name="check" size=${14} /> Posting</button>` : null}</td></tr>`)}</tbody>
  <tfoot><tr className="totrow"><td colSpan=${5} style=${{ textAlign: "right" }}>Biaya aktual (diposting)</td><td className="num"><${Mny} n=${f.A} /></td><td /></tr></tfoot></table></div></div>`;
}
function ClosePage({ p, st, close, post }) {
  const [ask, setAsk] = useState(false);
  const s = periodState(p, st), c = st.closed[p];
  if (s === "Tanpa Aktivitas") return html`<${DocumentHeader} module=${M} trail=${[{ label: "Penutupan Biaya Produksi", href: "tutup" }]} icon="lock" title=${pname(p)} current=${pname(p)} tags=${html`<${Badge} s=${s} />`} /><div className="card"><${Empty} icon="file" title="Tanpa aktivitas" body="Tidak ada dokumen produksi maupun biaya pada fiscal period ini." /></div>`;
  const f = figures(p, st), checks = c ? null : checklist(p, st), can = checks?.every((x) => x.ok);
  return html`<${DocumentHeader} module=${M} trail=${[{ label: "Penutupan Biaya Produksi", href: "tutup" }]} icon="lock" title=${pname(p)} current=${pname(p)} tags=${html`<${Badge} s=${s} />`}>${can ? html`<button className="btn primary" onClick=${() => setAsk(true)}><${Icon} name="lock" size=${15} /> Tutup Biaya Produksi</button>` : null}<//>
  ${checks ? card(can ? "check" : "warn", "Syarat penutupan", `${checks.filter((x) => x.ok).length}/${checks.length} terpenuhi${pend(p) >= TODAY ? " · angka di bawah adalah proyeksi" : ""}`, html`<div className="tw"><table className="grid"><thead><tr><th style=${{ width: 40 }} /><th style=${{ width: 340 }}>Syarat</th><th>Hasil pemeriksaan</th></tr></thead><tbody>${checks.map((x) => html`<tr key=${x.t}><td><span className=${"mi sm " + (x.ok ? "t-ok" : "t-bad")}><${Icon} name=${x.ok ? "check" : "block"} size=${14} /></span></td><td className="pri">${x.t}</td><td className="mut">${x.d}</td></tr>`)}</tbody></table></div>`) : null}
  ${card("layers", "HPP per Gram tiap Line", "(nilai bahan + nilai biaya) ÷ qty hasil. Hasil = barang yang sudah dikirim lewat Production Issue.", html`<${HppTable} f=${f} />`)}
  ${card("calc", "Alur Penutupan", c ? `Ditutup ${fd(c.at)} · journal ${c.jv}` : "Standar dari dokumen produksi, aktual dari akun biaya.", html`<${CloseFlow} f=${f} />`)}
  ${card("book", c ? "Journal Penutupan" : "Journal yang akan dibuat", c ? c.no : `bertanggal ${fd(pend(p))}`, html`<div className="card-b"><${JournalTable} lines=${journalOf(f)} /></div>`)}
  <${FormTabs} tabs=${[
    { key: "w", label: "WIP per Line", icon: "layers", content: html`<div className="card"><${WipFlow} f=${f} /></div>` },
    { key: "d", label: "Dokumen Produksi", icon: "file", count: f.docs.length, content: html`<${DocTab} f=${f} />` },
    { key: "b", label: "Biaya Aktual", icon: "coin", count: f.costs.length, content: html`<${CostTab} f=${f} post=${post} />` },
  ]} />
  ${ask ? html`<${ConfirmDialog} wide icon="lock" tone="ok" title=${`Tutup Biaya Produksi ${pname(p)}?`} subject=${pname(p)} body=${`Varians ${rp(f.V)} dibebankan ke Varians Produksi. Nilai WIP, persediaan dan HPP yang sudah dijurnal tidak berubah. Stok tidak dikunci. Setelah ini dokumen produksi dan biaya bertanggal ${pname(p)} tidak bisa diposting, dan penutupan tidak bisa dibatalkan.`} confirmLabel="Ya, Tutup" onCancel=${() => setAsk(false)} onConfirm=${() => { close(p); setAsk(false); }}><${JournalTable} lines=${journalOf(f)} /><//>` : null}`;
}

// ================================================================ shell
function App() {
  const [st, setSt] = useState(initial || fresh()), [r, setR] = useState(location.hash.slice(1));
  useEffect(() => { try { localStorage.setItem(LS, JSON.stringify(st)); } catch {} }, [st]);
  useEffect(() => { const h = () => { setR(location.hash.slice(1)); document.getElementById("content")?.scrollTo(0, 0); }; addEventListener("hashchange", h); return () => removeEventListener("hashchange", h); }, []);
  useEffect(() => { document.body.classList.remove("no-sub"); }, []);
  const close = (p) => setSt((x) => ({ ...x, closed: { ...x.closed, [p]: { at: TODAY, jv: `JV/${p.slice(0, 4)}/${p.slice(5)}/0031`, no: `PBP/${p.slice(0, 4)}/${p.slice(5)}/0001` } } }));
  const post = () => setSt((x) => ({ ...x, posted: true }));
  const p = /^tutup-(\d{4}-\d{2})$/.exec(r)?.[1];
  const page = p && PERIODS.includes(p) ? html`<${ClosePage} key=${p} p=${p} st=${st} close=${close} post=${post} />` : html`<${CloseList} st=${st} reset=${() => setSt(fresh())} />`;
  return html`<div className="app"><header className="topbar"><div className="brand"><div className="brand-mark">ER</div><div className="brand-txt">ERP</div></div><div className="tb-spacer" /><div className="uchip-wrap"><div className="uchip"><div className="avatar">AD</div><b>Administrator</b></div></div></header>
  <div className="body"><nav className="rail"><div className="rail-mid" style=${{ paddingTop: 7 }}><a className="ri on" href="#tutup"><${Icon} name="build" size=${18} /><span className="ri-tip">Produksi</span></a></div></nav>
  <nav className="sub"><div className="sub-h"><div className="t"><h2>Produksi</h2><p>Sisi uang produksi: biaya, Standard Cost dan penutupan.</p></div></div><div className="sub-l">${[["Biaya", ["Tagihan Biaya", "Penutupan Biaya Produksi"]], ["Master Biaya", ["Standard Cost", "Jenis Biaya"]]].map(([g, l]) => html`<div className="grp" key=${g}><div className="grp-b on"><span className="dot" /><span className="gt">${g}</span></div><div className="grp-i">${l.map((n) => html`<a key=${n} className=${"leaf" + (n === "Penutupan Biaya Produksi" ? " on" : "")} href="#tutup"><span className="lt">${n}</span></a>`)}</div></div>`)}</div></nav>
  <main className="content" id="content"><div className="pad">${page}</div></main></div></div>`;
}
ReactDOM.createRoot(document.getElementById("root")).render(html`<${App} />`);
