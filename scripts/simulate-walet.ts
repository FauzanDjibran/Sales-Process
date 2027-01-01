/**
 * Walks ONE Job of sarang walet from a Purchase Order to a kotak at Packing 95,
 * through the same functions the screens call, on the data of
 * `db:seed-production` + `db:seed-production-showcase` (P280). Development only:
 * it posts real documents, so run it on a database you may fill.
 *
 *   PR → PO → Receipt Note (Gudang Bahan Baku) → BSTB Issue ke UGH (+ bahan
 *   penolong ke UP5) → UGH → UPC → UPY → Transfer Line → UPW → UCL (Pengerjaan) → UC1
 *   → USR → BSTB → UDA → UMD (Mixing, Job Order, Assign) → UDB → BSTB → UWP →
 *   UBC (keping) → UP5 → Packing BMK50
 *
 * Prints the qty and value the goods carry after every Unit, and at the end
 * the kotak's value split into pieces, the UP5 rate and bahan penolong.
 * `npm run db:simulate-walet`.
 */
import { prisma } from "../src/lib/prisma";
import { createPurchaseRequest, transitionPurchaseRequest } from "../src/lib/erp/purchase-request";
import { createPurchaseOrder, transitionPurchaseOrder } from "../src/lib/erp/purchase-order";
import { createReceiptNote, transitionReceiptNote } from "../src/lib/erp/receipt-note";
import { takeInShipment } from "../src/lib/erp/production-receipt";
import { createStockIssue, transitionStockIssue } from "../src/lib/erp/stock-issue";
import { createGrading, transitionGrading, type GradingItemInput } from "../src/lib/erp/production-grading";
import { createQcCheck, transitionQcCheck } from "../src/lib/erp/production-qc";
import { createAssign, transitionAssign } from "../src/lib/erp/production-assign";
import { receiveTransfer, sendTransfer, startProcessDoc } from "../src/lib/erp/production-transfer";
import { receiveLineTransfer } from "../src/lib/erp/production-line-transfer";
import { orderAndSend } from "./lib/spread-order";
import { closeWork, startWork } from "../src/lib/erp/production-work";
import { postJobOrder } from "../src/lib/erp/production-job-order";
import { createMixing, transitionMixing } from "../src/lib/erp/production-mixing";
import { createPacking, transitionPacking } from "../src/lib/erp/production-packing";
import { availableBuckets, unitStepsOf, type BucketView } from "../src/lib/erp/production-ledger";

const today = new Date().toISOString().slice(0, 10);
const tag = Date.now().toString(36).slice(-5).toUpperCase();
let actor = 0;
const rupiah = (n: number) => `Rp ${Math.round(n).toLocaleString("id-ID")}`;

function ok<T extends { ok: boolean }>(r: T, what: string): Extract<T, { ok: true }> {
  if (!r.ok) throw new Error(`${what}: ${JSON.stringify((r as unknown as { errors?: unknown }).errors ?? r)}`);
  return r as Extract<T, { ok: true }>;
}
const unit = (label: string) => prisma.refUnit.findFirstOrThrow({ where: { unit_label: label } });
const item = (label: string) => prisma.mItem.findFirstOrThrow({ where: { item_label: label }, include: { weighting: true } });
const goods = (b: BucketView[]) => b.filter((x) => !x.auxiliary && x.qty > 0);

