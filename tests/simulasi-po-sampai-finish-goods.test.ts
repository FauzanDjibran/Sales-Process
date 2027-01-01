import test, { after, before, describe } from "node:test";
import assert from "node:assert/strict";

import { createReceiptNote, transitionReceiptNote } from "../src/lib/erp/receipt-note";
import { createStockIssue, transitionStockIssue } from "../src/lib/erp/stock-issue";
import { createGrading, transitionGrading } from "../src/lib/erp/production-grading";
import { createQcCheck, transitionQcCheck } from "../src/lib/erp/production-qc";
import { createAssign, transitionAssign } from "../src/lib/erp/production-assign";
import { closeWork, startWork } from "../src/lib/erp/production-work";
import { postJobOrder } from "../src/lib/erp/production-job-order";
import { createMixing, transitionMixing } from "../src/lib/erp/production-mixing";
import { createPacking, transitionPacking } from "../src/lib/erp/production-packing";
import { receiveTransfer, sendTransfer } from "../src/lib/erp/production-transfer";
import { receiveLineTransfer, sendLineTransfer } from "../src/lib/erp/production-line-transfer";
import { releaseOrder } from "../scripts/lib/spread-order";
import { sendProductionIssue } from "../src/lib/erp/production-issue";
import { getStockReceipt, receiveStockReceipt } from "../src/lib/erp/stock-receipt";
import { partaiCards, partaiEntries, productionValueCards, productionValueEntries, wipValueReport } from "../src/lib/erp/production-value-report";
import { availableBuckets, startProcess, unitStepsOf, type BucketView } from "../src/lib/erp/production-ledger";
import { cleanupFiscalYear, cleanupFixtures, cleanupStock, disconnect, makeAccount, openFiscalYear, prisma } from "./helpers";
import { cleanupProduction, sourceOf, startAll, stockReceiptOf, takeIn, freeRateDay } from "./production-helpers";
import { purchasingWorld, type PurchasingWorld } from "./purchasing-helpers";

/**
 * SIMULASI 7.8 (P306): dari Purchase Order sampai Gudang Finish Goods, melewati
 * seluruh routing Reguler dengan Unit asli seed:
 *
 *   PO → Receipt Note → BSTB Issue ke UGH → UGH › UPC › UPY (line Persiapan)
 *   → Transfer Line (partai baru, satu Job per baris) → UPW › UCL (Cabut) › UC1 › USR › UDA
 *   (checkpoint) › UMD (Mixing, Job Order, Assign) › UDB › UWP › UBC
 *   (checkpoint; 11 keping) › UP5 (Packing 10 keping) → BSTB ke Finish Goods,
 *   dan keping sisa → BSTB Pengeluaran Tanpa nilai.
 *
 * Tiap Unit dikerjakan menurut prosesnya sendiri (`ref_unit_step`), lalu dikirim
 * ke Unit berikutnya pada routing. Di akhir: stok + WIP + beban = pembelian +
 * biaya Unit, rupiah demi rupiah.
 */

const today = new Date().toISOString().slice(0, 10);
const say = (step: string, detail: string) => console.log(`  [${step}] ${detail}`);
const ROUTE = ["UPW", "UCL", "UC1", "USR", "UDA", "UMD", "UDB", "UWP", "UBC", "UP5"];
const PRE = ["UGH", "UPC", "UPY"];

let w: PurchasingWorld;
const ids = {} as Record<string, number>;
const docs = { rn: [] as number[], si: [] as number[], ng: [] as number[], qc: [] as number[], asg: [] as number[], tr: [] as number[], work: [] as number[], jo: [] as number[], mix: [] as number[], pack: [] as number[] };
const items: number[] = [];
const partais = new Set<number>();
let activeBefore: number[] = [];
let restoreRateDay = async () => {};
let savedWip: number | null | undefined;

const unit = (label: string) => prisma.refUnit.findFirstOrThrow({ where: { unit_label: label } });
const at = async (unitId: number, stage: BucketView["stage"]) => {
  const rows = (await availableBuckets({ unitIds: [unitId], stage })).filter((b) => items.includes(b.itemId) && !b.auxiliary && b.qty > 0);
  for (const b of rows) if (b.partaiId) partais.add(b.partaiId);
  return rows;
};
const gramsOf = (rows: BucketView[]) => rows.reduce((a, b) => a + b.qty, 0);

