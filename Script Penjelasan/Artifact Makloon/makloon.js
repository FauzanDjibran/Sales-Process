// ================================================================ form parts (src/components/ui/field.tsx, cancel-button.tsx, save-buttons.tsx)
const EditCtx = React.createContext(true);
function Field({ label, span = 6, required, locked, help, error, children }) {
  const edit = React.useContext(EditCtx);
  return html`<div className=${`fld f-${span}${span === 12 ? " full" : ""}`}><label><span className="lt">${label}</span>${edit && required ? html`<span className="req">*</span>` : null}${locked ? html`<span className="lockb">Terkunci</span>` : null}${edit && help && !error ? html`<span className="lh" title=${help}>${help}</span>` : null}</label>${children}${error ? html`<div className="err"><${Icon} name="warn" size=${11} />${error}</div>` : null}</div>`;
}
/** The form body of a document: header card and tabs, read-only text when not editing. */
const DocBody = ({ edit, children }) => html`<${EditCtx.Provider} value=${edit}><div className="fgrid solo"><div>${children}</div></div><//>`;
const NoteField = ({ edit, value, onChange, placeholder, span = 12 }) => html`<${Field} label="Catatan" span=${span}>${edit ? html`<textarea className="ta" rows=${2} value=${value ?? ""} placeholder=${placeholder} onChange=${(e) => onChange(e.target.value)} />` : value ? html`<div className="ro multi">${value}</div>` : html`<div className="ro multi nil opt">tidak diisi</div>`}<//>`;
const CancelLink = ({ to }) => html`<a className="btn" href=${"#" + to}><${Icon} name="back" size=${15} /> Batal</a>`;
// ================================================================ helpers
const fd = (s) => (s ? s.split("-").reverse().join("/") : "");
const qty = (x) => Number(x || 0).toLocaleString("id-ID", { maximumFractionDigits: 4 });
const rp = (n) => (n < 0 ? "-Rp " : "Rp ") + Math.abs(Math.round(n)).toLocaleString("id-ID");
const price = (n) => "Rp " + Number(n).toLocaleString("id-ID", { maximumFractionDigits: 6 });
const rp2 = (n) => "Rp " + Number(n).toLocaleString("id-ID", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const sum = (a, f) => a.reduce((t, x) => t + (f ? f(x) : x), 0);
const clone = (x) => JSON.parse(JSON.stringify(x));
const key = () => Math.random().toString(36).slice(2, 9);
const Dash = () => html`<span className="dash">—</span>`;
const Idc = ({ l, n }) => html`<span className="idc"><span className="lab">${l}</span><span className="nm">${n}</span></span>`;
const Mny = ({ n }) => html`<span className="mny">${rp(n)}</span>`;
const Qty = ({ n, u }) => html`<span className="qview"><span className="mny">${qty(n)}</span><span className="lab">${u}</span></span>`;
const TONE = { Draft: "s-warn", Diposting: "s-ok", Diterima: "s-ok", Dibatalkan: "s-mute", Ditutup: "s-ok", "Belum Dibayar": "t-warn", Sebagian: "t-info", Lunas: "s-ok", "Siap Ditutup": "t-info", "Belum Bisa Ditutup": "t-warn", Berjalan: "t-slate", "Tanpa Aktivitas": "s-mute", "Belum Dimulai": "s-mute", Sementara: "t-warn", Aktif: "s-ok", Nonaktif: "s-mute" };
const Badge = ({ s }) => html`<span className=${"bdg " + (TONE[s] || "s-mute")}>${s}</span>`;
const MONTH_N = ["Januari", "Februari", "Maret", "April", "Mei", "Juni", "Juli", "Agustus", "September", "Oktober", "November", "Desember"];
const pk = (d) => d.slice(0, 7);
const pname = (p) => MONTH_N[+p.slice(5, 7) - 1] + " " + p.slice(0, 4);
const pend = (p) => { const [y, m] = p.split("-").map(Number); return `${p}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, "0")}`; };
const PERIODS = Array.from({ length: 12 }, (_, i) => `2026-${String(i + 1).padStart(2, "0")}`);
class Refusal extends Error {}
const refuse = (m) => { throw new Refusal(m); };

// ================================================================ master data
const ACC = {
  "1.1.1.1": "Kas Besar", "1.1.1.2": "Bank BCA", "1.1.5.1": "Persediaan Bahan Baku", "1.1.5.2": "Persediaan Bahan Kemas", "1.1.5.4": "Persediaan Barang Jadi",
  "1.1.5.6": "WIP Makloon", "1.1.5.7": "WIP Non Makloon", "2.1.3.5": "Hutang Biaya Makloon", "5.1.2.1": "HPP Makloon", "5.1.2.2": "HPP Non Makloon",
  "5.1.3.1": "Beban Gaji Produksi", "5.1.3.2": "Beban Listrik Produksi", "5.1.3.3": "Beban Air Produksi", "5.1.3.4": "Beban Sewa Mesin", "5.1.3.5": "Beban Maintenance Mesin",
  "5.1.3.6": "Beban Transport Produksi", "5.1.3.9": "BOP Makloon Dibebankan", "6.1.9.1": "Beban Administrasi Bank",
};
/** How a Jenis Biaya Makloon reaches the books (M21). */
const CT_MODE = { bill: { n: "Lewat Tagihan", d: "menjadi Hutang Biaya Makloon, dibayar kemudian", tone: "t-vio" }, direct: { n: "Dibayar Langsung", d: "dari Kas & Bank lewat Pengeluaran Biaya", tone: "t-info" } };
const BOP_APPLIED = "5.1.3.9", PAYABLE = "2.1.3.5", BANK_FEE = "6.1.9.1";
const CATS = { BB: { n: "Bahan Baku", acc: "1.1.5.1" }, BK: { n: "Bahan Kemas", acc: "1.1.5.2" }, BJ: { n: "Barang Jadi", acc: "1.1.5.4" } };
const CUST = { "C-0001": "PT Cantika Kosmetik Indonesia", "C-0002": "CV Ayu Beauty Care", "C-0003": "PT Glow Nusantara" };
/** The issued Delivery Orders a makloon Delivery Note is made from: one standing order per customer. */
const DOS = [{ no: "DO/2026/10/0001", co: "POC/2026/09/0001", so: "SO/2026/09/0001", cust: "C-0001" }, { no: "DO/2026/10/0002", co: "POC/2026/09/0002", so: "SO/2026/09/0002", cust: "C-0002" }, { no: "DO/2026/10/0003", co: "POC/2026/10/0001", so: "SO/2026/10/0001", cust: "C-0003" }];
const doOf = (cust) => DOS.find((x) => x.cust === cust);
const WH = { GBB: "Gudang Bahan Baku", GBJ: "Gudang Barang Jadi" };
const CASH = { KAS: { n: "Kas Besar", acc: "1.1.1.1" }, BCA: { n: "Bank BCA", acc: "1.1.1.2" } };
const UOMS = { KG: "Kilogram", PCS: "Pieces" };

function baseData() {
  const items = {
    "BB-GLY": { n: "Gliserin", cat: "BB", u: "KG" }, "BB-ALO": { n: "Ekstrak Aloe Vera", cat: "BB", u: "KG" }, "BB-NIA": { n: "Niacinamide", cat: "BB", u: "KG" },
    "BB-SLS": { n: "Sodium Laureth Sulfate", cat: "BB", u: "KG" }, "BB-PFM": { n: "Parfum Floral", cat: "BB", u: "KG" },
    "BK-B30": { n: "Botol Serum 30 ml", cat: "BK", u: "PCS" }, "BK-B100": { n: "Botol Lotion 100 ml", cat: "BK", u: "PCS" }, "BK-P80": { n: "Botol Pump 80 ml", cat: "BK", u: "PCS" }, "BK-DUS": { n: "Dus Lipat", cat: "BK", u: "PCS" },
    "BJ-SRM30": { n: "Serum Wajah Niacinamide 30 ml", cat: "BJ", u: "PCS", fg: true, grp: 1 }, "BJ-LTN100": { n: "Hand Body Lotion 100 ml", cat: "BJ", u: "PCS", fg: true, grp: 1 },
    "BJ-SBN80": { n: "Sabun Cair Wajah 80 ml", cat: "BJ", u: "PCS", fg: true, grp: 2 }, "BJ-TNR100": { n: "Toner Wajah 100 ml", cat: "BJ", u: "PCS" },
  };
  const lots = [
    ["GLY-2609-01", "BB-GLY", 150, "2027-09-30", 32000], ["GLY-2610-02", "BB-GLY", 100, "2027-12-31", 33500], ["ALO-2609-01", "BB-ALO", 60, "2027-03-31", 185000],
    ["NIA-2608-01", "BB-NIA", 20, "2028-08-31", 620000], ["SLS-2609-01", "BB-SLS", 120, "2028-01-31", 28500], ["PFM-2609-01", "BB-PFM", 30, "2027-06-30", 410000],
    ["B30-2609-01", "BK-B30", 15000, "", 2150], ["B100-2609-01", "BK-B100", 12000, "", 1850], ["P80-2609-01", "BK-P80", 9000, "", 2400], ["DUS-2609-01", "BK-DUS", 30000, "", 450],
  ].map(([no, item, q, exp, price], i) => ({ id: i + 1, no, item, wh: "GBB", qty: q, exp, price }));
  const pool = {};
  for (const l of lots) { const p = (pool[l.item] ??= { Q: 0, V: 0 }); p.Q += l.qty; p.V += l.qty * l.price; delete l.price; }
  return {
    today: "2026-10-01", items, lots, pool,
    groups: [{ id: 1, code: "mhg.0001", label: "MKL", n: "Makloon", u: "PCS", wip: "1.1.5.6", hpp: "5.1.2.1", active: true }, { id: 2, code: "mhg.0002", label: "NMK", n: "Non Makloon", u: "PCS", wip: "1.1.5.7", hpp: "5.1.2.2", active: true }],
    costTypes: [["GAJI", "Gaji Produksi", "5.1.3.1", "bill"], ["LSTR", "Listrik Produksi", "5.1.3.2", "bill"], ["AIR", "Air Produksi", "5.1.3.3", "bill"], ["SEWA", "Sewa Mesin", "5.1.3.4", "bill"], ["MNT", "Maintenance Mesin", "5.1.3.5", "direct"], ["TRSP", "Transport Produksi", "5.1.3.6", "direct"]].map(([label, n, acc, mode], i) => ({ id: i + 1, code: "mct." + String(i + 1).padStart(4, "0"), label, n, acc, mode, active: true })),
    cash: { KAS: 25000000, BCA: 500000000 },
    issues: [], receipts: [], bills: [], dns: [], pays: [], journals: [], closes: {}, hist: {}, seq: {}, nid: 100,
  };
}
const ITEM = (c) => S.items[c];
const itemName = (c) => ITEM(c)?.n ?? c;
const groupOf = (id) => S.groups.find((g) => g.id === id);
const ctOf = (id) => S.costTypes.find((c) => c.id === id);
const AccCell = ({ a }) => html`<${Idc} l=${a} n=${ACC[a]} />`;
const ItemCell = ({ c }) => html`<${Idc} l=${c} n=${itemName(c)} />`;

// ================================================================ engine (the rules of Makloon-Akhir-Bulan.md)
const nextNo = (pfx, date) => { const k = `${pfx}/${date.slice(0, 4)}/${date.slice(5, 7)}`; S.seq[k] = (S.seq[k] || 0) + 1; return `${k}/${String(S.seq[k]).padStart(4, "0")}`; };
const nid = () => ++S.nid;
const log = (no, what) => (S.hist[no] ??= []).push({ what, at: S.today });
const closedOn = (d) => S.closes[pk(d)];
function holdPeriod(d, what) {
  if (!d) refuse("Tanggal wajib diisi.");
  if (d > S.today) refuse("Tanggal tidak boleh melewati hari ini.");
  if (what && closedOn(d)) refuse(`Fiscal period ${pname(pk(d))} sudah ditutup HPP Makloon. ${what} bertanggal di period itu tidak bisa diposting.`);
}
function journal(date, src, desc, lines) {
  const ls = lines.filter((l) => Math.round(l.d || 0) || Math.round(l.c || 0)).map((l) => ({ acc: l.acc, d: Math.round(l.d || 0), c: Math.round(l.c || 0), desc: l.desc ?? desc }));
  if (!ls.length) return null;
  if (sum(ls, (l) => l.d) !== sum(ls, (l) => l.c)) refuse("Journal tidak seimbang.");
  const no = nextNo("JV", date);
  S.journals.push({ no, date, src, desc, lines: ls });
  return no;
}
const lotsOf = (wh, item) => S.lots.filter((l) => l.wh === wh && l.item === item && l.qty > 0).sort((a, b) => (a.exp || "9999").localeCompare(b.exp || "9999") || a.id - b.id);
function fefo(wh, item, q, base = []) {
  const picks = []; let left = q;
  for (const l of lotsOf(wh, item)) { const t = Math.min(left, l.qty); if (t > 0) { picks.push({ lot: l.id, q: t }); left -= t; } }
  return picks.length ? picks : base;
}
// ---- Pemakaian Bahan
function saveIssue(f, id) {
  if (!f.grp) refuse("Kelompok HPP wajib dipilih.");
  if (!f.lines.length) refuse("Tambahkan barang yang dipakai.");
  for (const l of f.lines) { if (!l.item) refuse("Pilih barang di setiap baris."); if (!(Number(l.qty) > 0)) refuse(`Qty ${l.item} wajib lebih dari 0.`); }
  if (new Set(f.lines.map((l) => l.item)).size < f.lines.length) refuse("Satu barang hanya sekali dalam satu dokumen.");
  const data = { date: f.date, wh: f.wh, grp: f.grp, note: f.note, lines: f.lines.map((l) => ({ key: l.key, item: l.item, qty: Number(l.qty), picks: l.picks.filter((p) => Number(p.q) > 0).map((p) => ({ lot: p.lot, q: Number(p.q) })) })) };
  if (id) { const d = S.issues.find((x) => x.id === id); Object.assign(d, data); log(d.no, "Draft diubah"); return d; }
  const d = { id: nid(), no: nextNo("MKI", f.date), status: "Draft", ...data, value: 0 };
  S.issues.push(d); log(d.no, "Draft dibuat"); return d;
}
function postIssue(id) {
  const d = S.issues.find((x) => x.id === id);
  if (d.status !== "Draft") refuse("Hanya Draft yang bisa diposting.");
  holdPeriod(d.date, "Pemakaian Bahan");
  for (const l of d.lines) {
    const picked = sum(l.picks, (p) => p.q);
    if (Math.abs(picked - l.qty) > 1e-9) refuse(`${l.item}: lot baru terisi ${qty(picked)} dari ${qty(l.qty)} ${ITEM(l.item).u}.`);
    for (const p of l.picks) { const lot = S.lots.find((x) => x.id === p.lot); if (!lot || lot.qty + 1e-9 < p.q) refuse(`Stok ${lot?.no ?? "lot"} tinggal ${qty(lot?.qty ?? 0)} ${ITEM(l.item).u}, diminta ${qty(p.q)}.`); }
  }
  const byCat = {};
  for (const l of d.lines) {
    l.value = 0;
    for (const p of l.picks) {
      const pool = S.pool[l.item], lot = S.lots.find((x) => x.id === p.lot);
      const v = Math.abs(p.q - pool.Q) < 1e-9 ? pool.V : Math.round((pool.V * p.q) / pool.Q);
      pool.Q -= p.q; pool.V -= v; lot.qty = Math.round((lot.qty - p.q) * 1e6) / 1e6; p.v = v; l.value += v;
    }
    const acc = CATS[ITEM(l.item).cat].acc; byCat[acc] = (byCat[acc] || 0) + l.value;
  }
  d.value = sum(d.lines, (l) => l.value);
  const g = groupOf(d.grp);
  d.jv = journal(d.date, d.no, `Pemakaian bahan ${g.n} ${d.no}`, [{ acc: g.wip, d: d.value }, ...Object.entries(byCat).map(([acc, v]) => ({ acc, c: v }))]);
  d.status = "Diposting"; log(d.no, "Diposting"); return d;
}
// ---- Penerimaan Barang Jadi
function saveReceipt(f, id) {
  if (!f.lines.length) refuse("Tambahkan barang jadi yang diterima.");
  for (const l of f.lines) { if (!l.item) refuse("Pilih barang jadi di setiap baris."); if (!(Number(l.qty) > 0)) refuse(`Qty ${l.item} wajib lebih dari 0.`); if (l.lot && S.lots.some((x) => x.no === l.lot.trim())) refuse(`No. Stok ${l.lot} sudah ada.`); }
  const data = { date: f.date, wh: f.wh, note: f.note, lines: f.lines.map((l) => ({ key: l.key, item: l.item, qty: Number(l.qty), lot: (l.lot || "").trim(), exp: l.exp || "" })) };
  if (id) { const d = S.receipts.find((x) => x.id === id); Object.assign(d, data); log(d.no, "Draft diubah"); return d; }
  const d = { id: nid(), no: nextNo("MKR", f.date), status: "Draft", ...data };
  S.receipts.push(d); log(d.no, "Draft dibuat"); return d;
}
function receiveReceipt(id) {
  const d = S.receipts.find((x) => x.id === id);
  if (d.status !== "Draft") refuse("Hanya Draft yang bisa diterima.");
  holdPeriod(d.date, "Penerimaan Barang Jadi");
  d.lines.forEach((l, i) => {
    const it = ITEM(l.item);
    if (!it.fg) refuse(`${l.item} bukan Barang Jadi Makloon.`);
    if (groupOf(it.grp).u !== it.u) refuse(`Satuan ${l.item} tidak sama dengan satuan kelompoknya.`);
    const no = l.lot || `${d.no}-${i + 1}`;
    if (S.lots.some((x) => x.no === no)) refuse(`No. Stok ${no} sudah ada.`);
    l.lot = no; l.grp = it.grp;
    S.lots.push({ id: nid(), no, item: l.item, wh: d.wh, qty: l.qty, exp: l.exp });
    const pool = (S.pool[l.item] ??= { Q: 0, V: 0 }); pool.Q += l.qty; // nilai 0: V tetap 0
  });
  d.status = "Diterima"; log(d.no, "Diterima"); return d;
}
// ---- Tagihan Biaya Makloon
function saveBill(f, id) {
  if (!f.lines.length) refuse("Tambahkan baris biaya.");
  for (const l of f.lines) { if (!l.ct) refuse("Pilih Jenis Biaya di setiap baris."); if (ctOf(l.ct).mode !== "bill") refuse(`${ctOf(l.ct).n} dibayar langsung lewat Pengeluaran Biaya, bukan lewat tagihan.`); if (!(Number(l.amt) > 0)) refuse("Jumlah wajib lebih dari 0."); }
  const data = { date: f.date, payee: f.payee, ref: f.ref, note: f.note, lines: f.lines.map((l) => ({ key: l.key, ct: l.ct, desc: l.desc, amt: Math.round(Number(l.amt)) })) };
  data.total = sum(data.lines, (l) => l.amt);
  if (id) { const d = S.bills.find((x) => x.id === id); Object.assign(d, data); log(d.no, "Draft diubah"); return d; }
  const d = { id: nid(), no: nextNo("MKB", f.date), status: "Draft", paid: 0, ...data };
  S.bills.push(d); log(d.no, "Draft dibuat"); return d;
}
function postBill(id) {
  const d = S.bills.find((x) => x.id === id);
  if (d.status !== "Draft") refuse("Hanya Draft yang bisa diposting.");
  holdPeriod(d.date, "Tagihan Biaya Makloon");
  d.jv = journal(d.date, d.no, `Tagihan Biaya Makloon ${d.no}${d.payee ? " · " + d.payee : ""}`, [...d.lines.map((l) => ({ acc: ctOf(l.ct).acc, d: l.amt, desc: l.desc || ctOf(l.ct).n })), { acc: PAYABLE, c: d.total }]);
  d.status = "Diposting"; log(d.no, "Diposting"); return d;
}
const billState = (b) => (b.status !== "Diposting" ? null : b.paid >= b.total ? "Lunas" : b.paid > 0 ? "Sebagian" : "Belum Dibayar");
// ---- Pengeluaran Biaya: biaya yang dibayar langsung, dan pelunasan Tagihan Biaya Makloon (M21)
function directCostRefusal(l) {
  if (!l.ct) return "Pilih Jenis Biaya di setiap baris biaya.";
  if (ctOf(l.ct).mode !== "direct") return `${ctOf(l.ct).n} dibebankan lewat Tagihan Biaya Makloon, bukan Pengeluaran Biaya.`;
  if (!(Number(l.amt) > 0)) return "Jumlah biaya wajib lebih dari 0.";
  return null;
}
function savePay(f, id) {
  if (!f.cash) refuse("Pilih Kas & Bank.");
  if (!f.costs.length && !f.lines.length) refuse("Tambahkan biaya langsung atau pilih tagihan yang dibayar.");
  for (const l of f.costs) { const why = directCostRefusal(l); if (why) refuse(why); }
  for (const l of f.lines) if (!(Number(l.amt) > 0)) refuse("Dibayar wajib lebih dari 0.");
  const data = { date: f.date, cash: f.cash, payee: f.payee, ref: f.ref, note: f.note, fee: Math.round(Number(f.fee) || 0), costs: f.costs.map((l) => ({ key: l.key, ct: l.ct, desc: l.desc, amt: Math.round(Number(l.amt)) })), lines: f.lines.map((l) => ({ bill: l.bill, amt: Math.round(Number(l.amt)) })) };
  data.costTotal = sum(data.costs, (l) => l.amt); data.billTotal = sum(data.lines, (l) => l.amt); data.total = data.costTotal + data.billTotal;
  if (id) { const d = S.pays.find((x) => x.id === id); Object.assign(d, data); log(d.no, "Draft diubah"); return d; }
  const d = { id: nid(), no: nextNo("MKP", f.date), status: "Draft", ...data };
  S.pays.push(d); log(d.no, "Draft dibuat"); return d;
}
function postPay(id) {
  const d = S.pays.find((x) => x.id === id);
  if (d.status !== "Draft") refuse("Hanya Draft yang bisa diposting.");
  holdPeriod(d.date, d.costs.length ? "Pengeluaran Biaya berisi biaya langsung" : null);
  for (const l of d.costs) { const why = directCostRefusal(l); if (why) refuse(why); }
  for (const l of d.lines) { const b = S.bills.find((x) => x.id === l.bill); if (b.status !== "Diposting") refuse(`${b.no} belum diposting.`); if (b.date > d.date) refuse(`Pembayaran tidak boleh sebelum tanggal ${b.no}.`); if (l.amt > b.total - b.paid) refuse(`${b.no}: dibayar ${rp(l.amt)} melebihi sisa ${rp(b.total - b.paid)}.`); }
  const out = d.total + d.fee;
  if (S.cash[d.cash] < out) refuse(`Saldo ${CASH[d.cash].n} tidak mencukupi: ${rp(S.cash[d.cash])}, dibutuhkan ${rp(out)}.`);
  d.jv = journal(d.date, d.no, `Pengeluaran Biaya ${d.no}${d.payee ? " · " + d.payee : ""}`, [...d.costs.map((l) => ({ acc: ctOf(l.ct).acc, d: l.amt, desc: l.desc || ctOf(l.ct).n })), ...d.lines.map((l) => { const b = S.bills.find((x) => x.id === l.bill); return { acc: PAYABLE, d: l.amt, desc: `Pelunasan ${b.no}${b.payee ? " · " + b.payee : ""}` }; }), { acc: BANK_FEE, d: d.fee, desc: "Biaya bank" }, { acc: CASH[d.cash].acc, c: out }]);
  for (const l of d.lines) { const b = S.bills.find((x) => x.id === l.bill); b.paid += l.amt; log(b.no, `Dibayar ${rp(l.amt)} · ${d.no}`); }
  S.cash[d.cash] -= out; d.status = "Diposting"; log(d.no, "Diposting"); return d;
}
function cancelDoc(list, id, reason) {
  const d = S[list].find((x) => x.id === id);
  if (d.status !== "Draft") refuse("Hanya Draft yang bisa dibatalkan.");
  if (!reason?.trim()) refuse("Alasan pembatalan wajib diisi.");
  d.status = "Dibatalkan"; d.reason = reason.trim(); log(d.no, "Dibatalkan · " + d.reason); return d;
}
// ---- Delivery Note (Persediaan): barang jadi makloon keluar tanpa nilai, tanpa journal (M18)
function saveDn(f, id) {
  if (!f.cust) refuse("Delivery Order wajib dipilih.");
  if (!f.lines.length) refuse("Tambahkan barang yang dikirim.");
  for (const l of f.lines) { if (!l.item) refuse("Pilih barang di setiap baris."); if (!(Number(l.qty) > 0)) refuse(`Qty ${l.item} wajib lebih dari 0.`); }
  if (new Set(f.lines.map((l) => l.item)).size < f.lines.length) refuse("Satu barang hanya sekali dalam satu dokumen.");
  const data = { date: f.date, wh: f.wh, cust: f.cust, note: f.note, lines: f.lines.map((l) => ({ key: l.key, item: l.item, qty: Number(l.qty), picks: l.picks.filter((p) => Number(p.q) > 0).map((p) => ({ lot: p.lot, q: Number(p.q) })) })) };
  if (id) { const d = S.dns.find((x) => x.id === id); Object.assign(d, data); log(d.no, "Draft diubah"); return d; }
  const d = { id: nid(), no: nextNo("SJ", f.date), status: "Draft", ...data };
  S.dns.push(d); log(d.no, "Draft dibuat"); return d;
}
function postDn(id) {
  const d = S.dns.find((x) => x.id === id);
  if (d.status !== "Draft") refuse("Hanya Draft yang bisa diposting.");
  holdPeriod(d.date, "Delivery Note berisi barang jadi makloon");
  for (const l of d.lines) {
    const picked = sum(l.picks, (p) => p.q);
    if (Math.abs(picked - l.qty) > 1e-9) refuse(`${l.item}: lot baru terisi ${qty(picked)} dari ${qty(l.qty)} ${ITEM(l.item).u}.`);
    for (const p of l.picks) { const lot = S.lots.find((x) => x.id === p.lot); if (!lot || lot.qty + 1e-9 < p.q) refuse(`Stok ${lot?.no ?? "lot"} tinggal ${qty(lot?.qty ?? 0)} ${ITEM(l.item).u}, diminta ${qty(p.q)}.`); }
  }
  for (const l of d.lines) for (const p of l.picks) {
    const lot = S.lots.find((x) => x.id === p.lot);
    lot.qty = Math.round((lot.qty - p.q) * 1e6) / 1e6; S.pool[l.item].Q -= p.q; // nilai 0: V tidak bergerak
  }
  d.status = "Diposting"; log(d.no, "Diposting"); return d;
}

// ---- Penutupan HPP Makloon per fiscal period: biaya produksi → persediaan → HPP (M16, M17)
/** Share `total` over rows by weight; the heaviest absorbs the remainder. */
function share(total, rows, w) {
  const tw = sum(rows, w); if (!tw) return rows.map(() => 0);
  const out = rows.map((r) => Math.floor((total * w(r)) / tw));
  const big = rows.reduce((b, r, i) => (w(r) > w(rows[b]) ? i : b), 0);
  out[big] += total - sum(out); return out;
}
const prevP = (p) => PERIODS[PERIODS.indexOf(p) - 1];
/**
 * typed: WIP Akhir per kelompok, the one figure the user types at the close (M22);
 * Bahan Terpakai = WIP Tersedia − WIP Akhir. Not typed, a kelompok with barang jadi uses all
 * its WIP (the estimate of an open period); one without barang jadi carries all of it.
 */
function figures(p, typed = {}) {
  const inP = (d) => pk(d.date) === p;
  const issues = S.issues.filter((d) => d.status === "Diposting" && inP(d)), bills = S.bills.filter((d) => d.status === "Diposting" && inP(d)), receipts = S.receipts.filter((d) => d.status === "Diterima" && inP(d)), dns = S.dns.filter((d) => d.status === "Diposting" && inP(d));
  const pays = S.pays.filter((d) => d.status === "Diposting" && inP(d) && d.costs.length);
  const bopBill = sum(bills, (b) => b.total), bopDirect = sum(pays, (d) => d.costTotal), bop = bopBill + bopDirect;
  // The end of the period before, closed or as it stands: each finished good's pool, each kelompok's WIP.
  const before = prevP(p) ? periodFigures(prevP(p)) : null;
  const open = before ? Object.fromEntries(before.items.map((i) => [i.c, { Q: i.endQ, V: i.endV }])) : {};
  const wipOpen = before ? Object.fromEntries(before.rows.map((r) => [r.g.id, r.wipEnd])) : {};
  const rows = S.groups.map((g) => {
    const issued = sum(issues.filter((d) => d.grp === g.id), (d) => d.value), q = sum(receipts.flatMap((d) => d.lines).filter((l) => l.grp === g.id), (l) => l.qty);
    const wo = wipOpen[g.id] ?? 0, avail = wo + issued, t = typed[g.id];
    const used = !q ? 0 : t == null ? avail : avail - Math.round(t);
    return { g, wipOpen: wo, issued, avail, used, wipEnd: avail - used, typed: t != null, q };
  });
  share(bop, rows, (r) => r.q).forEach((v, i) => { rows[i].bop = v; });
  const items = [];
  for (const r of rows) {
    r.cost = r.used + r.bop; r.unit = r.q ? r.cost / r.q : null;
    const its = Object.entries(S.items).filter(([, it]) => it.grp === r.g.id).map(([c]) => {
      const o = open[c] ?? { Q: 0, V: 0 };
      return { c, grp: r.g.id, openQ: o.Q, openV: o.V, prod: sum(receipts.flatMap((d) => d.lines).filter((l) => l.item === c), (l) => l.qty), sold: sum(dns.flatMap((d) => d.lines).filter((l) => l.item === c), (l) => l.qty) };
    });
    share(r.cost, its, (i) => i.prod).forEach((v, k) => { its[k].cost = v; });
    for (const i of its) {
      i.avQ = i.openQ + i.prod; i.avV = i.openV + i.cost;
      i.hpp = !i.sold ? 0 : Math.abs(i.sold - i.avQ) < 1e-9 ? i.avV : Math.round((i.avV * i.sold) / i.avQ);
      i.endQ = i.avQ - i.sold; i.endV = i.avV - i.hpp;
    }
    r.items = its.filter((i) => i.openQ || i.prod || i.sold);
    for (const k of ["openQ", "openV", "avQ", "avV", "sold", "endQ", "endV"]) r[k] = sum(r.items, (i) => i[k]);
    r.hpp = sum(r.items, (i) => i.hpp);
    items.push(...r.items);
  }
  const live = rows.filter((r) => r.g.active || r.avail || r.q || r.openQ);
  const tot = (k) => sum(live, (r) => r[k]);
  return { p, issues, bills, receipts, dns, pays, bop, bopBill, bopDirect, wipOpen: tot("wipOpen"), issued: tot("issued"), avail: tot("avail"), used: tot("used"), wipEnd: tot("wipEnd"), tq: tot("q"), cost: tot("cost"), sold: tot("sold"), hpp: tot("hpp"), openV: tot("openV"), endQ: tot("endQ"), endV: tot("endV"), rows: live, items };
}
const costPays = () => S.pays.filter((d) => d.costs.length);
const hasActivity = (p) => [...S.issues, ...S.receipts, ...S.bills, ...S.dns, ...costPays()].some((d) => pk(d.date) === p && d.status !== "Dibatalkan");
function checklist(p) {
  const f = figures(p), drafts = [...S.issues, ...S.receipts, ...S.bills, ...S.dns, ...costPays()].filter((d) => d.status === "Draft" && pk(d.date) === p);
  const prev = PERIODS.filter((x) => x < p && hasActivity(x) && !S.closes[x]);
  const off = f.items.filter((i) => Math.abs((S.pool[i.c]?.Q ?? 0) - i.endQ - laterNet(i.c, p)) > 1e-9);
  return [
    { ok: pend(p) < S.today, t: "Fiscal period sudah berakhir", d: pend(p) < S.today ? `Berakhir ${fd(pend(p))}` : `Baru berakhir ${fd(pend(p))}` },
    { ok: !prev.length, t: "Fiscal period sebelumnya sudah ditutup", d: prev.length ? `Belum ditutup: ${prev.map(pname).join(", ")}` : "Tidak ada yang tertinggal" },
    { ok: !drafts.length, t: "Tidak ada Draft bertanggal di period ini", d: drafts.length ? drafts.map((d) => d.no).join(", ") : "Dokumen Makloon, Pengeluaran Biaya dan Delivery Note barang jadi makloon sudah diposting atau dibatalkan" },
    { ok: f.tq > 0, t: "Ada barang jadi yang diterima", d: f.tq ? `${qty(f.tq)} PCS dari ${f.receipts.length} Penerimaan Barang Jadi` : "Belum ada Penerimaan Barang Jadi di period ini" },
    { ok: !off.length, t: "Qty persediaan cocok dengan stok", d: off.length ? off.map((i) => i.c).join(", ") : "Awal + hasil − terjual sama dengan stok tiap barang jadi" },
    { ok: true, t: "Account lengkap", d: "Persediaan Barang Jadi, WIP dan HPP tiap kelompok, Hutang Biaya Makloon, BOP Makloon Dibebankan" },
  ];
}
/** Qty that moved after p: what the pool holds now less the end of p. */
function laterNet(c, p) {
  const after = (d) => pk(d.date) > p;
  return sum(S.receipts.filter((d) => d.status === "Diterima" && after(d)).flatMap((d) => d.lines).filter((l) => l.item === c), (l) => l.qty) - sum(S.dns.filter((d) => d.status === "Diposting" && after(d)).flatMap((d) => d.lines).filter((l) => l.item === c), (l) => l.qty);
}
/** typed: WIP Akhir per kelompok id, required wherever barang jadi took material; note: what it rests on (M22). */
function closePeriod(p, typed = {}, note = "") {
  if (S.closes[p]) refuse(`${pname(p)} sudah ditutup.`);
  const bad = checklist(p).find((c) => !c.ok);
  if (bad) refuse(`${bad.t}: ${bad.d}.`);
  const f = figures(p, typed);
  for (const r of f.rows) {
    if (!r.q || !r.avail) continue; // nothing to type: all of it carries, or there is none
    if (!r.typed || !Number.isFinite(Number(typed[r.g.id]))) refuse(`${r.g.n}: WIP Akhir wajib diisi (isi 0 bila seluruh bahan terpakai).`);
    if (r.wipEnd < 0) refuse(`${r.g.n}: WIP Akhir tidak boleh negatif.`);
    if (r.wipEnd > r.avail) refuse(`${r.g.n}: WIP Akhir ${rp(r.wipEnd)} melebihi bahan tersedia ${rp(r.avail)}.`);
  }
  if (!note.trim()) refuse("Catatan Penutupan wajib diisi: dasar angka WIP Akhir.");
  const date = pend(p), no = nextNo("MKH", date), pers = CATS.BJ.acc, per = pname(p);
  const jv = journal(date, no, `Penutupan HPP Makloon ${per}`, [
    ...f.rows.map((r) => ({ acc: pers, d: r.cost, desc: `Biaya produksi ${r.g.n} ${per}` })),
    ...f.rows.map((r) => ({ acc: r.g.wip, c: r.used, desc: `Bahan terpakai ${r.g.n} ${per}` })),
    { acc: BOP_APPLIED, c: f.bop, desc: `BOP Makloon ${per}` },
    ...f.rows.map((r) => ({ acc: r.g.hpp, d: r.hpp, desc: `HPP ${r.g.n} ${per}` })),
    ...f.rows.map((r) => ({ acc: pers, c: r.hpp, desc: `Barang jadi ${r.g.n} terjual ${per}` })),
  ]);
  for (const i of f.items) (S.pool[i.c] ??= { Q: 0, V: 0 }).V += i.cost - i.hpp;
  const { issues, bills, receipts, dns, pays, ...keep } = f;
  S.closes[p] = { ...keep, no, date, at: S.today, jv, note: note.trim(), rows: f.rows.map(({ g, items, ...r }) => ({ ...r, grp: g.id, items })) };
  log(no, "Ditutup"); return S.closes[p];
}
function periodState(p) {
  if (S.closes[p]) return "Ditutup";
  if (p === pk(S.today)) return "Berjalan";
  if (p > pk(S.today)) return "Belum Dimulai";
  if (!hasActivity(p)) return "Tanpa Aktivitas";
  return checklist(p).every((c) => c.ok) ? "Siap Ditutup" : "Belum Bisa Ditutup";
}
/** What the period says, closed or as it stands. */
function periodFigures(p) {
  const c = S.closes[p];
  if (!c) return figures(p);
  return { ...c, closed: c, rows: c.rows.map((r) => ({ ...r, g: groupOf(r.grp) })) };
}
// ---- master
function saveMaster(list, f, id) {
  if (!f.label?.trim() || !f.n?.trim()) refuse("Label dan Nama wajib diisi.");
  if (S[list].some((x) => x.id !== id && x.label.toUpperCase() === f.label.trim().toUpperCase())) refuse(`Label ${f.label} sudah dipakai.`);
  if (list === "groups") { if (!f.u || !f.wip || !f.hpp) refuse("Satuan, Account WIP dan Account HPP wajib dipilih."); }
  else { if (!f.acc) refuse("Account Beban wajib dipilih."); if (!CT_MODE[f.mode]) refuse("Cara Pembebanan wajib dipilih."); }
  const data = { ...f, label: f.label.trim().toUpperCase(), n: f.n.trim() };
  if (id) { Object.assign(S[list].find((x) => x.id === id), data); return id; }
  const pfx = list === "groups" ? "mhg." : "mct.", x = { id: S[list].length + 1, code: pfx + String(S[list].length + 1).padStart(4, "0"), active: true, ...data };
  S[list].push(x); return x.id;
}
const itemUsedFg = (c) => S.receipts.some((d) => d.status === "Diterima" && d.lines.some((l) => l.item === c));
function saveItemMakloon(c, fg, grp) {
  if (itemUsedFg(c)) refuse("Item ini sudah punya Penerimaan Barang Jadi; pengaturan Makloon terkunci.");
  if (fg && !grp) refuse("Pilih Kelompok HPP Makloon.");
  if (fg && groupOf(grp).u !== ITEM(c).u) refuse(`Satuan Dasar ${ITEM(c).u} tidak sama dengan satuan kelompok ${groupOf(grp).u}.`);
  Object.assign(S.items[c], { fg, grp: fg ? grp : null });
}

// ================================================================ seed: the books from 01/10/2026, through the same rules
/** stop = "YYYY-MM": the story stops before that month, so it and the months after it start empty. */
function seed(stop) {
  S = baseData();
  const on = (d) => { S.today = d; }, live = (d) => !stop || pk(d) < stop;
  const issue = (d, grp, lines, post = true) => { if (!live(d)) return; on(d); const x = saveIssue({ date: d, wh: "GBB", grp, note: "", lines: lines.map(([item, q]) => ({ key: key(), item, qty: q, picks: fefo("GBB", item, q) })) }); if (post) postIssue(x.id); };
  const recv = (d, lines) => { if (!live(d)) return; on(d); const x = saveReceipt({ date: d, wh: "GBJ", note: "", lines: lines.map(([item, q, exp]) => ({ key: key(), item, qty: q, lot: "", exp })) }); receiveReceipt(x.id); };
  const bill = (d, payee, ref, ct, amt, desc) => { if (!live(d)) return; on(d); const x = saveBill({ date: d, payee, ref, note: "", lines: [{ key: key(), ct, desc, amt }] }); postBill(x.id); return x.id; };
  const pay = (d, cash, lines, costs = [], payee = "", post = true) => { if (!live(d)) return; on(d); const x = savePay({ date: d, cash, payee, ref: "", note: "", fee: cash === "BCA" ? 6500 : 0, costs: costs.map(([ct, amt, desc]) => ({ key: key(), ct, amt, desc })), lines: lines.map(([bill, amt]) => ({ bill, amt })) }); if (post) postPay(x.id); };
  const sj = (d, cust, lines, post = true) => { if (!live(d)) return; on(d); const x = saveDn({ date: d, wh: "GBJ", cust, note: "", lines: lines.map(([item, q]) => ({ key: key(), item, qty: q, picks: fefo("GBJ", item, q) })) }); if (post) postDn(x.id); };
  const b = {};
  issue("2026-10-02", 1, [["BB-GLY", 35], ["BB-ALO", 14], ["BB-NIA", 3.2], ["BK-B30", 5000], ["BK-DUS", 5000]]);
  b.sewa = bill("2026-10-05", "CV Sinar Mesin", "INV/SM/1025", 4, 6000000, "Sewa mesin filling Oktober");
  pay("2026-10-05", "BCA", [[b.sewa, 6000000]]);
  issue("2026-10-06", 2, [["BB-SLS", 28], ["BB-GLY", 8], ["BB-PFM", 2], ["BK-P80", 3100], ["BK-DUS", 3100]]);
  recv("2026-10-08", [["BJ-SRM30", 2400, "2028-10-31"]]);
  pay("2026-10-12", "KAS", [], [[6, 850000, "Angkut bahan kemas ke pabrik"]], "Ekspedisi Cepat Jaya");
  issue("2026-10-09", 1, [["BB-GLY", 30], ["BB-PFM", 4], ["BK-B100", 4200], ["BK-DUS", 4200]]);
  recv("2026-10-15", [["BJ-SRM30", 2450, "2028-10-31"], ["BJ-LTN100", 2000, "2028-10-31"]]);
  sj("2026-10-16", "C-0001", [["BJ-SRM30", 2000]]);
  pay("2026-10-20", "KAS", [], [[5, 1950000, "Ganti seal mesin filling"]], "Bengkel Teknik Jaya");
  recv("2026-10-22", [["BJ-LTN100", 2050, "2028-10-31"], ["BJ-SBN80", 3020, "2028-10-31"]]);
  sj("2026-10-24", "C-0002", [["BJ-LTN100", 2500]]);
  sj("2026-10-24", "C-0001", [["BJ-SRM30", 1500]]);
  b.lst = bill("2026-10-27", "PLN", "5320 1188 7712", 2, 8740000, "Listrik pabrik Oktober");
  b.air = bill("2026-10-27", "PDAM Tirta", "PDAM-10-4471", 3, 1180000, "Air pabrik Oktober");
  pay("2026-10-28", "BCA", [[b.lst, 8740000], [b.air, 1180000]]);
  sj("2026-10-28", "C-0003", [["BJ-SBN80", 2200]]);
  b.gaji = bill("2026-10-31", "Gaji Oktober 2026", "", 1, 42500000, "Gaji karyawan produksi Oktober");
  pay("2026-10-31", "BCA", [[b.gaji, 42500000]]);
  issue("2026-11-03", 1, [["BB-GLY", 32], ["BB-ALO", 13], ["BB-NIA", 3], ["BK-B30", 4800], ["BK-DUS", 4800]]);
  if (live("2026-10-31")) {
    on("2026-11-04");
    closePeriod("2026-10", { 1: 3000000, 2: 0 }, "Hitung fisik 31/10: bahan serum Rp 3.000.000 masih di tangki mixing, terbawa ke November.");
  }
  b.sewa2 = bill("2026-11-05", "CV Sinar Mesin", "INV/SM/1125", 4, 6000000, "Sewa mesin filling November");
  pay("2026-11-05", "BCA", [[b.sewa2, 6000000]]);
  recv("2026-11-07", [["BJ-SRM30", 2300, "2028-11-30"]]);
  sj("2026-11-09", "C-0001", [["BJ-SRM30", 2500]]);
  issue("2026-11-10", 1, [["BB-GLY", 34], ["BB-PFM", 4.5], ["BK-B100", 4500], ["BK-DUS", 4500]]);
  issue("2026-11-12", 2, [["BB-SLS", 31], ["BB-GLY", 9], ["BB-PFM", 2.2], ["BK-P80", 3400], ["BK-DUS", 3400]]);
  recv("2026-11-14", [["BJ-SRM30", 2380, "2028-11-30"], ["BJ-LTN100", 2150, "2028-11-30"]]);
  sj("2026-11-17", "C-0002", [["BJ-LTN100", 3000]]);
  pay("2026-11-18", "BCA", [], [[5, 2640000, "Servis kompresor"]], "Bengkel Teknik Jaya");
  recv("2026-11-20", [["BJ-SBN80", 3310, "2028-11-30"]]);
  sj("2026-11-21", "C-0001", [["BJ-SRM30", 2400]]);
  recv("2026-11-24", [["BJ-LTN100", 2230, "2028-11-30"]]);
  sj("2026-11-25", "C-0003", [["BJ-SBN80", 3500]]);
  b.lst2 = bill("2026-11-26", "PLN", "5320 1188 7712", 2, 9215000, "Listrik pabrik November");
  b.air2 = bill("2026-11-26", "PDAM Tirta", "PDAM-11-4471", 3, 1240000, "Air pabrik November");
  pay("2026-11-27", "BCA", [[b.lst2, 9215000], [b.air2, 1240000]], [[6, 920000, "Angkut barang jadi ke gudang"]]);
  sj("2026-11-27", "C-0002", [["BJ-LTN100", 2600]]);
  b.gaji2 = bill("2026-11-30", "Gaji November 2026", "", 1, 43800000, "Gaji karyawan produksi November");
  pay("2026-11-30", "BCA", [[b.gaji2, 30000000]]);
  issue("2026-12-02", 1, [["BB-GLY", 30], ["BB-ALO", 12], ["BB-NIA", 3], ["BK-B30", 4000], ["BK-DUS", 4000]]);
  pay("2026-12-03", "BCA", [[b.gaji2, 13800000]]);
  recv("2026-12-05", [["BJ-SRM30", 1900, "2028-12-31"]]);
  bill("2026-12-05", "CV Sinar Mesin", "INV/SM/1225", 4, 6000000, "Sewa mesin filling Desember");
  sj("2026-12-06", "C-0001", [["BJ-SRM30", 2000]]);
  sj("2026-12-07", "C-0002", [["BJ-LTN100", 300]], false);
  pay("2026-12-07", "KAS", [], [[6, 450000, "Angkut bahan Desember"]], "Ekspedisi Cepat Jaya", false);
  issue("2026-12-07", 2, [["BB-SLS", 25], ["BB-GLY", 7], ["BK-P80", 2000]], false);
  S.today = "2026-12-07";
  return S;
}

// ================================================================ state
const LS = "sim-makloon-v3";
let S;
try { S = JSON.parse(localStorage.getItem(LS)); } catch { S = null; }
if (!S) seed();
let bump = () => {}, pushToast = () => {}, pendingDo = null;
const persist = () => { try { localStorage.setItem(LS, JSON.stringify(S)); } catch {} };
const go = (to) => { location.hash = to; };
function act(fn, title, body) {
  const before = JSON.stringify(S);
  try { const r = fn(); persist(); bump(); if (title) pushToast(title, typeof body === "function" ? body(r) : body, "ok"); return { ok: true, r }; }
  catch (e) { if (!(e instanceof Refusal)) throw e; S = JSON.parse(before); bump(); pushToast("Belum bisa", e.message, "err"); return { ok: false, msg: e.message }; }
}
/** Posting's own path, rolled back: the journal it would write, or why it cannot. */
function dryRun(fn) {
  const before = JSON.stringify(S), n = S.journals.length;
  try { fn(); return { ok: true, lines: S.journals.slice(n).flatMap((j) => j.lines) }; }
  catch (e) { if (!(e instanceof Refusal)) throw e; return { ok: false, msg: e.message }; }
  finally { S = JSON.parse(before); }
}
const takeDo = (no) => { if (pendingDo === no) { pendingDo = null; return true; } return false; };

// ================================================================ shared pieces
function JournalTable({ lines }) {
  const d = sum(lines, (l) => l.d), c = sum(lines, (l) => l.c);
  return html`<div className="tw boxed"><table className="grid"><thead><tr><th>Account</th><th className="num" style=${{ width: 136 }}>Debit</th><th className="num" style=${{ width: 136 }}>Kredit</th></tr></thead>
    <tbody>${lines.map((l, i) => html`<tr key=${i}><td className="wrapok"><span className="dstack"><span className="d1"><span className="lab">${l.acc}</span> ${ACC[l.acc]}</span><span className="d2">${l.desc}</span></span></td><td className="num"><span className="mny">${l.d ? rp(l.d) : ""}</span></td><td className="num"><span className="mny">${l.c ? rp(l.c) : ""}</span></td></tr>`)}</tbody>
    <tfoot><tr className="totrow"><td style=${{ textAlign: "right" }}>Total</td><td className="num"><span className="mny">${rp(d)}</span></td><td className="num"><span className="mny">${rp(c)}</span></td></tr></tfoot></table></div>`;
}
function JournalPreview({ run }) {
  const r = useMemo(run, []);
  if (!r.ok) return html`<div className="apmap warn"><${Icon} name="warn" size=${13} />${r.msg}</div>`;
  if (!r.lines.length) return html`<div className="apmap">Tidak ada journal yang ditulis.</div>`;
  return html`<${JournalTable} lines=${r.lines} />`;
}
/** Posting, Terima or Tutup: the consequence first, the journal by dry run. */
function PostDialog({ icon = "check", title, subject, body, label, run, onDone, onCancel }) {
  const r = useMemo(() => dryRun(run), []);
  return html`<${ConfirmDialog} wide icon=${icon} tone="ok" title=${title} subject=${subject} body=${body} confirmLabel=${label} disabled=${!r.ok} onCancel=${onCancel} onConfirm=${onDone}><${JournalPreview} run=${() => r} /><//>`;
}
function CancelDialog({ subject, onCancel, onConfirm }) {
  const [why, setWhy] = useState("");
  return html`<${ConfirmDialog} icon="block" tone="danger" danger title="Batalkan dokumen?" subject=${subject} body="Draft ini tidak bisa dipakai lagi. Nomornya tetap tercatat." confirmLabel="Ya, Batalkan" disabled=${!why.trim()} onCancel=${onCancel} onConfirm=${() => onConfirm(why)}><${Field} label="Alasan" span=${12} required><textarea className="ta" rows=${3} value=${why} onChange=${(e) => setWhy(e.target.value)} autoFocus /><//><//>`;
}
const JvLink = ({ no }) => (no ? html`<${Link} className="lab" to=${"jv-" + no.replaceAll("/", "_")}>${no}<//>` : html`<${Dash} />`);
const DocLink = ({ d, base }) => html`<${Link} className="lab" to=${base + d.id}>${d.no}<//>`;
const lockMsg = (d) => (closedOn(d) ? `Fiscal period ${pname(pk(d))} sudah ditutup HPP Makloon.` : null);
const acctOptions = (pre) => Object.entries(ACC).filter(([a]) => a.startsWith(pre)).map(([a, n]) => ({ value: a, label: a, name: n }));
const Txt = ({ value, onChange, placeholder, mono }) => html`<input className=${"inp" + (mono ? " mono" : "")} value=${value ?? ""} placeholder=${placeholder} onChange=${(e) => onChange(e.target.value)} />`;
const opt = (v) => (v ? v : "tidak diisi");
/** The save pair of a new or changed Draft: Simpan Draft, Simpan & <step>. */
const SaveButtons = ({ cancelTo, onSave, step, icon }) => html`<${CancelLink} to=${cancelTo} /><${Btn} icon="save" onClick=${() => onSave(false)}>Simpan Draft<//><${Btn} kind="primary" icon=${icon} onClick=${() => onSave(true)}>Simpan & ${step}<//>`;
/** Draft actions on a saved document: danger, neutral, primary. */
const DraftActions = ({ editTo, onCancel, onStep, step, icon }) => html`<${Btn} kind="danger" icon="block" onClick=${onCancel}>Batalkan<//><${Link} className="btn" to=${editTo}><${Icon} name="pen" size=${15} /> Ubah<//><${Btn} kind="primary" icon=${icon} onClick=${onStep}>${step}<//>`;
function useDocForm(load) {
  const [f, setF] = useState(load);
  const set = (k, v) => setF((x) => ({ ...x, [k]: v }));
  const setLine = (k, patch) => setF((x) => ({ ...x, lines: x.lines.map((l) => (l.key === k ? { ...l, ...patch } : l)) }));
  return [f, setF, set, setLine];
}

// ================================================================ Pemakaian Bahan
const M = "Makloon";
const issueRow = (d) => ({ id: d.id, no: d.no, status: d.status, date: d.date, editTo: d.status === "Draft" ? `mki-${d.id}-ubah` : null, search: d.lines.map((l) => l.item + " " + itemName(l.item)).join(" "), facets: { grp: String(d.grp) }, cells: { grp: html`<${Idc} l=${groupOf(d.grp).label} n=${groupOf(d.grp).n} />`, wh: html`<${Idc} l=${d.wh} n=${WH[d.wh]} />`, lines: d.lines.length }, value: d.status === "Diposting" ? html`<${Mny} n=${d.value} />` : null });
const grpFacet = { key: "grp", label: "Kelompok", options: () => S.groups.map((g) => ({ value: String(g.id), label: g.n })) };
function IssueList() {
  return html`<${DocumentRegister} module=${M} icon="send" title="Pemakaian Bahan" sub="Bahan keluar gudang dan langsung menjadi WIP kelompoknya." newLabel="Buat Pemakaian Bahan" newTo="mki-baru" searchHint="Cari nomor atau barang…" statuses=${["Draft", "Diposting", "Dibatalkan"]} base="mki-" empty="Pemakaian dicatat saat bahan diambil dari gudang." facets=${[{ ...grpFacet, options: grpFacet.options() }]}
    columns=${[{ key: "grp", label: "Kelompok HPP", width: 170 }, { key: "wh", label: "Gudang" }, { key: "lines", label: "Baris", width: 54, num: 1 }]} valueLabel="Nilai" rows=${[...S.issues].reverse().map(issueRow)} />`;
}
/** The item's lots in the warehouse, to share the line's Qty over (delivery-note-lot-picker.tsx). */
function LotDialog({ wh, item, need, picks, onApply, onClose }) {
  const lots = lotsOf(wh, item), u = ITEM(item).u;
  const [q, setQ] = useState(() => Object.fromEntries(picks.map((p) => [p.lot, String(p.q)])));
  const total = sum(Object.values(q), (v) => Number(v) || 0), over = total > need + 1e-9, short = (l) => Number(q[l.id] || 0) > l.qty + 1e-9;
  const fillFefo = () => { let rest = need - total; const n = { ...q }; for (const l of lots) { if (rest <= 1e-9) break; const room = l.qty - (Number(n[l.id]) || 0); if (room <= 0) continue; const take = Math.min(room, rest); n[l.id] = String((Number(n[l.id]) || 0) + take); rest -= take; } setQ(n); };
  return html`<${Dialog} icon="layers" title="Pilih Lot" subtitle=${`${item} · ${itemName(item)} · Qty baris ${qty(need)} ${u}`} width=${720} onClose=${onClose}
    foot=${html`<span className="fnote">Terpilih <b className="mono" style=${{ color: over ? "var(--bad)" : Math.abs(total - need) < 1e-9 ? "var(--ok)" : undefined }}>${qty(total)} / ${qty(need)} ${u}</b>${over ? " · melebihi Qty baris" : total < need ? " · posting butuh lot penuh" : ""}</span><button className="btn" onClick=${onClose}>Batal</button><button className="btn primary" disabled=${over} onClick=${() => onApply(lots.filter((l) => Number(q[l.id]) > 0).map((l) => ({ lot: l.id, q: Number(q[l.id]) })))}><${Icon} name="check" size=${15} /> Terapkan</button>`}>
    ${!lots.length ? html`<div className="empty sm"><div className="ic"><${Icon} name="box" size=${18} /></div><h4>Belum ada stok</h4><p>${itemName(item)} tidak ada di ${WH[wh]}.</p></div>`
      : html`<div style=${{ display: "flex", justifyContent: "flex-end", marginBottom: 8 }}><button className="btn sm" disabled=${total >= need} onClick=${fillFefo}><${Icon} name="clock" size=${14} /> Isi FEFO</button></div>
      <div className="tw"><table className="grid ltab" style=${{ minWidth: 810 }}><thead><tr><th>Lot</th><th style=${{ width: 150 }}>Kadaluarsa</th><th style=${{ width: 110 }}>Status</th><th className="num" style=${{ width: 120 }}>Tersedia</th><th style=${{ width: 220 }}>Qty Diambil</th></tr></thead>
      <tbody>${lots.map((l) => html`<tr key=${l.id}><td><span className="lab">${l.no}</span></td><td>${l.exp ? html`<span className="mono">${fd(l.exp)}</span>` : html`<span className="dash">—</span>`}</td><td><span className="bdg t-slate">Tersedia</span></td><td className="num"><span className="mny">${qty(l.qty)}</span></td>
        <td><div className="qcell"><${MoneyInput} size="sm" decimals=${4} value=${q[l.id] ?? ""} over=${(over && Number(q[l.id]) > 0) || short(l)} ariaLabel=${"Qty lot " + l.no} onChange=${(v) => setQ({ ...q, [l.id]: v })} /><span className="qu">${u}</span></div>${short(l) ? html`<span className="overtag">Melebihi stok tersedia</span>` : null}</td></tr>`)}</tbody></table></div>`}<//>`;
}
/** A place on a read-only form: its code, then its name (stock-issue-form.tsx `place`). */
const Place = ({ l, n }) => (l ? html`<div className="ro"><span className="lab">${l}</span><span>${n}</span></div>` : html`<div className="ro nil opt">tidak diisi</div>`);
/** Referensi › Journal (src/components/ui/journal-reference.tsx). */
const JournalRef = ({ no }) => (no ? html`<${FormSection} title="Referensi"><${FormRow}><${Field} label="Journal" span=${4}><div className="ro"><${Link} className="drl" to=${"jv-" + no.replaceAll("/", "_")}><span className="mono">${no}</span><//></div><//><//><//>` : null);
const CancelNote = ({ reason }) => (reason ? html`<p className="fnote"><b>Dibatalkan:</b> ${reason}</p>` : null);
const LockChip = ({ children }) => html`<span className="lockchip"><${Icon} name="lock" size=${13} /> ${children}</span>`;
/** The warehouse's stock, to tick what leaves (src/components/inventory/stock-issue-picker.tsx). */
function StockPicker({ choices, current, onApply, onClose }) {
  const [on, setOn] = useState(() => new Set(choices.map((c) => c.id).filter((id) => current.has(id)))), [q, setQ] = useState("");
  const n = q.trim().toLowerCase();
  const shown = choices.filter((c) => !n || [c.item, itemName(c.item), c.no].join(" ").toLowerCase().includes(n));
  const toggle = (id, v) => setOn((x) => { const s = new Set(x); v ? s.add(id) : s.delete(id); return s; });
  return html`<${Dialog} icon="layers" title="Pilih Stok" subtitle="Stok tersedia di gudang ini; centang yang akan keluar" width=${900} onClose=${onClose}
    headExtra=${html`<input className="inp sm" value=${q} placeholder="Cari barang, No. Stok atau lokasi…" aria-label="Cari stok" onChange=${(e) => setQ(e.target.value)} />`}
    foot=${html`<span className="fnote">${on.size ? `${on.size} stok dipilih · Qty diisi di baris` : "Centang stok yang akan keluar."}</span><button className="btn" onClick=${onClose}>Batal</button><button className="btn primary" onClick=${() => onApply(choices.filter((c) => on.has(c.id)))}><${Icon} name="check" size=${15} /> Terapkan</button>`}>
    ${choices.length ? html`<div className="tw"><table className="grid ltab" style=${{ minWidth: 800 }}><thead><tr><th className="pick" /><th>Barang</th><th style=${{ width: 180 }}>No. Stok</th><th style=${{ width: 150 }}>Lokasi</th><th className="num" style=${{ width: 130 }}>Tersedia</th></tr></thead>
      <tbody>${shown.map((c) => { const v = on.has(c.id); return html`<tr key=${c.id} className=${v ? "clk" : "clk unpicked"} onClick=${() => toggle(c.id, !v)}><td className="pick"><input type="checkbox" checked=${v} aria-label=${"Pilih " + c.no} onClick=${(e) => e.stopPropagation()} onChange=${(e) => toggle(c.id, e.target.checked)} /></td><td><${ItemCell} c=${c.item} /></td><td><span className="mono">${c.no}</span></td><td><span className="dash">—</span></td><td className="num"><span className="mny">${qty(c.qty)}</span> ${ITEM(c.item).u}</td></tr>`; })}</tbody></table></div>`
      : html`<div className="empty sm"><h4>Gudang ini tidak punya stok tersedia</h4><p>Hanya Barang dengan Kelola Stok yang dapat keluar.</p></div>`}<//>`;
}
function IssueDoc({ id, mode }) {
  const d = id ? S.issues.find((x) => x.id === id) : null;
  if (id && !d) return html`<${NotFound} />`;
  const edit = mode !== "view";
  // A row is one stock taken: an item's lot in the warehouse (stock-issue-form.tsx).
  const [f, setF, set] = useDocForm(() => (d ? { ...clone(d), rows: d.lines.flatMap((l) => l.picks.map((p) => ({ key: key(), item: l.item, lot: p.lot, qty: String(p.q) }))) } : { date: S.today, wh: "GBB", grp: null, note: "", rows: [] }));
  const [picking, setPicking] = useState(false), [ask, setAsk] = useState(() => (d ? takeDo(d.no) : false)), [cancel, setCancel] = useState(false);
  const lines = () => Object.values(f.rows.reduce((m, r) => { const l = (m[r.item] ??= { key: r.item, item: r.item, qty: 0, picks: [] }); l.qty += Number(r.qty) || 0; l.picks.push({ lot: r.lot, q: Number(r.qty) || 0 }); return m; }, {}));
  const save = (then) => { const r = act(() => saveIssue({ ...f, lines: lines() }, d?.id), then ? null : "Draft disimpan", (x) => x.no); if (r.ok) { if (then) pendingDo = r.r.no; go("mki-" + r.r.id); } };
  const g = (edit ? f.grp : d.grp) ? groupOf(edit ? f.grp : d.grp) : null, posted = !edit && d.status === "Diposting";
  const lotOf = (id) => S.lots.find((x) => x.id === id);
  const choices = S.lots.filter((l) => l.wh === f.wh && ITEM(l.item).cat !== "BJ" && (l.qty > 0 || f.rows.some((r) => r.lot === l.id)));
  const viewRows = edit ? [] : d.lines.flatMap((l) => l.picks.map((p) => ({ item: l.item, lot: p.lot, q: p.q, cost: l.qty ? Math.round((l.value * p.q) / l.qty) : 0 })));
  const count = edit ? f.rows.length : viewRows.length;
  const pickButton = (cta) => html`<button className=${"btn sm primary" + (cta ? " cta" : "")} disabled=${!f.wh} onClick=${() => setPicking(true)}><${Icon} name="layers" size=${14} /> Pilih Stok</button>`;
  const LOCK = { Diposting: "Sudah diposting", Dibatalkan: "Pemakaian Bahan dibatalkan" };
  const head = edit
    ? html`<${SaveButtons} cancelTo=${d ? "mki-" + d.id : "mki"} onSave=${save} step="Posting" icon="check" />`
    : d.status === "Draft" ? html`<${DraftActions} editTo=${`mki-${d.id}-ubah`} onCancel=${() => setCancel(true)} onStep=${() => setAsk(true)} step="Posting" icon="check" />` : html`<${LockChip}>${LOCK[d.status]}<//>`;
  const linesCard = html`<div className="card"><div className="card-h"><span className="ci"><${Icon} name="box" size=${15} /></span><div className="ct"><h3>Bahan Keluar</h3><p>${edit ? "Pilih stok dari gudang, lalu isi jumlah yang keluar dari tiap stok." : posted ? "Stok yang keluar, dengan harga pokok rata-rata saat keluar dan nilai yang dipindahkan ke WIP." : "Stok yang dipilih dan jumlahnya dalam satuan dasar."}</p></div>${edit && f.rows.length ? pickButton() : null}</div>
    ${count === 0 ? html`<div className="empty sm"><div className="ic"><${Icon} name="box" size=${18} /></div><h4>Belum ada stok</h4><p>${f.wh ? "Pilih stok yang keluar dari gudang ini." : "Pilih Gudang dulu…"}</p>${edit ? pickButton(true) : null}</div>`
      : html`<div className="tw"><table className="grid ltab" style=${{ minWidth: posted ? 1000 : 880 }}><thead><tr><th style=${{ width: 40 }}>No</th><th>Barang</th><th style=${{ width: 190 }}>No. Stok</th><th style=${{ width: 140 }}>Lokasi</th><th className=${edit ? undefined : "num"} style=${{ width: edit ? 170 : 130 }}>Qty</th>${posted ? html`<th className="num" style=${{ width: 120 }}>Harga Pokok</th><th className="num" style=${{ width: 140 }}>Nilai ke WIP</th>` : null}${edit ? html`<th style=${{ width: 40 }} />` : null}</tr></thead>
        <tbody>${edit ? f.rows.map((r, i) => { const lot = lotOf(r.lot), u = ITEM(r.item).u, over = (Number(r.qty) || 0) > lot.qty + 1e-9;
            return html`<tr key=${r.key} className=${over ? "overrow" : undefined}><td className="no">${i + 1}</td><td><${ItemCell} c=${r.item} /></td><td><span className="mono">${lot.no}</span></td><td><span className="dash">—</span></td>
              <td><div className="qcell"><${MoneyInput} size="sm" decimals=${4} value=${r.qty} over=${over} ariaLabel=${"Qty " + lot.no} onChange=${(v) => setF((x) => ({ ...x, rows: x.rows.map((y) => (y.key === r.key ? { ...y, qty: v } : y)) }))} /><span className="qu">${u}</span></div><span className=${over ? "overtag" : "fulltag"}>tersedia ${qty(lot.qty)} ${u}</span></td>
              <td><button className="iact del" title="Hapus baris" onClick=${() => setF((x) => ({ ...x, rows: x.rows.filter((y) => y.key !== r.key) }))}><${Icon} name="trash" size=${14} /></button></td></tr>`; })
          : viewRows.map((r, i) => html`<tr key=${i}><td className="no">${i + 1}</td><td><${ItemCell} c=${r.item} /></td><td><span className="mono">${lotOf(r.lot)?.no}</span></td><td><span className="dash">—</span></td><td className="num"><span className="mny">${qty(r.q)}</span> ${ITEM(r.item).u}</td>${posted ? html`<td className="num"><span className="mny">${price(r.q ? r.cost / r.q : 0)}</span></td><td className="num"><span className="mny">${rp(r.cost)}</span></td>` : null}</tr>`)}</tbody>
        ${posted ? html`<tfoot><tr className="totrow"><td colSpan=${6} style=${{ textAlign: "right" }}>Total ke WIP</td><td className="num"><span className="mny">${rp(d.value)}</span></td></tr></tfoot>` : null}</table></div>`}
    ${picking ? html`<${StockPicker} choices=${choices} current=${new Set(f.rows.map((r) => r.lot))} onClose=${() => setPicking(false)} onApply=${(picked) => { setF((x) => ({ ...x, rows: picked.map((c) => x.rows.find((r) => r.lot === c.id) ?? { key: key(), item: c.item, lot: c.id, qty: "" }) })); setPicking(false); }} />` : null}</div>`;
  return html`<${DocumentHeader} module=${M} trail=${[{ label: "Pemakaian Bahan", href: "mki" }]} icon="send" number=${d?.no} placeholder="Pemakaian Bahan Baru" status=${d?.status} editing=${mode === "edit"}>${head}<//>
  <${DocBody} edit=${edit}><div className="card"><${FormBody}><${FormSection} title="Pemakaian"><${FormRow}>
    <${Field} label="Kelompok HPP" span=${4} required help="bahan menjadi WIP kelompok ini">${edit ? html`<${Select} value=${f.grp} placeholder="Pilih Kelompok HPP…" options=${S.groups.filter((x) => x.active).map((x) => ({ value: x.id, label: x.label, name: x.n }))} onChange=${(v) => set("grp", v)} ariaLabel="Kelompok HPP" />` : html`<${Place} l=${g.label} n=${g.n} />`}<//>
    <${Field} label="Tanggal" span=${3} required help="hari barang keluar">${edit ? html`<${DateInput} value=${f.date} today=${S.today} onChange=${(v) => set("date", v)} ariaLabel="Tanggal" />` : html`<div className="ro">${fd(d.date)}</div>`}<//>
  <//><${FormRow}>
    <${Field} label="Gudang" span=${6} required help="asal barang">${edit ? html`<${Select} value=${f.wh} options=${Object.entries(WH).map(([k, n]) => ({ value: k, label: k, name: n }))} onChange=${(v) => setF((x) => ({ ...x, wh: v, rows: [] }))} ariaLabel="Gudang" />` : html`<${Place} l=${d.wh} n=${WH[d.wh]} />`}<//>
    <${NoteField} edit=${edit} value=${edit ? f.note : d.note} onChange=${(v) => set("note", v)} placeholder="Catatan pemakaian…" />
  <//><//><${JournalRef} no=${edit ? null : d.jv} />${edit ? null : html`<${CancelNote} reason=${d.status === "Dibatalkan" ? d.reason : null} />`}<//></div>
  <${FormTabs} tabs=${[{ key: "b", label: "Stok", icon: "box", count, content: linesCard }]} /><//>
  ${d ? html`<${RecordHistory} rows=${S.hist[d.no]} />` : null}
  ${ask ? html`<${PostDialog} title="Posting Pemakaian Bahan?" subject=${d.no} body=${`Bahan keluar dari ${WH[d.wh]} pada rata-rata bergerak dan menjadi WIP ${groupOf(d.grp).n}.`} label="Ya, Posting" run=${() => postIssue(d.id)} onCancel=${() => setAsk(false)} onDone=${() => { act(() => postIssue(d.id), "Pemakaian diposting", d.no); setAsk(false); }} />` : null}
  ${cancel ? html`<${CancelDialog} subject=${d.no} onCancel=${() => setCancel(false)} onConfirm=${(why) => { act(() => cancelDoc("issues", d.id, why), "Dibatalkan", d.no); setCancel(false); }} />` : null}`;
}

// ================================================================ Penerimaan Barang Jadi
function ReceiptList() {
  return html`<${DocumentRegister} module=${M} icon="down" title="Penerimaan Barang Jadi" sub="Barang jadi masuk gudang dengan qty saja; nilainya dibentuk saat penutupan." newLabel="Buat Penerimaan Barang Jadi" newTo="mkr-baru" searchHint="Cari nomor, barang, atau No. Stok…" statuses=${["Draft", "Diterima", "Dibatalkan"]} base="mkr-" empty="Barang jadi diterima di sini setiap kali selesai dibuat." facets=${[{ ...grpFacet, options: grpFacet.options() }]}
    columns=${[{ key: "grp", label: "Kelompok HPP", width: 170 }, { key: "wh", label: "Gudang" }, { key: "lines", label: "Baris", width: 54, num: 1 }]}
    rows=${[...S.receipts].reverse().map((d) => ({ id: d.id, no: d.no, status: d.status, date: d.date, editTo: d.status === "Draft" ? `mkr-${d.id}-ubah` : null, search: d.lines.map((l) => `${l.item} ${itemName(l.item)} ${l.lot}`).join(" "), facets: { grp: String(ITEM(d.lines[0]?.item)?.grp) }, cells: { grp: d.lines[0] ? html`<${Idc} l=${groupOf(ITEM(d.lines[0].item).grp).label} n=${groupOf(ITEM(d.lines[0].item).grp).n} />` : null, wh: html`<${Idc} l=${d.wh} n=${WH[d.wh]} />`, lines: d.lines.length } }))} />`;
}
function ReceiptDoc({ id, mode }) {
  const d = id ? S.receipts.find((x) => x.id === id) : null;
  if (id && !d) return html`<${NotFound} />`;
  const edit = mode !== "view";
  const blank = () => ({ key: key(), item: null, qty: "", lot: "", exp: "" });
  const [f, setF, set, setLine] = useDocForm(() => (d ? clone(d) : { date: S.today, wh: "GBJ", note: "", lines: [blank()] }));
  const [ask, setAsk] = useState(() => (d ? takeDo(d.no) : false)), [cancel, setCancel] = useState(false);
  const save = (then) => { const r = act(() => saveReceipt(f, d?.id), then ? null : "Draft disimpan", (x) => x.no); if (r.ok) { if (then) pendingDo = r.r.no; go("mkr-" + r.r.id); } };
  const opts = Object.entries(S.items).filter(([, it]) => it.fg).map(([c, it]) => ({ value: c, label: c, name: it.n, hint: groupOf(it.grp).n }));
  const src = edit ? f : d;
  const LOCK = { Diterima: "Sudah diterima", Dibatalkan: "Penerimaan Barang Jadi dibatalkan" };
  const head = edit ? html`<${SaveButtons} cancelTo=${d ? "mkr-" + d.id : "mkr"} onSave=${save} step="Terima" icon="check" />`
    : d.status === "Draft" ? html`<${DraftActions} editTo=${`mkr-${d.id}-ubah`} onCancel=${() => setCancel(true)} onStep=${() => setAsk(true)} step="Terima" icon="check" />` : html`<${LockChip}>${LOCK[d.status]}<//>`;
  const statusSel = html`<${Select} size="sm" value="1" options=${[{ value: "1", label: "Tersedia" }]} onChange=${() => {}} ariaLabel="Status Stok" />`;
  const linesCard = html`<div className="card"><div className="card-h"><span className="ci"><${Icon} name="layers" size=${15} /></span><div className="ct"><h3>Barang</h3><p>${edit ? "Pilih barang jadi, No. Stok baru (kosong = otomatis saat Terima) dan jumlahnya. Nilainya dibentuk di Penutupan HPP Makloon." : "No. Stok yang masuk gudang dan statusnya."}</p></div></div>
    ${!src.lines.length ? html`<div className="empty sm"><h4>Belum ada barang</h4><p>Tambah barang jadi yang selesai dibuat.</p></div>`
      : html`<div className="tw"><table className="grid ltab" style=${{ minWidth: 1000 }}><thead><tr><th style=${{ width: 40 }}>No</th><th style=${{ width: edit ? 240 : undefined }}>Barang</th><th style=${{ width: 200 }}>No. Stok</th><th style=${{ width: 150 }}>Kadaluarsa</th><th className="num" style=${{ width: 150 }}>Qty</th><th style=${{ width: 150 }}>Status Stok</th><th className="num" style=${{ width: 150 }}>Nilai</th>${edit ? html`<th style=${{ width: 40 }} />` : null}</tr></thead>
      <tbody>${src.lines.map((l, i) => { const it = l.item ? ITEM(l.item) : null; return edit
        ? html`<tr key=${l.key}><td className="no">${i + 1}</td><td><${Combobox} size="sm" value=${l.item} options=${opts} placeholder="Pilih barang…" emptyText="Belum ada Item bertanda Barang Jadi Makloon." onChange=${(v) => setLine(l.key, { item: v })} /></td>
          <td><input className="inp sm" value=${l.lot} placeholder="No. Stok baru" aria-label=${"No. Stok baris " + (i + 1)} onChange=${(e) => setLine(l.key, { lot: e.target.value.toUpperCase() })} /></td>
          <td><${DateInput} value=${l.exp} today=${S.today} onChange=${(v) => setLine(l.key, { exp: v })} ariaLabel="Kadaluarsa" /></td>
          <td className="num"><div className="qcell"><${MoneyInput} size="sm" decimals=${4} value=${String(l.qty ?? "")} ariaLabel=${"Qty baris " + (i + 1)} onChange=${(v) => setLine(l.key, { qty: v })} /><span className="qu">${it?.u ?? ""}</span></div></td>
          <td>${statusSel}</td><td className="num"><span className="mny">Rp 0</span></td>
          <td><button className="iact del" title="Hapus baris" onClick=${() => setF((x) => ({ ...x, lines: x.lines.filter((y) => y.key !== l.key) }))}><${Icon} name="trash" size=${14} /></button></td></tr>`
        : html`<tr key=${l.key}><td className="no">${i + 1}</td><td><${ItemCell} c=${l.item} /></td><td><span className="mono">${l.lot || "otomatis saat Terima"}</span></td><td>${l.exp ? fd(l.exp) : html`<span className="dash">—</span>`}</td><td className="num">${qty(l.qty)} ${it.u}</td><td>Tersedia</td><td className="num"><span className="mny">Rp 0</span></td></tr>`; })}</tbody></table></div>`}
    ${edit ? html`<div className="cardfoot"><button className="btn sm" onClick=${() => setF((x) => ({ ...x, lines: [...x.lines, blank()] }))}><${Icon} name="plus" size=${14} /> Tambah Barang</button></div>` : null}</div>`;
  return html`<${DocumentHeader} module=${M} trail=${[{ label: "Penerimaan Barang Jadi", href: "mkr" }]} icon="down" number=${d?.no} placeholder="Penerimaan Barang Jadi Baru" status=${d?.status} editing=${mode === "edit"}>${head}<//>
  <${DocBody} edit=${edit}><div className="card"><${FormBody}><${FormSection} title="Penerimaan"><${FormRow}>
    <${Field} label="Gudang" span=${4} required>${edit ? html`<${Select} value=${f.wh} options=${Object.entries(WH).map(([k, n]) => ({ value: k, label: k, name: n }))} onChange=${(v) => set("wh", v)} ariaLabel="Gudang" />` : html`<${Place} l=${d.wh} n=${WH[d.wh]} />`}<//>
    <${Field} label="Tanggal Terima" span=${4} required>${edit ? html`<${DateInput} value=${f.date} today=${S.today} onChange=${(v) => set("date", v)} ariaLabel="Tanggal Terima" />` : html`<div className="ro">${fd(d.date)}</div>`}<//>
    <${Field} label="Nilai" span=${4} locked=${edit} help="dibentuk di Penutupan HPP Makloon, tidak dipilih di sini"><div className="ro">Nol sampai penutupan</div><//>
    <${NoteField} edit=${edit} value=${edit ? f.note : d.note} onChange=${(v) => set("note", v)} placeholder="Catatan penerimaan…" />
  <//><//><p className="fnote">Barang jadi makloon masuk gudang dengan qty saja; nilainya dibentuk oleh Penutupan HPP Makloon fiscal period-nya.</p>${edit ? null : html`<${CancelNote} reason=${d.status === "Dibatalkan" ? d.reason : null} />`}<//></div>
  <${FormTabs} tabs=${[{ key: "b", label: "Barang", icon: "layers", count: src.lines.length, content: linesCard }]} /><//>
  ${d ? html`<${RecordHistory} rows=${S.hist[d.no]} />` : null}
  ${ask ? html`<${PostDialog} title="Terima barang jadi?" subject=${d.no} body=${`${qty(sum(d.lines, (l) => l.qty))} PCS masuk ${WH[d.wh]} bernilai 0. HPP-nya dihitung di Penutupan HPP Makloon ${pname(pk(d.date))}.`} label="Ya, Terima" run=${() => receiveReceipt(d.id)} onCancel=${() => setAsk(false)} onDone=${() => { act(() => receiveReceipt(d.id), "Barang jadi diterima", d.no); setAsk(false); }} />` : null}
  ${cancel ? html`<${CancelDialog} subject=${d.no} onCancel=${() => setCancel(false)} onConfirm=${(why) => { act(() => cancelDoc("receipts", d.id, why), "Dibatalkan", d.no); setCancel(false); }} />` : null}`;
}

// ================================================================ Tagihan Biaya Makloon
function BillList() {
  const open = S.bills.filter((b) => b.status === "Diposting" && b.paid < b.total);
  return html`<${DocumentRegister} module=${M} icon="file" title="Tagihan Biaya Makloon" sub="Biaya produksi bulanan yang dibayar lewat Kas & Bank." newLabel="Buat Tagihan Biaya Makloon" newTo="mkb-baru" searchHint="Cari nomor, dibayar kepada, atau referensi…" statuses=${["Draft", "Diposting", "Dibatalkan"]} base="mkb-" empty="Gaji, listrik, sewa dan biaya produksi lain dicatat di sini."
    banner=${html`<div className="kpis"><button type="button" className="kpi" onClick=${() => go("mkp-baru")}><div className="h"><span className="i t-warn"><${Icon} name="clock" size=${14} /></span><span className="l">Belum Lunas</span><span className="more">Bayar <${Icon} name="chev" size=${11} /></span></div><div className="v stack"><span>${rp(sum(open, (b) => b.total - b.paid))}</span></div><div className="d">${open.length} tagihan</div></button><button type="button" className="kpi"><div className="h"><span className="i t-info"><${Icon} name="cal" size=${14} /></span><span className="l">Biaya ${pname(pk(S.today))}</span></div><div className="v stack"><span>${rp(sum(S.bills.filter((b) => b.status === "Diposting" && pk(b.date) === pk(S.today)), (b) => b.total))}</span></div><div className="d">Diposting di fiscal period berjalan</div></button></div>`}
    columns=${[{ key: "to", label: "Dibayar Kepada" }, { key: "jb", label: "Jenis Biaya", width: 180 }]} valueLabel="Nilai" payment
    rows=${[...S.bills].reverse().map((d) => ({ id: d.id, no: d.no, status: d.status, date: d.date, editTo: d.status === "Draft" ? `mkb-${d.id}-ubah` : null, search: `${d.payee} ${d.ref}`, cells: { to: d.payee || null, jb: [...new Set(d.lines.map((l) => ctOf(l.ct).n))].join(", ") }, value: d.status !== "Dibatalkan" ? html`<${Mny} n=${d.total} />` : null, pay: billState(d) ? { text: billState(d), tone: TONE[billState(d)] } : null }))} />`;
}
function BillDoc({ id, mode }) {
  const d = id ? S.bills.find((x) => x.id === id) : null;
  if (id && !d) return html`<${NotFound} />`;
  const edit = mode !== "view";
  const [f, setF, set, setLine] = useDocForm(() => (d ? { ...clone(d), lines: d.lines.map((l) => ({ ...l, amt: String(l.amt) })) } : { date: S.today, payee: "", ref: "", note: "", lines: [{ key: key(), ct: null, desc: "", amt: "" }] }));
  const [ask, setAsk] = useState(() => (d ? takeDo(d.no) : false)), [cancel, setCancel] = useState(false);
  const save = (then) => { const r = act(() => saveBill(f, d?.id), then ? null : "Draft disimpan", (x) => x.no); if (r.ok) { if (then) pendingDo = r.r.no; go("mkb-" + r.r.id); } };
  const src = edit ? f : d, total = sum(src.lines, (l) => Math.round(Number(l.amt) || 0));
  const head = edit ? html`<${SaveButtons} cancelTo=${d ? "mkb-" + d.id : "mkb"} onSave=${save} step="Posting" icon="check" />`
    : d.status === "Draft" ? html`<${DraftActions} editTo=${`mkb-${d.id}-ubah`} onCancel=${() => setCancel(true)} onStep=${() => setAsk(true)} step="Posting" icon="check" />`
    : d.paid < d.total ? html`<${Btn} kind="primary" icon="wallet2" onClick=${() => { pendingDo = "pay:" + d.id; go("mkp-baru"); }}>Bayar<//>` : null;
  return html`<${DocumentHeader} module=${M} trail=${[{ label: "Tagihan Biaya Makloon", href: "mkb" }]} icon="file" number=${d?.no} placeholder="Tagihan Biaya Makloon Baru" status=${d?.status} tags=${d && billState(d) ? html`<${Badge} s=${billState(d)} />` : null} editing=${mode === "edit"}>${head}<//>
  <${DocBody} edit=${edit}><div className="card"><${FormBody}><${FormSection} title="Tagihan"><${FormRow}>
    <${Field} label="Tanggal" span=${3} required help="bulan biaya ini terjadi">${edit ? html`<${DateInput} value=${f.date} today=${S.today} onChange=${(v) => set("date", v)} ariaLabel="Tanggal" />` : html`<div className="ro">${fd(d.date)}</div>`}<//>
    <${Field} label="Dibayar Kepada" span=${5} help="tanpa Partner">${edit ? html`<${Txt} value=${f.payee} onChange=${(v) => set("payee", v)} placeholder="mis. PLN, Gaji November 2026" />` : d.payee ? html`<div className="ro">${d.payee}</div>` : html`<div className="ro nil opt">tidak diisi</div>`}<//>
    <${Field} label="Account Hutang" span=${4} help="dari Account Mapping"><div className="ro"><span className="lab">${PAYABLE}</span><span>${ACC[PAYABLE]}</span></div><//>
    <${Field} label="No. Referensi" span=${4} help="opsional">${edit ? html`<input className="inp" value=${f.ref} placeholder="Nomor tagihan atau kuitansi" onChange=${(e) => set("ref", e.target.value)} />` : d.ref ? html`<div className="ro"><span className="mono">${d.ref}</span></div>` : html`<div className="ro nil opt">tidak diisi</div>`}<//>
    <${NoteField} edit=${edit} value=${edit ? f.note : d.note} onChange=${(v) => set("note", v)} placeholder="Keterangan tambahan…" />
  <//><//><${JournalRef} no=${edit ? null : d.jv} />
  ${!edit && d.status === "Diposting" ? html`<p className="fnote"><b>Pembayaran:</b> dibayar ${rp(d.paid)} dari ${rp(d.total)}; sisa ${rp(d.total - d.paid)}.</p>` : null}
  ${edit ? null : html`<${CancelNote} reason=${d.status === "Dibatalkan" ? d.reason : null} />`}<//></div>
  <div className="card" style=${{ marginTop: 14 }}><div className="card-h"><span className="ci"><${Icon} name="coin" size=${15} /></span><div className="ct"><h3>Rincian Biaya</h3><p>Setiap baris mendebit account Jenis Biaya Makloon-nya dan mengkredit Account Hutang Biaya Makloon.</p></div>${edit ? html`<button className="btn sm primary" onClick=${() => setF((x) => ({ ...x, lines: [...x.lines, { key: key(), ct: null, desc: "", amt: "" }] }))}><${Icon} name="plus" size=${14} /> Tambah Biaya</button>` : null}</div>
      <div className="tw"><table className="grid ltab" style=${{ minWidth: 880 }}><thead><tr><th style=${{ width: 40 }}>No</th><th>Jenis Biaya</th><th style=${{ width: 230 }}>Debit / Kredit</th><th className="num" style=${{ width: 170 }}>Jumlah</th><th style=${{ width: edit ? 200 : 220 }}>Keterangan</th>${edit ? html`<th style=${{ width: 40 }} />` : null}</tr></thead>
      <tbody>${src.lines.map((l, i) => { const ct = l.ct ? ctOf(l.ct) : null; return html`<tr key=${l.key}><td className="no">${i + 1}</td>
        <td>${edit ? html`<${Combobox} size="sm" value=${l.ct} placeholder="Pilih Jenis Biaya…" emptyText="Belum ada Jenis Biaya Makloon Lewat Tagihan. Buat di Makloon › Master." options=${S.costTypes.filter((c) => c.active && c.mode === "bill").map((c) => ({ value: c.id, label: c.label, name: c.n }))} onChange=${(v) => setLine(l.key, { ct: v })} />` : html`<${Idc} l=${ct.label} n=${ct.n} />`}</td>
        <td>${ct ? html`<${Idc} l=${"Dr " + ct.acc} n=${ACC[ct.acc]} /><${Idc} l=${"Cr " + PAYABLE} n=${ACC[PAYABLE]} />` : html`<span className="dash">—</span>`}</td>
        <td className="num">${edit ? html`<${MoneyInput} size="sm" value=${l.amt} ariaLabel=${"Jumlah " + (ct?.label ?? "")} onChange=${(v) => setLine(l.key, { amt: v })} />` : html`<span className="mny">${rp(l.amt)}</span>`}</td>
        <td>${edit ? html`<input className="inp sm" value=${l.desc} placeholder="opsional" onChange=${(e) => setLine(l.key, { desc: e.target.value })} />` : html`<span className="mut">${l.desc || html`<span className="dash">—</span>`}</span>`}</td>
        ${edit ? html`<td><button className="iact del" title="Hapus baris" onClick=${() => setF((x) => ({ ...x, lines: x.lines.filter((y) => y.key !== l.key) }))}><${Icon} name="trash" size=${14} /></button></td>` : null}</tr>`; })}
        ${src.lines.length ? null : html`<tr><td colSpan=${7} className="mut" style=${{ textAlign: "center" }}>Belum ada biaya. Tambahkan dengan tombol di atas.</td></tr>`}</tbody>
      <tfoot><tr><td colSpan=${3} style=${{ textAlign: "right" }}><b>Total</b></td><td className="num"><span className="mny"><b>${rp(total)}</b></span></td><td colSpan=${edit ? 2 : 1} /></tr></tfoot></table></div></div>
<//>
  ${d ? html`<${RecordHistory} rows=${S.hist[d.no]} />` : null}
  ${ask ? html`<${PostDialog} title="Posting Tagihan Biaya Makloon?" subject=${d.no} body=${`${rp(d.total)} dibebankan ke biaya produksi ${pname(pk(d.date))} dan menjadi Hutang Biaya Makloon sampai dibayar.`} label="Ya, Posting" run=${() => postBill(d.id)} onCancel=${() => setAsk(false)} onDone=${() => { act(() => postBill(d.id), "Tagihan diposting", d.no); setAsk(false); }} />` : null}
  ${cancel ? html`<${CancelDialog} subject=${d.no} onCancel=${() => setCancel(false)} onConfirm=${(why) => { act(() => cancelDoc("bills", d.id, why), "Dibatalkan", d.no); setCancel(false); }} />` : null}`;
}

// ================================================================ Makloon › Pengeluaran Biaya
/** "Saldo Kas & Bank" above the Pengeluaran register, with its Rincian (cash-balance-tile.tsx). */
function CashTiles() {
  const [open, setOpen] = useState(false), keys = Object.keys(CASH);
  return html`<div className="kpis bud"><button type="button" className="kpi wide" onClick=${() => setOpen(true)}><div className="h"><span className="i t-ok"><${Icon} name="wallet2" size=${14} /></span><span className="l">Saldo Kas & Bank</span><span className="more">Rincian <${Icon} name="chev" size=${11} /></span></div><div className="v stack"><span>${rp(sum(keys, (k) => S.cash[k]))}</span></div><div className="d">${keys.length} resource aktif</div></button></div>
    ${open ? html`<${Dialog} icon="wallet2" tone="ok" width=${640} title="Saldo Kas & Bank" subtitle="Saldo per resource menurut Buku Kas & Bank" onClose=${() => setOpen(false)} foot=${html`<button className="btn primary" onClick=${() => setOpen(false)}>Tutup</button>`}>
      <div className="tw boxed"><table className="grid"><thead><tr><th>Resource</th><th style=${{ width: 132 }}>Entri Terakhir</th><th className="num" style=${{ width: 176 }}>Saldo</th></tr></thead>
      <tbody>${keys.map((k) => { const last = S.pays.filter((p) => p.status === "Diposting" && p.cash === k).map((p) => p.date).sort().pop(); return html`<tr key=${k}><td><${Idc} l=${k} n=${CASH[k].n} /></td><td className="mut">${last ? fd(last) : html`<span className="dash">belum ada entri</span>`}</td><td className="num"><span className="mny">${rp(S.cash[k])}</span></td></tr>`; })}
      <tr className="totrow"><td colSpan=${2}>Total IDR · ${keys.length} resource</td><td className="num"><span className="mny">${rp(sum(keys, (k) => S.cash[k]))}</span></td></tr></tbody></table></div><//>` : null}`;
}
function PayList() {
  const isi = (d) => [d.costs.length ? `${d.costs.length} biaya langsung` : null, d.lines.length ? `${d.lines.length} tagihan` : null].filter(Boolean).join(" · ");
  return html`<${DocumentRegister} module=${M} icon="send" title="Pengeluaran Biaya" sub="Biaya yang dibayar langsung dari Kas & Bank, dan pelunasan Tagihan Biaya Makloon." newLabel="Buat Pengeluaran Biaya" newTo="mkp-baru" searchHint="Cari nomor, dibayar kepada, referensi atau tagihan…" statuses=${["Draft", "Diposting", "Dibatalkan"]} base="mkp-" empty="Catat biaya yang langsung dibayar, atau pelunasan Tagihan Biaya Makloon." banner=${html`<${CashTiles} />`}
    columns=${[{ key: "to", label: "Dibayar Kepada" }, { key: "isi", label: "Isi", width: 200 }, { key: "cash", label: "Kas & Bank", width: 150 }]} valueLabel="Dana Keluar"
    rows=${[...S.pays].reverse().map((d) => ({ id: d.id, no: d.no, status: d.status, date: d.date, editTo: d.status === "Draft" ? `mkp-${d.id}-ubah` : null, search: `${d.payee ?? ""} ${d.ref} ${d.lines.map((l) => S.bills.find((b) => b.id === l.bill).no).join(" ")}`, cells: { to: d.payee || null, isi: isi(d), cash: html`<${Idc} l=${d.cash} n=${CASH[d.cash].n} />` }, value: d.status !== "Dibatalkan" ? html`<${Mny} n=${d.total + d.fee} />` : null }))} />`;
}
/** The open Tagihan Biaya Makloon, to tick what is paid (cash-payment-bill-picker.tsx). */
function BillPicker({ chosen, date, onApply, onClose }) {
  const open = S.bills.filter((b) => b.status === "Diposting" && b.paid < b.total && b.date <= date);
  const [on, setOn] = useState(() => new Set(chosen));
  const allOn = open.length > 0 && open.every((b) => on.has(b.id));
  const toggle = (id, v) => setOn((x) => { const n = new Set(x); v ? n.add(id) : n.delete(id); return n; });
  const picked = open.filter((b) => on.has(b.id));
  return html`<${Dialog} icon="wallet" title="Pilih Tagihan" subtitle="Tagihan Biaya Makloon yang masih terbuka" width=${880} onClose=${onClose}
    foot=${html`<span className="fnote">${picked.length ? `${picked.length} dipilih · lunas bila dibayar ${rp(sum(picked, (b) => b.total - b.paid))}` : "Centang tagihan yang dibayar."}</span><button className="btn" onClick=${onClose}>Batal</button><button className="btn primary" onClick=${() => onApply(picked.map((b) => b.id))}><${Icon} name="check" size=${15} /> Terapkan</button>`}>
    <div className="tw"><table className="grid ltab" style=${{ minWidth: 760 }}><thead><tr><th className="pick"><input type="checkbox" checked=${allOn} aria-label="Pilih semua" onChange=${(e) => setOn(new Set(e.target.checked ? open.map((b) => b.id) : []))} /></th><th>Tagihan</th><th style=${{ width: 118 }}>Tanggal</th><th className="num" style=${{ width: 130 }}>Total</th><th className="num" style=${{ width: 120 }}>Sudah Dibayar</th><th className="num" style=${{ width: 130 }}>Sisa</th></tr></thead>
    <tbody>${open.map((b) => { const v = on.has(b.id); return html`<tr key=${b.id} className=${v ? "clk" : "clk unpicked"} onClick=${() => toggle(b.id, !v)}><td className="pick"><input type="checkbox" checked=${v} aria-label=${"Pilih " + b.no} onClick=${(e) => e.stopPropagation()} onChange=${(e) => toggle(b.id, e.target.checked)} /></td>
      <td><span className="dstack"><span className="d1"><span className="bdg t-vio">Tagihan Biaya</span> <span className="mono">${b.no}</span></span><span className="d2">${b.payee || "—"}</span></span></td><td>${fd(b.date)}</td><td className="num"><span className="mny">${rp(b.total)}</span></td><td className="num">${b.paid ? html`<span className="mny">${rp(b.paid)}</span>` : html`<span className="dash">—</span>`}</td><td className="num"><span className="mny">${rp(b.total - b.paid)}</span></td></tr>`; })}</tbody></table></div><//>`;
}
function PayDoc({ id, mode }) {
  const d = id ? S.pays.find((x) => x.id === id) : null;
  if (id && !d) return html`<${NotFound} />`;
  const edit = mode !== "view";
  const [f, setF, set] = useDocForm(() => {
    if (d) return { ...clone(d), fee: String(d.fee || ""), costs: d.costs.map((l) => ({ ...l, amt: String(l.amt) })), lines: d.lines.map((l) => ({ ...l, amt: String(l.amt) })) };
    const pre = pendingDo?.startsWith?.("pay:") ? +pendingDo.slice(4) : null; if (pre) pendingDo = null;
    const b = pre && S.bills.find((x) => x.id === pre);
    return { date: S.today, cash: "BCA", payee: b?.payee ?? "", ref: "", note: "", fee: "", costs: b ? [] : [{ key: key(), ct: null, desc: "", amt: "" }], lines: b ? [{ bill: b.id, amt: String(b.total - b.paid) }] : [] };
  });
  const [pick, setPick] = useState(false), [ask, setAsk] = useState(() => (d ? takeDo(d.no) : false)), [cancel, setCancel] = useState(false);
  const save = (then) => { const r = act(() => savePay(f, d?.id), then ? null : "Draft disimpan", (x) => x.no); if (r.ok) { if (then) pendingDo = r.r.no; go("mkp-" + r.r.id); } };
  const src = edit ? f : d, amt = (l) => Math.round(Number(l.amt) || 0);
  const costTotal = sum(src.costs, amt), billTotal = sum(src.lines, amt), fee = Math.round(Number(src.fee) || 0), out = costTotal + billTotal + fee;
  const bill = (id2) => S.bills.find((b) => b.id === id2);
  const setCost = (k, patch) => setF((x) => ({ ...x, costs: x.costs.map((l) => (l.key === k ? { ...l, ...patch } : l)) }));
  const status = d?.status ?? "Draft";
  const LOCK = { Diposting: "Terkunci setelah Posting", Dibatalkan: "Pengeluaran Biaya dibatalkan" };
  const head = edit ? html`<${SaveButtons} cancelTo=${d ? "mkp-" + d.id : "mkp"} onSave=${save} step="Posting" icon="check" />`
    : d.status === "Draft" ? html`<${DraftActions} editTo=${`mkp-${d.id}-ubah`} onCancel=${() => setCancel(true)} onStep=${() => setAsk(true)} step="Posting" icon="check" />` : html`<${LockChip}>${LOCK[d.status]}<//>`;
  const bal = S.cash[src.cash], after = bal - out;
  const costOpts = S.costTypes.filter((c) => c.active && c.mode === "direct").map((c) => ({ value: c.id, label: c.label, name: c.n }));
  const costsCard = html`<div className="card"><div className="card-h"><span className="ci"><${Icon} name="coin" size=${15} /></span><div className="ct"><h3>Biaya Langsung</h3><p>Setiap baris mendebit account Jenis Biaya Makloon-nya dan mengkredit Kas & Bank; tanpa tagihan dan tanpa hutang.</p></div>${edit ? html`<button className="btn sm primary" onClick=${() => setF((x) => ({ ...x, costs: [...x.costs, { key: key(), ct: null, desc: "", amt: "" }] }))}><${Icon} name="plus" size=${14} /> Tambah Biaya</button>` : null}</div>
    ${!src.costs.length ? html`<div className="empty sm"><div className="ic"><${Icon} name="coin" size=${18} /></div><h4>Tidak ada biaya langsung</h4><p>${edit ? "Tekan Tambah Biaya untuk biaya yang dibayar saat itu juga." : "Pengeluaran ini hanya melunasi tagihan."}</p></div>`
      : html`<div className="tw"><table className="grid ltab" style=${{ minWidth: 880 }}><thead><tr><th style=${{ width: 40 }}>No</th><th>Jenis Biaya</th><th style=${{ width: 230 }}>Debit / Kredit</th><th className="num" style=${{ width: 170 }}>Jumlah</th><th style=${{ width: edit ? 200 : 220 }}>Keterangan</th>${edit ? html`<th style=${{ width: 40 }} />` : null}</tr></thead>
      <tbody>${src.costs.map((l, i) => { const ct = l.ct ? ctOf(l.ct) : null; return html`<tr key=${l.key}><td className="no">${i + 1}</td>
        <td>${edit ? html`<${Combobox} size="sm" value=${l.ct} placeholder="Pilih Jenis Biaya…" emptyText="Belum ada Jenis Biaya Makloon Dibayar Langsung. Buat di Makloon › Master." options=${costOpts} onChange=${(v) => setCost(l.key, { ct: v })} />` : html`<${Idc} l=${ct.label} n=${ct.n} />`}</td>
        <td>${ct ? html`<${Idc} l=${"Dr " + ct.acc} n=${ACC[ct.acc]} /><${Idc} l=${"Cr " + CASH[src.cash].acc} n=${CASH[src.cash].n} />` : html`<span className="dash">—</span>`}</td>
        <td className="num">${edit ? html`<${MoneyInput} size="sm" value=${l.amt} ariaLabel=${"Jumlah " + (ct?.label ?? "")} onChange=${(v) => setCost(l.key, { amt: v })} />` : html`<span className="mny">${rp(l.amt)}</span>`}</td>
        <td>${edit ? html`<input className="inp sm" value=${l.desc} placeholder="opsional" onChange=${(e) => setCost(l.key, { desc: e.target.value })} />` : html`<span className="mut">${l.desc || html`<span className="dash">—</span>`}</span>`}</td>
        ${edit ? html`<td><button className="iact del" title="Hapus baris" onClick=${() => setF((x) => ({ ...x, costs: x.costs.filter((y) => y.key !== l.key) }))}><${Icon} name="trash" size=${14} /></button></td>` : null}</tr>`; })}</tbody>
      <tfoot><tr><td colSpan=${3} style=${{ textAlign: "right" }}><b>Total</b></td><td className="num"><span className="mny"><b>${rp(costTotal)}</b></span></td><td colSpan=${edit ? 2 : 1} /></tr></tfoot></table></div>`}</div>`;
  const billsCard = html`<div className="card"><div className="card-h"><span className="ci"><${Icon} name="wallet" size=${15} /></span><div className="ct"><h3>Pelunasan Tagihan</h3><p>${edit ? "Isi nilai yang dibayar untuk setiap Tagihan Biaya Makloon; sisanya tetap terbuka." : "Tagihan yang dilunasi pengeluaran ini; bebannya sudah diakui saat tagihan diposting."}</p></div>${edit ? html`<div className="ph-act" style=${{ marginLeft: "auto" }}><button type="button" className="btn sm" onClick=${() => setPick(true)}><${Icon} name="plus" size=${13} /> Pilih Tagihan</button></div>` : null}</div>
    ${!src.lines.length ? html`<div className="empty sm"><div className="ic"><${Icon} name="wallet" size=${18} /></div><h4>Belum ada tagihan dipilih</h4><p>${edit ? html`Tekan <b>Pilih Tagihan</b> untuk melunasi Tagihan Biaya Makloon.` : "Pengeluaran ini tidak melunasi tagihan."}</p></div>`
      : html`<div className="tw"><table className="grid ltab" style=${{ minWidth: edit ? 680 : 560 }}><thead><tr><th style=${{ minWidth: 220 }}>Tagihan</th>${edit ? html`<th className="num" style=${{ width: 140 }}>Sisa Tagihan</th>` : null}<th className="num" style=${{ width: 170 }}>Dibayar</th>${edit ? html`<th style=${{ width: 44 }} />` : null}</tr></thead>
      <tbody>${src.lines.map((l) => { const b = bill(l.bill), left = b.total - b.paid + (d && d.status === "Diposting" ? l.amt : 0), over = Number(l.amt) > left; return html`<tr key=${l.bill} className=${edit && over ? "overrow" : undefined}>
        <td><span className="dstack"><span className="d1"><span className="bdg t-vio">Tagihan Biaya</span> <${Link} className="drl" to=${"mkb-" + b.id}><span className="mono">${b.no}</span><//></span><span className="d2">${b.payee || "—"} · ${fd(b.date)}</span></span></td>
        ${edit ? html`<td className="num"><span className="mny">${rp(left)}</span></td>` : null}
        <td className="num">${edit ? html`<${MoneyInput} size="sm" decimals=${0} over=${over} value=${l.amt} ariaLabel=${"Dibayar " + b.no} onChange=${(v) => setF((x) => ({ ...x, lines: x.lines.map((y) => (y.bill === l.bill ? { ...y, amt: v } : y)) }))} />` : html`<span className="mny">${rp(l.amt)}</span>`}</td>
        ${edit ? html`<td><button type="button" className="iact del" title=${"Hapus " + b.no} onClick=${() => setF((x) => ({ ...x, lines: x.lines.filter((y) => y.bill !== l.bill) }))}><${Icon} name="trash" size=${14} /></button></td>` : null}</tr>`; })}</tbody></table></div>`}</div>`;
  const totals = src.costs.length || src.lines.length ? html`<div className="card" style=${{ marginTop: 14 }}><div className="cardfoot"><div className="impact"><div className="ttl">Pengeluaran Biaya</div><div className="ir"><span>Biaya langsung</span><b>${rp(costTotal)}</b></div><div className="ir"><span>Pelunasan tagihan</span><b>${rp(billTotal)}</b></div><div className="ir"><span>Biaya bank (ditanggung perusahaan)</span>${edit ? html`<span style=${{ width: 160 }}><${MoneyInput} size="sm" decimals=${0} value=${f.fee} ariaLabel="Biaya Bank" onChange=${(v) => set("fee", v)} /></span>` : html`<b>+${rp(fee)}</b>`}</div>${status !== "Draft" ? html`<div className="ir tot"><span>Dana keluar dari bank</span><b>${rp(out)}</b></div>` : null}</div></div></div>` : null;
  const impactCard = (src.costs.length || src.lines.length) && status === "Draft" ? html`<div className="card" style=${{ marginTop: 14 }}><div className="card-h" style=${{ borderBottom: 0 }}><span className="ci"><${Icon} name="send" size=${15} /></span><div className="ct"><h3>Dampak Transaksi (Pengeluaran): <span className="lab">${src.cash}</span></h3><p>${CASH[src.cash].n}</p><p>(1 entri Buku Kas & Bank)</p></div>
    <span className="txsum"><span><i>Saldo Saat Ini</i><b>${rp(bal)}</b></span><span><i>Dana Keluar dari Bank</i><b>${rp(out)}</b></span><span className=${after < 0 ? "k neg" : "k"}><i>${after < 0 ? "Kekurangan" : "Saldo Setelah Posting"}</i><b>${rp(Math.abs(after))}</b></span></span></div></div>` : null;
  return html`<${DocumentHeader} module=${M} trail=${[{ label: "Pengeluaran Biaya", href: "mkp" }]} icon="send" number=${d?.no} placeholder="Pengeluaran Biaya Baru" status=${d?.status} editing=${mode === "edit"}>${head}<//>
  <${DocBody} edit=${edit}><div className="card"><${FormBody}><${FormSection} title="Pengeluaran"><${FormRow}>
    <${Field} label="Kas & Bank" span=${4} required help="sumber dana">${edit ? html`<${Combobox} value=${f.cash} options=${Object.entries(CASH).map(([k, c]) => ({ value: k, label: k, name: c.n }))} placeholder="Pilih Kas & Bank…" onChange=${(v) => set("cash", v)} />` : html`<${Place} l=${d.cash} n=${CASH[d.cash].n} />`}<//>
    <${Field} label="Tanggal Bayar" span=${4} required help="biaya langsung diakui di bulan ini">${edit ? html`<${DateInput} value=${f.date} today=${S.today} onChange=${(v) => set("date", v)} ariaLabel="Tanggal Bayar" />` : html`<div className="ro">${fd(d.date)}</div>`}<//>
    <${Field} label="Dibayar Kepada" span=${4} help="tanpa Partner">${edit ? html`<${Txt} value=${f.payee} onChange=${(v) => set("payee", v)} placeholder="mis. Bengkel Teknik Jaya" />` : d.payee ? html`<div className="ro">${d.payee}</div>` : html`<div className="ro nil opt">tidak diisi</div>`}<//>
    <${Field} label="Referensi Bank" span=${6} help="nomor di mutasi rekening atau kuitansi">${edit ? html`<input className="inp idf" value=${f.ref} placeholder="mis. TRF 0930-551203" autoComplete="off" onChange=${(e) => set("ref", e.target.value)} />` : d.ref ? html`<div className="ro"><span className="mono">${d.ref}</span></div>` : html`<div className="ro nil opt">tidak diisi</div>`}<//>
    <${NoteField} edit=${edit} value=${edit ? f.note : d.note} onChange=${(v) => set("note", v)} placeholder="Catatan internal…" />
  <//><//><${JournalRef} no=${edit ? null : d.jv} />
  ${edit ? null : d.status === "Dibatalkan" ? html`<${CancelNote} reason=${d.reason} />` : html`<p className="fnote">${d.status === "Draft" ? "Draft belum membentuk journal, belum keluar dari Buku Kas & Bank, dan belum mengurangi tagihan." : "Diposting: dana keluar tercatat di Buku Kas & Bank; biaya langsung masuk BOP Makloon bulan ini, dan Hutang Biaya Makloon tagihan yang dibayar berkurang."}</p>`}<//></div>
  <${FormTabs} tabs=${[{ key: "c", label: "Biaya Langsung", icon: "coin", count: src.costs.length, content: costsCard }, { key: "t", label: "Pelunasan Tagihan", icon: "wallet", count: src.lines.length, content: billsCard }]} initial=${src.costs.length || !src.lines.length ? "c" : "t"} foot=${html`${totals}${impactCard}`} /><//>
  ${d ? html`<${RecordHistory} rows=${S.hist[d.no]} />` : null}
  ${pick ? html`<${BillPicker} chosen=${f.lines.map((l) => l.bill)} date=${f.date} onClose=${() => setPick(false)} onApply=${(ids) => { setF((x) => ({ ...x, lines: ids.map((i2) => x.lines.find((l) => l.bill === i2) ?? { bill: i2, amt: String(bill(i2).total - bill(i2).paid) }) })); setPick(false); }} />` : null}
  ${ask ? html`<${PostDialog} title="Posting Pengeluaran Biaya?" subject=${d.no} body=${`${rp(d.total + d.fee)} keluar dari ${CASH[d.cash].n}${d.costTotal ? `; biaya langsung ${rp(d.costTotal)} masuk BOP Makloon ${pname(pk(d.date))}` : ""}${d.lines.length ? `; ${d.lines.length} Tagihan Biaya Makloon dilunasi ${rp(d.billTotal)}` : ""}.`} label="Ya, Posting" run=${() => postPay(d.id)} onCancel=${() => setAsk(false)} onDone=${() => { act(() => postPay(d.id), "Pengeluaran Biaya diposting", d.no); setAsk(false); }} />` : null}
  ${cancel ? html`<${CancelDialog} subject=${d.no} onCancel=${() => setCancel(false)} onConfirm=${(why) => { act(() => cancelDoc("pays", d.id, why), "Dibatalkan", d.no); setCancel(false); }} />` : null}`;
}

// ================================================================ Penutupan HPP Makloon
const unitTxt = (r) => (r.unit == null ? html`<${Dash} />` : html`<span className="mny">${rp2(r.unit)}</span>`);
const QV = ({ v, q, u, note }) => html`<span className="dstack" style=${{ alignItems: "flex-end" }}><span className="d1"><span className="mny">${rp(v)}</span></span><span className="d2"><span className="mono">${qty(q)}</span> ${u}</span>${note ? html`<span className="d2">${note}</span>` : null}</span>`;
function CloseList() {
  const [reset, setReset] = useState(false);
  const rows = PERIODS.map((p) => ({ p, st: periodState(p), f: ["Belum Dimulai", "Tanpa Aktivitas"].includes(periodState(p)) ? null : periodFigures(p) }));
  const cell = (f, fn) => html`<td className="num">${f ? fn(f) : html`<${Dash} />`}</td>`;
  return html`<${DocumentHeader} module=${M} icon="lock" title="Penutupan HPP Makloon" sub="Biaya produksi fiscal period menjadi nilai persediaan barang jadi; yang terjual menjadi HPP."><${Btn} icon="hist" onClick=${() => setReset(true)}>Reset Simulasi<//><//>
  ${reset ? html`<${ConfirmDialog} icon="hist" tone="danger" danger title="Reset simulasi?" subject="Data contoh Oktober – Desember 2026" body="Semua perubahan dihapus dan data contoh dibangun ulang dari awal." confirmLabel="Ya, Reset" onCancel=${() => setReset(false)} onConfirm=${() => { act(() => seed(), "Simulasi direset", "Data contoh dibangun ulang"); setReset(false); }} />` : null}
  <div className="card"><div className="toolbar"><${Select} variant="toolbar" value="2026" options=${[{ value: "2026", label: "Tahun Fiskal: 2026" }]} onChange=${() => {}} /><span className="tspace" /><span className="count"><b>${rows.filter((r) => r.st === "Ditutup").length}</b> dari 12 fiscal period ditutup</span></div>
  <div className="tw"><table className="grid reg" style=${{ minWidth: 1220 }}><thead><tr><th style=${{ width: 150 }}>Fiscal Period</th><th style=${{ width: 150 }}>Status</th><th className="num" style=${{ width: 150 }}>Biaya Produksi</th><th className="num" style=${{ width: 140 }}>WIP Akhir</th><th className="num" style=${{ width: 120 }}>Hasil</th><th className="num" style=${{ width: 120 }}>Terjual</th><th className="num" style=${{ width: 150 }}>HPP</th><th className="num" style=${{ width: 150 }}>Persediaan Akhir</th><th style=${{ width: 160 }}>Journal</th><th className="ra" style=${{ width: 48 }} /></tr></thead>
  <tbody>${rows.map(({ p, st, f }) => html`<tr key=${p} onClick=${() => go("tutup-" + p)}><td><${Link} className="lab" to=${"tutup-" + p} onClick=${(e) => e.stopPropagation()}>${pname(p)}<//></td><td><${Badge} s=${st} /></td>${cell(f, (x) => html`<${Mny} n=${x.cost} />`)}${cell(f, (x) => html`<${Mny} n=${x.wipEnd} />`)}${cell(f, (x) => html`<${Qty} n=${x.tq} u="PCS" />`)}${cell(f, (x) => html`<${Qty} n=${x.sold} u="PCS" />`)}${cell(f, (x) => html`<${Mny} n=${x.hpp} />`)}${cell(f, (x) => html`<${Mny} n=${x.endV} />`)}<td>${S.closes[p] ? html`<${JvLink} no=${S.closes[p].jv} />` : html`<${Dash} />`}</td><td className="acts ra"><span className="ract"><${Link} className="iact" title="Lihat detail" to=${"tutup-" + p} onClick=${(e) => e.stopPropagation()}><${Icon} name="eye" size=${15} /><//></span></td></tr>`)}</tbody></table></div></div>`;
}
/** WIP per kelompok: awal + pemakaian = tersedia; yang terpakai masuk biaya produksi, sisanya terbawa (M22). */
function WipTable({ f }) {
  return html`<div className="tw"><table className="grid" style=${{ minWidth: 940 }}><thead><tr><th>Kelompok HPP</th><th className="num" style=${{ width: 140 }}>WIP Awal</th><th className="num" style=${{ width: 140 }}>Pemakaian Bahan</th><th className="num" style=${{ width: 140 }}>WIP Tersedia</th><th className="num" style=${{ width: 150 }}>Bahan Terpakai</th><th className="num" style=${{ width: 140 }}>WIP Akhir</th></tr></thead>
    <tbody>${f.rows.map((r) => html`<tr key=${r.g.id}><td><${Idc} l=${r.g.label} n=${r.g.n} />${!r.q && r.avail ? html`<div className="rsub">Tanpa barang jadi: seluruh bahan terbawa</div>` : null}</td><td className="num"><${Mny} n=${r.wipOpen} /></td><td className="num"><${Mny} n=${r.issued} /></td><td className="num"><b><${Mny} n=${r.avail} /></b></td><td className="num"><${Mny} n=${r.used} /></td><td className="num"><${Mny} n=${r.wipEnd} /></td></tr>`)}</tbody>
    <tfoot><tr className="totrow"><td style=${{ textAlign: "right" }}>Total</td><td className="num"><${Mny} n=${f.wipOpen} /></td><td className="num"><${Mny} n=${f.issued} /></td><td className="num"><${Mny} n=${f.avail} /></td><td className="num"><${Mny} n=${f.used} /></td><td className="num"><${Mny} n=${f.wipEnd} /></td></tr></tfoot></table></div>`;
}
/** BOP of one period per Jenis Biaya: posted Tagihan lines and posted Pengeluaran Biaya direct costs. */
function bopByCostType(p) {
  const inP = (d) => pk(d.date) === p, out = {};
  for (const b of S.bills.filter((x) => x.status === "Diposting" && inP(x))) for (const l of b.lines) out[l.ct] = (out[l.ct] ?? 0) + l.amt;
  for (const d of S.pays.filter((x) => x.status === "Diposting" && inP(x))) for (const l of d.costs) out[l.ct] = (out[l.ct] ?? 0) + l.amt;
  return out;
}
/**
 * Penutupan sebagai alur, urut seperti Laba Rugi: bahan → BOP → modal → barang jadi → HPP.
 * Per kelompok, tanpa item; satu-satunya isian WIP Akhir (M22). Qty dijumlah hanya bila satuannya sama.
 */
function StoryTable({ f, edit, typed = {}, setTyped }) {
  const rows = f.rows, units = new Set(rows.map((r) => r.g.u)), one = units.size === 1, u = rows[0]?.g.u, cols = rows.length + 2;
  const tot = (k) => sum(rows, (r) => r[k] ?? 0);
  const money = (k) => [...rows.map((r) => html`<${Mny} n=${r[k]} />`), html`<${Mny} n=${tot(k)} />`];
  const qv = (v, q) => [...rows.map((r) => html`<${QV} v=${r[v]} q=${r[q]} u=${r.g.u} />`), one ? html`<${QV} v=${tot(v)} q=${tot(q)} u=${u} />` : html`<${Mny} n=${tot(v)} />`];
  const per = (v, q) => [...rows.map((r) => (r[q] ? html`<span className="mny">${rp2(r[v] / r[q])}</span>` : html`<${Dash} />`)), one && tot(q) ? html`<span className="mny">${rp2(tot(v) / tot(q))}</span>` : html`<${Dash} />`];
  const line = (cls, d, name, cells) => html`<tr className=${cls}><td className=${"stn " + d}><span className="stc"><span className="nm">${name}</span></span></td>${cells.map((x, i) => html`<td key=${i} className="num">${x}</td>`)}</tr>`;
  const step = (title) => html`<tr className="st-step"><td className="stn" colSpan=${cols}><span className="stc"><span className="nm">${title}</span></span></td></tr>`;
  const wipEndCell = (r) => {
    if (!edit || !r.q || !r.avail) return html`<${Mny} n=${r.wipEnd} />`;
    return html`<${MoneyInput} size="sm" value=${typed[r.g.id] ?? ""} placeholder="Wajib diisi" over=${r.typed && (r.wipEnd < 0 || r.wipEnd > r.avail)} ariaLabel=${"WIP Akhir " + r.g.label} onChange=${(v) => setTyped(r.g.id, v)} />`;
  };
  const blank = rows.map(() => "");
  const bop = bopByCostType(f.p), costTypes = S.costTypes.filter((c) => bop[c.id]);
  return html`<div className="tw"><table className="grid stm" style=${{ minWidth: 260 + 190 * (rows.length + 1), tableLayout: "fixed" }}>
    <colgroup><col />${rows.map((r) => html`<col key=${r.g.id} style=${{ width: 190 }} />`)}<col style=${{ width: 190 }} /></colgroup>
    <thead><tr><th>Alur</th>${rows.map((r) => html`<th key=${r.g.id} className="num"><${Idc} l=${r.g.label} n=${r.g.n} /></th>`)}<th className="num">Total</th></tr></thead>
    <tbody>
      ${step("1 · Bahan")}
      ${line("", "d1", "WIP awal", money("wipOpen"))}
      ${line("", "d1", "Pemakaian bahan", money("issued"))}
      ${line("st-cat", "d1", "Bahan tersedia", money("avail"))}
      ${line("", "d1", "WIP akhir (sisa)", [...rows.map(wipEndCell), html`<${Mny} n=${tot("wipEnd")} />`])}
      ${line("totrow st-res", "", "Bahan terpakai", money("used"))}
      ${step("2 · BOP")}
      ${costTypes.map((c) => line("", "d1", c.n, [...blank, html`<${Mny} n=${bop[c.id]} />`]))}
      ${line("st-cat", "d1", "Total BOP", [...blank, html`<${Mny} n=${f.bop} />`])}
      ${line("totrow st-res", "", "BOP per kelompok", money("bop"))}
      ${line("totrow st-res", "", "Modal produksi", money("cost"))}
      ${line("st-par", "d1", "Biaya per satuan hasil", per("cost", "q"))}
      ${step("3 · Barang jadi")}
      ${line("", "d1", "Persediaan awal", qv("openV", "openQ"))}
      ${line("", "d1", "Hasil produksi", qv("cost", "q"))}
      ${line("totrow st-res", "", "Tersedia dijual", qv("avV", "avQ"))}
      ${step("4 · Penjualan")}
      ${line("", "d1", "Terjual", [...rows.map((r) => html`<${Qty} n=${r.sold} u=${r.g.u} />`), one ? html`<${Qty} n=${tot("sold")} u=${u} />` : html`<${Dash} />`])}
      ${line("totrow st-res", "", "Nilai HPP", money("hpp"))}
      ${line("totrow st-res", "", "HPP per satuan", per("hpp", "sold"))}
    </tbody></table></div>`;
}
/** Persediaan dan HPP: per kelompok, barang jadinya di bawahnya; rata-rata per item. */
function StockTable({ f }) {
  const avg = (v, q) => (q ? rp2(v / q) : "—");
  const row = (x, u, head) => html`<td className="num"><${QV} v=${x.openV} q=${x.openQ} u=${u} /></td><td className="num"><${QV} v=${x.cost} q=${head ? x.q : x.prod} u=${u} /></td><td className="num"><${QV} v=${x.avV} q=${x.avQ} u=${u} note=${"rata-rata " + avg(x.avV, x.avQ)} /></td><td className="num"><${Qty} n=${x.sold} u=${u} /></td><td className="num">${head ? html`<b><${Mny} n=${x.hpp} /></b>` : html`<${Mny} n=${x.hpp} />`}</td><td className="num"><${QV} v=${x.endV} q=${x.endQ} u=${u} /></td>`;
  return html`<div className="tw"><table className="grid ltab" style=${{ minWidth: 940, tableLayout: "fixed" }}><thead><tr><th>Kelompok / Barang Jadi</th><th className="num" style=${{ width: 125 }}>Persediaan Awal</th><th className="num" style=${{ width: 125 }}>Biaya Produksi</th><th className="num" style=${{ width: 180 }}>Tersedia</th><th className="num" style=${{ width: 100 }}>Terjual</th><th className="num" style=${{ width: 120 }}>HPP</th><th className="num" style=${{ width: 130 }}>Persediaan Akhir</th></tr></thead>
    <tbody>${f.rows.map((r) => html`<${Fragment} key=${r.g.id}><tr className="grp"><td><b><${Idc} l=${r.g.label} n=${r.g.n} /></b></td>${row(r, r.g.u, true)}</tr>
      ${r.items.map((i) => html`<tr key=${i.c}><td className="wrapok" style=${{ paddingLeft: 30 }}><${ItemCell} c=${i.c} /></td>${row(i, r.g.u, false)}</tr>`)}<//>`)}</tbody>
    <tfoot><tr className="totrow"><td style=${{ textAlign: "right" }}>Total</td><td className="num"><${Mny} n=${f.openV} /></td><td className="num"><${Mny} n=${f.cost} /></td><td /><td className="num"><${Qty} n=${f.sold} u="PCS" /></td><td className="num"><${Mny} n=${f.hpp} /></td><td className="num"><${Mny} n=${f.endV} /></td></tr></tfoot></table></div>`;
}
function ClosePage({ p }) {
  if (!PERIODS.includes(p)) return html`<${NotFound} />`;
  const [typed, setTypedAll] = useState({}), [note, setNote] = useState("");
  const setTyped = (g, v) => setTypedAll((x) => ({ ...x, [g]: v }));
  const nums = Object.fromEntries(Object.entries(typed).filter(([, v]) => v !== "").map(([g, v]) => [g, Number(v)]));
  const st = periodState(p), c = S.closes[p], f = c ? periodFigures(p) : figures(p, nums), raw = figures(p), checks = c ? null : checklist(p);
  const [ask, setAsk] = useState(false), [wipe, setWipe] = useState(false);
  const can = checks && checks.every((x) => x.ok);
  const docs = (list, base, cols) => (list.length ? html`<div className="card"><div className="tw"><table className="grid" style=${{ minWidth: 640 }}><thead><tr><th style=${{ width: 170 }}>Nomor</th><th style=${{ width: 96 }}>Tanggal</th>${cols.map((x) => html`<th key=${x[0]} className=${x[2] ? "num" : ""} style=${{ width: x[3] }}>${x[0]}</th>`)}</tr></thead><tbody>${list.map((d) => html`<tr key=${d.id}><td><${DocLink} d=${d} base=${base} /></td><td>${fd(d.date)}</td>${cols.map((x) => html`<td key=${x[0]} className=${x[2] ? "num" : ""}>${x[1](d)}</td>`)}</tr>`)}</tbody></table></div></div>` : html`<div className="card"><${Empty} sm icon="file" title="Tidak ada dokumen" body="Belum ada dokumen yang diposting di fiscal period ini." /></div>`);
  return html`<${DocumentHeader} module=${M} trail=${[{ label: "Penutupan HPP Makloon", href: "tutup" }]} icon="lock" title=${pname(p)} current=${pname(p)} tags=${html`<${Badge} s=${st} />`}>${!c && p <= pk(S.today) ? html`<${Btn} icon="trash" onClick=${() => setWipe(true)}>Kosongkan Bulan<//>` : null}${!c && pend(p) < S.today ? html`<${Btn} kind="primary" icon="lock" onClick=${() => setAsk(true)}>Tutup HPP Makloon<//>` : null}<//>
  ${checks ? html`<div className="card" style=${{ marginBottom: 14 }}><div className="card-h"><span className=${"ci mi sm " + (checks.some((x) => !x.ok) ? "t-warn" : "t-ok")}><${Icon} name=${checks.some((x) => !x.ok) ? "warn" : "check"} size=${16} /></span><span className="ct">Syarat penutupan — ${pname(p)}</span><span className="bdg s-mute">${checks.filter((x) => x.ok).length}/${checks.length} terpenuhi</span></div><div className="tw"><table className="grid"><thead><tr><th style=${{ width: 40 }} /><th style=${{ width: 320 }}>Syarat</th><th>Hasil pemeriksaan</th></tr></thead><tbody>${checks.map((x) => html`<tr key=${x.t}><td><span className=${"mi sm " + (x.ok ? "t-ok" : "t-bad")}><${Icon} name=${x.ok ? "check" : "block"} size=${14} /></span></td><td className="pri">${x.t}</td><td className="mut">${x.d}</td></tr>`)}</tbody></table></div></div>` : null}
  <div className="card" style=${{ marginBottom: 14 }}><${CardHead} icon="calc" title="Alur Penutupan" sub=${c ? `Ditutup ${fd(c.at)} · journal bertanggal ${fd(c.date)}` : "Isi WIP Akhir tiap kelompok."} /><${StoryTable} f=${f} edit=${!c} typed=${typed} setTyped=${setTyped} />
    <div className="card-b"><${EditCtx.Provider} value=${!c}><${FormRow}><${Field} label="Catatan Penutupan" span=${12} required help="dasar angka WIP Akhir, mis. hitung fisik">${c ? html`<div className="ro multi">${c.note}</div>` : html`<textarea className="ta" rows=${2} value=${note} placeholder="mis. Hitung fisik 30/11: sisa bahan di tangki mixing…" onChange=${(e) => setNote(e.target.value)} />`}<//><//><//></div></div>
  ${c ? html`<div className="card" style=${{ marginBottom: 14 }}><${CardHead} icon="book" title="Journal Penutupan" sub=${c.no}><${JvLink} no=${c.jv} /><//><div className="card-b"><${JournalTable} lines=${S.journals.find((j) => j.no === c.jv).lines} /></div></div>` : null}
  <${FormTabs} tabs=${[
    { key: "i", label: "Pemakaian Bahan", icon: "send", count: raw.issues.length, content: docs(raw.issues, "mki-", [["Kelompok HPP", (d) => groupOf(d.grp).n, 0, 160], ["Nilai", (d) => html`<${Mny} n=${d.value} />`, 1, 150]]) },
    { key: "b", label: "Tagihan Biaya", icon: "file", count: raw.bills.length, content: docs(raw.bills, "mkb-", [["Dibayar Kepada", (d) => d.payee || html`<${Dash} />`, 0, 220], ["Nilai", (d) => html`<${Mny} n=${d.total} />`, 1, 150]]) },
    { key: "p", label: "Pengeluaran Biaya", icon: "coin", count: raw.pays.length, content: docs(raw.pays, "mkp-", [["Dibayar Kepada", (d) => d.payee || html`<${Dash} />`, 0, 220], ["Biaya Langsung", (d) => html`<${Mny} n=${d.costTotal} />`, 1, 150]]) },
    { key: "r", label: "Penerimaan Barang Jadi", icon: "down", count: raw.receipts.length, content: docs(raw.receipts, "mkr-", [["Barang Jadi", (d) => d.lines.map((l) => itemName(l.item)).join(", "), 0, 320], ["Qty", (d) => html`<${Qty} n=${sum(d.lines, (l) => l.qty)} u="PCS" />`, 1, 120]]) },
    { key: "s", label: "Delivery Note", icon: "send", count: raw.dns.length, content: docs(raw.dns, "dn-", [["Customer", (d) => CUST[d.cust], 0, 240], ["Barang Jadi", (d) => d.lines.map((l) => itemName(l.item)).join(", "), 0, 280], ["Qty", (d) => html`<${Qty} n=${sum(d.lines, (l) => l.qty)} u="PCS" />`, 1, 120]]) },
  ]} />
  ${c ? html`<${RecordHistory} rows=${S.hist[c.no]} />` : null}
  ${wipe ? html`<${ConfirmDialog} icon="trash" tone="danger" danger title=${`Kosongkan ${pname(p)}?`} subject=${pname(p)} body=${`Simulasi: semua Pemakaian Bahan, Penerimaan Barang Jadi, Tagihan Biaya Makloon, Pengeluaran dan Delivery Note bertanggal ${pname(p)} dan sesudahnya dihapus. Saldo Kas & Bank dan stok tetap seperti akhir ${pname(prevP(p) ?? p)}.`} confirmLabel="Ya, Kosongkan" onCancel=${() => setWipe(false)} onConfirm=${() => { act(() => seed(p), "Bulan dikosongkan", pname(p)); setWipe(false); }} />` : null}
  ${ask ? html`<${PostDialog} icon="lock" title=${`Tutup HPP Makloon ${pname(p)}?`} subject=${pname(p)} body=${`WIP akhir ${rp(f.wipEnd)} terbawa ke bulan berikutnya; bahan terpakai ${rp(f.used)} ditambah BOP ${rp(f.bop)} menjadi modal produksi ${rp(f.cost)}, yang masuk ke persediaan barang jadi, lalu ${qty(f.sold)} PCS yang terjual menjadi HPP ${rp(f.hpp)}. Setelah ini dokumen Makloon dan Delivery Note barang jadi makloon bertanggal ${pname(p)} tidak bisa diposting, dan penutupan tidak bisa dibatalkan.`} label="Ya, Tutup" run=${() => closePeriod(p, nums, note)} onCancel=${() => setAsk(false)} onDone=${() => { act(() => closePeriod(p, nums, note), "HPP Makloon ditutup", pname(p)); setAsk(false); }} />` : null}`;
}

// ================================================================ Laporan HPP Makloon per Fiscal Period
function HppReport() {
  const [from, setFrom] = useState("2026-01"), [to, setTo] = useState("2026-12"), [run, setRun] = useState({ from: "2026-01", to: "2026-12", at: new Date() });
  const [open, setOpen] = useState({});
  const ps = PERIODS.filter((p) => p >= run.from && p <= run.to && ["Ditutup", "Berjalan", "Siap Ditutup", "Belum Bisa Ditutup"].includes(periodState(p)));
  const popts = PERIODS.map((p) => ({ value: p, label: pname(p) }));
  return html`<div className="ph"><div className="crumb"><span>${M}</span><span>/</span><span>Laporan</span><span>/</span><span className="cur">HPP Makloon per Fiscal Period</span></div>
    <div className="ph-row"><h1><span className="ph-ico"><${Icon} name="trend" size=${16} /></span>HPP Makloon per Fiscal Period<span className="bdg t-slate">Laporan</span></h1><div className="ph-act"><${Btn} icon="down" size=${13}>Unduh XLSX<//><${Btn} kind="primary" onClick=${() => setRun({ from, to, at: new Date() })}>Tampilkan<//></div></div>
    <div className="rfil"><div className="rrow"><span className="rl">Tahun Fiskal</span><div className="rf" style=${{ minWidth: 110 }}><${Select} value="2026" options=${[{ value: "2026", label: "2026" }]} onChange=${() => {}} /></div><span className="rl">Dari</span><div className="rf wide"><${Select} value=${from} options=${popts} onChange=${setFrom} /></div><span className="rl">Sampai</span><div className="rf wide"><${Select} value=${to} options=${popts} onChange=${setTo} /></div></div></div></div>
  <div className="card"><div className="card-b">
    <div className="rhead"><span className="count"><b>${ps.length}</b> fiscal period · ${pname(run.from)} – ${pname(run.to)}</span><div className="tspace" /></div>
    ${ps.length ? ps.map((p) => { const f = periodFigures(p), c = S.closes[p], shut = open[p] === false; return html`<div className="cblock" key=${p}><div className="cbh" role="button" tabIndex=${0} onClick=${() => setOpen({ ...open, [p]: shut })}><span className=${"chev" + (shut ? "" : " o")}><${Icon} name="chev" size=${13} /></span><b>${pname(p)}</b><span className=${"bdg " + (c ? "s-ok" : "t-warn")}>${c ? "Ditutup" : "Sementara"}</span><span className="cbn">Biaya produksi ${rp(f.cost)} · WIP akhir ${rp(f.wipEnd)} · ${qty(f.tq)} PCS · terjual ${qty(f.sold)} PCS</span><span className="cbo2">${f.rows.map((r) => `HPP ${r.g.label} ${rp(r.hpp)}`).join("   ")}</span></div>${shut ? null : html`<${WipTable} f=${f} /><${StockTable} f=${f} />`}</div>`; })
      : html`<div className="empty sm"><div className="ic"><${Icon} name="trend" size=${20} /></div><h4>Tidak ada data</h4><p>Belum ada aktivitas Makloon di rentang fiscal period ini.</p></div>`}
  </div></div><p className="rstamp">Dibuat ${run.at.toLocaleDateString("id-ID", { day: "2-digit", month: "2-digit", year: "numeric" })} ${run.at.toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit" })}</p>`;
}

// ================================================================ Persediaan › Delivery Note
function DnList() {
  return html`<${DocumentRegister} module="Persediaan" icon="truck" title="Delivery Note" sub="Barang yang keluar dari gudang menurut Delivery Order." newLabel="Buat Delivery Note" newTo="dn-baru" searchHint="Cari nomor SJ, DO, PO Customer, customer atau gudang…" statuses=${["Draft", "Diposting", "Dibatalkan"]} base="dn-" empty="Delivery Note dibuat dari Delivery Order yang sudah diterbitkan."
    partnerLabel="Customer" sourceLabel="Delivery Order" columns=${[{ key: "warehouse", label: "Gudang", width: 90 }, { key: "lines", label: "Baris", width: 54, num: 1 }]} valueLabel="HPP"
    rows=${[...S.dns].reverse().map((d) => ({ id: d.id, no: d.no, status: d.status, date: d.date, editTo: d.status === "Draft" ? `dn-${d.id}-ubah` : null, search: `${CUST[d.cust]} ${d.lines.map((l) => l.item + " " + itemName(l.item)).join(" ")}`, partner: { label: d.cust, name: CUST[d.cust] }, source: { no: doOf(d.cust).no, note: doOf(d.cust).co, lab: true }, cells: { warehouse: html`<span className="lab">${d.wh}</span>`, lines: d.lines.length }, value: d.status === "Diposting" ? html`<${Mny} n=${0} />` : null }))} />`;
}
function DnDoc({ id, mode }) {
  const d = id ? S.dns.find((x) => x.id === id) : null;
  if (id && !d) return html`<${NotFound} />`;
  const edit = mode !== "view";
  const [f, setF, set, setLine] = useDocForm(() => (d ? { veh: "", drv: "", ...clone(d) } : { date: S.today, wh: "GBJ", cust: null, veh: "", drv: "", note: "", lines: [] }));
  const [lotFor, setLotFor] = useState(null), [ask, setAsk] = useState(() => (d ? takeDo(d.no) : false)), [cancel, setCancel] = useState(false);
  const save = (then) => { const r = act(() => Object.assign(saveDn(f, d?.id), { veh: f.veh, drv: f.drv }), then ? null : "Draft disimpan", (x) => x.no); if (r.ok) { if (then) pendingDo = r.r.no; go("dn-" + r.r.id); } };
  const opts = Object.entries(S.items).filter(([, it]) => it.cat === "BJ").map(([c, it]) => ({ value: c, label: c, name: it.n, hint: CATS[it.cat].n, off: f.lines.some((l) => l.item === c) }));
  const src = edit ? f : d, posted = !edit && d.status === "Diposting", draft = (d?.status ?? "Draft") === "Draft";
  const LOCK = { Diposting: "Sudah diposting", Dibatalkan: "Delivery Note dibatalkan" };
  const lotCell = (l) => {
    if (!l.item) return null;
    const u = ITEM(l.item).u, picked = sum(l.picks, (p) => Number(p.q) || 0), need = Number(l.qty) || 0, full = need > 0 && Math.abs(picked - need) < 1e-9;
    if (edit) return html`<button className="btn sm" disabled=${!(need > 0)} title=${need > 0 ? undefined : "Isi Qty dulu"} onClick=${() => setLotFor(l.key)}><${Icon} name="layers" size=${14} /> ${l.picks.length ? `${l.picks.length} lot` : "Pilih Lot"}</button><span className=${full ? "fulltag" : "overtag"}>${need > 0 ? `${qty(picked)} / ${qty(need)} ${u}${full ? "" : " · belum penuh"}` : "isi Qty dulu"}</span>`;
    if (!l.picks.length) return html`<span className="overtag">Belum dipilih</span>`;
    return html`<span className="dstack" style=${{ gap: 6 }}>${l.picks.map((p) => { const lot = S.lots.find((x) => x.id === p.lot); return html`<span key=${p.lot} className="dstack"><span className="lab" title=${lot?.no}>${lot?.no}</span><span className="d2">${qty(p.q)} ${u}${lot?.exp ? ` · ED ${fd(lot.exp)}` : ""}</span>${posted ? html`<span className="mny">Rp 0</span>` : null}</span>`; })}${draft && !full ? html`<span className="overtag">${qty(picked)} dari ${qty(need)} · belum penuh</span>` : null}</span>`;
  };
  const addButton = (cta) => html`<button className=${"btn sm primary" + (cta ? " cta" : "")} onClick=${() => setF((x) => ({ ...x, lines: [...x.lines, { key: key(), item: null, qty: "", picks: [] }] }))}><${Icon} name="plus" size=${14} /> Tambah Item</button>`;
  const linesCard = html`<div className="card"><div className="card-h"><span className="ci"><${Icon} name="box" size=${15} /></span><div className="ct"><h3>Barang Keluar</h3><p>${edit ? "Pilih barang jadi makloon lewat Tambah Item, isi Qty yang keluar, lalu pilih lotnya dalam satuan dasar." : posted ? "Setiap lot keluar bernilai 0; HPP-nya diakui di Penutupan HPP Makloon." : "Jumlah per barang dan lot yang dipilih."} Harga jual dan pajak tetap di PO Customer.</p></div>${edit && src.cust && src.lines.length ? addButton() : null}</div>
    ${!src.lines.length ? html`<div className="empty sm"><div className="ic"><${Icon} name="box" size=${18} /></div><h4>${src.cust ? "Belum ada barang" : "Pilih Delivery Order dulu…"}</h4><p>${src.cust ? "Pilih barang Delivery Order yang keluar dengan Delivery Note ini." : "Barang yang dapat dikirim mengikuti baris Delivery Order yang sudah diterbitkan."}</p>${edit && src.cust ? addButton(true) : null}</div>`
      : html`<div className="tw"><table className="grid ltab" style=${{ minWidth: 750 + (posted ? 250 : 0) }}><thead><tr><th style=${{ width: 40 }}>No</th><th style=${{ width: 130 }}>Sales Order</th><th>Barang</th><th style=${{ width: edit ? 200 : 120 }}>Qty</th><th style=${{ width: edit ? 180 : 200 }}>Lot</th>${posted ? html`<th className="num" style=${{ width: 120 }}>Harga Pokok</th><th className="num" style=${{ width: 130 }}>HPP</th>` : null}${edit ? html`<th style=${{ width: 40 }} />` : null}</tr></thead>
      <tbody>${src.lines.map((l, i) => { const u = l.item ? ITEM(l.item).u : ""; return html`<tr key=${l.key}><td className="no">${i + 1}</td><td>${src.cust ? html`<span className="lab">${doOf(src.cust).so}</span>` : null}</td>
        <td>${edit ? html`<${Combobox} size="sm" value=${l.item} options=${opts} placeholder="Pilih barang…" onChange=${(v) => setLine(l.key, { item: v, picks: [] })} />` : html`<${ItemCell} c=${l.item} />`}</td>
        <td>${edit ? html`<div className="qcell"><${MoneyInput} size="sm" decimals=${4} value=${String(l.qty ?? "")} ariaLabel=${"Qty " + (l.item ?? "")} onChange=${(v) => setLine(l.key, { qty: v, picks: [] })} /><span className="qu">${u}</span></div>` : html`<span className="qview"><span className="mny">${qty(l.qty)}</span><span className="lab">${u}</span></span>`}</td>
        <td>${lotCell(l)}</td>
        ${posted ? html`<td className="num"><span className="mny">Rp 0</span></td><td className="num"><span className="mny">Rp 0</span></td>` : null}
        ${edit ? html`<td><button className="iact del" title="Hapus baris" onClick=${() => setF((x) => ({ ...x, lines: x.lines.filter((y) => y.key !== l.key) }))}><${Icon} name="trash" size=${14} /></button></td>` : null}</tr>`; })}</tbody></table></div>`}</div>`;
  const lf = lotFor && f.lines.find((l) => l.key === lotFor);
  const head = edit ? html`<${SaveButtons} cancelTo=${d ? "dn-" + d.id : "dn"} onSave=${save} step="Posting" icon="check" />`
    : d.status === "Draft" ? html`<${DraftActions} editTo=${`dn-${d.id}-ubah`} onCancel=${() => setCancel(true)} onStep=${() => setAsk(true)} step="Posting" icon="check" />` : html`<${LockChip}>${LOCK[d.status]}<//>`;
  const txt = (k, ph) => (edit ? html`<input className="inp" value=${f[k]} placeholder=${ph} onChange=${(e) => set(k, e.target.value)} />` : d[k] ? html`<div className="ro">${d[k]}</div>` : html`<div className="ro nil opt">tidak diisi</div>`);
  return html`<${DocumentHeader} module="Persediaan" trail=${[{ label: "Delivery Note", href: "dn" }]} icon="truck" number=${d?.no} placeholder="Delivery Note Baru" status=${d?.status} editing=${mode === "edit"}>${head}<//>
  <${DocBody} edit=${edit}><div className="card"><${FormBody}><${FormSection} title="Sumber"><${FormRow}>
    <${Field} label="Tujuan" span=${4} locked=${edit} help="menentukan sumber dan jurnalnya"><div className="ro">Pengiriman Penjualan</div><//>
    <${Field} label="Delivery Order" span=${4} required=${mode === "new"} locked=${mode === "edit"} help=${mode === "new" ? "yang sudah diterbitkan" : undefined}>${mode === "new" ? html`<${Combobox} value=${doOf(f.cust)?.no ?? null} placeholder="Pilih Delivery Order…" emptyText="Belum ada Delivery Order yang diterbitkan." options=${DOS.map((x) => ({ value: x.no, label: x.no, name: CUST[x.cust] }))} onChange=${(v) => set("cust", DOS.find((x) => x.no === v).cust)} />` : html`<div className="ro"><span className="drl"><span className="mono">${doOf(src.cust).no}</span></span></div>`}<//>
    <${Field} label="PO Customer" span=${4}>${src.cust ? html`<div className="ro"><span className="drl"><span className="mono">${doOf(src.cust).co}</span></span></div>` : html`<div className="ro nil">Pilih Delivery Order dulu…</div>`}<//>
    <${Field} label="Customer" span=${12}>${src.cust ? html`<${Place} l=${src.cust} n=${CUST[src.cust]} />` : html`<div className="ro nil">Pilih Delivery Order dulu…</div>`}<//>
  <//><//><${FormSection} title="Pengiriman"><${FormRow}>
    <${Field} label="Tanggal Kirim" span=${3} required help="hari barang keluar">${edit ? html`<${DateInput} value=${f.date} today=${S.today} onChange=${(v) => set("date", v)} ariaLabel="Tanggal Kirim" />` : html`<div className="ro">${fd(d.date)}</div>`}<//>
    <${Field} label="Gudang" span=${3}>${edit ? html`<${Select} value=${f.wh} options=${Object.entries(WH).map(([k, n]) => ({ value: k, label: k, name: n }))} onChange=${(v) => setF((x) => ({ ...x, wh: v, lines: x.lines.map((l) => ({ ...l, picks: [] })) }))} ariaLabel="Gudang" />` : html`<${Place} l=${d.wh} n=${WH[d.wh]} />`}<//>
    <${Field} label="No. Kendaraan" span=${3}>${txt("veh", "B 1234 XYZ")}<//>
    <${Field} label="Pengemudi" span=${3}>${txt("drv", "Nama pengemudi")}<//>
    <${NoteField} edit=${edit} value=${edit ? f.note : d.note} onChange=${(v) => set("note", v)} placeholder="Catatan pada surat jalan…" />
  <//><//>
  ${!edit && d.status === "Dibatalkan" ? html`<${CancelNote} reason=${d.reason} />` : html`<p className="fnote">${posted ? "Diposting: barang sudah keluar dari stok tanpa nilai dan tanpa journal; HPP-nya diakui di Penutupan HPP Makloon. Koreksi dengan dokumen baru." : "Draft belum mengubah stok; Posting mengeluarkan setiap lot dari stok tanpa nilai dan tanpa journal."}</p>`}<//></div>
  <${FormTabs} tabs=${[{ key: "b", label: "Barang", icon: "box", count: src.lines.length, content: linesCard }]} /><//>
  ${d ? html`<${RecordHistory} rows=${S.hist[d.no]} />` : null}
  ${lf ? html`<${LotDialog} wh=${f.wh} item=${lf.item} need=${Number(lf.qty)} picks=${lf.picks} onClose=${() => setLotFor(null)} onApply=${(p) => { setLine(lf.key, { picks: p }); setLotFor(null); }} />` : null}
  ${ask ? html`<${PostDialog} title="Posting Delivery Note?" subject=${d.no} body=${`Barang keluar dari ${WH[d.wh]} ke ${CUST[d.cust]}.`} label="Ya, Posting" run=${() => postDn(d.id)} onCancel=${() => setAsk(false)} onDone=${() => { act(() => postDn(d.id), "Delivery Note diposting", d.no); setAsk(false); }} />` : null}
  ${cancel ? html`<${CancelDialog} subject=${d.no} onCancel=${() => setCancel(false)} onConfirm=${(why) => { act(() => cancelDoc("dns", d.id, why), "Dibatalkan", d.no); setCancel(false); }} />` : null}`;
}

// ================================================================ masters (src/components/master/entity-list.tsx, entity-form.tsx)
const StatusBdg = ({ on }) => html`<span className=${"bdg " + (on ? "s-ok" : "s-mute")}>${on ? "Aktif" : "Nonaktif"}</span>`;
/** A registry list: sortable headings, Status filter, eye · pen · gear on each row. */
function RegList({ module, icon, title, sub, newLabel, newTo, cols, rows }) {
  const [q, setQ] = useState(""), [st, setSt] = useState(""), [page, setPage] = useState(1), [per, setPer] = useState(25);
  const shown = rows.filter((r) => (!st || (st === "Active") === r.active) && (!q || r.search.toLowerCase().includes(q.toLowerCase())));
  const pages = Math.max(1, Math.ceil(shown.length / per)), cur = Math.min(page, pages), active = [q, st].filter(Boolean).length;
  const create = newLabel ? html`<${Link} className="btn primary" to=${newTo}><${Icon} name="plus" size=${15} /> ${newLabel}<//>` : null;
  return html`<${DocumentHeader} module=${module} icon=${icon} title=${title} sub=${sub}>${create}<//>
  <div className="card"><div className="toolbar"><${SearchField} value=${q} onChange=${setQ} placeholder=${`Cari di ${title}…`} />
    <${Select} variant="toolbar" value=${st} set=${Boolean(st)} ariaLabel="Filter status" options=${[{ value: "", label: "Status: semua" }, { value: "Active", label: "Aktif" }, { value: "Inactive", label: "Nonaktif" }]} onChange=${setSt} />
    ${active ? html`<button className="btn sm ghost" onClick=${() => { setQ(""); setSt(""); }}>Bersihkan filter (${active})</button>` : null}<div className="tspace" /><span className="count"><b>${shown.length}</b> dari ${rows.length} data</span></div>
  ${shown.length ? html`<div className="tw"><table className="grid"><thead><tr><th style=${{ width: 38 }}>No</th>${cols.map((c, i) => html`<th key=${i} className=${"srt" + (c.num ? " num" : "")} style=${c.width ? { width: c.width } : undefined} title=${"Urutkan " + c.label}>${c.label}<span className="ar">▲</span></th>`)}<th style=${{ width: 88 }} /></tr></thead>
    <tbody>${shown.slice((cur - 1) * per, cur * per).map((r, i) => html`<tr key=${r.id} onClick=${() => go(r.to)}><td className="no">${(cur - 1) * per + i + 1}</td>${r.cells.map((v, j) => html`<td key=${j} className=${cols[j].primary ? "pri" : cols[j].num ? "num" : undefined}>${v ?? html`<span className="dash">—</span>`}</td>`)}
      <td className="acts"><span className="ract"><button className="iact" title="Lihat detail" onClick=${(e) => { e.stopPropagation(); go(r.to); }}><${Icon} name="eye" size=${15} /></button>${r.editTo ? html`<button className="iact" title="Ubah" onClick=${(e) => { e.stopPropagation(); go(r.editTo); }}><${Icon} name="pen" size=${15} /></button>` : html`<span className="sp" />`}${r.onToggle ? html`<button className="iact" title=${r.active ? "Nonaktifkan" : "Aktifkan"} onClick=${(e) => { e.stopPropagation(); r.onToggle(); }}><${Icon} name="gear" size=${15} /></button>` : html`<span className="sp" />`}</span></td></tr>`)}</tbody></table></div>
    <${Pager} page=${cur} pages=${pages} total=${shown.length} per=${per} setPage=${setPage} setPer=${setPer} />`
  : html`<div className="empty"><div className="ic"><${Icon} name=${active ? "srch" : icon} size=${20} /></div><h4>${active ? "Tidak ada yang cocok" : "Belum ada " + title}</h4><p>${active ? "Ubah kata kunci atau bersihkan filter yang sedang aktif." : sub}</p></div>`}</div>`;
}
/** A registry record's heading: its name, label, code and status (entity-form.tsx). */
function RegHeader({ module, icon, list, base, heading, label, code, active, mode, children }) {
  return html`<div className="ph"><div className="crumb"><span>${module}</span><span>/</span><${Link} to=${base}>${list}<//><span>/</span><span className="cur">${mode === "new" ? "Baru" : heading}</span></div>
    <div className="ph-row"><h1><span className="ph-ico"><${Icon} name=${icon} size=${16} /></span>${heading}${mode !== "new" && label ? html`<span className="lab lg">${label}</span>` : null}${code ? html`<span className="docno sm">${code}</span>` : null}${mode === "view" ? html`<${StatusBdg} on=${active} />` : null}${mode === "edit" ? html`<span className="bdg t-warn">Mode Ubah</span>` : null}</h1><div className="ph-act">${children}</div></div></div>`;
}
const RegActions = ({ mode, cancelTo, onSave, editTo, active, onToggle }) => (mode === "view"
  ? html`${onToggle ? html`<button className="btn" onClick=${onToggle}><${Icon} name="gear" size=${15} /> ${active ? "Nonaktifkan" : "Aktifkan"}</button>` : null}<${Link} className="btn" to=${editTo}><${Icon} name="pen" size=${15} /> Ubah<//>`
  : html`<${CancelLink} to=${cancelTo} /><button className="btn primary" onClick=${onSave}><${Icon} name="save" size=${15} /> Simpan</button>`);
/** The Informasi tab every registry record without a section of its own has (P308). */
const InfoTab = ({ edit, isNew, active, setActive, note, setNote }) => html`<div className="card"><${FormSection} title="Status Data"><${FormRow}><${Field} label="Status" span=${3} required>${edit && isNew ? html`<${Select} value=${active} options=${[{ value: true, label: "Aktif" }, { value: false, label: "Nonaktif" }]} onChange=${setActive} ariaLabel="Status" />` : html`<div className="ro"><${StatusBdg} on=${active} /></div>`}<//><//><//>
  <${FormSection}><${FormRow}><${NoteField} edit=${edit} value=${note} onChange=${setNote} placeholder="Catatan…" /><//><//></div>`;
function toggleMaster(list, x) { act(() => { x.active = !x.active; log(x.code, x.active ? "Diaktifkan" : "Dinonaktifkan"); return x; }, x.active ? "Dinonaktifkan" : "Diaktifkan", x.n); }
const GroupList = () => html`<${RegList} module=${M} icon="tags" title="Kelompok HPP Makloon" sub="Kelompok barang jadi yang masing-masing punya satu angka HPP, dengan account WIP dan HPP-nya." newLabel="Tambah Kelompok HPP Makloon" newTo="grp-baru"
  cols=${[{ label: "Label", width: "130px" }, { label: "Nama Kelompok", primary: true }, { label: "Satuan", width: "96px" }, { label: "Account WIP", width: "240px" }, { label: "Account HPP", width: "240px" }, { label: "Status", width: "110px" }]}
  rows=${S.groups.map((g) => ({ id: g.id, to: "grp-" + g.id, editTo: "grp-" + g.id + "-ubah", active: g.active, onToggle: () => toggleMaster("groups", g), search: `${g.label} ${g.n}`, cells: [html`<span className="lab">${g.label}</span>`, g.n, html`<span className="lab">${g.u}</span>`, html`<${AccCell} a=${g.wip} />`, html`<${AccCell} a=${g.hpp} />`, html`<${StatusBdg} on=${g.active} />`] }))} />`;
const CostTypeList = () => html`<${RegList} module=${M} icon="coin" title="Jenis Biaya Makloon" sub="Biaya produksi makloon beserta account biayanya dan cara pembebanannya: lewat Tagihan Biaya Makloon, atau dibayar langsung lewat Pengeluaran Biaya." newLabel="Tambah Jenis Biaya Makloon" newTo="jb-baru"
  cols=${[{ label: "Label", width: "150px" }, { label: "Nama Jenis Biaya", primary: true }, { label: "Cara Pembebanan", width: "170px" }, { label: "Account Biaya", width: "260px" }, { label: "Status", width: "110px" }]}
  rows=${S.costTypes.map((c) => ({ id: c.id, to: "jb-" + c.id, editTo: "jb-" + c.id + "-ubah", active: c.active, onToggle: () => toggleMaster("costTypes", c), search: `${c.label} ${c.n}`, cells: [html`<span className="lab">${c.label}</span>`, c.n, html`<span className=${"bdg " + CT_MODE[c.mode].tone}>${CT_MODE[c.mode].n}</span>`, html`<${AccCell} a=${c.acc} />`, html`<${StatusBdg} on=${c.active} />`] }))} />`;
function MasterDoc({ list, id, mode, title, icon, base }) {
  const x = id ? S[list].find((y) => y.id === id) : null;
  if (id && !x) return html`<${NotFound} />`;
  const edit = mode !== "view", grp = list === "groups";
  const [f, , set] = useDocForm(() => (x ? clone(x) : grp ? { label: "", n: "", u: "PCS", wip: null, hpp: null, note: "", active: true } : { label: "", n: "", acc: null, mode: "bill", note: "", active: true }));
  const save = () => { const r = act(() => saveMaster(list, f, x?.id), "Tersimpan", f.n); if (r.ok) go(base + r.r); };
  const used = Boolean(x) && (grp ? S.receipts.some((d) => d.status === "Diterima" && d.lines.some((l) => l.grp === x.id)) : [...S.bills, ...S.pays].some((b) => b.status === "Diposting" && [...(b.costs ?? []), ...b.lines].some((l) => l.ct === x.id)));
  const v = edit ? f : x;
  const accSel = (k, pre) => (edit && !used ? html`<${Combobox} value=${f[k]} options=${acctOptions(pre)} placeholder="Pilih Account…" onChange=${(val) => set(k, val)} />` : html`<div className="ro"><${AccCell} a=${v[k]} /></div>`);
  const txt = (k, ph, mono) => (edit ? html`<input className=${"inp" + (mono ? " mono" : "")} value=${f[k]} placeholder=${ph} onChange=${(e) => set(k, mono ? e.target.value.toUpperCase() : e.target.value)} />` : html`<div className="ro">${mono ? html`<span className="lab">${x[k]}</span>` : x[k]}</div>`);
  return html`<${RegHeader} module=${M} icon=${icon} list=${title} base=${base.slice(0, -1)} heading=${mode === "new" ? title + " Baru" : x.n} label=${x?.label} code=${x?.code} active=${x?.active} mode=${mode}><${RegActions} mode=${mode} cancelTo=${x ? base + x.id : base.slice(0, -1)} onSave=${save} editTo=${x ? base + x.id + "-ubah" : ""} active=${x?.active} onToggle=${x ? () => toggleMaster(list, x) : null} /><//>
  <${DocBody} edit=${edit}><div className="card"><${FormSection}><${FormRow}>
    <${Field} label="Label" span=${4} required help="kode singkat, tanpa spasi">${txt("label", grp ? "MKL" : "GAJI", true)}<//>
    <${Field} label=${grp ? "Nama Kelompok" : "Nama Jenis Biaya"} span=${8} required help="nama lengkap">${txt("n", grp ? "Makloon" : "Gaji Produksi")}<//>
    ${grp ? html`<${Field} label="Satuan" span=${4} required locked=${edit && used} help="satu satuan per kelompok">${edit && !used ? html`<${Select} value=${f.u} options=${Object.entries(UOMS).map(([k, n]) => ({ value: k, label: k, name: n }))} onChange=${(val) => set("u", val)} ariaLabel="Satuan" />` : html`<${Place} l=${v.u} n=${UOMS[v.u]} />`}<//>
      <${Field} label="Account WIP" span=${4} required locked=${edit && used} help="didebit Pemakaian Bahan">${accSel("wip", "1.1.5.")}<//><${Field} label="Account HPP" span=${4} required locked=${edit && used} help="didebit Penutupan HPP Makloon">${accSel("hpp", "5.1.2.")}<//>`
    : html`<${Field} label="Account Biaya" span=${6} required locked=${edit && used} help="didebit saat biaya ini dibebankan">${accSel("acc", "5.1.3.")}<//>
      <${Field} label="Cara Pembebanan" span=${6} required locked=${edit && used} help=${CT_MODE[v.mode].d}>${edit && !used ? html`<${Select} value=${f.mode} options=${Object.entries(CT_MODE).map(([k, m]) => ({ value: k, label: m.n }))} onChange=${(val) => set("mode", val)} ariaLabel="Cara Pembebanan" />` : html`<div className="ro"><span className=${"bdg " + CT_MODE[v.mode].tone}>${CT_MODE[v.mode].n}</span></div>`}<//>`}
  <//><//></div>
  <${FormTabs} tabs=${[{ key: "info", label: "Informasi", icon: "file", content: html`<${InfoTab} edit=${edit} isNew=${mode === "new"} active=${v.active} setActive=${(val) => set("active", val)} note=${v.note} setNote=${(val) => set("note", val)} />` }]} /><//>
  ${x ? html`<${RecordHistory} rows=${S.hist[x.code] ?? [{ what: "Dibuat", at: "2026-09-29" }]} />` : null}`;
}
function ItemList() {
  const rows = Object.entries(S.items).map(([c, it]) => ({ id: c, to: "item-" + c, editTo: "item-" + c + "-ubah", active: true, search: `${c} ${it.n}`, cells: [html`<span className="lab">${c}</span>`, it.n, html`<span className="bdg t-info">Barang</span>`, html`<span className="idc"><span className="lab">${it.cat}</span><span className="nm">${CATS[it.cat].n}</span></span>`, html`<span className="lab">${it.u}</span>`, html`<${StatusBdg} on=${true} />`] }));
  return html`<${RegList} module="Master" icon="box" title="Item" sub="Barang dan jasa yang dijual. Harga dan perlakuan pajak ditentukan pada transaksi."
    cols=${[{ label: "Label", width: "130px" }, { label: "Nama Item", primary: true }, { label: "Tipe", width: "96px" }, { label: "Kategori", width: "210px" }, { label: "Satuan", width: "96px" }, { label: "Status", width: "110px" }]} rows=${rows} />`;
}
function ItemDoc({ c, mode }) {
  const it = S.items[c];
  if (!it) return html`<${NotFound} />`;
  const edit = mode === "edit", stocked = it.cat !== "JS", locked = itemUsedFg(c);
  const [fg, setFg] = useState(Boolean(it.fg)), [grp, setGrp] = useState(it.grp ?? null);
  const save = () => { const r = act(() => saveItemMakloon(c, fg, grp), "Item disimpan", c); if (r.ok) go("item-" + c); };
  const g = it.grp ? groupOf(it.grp) : null;
  return html`<${RegHeader} module="Master" icon="box" list="Item" base="item" heading=${it.n} label=${c} code=${it.code} active=${true} mode=${edit ? "edit" : "view"}><${RegActions} mode=${edit ? "edit" : "view"} cancelTo=${"item-" + c} onSave=${save} editTo=${"item-" + c + "-ubah"} /><//>
  <${DocBody} edit=${edit}>  <div className="card"><${FormSection}><${FormRow}>
    <${Field} label="Tipe Item" span=${3}><div className="ro">Barang<//><//><${Field} label="Kategori Item" span=${3}><div className="ro">${CATS[it.cat].n}<//><//><${Field} label="Satuan Dasar" span=${3} locked=${edit}><div className="ro"><span className="lab">${it.u}</span> ${UOMS[it.u]}<//><//><${Field} label="Label" span=${3}><div className="ro"><span className="lab">${c}</span><//><//>
  <//><${FormRow}><${Field} label="Nama" span=${6}><div className="ro">${it.n}<//><//><${Field} label="Sifat" span=${6}><div className="ro">${it.cat === "BJ" ? "Dapat Dijual · Kelola Stok · Memiliki Kadaluarsa" : "Dapat Dibeli · Kelola Stok"}<//><//><//><//></div>
  <${FormTabs} initial="m" tabs=${[
    { key: "k", label: "Konversi Satuan", icon: "layers", count: 0, content: html`<div className="card"><${Empty} sm icon="layers" title="Belum ada konversi" body="Item ini hanya memakai satuan dasarnya." /></div>` },
    { key: "t", label: "Timbangan", icon: "scale", content: html`<div className="card"><${FormBody}><${FormSection}><${FormRow}><${Field} label="Penimbangan" span=${4}><div className="ro">Tidak ditimbang<//><//><//><//><//></div>` },
    stocked ? { key: "m", label: "Makloon", icon: "clip", content: html`<div className="card"><${FormBody}><${FormSection}><${FormRow}>
      <${Field} label="Barang Jadi Makloon" span=${6} locked=${edit && locked} help="nilai stok dibentuk oleh Penutupan HPP Makloon">${edit && !locked ? html`<label className="chk"><input type="checkbox" checked=${fg} onChange=${(e) => { setFg(e.target.checked); if (!e.target.checked) setGrp(null); }} /><span className="ct">Barang Jadi Makloon</span></label>` : html`<div className="ro">${it.fg ? "Ya" : "Tidak"}<//>`}<//>
      ${(edit ? fg : it.fg) ? html`<${Field} label="Kelompok HPP Makloon" span=${6} required locked=${edit && locked} help="satuannya sama dengan Satuan Dasar">${edit && !locked ? html`<${Select} value=${grp} placeholder="Pilih Kelompok HPP…" options=${S.groups.filter((x) => x.active).map((x) => ({ value: x.id, label: x.label, name: `${x.n} · ${x.u}` }))} onChange=${setGrp} />` : html`<div className="ro"><span className="lab">${g.label}</span> ${g.n}<//>`}<//>` : null}
    <//><//><//></div>` } : null,
  ]} /><//>
  <${RecordHistory} rows=${[{ what: "Dibuat", at: "2026-09-29" }]} />`;
}

// ================================================================ Accounting › Journal (read)
/** The page of the document a journal names, by its number. */
function docHref(no) {
  for (const [list, pfx] of [[S.issues, "mki-"], [S.bills, "mkb-"], [S.pays, "mkp-"], [S.receipts, "mkr-"], [S.dns, "dn-"]]) { const d = list.find((x) => x.no === no); if (d) return pfx + d.id; }
  const p = Object.keys(S.closes).find((k) => S.closes[k].no === no);
  return p ? "tutup-" + p : null;
}
function JournalList() {
  return html`<${DocumentRegister} module="Accounting" icon="book" title="Journal" sub="Journal dari posting dokumen, dan journal manual." searchHint="Cari nomor journal atau keterangan…" statuses=${["Draft", "Diposting", "Dibatalkan"]} base="jv-" empty="Journal terbentuk otomatis saat dokumen diposting, atau dibuat sendiri sebagai Journal Manual."
    facets=${[{ key: "origin", label: "Sumber", options: [{ value: "manual", label: "Manual" }, { value: "auto", label: "Otomatis" }] }]} sourceLabel="Sumber" columns=${[{ key: "k", label: "Keterangan" }]} valueLabel="Nilai"
    rows=${[...S.journals].reverse().map((j) => ({ id: j.no.replaceAll("/", "_"), no: j.no, status: "Diposting", date: j.date, search: `${j.src} ${j.desc}`, facets: { origin: "auto" }, source: { no: j.src, to: docHref(j.src) }, cells: { k: html`<b>${j.desc}</b>` }, value: html`<${Mny} n=${sum(j.lines, (l) => l.d)} />` }))} />`;
}
function JournalView({ id }) {
  const j = S.journals.find((x) => x.no.replaceAll("/", "_") === id);
  if (!j) return html`<${NotFound} />`;
  const to = docHref(j.src), D = html`<span className="dash">—</span>`;
  const amt = (n, big) => (n ? html`<span className=${"mny" + (big ? " big" : "")}>${rp(n)}</span>` : D);
  return html`<${DocumentHeader} module="Accounting" trail=${[{ label: "Journal", href: "jv" }]} icon="book" number=${j.no} status="Diposting"><${LockChip}>Journal otomatis tidak dapat diubah<//><//>
  <${DocBody} edit=${false}><div className="card"><div className="card-h"><span className="ci"><${Icon} name="book" size=${15} /></span><div className="ct"><h3>Journal</h3><p>Dibuat otomatis saat dokumen sumbernya diposting.</p></div></div>
    <${FormBody}><${FormSection}><${FormRow}>
      <${Field} label="Tanggal" span=${4}><div className="ro">${fd(j.date)}</div><//>
      <${Field} label="Sumber" span=${8}><div className="ro">${to ? html`<${Link} className="drl" to=${to} title="Buka dokumen sumber journal ini">${j.src}<//>` : j.src}</div><//>
      <${Field} label="Keterangan" span=${12}><div className="ro multi">${j.desc}</div><//>
    <//><//><//>
    <p className="fnote">Journal ini bersifat final: koreksi dilakukan dengan dokumen baru, yang membentuk journal-nya sendiri.</p></div>
  <${FormTabs} tabs=${[{ key: "lines", label: "Baris Journal", icon: "layers", count: j.lines.length, content: html`<div className="card"><div className="card-h"><span className="ci"><${Icon} name="layers" size=${15} /></span><div className="ct"><h3>Baris Journal</h3><p>Debit dan kredit dalam IDR; baris mata uang asing menyebut nilai asal dan kursnya.</p></div><span className="hint">${j.lines.length} baris</span></div>
    <div className="tw"><table className="grid ltab" style=${{ minWidth: 1000 }}><thead><tr><th style=${{ width: 34 }}>No</th><th style=${{ width: 280 }}>Account</th><th style=${{ width: 190 }}>Partner</th><th>Keterangan</th><th className="num" style=${{ width: 150 }}>Debit</th><th className="num" style=${{ width: 150 }}>Kredit</th></tr></thead>
    <tbody>${j.lines.map((l, i) => html`<tr key=${i}><td className="no">${i + 1}</td><td className="pri"><span className="idc"><span className="lab">${l.acc}</span><span className="nm">${ACC[l.acc]}</span></span></td><td>${D}</td><td className="mut">${l.desc || D}</td><td className="num">${amt(l.d)}</td><td className="num">${amt(l.c)}</td></tr>`)}</tbody>
    <tfoot><tr className="totrow"><td colSpan=${4} style=${{ textAlign: "right" }}>Total</td><td className="num">${amt(sum(j.lines, (l) => l.d || 0), true)}</td><td className="num">${amt(sum(j.lines, (l) => l.c || 0), true)}</td></tr></tfoot></table></div></div>` }]} /><//>
  <${RecordHistory} rows=${[{ what: "Diposting", at: j.date }]} />`;
}
const NotFound = () => html`<div className="card"><${Empty} icon="srch" title="Tidak ditemukan" body="Halaman ini tidak ada." /></div>`;

// ================================================================ register (src/components/ui/document-register.tsx)
const REG_PERIODS = [{ value: "today", label: "Hari ini" }, { value: "month", label: "Bulan ini" }, { value: "last-month", label: "Bulan lalu" }, { value: "year", label: "Tahun ini" }, { value: "last-year", label: "Tahun lalu" }];
function periodRange(p, today) {
  const [y, m] = today.split("-").map(Number), day = (yy, mm, d) => new Date(Date.UTC(yy, mm, d)).toISOString().slice(0, 10);
  if (p === "today") return [today, today];
  if (p === "month") return [day(y, m - 1, 1), day(y, m, 0)];
  if (p === "last-month") return [day(y, m - 2, 1), day(y, m - 1, 0)];
  if (p === "year") return [`${y}-01-01`, `${y}-12-31`];
  if (p === "last-year") return [`${y - 1}-01-01`, `${y - 1}-12-31`];
  return null;
}
function DocumentRegister({ module, icon, title, sub, newLabel, newTo, searchHint, statuses, partnerLabel, sourceLabel, columns = [], valueLabel, payment, rows, base, empty, facets = [], moreActions, statusWidth = 100, banner }) {
  const [q, setQ] = useState(""), [status, setStatus] = useState(""), [period, setPeriod] = useState(""), [partner, setPartner] = useState(""), [pay, setPay] = useState(""), [fv, setFv] = useState({}), [page, setPage] = useState(1), [per, setPer] = useState(25);
  const range = period ? periodRange(period, S.today) : null;
  const partners = [...new Map(rows.filter((r) => r.partner).map((r) => [r.partner.label, r.partner.name])).entries()];
  const shown = rows.filter((r) => (!status || r.status === status) && (!range || (r.date >= range[0] && r.date <= range[1])) && (!partner || r.partner?.label === partner) && (!pay || (pay === "overdue" ? r.overdue : r.pay?.text === pay)) && facets.every((f) => !fv[f.key] || r.facets?.[f.key] === fv[f.key]) && (!q || [r.no, r.partner?.label, r.partner?.name, r.source?.no, r.search].some((v) => v?.toLowerCase().includes(q.toLowerCase())))).sort((a, b) => Number(b.status === "Draft") - Number(a.status === "Draft"));
  const active = [q, status, period, partner, pay, ...Object.values(fv)].filter(Boolean).length, pages = Math.max(1, Math.ceil(shown.length / per)), cur = Math.min(page, pages);
  const clear = () => { setQ(""); setStatus(""); setPeriod(""); setPartner(""); setPay(""); setFv({}); };
  const width = 36 + 158 + statusWidth + 88 + (partnerLabel ? 130 : 0) + (sourceLabel ? 144 : 0) + columns.reduce((s, c) => s + (c.width ?? 130), 0) + (valueLabel ? 124 : 0) + (payment ? 116 : 0) + 84;
  const create = newLabel ? html`<${Link} className="btn primary" to=${newTo}><${Icon} name="plus" size=${15} /> ${newLabel}<//>` : null;
  const stop = (e) => e.stopPropagation(), D = html`<span className="dash">—</span>`;
  const payOptions = [...new Set(rows.map((r) => r.pay?.text).filter(Boolean))].map((t) => ({ value: t, label: t }));
  return html`<${DocumentHeader} module=${module} icon=${icon} title=${title} sub=${sub}>${moreActions}${create}<//>${banner}
    <div className="card"><div className="toolbar"><${SearchField} value=${q} onChange=${setQ} placeholder=${searchHint} />
      <${Select} variant="toolbar" value=${status} set=${Boolean(status)} ariaLabel="Filter status" options=${[{ value: "", label: "Status: semua" }, ...statuses.map((s) => ({ value: s, label: s }))]} onChange=${setStatus} />
      <${Select} variant="toolbar" value=${period} set=${Boolean(period)} ariaLabel="Filter periode" options=${[{ value: "", label: "Periode: semua" }, ...REG_PERIODS]} onChange=${setPeriod} />
      ${partnerLabel && partners.length > 1 ? html`<${Select} variant="toolbar" value=${partner} set=${Boolean(partner)} ariaLabel=${"Filter " + partnerLabel} options=${[{ value: "", label: partnerLabel + ": semua" }, ...partners.map(([l, n]) => ({ value: l, label: `${l} · ${n}` }))]} onChange=${setPartner} />` : null}
      ${payment ? html`<${Select} variant="toolbar" value=${pay} set=${Boolean(pay)} ariaLabel="Filter pembayaran" options=${[{ value: "", label: "Pembayaran: semua" }, ...payOptions, { value: "overdue", label: "Lewat jatuh tempo" }]} onChange=${setPay} />` : null}
      ${facets.map((f) => html`<${Select} key=${f.key} variant="toolbar" value=${fv[f.key] ?? ""} set=${Boolean(fv[f.key])} ariaLabel=${"Filter " + f.label} options=${[{ value: "", label: f.label + ": semua" }, ...f.options]} onChange=${(v) => setFv({ ...fv, [f.key]: v })} />`)}
      ${active ? html`<button className="btn sm ghost" onClick=${clear}>Bersihkan filter (${active})</button>` : null}<span className="tspace" /><span className="count"><b>${shown.length}</b> dari ${rows.length} dokumen</span></div>
      ${shown.length ? html`<div className="tw"><table className="grid reg" style=${{ minWidth: width }}><thead><tr><th style=${{ width: 36 }}>No</th><th className="rk" style=${{ width: 158 }}>Nomor</th><th style=${{ width: statusWidth }}>Status</th><th style=${{ width: 88 }}>Tanggal</th>${partnerLabel ? html`<th>${partnerLabel}</th>` : null}${sourceLabel ? html`<th style=${{ width: 144 }}>${sourceLabel}</th>` : null}${columns.map((c) => html`<th key=${c.key} className=${c.num ? "num" : undefined} style=${c.width ? { width: c.width } : undefined}>${c.label}</th>`)}${valueLabel ? html`<th className="num" style=${{ width: 124 }}>${valueLabel}</th>` : null}${payment ? html`<th style=${{ width: 116 }}>Pembayaran</th>` : null}<th className="ra" style=${{ width: 84 }} /></tr></thead>
        <tbody>${shown.slice((cur - 1) * per, cur * per).map((r, i) => html`<tr key=${r.id} onClick=${() => go(base + r.id)}><td className="no">${(cur - 1) * per + i + 1}</td><td className="rk"><${Link} className="lab" to=${base + r.id} onClick=${stop}>${r.no}<//></td><td><${Badge} s=${r.status} /></td><td>${r.date ? fd(r.date) : D}${r.due ? html`<span className=${"rsub" + (r.overdue ? " over" : "")}>jt ${fd(r.due)}</span>` : null}</td>${partnerLabel ? html`<td>${r.partner ? html`<${Idc} l=${r.partner.label} n=${r.partner.name} />` : D}</td>` : null}${sourceLabel ? html`<td>${!r.source ? D : r.source.to ? html`<${Link} className="lab" to=${r.source.to} onClick=${stop}>${r.source.no}<//>` : r.source.lab ? html`<span className="lab">${r.source.no}</span>` : html`<span className="mono">${r.source.no}</span>`}${r.source?.note ? html`<span className="rsub">${r.source.note}</span>` : null}</td>` : null}${columns.map((c) => html`<td key=${c.key} className=${c.num ? "num" : undefined}>${r.cells?.[c.key] ?? D}</td>`)}${valueLabel ? html`<td className="num">${r.value ?? D}</td>` : null}${payment ? html`<td>${r.pay ? html`<span className=${"bdg " + r.pay.tone}>${r.pay.text}</span>` : D}${r.overdue ? html`<span className="rsub over">lewat tempo</span>` : r.pay?.note ? html`<span className="rsub">${r.pay.note}</span>` : null}</td>` : null}<td className="acts ra"><span className="ract"><${Link} className="iact" title="Lihat detail" to=${base + r.id} onClick=${stop}><${Icon} name="eye" size=${15} /><//>${r.editTo ? html`<${Link} className="iact" title="Ubah" to=${r.editTo} onClick=${stop}><${Icon} name="pen" size=${15} /><//>` : html`<span className="sp" />`}${r.steps ? html`<${Link} className="iact kb" title="Aksi lain" to=${base + r.id} onClick=${stop}><${Icon} name="more" size=${15} /><//>` : html`<span className="sp" />`}</span></td></tr>`)}</tbody></table></div><${Pager} page=${cur} pages=${pages} total=${shown.length} per=${per} setPage=${setPage} setPer=${setPer} />`
        : html`<div className="empty"><div className="ic"><${Icon} name=${active ? "srch" : icon} size=${20} /></div><h4>${active ? "Tidak ada yang cocok" : "Belum ada " + title}</h4><p>${active ? "Ubah kata kunci atau bersihkan filter yang sedang aktif." : empty}</p>${active || create ? html`<div className="cta">${active ? html`<button className="btn" onClick=${clear}>Bersihkan filter</button>` : create}</div>` : null}</div>`}</div>`;
}

// ================================================================ shell
const ERP_NAV = [
  ["dash", "Dashboard", "grid", "Ringkasan aplikasi. Dasbor penjualan menyusul.", []],
  ["sales", "Penjualan", "tags", "Dokumen penjualan, dari pesanan sampai penagihan.", [["Dokumen", [["", "PO Customer"], ["", "Sales Order"], ["", "Delivery Order"], ["", "Sales Return"]]], ["Perizinan", [["", "Pengajuan Perizinan"]]]]],
  ["purchasing", "Pembelian", "clip", "Dokumen pembelian, dari permintaan sampai pesanan ke supplier.", [["Permintaan", [["", "Purchase Request Barang"], ["", "Purchase Request Jasa"]]], ["Pesanan", [["", "Purchase Order Barang"], ["", "Purchase Order Jasa"]]]]],
  ["costing", "Produksi", "build", "Sisi uang produksi: rencana, biaya, Standard Cost, Closing, dan nilai WIP.", [["Biaya", [["", "Tagihan Biaya"]]], ["Master Biaya", [["", "Standard Cost"], ["", "BoM Packing"], ["", "Jenis Biaya"]]]]],
  ["makloon", "Makloon", "layers", "Pemakaian bahan, hasil, biaya dan HPP produksi makloon per fiscal period.", [["Operasi", [["mki", "Pemakaian Bahan"], ["mkr", "Penerimaan Barang Jadi"]]], ["Biaya", [["mkb", "Tagihan Biaya Makloon"], ["mkp", "Pengeluaran Biaya"], ["tutup", "Penutupan HPP Makloon"]]], ["Laporan", [["lap-hpp", "HPP Makloon per Fiscal Period"]]], ["Master", [["grp", "Kelompok HPP Makloon"], ["jb", "Jenis Biaya Makloon"]]]]],
  ["inventory", "Persediaan", "box", "Barang masuk dan keluar gudang, buku stok per gudang dan lot, dan nilai persediaan rata-rata bergerak per barang.", [["Operasi Gudang", [["", "Receipt Note"], ["", "Stock Issue"], ["", "Stock Receipt"], ["", "Transfer Kirim"], ["", "Transfer Terima"], ["", "Stock Adjustment"], ["", "Stock Revaluation"], ["dn", "Delivery Note"]]], ["Laporan", [["", "Kartu Stok"], ["", "Saldo Stok"], ["", "Kartu Nilai Persediaan"], ["", "Nilai Persediaan"]]]]],
  ["finance", "Finance", "wallet2", "Penerimaan kas & bank, uang muka, Buku Kas & Bank dan laporannya.", [["Uang Muka", [["", "Uang Muka Penjualan"], ["", "Uang Muka Perizinan"], ["", "Uang Muka Pembelian"]]], ["Invoice", [["", "Invoice Penjualan"], ["", "Credit Note Penjualan"], ["", "Penerapan Kredit"], ["", "Invoice Perizinan"], ["", "Invoice Pembelian"]]], ["Kas & Bank", [["", "Penerimaan"], ["", "Pengeluaran"], ["", "Transfer"]]], ["Laporan", [["", "Buku Kas & Bank"], ["", "Saldo Kas & Bank"], ["", "Buku Piutang"], ["", "Saldo Piutang"], ["", "Umur Piutang"], ["", "Uang Muka Customer"], ["", "Buku Hutang"], ["", "Saldo Hutang"], ["", "Umur Hutang"], ["", "Uang Muka Supplier"]]]]],
  ["accounting", "Accounting", "calc", "Bagan akun, journal, buku besar, dan kendali periode.", [["Chart of Accounts", [["", "Chart of Accounts"]]], ["Journal", [["jv", "Journal"]]], ["Laporan", [["", "General Ledger"], ["", "Trial Balance"], ["", "Laba Rugi"], ["", "Neraca"]]], ["Period Control", [["", "Fiscal Year"], ["", "Fiscal Year Closing"], ["", "Opening Balance"]]], ["Pengaturan", [["", "Account Mapping"], ["", "Account Kategori Item"]]]]],
  ["master", "Master", "book", "Sumber referensi untuk seluruh modul.", [["Entitas", [["", "Partner"], ["item", "Item"], ["", "Kas & Bank"], ["", "Gudang"], ["", "Lokasi Gudang"]]], ["Produksi", [["", "Workstation"], ["", "Unit"], ["", "Line Produksi"], ["", "Routing"]]], ["Referensi", [["", "Currency"], ["", "Kurs"], ["", "Satuan"], ["", "Termin Pembayaran"], ["", "Jenis PPh"], ["", "Jenis Perizinan"]]]]],
  ["settings", "Pengaturan", "gear", "Pengguna, hak akses, profil perusahaan, dan akun Anda sendiri.", [["Kontrol Akses", [["", "User"], ["", "Role"]]], ["Klasifikasi", [["", "Partner Category"]]], ["Sistem", [["", "System Default"], ["", "Profil Perusahaan"], ["", "Tanda Tangan Dokumen"]]]]],
];
function Shell({ route, children }) {
  const nav = ERP_NAV;
  const leafOf = (r) => nav.flatMap(([k, , , , g]) => g.flatMap(([, l]) => l.map(([to]) => [k, to]))).filter(([, to]) => to && (r === to || r.startsWith(to + "-"))).sort((a, b) => b[1].length - a[1].length)[0];
  const [mod, leaf] = leafOf(route) ?? ["makloon", ""];
  const [sub, setSub] = useState(true), [open, setOpen] = useState(false), [shown, setShown] = useState(mod);
  useEffect(() => setShown(mod), [mod]);
  const cur = nav.find((m) => m[0] === shown), hasSub = cur[4].length > 0;
  useEffect(() => { document.body.classList.toggle("nav-open", open); document.body.classList.toggle("no-sub", !hasSub); }, [open, hasSub]);
  useEffect(() => setOpen(false), [route]);
  return html`<div className="app"><header className="topbar"><button className="tb-burger" aria-label="Menu" onClick=${() => setOpen(!open)}><${Icon} name="menu" size=${17} /></button><div className="brand"><div className="brand-mark">ER</div><div className="brand-txt">ERP</div><span className="brand-ver">0.1</span></div><a className="ticon" title="Pilih aplikasi" aria-label="Pilih aplikasi"><${Icon} name="grid" size=${15} /></a><div className="tb-spacer" /><div className="uchip-wrap"><button className="uchip" title="Akun saya" aria-haspopup="menu" aria-expanded="false"><div className="avatar">AD</div><b>Administrator</b><${Icon} name="down" size=${12} /></button></div></header>
  <div className="body"><nav className="rail"><div className="rail-mid" style=${{ paddingTop: 7 }}>${nav.map(([k, n, ic, , g]) => html`<a key=${k} href=${"#" + (g.flatMap((x) => x[1]).find((l) => l[0])?.[0] ?? route)} className=${"ri" + (k === mod ? " on" : "")} onClick=${() => { setSub(true); setShown(k); }}><${Icon} name=${ic} size=${18} /><span className="ri-tip">${n}</span></a>`)}</div></nav>
  <nav className="sub" style=${hasSub && (sub || open) ? undefined : { width: 0, borderWidth: 0, opacity: 0, pointerEvents: "none" }}><div className="sub-h"><div className="t"><h2>${cur[1]}</h2><p>${cur[3]}</p></div><button className="collapse" title="Sembunyikan menu" onClick=${() => (open ? setOpen(false) : setSub(false))}><${Icon} name="back" size=${13} /></button></div><div className="sub-l">${cur[4].map(([g, leaves]) => html`<div className="grp" key=${g}><div className="grp-b on"><span className="dot" /><span className="gt">${g}</span></div><div className="grp-i">${leaves.map(([to, n]) => (to ? html`<${Link} key=${n} to=${to} className=${"leaf" + (to === leaf ? " on" : "")}><span className="lt">${n}</span><//>` : html`<a key=${n} className="leaf" onClick=${() => pushToast(n, "Menu ini tidak termasuk simulasi Makloon.")}><span className="lt">${n}</span></a>`))}</div></div>`)}</div></nav>
  <div className="scrim" onClick=${() => setOpen(false)} /><main className="content" id="content"><div className="pad">${children}</div></main></div></div>`;
}

// ================================================================ router
function route(r) {
  let x;
  const m = (re) => re.exec(r);
  const doc = (pfx, C) => {
    if (r === pfx + "-baru") return html`<${C} key="new" mode="new" />`;
    if ((x = m(new RegExp(`^${pfx}-(\\d+)-ubah$`)))) return html`<${C} key=${r} id=${+x[1]} mode="edit" />`;
    if ((x = m(new RegExp(`^${pfx}-(\\d+)$`)))) return html`<${C} key=${r} id=${+x[1]} mode="view" />`;
    return null;
  };
  if (!r || r === "mki") return html`<${IssueList} />`;
  if (r === "mkr") return html`<${ReceiptList} />`;
  if (r === "mkb") return html`<${BillList} />`;
  if (r === "mkp") return html`<${PayList} />`;
  if (r === "tutup") return html`<${CloseList} />`;
  if (r === "lap-hpp") return html`<${HppReport} />`;
  if (r === "grp") return html`<${GroupList} />`;
  if (r === "jb") return html`<${CostTypeList} />`;
  if (r === "item") return html`<${ItemList} />`;
  if (r === "jv") return html`<${JournalList} />`;
  if (r === "dn") return html`<${DnList} />`;
  if ((x = m(/^tutup-(\d{4}-\d{2})$/))) return html`<${ClosePage} key=${r} p=${x[1]} />`;
  if ((x = m(/^jv-(.+)$/))) return html`<${JournalView} key=${r} id=${x[1]} />`;
  if ((x = m(/^item-([A-Z0-9-]+?)(-ubah)?$/))) return html`<${ItemDoc} key=${r} c=${x[1]} mode=${x[2] ? "edit" : "view"} />`;
  for (const [pfx, list, title, icon] of [["grp", "groups", "Kelompok HPP Makloon", "tags"], ["jb", "costTypes", "Jenis Biaya Makloon", "coin"]]) {
    if (r === pfx + "-baru") return html`<${MasterDoc} key="new" list=${list} mode="new" title=${title} icon=${icon} base=${pfx + "-"} />`;
    if ((x = m(new RegExp(`^${pfx}-(\\d+)(-ubah)?$`)))) return html`<${MasterDoc} key=${r} list=${list} id=${+x[1]} mode=${x[2] ? "edit" : "view"} title=${title} icon=${icon} base=${pfx + "-"} />`;
  }
  return doc("mki", IssueDoc) ?? doc("mkr", ReceiptDoc) ?? doc("mkb", BillDoc) ?? doc("mkp", PayDoc) ?? doc("dn", DnDoc) ?? html`<${NotFound} />`;
}
function App() {
  const [, tick] = useState(0), [r, setR] = useState(location.hash.slice(1)), [toasts, setToasts] = useState([]);
  bump = () => tick((n) => n + 1);
  pushToast = (title, body, kind = "") => { const id = Math.random(); setToasts((t) => [...t.slice(-2), { id, title, body, kind }]); setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 5200); };
  useEffect(() => { const f = () => { setR(location.hash.slice(1)); document.getElementById("content")?.scrollTo(0, 0); }; addEventListener("hashchange", f); return () => removeEventListener("hashchange", f); }, []);
  return html`<${Shell} route=${r || "mki"}>${route(r)}<//><div id="toasts" role="status" aria-live="polite">${toasts.map((t) => html`<div key=${t.id} className=${"toast " + t.kind}><div className="t"><b>${t.title}</b>${t.body ? html`<span>${t.body}</span>` : null}</div><button className="x" aria-label="Tutup" onClick=${() => setToasts((x) => x.filter((y) => y.id !== t.id))}>×</button></div>`)}</div>`;
}
ReactDOM.createRoot(document.getElementById("root")).render(html`<${App} />`);
