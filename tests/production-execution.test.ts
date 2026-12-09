import test, { after, before, describe } from "node:test";
import assert from "node:assert/strict";

import { shareModal, shareAssign, sharePassThrough } from "../src/lib/erp/production-execution";
import { availableBuckets, formPartai, issueJob, startProcess, transferBucket } from "../src/lib/erp/production-ledger";
import { createGrading, getGrading, transitionGrading, updateGrading, type GradingInput, type GradingItemInput } from "../src/lib/erp/production-grading";
import { createAssign, getAssign, resultNotesOfJobs, transitionAssign, type AssignInput } from "../src/lib/erp/production-assign";
import { createQcCheck, getQcCheck, qcOptions, transitionQcCheck } from "../src/lib/erp/production-qc";
import { cleanupFiscalYear, cleanupFixtures, disconnect, makeAccount, openFiscalYear, prisma } from "./helpers";
import { cleanupProduction, makeProductionFixture, sourceOf, type ProductionFixture, startAll, freeRateDay, enterProduction } from "./production-helpers";

/**
 * The documents of assign at a Unit (menus 9–11): Dokumen Grading gives new No.
 * Stok and shares value by gram with BJL at 0; Assign adds value and
 * keeps gram; QC Check moves whole rows, and a row turned back stays apart and
 * pays the unit cost again.
 */

const today = new Date().toISOString().slice(0, 10);
const date = new Date(`${today}T00:00:00Z`);
const SETTINGS = { absorbed: "production_absorbed_account", scrap: "production_scrap_account" };
let f: ProductionFixture;
let s: Awaited<ReturnType<typeof sourceOf>>;
const ids = {} as Record<string, number>;
const docs = { grading: [] as number[], assign: [] as number[], qc: [] as number[] };
const saved = new Map<string, string | null | undefined>();
let activeBefore: number[] = [];
let restoreRateDay = async () => {};
let ownSegment = false;

const tx = <T,>(fn: (t: Parameters<Parameters<typeof prisma.$transaction>[0]>[0]) => Promise<T>) => prisma.$transaction(fn as never) as Promise<T>;

/** One document line, written the short way: a Job or a loose No. Stok, with its outputs (T6). */
type Short = { unit_id?: number | null; job_id?: number | null; bucket_id?: number | null; qty?: number | string; outputs?: GradingItemInput["outputs"]; aux?: GradingInput["aux"]; note?: string };
const shape = (over: Short): GradingInput => ({
  unit_id: over.unit_id === undefined ? ids.grader : over.unit_id,
  grading_date: today,
  note: over.note ?? "",
  items: [{ job_id: over.job_id ?? null, bucket_id: over.bucket_id ?? null, qty: over.qty ?? 0, outputs: over.outputs ?? [] }],
  aux: over.aux ?? [],
});
async function grade(over: Short) {
  const r = await createGrading(shape(over), f.actor);
  if (r.ok) docs.grading.push(r.id);
  return r;
}
async function assign(over: Partial<AssignInput>) {
  const r = await createAssign({ unit_id: ids.passer, assign_date: today, result_note: "", note: "", lines: [], aux: [], ...over }, f.actor);
  if (r.ok) docs.assign.push(r.id);
  return r;
}
/** What a process document takes: Mulai Proses on the Unit's Persiapan first (Workspace-Alur-Proses-Plan). */
const persiapan = async (unit: number) => {
  await startAll(unit, f.actor);
  return availableBuckets({ unitIds: [unit], stage: "Working" });
};
const prep = (unit: number) => availableBuckets({ unitIds: [unit], stage: "Preparation" });
const inQc = (unit: number) => availableBuckets({ unitIds: [unit], stage: "QcCheck" });
const standBy = (unit: number) => availableBuckets({ unitIds: [unit], stage: "StandBy" });

async function decide(unit: number, decisions: [number, "Pass" | "Return"][]) {
  const r = await createQcCheck({ unit_id: unit, qc_date: today, inspector: "QC", note: "", lines: decisions.map(([bucket_id, decision]) => ({ bucket_id, decision, reason: "" })) }, f.actor);
  assert.ok(r.ok, JSON.stringify(r));
  docs.qc.push(r.id);
  const p = await transitionQcCheck(r.id, "post", f.actor);
  assert.ok(p.ok, JSON.stringify(p));
  return r.id;
}