async function stepId(unitId: number, process: string) {
  return (await unitStepsOf(prisma, unitId)).find((s) => s.process === process)!.id;
}
/** What waits for `process`: the goods in it, after Mulai Proses on the Persiapan (Cabut included, P371). */
async function persiapan(unitId: number, process: string) {
  const prep = goods(await availableBuckets({ unitIds: [unitId], stage: "Preparation" }));
  if (prep.length) {
    const lines = prep.map((b) => ({ bucket_id: b.id, qty: b.qty }));
    ok(await startProcessDoc({ unit_id: unitId, transfer_date: today, note: "", lines }, actor), "Mulai Proses");
  }
  const id = await stepId(unitId, process);
  return goods(await availableBuckets({ unitIds: [unitId], stage: "Working" })).filter((b) => b.stepId === id);
}
async function report(label: string) {
  const u = await unit(label);
  const all = goods(await availableBuckets({ unitIds: [u.id] }));
  const g = all.reduce((a, b) => a + b.qty, 0);
  const v = all.reduce((a, b) => a + b.value, 0);
  console.log(`  ${label.padEnd(4)} ${String(Math.round(g * 100) / 100).padStart(8)} qty   nilai ${rupiah(v).padStart(14)}   (${all.map((b) => b.stage).filter((s, i, a) => a.indexOf(s) === i).join(", ")})`);
}

/** Grading of everything waiting at the Unit's Grading step: each Job or loose No. Stok becomes the outputs `make` gives it. */
async function grade(label: string, make: (b: BucketView[], total: number) => { item_id: number; qty: string }[]) {
  const u = await unit(label);
  const rows = await persiapan(u.id, "Grading");
  const groups = new Map<string, BucketView[]>();
  for (const b of rows) groups.set(b.jobId ? `j${b.jobId}` : `b${b.id}`, [...(groups.get(b.jobId ? `j${b.jobId}` : `b${b.id}`) ?? []), b]);
  const items: GradingItemInput[] = [...groups.values()].map((g) => {
    const total = g.reduce((a, b) => a + b.qty, 0);
    return g[0].jobId ? { job_id: g[0].jobId, bucket_id: null, qty: "", outputs: make(g, total) } : { job_id: null, bucket_id: g[0].id, qty: String(g[0].qty), outputs: make(g, total) };
  });
  const d = ok(await createGrading({ unit_id: u.id, grading_date: today, note: "", items, aux: [] }, actor), `Grading ${label}`);
  ok(await transitionGrading(d.id, "post", actor), `Posting Grading ${label}`);
}
async function assign(label: string, employee: number) {
  const u = await unit(label);
  const rows = await persiapan(u.id, "Assign");
  const d = ok(await createAssign({ unit_id: u.id, assign_date: today, result_note: "", note: "", lines: rows.map((b) => ({ bucket_id: b.id, qty: b.qty, employee_id: employee })), aux: [] }, actor), `Assign ${label}`);
  ok(await transitionAssign(d.id, "post", actor), `Posting Assign ${label}`);
}
async function qc(label: string) {
  const u = await unit(label);
  const rows = goods(await availableBuckets({ unitIds: [u.id], stage: "QcCheck" }));
  if (!rows.length) return;
  const d = ok(await createQcCheck({ unit_id: u.id, qc_date: today, inspector: "QC", note: "", lines: rows.map((b) => ({ bucket_id: b.id, decision: "Pass", reason: "" })) }, actor), `QC ${label}`);
  ok(await transitionQcCheck(d.id, "post", actor), `Posting QC ${label}`);
}
/** Mixing of everything waiting: one pool of one partai, given out as one jenis at the same qty (P374). */
async function mixing(label: string, itemId?: number) {
  const u = await unit(label);
  const rows = await persiapan(u.id, "Mixing");
  const jobs = [...new Set(rows.flatMap((b) => (b.jobId ? [b.jobId] : [])))];
  const inputs = [...jobs.map((j) => ({ job_id: j, bucket_id: null, qty: "" })), ...rows.filter((b) => !b.jobId).map((b) => ({ job_id: null, bucket_id: b.id, qty: String(b.qty) }))];
  const m = ok(await createMixing({ unit_id: u.id, mixing_date: today, note: "", inputs, outputs: [{ item_id: itemId ?? rows[0].itemId, qty: String(rows.reduce((a, b) => a + b.qty, 0)) }], aux: [] }, actor), `Mixing ${label}`);
  ok(await transitionMixing(m.id, "post", actor), `Posting Mixing ${label}`);
}
/** Everything in Stand By to the next Unit, BJL left behind (P433); a BSTB is received at once. */
async function send(from: string, to: string) {
  const [a, b] = [await unit(from), await unit(to)];
  const rows = goods(await availableBuckets({ unitIds: [a.id], stage: "StandBy" })).filter((x) => !x.isBjl);
  const r = ok(await sendTransfer({ from_unit_id: a.id, to_unit_id: b.id, transfer_date: today, note: "", lines: rows.map((x) => ({ bucket_id: x.id, qty: x.qty })) }, actor), `Kirim ${from} → ${to}`);
  if (r.status === "InTransit") ok(await receiveTransfer(r.id, actor), `Terima ${to}`);
}