/** Every process of a Unit in its order, then its QC Check: what the floor does there. */
async function workAt(label: string) {
  const u = await unit(label);
  const steps = await unitStepsOf(prisma, u.id);
  // Mulai Proses into the first process, Cabut included (P371).
  await startAll(u.id, w.actor);
  for (const step of steps) {
    const rows = (await at(u.id, "Working")).filter((b) => b.stepId === step.id);
    if (!rows.length) continue;
    if (step.process === "Grading") {
      // One row per Job taken whole, a No. Stok without a Job taken all of it; one output each.
      const byJob = new Map<string, BucketView[]>();
      for (const b of rows) byJob.set(b.jobId ? `j${b.jobId}` : `b${b.id}`, [...(byJob.get(b.jobId ? `j${b.jobId}` : `b${b.id}`) ?? []), b]);
      const pieces = label === "UBC";
      const r = await createGrading(
        {
          unit_id: u.id,
          grading_date: today,
          note: "",
          aux: [],
          items: [...byJob.values()].map((g) => ({
            job_id: g[0].jobId,
            bucket_id: g[0].jobId ? null : g[0].id,
            qty: g[0].jobId ? "" : g[0].qty,
            // Barcoding cuts keping of 5 g; elsewhere the goods keep their gram as a new No. Stok.
            outputs: pieces ? Array.from({ length: 11 }, () => ({ item_id: ids.piece, qty: "5" })) : [{ item_id: ids.graded, qty: String(gramsOf(g)) }],
          })),
        },
        w.actor
      );
      assert.ok(r.ok, `${label} grading: ${JSON.stringify(r)}`);
      docs.ng.push(r.id);
      const p = await transitionGrading(r.id, "post", w.actor);
      assert.ok(p.ok, `${label} grading post: ${JSON.stringify(p)}`);
    } else if (step.process === "Assign") {
      const r = await createAssign({ unit_id: u.id, assign_date: today, result_note: "", note: "", aux: [], lines: rows.map((b) => ({ bucket_id: b.id, qty: b.qty, employee_id: ids.employee })) }, w.actor);
      assert.ok(r.ok, `${label} pengerjaan: ${JSON.stringify(r)}`);
      docs.asg.push(r.id);
      const p = await transitionAssign(r.id, "post", w.actor);
      assert.ok(p.ok, `${label} pengerjaan post: ${JSON.stringify(p)}`);
    } else if (step.process === "Work") {
      const r = await startWork({ unit_id: u.id, cleaning_date: today, note: "", lines: rows.map((b) => ({ bucket_id: b.id, employee_id: ids.employee })) }, w.actor);
      assert.ok(r.ok, `${label} mulai cabut: ${JSON.stringify(r)}`);
      docs.work.push(r.id);
      const working = rows;
      const done = await closeWork(working.map((b) => b.id), "finish", today, w.actor);
      assert.ok(done.ok, `${label} selesai cabut: ${JSON.stringify(done)}`);
    } else if (step.process === "Mixing") {
      // One pool: every Job whole and every loose No. Stok, mixed into one jenis of the same gram (P374).
      const jobs = [...new Set(rows.flatMap((b) => (b.jobId ? [b.jobId] : [])))];
      const inputs = [...jobs.map((j) => ({ job_id: j, bucket_id: null, qty: "" })), ...rows.filter((b) => !b.jobId).map((b) => ({ job_id: null, bucket_id: b.id, qty: String(b.qty) }))];
      const r = await createMixing({ unit_id: u.id, mixing_date: today, note: "", inputs, outputs: [{ item_id: ids.graded, qty: String(gramsOf(rows)) }], aux: [] }, w.actor);
      assert.ok(r.ok, `${label} mixing: ${JSON.stringify(r)}`);
      docs.mix.push(r.id);
      const p = await transitionMixing(r.id, "post", w.actor);
      assert.ok(p.ok, `${label} mixing post: ${JSON.stringify(p)}`);
    } else if (step.process === "JobOrder") {
      const r = await postJobOrder({ unit_id: u.id, job_order_date: today, note: "", lines: [{ target_item_id: ids.moulded, parts: rows.map((b) => ({ bucket_id: b.id, qty: b.qty })) }] }, w.actor);
      assert.ok(r.ok, `${label} job order: ${JSON.stringify(r)}`);
      docs.jo.push(r.id);
    } else {
      assert.fail(`${label}: proses ${step.process} tidak dijalankan oleh simulasi ini`);
    }
  }
  const waiting = await at(u.id, "QcCheck");
  if (waiting.length) {
    const qc = await createQcCheck({ unit_id: u.id, qc_date: today, inspector: "QC", note: "", lines: waiting.map((b) => ({ bucket_id: b.id, decision: "Pass", reason: "" })) }, w.actor);
    assert.ok(qc.ok, `${label} qc: ${JSON.stringify(qc)}`);
    docs.qc.push(qc.id);
    const p = await transitionQcCheck(qc.id, "post", w.actor);
    assert.ok(p.ok, `${label} qc post: ${JSON.stringify(p)}`);
  }
}

