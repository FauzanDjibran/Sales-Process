// Sample production, run through the rules of production-ledger.ts rather than typed in:
// the Unit rate is charged once at a Unit's first process on the gram it takes in (P370), and again
// when QC sent the goods back; value goes to non-BJL outputs by quantity; a Mixing drops the No. Job.
export const TODAY = "2026-12-30";

export const UNITS = [
  ["UGH", "Grading Halus", 150], ["UPC", "Pre Cleaning", 100], ["UPY", "Penyebaran", 50],
  ["UPW", "Pre Wash", 120], ["UCL", "Cleaning", 600], ["UDA", "Dry A", 200], ["UMD", "Moulding", 450],
  ["UDB", "Dry B", 100], ["UWP", "Wrapping", 150], ["UBC", "Barcoding", 120], ["UP5", "Packing 95", 250],
].map(([label, name, rate], i) => ({ id: i + 1, label, name, rate }));
export const ITEMS = [
  ["SM-MTH", "Sarang Mentah", "GR"], ["SM-HLS", "Sarang Halus", "GR"], ["SM-CMP", "Sarang Campuran", "GR"], ["SM-KRG", "Sarang Kering", "GR"],
  ["SM-CTK", "Sarang Cetak Mangkok", "GR"], ["SM-KPG", "Keping Mangkok", "GR"], ["BJL-RMH", "Remah (BJL)", "GR"], ["BMK-100", "Kotak Mangkok 100 g", "PCS"],
].map(([label, name, uomLabel], i) => ({ id: i + 1, label, name, uomLabel }));
export const PARTAI = [];
export const LEDGER = [];
/** The genealogy a document writes: every output from every input, by the inputs' quantity. */
export const LINKS = [];
const unit = (l) => UNITS.find((u) => u.label === l), item = (l) => ITEMS.find((i) => i.label === l);

const DOC = {
  PRC: "prd_receipt", MPS: "prd_transfer", PSH: "prd_transfer", BST: "prd_transfer", TRL: "prd_line_transfer", NG: "prd_grading", ASG: "prd_assign",
  CBT: "prd_cleaning", MIX: "prd_mixing", JOD: "prd_job_order", QCK: "prd_qc_check", PCK: "prd_packing", BFG: "prd_issue", RJT: "prd_issue",
};
export const PROCESS_DOCS = { prd_grading: "Grading", prd_assign: "Assign", prd_cleaning: "Cabut", prd_mixing: "Mixing", prd_job_order: "Job Order", prd_packing: "Packing" };
const seqs = {}, buckets = [];
const ddmmyy = (d) => d.slice(8) + d.slice(5, 7) + d.slice(2, 4);
const number = (series, u, date) => { const k = `${series ? series + "_" : ""}${u}_${ddmmyy(date)}`; return `${k}_${String((seqs[k] = (seqs[k] ?? 0) + 1)).padStart(5, "0")}`; };
let docId = 0;
const doc = (series, u, date) => ({ table: DOC[series], id: ++docId, no: number(series, u, date), date, kind: series });
const add = (date, n) => new Date(Date.parse(date) + n * 864e5).toISOString().slice(0, 10);

function write(b, qty, value, movement, d) {
  b.qty += qty;
  b.value += value;
  LEDGER.push({ date: d.date, source: d, movement, qty, value, bucket: b });
}
const open = (b) => { const row = { partai: null, job: null, process: null, qc: false, madeByPacking: false, ...b, qty: 0, value: 0, id: buckets.length + 1 }; buckets.push(row); return row; };
/** Moves whole buckets to another place, the goods as they are. */
const move = (d, from, to, out, into) => from.map((b) => { const n = open({ ...b, ...to }), { qty, value } = b; write(b, -qty, -value, out, d); write(n, qty, value, into, d); return n; });
/** Whole rupiah and gram by weight, the last taking the rest. */
const share = (total, weights) => { const w = weights.reduce((a, x) => a + x, 0); let left = total; return weights.map((x, i) => { const v = i === weights.length - 1 ? left : Math.round((total * x) / w); left -= v; return v; }); };
const link = (d, from, to) => { const qs = from.reduce((a, b) => a + b.qty, 0); from.forEach((b) => LINKS.push({ from: b.lot, to: to.lot, source: d, unit: b.unit, qty: Math.round((to.qty * b.qty * 1e4) / qs) / 1e4 })); };
const byJob = (bs) => [...Map.groupBy(bs, (b) => b.job).values()];
const lotSeries = (u, date) => number("S", u, date);
const children = {};
const child = (lot) => `${lot}-${(children[lot] = (children[lot] ?? 0) + 1)}`;

