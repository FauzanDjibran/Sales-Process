import test, { after, before, describe } from "node:test";
import assert from "node:assert/strict";

import { dailySeries, nextDailyNumber } from "../src/lib/erp/document-number";
import { checkRoutingCollections } from "../src/lib/erp/production-master";
import { STEPS_KEY } from "../src/lib/erp/production-master-shape";
import { advanceToStandBy, availableBuckets, formPartai, issueJob, chargeUnit, oneLine, stampReceived, transferBucket } from "../src/lib/erp/production-ledger";
import { postToErp } from "../src/lib/erp/production-doc";
import { cleanupFixtures, disconnect, prisma } from "./helpers";
import { cleanupProduction, freeRateDay, lotNoOf, makeProductionFixture, sourceOf, type ProductionFixture, enterProduction } from "./production-helpers";

/**
 * The identities of production (P227): a bucket is No. Stok · Unit · stage ·
 * Partai · Job, a partai keeps the routing and Standard Cost it started on, a
 * No. Job is one pickup, and standard cost is grams × rate.
 */

let f: ProductionFixture;
let s: Awaited<ReturnType<typeof sourceOf>>;
const date = new Date("2026-05-19T00:00:00Z");
const nextDay = new Date("2026-05-20T00:00:00Z");
const restore: (() => Promise<void>)[] = [];
const ids = {} as Record<string, number>;
let activeBefore: number[] = [];
let ownSegment = false;
const tx = <T,>(fn: Parameters<typeof prisma.$transaction>[0] extends never ? never : (t: Parameters<Parameters<typeof prisma.$transaction>[0]>[0]) => Promise<T>) =>
  prisma.$transaction(fn as never) as Promise<T>;

before(async () => {
  f = await makeProductionFixture("IDN");
  s = await sourceOf("log_stock_issue", "SI/TEST/IDN");
  const a = f.actor;
  activeBefore = (await prisma.prdRateVersion.findMany({ where: { status: "Active" }, select: { id: true } })).map((v) => v.id);
  await prisma.prdRateVersion.updateMany({ where: { status: "Active" }, data: { status: "Inactive" } });
  restore.push(await freeRateDay(date), await freeRateDay(nextDay));
  const version = async (tag: string, rate: number, status: "Active" | "Inactive", from: Date) =>
    (
      await prisma.prdRateVersion.create({
        data: { rate_code: `test.${f.key(tag)}`, rate_label: f.key(tag), rate_name: tag, status, effective_from: from, created_by: a, lines: { create: [{ unit_id: f.wsA, rate }] } },
      })
    ).id;
  ids.v1 = await version("V1", 182.8637, "Active", date);
  ids.line = (await prisma.prdLine.create({ data: { line_code: `test.${f.key("LN")}`, line_label: f.key("LN"), line_name: "Uji", created_by: a } })).id;
  ids.other = (await prisma.prdLine.create({ data: { line_code: `test.${f.key("LO")}`, line_label: f.key("LO"), line_name: "Lain", created_by: a } })).id;
  ids.routing = (
    await prisma.prdRouting.create({
      data: {
        routing_code: `test.${f.key("RT")}`,
        routing_label: f.key("RT"),
        routing_name: "Uji",
        line_id: ids.line,
        created_by: a,
        steps: { create: [{ seq: 1, unit_id: f.wsA }] },
      },
    })
  ).id;
  const segment = await prisma.prdRouting.findFirst({ where: { line_id: null } });
  ownSegment = !segment;
  ids.segment = segment?.id ?? (await prisma.prdRouting.create({ data: { routing_code: `test.${f.key("SG")}`, routing_label: f.key("SG"), routing_name: "Segmen", created_by: a } })).id;
  await tx((t) => enterProduction(t, { lotId: f.lot, itemId: f.material, unitId: f.wsA, baseQty: 100, value: 100_000, date, source: s, actorId: a }));
});

after(async () => {
  await cleanupProduction([f.material, f.product, f.byproduct]);
  await prisma.prdPartai.deleteMany({ where: { line_id: ids.line } });
  await prisma.prdRoutingStep.deleteMany({ where: { routing_id: ids.routing } });
  await prisma.prdRouting.deleteMany({ where: { id: { in: ownSegment ? [ids.routing, ids.segment] : [ids.routing] } } });
  await prisma.prdLine.deleteMany({ where: { id: { in: [ids.line, ids.other] } } });
  await prisma.prdRateVersionLine.deleteMany({ where: { rate_version_id: { in: [ids.v1, ids.v2] } } });
  await prisma.prdRateVersion.deleteMany({ where: { id: { in: [ids.v1, ids.v2] } } });
  await prisma.prdRateVersion.updateMany({ where: { id: { in: activeBefore } }, data: { status: "Active" } });
  for (const r of restore) await r();
  await f.teardown();
  await cleanupFixtures();
  await disconnect();
});