before(async () => {
  await openFiscalYear();
  f = await makeProductionFixture("EXE");
  s = await sourceOf("log_stock_issue", "SI/TEST/EXE");
  const a = f.actor;
  ids.grader = f.wsA;
  ids.passer = f.wsB;
  // wsA grades, with QC (P281); wsB only assigns; the releaser only grades (T1).
  await prisma.refUnitStep.deleteMany({ where: { unit_id: f.wsA } });
  await prisma.refUnitStep.createMany({ data: [{ unit_id: f.wsA, seq: 1, process: "Grading" }] });
  await prisma.refUnit.update({ where: { id: f.wsA }, data: { has_qc: true } });
  ids.releaser = (await prisma.refUnit.create({ data: { unit_code: `test.${f.key("REL")}`, unit_label: f.key("REL"), unit_name: "Lepas", created_by: a, steps: { create: [{ seq: 1, process: "Grading" }] } } })).id;
  await prisma.mItem.update({ where: { id: f.byproduct }, data: { is_bjl: true } });

  ids.absorbed = await makeAccount({ subcategoryLabel: "5.1.1" });
  for (const [key, value] of [[SETTINGS.absorbed, ids.absorbed], [SETTINGS.scrap, f.scrapAcc]] as const) {
    saved.set(key, (await prisma.sysSetting.findUnique({ where: { setting_key: key } }))?.setting_value);
    await prisma.sysSetting.upsert({ where: { setting_key: key }, update: { setting_value: String(value) }, create: { setting_key: key, setting_value: String(value), updated_by: a } });
  }

  activeBefore = (await prisma.prdRateVersion.findMany({ where: { status: "Active" }, select: { id: true } })).map((v) => v.id);
  restoreRateDay = await freeRateDay(new Date(`${today}T00:00:00Z`));
  await prisma.prdRateVersion.updateMany({ where: { status: "Active" }, data: { status: "Inactive" } });
  ids.version = (
    await prisma.prdRateVersion.create({
      data: {
        effective_from: new Date(`${today}T00:00:00Z`), rate_code: `test.${f.key("V")}`,
        rate_label: f.key("V"),
        rate_name: "Uji",
        status: "Active",
        created_by: a,
        lines: { create: [{ unit_id: f.wsA, rate: 100 }, { unit_id: f.wsB, rate: 10 }, { unit_id: ids.releaser, rate: 0 }] },
      },
    })
  ).id;
  const segment = await prisma.prdRouting.findFirst({ where: { line_id: null } });
  ownSegment = !segment;
  ids.segment = segment?.id ?? (await prisma.prdRouting.create({ data: { routing_code: `test.${f.key("SG")}`, routing_label: f.key("SG"), routing_name: "Segmen", created_by: a } })).id;
  ids.line = (await prisma.prdLine.create({ data: { line_code: `test.${f.key("LN")}`, line_label: f.key("LN"), line_name: "Uji", created_by: a } })).id;
  ids.routing = (await prisma.prdRouting.create({ data: { routing_code: `test.${f.key("RT")}`, routing_label: f.key("RT"), routing_name: "Uji", line_id: ids.line, created_by: a } })).id;
  const employee = async (t: string) =>
    (await prisma.mEmployee.create({ data: { employee_code: `test.${f.key(t)}`, employee_label: f.key(t), employee_name: t, created_by: a } })).id;
  ids.ani = await employee("ANI");
  ids.budi = await employee("BUDI");
  await tx((t) => enterProduction(t, { lotId: f.lot, itemId: f.material, unitId: f.wsA, baseQty: 1000, value: 1_000_000, date, source: s, actorId: a }));
});