const start = (date, u, bs, process) => move(doc("MPS", u, date), bs, { stage: "Working", process }, "Consumed", "Produced");
const after = (u, qc) => (qc ? { stage: "QcCheck", process: null } : { stage: "StandBy", process: null });
const charge = (u, q) => Math.round(q * unit(u).rate);

/** Assign or Cabut: goods as they were, their value raised by the Unit rate when it is the first process. */
function pass(series, date, u, bs, { first = true, qc = true } = {}) {
  const d = doc(series, u, date);
  return bs.map((b) => { const n = open({ ...b, ...after(u, qc), qc: false }), { qty, value } = b; write(b, -qty, -value, "Consumed", d); write(n, qty, value + (first ? charge(u, qty) : 0), "Produced", d); return n; });
}
/** Grading: each Job its own pool; `cut` = [share lost, share BJL] per Job. */
function grade(date, u, bs, itemLabel, cuts, { pieces = 1 } = {}) {
  const d = doc("NG", u, date), out = [];
  byJob(bs).forEach((job, i) => {
    const [lost, bjl] = cuts[i] ?? cuts[0];
    const q = job.reduce((a, b) => a + b.qty, 0), v = job.reduce((a, b) => a + b.value, 0) + charge(u, q);
    const bjlQty = Math.round(q * bjl), good = q - Math.round(q * lost) - bjlQty, base = job[0], fed = job.map((b) => ({ ...b }));
    job.forEach((b) => write(b, -b.qty, -b.value, "Consumed", d));
    const weights = Array.from({ length: pieces }, (_, k) => (k % 2 ? 102 : 98));
    const qs = share(good, weights), vs = share(v, qs);
    qs.forEach((x, k) => { const n = open({ ...base, ...after(u, true), qc: false, item: item(itemLabel), lot: child(base.lot) }); write(n, x, vs[k], "Produced", d); link(d, fed, n); out.push(n); });
    if (bjlQty) { const n = open({ unit: base.unit, stage: "StandBy", item: item("BJL-RMH"), lot: child(base.lot) }); write(n, bjlQty, 0, "Produced", d); link(d, fed, n); }
  });
  return out;
}
/** Mixing: one pool, the No. Job gone; it ends a Persiapan line's partai too. */
function mix(date, u, bs, itemLabel, lost, { stage, keep = true }) {
  const d = doc("MIX", u, date), q = bs.reduce((a, b) => a + b.qty, 0), v = bs.reduce((a, b) => a + b.value, 0) + charge(u, q), base = bs[0], fed = bs.map((b) => ({ ...b }));
  bs.forEach((b) => write(b, -b.qty, -b.value, "Consumed", d));
  const n = open({ ...base, ...stage, qc: false, item: item(itemLabel), lot: lotSeries(u, date), job: null, partai: keep ? base.partai : null });
  write(n, q - Math.round(q * lost), v, "Produced", d);
  link(d, fed, n);
  return [n];
}
/** Job Order: a share of the mixed goods to each new No. Job, no cost. */
function jobOrder(date, u, [b], parts) {
  const d = doc("JOD", u, date), base = { ...b }, qs = share(b.qty, parts), vs = share(b.value, qs);
  return qs.map((q, i) => { write(b, -q, -vs[i], "Consumed", d); const n = open({ ...base, stage: "Working", process: "Assign", lot: lotSeries(u, date), job: number("", u, date) }); write(n, q, vs[i], "Produced", d); link(d, [base], n); return n; });
}
/** QC decides a Job whole, or a No. Stok without one; what fails returns to Persiapan carrying its value. */
function qc(date, u, bs, fails = () => false) {
  const d = doc("QCK", u, date);
  const [bad, ok] = [bs.filter(fails), bs.filter((b) => !fails(b))];
  return { ok: move(d, ok, { stage: "StandBy" }, "Consumed", "Produced"), bad: move(d, bad, { stage: "Preparation", qc: true }, "Consumed", "Produced") };
}
const send = (series, date, from, to, bs) => move(doc(series, series === "PSH" ? from : to, date), bs, { unit: unit(to), stage: "Preparation" }, "TransferOut", "TransferIn");
const newPartai = (no, date, line, type) => { const p = { id: PARTAI.length + 1, no, date, line, type }; PARTAI.push(p); return p; };

