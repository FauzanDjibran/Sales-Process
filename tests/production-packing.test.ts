import test, { after, before, describe } from "node:test";
import assert from "node:assert/strict";

import { availableBuckets, enterProduction } from "../src/lib/erp/production-ledger";
import { createPacking, getPacking, transitionPacking, type PackingInput } from "../src/lib/erp/production-packing";
import { cleanupFiscalYear, cleanupFixtures, disconnect, openFiscalYear, prisma } from "./helpers";
import { cleanupProduction, makeProductionFixture, sourceOf, startAll, type ProductionFixture } from "./production-helpers";

/**
 * Packing (P375, Pola Hasil). Unit P does Packing alone: each line is one finished good
 * from its own inputs, partai may mix within a document, bahan penolong is shared over the
 * lines by input quantity, and each finished good is a new No. Stok in Stand By without a Job,
 * linked only to its own inputs.
 */

const today = new Date().toISOString().slice(0, 10);
const date = new Date(`${today}T00:00:00Z`);
let f: ProductionFixture;
let s: Awaited<ReturnType<typeof sourceOf>>;
const ids = {} as Record<string, number>;
const docs: number[] = [];

const working = (unit: number) => availableBuckets({ unitIds: [unit], stage: "Working" });

async function lotAt(qty: number, value: number, partaiId: number | null, opts: { auxiliary?: boolean } = {}) {
  const lot = await prisma.prdTracking.create({
    data: { tracking_no: f.key(`K${Math.random().toString(36).slice(2, 6)}`), tracking_date: date, item_id: f.material, source_no: s.no, created_by: f.actor },
  });
  await prisma.$transaction((t) => enterProduction(t, { lotId: lot.id, itemId: f.material, unitId: ids.p, baseQty: qty, value, date, source: s, actorId: f.actor, auxiliary: opts.auxiliary }));
  // The partai a bucket belongs to is set by the transfer that brought it; here, directly.
  if (partaiId) await prisma.prdBalance.updateMany({ where: { tracking_id: lot.id }, data: { partai_id: partaiId } });
  if (opts.auxiliary) return (await availableBuckets({ unitIds: [ids.p], stage: "Preparation" })).find((b) => b.lotId === lot.id)!;
  await startAll(ids.p, f.actor);
  return (await working(ids.p)).find((b) => b.lotId === lot.id)!;
}

async function create(over: Partial<PackingInput>) {
  const r = await createPacking({ unit_id: ids.p, packing_date: today, note: "", lines: [], aux: [], ...over }, f.actor);
  if (r.ok) docs.push(r.id);
  return r;
}

before(async () => {
  await openFiscalYear();
  f = await makeProductionFixture("PK");
  s = await sourceOf("log_stock_issue", "SI/TEST/PK");
  ids.p = (await prisma.refUnit.create({ data: { unit_code: `test.${f.key("P")}`, unit_label: f.key("P"), unit_name: "Packing", created_by: f.actor, steps: { create: [{ seq: 1, process: "Packing" }] } } })).id;
  ids.line = (await prisma.prdLine.create({ data: { line_code: `test.${f.key("LN")}`, line_label: f.key("LN"), line_name: "Uji", created_by: f.actor } })).id;
  ids.routing = (await prisma.prdRouting.create({ data: { routing_code: `test.${f.key("RT")}`, routing_label: f.key("RT"), routing_name: "P", line_id: ids.line, created_by: f.actor, steps: { create: [{ seq: 1, unit_id: ids.p }] } } })).id;
  ids.version = (await prisma.prdRateVersion.create({ data: { rate_code: `test.${f.key("V")}`, rate_label: f.key("V"), rate_name: "Uji", status: "Inactive", created_by: f.actor } })).id;
  const partai = (tag: string) =>
    prisma.prdPartai.create({ data: { partai_no: f.key(tag), partai_date: date, line_id: ids.line, routing_id: ids.routing, rate_version_id: ids.version, source_doc_type_id: s.docTypeId, source_doc_id: s.docId, source_no: s.no, created_by: f.actor } });
  ids.p1 = (await partai("P1")).id;
  ids.p2 = (await partai("P2")).id;
});

after(async () => {
  await prisma.auditLog.deleteMany({ where: { entity_key: "prd_packing", row_id: { in: docs } } });
  await prisma.prdPacking.deleteMany({ where: { id: { in: docs } } });
  await cleanupProduction([f.material, f.product, f.byproduct]);
  await prisma.prdPartai.deleteMany({ where: { id: { in: [ids.p1, ids.p2] } } });
  await prisma.prdRateVersion.deleteMany({ where: { id: ids.version } });
  await prisma.prdRouting.deleteMany({ where: { id: ids.routing } });
  await prisma.prdLine.deleteMany({ where: { id: ids.line } });
  await prisma.refUnit.deleteMany({ where: { id: ids.p } });
  await f.teardown();
  await cleanupFixtures();
  await cleanupFiscalYear();
  await disconnect();
});