after(async () => {
  await prisma.prdAuxUse.deleteMany({ where: { OR: [{ grading_id: { in: docs.grading } }, { assign_id: { in: docs.assign } }] } });
  await prisma.prdGrading.deleteMany({ where: { id: { in: docs.grading } } });
  await prisma.prdAssign.deleteMany({ where: { id: { in: docs.assign } } });
  await prisma.prdQcCheck.deleteMany({ where: { id: { in: docs.qc } } });
  await prisma.auditLog.deleteMany({ where: { entity_key: { in: ["prd_grading", "prd_assign", "prd_qc_check"] }, row_id: { in: [...docs.grading, ...docs.assign, ...docs.qc] } } });
  await cleanupProduction([f.material, f.product, f.byproduct]);
  await prisma.prdPartai.deleteMany({ where: { line_id: ids.line } });
  await prisma.prdRouting.deleteMany({ where: { id: { in: ownSegment ? [ids.routing, ids.segment] : [ids.routing] } } });
  await prisma.prdLine.deleteMany({ where: { id: ids.line } });
  await prisma.connectPrdPostingCost.deleteMany({ where: { rate_version_id: ids.version } });
  await prisma.prdRateVersionLine.deleteMany({ where: { rate_version_id: ids.version } });
  await prisma.prdRateVersion.deleteMany({ where: { id: ids.version } });
  await prisma.prdRateVersion.updateMany({ where: { id: { in: activeBefore } }, data: { status: "Active" } });
  await restoreRateDay();
  await prisma.mEmployee.deleteMany({ where: { id: { in: [ids.ani, ids.budi] } } });
  await prisma.refUnit.deleteMany({ where: { id: ids.releaser } });
  for (const [key, value] of saved) {
    if (value === undefined) await prisma.sysSetting.deleteMany({ where: { setting_key: key } });
    else await prisma.sysSetting.update({ where: { setting_key: key }, data: { setting_value: value } });
  }
  await f.teardown();
  await cleanupFixtures();
  await cleanupFiscalYear();
  await disconnect();
});

describe("the sharing arithmetic (V2, V3, W32)", () => {
  test("a grading shares by gram over non-BJL, the remainder to the largest; BJL is 0 (A18)", () => {
    const r = shareModal(1000, [{ qty: 30, isBjl: false }, { qty: 30, isBjl: false }, { qty: 40, isBjl: false }, { qty: 50, isBjl: true }]);
    assert.deepEqual(r, { values: [300, 300, 400, 0], scrap: 0 });
    assert.equal(shareModal(1001, [{ qty: 1, isBjl: false }, { qty: 2, isBjl: false }]).values.reduce((a, v) => a + v, 0), 1001);
  });
  test("only BJL outputs leave the whole value as scrap (A19)", () => {
    assert.deepEqual(shareModal(500, [{ qty: 10, isBjl: true }]), { values: [0], scrap: 500 });
  });
  test("assign keeps each line's own modal, moves a BJL line's modal to its Job, and bahan penolong into its Job (P370)", () => {
    const lines = [
      { key: "a", qty: 100, isBjl: false, input: 1000, cost: 200 },
      { key: "b", qty: 100, isBjl: false, input: 500, cost: 200 },
      { key: "a", qty: 50, isBjl: true, input: 40, cost: 100 },
    ];
    const r = shareAssign(lines, [{ key: "b", value: 70 }]);
    assert.deepEqual(r.values, [1340, 770, 0]);
    assert.deepEqual(r.auxValues, [0, 70, 0]);
    assert.equal(r.scrap, 0);
  });
  test("a Job of BJL alone sends its modal to scrap, never to another Job (P370)", () => {
    const r = sharePassThrough([
      { key: "a", qty: 100, isBjl: false, modal: 1000 },
      { key: "b", qty: 50, isBjl: true, modal: 300 },
    ]);
    assert.deepEqual(r, { values: [1000, 0], scrap: 300 });
  });
  test("assign on BJL alone has no receiver", () => {
    assert.equal(shareAssign([{ key: "a", qty: 10, isBjl: true, input: 0, cost: 30 }], [{ key: null, value: 5 }]).scrap, 35);
  });
});