/** Persiapan: a No. Stok in, graded twice, then mixed into goods without partai. */
function prepare(lot, value, date, until = 99) {
  const d = doc("PRC", "UGH", date), p = newPartai(lot, date, "Persiapan", "start");
  let bs = [open({ unit: unit("UGH"), stage: "Preparation", item: item("SM-MTH"), lot, partai: p })];
  write(bs[0], 1000, value, "Issued", d);
  if (until < 1) return bs;
  bs = start(add(date, 1), "UGH", bs, "Grading");
  if (until < 2) return bs;
  bs = qc(add(date, 1), "UGH", grade(add(date, 1), "UGH", bs, "SM-HLS", [[0.02, 0.03]], { pieces: 2 })).ok;
  bs = send("PSH", add(date, 2), "UGH", "UPC", bs);
  bs = qc(add(date, 3), "UPC", grade(add(date, 3), "UPC", start(add(date, 2), "UPC", bs, "Grading"), "SM-HLS", [[0.01, 0.01]])).ok;
  bs = send("PSH", add(date, 3), "UPC", "UPY", bs);
  return mix(add(date, 4), "UPY", start(add(date, 4), "UPY", bs, "Mixing"), "SM-CMP", 0.005, { stage: { stage: "StandBy", process: null }, keep: false });
}