/** Kirim everything in Stand By to the next Unit: a Push lands at once, a BSTB is received. */
async function moveOn(from: string, to: string) {
  const a = await unit(from);
  const b = await unit(to);
  const rows = await at(a.id, "StandBy");
  assert.ok(rows.length, `${from}: Stand By kosong`);
  const r = await sendTransfer({ from_unit_id: a.id, to_unit_id: b.id, transfer_date: today, note: "", lines: rows.map((x) => ({ bucket_id: x.id, qty: x.qty })) }, w.actor);
  assert.ok(r.ok, `${from} → ${to}: ${JSON.stringify(r)}`);
  docs.tr.push(r.id);
  if (r.kind !== "Push") {
    const got = await receiveTransfer(r.id, w.actor);
    assert.ok(got.ok, `${from} → ${to} terima: ${JSON.stringify(got)}`);
  }
  return r;
}

before(async () => {
  await openFiscalYear();
  w = await purchasingWorld("S78");
  const gram = (await prisma.refUom.findFirstOrThrow({ where: { uom_label: "GR" } })).id;
  const pcs = (await prisma.refUom.findFirstOrThrow({ where: { uom_label: "PCS" } })).id;
  ids.gram = gram;
  const mk = async (label: string, uom = gram) =>
    (
      await prisma.mItem.create({
        data: { item_code: `test.${w.key(label)}`, item_label: w.key(label), item_name: `Simulasi ${label}`, item_type: "Barang", category_id: w.f.catStock, base_uom_id: uom, can_buy: true, can_sell: true, track_stock: true, created_by: w.actor },
      })
    ).id;
  ids.raw = await mk("MENTAH");
  ids.graded = await mk("HALUS");
  ids.moulded = await mk("MOULD");
  ids.piece = await mk("KEPING");
  ids.box = await mk("KOTAK", pcs);
  items.push(ids.raw, ids.graded, ids.moulded, ids.piece, ids.box);

  const cat = await prisma.accItemCategoryAccount.findUniqueOrThrow({ where: { category_id: w.f.catStock } });
  savedWip = cat.wip_account_id;
  ids.wip = await makeAccount({ subcategoryLabel: "1.1.5" });
  await prisma.accItemCategoryAccount.update({ where: { category_id: w.f.catStock }, data: { wip_account_id: ids.wip } });
  ids.absorbed = await makeAccount({ subcategoryLabel: "5.1.1" });
  ids.scrap = await makeAccount({ subcategoryLabel: "5.1.9" });
  await w.setMapping("production_absorbed_account", String(ids.absorbed));
  await w.setMapping("production_scrap_account", String(ids.scrap));

  // Rp 1 per gram at every Unit of the routing, this suite's own Standard Cost.
  const units = await prisma.refUnit.findMany({ where: { unit_label: { in: [...PRE, ...ROUTE] } }, select: { id: true } });
  activeBefore = (await prisma.prdRateVersion.findMany({ where: { status: "Active" }, select: { id: true } })).map((v) => v.id);
  restoreRateDay = await freeRateDay(new Date(`${today}T00:00:00Z`));
  await prisma.prdRateVersion.updateMany({ where: { status: "Active" }, data: { status: "Inactive" } });
  ids.version = (
    await prisma.prdRateVersion.create({
      data: { effective_from: new Date(`${today}T00:00:00Z`), rate_code: `test.${w.key("V")}`, rate_label: w.key("V"), rate_name: "Simulasi 7.8", status: "Active", created_by: w.actor, lines: { create: units.map((u) => ({ unit_id: u.id, rate: 1 })) } },
    })
  ).id;
  ids.employee = (await prisma.mEmployee.create({ data: { employee_code: `test.${w.key("EMP")}`, employee_label: w.key("EMP"), employee_name: "Simulasi", created_by: w.actor } })).id;
  ids.line = (await prisma.prdLine.findFirstOrThrow({ where: { line_label: "PSP" } })).id;
  ids.regular = (await prisma.prdLine.findFirstOrThrow({ where: { line_label: "REG" } })).id;
});