describe("Dokumen Grading", () => {
  test("it refuses goods that are not in this unit's Persiapan, or more than the row holds", async () => {
    const [b] = await persiapan(f.wsA);
    const over = await grade({ bucket_id: b.id, qty: 2000 });
    assert.ok(!over.ok && /Melebihi/.test(over.errors["items.0.qty"]));
    const wrong = await grade({ unit_id: f.wsB, bucket_id: b.id, qty: 10 });
    assert.ok(!wrong.ok && wrong.errors.unit_id);
  });

  test("Posting makes new No. Stok, shares value by gram and leaves the rest as balance (A11, A18)", async () => {
    const [b] = await persiapan(f.wsA);
    const r = await grade({ bucket_id: b.id, qty: 600, outputs: [{ item_id: f.product, qty: 300 }, { item_id: f.byproduct, qty: 250 }] });
    assert.ok(r.ok);
    assert.match(r.no, new RegExp(`^NG_${f.key("WSA")}_\\d{6}_00001$`));
    const p = await transitionGrading(r.id, "post", f.actor);
    assert.ok(p.ok, JSON.stringify(p));

    const g = (await getGrading(r.id))!;
    assert.equal(g.inputValue, 600_000);
    assert.equal(g.cost, 60_000, "gram × rate, on the gram of the input");
    assert.deepEqual(g.outputs.map((o) => o.value), [660_000, 0]);
    const lot = (await prisma.logStockTracking.findUniqueOrThrow({ where: { id: f.lot } })).tracking_no;
    assert.deepEqual(g.outputs.map((o) => o.trackingNo), [`${lot}-1`, `${lot}-2`]);
    assert.equal((await persiapan(f.wsA)).find((x) => x.id === b.id)?.qty, 400);
    assert.equal((await inQc(f.wsA)).length, 2, "a Unit with QC holds the result in QC Check");

    const lines = await prisma.accJournalLine.findMany({ where: { journal: { source_doc_id: r.id, source_doc_type_id: (await sourceOf("prd_grading", "x")).docTypeId } } });
    assert.equal(lines.find((l) => l.account_id === ids.absorbed)?.kredit_amount.toNumber(), 60_000);
    assert.equal(lines.find((l) => l.account_id === f.wipAcc)?.debit_amount.toNumber(), 60_000, "one WIP account: only the cost moves it");
    assert.equal(lines.length, 2);
  });

  test("the numbers run on across pickups of one No. Stok (W60)", async () => {
    const [b] = await persiapan(f.wsA);
    const r = await grade({ bucket_id: b.id, qty: 100, outputs: [{ item_id: f.product, qty: 100 }] });
    assert.ok(r.ok);
    assert.ok((await transitionGrading(r.id, "post", f.actor)).ok);
    const lot = (await prisma.logStockTracking.findUniqueOrThrow({ where: { id: f.lot } })).tracking_no;
    assert.equal((await getGrading(r.id))!.outputs[0].trackingNo, `${lot}-3`);
  });

  test("a grading of BJL alone charges the whole value to Beban Pemusnahan (A19)", async () => {
    const [b] = await persiapan(f.wsA);
    const r = await grade({ bucket_id: b.id, qty: 50, outputs: [{ item_id: f.byproduct, qty: 50 }] });
    assert.ok(r.ok);
    const p = await transitionGrading(r.id, "post", f.actor);
    assert.ok(p.ok, JSON.stringify(p));
    const g = (await getGrading(r.id))!;
    assert.equal(g.scrap, 55_000);
    const scrap = await prisma.accJournalLine.findFirst({ where: { account_id: f.scrapAcc, journal: { description: { startsWith: g.no } } } });
    assert.equal(scrap?.debit_amount.toNumber(), 55_000);
  });

  test("outputs of more qty than the input are refused at Posting, not on a Draft (P307)", async () => {
    const [b] = await persiapan(f.wsA);
    const r = await grade({ bucket_id: b.id, qty: 10, outputs: [{ item_id: f.product, qty: 8 }, { item_id: f.byproduct, qty: 2.0001 }] });
    assert.ok(r.ok, "a Draft may still be incomplete");
    const p = await transitionGrading(r.id, "post", f.actor);
    assert.ok(!p.ok && /Output 10.0001 melebihi input 10./.test(p.errors._form), JSON.stringify(p));
    assert.equal((await persiapan(f.wsA)).find((x) => x.id === b.id)?.qty, b.qty, "nothing moved");
    assert.ok((await transitionGrading(r.id, "cancel", f.actor, "salah timbang")).ok);
  });

  test("a Draft can be changed and cancelled, and moves nothing", async () => {
    const [b] = await persiapan(f.wsA);
    const before = b.qty;
    const r = await grade({ bucket_id: b.id, qty: 10, outputs: [{ item_id: f.product, qty: 10 }] });
    assert.ok(r.ok);
    const u = await updateGrading(r.id, shape({ bucket_id: b.id, qty: 20, outputs: [{ item_id: f.product, qty: 20 }] }), f.actor);
    assert.ok(u.ok);
    assert.equal((await getGrading(r.id))!.inputs[0].qty, 20);
    assert.ok(!(await transitionGrading(r.id, "cancel", f.actor)).ok, "a reason is required");
    assert.ok((await transitionGrading(r.id, "cancel", f.actor, "salah")).ok);
    assert.equal((await persiapan(f.wsA)).find((x) => x.id === b.id)?.qty, before);
  });
});