/** Reguler: a Transfer Line forms the partai and its No. Job, then every Unit to Packing 95. */
function regular(loose, grams, date, o = {}) {
  const at = (n) => add(date, n);
  const d = doc("TRL", "UPY", date), p = newPartai(number("P", "UPY", date), date, "Reguler", "main"), [l] = loose;
  let bs = grams.map((q) => { const v = Math.round((l.value * q) / l.qty), base = { ...l }; write(l, -q, -v, "Consumed", d); const n = open({ ...base, stage: "InTransit", partai: p, lot: lotSeries("UPY", date), job: number("", "UPY", date) }); write(n, q, v, "Produced", d); link(d, [base], n); return n; });
  if (o.until === "transit") return;
  bs = move({ ...d }, bs, { unit: unit("UPW"), stage: "Preparation" }, "TransferOut", "TransferIn");
  bs = qc(at(1), "UPW", pass("ASG", at(1), "UPW", start(at(1), "UPW", bs, "Assign"))).ok;
  bs = start(at(2), "UCL", send("PSH", at(1), "UPW", "UCL", bs), "Work");
  if (o.until === "cleaning") return void pass("CBT", at(4), "UCL", [bs[0]]);
  let r = qc(at(4), "UCL", pass("CBT", at(3), "UCL", bs), (b) => (o.failClean ?? []).includes(bs.findIndex((x) => x.job === b.job)));
  let done = r.ok;
  if (r.bad.length) {
    const again = qc(at(6), "UCL", pass("CBT", at(5), "UCL", start(at(4), "UCL", r.bad, "Work")), (b) => b.job === bs[o.reject]?.job);
    done = [...done, ...again.ok];
    if (again.bad.length) { const x = doc("RJT", "UCL", at(6)); again.bad.forEach((b) => write(b, -b.qty, -b.value, "Released", x)); }
  }
  const late = r.bad.length ? 2 : 0, on = (n) => at(n + late);
  bs = start(on(5), "UDA", send("BST", on(4), "UCL", "UDA", done), "Grading");
  bs = qc(on(5), "UDA", grade(on(5), "UDA", bs, "SM-KRG", o.dryA ?? [[0.03, 0.01]])).ok;
  bs = mix(on(6), "UMD", start(on(6), "UMD", send("PSH", on(6), "UDA", "UMD", bs), "Mixing"), "SM-CTK", 0.005, { stage: { stage: "Working", process: "JobOrder" } });
  bs = qc(on(7), "UMD", pass("ASG", on(7), "UMD", jobOrder(on(6), "UMD", bs, [1, 1]), { first: false })).ok;
  bs = qc(on(8), "UDB", mix(on(8), "UDB", start(on(8), "UDB", send("PSH", on(7), "UMD", "UDB", bs), "Mixing"), "SM-CTK", 0.004, { stage: { stage: "QcCheck", process: null } })).ok;
  // Goods without a No. Job get one when they are sent (P433).
  const w = doc("BST", "UWP", on(9)), job = number("", "UDB", on(9));
  bs = start(on(9), "UWP", move(w, bs, { unit: unit("UWP"), stage: "Preparation", job }, "TransferOut", "TransferIn"), "Assign");
  r = qc(on(10), "UWP", pass("ASG", on(9), "UWP", bs), () => o.failWrap);
  bs = r.bad.length ? qc(on(11), "UWP", pass("ASG", on(11), "UWP", start(on(10), "UWP", r.bad, "Assign"))).ok : r.ok;
  const end = (n) => on(n + (o.failWrap ? 1 : 0));
  bs = qc(end(11), "UBC", grade(end(11), "UBC", start(end(11), "UBC", send("PSH", end(10), "UWP", "UBC", bs), "Grading"), "SM-KPG", [[0.004, 0.006]], { pieces: 8 })).ok;
  bs = start(end(12), "UP5", send("PSH", end(12), "UBC", "UP5", bs), "Packing");
  const k = doc("PCK", "UP5", end(12)), q = bs.reduce((a, b) => a + b.qty, 0), v = bs.reduce((a, b) => a + b.value, 0) + charge("UP5", q), base = bs[0], fed = bs.map((b) => ({ ...b }));
  bs.forEach((b) => write(b, -b.qty, -b.value, "Consumed", k));
  const box = open({ ...base, ...after("UP5", false), item: item("BMK-100"), lot: `PCK-${ddmmyy(end(12))}-${String((seqs.box = (seqs.box ?? 0) + 1)).padStart(3, "0")}`, job: null, madeByPacking: true });
  write(box, Math.floor(q / 100), v, "Produced", k);
  link(k, fed, box);
  if (o.keepBox) return;
  write(box, -box.qty, -box.value, "Released", doc("BFG", "UP5", end(13)));
}

regular(prepare("STK-0001", 8000000, "2026-11-23"), [500, 400], "2026-12-01");
regular(prepare("STK-0002", 8000000, "2026-11-26"), [450, 350, 100], "2026-12-04", { failClean: [1, 2], reject: 2, failWrap: true });
regular(prepare("STK-0003", 8000000, "2026-11-30"), [500, 400], "2026-12-10", { dryA: [[0.09, 0.03], [0.07, 0.04]], keepBox: true });
regular(prepare("STK-0004", 9400000, "2026-12-14"), [400, 300, 200], "2026-12-22", { until: "cleaning" });
regular(prepare("STK-0005", 8200000, "2026-12-23"), [450, 450], "2026-12-29", { until: "transit" });
prepare("STK-0006", 8200000, "2026-12-29", 1);
prepare("STK-0007", 8300000, "2026-12-30", 0);