after(async () => {
  await prisma.prdPacking.deleteMany({ where: { id: { in: docs.pack } } });
  await prisma.prdJobOrder.deleteMany({ where: { id: { in: docs.jo } } });
  await prisma.prdAuxUse.deleteMany({ where: { mixing_id: { in: docs.mix } } });
  await prisma.prdMixing.deleteMany({ where: { id: { in: docs.mix } } });
  await prisma.prdCleaning.deleteMany({ where: { id: { in: docs.work } } });
  await prisma.prdAuxUse.deleteMany({ where: { OR: [{ grading_id: { in: docs.ng } }, { assign_id: { in: docs.asg } }] } });
  await prisma.prdTransfer.deleteMany({ where: { id: { in: docs.tr } } });
  await prisma.prdGrading.deleteMany({ where: { id: { in: docs.ng } } });
  await prisma.prdAssign.deleteMany({ where: { id: { in: docs.asg } } });
  await prisma.prdQcCheck.deleteMany({ where: { id: { in: docs.qc } } });
  await prisma.auditLog.deleteMany({
    where: { entity_key: { in: ["prd_grading", "prd_assign", "prd_qc_check", "prd_transfer", "prd_cleaning", "prd_job_order", "prd_mixing", "prd_packing", "log_stock_issue", "log_receipt_note"] }, row_id: { in: [...docs.ng, ...docs.asg, ...docs.qc, ...docs.tr, ...docs.work, ...docs.jo, ...docs.mix, ...docs.pack, ...docs.si, ...docs.rn] } },
  });
  await cleanupProduction(items);
  await prisma.prdPartai.deleteMany({ where: { id: { in: [...partais] } } });
  await prisma.connectPrdPostingCost.deleteMany({ where: { rate_version_id: ids.version } });
  await prisma.prdRateVersionLine.deleteMany({ where: { rate_version_id: ids.version } });
  await prisma.prdRateVersion.deleteMany({ where: { id: ids.version } });
  await prisma.prdRateVersion.updateMany({ where: { id: { in: activeBefore } }, data: { status: "Active" } });
  await restoreRateDay();
  await prisma.logStockIssueTracking.deleteMany({ where: { line: { stock_issue_id: { in: docs.si } } } });
  await prisma.logStockIssueLine.deleteMany({ where: { stock_issue_id: { in: docs.si } } });
  await prisma.logStockIssue.deleteMany({ where: { id: { in: docs.si } } });
  await prisma.logReceiptNoteTracking.deleteMany({ where: { line: { receipt_note_id: { in: docs.rn } } } });
  await prisma.logReceiptNoteLine.deleteMany({ where: { receipt_note_id: { in: docs.rn } } });
  await prisma.logReceiptNote.deleteMany({ where: { id: { in: docs.rn } } });
  await prisma.mEmployee.deleteMany({ where: { id: ids.employee } });
  await prisma.accItemCategoryAccount.update({ where: { category_id: w.f.catStock }, data: { wip_account_id: savedWip ?? null } });
  await cleanupStock(items);
  await w.teardown();
  await prisma.mItem.deleteMany({ where: { id: { in: items } } });
  await cleanupFixtures();
  await cleanupFiscalYear();
  await disconnect();
});