describe("numbers per day (W11)", () => {
  test("the series names the prefix and the day; the next number follows the highest", () => {
    assert.equal(dailySeries("P", "2026-05-19"), "P_190526_");
    assert.equal(nextDailyNumber("P_190526_", null), "P_190526_00001");
    assert.equal(nextDailyNumber("P_190526_", "P_190526_00041"), "P_190526_00042");
  });
});

describe("the bucket and its stages (W29)", () => {
  test("goods enter Persiapan, advance to Stand By, and arrive in the next Unit's Persiapan", async () => {
    const first = (await availableBuckets({ unitIds: [f.wsA] }))[0];
    assert.equal(first.stage, "Preparation");
    const ready = await tx((t) => advanceToStandBy(t, { bucketId: first.id, baseQty: 40, date, source: s, actorId: f.actor }));
    assert.equal(ready.value, 40_000);
    const after = await availableBuckets({ unitIds: [f.wsA] });
    assert.deepEqual(after.map((b) => [b.stage, b.qty]).sort(), [["Preparation", 60], ["StandBy", 40]]);
    await assert.rejects(tx((t) => advanceToStandBy(t, { bucketId: ready.toBucketId, baseQty: 1, date, source: s, actorId: f.actor })), /sudah di Stand By/);
    const sent = await tx((t) => transferBucket(t, { bucketId: ready.toBucketId, toUnitId: f.wsB, baseQty: 10, date, source: s, actorId: f.actor }));
    assert.equal((await prisma.prdBalance.findUniqueOrThrow({ where: { id: sent.toBucketId } })).stage, "Preparation");
  });

  test("the same No. Stok in one Unit under two Jobs is two buckets (W31)", async () => {
    const standBy = (await availableBuckets({ unitIds: [f.wsA] })).find((b) => b.stage === "StandBy")!;
    for (const qty of [7, 3]) {
      const job = await tx((t) => issueJob(t, { unitId: f.wsA, lotId: f.lot, date, source: s, actorId: f.actor }));
      assert.match(job.no, /_190526_\d{5}$/);
      await tx((t) => transferBucket(t, { bucketId: standBy.id, toUnitId: f.wsB, baseQty: qty, jobId: job.id, date, source: s, actorId: f.actor }));
    }
    const atB = (await availableBuckets({ unitIds: [f.wsB] })).filter((b) => b.jobId);
    assert.deepEqual(atB.map((b) => b.qty).sort((a, b) => b - a), [7, 3]);
    assert.notEqual(atB[0].jobNo, atB[1].jobNo);
  });
});

describe("a partai keeps what it started on", () => {
  test("it follows a routing of its own line, the one its goods locked, even once that routing is closed", async () => {
    await assert.rejects(tx((t) => formPartai(t, { lineId: ids.other, routingId: ids.routing, date, source: s, actorId: f.actor })), /bukan milik line/);
    await prisma.prdRouting.update({ where: { id: ids.routing }, data: { status: "Inactive" } });
    try {
      const partai = await tx((t) => formPartai(t, { lineId: ids.line, routingId: ids.routing, date, source: s, actorId: f.actor }));
      assert.match(partai.no, /^P_190526_\d{5}$/);
      const row = await prisma.prdPartai.findUniqueOrThrow({ where: { id: partai.id } });
      assert.deepEqual([row.line_id, row.routing_id], [ids.line, ids.routing]);
      ids.partai = partai.id;
    } finally {
      await prisma.prdRouting.update({ where: { id: ids.routing }, data: { status: "Active" } });
    }
  });

  test("a routing goods follow keeps its steps; another routing for the line is open", async () => {
    const steps = [{ unit_id: f.wsB, is_checkpoint: false, is_skippable: false }];
    const changed = await checkRoutingCollections({ line_id: ids.line, [STEPS_KEY]: JSON.stringify(steps) }, ids.routing);
    assert.match(changed.errors[STEPS_KEY] ?? "", /sudah dipakai/);
    const same = await checkRoutingCollections({ line_id: ids.line, [STEPS_KEY]: JSON.stringify([{ ...steps[0], unit_id: f.wsA }]) }, ids.routing);
    assert.equal(same.errors[STEPS_KEY], undefined, "saving it unchanged is fine");
  });
});