// Read by date, then the order each was posted, as the ledger's own ids are.
LEDGER.sort((a, b) => a.date.localeCompare(b.date));
LEDGER.forEach((r, i) => { r.id = i + 1; });
const lots = new Map();
export const LOTS = lots;
LEDGER.forEach((r) => { if (!lots.has(r.bucket.lot)) lots.set(r.bucket.lot, { id: lots.size + 1, no: r.bucket.lot, first: r.date, source: r.source.no, item: r.bucket.item }); });

// ------------------------------------------------------------- readers

const sum = (rows, f) => Math.round(rows.reduce((s, r) => s + f(r), 0) * 1e6) / 1e6;
const group = (rows, key) => [...Map.groupBy(rows, key).values()];
const uniq = (xs) => [...new Set(xs.filter(Boolean))];
const chosen = (ids, id) => !ids.length || ids.includes(id);

const processText = (p) => ({ Work: "Cabut", JobOrder: "Job Order" })[p] ?? p;
/** Saldo Nilai Produksi: what each bucket held at the end of a day. */
export function wipRows(asOf, f, all = false) {
  const held = group(LEDGER.filter((r) => r.date <= asOf && chosen(f.unitIds, r.bucket.unit.id) && chosen(f.itemIds, r.bucket.item.id) && chosen(f.partaiIds, r.bucket.partai?.id)), (r) => r.bucket.id);
  const order = ["Preparation", "Working", "QcCheck", "StandBy", "InTransit"];
  return held
    .map((rows) => ({ b: rows[0].bucket, qty: sum(rows, (r) => r.qty), value: sum(rows, (r) => r.value) }))
    // The question is where the value is: goods without one (BJL) are Saldo Produksi's.
    .filter((x) => x.qty && (all || x.value))
    .sort((a, b) => a.b.unit.id - b.b.unit.id || order.indexOf(a.b.stage) - order.indexOf(b.b.stage) || a.b.lot.localeCompare(b.b.lot))
    .map(({ b, qty, value }) => ({ bucketId: b.id, item: b.item, unit: b.unit, partai: b.partai, lotNo: b.lot, stage: b.stage, process: processText(b.process), to: b.stage === "InTransit" ? "UPW" : null, jobNo: b.job, qcReturn: b.qc && b.stage === "Preparation", auxiliary: false, qty, value }));
}

/**
 * Kartu Nilai Produksi: a card per No. Stok, each carrying its own value. Goods without value (BJL) are left out
 * unless asked for by number.
 */
export function valueCards({ itemIds, lotIds }, range) {
  return group(LEDGER.filter((r) => r.date <= range.to && chosen(itemIds, r.bucket.item.id) && chosen(lotIds, lots.get(r.bucket.lot).id)), (r) => r.bucket.lot).map((all) => {
    const b = all[0].bucket, before = all.filter((r) => r.date < range.from), rows = entriesOf(all.filter((r) => r.date >= range.from));
    return {
      ...lots.get(b.lot), rows, openingQty: sum(before, (r) => r.qty), openingValue: sum(before, (r) => r.value), closingValue: sum(all, (r) => r.value),
      valueIn: sum(rows, (r) => Math.max(r.value, 0)), valueOut: sum(rows, (r) => Math.max(-r.value, 0)),
    };
  }).filter((c) => (c.rows.length || c.openingQty) && (lotIds.length || c.openingValue || c.valueIn)).sort((a, b) => a.item.label.localeCompare(b.item.label) || a.id - b.id);
}

/** A row: one document and day. Moving to another stage or Unit changes nothing and is left out; a QC that failed is kept, being why the next cost comes. */
function entriesOf(all) {
  return group(all, (r) => `${r.source.id}|${r.date}`).map((g) => {
    const src = g[0].source, has = (m) => g.some((r) => r.movement === m), qty = sum(g, (r) => r.qty), value = sum(g, (r) => r.value), process = PROCESS_DOCS[src.table] ?? "Transfer Line";
    const failed = src.table === "prd_qc_check" && g.some((r) => r.movement === "Produced" && r.bucket.stage === "Preparation");
    const text = failed ? "QC tidak lolos" : has("Issued") ? "Dari gudang" : has("Released") ? (src.kind === "RJT" ? "Reject" : "Ke gudang") : qty === 0 ? process : qty > 0 ? `Hasil ${process}` : `Dipakai ${process}`;
    const b = g[0].bucket;
    return { id: g[0].id, date: g[0].date, source: src, text, failed, unit: b.unit, partai: b.partai, jobNo: b.job, qty, value };
  }).filter((e) => e.qty || e.value || e.failed).sort((a, b) => a.id - b.id);
}