describe("QC Check", () => {
  test("every row is decided before Posting, and rows it does not hold are refused", async () => {
    const [row] = await inQc(f.wsA);
    const r = await createQcCheck({ unit_id: f.wsA, qc_date: today, inspector: "", note: "", lines: [{ bucket_id: row.id, decision: null, reason: "" }] }, f.actor);
    assert.ok(r.ok);
    docs.qc.push(r.id);
    const p = await transitionQcCheck(r.id, "post", f.actor);
    assert.ok(!p.ok && /Putuskan/.test(p.errors._form));
    const none = await createQcCheck({ unit_id: f.wsB, qc_date: today, inspector: "", note: "", lines: [{ bucket_id: row.id, decision: "Pass", reason: "" }] }, f.actor);
    assert.ok(!none.ok);
    assert.ok((await transitionQcCheck(r.id, "cancel", f.actor, "ulang")).ok);
  });

  test("Lulus goes to Stand By; Balik returns to Persiapan as its own row, with no journal (A25, W66)", async () => {
    const rows = await inQc(f.wsA);
    const product = rows.filter((b) => b.itemId === f.product);
    const bjl = rows.filter((b) => b.itemId === f.byproduct);
    assert.ok(product.length && bjl.length);
    const [ret, ...pass] = product;
    const qc = await decide(f.wsA, [[ret.id, "Return"], ...pass.map((b) => [b.id, "Pass"] as [number, "Pass"]), ...bjl.map((b) => [b.id, "Pass"] as [number, "Pass"])]);
    assert.equal((await inQc(f.wsA)).length, 0);
    const back = (await prep(f.wsA)).find((b) => b.lotId === ret.lotId);
    assert.equal(back?.qcCheckId, qc, "back in the Unit's Persiapan");
    assert.equal(back?.value, ret.value);
    assert.equal((await getQcCheck(qc))!.lines.find((l) => l.bucketId === ret.id)?.decision, "Return");
    assert.equal(await prisma.accJournal.count({ where: { description: { startsWith: (await getQcCheck(qc))!.no } } }), 0);
    const options = await qcOptions();
    assert.ok(!options.rows.some((x) => x.unitId === f.wsA));
  });

  test("goods worked again pay the unit cost again, recorded as rework (A26)", async () => {
    const back = (await persiapan(f.wsA)).find((b) => b.qcCheckId != null)!;
    const r = await grade({ bucket_id: back.id, qty: back.qty, outputs: [{ item_id: f.product, qty: back.qty }] });
    assert.ok(r.ok);
    assert.ok((await transitionGrading(r.id, "post", f.actor)).ok);
    const entry = await prisma.connectPrdPostingCost.findFirstOrThrow({ where: { prd_posting: { source_no: r.no } } });
    assert.equal(entry.is_rework, true);
    assert.equal(entry.base_process_amount.toNumber(), back.qty * 100);
  });
});

