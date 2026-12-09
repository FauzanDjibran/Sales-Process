import test, { after, before, describe } from "node:test";
import assert from "node:assert/strict";

import { availableBuckets, enterProduction } from "../src/lib/erp/production-ledger";
import { createMixing, getMixing, transitionMixing, type MixingInput } from "../src/lib/erp/production-mixing";
import { cleanupFiscalYear, cleanupFixtures, disconnect, openFiscalYear, prisma } from "./helpers";
import { cleanupProduction, makeProductionFixture, sourceOf, startAll, type ProductionFixture } from "./production-helpers";

/**
 * Mixing (P374, Pola Hasil). Unit M does Mixing › Job Order: goods in the Mixing process
 * (a No. Stok without a Job in part) become new No. Stok without a No. Job, one pool shared
 * by gram over the non-BJL outputs, and wait in the Job Order process.
 */

const today = new Date().toISOString().slice(0, 10);
const date = new Date(`${today}T00:00:00Z`);
let f: ProductionFixture;
let s: Awaited<ReturnType<typeof sourceOf>>;
const ids = {} as Record<string, number>;
const docs: number[] = [];

const working = (unit: number) => availableBuckets({ unitIds: [unit], stage: "Working" });

async function lotAt(unit: number, qty: number, value: number) {
  const lot = await prisma.prdTracking.create({
    data: { tracking_no: f.key(`X${Math.random().toString(36).slice(2, 6)}`), tracking_date: date, item_id: f.material, source_no: s.no, created_by: f.actor },
  });
  await prisma.$transaction((t) => enterProduction(t, { lotId: lot.id, itemId: f.material, unitId: unit, baseQty: qty, value, date, source: s, actorId: f.actor }));
  await startAll(unit, f.actor);
  return (await working(unit)).find((b) => b.lotId === lot.id)!;
}

async function create(over: Partial<MixingInput>) {
  const r = await createMixing({ unit_id: ids.m, mixing_date: today, note: "", inputs: [], outputs: [], aux: [], ...over }, f.actor);
  if (r.ok) docs.push(r.id);
  return r;
}

before(async () => {
  await openFiscalYear();
  f = await makeProductionFixture("MX");
  s = await sourceOf("log_stock_issue", "SI/TEST/MX");
  ids.m = (
    await prisma.refUnit.create({ data: { unit_code: `test.${f.key("M")}`, unit_label: f.key("M"), unit_name: "Moulding", created_by: f.actor, steps: { create: [{ seq: 1, process: "Mixing" }, { seq: 2, process: "JobOrder" }] } } })
  ).id;
});

after(async () => {
  await prisma.auditLog.deleteMany({ where: { entity_key: "prd_mixing", row_id: { in: docs } } });
  await prisma.prdMixing.deleteMany({ where: { id: { in: docs } } });
  await cleanupProduction([f.material, f.product, f.byproduct]);
  await prisma.refUnit.deleteMany({ where: { id: ids.m } });
  await f.teardown();
  await cleanupFixtures();
  await cleanupFiscalYear();
  await disconnect();
});

describe("Mixing", () => {
  test("mixes No. Stok, in part, into new No. Stok without a Job; one pool shared by gram; outputs wait at Job Order", async () => {
    const a = await lotAt(ids.m, 300, 3_000);
    const b = await lotAt(ids.m, 200, 4_000);
    const r = await create({
      inputs: [
        { job_id: null, bucket_id: a.id, qty: "150" },
        { job_id: null, bucket_id: b.id, qty: "200" },
      ],
      outputs: [
        { item_id: f.product, grams: "200" },
        { item_id: f.byproduct, grams: "100" },
      ],
    });
    assert.ok(r.ok, JSON.stringify(r));
    assert.match(r.no, new RegExp(`^MIX_${f.key("M")}_\\d{6}_00001$`));
    const p = await transitionMixing(r.id, "post", f.actor);
    assert.ok(p.ok, JSON.stringify(p));
    const doc = (await getMixing(r.id))!;
    assert.equal(doc.status, "Posted");
    const jobOrder = (await prisma.refUnitStep.findFirstOrThrow({ where: { unit_id: ids.m, process: "JobOrder" } })).id;
    const made = (await working(ids.m)).filter((x) => doc.outputs.some((o) => o.trackingNo === x.lotNo));
    assert.equal(made.length, 2);
    assert.ok(made.every((x) => x.stepId === jobOrder && x.jobId === null), "waits at Job Order, without a No. Job");
    assert.equal(made.reduce((t, x) => t + x.value, 0), 1_500 + 4_000, "the pool is kept whole (no rate for this Unit)");
    assert.equal(made.find((x) => x.itemId === f.product)!.value, Math.round((5_500 * 200) / 300), "shared by gram");
    assert.equal((await working(ids.m)).find((x) => x.id === a.id)?.qty, 150, "the rest of A stays");
    assert.equal(await prisma.prdTrackingLink.count({ where: { source_no: r.no } }), 4, "every output linked to every input");
  });

  test("refuses more gram out than in, and no output", async () => {
    const a = await lotAt(ids.m, 100, 1_000);
    const over = await create({ inputs: [{ job_id: null, bucket_id: a.id, qty: "100" }], outputs: [{ item_id: f.product, grams: "120" }] });
    assert.ok(over.ok, "a Draft may be saved");
    const p = await transitionMixing(over.id, "post", f.actor);
    assert.ok(!p.ok, "Posting refuses more gram out than in");
    const none = await create({ inputs: [{ job_id: null, bucket_id: a.id, qty: "50" }], outputs: [] });
    if (none.ok) assert.ok(!(await transitionMixing(none.id, "post", f.actor)).ok, "Posting refuses no output");
  });
});