/**
 * Kartu Partai: a partai's own life. A row is one document and No. Job, with what it took in and what it
 * changed. A document that only moves the goods changes nothing and is left out; a QC that failed is kept,
 * being the reason the same No. Job is worked again. The partai ends when it goes to Packing.
 */
export function partaiCards({ partaiIds }, range) {
  return PARTAI.filter((p) => chosen(partaiIds, p.id)).map((p) => {
    const own = LEDGER.filter((r) => r.date <= range.to && r.bucket.partai === p && !r.bucket.madeByPacking);
    const perJob = ["prd_grading", "prd_assign", "prd_cleaning", "prd_qc_check"];
    let q = 0, v = 0;
    const rows = group(own, (r) => [r.source.id, r.date, perJob.includes(r.source.table) || r.source.kind === "RJT" ? r.bucket.job : ""].join("|")).map((g) => {
      const src = g[0].source, net = sum(g, (r) => r.qty), value = sum(g, (r) => r.value), taken = -sum(g.filter((r) => r.movement === "Consumed"), (r) => r.qty);
      const made = g.some((r) => r.movement === "Produced"), failed = src.table === "prd_qc_check" && g.some((r) => r.movement === "Produced" && r.bucket.stage === "Preparation");
      const process = PROCESS_DOCS[src.table];
      const kind = failed ? "qc" : !net && !value && !process ? null : net > 0 ? "in" : process && made ? "work" : src.kind === "RJT" ? "reject" : "out";
      const text = { qc: "QC tidak lolos", in: src.table === "prd_receipt" ? "Dari gudang" : "Transfer Line", work: process, reject: "Reject", out: src.table === "prd_packing" ? "Ke Packing" : "Dilebur di Mixing" }[kind];
      return { id: g[0].id, date: g[0].date, source: src, kind, text, unit: g[0].bucket.unit, jobs: uniq((src.table === "prd_mixing" ? g : g.filter((r) => r.movement !== "Consumed" || !made)).map((r) => r.bucket.job)), lots: uniq((g.some((r) => r.qty > 0) ? g.filter((r) => r.qty > 0) : g).map((r) => r.bucket.lot)), taken: kind === "in" ? 0 : taken || (kind === "reject" ? -net : 0), qty: net, value };
    }).filter((r) => r.kind)
      // A Grading or Mixing does two things: it is charged its rate, and it loses quantity. The loss is one row per
      // document: a BJL row in the ledger names neither partai nor No. Job (P433), only its document, and one document holds one partai.
      .reduce((out, r) => {
        if (r.kind !== "work" || !r.qty) return [...out, r];
        const loss = out.find((x) => x.kind === "loss" && x.source.id === r.source.id) ?? { ...r, kind: "loss", jobs: [], lots: [], qty: 0, value: 0, taken: 0 };
        Object.assign(loss, { id: r.id + 0.5, qty: loss.qty + r.qty, jobs: uniq([...loss.jobs, ...r.jobs]), lots: uniq([...loss.lots, ...r.lots]) });
        const bjl = sum(LEDGER.filter((x) => x.source.id === r.source.id && x.movement === "Produced" && x.bucket.item.label.startsWith("BJL")), (x) => x.qty);
        const lost = Math.round((-loss.qty - bjl) * 1e6) / 1e6;
        loss.text = [lost && `Susut ${lost} GR`, bjl && `BJL ${bjl} GR`].filter(Boolean).join(" · ");
        return [...out.filter((x) => x !== loss), { ...r, qty: 0 }, loss];
      }, [])
      .sort((a, b) => a.id - b.id)
      .map((r) => ({ ...r, q: (q += r.qty), v: (v += r.value) }));
    const of = (k) => rows.filter((r) => r.kind === k);
    const lost = of("reject"), out = of("out"), costed = of("work");
    const resultQty = q - sum(out, (r) => r.qty), resultValue = v - sum(out, (r) => r.value);
    return { ...p, rows, running: q > 0, last: rows.at(-1)?.date, inQty: sum(of("in"), (r) => r.qty), inValue: sum(of("in"), (r) => r.value), cost: sum(costed, (r) => r.value), rejectValue: -sum(lost, (r) => r.value), resultQty, resultValue };
  }).filter((c) => c.rows.length && (partaiIds.length || c.rows.some((r) => r.date >= range.from))).sort((a, b) => a.date.localeCompare(b.date) || a.id - b.id);
}