describe("Assign", () => {
  const sendToPasser = async (partaiId: number | null) => {
    const b = (await standBy(f.wsA)).find((x) => x.itemId === f.product && x.partaiId == null && x.qty > 0);
    assert.ok(b, "goods in Stand By");
    return tx(async (t) => {
      const job = await issueJob(t, { unitId: f.wsA, lotId: b.lotId, partaiId, date, source: s, actorId: f.actor });
      const moved = await transferBucket(t, { bucketId: b.id, baseQty: Math.min(50, b.qty), toUnitId: f.wsB, partaiId, jobId: job.id, date, source: s, actorId: f.actor });
      // Mulai Proses: the Assign takes goods from its process, not the Persiapan.
      const started = await startProcess(t, { bucketId: moved.toBucketId, baseQty: Math.min(50, b.qty), date, source: s, actorId: f.actor });
      return { ...moved, toBucketId: started.toBucketId, jobId: job.id };
    });
  };

  test("a No. Job needs exactly one karyawan (A13, W74)", async () => {
    await tx((t) => enterProduction(t, { lotId: f.lot, itemId: f.material, unitId: f.wsA, baseQty: 200, value: 200_000, date, source: s, actorId: f.actor }));
    const [b] = (await persiapan(f.wsA)).filter((x) => x.itemId === f.material);
    const g = await grade({ bucket_id: b.id, qty: 200, outputs: [{ item_id: f.product, qty: 100 }, { item_id: f.product, qty: 100 }] });
    assert.ok(g.ok);
    assert.ok((await transitionGrading(g.id, "post", f.actor)).ok);
    await decide(f.wsA, (await inQc(f.wsA)).map((x) => [x.id, "Pass"]));
    const sent = await sendToPasser(null);
    const none = await assign({ lines: [{ bucket_id: sent.toBucketId, qty: 50, employee_id: null }] });
    assert.ok(!none.ok && /karyawan/.test(none.errors["lines.0.employee_id"]));
  });

  test("Posting keeps gram and No. Job and adds gram × rate; a Unit without QC goes to Stand By (A14)", async () => {
    const [b] = await persiapan(f.wsB);
    const r = await assign({ result_note: "Jenis A, 50 g", lines: [{ bucket_id: b.id, qty: b.qty, employee_id: ids.ani }] });
    assert.ok(r.ok);
    const p = await transitionAssign(r.id, "post", f.actor);
    assert.ok(p.ok, JSON.stringify(p));
    const w = (await getAssign(r.id))!;
    assert.equal(w.cost, b.qty * 10);
    assert.equal(w.lines[0].value, b.value + b.qty * 10);
    const [out] = await standBy(f.wsB);
    assert.equal(out.lotId, b.lotId);
    assert.equal(out.jobId, b.jobId);
    assert.equal(out.qty, b.qty);
    assert.deepEqual((await resultNotesOfJobs([b.jobId!])).get(b.jobId!), ["Jenis A, 50 g"]);
  });

  test("one document holds one partai (A29)", async () => {
    const partai = await tx((t) => formPartai(t, { lineId: ids.line, routingId: ids.routing, date, source: s, actorId: f.actor }));
    const other = await tx((t) => formPartai(t, { lineId: ids.line, routingId: ids.routing, date, source: s, actorId: f.actor }));
    const a = await sendToPasser(partai.id);
    const b = await sendToPasser(other.id);
    const r = await assign({ lines: [{ bucket_id: a.toBucketId, qty: 10, employee_id: ids.ani }, { bucket_id: b.toBucketId, qty: 10, employee_id: ids.budi }] });
    assert.ok(!r.ok && /satu partai/.test(r.errors["lines.1.bucket_id"]));
    const part = await assign({ lines: [{ bucket_id: a.toBucketId, qty: 10, employee_id: ids.ani }] });
    assert.ok(!part.ok && /utuh/.test(part.errors._lines), "a Job is worked whole (W96)");
  });

  test("bahan penolong adds value to its Job, not gram (A28)", async () => {
    await tx((t) => enterProduction(t, { lotId: (ids.auxLot = f.lot), itemId: f.material, unitId: f.wsB, baseQty: 10, value: 5_000, auxiliary: true, date, source: s, actorId: f.actor }));
    const [aux] = (await persiapan(f.wsB)).length ? (await availableBuckets({ unitIds: [f.wsB], stage: "Preparation" })).filter((x) => x.auxiliary) : [];
    assert.ok(aux, "the Unit's balance");
    const goods = (await persiapan(f.wsB)).find((x) => !x.auxiliary)!;
    const r = await assign({ lines: [{ bucket_id: goods.id, qty: goods.qty, employee_id: ids.ani }], aux: [{ bucket_id: aux.id, qty: 4, job_id: goods.jobId }] });
    assert.ok(r.ok, JSON.stringify(r));
    const p = await transitionAssign(r.id, "post", f.actor);
    assert.ok(p.ok, JSON.stringify(p));
    const w = (await getAssign(r.id))!;
    assert.equal(w.auxValue, 2_000);
    assert.equal(w.lines[0].value, goods.value + goods.qty * 10 + 2_000);
    assert.equal(w.lines[0].qty, goods.qty);
  });

  test("a grading drops the No. Job; the partai stays (W92, T2)", async () => {
    const b = (await persiapan(f.wsB)).find((x) => !x.auxiliary)!;
    const standing = await tx(async (t) => {
      const j = await issueJob(t, { unitId: f.wsB, lotId: b.lotId, partaiId: b.partaiId, date, source: s, actorId: f.actor });
      const w = await createAssign({ unit_id: f.wsB, assign_date: today, result_note: "", note: "", lines: [{ bucket_id: b.id, qty: b.qty, employee_id: ids.ani }], aux: [] }, f.actor);
      return { j, w };
    });
    assert.ok(standing.w.ok);
    docs.assign.push(standing.w.id);
    assert.ok((await transitionAssign(standing.w.id, "post", f.actor)).ok);
    const ready = (await standBy(f.wsB)).find((x) => x.partaiId === b.partaiId)!;
    const moved = await tx((t) => transferBucket(t, { bucketId: ready.id, baseQty: ready.qty, toUnitId: ids.releaser, date, source: s, actorId: f.actor }));
    assert.ok(moved.toBucketId && ready.jobId, "goods arrive with their Job");
    await startAll(ids.releaser, f.actor);
    const r = await grade({ unit_id: ids.releaser, job_id: ready.jobId, outputs: [{ item_id: f.product, qty: ready.qty }] });
    assert.ok(r.ok);
    assert.ok((await transitionGrading(r.id, "post", f.actor)).ok);
    const [out] = await standBy(ids.releaser);
    assert.equal(out.jobId, null);
    assert.equal(out.partaiId, b.partaiId);
  });
});