describe("simulasi 7.8: dari PO sampai Gudang Finish Goods", () => {
  test("1. PO → Receipt Note → BSTB Issue: 60 g sarang mentah Rp 100/g masuk Persiapan UGH", async () => {
    const po = await w.openPO([{ item: ids.raw, qty: 60, price: 100, uom: ids.gram }], { taxable: false });
    const lotNo = w.key("LOT");
    const rn = await createReceiptNote(
      { source_doc_id: po.id, rn_date: today, warehouse_id: w.f.warehouse, supplier_dn_no: "SJ-78", note: "" },
      [{ source_doc_line_id: po.lineIds[0], qty: 60, note: "", lots: [{ tracking_no: lotNo, expiry_date: "", qty: 60 }] }],
      w.actor
    );
    assert.ok(rn.ok, JSON.stringify(rn));
    docs.rn.push(rn.id);
    assert.ok((await transitionReceiptNote(rn.id, "post", w.actor)).ok);
    const lot = await prisma.logStockTracking.findFirstOrThrow({ where: { tracking_no: lotNo } });
    const ugh = await unit("UGH");
    const si = await createStockIssue(
      { purpose: "production_issue", warehouse_id: w.f.warehouse, unit_id: ugh.id, line_id: ids.line, issue_date: today, note: "" },
      [{ item_id: ids.raw, qty: 60, note: "", picks: [{ tracking_id: lot.id, location_id: null, qty: 60 }] }],
      w.actor
    );
    assert.ok(si.ok, JSON.stringify(si));
    docs.si.push(si.id);
    assert.ok((await transitionStockIssue(si.id, "submit", w.actor)).ok);
    assert.ok((await takeIn(si.issueNo, w.actor)).ok);
    const [held] = await at(ugh.id, "Preparation");
    assert.deepEqual([held.qty, held.value], [60, 6_000]);
    say("Masuk produksi", `${rn.rnNo} → ${si.issueNo}: 60 g, Rp 6.000, partai ${held.partaiNo}`);
  });

  test("2. Line Persiapan: UGH › UPC › UPY, lalu Transfer Line melahirkan partai baru di UPW", async () => {
    await workAt("UGH");
    await moveOn("UGH", "UPC");
    await workAt("UPC");
    await moveOn("UPC", "UPY");
    await workAt("UPY");
    const [upy, upw] = [await unit("UPY"), await unit("UPW")];
    const [spread] = await at(upy.id, "StandBy");
    assert.deepEqual([spread.partaiId, spread.jobId, spread.qty], [null, null, 60], "Mixing terakhir melepas Partai dan No. Job");
    // PPIC orders two boxes; the one No. Stok fills both: two wadah of one partai.
    const o = await releaseOrder({ fromUnitId: upy.id, toLineId: ids.regular, date: today, boxes: [40, 20].map((qty) => ({ itemId: spread.itemId, qty, parts: [] })) }, w.actor);
    const send = (...qty: number[]) => sendLineTransfer({ spread_order_id: o.orderId, transfer_date: today, note: "", boxes: o.boxIds.map((box_id, i) => ({ box_id, parts: [{ bucket_id: spread.id, qty: qty[i] }] })) }, w.actor);
    const over = await send(40, 21);
    assert.ok(!over.ok && /melebihi saldo/.test(JSON.stringify(over.errors)));
    const r = await send(40, 20);
    assert.ok(r.ok, JSON.stringify(r));
    assert.equal(r.status, "InTransit", "beda workstation: menunggu Terima");
    assert.equal((await at(upw.id, "Preparation")).length, 0);
    assert.ok((await receiveLineTransfer(r.id, w.actor)).ok);
    assert.ok(!(await receiveLineTransfer(r.id, w.actor)).ok, "Terima hanya sekali");
    const arrived = await at(upw.id, "Preparation");
    assert.deepEqual(arrived.map((b) => b.qty).sort(), [20, 40]);
    assert.equal(new Set(arrived.map((b) => b.partaiId)).size, 1, "satu partai");
    assert.equal(new Set(arrived.map((b) => b.jobId)).size, 2, "satu Job per baris");
    assert.ok(arrived.every((b) => /^S_UPY_\d{6}_\d{5}$/.test(b.lotNo) && b.lineId === ids.regular), "No. Stok baru, di line Reguler");
    assert.equal(arrived.reduce((a, b) => a + b.value, 0), spread.value, "nilai ikut utuh");
    say("Transfer Line", `${r.no}: partai ${arrived[0].partaiNo}`);
  });

  test("3. Routing Reguler UPW › … › UBC: setiap Unit dikerjakan menurut prosesnya, lalu dikirim", async () => {
    for (let i = 0; i < ROUTE.length - 1; i++) {
      await workAt(ROUTE[i]);
      const r = await moveOn(ROUTE[i], ROUTE[i + 1]);
      say(ROUTE[i], `${r.no} → ${ROUTE[i + 1]}`);
    }
    const pieces = await at((await unit("UP5")).id, "Preparation");
    assert.equal(pieces.length, 11, "UBC memotong 11 keping 5 g");
    assert.ok(pieces.every((p) => p.qty === 5));
  });

  test("4. UP5: Packing 10 keping 50 g menjadi satu barang jadi; BSTB ke Finish Goods; keping sisa keluar Tanpa nilai", async () => {
    const up5 = await unit("UP5");
    const waiting = await at(up5.id, "Preparation");
    // Only the ten for the finished good start the Packing process; the eleventh stays in Persiapan.
    const s = await sourceOf("prd_transfer", "MPS/TEST/UP5");
    await prisma.$transaction(async (t) => {
      for (const p of waiting.slice(0, 10)) await startProcess(t, { bucketId: p.id, baseQty: p.qty, date: new Date(`${today}T00:00:00Z`), source: s, actorId: w.actor });
    });
    const pieces = await at(up5.id, "Working");
    const pack = await createPacking({ unit_id: up5.id, packing_date: today, note: "", lines: [{ item_id: ids.box, qty: "1", inputs: pieces.slice(0, 10).map((p) => ({ bucket_id: p.id, qty: String(p.qty) })) }], aux: [] }, w.actor);
    assert.ok(pack.ok, JSON.stringify(pack));
    docs.pack.push(pack.id);
    const posted = await transitionPacking(pack.id, "post", w.actor);
    assert.ok(posted.ok, JSON.stringify(posted));
    const box = { trackingNo: (await prisma.prdPackingLine.findFirstOrThrow({ where: { packing_id: pack.id } })).tracking_no };
    const [kotak] = await at(up5.id, "StandBy");
    assert.equal(kotak.itemId, ids.box);

    const fg = await sendProductionIssue({ purpose: "finish_goods", from_unit_id: up5.id, warehouse_id: w.f.warehouse, issue_date: today, note: "", lines: [{ bucket_id: kotak.id, qty: kotak.qty }] }, w.actor);
    assert.ok(fg.ok, JSON.stringify(fg));
    const fgReceipt = await stockReceiptOf(fg.no, w.actor);
    assert.ok((await receiveStockReceipt(fgReceipt, w.actor)).ok);
    const inStock = await prisma.logStockBalance.findFirstOrThrow({ where: { warehouse_id: w.f.warehouse, tracking: { tracking_no: kotak.lotNo } } });
    assert.equal(inStock.qty_balance.toNumber(), 1, "kotak masuk gudang dengan No. Stok yang sama");

    const [left] = await at(up5.id, "Preparation");
    const out = await sendProductionIssue({ purpose: "return", value_mode: "none", from_unit_id: up5.id, warehouse_id: w.f.warehouse, issue_date: today, note: "keping sisa", lines: [{ bucket_id: left.id, qty: left.qty }] }, w.actor);
    assert.ok(out.ok, JSON.stringify(out));
    assert.ok((await receiveStockReceipt(await stockReceiptOf(out.no, w.actor), w.actor)).ok);
    say("Selesai", `${box.trackingNo} → ${fg.no} (Rp ${(await getStockReceipt(fgReceipt))!.cost}); keping ${left.lotNo} → ${out.no}`);
  });

  test("5. Rupiah demi rupiah: stok + WIP + beban = pembelian + biaya Unit; produksi kosong", async () => {
    const leftInProduction = (await prisma.prdBalance.aggregate({ _sum: { value_balance: true, qty_balance: true }, where: { item_id: { in: items } } }))._sum;
    assert.equal(leftInProduction.qty_balance?.toNumber() ?? 0, 0, "semua barang sudah keluar produksi");
    const stock = (await prisma.logStockValuationBalance.aggregate({ _sum: { value_balance: true }, where: { item_id: { in: items } } }))._sum.value_balance?.toNumber() ?? 0;
    const cost = (await prisma.connectPrdPostingCost.aggregate({ _sum: { base_process_amount: true }, where: { rate_version_id: ids.version } }))._sum.base_process_amount?.toNumber() ?? 0;
    const beban = (await prisma.accJournalLine.aggregate({ _sum: { debit_amount: true }, where: { account_id: ids.scrap } }))._sum.debit_amount?.toNumber() ?? 0;
    const absorbed = (await prisma.accJournalLine.aggregate({ _sum: { kredit_amount: true }, where: { account_id: ids.absorbed } }))._sum.kredit_amount?.toNumber() ?? 0;
    assert.ok(cost > 0, "biaya Unit dibebankan di sepanjang routing");
    assert.equal(absorbed, cost, "setiap rupiah biaya Unit punya jurnalnya");
    assert.equal(stock + (leftInProduction.value_balance?.toNumber() ?? 0) + beban, 6_000 + cost);
    const wipGl = await prisma.accJournalLine.aggregate({ _sum: { debit_amount: true, kredit_amount: true }, where: { account_id: ids.wip } });
    assert.equal((wipGl._sum.debit_amount?.toNumber() ?? 0) - (wipGl._sum.kredit_amount?.toNumber() ?? 0), 0, "akun WIP kembali nol");
    say("Neraca", `pembelian Rp 6.000 + biaya Unit Rp ${cost} = stok Rp ${stock} + beban Rp ${beban}`);
  });

  test("6. Laporan nilai (P436): kedua partai dan setiap No. Stok terbaca utuh dari ledger", async () => {
    const range = { from: today, to: today };
    const cards = await partaiCards([...partais], range);
    assert.deepEqual(cards.map((c) => [c.kind, c.running, c.qty]), [["Persiapan", false, 60], ["Lanjutan REG", false, 50]], "hasil: 60 g dilebur di UPY, 50 g masuk Packing; keping yang keluar bukan hasil");
    for (const c of cards) {
      const rows = await partaiEntries(c.id, today);
      assert.deepEqual([rows.at(-1)!.qtyAfter, rows.at(-1)!.valueAfter], [0, 0], `${c.no} habis di baris terakhir`);
      // What the ledger says was charged is what each document told the ERP. The Mixing that ends a Persiapan and Packing charge goods that have left the partai.
      const charged = await prisma.connectPrdPostingCost.aggregate({ _sum: { base_process_amount: true }, where: { rate_version_id: ids.version, partai_no: c.no, unit: { unit_label: { notIn: ["UPY", "UP5"] } } } });
      const cost = rows.filter((r) => r.value > 0 && r.qty === 0).reduce((a, r) => a + r.value, 0);
      assert.equal(cost, charged._sum.base_process_amount?.toNumber() ?? 0, `biaya ${c.no}`);
      assert.ok(cost > 0);
      const left = rows.filter((r) => r.text === "Keluar produksi").reduce((a, r) => a - r.value, 0);
      assert.equal(c.value, rows[0].value + cost - left, `nilai ${c.no}`);
    }
    const main = await partaiEntries(cards[1].id, today);
    assert.equal(main[0].text, "Transfer Line");
    assert.deepEqual(main.filter((r) => r.text.startsWith("Susut")).map((r) => [r.text, r.unitLabel, r.qty, r.value]), [["Susut 5 GR", "UBC", -5, 0]], "biaya dan susut baris sendiri-sendiri");

    const { cards: lots } = await productionValueCards({ itemIds: items, lotIds: [] }, range);
    assert.ok(lots.length > 11);
    for (const c of lots) {
      const rows = await productionValueEntries(c.id, range);
      assert.equal(rows.length, c.entryCount, c.no);
      assert.equal(rows.reduce((a, r) => a + r.value, c.openingValue), c.closingValue, c.no);
      assert.equal(c.openingValue + c.valueIn - c.valueOut, c.closingValue, c.no);
    }
    assert.deepEqual(await wipValueReport(today, { unitIds: [], itemIds: items, partaiIds: [], auxiliary: true }), [], "tidak ada nilai tersisa di produksi");
    say("HPP partai", cards.map((c) => `${c.no}: Rp ${c.value} / ${c.qty} g`).join("; "));
  });
});