// ------------------------------------------------- the quantity reports, as production-report.ts reads them

const cardFilter = (f) => (r) => chosen(f.unitIds, r.bucket.unit.id) && chosen(f.itemIds, r.bucket.item.id) && chosen(f.lotIds, lots.get(r.bucket.lot).id);
const subjectOf = { unit: (r) => r.bucket.unit, item: (r) => r.bucket.item, lot: (r) => lots.get(r.bucket.lot) };
const CROSSING = ["Issued", "Released", "TransferIn", "TransferOut"];
const STAGE = { Preparation: "Persiapan", QcCheck: "QC Check", StandBy: "Stand By", InTransit: "Dalam Perjalanan" };
const stageText = (b) => (b.stage === "Working" ? `Proses ${processText(b.process)}` : STAGE[b.stage]);
const held = (lot) => group(LEDGER.filter((r) => r.bucket.lot === lot), (r) => r.bucket.id).map((g) => ({ b: g[0].bucket, qty: sum(g, (r) => r.qty) })).filter((x) => x.qty);

export function qtyCards(kind, f, range) {
  return group(LEDGER.filter((r) => r.date <= range.to && cardFilter(f)(r)), (r) => subjectOf[kind](r).id).map((all) => {
    const subject = subjectOf[kind](all[0]), entryCount = qtyEntries(kind, subject.id, f, range.from, range.to).length;
    const figures = group(all, (r) => r.bucket.item.uomLabel).map((of) => {
      const within = of.filter((r) => r.date >= range.from);
      const nets = group(within.filter((r) => CROSSING.includes(r.movement)), (r) => [r.source.id, r.date, r.bucket.unit.id, r.bucket.lot].join("|")).map((g) => sum(g, (r) => r.qty));
      const worked = sum(within.filter((r) => !CROSSING.includes(r.movement)), (r) => r.qty);
      return { uomLabel: of[0].bucket.item.uomLabel, opening: sum(of.filter((r) => r.date < range.from), (r) => r.qty), closing: sum(of, (r) => r.qty), totalIn: sum(nets, (n) => Math.max(n, 0)) + Math.max(worked, 0), totalOut: sum(nets, (n) => Math.max(-n, 0)) + Math.max(-worked, 0) };
    });
    if (kind !== "lot") return { id: subject.id, label: subject.label, name: subject.name, lot: null, figures, entryCount };
    return { id: subject.id, label: subject.no, name: `${subject.item.label} ${subject.item.name}`, figures, entryCount, lot: { sourceNo: subject.source, expiry: null, now: held(subject.no).map((x) => `${x.b.unit.label} · ${stageText(x.b)} · ${x.qty} ${subject.item.uomLabel}`) } };
  }).filter((c) => c.entryCount || c.figures.some((x) => x.opening)).sort((a, b) => (kind === "unit" ? a.id - b.id : a.label.localeCompare(b.label)));
}

