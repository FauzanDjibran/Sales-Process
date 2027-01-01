import test, { after, before, describe } from "node:test";
import assert from "node:assert/strict";

import { advanceToStandBy } from "../src/lib/erp/production-ledger";
import { addSpreadOrders, cancelSpreadPlan, closeSpreadOrder, createSpreadPlan, getSpreadPlan, releaseSpreadPlan, saveSpreadAnalysis, spreadPlanOptions, updateSpreadPlan, type SpreadOrderInput } from "../src/lib/erp/production-spread-plan";
import { achieved, daysOf, isLate, shortages } from "../src/lib/erp/production-spread-plan-shape";
import { cleanupFiscalYear, cleanupFixtures, disconnect, openFiscalYear, prisma } from "./helpers";
import { cleanupProduction, enterProduction, makeProductionFixture, sourceOf, type ProductionFixture } from "./production-helpers";

/** Planning Penyebaran (P437), step 1: made, released, closed, and its stock read in date order. */

const today = new Date().toISOString().slice(0, 10);
const day = (n: number) => new Date(Date.parse(`${today}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
let f: ProductionFixture;
const ids = {} as Record<string, number>;
const plans: number[] = [];

const order = (n: number, ...qty: number[]): SpreadOrderInput => ({ order_date: day(n), to_line_id: f.line, boxes: qty.map((q) => ({ item_id: f.material, qty: q })) });
const input = (...orders: SpreadOrderInput[]) => ({ from_unit_id: f.wsA, date_from: day(1), date_to: day(7), note: "", orders });
async function make(...orders: SpreadOrderInput[]) {
  const r = await createSpreadPlan(input(...orders), f.actor);
  assert.ok(r.ok, JSON.stringify(r));
  plans.push(r.id);
  return r;
}
const refusal = (r: { ok: boolean; errors?: Record<string, string> }) => (r.ok ? "" : JSON.stringify(r.errors));

before(async () => {
  await openFiscalYear();
  f = await makeProductionFixture("PPY");
  const a = f.actor;
  ids.start = (await prisma.prdLine.create({ data: { line_code: `test.${f.key("LS")}`, line_label: f.key("LS"), line_name: "Persiapan Uji", line_type: "Start", created_by: a } })).id;
  ids.startRouting = (await prisma.prdRouting.create({ data: { routing_code: `test.${f.key("RS")}`, routing_label: f.key("RS"), routing_name: "Persiapan", line_id: ids.start, created_by: a, steps: { create: [{ seq: 1, unit_id: f.wsA }] } } })).id;
  await prisma.prdRoutingStep.create({ data: { routing_id: f.lineRouting, seq: 1, unit_id: f.wsB } });
  // 1.500 of the material waits in Stand By of A.
  const date = new Date(`${today}T00:00:00Z`);
  const s = await sourceOf("prd_transfer", "PPY/TEST");
  const lot = await prisma.prdTracking.create({ data: { tracking_no: f.key("S1"), tracking_date: date, item_id: f.material, source_no: s.no, created_by: a } });
  await prisma.$transaction(async (t) => {
    const e = await enterProduction(t, { lotId: lot.id, itemId: f.material, unitId: f.wsA, lineId: ids.start, baseQty: 1500, value: 15_000, date, source: s, actorId: a });
    await advanceToStandBy(t, { bucketId: e.bucketId, baseQty: 1500, date, source: s, actorId: a });
  });
});

after(async () => {
  await prisma.auditLog.deleteMany({ where: { entity_key: "prd_spread_plan", row_id: { in: plans } } });
  await prisma.prdSpreadPlan.deleteMany({ where: { id: { in: plans } } });
  await cleanupProduction([f.material, f.product, f.byproduct]);
  await prisma.prdRouting.deleteMany({ where: { id: { in: [ids.startRouting] } } });
  await prisma.prdLine.deleteMany({ where: { id: { in: [ids.start] } } });
  await f.teardown();
  await cleanupFixtures();
  await cleanupFiscalYear();
  await disconnect();
});

describe("Planning Penyebaran", () => {
  test("the arithmetic: an order counts only what the earlier ones leave; a period is 1 to 31 days", () => {
    const got = shortages(new Map([[1, 1500]]), [
      { id: 1, boxes: [{ itemId: 1, qty: 500 }, { itemId: 1, qty: 800 }] },
      { id: 2, boxes: [{ itemId: 1, qty: 700 }] },
      { id: 3, boxes: [{ itemId: 1, qty: 0.1 }, { itemId: 2, qty: 5 }] },
    ]);
    assert.deepEqual([...got.values()], [[], [{ itemId: 1, qty: 500 }], [{ itemId: 1, qty: 0.1 }, { itemId: 2, qty: 5 }]]);
    assert.equal(daysOf("2027-01-04", "2027-01-10").length, 7);
    assert.deepEqual([daysOf("2027-01-10", "2027-01-04"), daysOf("2027-01-01", "2027-03-01")], [[], []]);
    assert.deepEqual([achieved(2000, 1300), achieved(3, 3), achieved(10_000, 9_999.9), achieved(5, 0), achieved(0, 0)], [65, 100, 99.9, 0, 0], "100 only when all of it was sent");
    const late = (sent: string | null, closedReason: string | null = null) => isLate({ date: "2027-01-04", sent: sent ? { date: sent } : null, closedReason }, "2027-01-05");
    assert.deepEqual([late("2027-01-04"), late("2027-01-05"), late(null), late(null, "salah")], [false, true, true, false]);
  });

  test("a day may stay empty, a day may hold two orders, and boxes of one item stay apart", async () => {
    const r = await make(order(3, 700), order(1, 500, 500, 300), order(1, 10));
    assert.match(r.no, new RegExp(`^PPY_${f.key("WSA")}_\\d{6}_00001$`));
    const p = (await getSpreadPlan(r.id))!;
    assert.deepEqual(p.orders.map((o) => [o.date, o.boxes.map((b) => b.qty)]), [[day(1), [500, 500, 300]], [day(1), [10]], [day(3), [700]]]);
    const u = await updateSpreadPlan(r.id, input(order(2, 40)), f.actor);
    assert.ok(u.ok && u.no === r.no);
    assert.deepEqual((await getSpreadPlan(r.id))!.orders.map((o) => o.date), [day(2)]);
    assert.match(refusal(await cancelSpreadPlan(r.id, " ", f.actor)), /Alasan/);
    assert.ok((await cancelSpreadPlan(r.id, "salah", f.actor)).ok);
    assert.match(refusal(await releaseSpreadPlan(r.id, f.actor)), /Muat ulang/);
  });

  test("it refuses a day outside the period, a Persiapan line, an empty order, BJL and a bad quantity", async () => {
    const bad = async (o: Partial<SpreadOrderInput>) => refusal(await createSpreadPlan(input({ ...order(1, 5), ...o }), f.actor));
    assert.match(await bad({ order_date: day(8) }), /luar periode/);
    assert.match(await bad({ to_line_id: ids.start }), /line tujuan/);
    assert.match(await bad({ boxes: [] }), /Isi kotaknya/);
    assert.match(await bad({ boxes: [{ item_id: f.material, qty: 0 }] }), /lebih dari 0/);
    assert.match(await bad({ boxes: [{ item_id: f.material, qty: 1.00001 }] }), /4 angka/);
    await prisma.mItem.update({ where: { id: f.byproduct }, data: { is_bjl: true } });
    assert.match(await bad({ boxes: [{ item_id: f.byproduct, qty: 1 }] }), /BJL/);
    assert.match(refusal(await createSpreadPlan(input(), f.actor)), /minimal satu/);
    assert.match(refusal(await createSpreadPlan({ ...input(order(1, 5)), from_unit_id: f.wsB }, f.actor)), /unit terakhir/);
  });

  test("released, it is locked; stock is read in date order over every Planning; an order closes alone and another is added", async () => {
    const one = await make(order(1, 500, 500, 300), order(3, 700));
    assert.ok((await releaseSpreadPlan(one.id, f.actor)).ok);
    assert.match(refusal(await updateSpreadPlan(one.id, input(order(1, 1)), f.actor)), /Muat ulang/);
    assert.match(refusal(await cancelSpreadPlan(one.id, "x", f.actor)), /Muat ulang/);
    const lacks = async (id: number) => (await getSpreadPlan(id))!.orders.map((o) => o.short.map((s) => s.qty));
    assert.deepEqual(await lacks(one.id), [[], [500]]);

    const two = await make(order(2, 150));
    assert.ok((await releaseSpreadPlan(two.id, f.actor)).ok, "stock is no condition of Rilis");
    assert.deepEqual([await lacks(two.id), await lacks(one.id)], [[[]], [[], [650]]], "the day between takes its share first");
    const supply = (await spreadPlanOptions((await getSpreadPlan(one.id))!)).supply.find((s) => s.unitId === f.wsA)!;
    assert.deepEqual([supply.stock.map((s) => s.qty), supply.ordered.map((s) => s.qty)], [[1500], [150]]);

    const first = (await getSpreadPlan(one.id))!.orders[0];
    assert.match(refusal(await closeSpreadOrder(first.id, "", f.actor)), /Alasan/);
    assert.ok((await closeSpreadOrder(first.id, "salah barang", f.actor)).ok);
    assert.match(refusal(await closeSpreadOrder(first.id, "lagi", f.actor)), /sudah ditutup/);
    assert.deepEqual(await lacks(one.id), [[], []], "a closed order gives its share back");
    assert.match(refusal(await addSpreadOrders(one.id, [order(9, 5)], f.actor)), /luar periode/);
    assert.ok((await addSpreadOrders(one.id, [order(1, 900)], f.actor)).ok);
    const p = (await getSpreadPlan(one.id))!;
    assert.deepEqual(p.orders.map((o) => [o.date, o.boxes[0].qty, o.closedReason, o.short.map((s) => s.qty)]), [
      [day(1), 500, "salah barang", []],
      [day(1), 900, null, []],
      [day(3), 700, null, [250]],
    ]);
    const draft = await make(order(1, 5));
    const words = async (id: number) => (await getSpreadPlan(id))!.orders.map((o) => [o.analysis, o.solution]);
    assert.ok((await saveSpreadAnalysis(first.id, " barang salah ", "ganti perintah", f.actor)).ok, "a closed order too");
    assert.ok((await saveSpreadAnalysis(first.id, "barang salah", "", f.actor)).ok);
    assert.deepEqual((await words(one.id))[0], ["barang salah", ""]);
    assert.match(refusal(await saveSpreadAnalysis((await getSpreadPlan(draft.id))!.orders[0].id, "x", "", f.actor)), /Muat ulang/);
    assert.match(refusal(await addSpreadOrders(draft.id, [order(1, 5)], f.actor)), /Muat ulang/);
  });
});