describe("the Line a No. Stok carries, and standard cost", () => {
  test("a No. Stok coming in takes its Line and the active routings; held in production, it may not come in for another Line", async () => {
    const segment = await prisma.prdRouting.findFirstOrThrow({ where: { line_id: null, status: "Active" } });
    await prisma.prdTrackingInfo.deleteMany({ where: { tracking_id: f.lot } }); // entered by the test helper under its own Line
    const first = await tx((t) => stampReceived(t, { lotId: f.lot, lineId: ids.line, date, actorId: f.actor }));
    assert.deepEqual(first, { lineId: ids.line, routingId: segment.id, lineRoutingId: ids.routing });
    const again = await tx((t) => stampReceived(t, { lotId: f.lot, lineId: ids.line, date, actorId: f.actor }));
    assert.deepEqual(again, first, "the same Line keeps its stamp");
    await assert.rejects(tx((t) => stampReceived(t, { lotId: f.lot, lineId: ids.other, date, actorId: f.actor })), /masih ada di produksi/);
  });

  test("goods of two Lines never mix (Line-Rate-Plan §3.1)", async () => {
    const lot2 = await prisma.prdTracking.create({ data: { tracking_no: f.key("L2"), tracking_date: date, item_id: f.material, source_no: s.no, created_by: f.actor } });
    try {
      await f.stamp([lot2.id], { lineId: ids.line, routingId: ids.segment, lineRoutingId: ids.routing });
      assert.equal((await oneLine(prisma, [f.lot, lot2.id])).lineId, ids.line);
      await f.stamp([lot2.id], { lineId: ids.other, routingId: ids.segment, lineRoutingId: ids.routing });
      await assert.rejects(oneLine(prisma, [f.lot, lot2.id]), /beda Line/);
    } finally {
      await prisma.prdTrackingInfo.deleteMany({ where: { tracking_id: lot2.id } });
      await prisma.prdTracking.delete({ where: { id: lot2.id } });
    }
  });

  test("a Unit's rate is the version in force on the posting's date (Line-Rate-Plan §3.3)", async () => {
    const stepA = (await prisma.refUnitStep.findFirstOrThrow({ where: { unit_id: f.wsA } })).id;
    ids.v2 = (
      await prisma.prdRateVersion.create({
        data: { rate_code: `test.${f.key("V2")}`, rate_label: f.key("V2"), rate_name: "V2", status: "Inactive", effective_from: nextDay, created_by: f.actor, lines: { create: [{ unit_id: f.wsA, rate: 200 }] } },
      })
    ).id;
    const before = await tx((t) => chargeUnit(t, { unitId: f.wsA, stepId: stepA, lotId: f.lot, qty: 10, date }));
    const after = await tx((t) => chargeUnit(t, { unitId: f.wsA, stepId: stepA, lotId: f.lot, qty: 10, date: nextDay }));
    assert.deepEqual([before.rate, before.charge?.rateVersionId], [182.8637, ids.v1], "the day before the new version: the old one");
    assert.deepEqual([after.rate, after.charge?.rateVersionId], [200, ids.v2], "from its first day: the new one");
  });

  test("qty × the locked version's rate, rounded once; a Unit left out costs 0 (V1, W17)", async () => {
    const stepA = (await prisma.refUnitStep.findFirstOrThrow({ where: { unit_id: f.wsA } })).id;
    const stepB = (await prisma.refUnitStep.findFirstOrThrow({ where: { unit_id: f.wsB } })).id;
    const paid = await tx((t) => chargeUnit(t, { unitId: f.wsA, stepId: stepA, lotId: f.lot, partaiId: ids.partai, qty: 41_865, date }));
    assert.deepEqual([paid.amount, paid.rate], [7_655_589, 182.8637]);
    assert.equal(await prisma.connectPrdPostingCost.count({ where: { tracking_no: await lotNoOf(f.lot) } }), 0, "production charges; the ERP records (P318)");
    await tx((t) => postToErp(t, { source: s, docTable: "log_stock_issue", date, description: "uji", moves: [], costs: [{ ...paid.charge!, amount: 0 }], actorId: f.actor }));
    const row = await prisma.connectPrdPostingCost.findFirstOrThrow({ where: { tracking_no: await lotNoOf(f.lot), unit_id: f.wsA } });
    assert.equal(row.line_id, ids.line);
    assert.match(row.partai_no ?? "", /^P_/, "by its printed number, not an id of the other side");
    const free = await tx((t) => chargeUnit(t, { unitId: f.wsB, stepId: stepB, lotId: f.lot, qty: 100, date }));
    assert.deepEqual([free.amount, free.rate], [0, 0]);
  });

  test("only the Unit's first step charges its rate; a later step is a transformation (P370)", async () => {
    const first = (await prisma.refUnitStep.findFirstOrThrow({ where: { unit_id: f.wsA } })).id;
    const extra = await prisma.refUnitStep.create({ data: { unit_id: f.wsA, seq: 99, process: "Work" } });
    try {
      const before = await prisma.connectPrdPostingCost.count({ where: { tracking_no: await lotNoOf(f.lot) } });
      const later = await tx((t) => chargeUnit(t, { unitId: f.wsA, stepId: extra.id, lotId: f.lot, qty: 100, date }));
      assert.deepEqual(later, { amount: 0, rate: 0, charge: null });
      assert.equal(await prisma.connectPrdPostingCost.count({ where: { tracking_no: await lotNoOf(f.lot) } }), before, "no entry for a later step");
      const firstCharge = await tx((t) => chargeUnit(t, { unitId: f.wsA, stepId: first, lotId: f.lot, qty: 100, date }));
      assert.equal(firstCharge.rate, 182.8637, "the first step charges the Unit's one rate");
    } finally {
      await prisma.refUnitStep.delete({ where: { id: extra.id } });
    }
  });
});