/** A row: one document, No. Stok, day and place, so a stage move is out of one place and into the other. */
export function qtyEntries(kind, id, f, from, to) {
  const rows = LEDGER.filter((r) => r.date >= from && r.date <= to && subjectOf[kind](r).id === id && cardFilter({ ...f, [`${kind}Ids`]: [] })(r));
  return group(rows, (r) => [r.source.id, r.date, r.bucket.lot, r.bucket.unit.id, r.bucket.stage, r.bucket.process].join("|")).map((g) => {
    const b = g[0].bucket, src = g[0].source, whole = LEDGER.filter((r) => r.source.id === src.id && r.date === g[0].date && r.bucket.lot === b.lot);
    const inUnit = whole.filter((r) => r.bucket.unit === b.unit), crossed = sum(inUnit.filter((r) => CROSSING.includes(r.movement)), (r) => r.qty) ? sum(g.filter((r) => CROSSING.includes(r.movement)), (r) => r.qty) : 0;
    const other = uniq(whole.filter((r) => r.bucket.unit !== b.unit).map((r) => r.bucket.unit.label)).join(", ") || "unit lain", has = (m) => g.some((r) => r.movement === m);
    const text = has("Issued") ? "Dari gudang" : has("Released") ? (src.kind === "RJT" ? "Reject" : "Ke gudang") : crossed > 0 ? `Dari ${other}` : crossed < 0 ? `Ke ${other}` : !sum(inUnit, (r) => r.qty) ? "Pindah tahap" : has("Produced") ? "Hasil" : "Dipakai";
    return { id: g[0].id, date: g[0].date, source: src, text, stage: b.stage, process: processText(b.process) ?? "", qty: sum(g, (r) => r.qty), unitLabel: b.unit.label, itemLabel: b.item.label, uomLabel: b.item.uomLabel, lotNo: b.lot, partaiNo: b.partai?.no ?? null, jobNo: b.job, auxiliary: false };
  }).filter((e) => e.qty).sort((a, b) => a.id - b.id);
}

/** Telusur Produksi: back to what came from the warehouse, forward to where the goods are now. */
export function traceOf(no) {
  const start = [...lots.values()].find((l) => l.no.toLowerCase() === no.toLowerCase());
  if (!start) return null;
  const walk = (near, far) => {
    const seen = new Map([[start.no, null]]);
    for (let edge = [start.no], depth = 1; edge.length; depth++) {
      const next = [];
      for (const l of LINKS.filter((x) => edge.includes(x[near]))) {
        const n = seen.get(l[far]) ?? { no: l[far], depth, via: new Map() };
        if (!seen.has(l[far])) { seen.set(l[far], n); next.push(l[far]); }
        if (!n?.via) continue;
        const e = n.via.get(l.source.no) ?? { sourceNo: l.source.no, href: "/production/document", stationLabel: l.unit.label, qty: 0 };
        e.qty = Math.round((e.qty + l.qty) * 100) / 100;
        n.via.set(l.source.no, e);
      }
      edge = next;
    }
    seen.delete(start.no);
    return [...seen.values()];
  };
  const node = (lotNo, dir, depth = 0, via = []) => {
    const l = lots.get(lotNo), made = LINKS.some((x) => x.to === lotNo);
    return {
      lotId: l.id, lotNo, itemLabel: l.item.label, itemName: l.item.name, uom: l.item.uomLabel, depth, via, origin: dir !== "fwd" && !made ? { sourceNo: l.source } : null,
      now: dir === "back" ? null : {
        production: held(lotNo).map((x) => ({ stationLabel: x.b.unit.label, stage: stageText(x.b), qty: x.qty })),
        sent: LEDGER.filter((r) => r.bucket.lot === lotNo && r.movement === "Released").map((r) => ({ issueNo: r.source.no, warehouse: r.source.kind === "RJT" ? "Reject" : "Gudang Finish Goods", date: r.date, qty: -r.qty })),
      },
    };
  };
  const list = (dir, near, far) => walk(near, far).map((n) => node(n.no, dir, n.depth, [...n.via.values()]));
  return { start: [node(start.no, "start")], backward: list("back", "to", "from"), forward: list("fwd", "from", "to"), truncated: false };
}
