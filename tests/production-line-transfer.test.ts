import test, { after, before, describe } from "node:test";
import assert from "node:assert/strict";

import { advanceToStandBy, availableBuckets, issueJob } from "../src/lib/erp/production-ledger";
import { getLineTransfer, lineTransferOptions, sendLineTransfer, waitingOrders, type LineTransferPart } from "../src/lib/erp/production-line-transfer";
import { closeSpreadOrder, getSpreadPlan, listSpreadPlans } from "../src/lib/erp/production-spread-plan";
import { sendTransfer } from "../src/lib/erp/production-transfer";
import { releaseOrder } from "../scripts/lib/spread-order";
import { CHECKS } from "../scripts/reconcile";
import { cleanupFiscalYear, cleanupFixtures, disconnect, openFiscalYear, prisma } from "./helpers";
import { cleanupProduction, enterProduction, makeProductionFixture, sourceOf, type ProductionFixture } from "./production-helpers";

/**
 * Transfer Line (P433) filling PPIC's orders (P437): Unit A ends a Persiapan Line, Unit B starts the
 * Lanjutan Line and shares A's Workstation, so what is sent lands at once. The BSTB way, with its
 * Terima, is walked in `simulasi-po-sampai-finish-goods`.
 */

const today = new Date().toISOString().slice(0, 10);
const day = (n: number) => new Date(Date.parse(`${today}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const date = new Date(`${today}T00:00:00Z`);
let f: ProductionFixture;
let s: Awaited<ReturnType<typeof sourceOf>>;
const ids = {} as Record<string, number>;

/** Loose goods in Stand By of A, on the Persiapan Line; `itemId` the material unless named. */
async function stand(qty: number, value: number, itemId = f.material) {
  const lot = await prisma.prdTracking.create({ data: { tracking_no: f.key(`S${Math.random().toString(36).slice(2, 6)}`), tracking_date: date, item_id: itemId, source_no: s.no, created_by: f.actor } });
  await prisma.$transaction(async (t) => {
    const e = await enterProduction(t, { lotId: lot.id, itemId, unitId: f.wsA, lineId: ids.start, baseQty: qty, value, date, source: s, actorId: f.actor });
    await advanceToStandBy(t, { bucketId: e.bucketId, baseQty: qty, date, source: s, actorId: f.actor });
  });
  return (await availableBuckets({ unitIds: [f.wsA], stage: "StandBy" })).find((b) => b.lotId === lot.id)!;
}
type Order = Awaited<ReturnType<typeof releaseOrder>>;
/** A released order for boxes of `[item, qty]`. */
const order = (boxes: [number, number][], on = today) => releaseOrder({ fromUnitId: f.wsA, toLineId: f.line, date: on, boxes: boxes.map(([itemId, qty]) => ({ itemId, qty, parts: [] })) }, f.actor);
const send = (o: Order, parts: LineTransferPart[][]) => sendLineTransfer({ spread_order_id: o.orderId, transfer_date: today, note: "", boxes: parts.map((p, i) => ({ box_id: o.boxIds[i], parts: p })) }, f.actor);
const refusal = (r: { ok: boolean; errors?: Record<string, string> }) => (r.ok ? "" : JSON.stringify(r.errors));
const close = async (o: Order) => assert.ok((await closeSpreadOrder(o.orderId, "uji", f.actor)).ok);

before(async () => {
  await openFiscalYear();
  f = await makeProductionFixture("TRL");
  s = await sourceOf("prd_transfer", "TRL/TEST");
  const a = f.actor;
  ids.ws = (await prisma.refWorkstation.create({ data: { workstation_code: `test.${f.key("W")}`, workstation_label: f.key("W"), workstation_name: "Satu", created_by: a } })).id;
  await prisma.refUnit.updateMany({ where: { id: { in: [f.wsA, f.wsB] } }, data: { workstation_id: ids.ws } });
  ids.start = (await prisma.prdLine.create({ data: { line_code: `test.${f.key("LS")}`, line_label: f.key("LS"), line_name: "Persiapan Uji", line_type: "Start", created_by: a } })).id;
  ids.startRouting = (await prisma.prdRouting.create({ data: { routing_code: `test.${f.key("RS")}`, routing_label: f.key("RS"), routing_name: "Persiapan", line_id: ids.start, created_by: a, steps: { create: [{ seq: 1, unit_id: f.wsA }] } } })).id;
  await prisma.prdRoutingStep.create({ data: { routing_id: f.lineRouting, seq: 1, unit_id: f.wsB } });
});

after(async () => {
  await cleanupProduction([f.material, f.product, f.byproduct]);
  await prisma.prdRouting.deleteMany({ where: { id: { in: [ids.startRouting] } } });
  await prisma.prdLine.deleteMany({ where: { id: { in: [ids.start] } } });
  await f.teardown();
  await prisma.refWorkstation.deleteMany({ where: { id: { in: [ids.ws] } } });
  await cleanupFixtures();
  await cleanupFiscalYear();
  await disconnect();
});

describe("Transfer Line", () => {
  test("an order's three boxes become three No. Stok with three No. Job in one partai, from any No. Stok of the item", async () => {
    const a = await stand(100, 10_000);
    const b = await stand(50, 8_000);
    const c = await stand(30, 3_000, f.product);
    const o = await order([[f.material, 90], [f.product, 10], [f.product, 20]]);
    const form = (await lineTransferOptions(o.orderId))!;
    assert.deepEqual([form.order.short, form.order.atOnce, form.order.boxes.map((x) => x.qty)], [[], true, [90, 10, 20]]);
    const r = await send(o, [[{ bucket_id: a.id, qty: 40 }, { bucket_id: b.id, qty: 50 }], [{ bucket_id: c.id, qty: 10 }], [{ bucket_id: c.id, qty: 20 }]]);
    assert.ok(r.ok, JSON.stringify(r));
    assert.match(r.no, new RegExp(`^TRL_${f.key("WSA")}_\\d{6}_00001$`));
    assert.equal(r.status, "Received", "one Workstation: it lands at once");
    const doc = (await getLineTransfer(r.id))!;
    assert.match(doc.partaiNo, new RegExp(`^P_${f.key("WSA")}_\\d{6}_00001$`));
    assert.equal(doc.order?.planId, o.planId);
    const got = await availableBuckets({ unitIds: [f.wsB], stage: "Preparation" });
    assert.deepEqual(got.map((x) => [x.itemId, x.qty, x.value, x.lineId, x.partaiNo]).sort((x, y) => Number(y[1]) - Number(x[1])), [
      [f.material, 90, 12_000, f.line, doc.partaiNo],
      [f.product, 20, 2_000, f.line, doc.partaiNo],
      [f.product, 10, 1_000, f.line, doc.partaiNo],
    ]);
    assert.equal(new Set(got.map((x) => x.jobId)).size, 3, "one No. Job per box, one item's boxes too");
    assert.ok(got.every((x) => x.jobId && x.lotNo.startsWith(`S_${f.key("WSA")}_`)));
    const rest = (await availableBuckets({ unitIds: [f.wsA], stage: "StandBy" })).find((x) => x.lotId === a.lotId)!;
    assert.deepEqual([rest.qty, rest.value], [60, 6_000], "the rest stays");
    const from = await prisma.prdTrackingLink.findMany({ where: { source_no: r.no, to_tracking: { item_id: f.material } }, select: { from_tracking_id: true } });
    assert.deepEqual(from.map((x) => x.from_tracking_id).sort(), [a.lotId, b.lotId].sort(), "traced to every No. Stok it took");
    assert.equal(await prisma.accJournal.count({ where: { description: { startsWith: r.no } } }), 0, "no journal: the value stays in WIP");

    // Sent, the order waits no more: not sent twice, not closed, and the Planning names what carried it out.
    assert.match(refusal(await send(o, [[], [], []])), /sudah dikirim/);
    assert.match(refusal(await closeSpreadOrder(o.orderId, "terlambat", f.actor)), /sudah dikirim/);
    assert.equal(await lineTransferOptions(o.orderId), null);
    assert.deepEqual((await getSpreadPlan(o.planId))!.orders.map((x) => [x.sent?.no, x.sent?.status, x.short]), [[r.no, "Received", []]]);
    assert.equal((await listSpreadPlans([f.wsA])).find((p) => p.id === o.planId)!.open, 0);
    assert.deepEqual((await getSpreadPlan(o.planId))!.orders[0].sent!.boxes.map((b) => [b.itemId, b.qty]).sort((x, y) => y[1] - x[1]), [[f.material, 90], [f.product, 20], [f.product, 10]], "Pemenuhan reads what the Transfer Line holds");
    // 60 of the material is left; the next test counts from there.
    ids.left = rest.id;
  });

  test("a box is met exactly by its own item, every box at once, and nothing moves when one is not", async () => {
    const c = await stand(10, 1_000, f.product);
    const o = await order([[f.material, 10], [f.material, 5]]);
    const full = { bucket_id: ids.left, qty: 10 };
    assert.match(refusal(await send(o, [[full], []])), /Kotak 2 kurang 5/);
    assert.match(refusal(await send(o, [[full], [{ bucket_id: ids.left, qty: 4.9999 }]])), /kurang 0,0001/);
    assert.match(refusal(await send(o, [[full], [{ bucket_id: ids.left, qty: 6 }]])), /Kotak 2 lebih 1/);
    assert.match(refusal(await send(o, [[full], [{ bucket_id: c.id, qty: 5 }]])), /Kotak ini/);
    assert.match(refusal(await send(o, [[full], [{ bucket_id: ids.left, qty: 51 }]])), /melebihi saldo/);
    assert.match(refusal(await send(o, [[full], [{ bucket_id: ids.left, qty: 1.00001 }]])), /4 angka desimal/);
    assert.match(refusal(await send(o, [[full], [{ bucket_id: ids.left, qty: 2 }, { bucket_id: ids.left, qty: 3 }]])), /lebih dari sekali/);
    const foreign = await sendLineTransfer({ spread_order_id: o.orderId, transfer_date: today, note: "", boxes: [{ box_id: -1, parts: [full] }] }, f.actor);
    assert.match(refusal(foreign), /bukan milik perintah/);
    assert.equal(await prisma.prdLineTransfer.count({ where: { spread_order_id: o.orderId } }), 0);
    await close(o);
    assert.match(refusal(await send(o, [[full], [{ bucket_id: ids.left, qty: 5 }]])), /sudah ditutup/);
    assert.match(refusal(await sendLineTransfer({ spread_order_id: 0, transfer_date: today, note: "", boxes: [] }, f.actor)), /perintah PPIC/);
  });

  test("an order goes before its day, but only with what the earlier orders leave", async () => {
    const early = await order([[f.material, 50]], day(1));
    const late = await order([[f.material, 20]], day(3));
    const fit = await order([[f.material, 10]], day(4));
    assert.deepEqual((await waitingOrders([f.wsA])).map((o) => [o.date, o.short.map((x) => x.qty)]), [[day(1), []], [day(3), [10]], [day(4), [10]]]);
    assert.match(refusal(await send(late, [[{ bucket_id: ids.left, qty: 20 }]])), /Stok belum cukup.*kurang 10/);
    await close(late);
    const r = await send(fit, [[{ bucket_id: ids.left, qty: 10 }]]);
    assert.ok(r.ok, "50 stay for the earlier one: " + refusal(r));
    await close(early);
  });

  test("two Kirim of one order at once send it once", async () => {
    const o = await order([[f.material, 5]]);
    const both = await Promise.all([send(o, [[{ bucket_id: ids.left, qty: 5 }]]), send(o, [[{ bucket_id: ids.left, qty: 5 }]])]);
    assert.equal(both.filter((r) => r.ok).length, 1, JSON.stringify(both));
    assert.equal(await prisma.prdLineTransfer.count({ where: { spread_order_id: o.orderId } }), 1);
  });

  test("goods still in a Job do not go and do not count as stock; a Push does not leave a Persiapan line", async () => {
    const a = await stand(7, 700);
    const push = await sendTransfer({ from_unit_id: f.wsA, to_unit_id: f.wsB, transfer_date: today, note: "", lines: [{ bucket_id: a.id, qty: 7 }] }, f.actor);
    assert.ok(!push.ok, "its goods leave by Transfer Line only");
    const job = await prisma.$transaction((t) => issueJob(t, { unitId: f.wsA, lotId: a.lotId, date, source: s, actorId: f.actor }));
    await prisma.prdBalance.update({ where: { id: a.id }, data: { job_id: job.id } });
    const o = await order([[f.material, 7]]);
    assert.match(refusal(await send(o, [[{ bucket_id: a.id, qty: 7 }]])), /selesaikan Mixing/);
    await close(o);
    assert.match(refusal(await send(await order([[f.material, 50]]), [[]])), /kurang 5 /, "45 loose; the 7 in a Job are not counted");
  });

  test("db:reconcile's checks on the orders agree, and catch a tampered row", async () => {
    const [fills, orders] = CHECKS.filter((c) => /\(P437\)/.test(c.name));
    const sent = await prisma.prdLineTransfer.findFirstOrThrow({ where: { from_unit_id: f.wsA }, orderBy: { id: "desc" }, include: { lines: true } });
    const last = await prisma.prdSpreadOrder.findUniqueOrThrow({ where: { id: sent.spread_order_id! } });
    const tampers: [typeof fills, string][] = [
      [fills, `UPDATE prd_spread_box SET base_qty = base_qty + 1 WHERE spread_order_id = ${last.id}`],
      [fills, `INSERT INTO prd_spread_box (spread_order_id, box_no, item_id, base_qty) VALUES (${last.id}, 99, ${f.material}, 1)`],
      [fills, `UPDATE prd_line_transfer_line SET spread_box_id = NULL WHERE id = ${sent.lines[0].id}`],
      [fills, `UPDATE prd_spread_order SET closed_at = now(), closed_by = 1, status_reason = 'x' WHERE id = ${last.id}`],
      [fills, `UPDATE prd_spread_order SET to_line_id = ${ids.start} WHERE id = ${last.id}`],
      [fills, `UPDATE prd_line_transfer SET spread_order_id = NULL WHERE id = ${sent.id}`],
      [orders, `UPDATE prd_spread_order SET order_date = order_date - 60 WHERE id = ${last.id}`],
      [orders, `UPDATE prd_spread_order SET to_line_id = ${ids.start} WHERE id = ${last.id}`],
    ];
    for (const c of [fills, orders]) assert.deepEqual(await prisma.$queryRawUnsafe(c.sql), [], c.name);
    for (const [check, sql] of tampers)
      await assert.rejects(
        prisma.$transaction(async (tx) => {
          await tx.$executeRawUnsafe(sql);
          assert.ok(((await tx.$queryRawUnsafe(check.sql)) as unknown[]).length, `${check.name} misses: ${sql}`);
          throw new Error("rollback");
        }),
        /rollback/
      );
  });
});
