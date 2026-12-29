import test, { after, before, describe } from "node:test";
import assert from "node:assert/strict";

import { advanceToStandBy, availableBuckets, issueJob } from "../src/lib/erp/production-ledger";
import { getLineTransfer, lineTransferOptions, sendLineTransfer } from "../src/lib/erp/production-line-transfer";
import { sendTransfer } from "../src/lib/erp/production-transfer";
import { cleanupFiscalYear, cleanupFixtures, disconnect, openFiscalYear, prisma } from "./helpers";
import { cleanupProduction, enterProduction, makeProductionFixture, sourceOf, type ProductionFixture } from "./production-helpers";

/**
 * Transfer Line (P433): Unit A ends a Persiapan Line, Unit B starts the Lanjutan Line and shares
 * A's Workstation, so what is sent lands at once. The BSTB way, with its Terima, is walked in
 * `simulasi-po-sampai-finish-goods`.
 */

const today = new Date().toISOString().slice(0, 10);
const date = new Date(`${today}T00:00:00Z`);
let f: ProductionFixture;
let s: Awaited<ReturnType<typeof sourceOf>>;
const ids = {} as Record<string, number>;

/** Loose goods in Stand By of A, on the Persiapan Line; `itemId` the material unless named. */
async function stand(qty: number, value: number, itemId = f.material, unitId = f.wsA) {
  const lot = await prisma.prdTracking.create({ data: { tracking_no: f.key(`S${Math.random().toString(36).slice(2, 6)}`), tracking_date: date, item_id: itemId, source_no: s.no, created_by: f.actor } });
  await prisma.$transaction(async (t) => {
    const e = await enterProduction(t, { lotId: lot.id, itemId, unitId, lineId: ids.start, baseQty: qty, value, date, source: s, actorId: f.actor });
    await advanceToStandBy(t, { bucketId: e.bucketId, baseQty: qty, date, source: s, actorId: f.actor });
  });
  return (await availableBuckets({ unitIds: [unitId], stage: "StandBy" })).find((b) => b.lotId === lot.id)!;
}
const send = (lines: { bucket_id: number; qty: number }[][], over: { to_line_id?: number; from_unit_id?: number } = {}) =>
  sendLineTransfer({ from_unit_id: f.wsA, to_line_id: f.line, transfer_date: today, note: "", lines: lines.map((parts) => ({ parts })), ...over }, f.actor);
const refusal = (r: Awaited<ReturnType<typeof send>>) => (r.ok ? "" : JSON.stringify(r.errors));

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
  test("a row gathers No. Stok of one jenis, in part, into one new No. Stok with one No. Job; the document is one partai", async () => {
    const a = await stand(100, 10_000);
    const b = await stand(50, 8_000);
    const c = await stand(30, 3_000, f.product);
    const o = (await lineTransferOptions(f.wsA))!;
    assert.ok(o.lines.some((l) => l.id === f.line && l.atOnce) && !o.lines.some((l) => l.id === ids.start), "only Lanjutan lines are offered");
    const r = await send([[{ bucket_id: a.id, qty: 40 }, { bucket_id: b.id, qty: 50 }], [{ bucket_id: c.id, qty: 30 }]]);
    assert.ok(r.ok, JSON.stringify(r));
    assert.match(r.no, new RegExp(`^TRL_${f.key("WSA")}_\\d{6}_00001$`));
    assert.equal(r.status, "Received", "one Workstation: it lands at once");
    const doc = (await getLineTransfer(r.id))!;
    assert.match(doc.partaiNo, new RegExp(`^P_${f.key("WSA")}_\\d{6}_00001$`));
    const got = await availableBuckets({ unitIds: [f.wsB], stage: "Preparation" });
    assert.deepEqual(got.map((x) => [x.itemId, x.qty, x.value, x.lineId, x.partaiNo]).sort((x, y) => Number(y[1]) - Number(x[1])), [
      [f.material, 90, 12_000, f.line, doc.partaiNo],
      [f.product, 30, 3_000, f.line, doc.partaiNo],
    ]);
    assert.equal(new Set(got.map((x) => x.jobId)).size, 2, "one No. Job per row");
    assert.ok(got.every((x) => x.jobId && x.lotNo.startsWith(`S_${f.key("WSA")}_`)));
    const rest = (await availableBuckets({ unitIds: [f.wsA], stage: "StandBy" })).find((x) => x.lotId === a.lotId)!;
    assert.deepEqual([rest.qty, rest.value], [60, 6_000], "the rest stays");
    const from = await prisma.prdTrackingLink.findMany({ where: { source_no: r.no, to_tracking: { item_id: f.material } }, select: { from_tracking_id: true } });
    assert.deepEqual(from.map((x) => x.from_tracking_id).sort(), [a.lotId, b.lotId].sort(), "traced to every No. Stok it took");
    assert.equal(await prisma.accJournal.count({ where: { description: { startsWith: r.no } } }), 0, "no journal: the value stays in WIP");
  });

  test("it refuses two jenis in a row, more than Stand By holds across rows, and an empty row", async () => {
    const a = await stand(10, 1_000);
    const c = await stand(10, 1_000, f.product);
    assert.match(refusal(await send([[{ bucket_id: a.id, qty: 5 }, { bucket_id: c.id, qty: 5 }]])), /Satu baris satu jenis/);
    assert.match(refusal(await send([[{ bucket_id: a.id, qty: 6 }], [{ bucket_id: a.id, qty: 6 }]])), /melebihi saldo/);
    assert.match(refusal(await send([[{ bucket_id: a.id, qty: 1.00001 }]])), /4 angka desimal/);
    assert.match(refusal(await send([[]])), /pilih No. Stok/);
    assert.notEqual(refusal(await send([])), "");
    assert.notEqual(refusal(await send([[{ bucket_id: a.id, qty: 1 }]], { to_line_id: ids.start })), "", "never into a Persiapan line");
  });

  test("BJL, and goods still in a Job, do not go; a Push does not leave a Persiapan line", async () => {
    await prisma.mItem.update({ where: { id: f.byproduct }, data: { is_bjl: true } });
    const bjl = await stand(5, 0, f.byproduct);
    assert.match(refusal(await send([[{ bucket_id: bjl.id, qty: 5 }]])), /BJL/);
    const a = await stand(10, 1_000);
    const push = await sendTransfer({ from_unit_id: f.wsA, to_unit_id: f.wsB, transfer_date: today, note: "", lines: [{ bucket_id: a.id, qty: 10 }] }, f.actor);
    assert.ok(!push.ok, "its goods leave by Transfer Line only");
    const job = await prisma.$transaction((t) => issueJob(t, { unitId: f.wsA, lotId: a.lotId, date, source: s, actorId: f.actor }));
    await prisma.prdBalance.update({ where: { id: a.id }, data: { job_id: job.id } });
    assert.match(refusal(await send([[{ bucket_id: a.id, qty: 10 }]])), /selesaikan Mixing/);
  });
});
