import test, { after, before, describe } from "node:test";
import assert from "node:assert/strict";

import { availableBuckets } from "../src/lib/erp/production-ledger";
import { finishJobOrderLines, getJobOrder, postJobOrder, type JobOrderInput } from "../src/lib/erp/production-job-order";
import { cleanupFiscalYear, cleanupFixtures, disconnect, openFiscalYear, prisma } from "./helpers";
import { cleanupProduction, makeProductionFixture, sourceOf, startAll, type ProductionFixture, enterProduction } from "./production-helpers";

/**
 * Job Order (P283, T7; Pola Kerja, P374). Unit M does Job Order › Assign: Mulai mixes
 * goods in the Job Order process (in part) into a new No. Stok with its own No. Job and
 * karyawan, Sedang Dikerjakan in the process; Selesai per line moves it on unchanged.
 */

const today = new Date().toISOString().slice(0, 10);
const date = new Date(`${today}T00:00:00Z`);
let f: ProductionFixture;
let s: Awaited<ReturnType<typeof sourceOf>>;
const ids = {} as Record<string, number>;
const docs: number[] = [];

/** Goods in the Unit's processes, where a Job Order takes them (Workspace-Alur-Proses-Plan). */
const prep = (unit: number) => availableBuckets({ unitIds: [unit], stage: "Working" });

async function lotAt(unit: number, qty: number, value: number) {
  const lot = await prisma.prdTracking.create({
    data: { tracking_no: f.key(`J${Math.random().toString(36).slice(2, 6)}`), tracking_date: date, item_id: f.material, source_no: s.no, created_by: f.actor },
  });
  // Job Order works goods that hold a partai (P379).
  await prisma.$transaction(async (t) => {
    const e = await enterProduction(t, { lotId: lot.id, itemId: f.material, unitId: unit, baseQty: qty, value, date, source: s, actorId: f.actor });
    await t.prdBalance.update({ where: { id: e.bucketId }, data: { partai_id: ids.partai } });
  });
  await startAll(unit, f.actor);
  return (await prep(unit)).find((b) => b.lotId === lot.id)!;
}

async function post(over: Partial<JobOrderInput>) {
  const r = await postJobOrder({ unit_id: ids.m, job_order_date: today, note: "", lines: [], ...over }, f.actor);
  if (r.ok) docs.push(r.id);
  return r;
}

before(async () => {
  await openFiscalYear();
  f = await makeProductionFixture("JO");
  s = await sourceOf("log_stock_issue", "SI/TEST/JO");
  ids.emp = (await prisma.mEmployee.create({ data: { employee_code: `test.${f.key("E")}`, employee_label: f.key("E"), employee_name: "Uji", created_by: f.actor } })).id;
  ids.m = (
    await prisma.refUnit.create({ data: { unit_code: `test.${f.key("M")}`, unit_label: f.key("M"), unit_name: "Moulding", created_by: f.actor, steps: { create: [{ seq: 1, process: "JobOrder" }, { seq: 2, process: "Assign" }] } } })
  ).id;
  ids.partai = (
    await prisma.prdPartai.create({ data: { partai_no: f.key("P"), partai_date: date, line_id: f.line, routing_id: f.lineRouting, source_doc_type_id: s.docTypeId, source_doc_id: s.docId, source_no: s.no, created_by: f.actor } })
  ).id;
});

after(async () => {
  await prisma.auditLog.deleteMany({ where: { entity_key: "prd_job_order", row_id: { in: docs } } });
  await prisma.prdJobOrder.deleteMany({ where: { id: { in: docs } } });
  await cleanupProduction([f.material, f.product, f.byproduct]);
  await prisma.refUnit.deleteMany({ where: { id: ids.m } });
  await prisma.mEmployee.deleteMany({ where: { id: ids.emp } });
  await f.teardown();
  await cleanupFixtures();
  await cleanupFiscalYear();
  await disconnect();
});