describe("No. Grading per Job (W97)", () => {
  test("a Job is taken whole, its outputs numbered from its origin and linked to every input", async () => {
    const second = await prisma.prdTracking.create({
      data: { tracking_no: f.key("JOB2"), tracking_date: date, item_id: f.material, source_no: s.no, created_by: f.actor },
    });
    const job = await tx(async (t) => {
      const j = await issueJob(t, { unitId: f.wsA, lotId: f.lot, date, source: s, actorId: f.actor });
      await enterProduction(t, { lotId: f.lot, itemId: f.material, unitId: f.wsA, baseQty: 30, value: 30_000, jobId: j.id, date, source: s, actorId: f.actor });
      await enterProduction(t, { lotId: second.id, itemId: f.material, unitId: f.wsA, baseQty: 70, value: 70_000, jobId: j.id, date, source: s, actorId: f.actor });
      return j;
    });
    const held = (await persiapan(f.wsA)).filter((b) => b.jobId === job.id);
    const part = await grade({ bucket_id: held[0].id, qty: 10, outputs: [{ item_id: f.product, qty: 10 }] });
    assert.ok(!part.ok && /utuh/.test(part.errors["items.0.bucket_id"]), "a Job's No. Stok is not graded alone");

    const r = await grade({ job_id: job.id, outputs: [{ item_id: f.product, qty: 60 }, { item_id: f.product, qty: 35 }] });
    assert.ok(r.ok, JSON.stringify(r));
    const twin = await grade({ job_id: job.id, outputs: [] });
    assert.ok(!twin.ok && /Draft/.test(twin.errors["items.0.job_id"]), "one Draft per Job");
    const p = await transitionGrading(r.id, "post", f.actor);
    assert.ok(p.ok, JSON.stringify(p));

    const g = (await getGrading(r.id))!;
    assert.equal(g.jobId, job.id);
    assert.deepEqual(g.inputs.map((i) => i.qty).sort((a, b) => a - b), [30, 70]);
    assert.equal(g.inputValue, 100_000);
    assert.equal(g.cost, 10_000, "100 g × 100, per input");
    assert.equal(g.outputs.reduce((a, o) => a + o.value, 0), 110_000);
    const origin = (await prisma.logStockTracking.findUniqueOrThrow({ where: { id: f.lot } })).tracking_no;
    assert.ok(g.outputs.every((o) => o.trackingNo?.startsWith(`${origin}-`)), "numbered from the Job's origin No. Stok");
    assert.equal((await persiapan(f.wsA)).filter((b) => b.jobId === job.id).length, 0, "taken whole");
    assert.equal((await inQc(f.wsA)).filter((b) => b.jobId === job.id).length, 0, "grading always releases the Job (T2)");

    const links = await prisma.prdTrackingLink.findMany({ where: { source_no: r.no } });
    assert.equal(links.length, 4, "every output from every input");
    assert.equal(links.reduce((a, l) => a + l.base_cost_amount.toNumber(), 0), 110_000);
    assert.equal(links.filter((l) => l.from_tracking_id === second.id).reduce((a, l) => a + l.base_qty.toNumber(), 0), 66.5, "95 g of output, 70 % of it from the second input by gram");
  });

  test("one No. Grading holds many Jobs, each with its own results from its own inputs (T6)", async () => {
    const mk = async (tag: string, qty: number) => {
      const lot = await prisma.prdTracking.create({
        data: { tracking_no: f.key(tag), tracking_date: date, item_id: f.material, source_no: s.no, created_by: f.actor },
      });
      const job = await tx(async (t) => {
        const j = await issueJob(t, { unitId: f.wsA, lotId: lot.id, date, source: s, actorId: f.actor });
        await enterProduction(t, { lotId: lot.id, itemId: f.material, unitId: f.wsA, baseQty: qty, value: qty * 1000, jobId: j.id, date, source: s, actorId: f.actor });
        return j;
      });
      return { job, lot };
    };
    const one = await mk("MJ1", 40);
    const two = await mk("MJ2", 60);
    await startAll(f.wsA, f.actor);
    const input: GradingInput = {
      unit_id: ids.grader,
      grading_date: today,
      note: "",
      items: [
        { job_id: one.job.id, bucket_id: null, qty: "", outputs: [{ item_id: f.product, qty: 30 }] },
        { job_id: two.job.id, bucket_id: null, qty: "", outputs: [{ item_id: f.product, qty: 25 }, { item_id: f.product, qty: 25 }] },
      ],
      aux: [],
    };
    const dup = await createGrading({ ...input, items: [input.items[0], input.items[0]] }, f.actor);
    assert.ok(!dup.ok && /lebih dari sekali/.test(dup.errors["items.1.job_id"]));
    const empty = await createGrading({ ...input, items: [{ ...input.items[0], outputs: [] }] }, f.actor);
    assert.ok(empty.ok, "a Draft may still lack results");
    docs.grading.push(empty.id);
    assert.ok(!(await transitionGrading(empty.id, "post", f.actor)).ok, "Posting needs results on every line");
    assert.ok((await transitionGrading(empty.id, "cancel", f.actor, "ulang")).ok);

    const r = await createGrading(input, f.actor);
    assert.ok(r.ok, JSON.stringify(r));
    docs.grading.push(r.id);
    const p = await transitionGrading(r.id, "post", f.actor);
    assert.ok(p.ok, JSON.stringify(p));
    const g = (await getGrading(r.id))!;
    assert.equal(g.jobId, null, "two Jobs: no single header Job");
    assert.deepEqual(g.outputs.map((o) => o.groupNo), [1, 2, 2]);
    assert.equal(g.inputValue, 100_000);
    assert.equal(g.outputs.reduce((a, o) => a + o.value, 0), g.inputValue + g.cost, "every rupiah lands on an output");
    assert.equal(g.outputs[0].value, 40_000 + 4_000, "the first Job's whole value, with its own cost, on its one output");
    const links = await prisma.prdTrackingLink.findMany({ where: { source_no: g.no } });
    assert.equal(links.length, 3, "an output is linked only to the inputs of its own line");
    assert.ok(links.filter((l) => l.from_tracking_id === one.lot.id).every((l) => l.to_tracking_id === (g.outputs[0] && links.find((x) => x.from_tracking_id === one.lot.id)!.to_tracking_id)));
    assert.equal((await persiapan(f.wsA)).filter((b) => b.jobId === one.job.id || b.jobId === two.job.id).length, 0);
  });

  test("QC decides a Job whole: every row of it, one decision (A4.2)", async () => {
    // Grading releases the Job (T2), so a Job reaches QC by being picked up again.
    const loose = (await inQc(f.wsA)).filter((b) => b.jobId == null).slice(0, 2);
    assert.equal(loose.length, 2);
    const j = await tx((t) => issueJob(t, { unitId: f.wsA, lotId: loose[0].lotId, date, source: s, actorId: f.actor }));
    await prisma.prdBalance.updateMany({ where: { id: { in: loose.map((b) => b.id) } }, data: { job_id: j.id } });
    const rows = (await inQc(f.wsA)).filter((b) => b.jobId != null);
    assert.equal(rows.length, 2);
    const qc = (lines: { bucket_id: number; decision: "Pass" | "Return" }[]) =>
      createQcCheck({ unit_id: f.wsA, qc_date: today, inspector: "", note: "", lines: lines.map((l) => ({ ...l, reason: "" })) }, f.actor);
    const half = await qc([{ bucket_id: rows[0].id, decision: "Pass" }]);
    assert.ok(!half.ok && /utuh/.test(half.errors._lines));
    const split = await qc([{ bucket_id: rows[0].id, decision: "Pass" }, { bucket_id: rows[1].id, decision: "Return" }]);
    assert.ok(!split.ok && /sekali/.test(split.errors._lines));
    await decide(f.wsA, rows.map((b) => [b.id, "Pass"]));
    assert.equal((await standBy(f.wsA)).filter((b) => b.jobId === rows[0].jobId).length, 2);
  });
});