async function main() {
  if (process.env.NODE_ENV === "production") throw new Error("simulate-walet posts demo documents and never runs in production.");
  actor = (await prisma.sysUser.findFirstOrThrow({ where: { email: "sistem@erp.app" } })).id;
  const [raw, halusA, halusB, bjl, mould, pcs, grms, stiker] = await Promise.all(["SM-A", "HLS-A", "HLS-B", "BJL-S", "MLD-A", "PCS-A", "GRMS", "STK-DAUN"].map(item));
  const gbb = await prisma.refWarehouse.findFirstOrThrow({ where: { warehouse_label: "GBB" } });
  const supplier = await prisma.mPartner.findFirstOrThrow({ where: { partner_label: "SWN" } });
  const [ani, budi] = await Promise.all(["ANI", "BUDI"].map((l) => prisma.mEmployee.findFirstOrThrow({ where: { employee_label: l } })));
  const line = await prisma.prdLine.findFirstOrThrow({ where: { line_label: "PSP" } });
  const regular = await prisma.prdLine.findFirstOrThrow({ where: { line_label: "REG" } });
  const bmk50 = await item("BMK50");
  console.log(`Simulasi Walet ${tag} — ${today}\n`);

  // 1. Pembelian: PR → PO (tanpa PPN) → Receipt Note ke Gudang Bahan Baku.
  const lines = [
    { item: raw, qty: 1_000, price: 40 },
    { item: grms, qty: 10, price: 500 },
    { item: stiker, qty: 10, price: 300 },
  ];
  const pr = ok(await createPurchaseRequest({ item_type: "Barang", request_date: today, needed_date: today, requester: "Simulasi", warehouse_id: gbb.id, note: "" }, lines.map((l) => ({ item_id: l.item.id, qty: l.qty, needed_date: today, note: "" })), actor), "PR");
  ok(await transitionPurchaseRequest(pr.id, "submit", actor), "Ajukan PR");
  const prLines = await prisma.purRequestLine.findMany({ where: { request_id: pr.id }, orderBy: { line_no: "asc" } });
  const po = ok(
    await createPurchaseOrder(
      { item_type: "Barang", order_date: today, currency_id: null, exchange_rate: 1, supplier_id: supplier.id, term_id: supplier.purchase_term_id, delivery_date: today, warehouse_id: gbb.id, quotation_no: "", price_mode: "Exclude", is_taxable: false, note: "Simulasi Walet" },
      lines.map((l, i) => ({ item_id: l.item.id, uom_id: l.item.base_uom_id, qty: l.qty, price: l.price, discount_type: null, discount_value: null, withholding_tax_id: null, note: "", request_line_ids: [prLines[i].id] })),
      actor
    ),
    "PO"
  );
  ok(await transitionPurchaseOrder(po.id, "submit", actor), "Ajukan PO");
  ok(await transitionPurchaseOrder(po.id, "approve", actor), "Setujui PO");
  const poLines = await prisma.purOrderLine.findMany({ where: { order_id: po.id }, orderBy: { line_no: "asc" } });
  const lotNo = (l: string) => `${l}-${tag}`;
  const rn = ok(
    await createReceiptNote(
      { source_doc_id: po.id, rn_date: today, warehouse_id: gbb.id, supplier_dn_no: `SJ-${tag}`, note: "" },
      lines.map((l, i) => ({ source_doc_line_id: poLines[i].id, qty: l.qty, qty_weighting: l.item.weighting ? l.qty * l.item.weighting.item_weight.toNumber() : "", note: "", lots: [{ tracking_no: lotNo(l.item.item_label), expiry_date: "", qty: l.qty, location_id: null }] })),
      actor
    ),
    "Receipt Note"
  );
  ok(await transitionReceiptNote(rn.id, "post", actor), "Posting Receipt Note");
  console.log(`1. ${po.orderNo} → ${rn.rnNo}: SM-A 1.000 g ${rupiah(40_000)}, Gramasi 10, Stiker Daun 10 masuk Gudang Bahan Baku`);

  // 2. BSTB Issue: sarang ke UGH, bahan penolong ke UP5.
  const ugh = await unit("UGH");
  const up5 = await unit("UP5");
  const lot = async (l: string) => (await prisma.logStockTracking.findFirstOrThrow({ where: { tracking_no: lotNo(l) } })).id;
  const issue = async (purpose: string, unitId: number, rows: { item: { id: number; item_label: string }; qty: number }[]) => {
    const si = ok(await createStockIssue({ purpose, warehouse_id: gbb.id, unit_id: unitId, line_id: purpose === "production_issue" ? line.id : null, issue_date: today, note: "" }, await Promise.all(rows.map(async (r) => ({ item_id: r.item.id, qty: r.qty, note: "", picks: [{ tracking_id: await lot(r.item.item_label), location_id: null, qty: r.qty }] }))), actor), "BSTB Issue");
    ok(await transitionStockIssue(si.id, "submit", actor), "Kirim BSTB Issue");
    ok(await takeInShipment(si.issueNo, actor), "Terima Production Receipt");
    return si.issueNo;
  };
  const si1 = await issue("production_issue", ugh.id, [{ item: raw, qty: 1_000 }]);
  const si2 = await issue("auxiliary_issue", up5.id, [{ item: grms, qty: 2 }, { item: stiker, qty: 2 }]);
  console.log(`2. ${si1}: 1.000 g ke Persiapan UGH (partai pertama lahir); ${si2}: bahan penolong ke UP5\n`);
  console.log("Setelah tiap Unit (qty dan nilai yang dibawa barang di Unit itu):");
  await report("UGH");

  // 3. Line Persiapan.
  await grade("UGH", (_b, g) => [{ item_id: halusA.id, qty: String(g - 30) }, { item_id: bjl.id, qty: "30" }]);
  await qc("UGH");
  await report("UGH");
  await send("UGH", "UPC");
  await grade("UPC", (b, g) => [{ item_id: b[0].itemId, qty: String(g) }]);
  await qc("UPC");
  await report("UPC");
  await send("UPC", "UPY");
  await mixing("UPY");
  await report("UPY");
  const upy = await unit("UPY");
  const spread = goods(await availableBuckets({ unitIds: [upy.id], stage: "StandBy" })).filter((b) => !b.isBjl);
  const tl = ok(await orderAndSend({ fromUnitId: upy.id, toLineId: regular.id, date: today, boxes: spread.map((b) => ({ itemId: b.itemId, qty: b.qty, parts: [{ bucket_id: b.id, qty: b.qty }] })) }, actor), "Transfer Line");
  if (tl.status === "InTransit") ok(await receiveLineTransfer(tl.id, actor), "Terima Transfer Line");

  // 4. Line Reguler.
  await assign("UPW", ani.id);
  await qc("UPW");
  await report("UPW");
  await send("UPW", "UCL");
  const ucl = await unit("UCL");
  const toWork = await persiapan(ucl.id, "Work");
  ok(await startWork({ unit_id: ucl.id, cleaning_date: today, note: "", lines: toWork.map((b) => ({ bucket_id: b.id, employee_id: budi.id })) }, actor), "Mulai Cabut");
  const working = goods(await availableBuckets({ unitIds: [ucl.id], stage: "Working" }));
  ok(await closeWork(working.map((b) => b.id), "finish", today, actor), "Selesai Cabut");
  await qc("UCL");
  await report("UCL");
  await send("UCL", "UC1");
  await assign("UC1", ani.id);
  await report("UC1");
  await send("UC1", "USR");
  await assign("USR", ani.id);
  await report("USR");
  await send("USR", "UDA");
  await grade("UDA", (b, g) => [{ item_id: b[0].itemId, qty: String(g - 10) }, { item_id: bjl.id, qty: "10" }]);
  await qc("UDA");
  await report("UDA");
  await send("UDA", "UMD");
  // Moulding: Mixing → Job Order → Assign + QC (P386); the Unit rate falls at Mixing, its first process (P370).
  const umd = await unit("UMD");
  await mixing("UMD", halusB.id);
  const jo = await persiapan(umd.id, "JobOrder");
  ok(await postJobOrder({ unit_id: umd.id, job_order_date: today, note: "", lines: [{ target_item_id: mould.id, parts: jo.map((b) => ({ bucket_id: b.id, qty: b.qty })) }] }, actor), "Job Order UMD");
  await assign("UMD", ani.id);
  await qc("UMD");
  await report("UMD");
  await send("UMD", "UDB");
  await mixing("UDB");
  await qc("UDB");
  await report("UDB");
  await send("UDB", "UWP");
  await assign("UWP", ani.id);
  await qc("UWP");
  await report("UWP");
  await send("UWP", "UBC");
  // Barcoding: the moulded goods become pieces of 5 g; whatever is left over is BJL.
  await grade("UBC", (b, g) => {
    if (b[0].isBjl) return [{ item_id: bjl.id, qty: String(g) }];
    const n = Math.floor(g / 5);
    return [...Array.from({ length: n }, () => ({ item_id: pcs.id, qty: "5" })), ...(g - n * 5 > 0 ? [{ item_id: bjl.id, qty: String(Math.round((g - n * 5) * 1000) / 1000) }] : [])];
  });
  await qc("UBC");
  await report("UBC");
  await send("UBC", "UP5");
  await report("UP5");

  // 5. Packing BMK50: one finished good from ten pieces of 5 g, with one gramasi and one stiker.
  const pieces = (await persiapan(up5.id, "Packing")).filter((b) => b.itemId === pcs.id).slice(0, 10);
  const auxAt = (await availableBuckets({ unitIds: [up5.id], stage: "Preparation" })).filter((b) => b.auxiliary && b.qty > 0);
  const pack = ok(
    await createPacking(
      {
        unit_id: up5.id,
        packing_date: today,
        note: "",
        lines: [{ item_id: bmk50.id, qty: "1", inputs: pieces.map((p) => ({ bucket_id: p.id, qty: String(p.qty) })) }],
        aux: [grms, stiker].flatMap((it) => auxAt.filter((b) => b.itemId === it.id).slice(0, 1).map((b) => ({ bucket_id: b.id, qty: "1" }))),
      },
      actor
    ),
    "Packing"
  );
  ok(await transitionPacking(pack.id, "post", actor), "Posting Packing");
  const row = await prisma.prdPacking.findUniqueOrThrow({ where: { id: pack.id }, include: { lines: true } });
  console.log(`\n5. ${pack.no}: barang jadi ${row.lines[0].tracking_no}, ${row.lines[0].base_qty.toNumber()} PCS`);
  console.log(`   nilai input        ${rupiah(row.base_input_amount.toNumber())}`);
  console.log(`   biaya UP5          ${rupiah(row.base_process_amount.toNumber())}`);
  console.log(`   bahan penolong     ${rupiah(row.base_aux_amount.toNumber())}`);
  console.log(`   NILAI BARANG JADI  ${rupiah(row.lines[0].base_cost_amount.toNumber())}`);
  console.log(`\nCek di layar: Telusur Produksi atau Kartu Produksi untuk ${row.lines[0].tracking_no}; Saldo Produksi; Kartu Stok SM-A.`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