describe("Job Order", () => {
  test("mixes No. Stok, in part, into one new No. Stok with its own No. Job; gram and value kept; as the Unit's first process it charges the Unit rate (P370)", async () => {
    const a = await lotAt(ids.m, 300, 3_000);
    const b = await lotAt(ids.m, 200, 4_000);
    const r = await post({ lines: [{ target_item_id: f.product, employee_id: ids.emp, parts: [{ bucket_id: a.id, qty: 150 }, { bucket_id: b.id, qty: 200 }] }] });
    assert.ok(r.ok, JSON.stringify(r));
    assert.match(r.no, new RegExp(`^JOD_${f.key("M")}_\\d{6}_00001$`));
    const doc = (await getJobOrder(r.id))!;
    const line = doc.items[0];
    assert.equal(line.qty, 350);
    assert.ok(line.trackingNo.startsWith(`${b.lotNo}-`), "numbered from the input that gave the most quantity");
    assert.equal(line.jobOrderNo, `JO_${line.jobNo}`);
    assert.equal(doc.status, "Running");
    const assign = (await prisma.refUnitStep.findFirstOrThrow({ where: { unit_id: ids.m, process: "Assign" } })).id;
    const running = (await prep(ids.m)).find((x) => x.lotNo === line.trackingNo)!;
    assert.equal(running.stepId, a.stepId, "stays in the Job Order process, Sedang Dikerjakan");
    const done = await finishJobOrderLines([running.id], today, f.actor);
    assert.ok(done.ok, JSON.stringify(done));
    assert.equal((await getJobOrder(r.id))!.status, "Finished", "the document finishes with its last line");
    const made = (await prep(ids.m)).find((x) => x.lotNo === line.trackingNo)!;
    assert.equal(made.stepId, assign, "Selesai moves it to the next step");
    assert.equal(made.qty, 350);
    assert.equal(made.value, 1_500 + 4_000, "half of A's value and all of B's");
    assert.equal(made.itemId, f.product);
    assert.ok(made.jobId);
    assert.equal((await prep(ids.m)).find((x) => x.id === a.id)?.qty, 150, "the rest of A stays");
    assert.equal(await prisma.connectPrdPostingCost.count({ where: { prd_posting: { source_no: r.no } } }), 2, "Job Order is the Unit's first process: each input is charged (no rate for this Unit, so Rp 0)");
    assert.equal(await prisma.prdTrackingLink.count({ where: { source_no: r.no } }), 2);
  });

  test("refuses more than the bucket holds across lines, and goods not in the Job Order process", async () => {
    const a = await lotAt(ids.m, 100, 1_000);
    const over = await post({ lines: [{ target_item_id: f.product, employee_id: ids.emp, parts: [{ bucket_id: a.id, qty: 60 }] }, { target_item_id: f.product, employee_id: ids.emp, parts: [{ bucket_id: a.id, qty: 60 }] }] });
    assert.ok(!over.ok && /melebihi saldo/.test(Object.values(over.errors).join(" ")), JSON.stringify(over));
    const made = (await prep(ids.m)).find((x) => x.stepId !== a.stepId)!;
    const noEmp = await post({ lines: [{ target_item_id: f.product, employee_id: null, parts: [{ bucket_id: a.id, qty: 1 }] }] });
    assert.ok(!noEmp.ok && noEmp.errors["lines.0.employee_id"], JSON.stringify(noEmp));
    const wrong = await post({ lines: [{ target_item_id: f.product, employee_id: ids.emp, parts: [{ bucket_id: made.id, qty: 1 }] }] });
    assert.ok(!wrong.ok && /Proses Job Order/.test(Object.values(wrong.errors).join(" ")));
    const noTarget = await post({ lines: [{ target_item_id: null, employee_id: ids.emp, parts: [{ bucket_id: a.id, qty: 1 }] }] });
    assert.ok(!noTarget.ok && noTarget.errors["lines.0.target_item_id"]);
  });
});