describe("Packing", () => {
  test("two finished goods from different partai in one document; links per line; bahan penolong by quantity", async () => {
    const a = await lotAt(30, 3_000, ids.p1);
    const b = await lotAt(10, 2_000, ids.p2);
    const c = await lotAt(20, 1_000, ids.p2);
    const aux = await lotAt(10, 600, null, { auxiliary: true });
    const r = await create({
      lines: [
        { item_id: f.product, qty: "30", inputs: [{ job_id: null, bucket_id: a.id, qty: "30" }] },
        { item_id: f.product, qty: "30", inputs: [{ job_id: null, bucket_id: b.id, qty: "10" }, { job_id: null, bucket_id: c.id, qty: "20" }] },
      ],
      aux: [{ bucket_id: aux.id, qty: "6" }],
    });
    assert.ok(r.ok, JSON.stringify(r));
    assert.match(r.no, new RegExp(`^PCK_${f.key("P")}_\\d{6}_00001$`));
    const p = await transitionPacking(r.id, "post", f.actor);
    assert.ok(p.ok, JSON.stringify(p));

    const doc = (await getPacking(r.id))!;
    assert.equal(doc.status, "Posted");
    const [one, two] = doc.lines;
    assert.match(one.trackingNo!, /^PCK-\d{6}-\d{3}$/);
    const standBy = await availableBuckets({ unitIds: [ids.p], stage: "StandBy" });
    const made = (no: string | null) => standBy.find((x) => x.lotNo === no)!;
    assert.ok(made(one.trackingNo) && made(two.trackingNo), "each finished good waits in Stand By");
    assert.ok([made(one.trackingNo), made(two.trackingNo)].every((x) => x.jobId === null), "without a No. Job");
    assert.equal(made(one.trackingNo).partaiId, ids.p1, "one partai in: its partai");
    assert.equal(made(two.trackingNo).partaiId, ids.p2, "both inputs of partai 2: partai 2");
    // Aux 6 of value 360 shared 30 : 30 by input qty; no rate for this Unit (inactive version).
    assert.equal(made(one.trackingNo).value, 3_000 + 180);
    assert.equal(made(two.trackingNo).value, 2_000 + 1_000 + 180);
    assert.equal(one.qty, 30, "the qty typed");
    // Linked only to its own line's inputs.
    const links = await prisma.prdTrackingLink.findMany({ where: { source_no: r.no }, select: { from_tracking_id: true, to_tracking: { select: { tracking_no: true } } } });
    assert.equal(links.length, 3);
    assert.deepEqual(links.filter((l) => l.to_tracking.tracking_no === one.trackingNo).map((l) => l.from_tracking_id), [a.lotId]);
    assert.deepEqual(links.filter((l) => l.to_tracking.tracking_no === two.trackingNo).map((l) => l.from_tracking_id).sort(), [b.lotId, c.lotId].sort());
  });

  test("a mixed-partai line has no partai; a loose No. Stok may be shared out over lines, not beyond it", async () => {
    const a = await lotAt(10, 1_000, ids.p1);
    const b = await lotAt(10, 1_000, ids.p2);
    const over = await create({
      lines: [
        { item_id: f.product, qty: "8", inputs: [{ job_id: null, bucket_id: a.id, qty: "8" }] },
        { item_id: f.product, qty: "3", inputs: [{ job_id: null, bucket_id: a.id, qty: "3" }] },
      ],
    });
    assert.ok(!over.ok, "8 + 3 of a No. Stok of 10 is refused");
    const r = await create({
      lines: [
        { item_id: f.product, qty: "15", inputs: [{ job_id: null, bucket_id: a.id, qty: "5" }, { job_id: null, bucket_id: b.id, qty: "10" }] },
        { item_id: f.product, qty: "5", inputs: [{ job_id: null, bucket_id: a.id, qty: "5" }] },
      ],
    });
    assert.ok(r.ok, JSON.stringify(r));
    assert.ok((await transitionPacking(r.id, "post", f.actor)).ok);
    const doc = (await getPacking(r.id))!;
    assert.equal(doc.lines[0].partaiNo, null, "partai mixed: none");
    assert.equal(doc.lines[1].partaiNo, f.key("P1"));
  });

  test("the finished good's qty is typed freely, never checked against its inputs (P377); a line needs inputs", async () => {
    const a = await lotAt(10, 1_000, ids.p1);
    const one = await create({ lines: [{ item_id: f.product, qty: "1", inputs: [{ job_id: null, bucket_id: a.id, qty: "10" }] }] });
    assert.ok(one.ok);
    assert.ok((await transitionPacking(one.id, "post", f.actor)).ok, "10 in, 1 out: one kotak");
    assert.equal((await getPacking(one.id))!.lines[0].qty, 1);
    const empty = await create({ lines: [{ item_id: f.product, qty: "1", inputs: [] }] });
    assert.ok(empty.ok);
    assert.ok(!(await transitionPacking(empty.id, "post", f.actor)).ok, "Posting refuses a line without inputs");
  });
});
