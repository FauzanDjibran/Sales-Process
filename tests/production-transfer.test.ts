import test, { after, before, describe } from "node:test";
import assert from "node:assert/strict";

import { advanceToStandBy, availableBuckets, issueJob } from "../src/lib/erp/production-ledger";
import { getTransfer, incomingTransfers, receiveTransfer, sendTransfer, startProcessDoc, transferOptions, type TransferInput } from "../src/lib/erp/production-transfer";
import { cleanupFiscalYear, cleanupFixtures, disconnect, openFiscalYear, prisma } from "./helpers";
import { cleanupProduction, makeProductionFixture, sourceOf, type ProductionFixture, enterProduction } from "./production-helpers";

/**
 * Dokumen Push and BSTB (P277): A and B share a Workstation (Push), C is in
 * another (BSTB), all on one line routing A › B › C with the partai following it.
 */

const today = new Date().toISOString().slice(0, 10);
const date = new Date(`${today}T00:00:00Z`);
let f: ProductionFixture;
let s: Awaited<ReturnType<typeof sourceOf>>;
const ids = {} as Record<string, number>;
const tx = <T,>(fn: (t: Parameters<Parameters<typeof prisma.$transaction>[0]>[0]) => Promise<T>) => prisma.$transaction(fn as never) as Promise<T>;
const transfers: number[] = [];

const standBy = (unit: number) => availableBuckets({ unitIds: [unit], stage: "StandBy" });
const persiapan = (unit: number) => availableBuckets({ unitIds: [unit], stage: "Preparation" });
const inTransit = (unit: number) => availableBuckets({ unitIds: [unit], stage: "InTransit" });

async function send(over: Partial<TransferInput>) {
  const r = await sendTransfer({ from_unit_id: ids.a, to_unit_id: ids.b, transfer_date: today, note: "", lines: [], ...over }, f.actor);
  if (r.ok) transfers.push(r.id);
  return r;
}

/** Puts `qty` of the material at a Unit in Stand By, in the partai (or none). */
async function stand(unit: number, qty: number, partaiId: number | null) {
  const lot = await prisma.prdTracking.create({
    data: { tracking_no: f.key(`L${Math.random().toString(36).slice(2, 6)}`), tracking_date: date, item_id: f.material, source_no: s.no, created_by: f.actor },
  });
  await tx(async (t) => {
    const e = await enterProduction(t, { lotId: lot.id, itemId: f.material, unitId: unit, baseQty: qty, value: qty * 1000, date, source: s, actorId: f.actor });
    await t.prdBalance.update({ where: { id: e.bucketId }, data: { partai_id: partaiId } });
    return advanceToStandBy(t, { bucketId: e.bucketId, baseQty: qty, date, source: s, actorId: f.actor });
  });
  return (await standBy(unit)).find((b) => b.lotId === lot.id)!;
}

before(async () => {
  await openFiscalYear();
  f = await makeProductionFixture("TRF");
  s = await sourceOf("log_stock_issue", "SI/TEST/TRF");
  const a = f.actor;
  const ws1 = (await prisma.refWorkstation.create({ data: { workstation_code: `test.${f.key("W1")}`, workstation_label: f.key("W1"), workstation_name: "Satu", created_by: a } })).id;
  const ws2 = (await prisma.refWorkstation.create({ data: { workstation_code: `test.${f.key("W2")}`, workstation_label: f.key("W2"), workstation_name: "Dua", created_by: a } })).id;
  ids.ws1 = ws1;
  ids.ws2 = ws2;
  ids.a = f.wsA;
  ids.b = f.wsB;
  ids.c = (await prisma.refUnit.create({ data: { unit_code: `test.${f.key("C")}`, unit_label: f.key("C"), unit_name: "C", created_by: a, steps: { create: [{ seq: 1, process: "Assign" }] } } })).id;
  await prisma.refUnit.updateMany({ where: { id: { in: [ids.a, ids.b] } }, data: { workstation_id: ws1 } });
  await prisma.refUnit.update({ where: { id: ids.c }, data: { workstation_id: ws2 } });
  ids.line = (await prisma.prdLine.create({ data: { line_code: `test.${f.key("LN")}`, line_label: f.key("LN"), line_name: "Uji", created_by: a } })).id;
  ids.routing = (
    await prisma.prdRouting.create({
      data: {
        routing_code: `test.${f.key("RT")}`,
        routing_label: f.key("RT"),
        routing_name: "A B C",
        line_id: ids.line,
        created_by: a,
        steps: { create: [{ seq: 1, unit_id: ids.a }, { seq: 2, unit_id: ids.b }, { seq: 3, unit_id: ids.c }] },
      },
    })
  ).id;
  ids.partai = (
    await prisma.prdPartai.create({ data: { partai_no: f.key("P1"), partai_date: date, line_id: ids.line, routing_id: ids.routing, source_doc_type_id: s.docTypeId, source_doc_id: s.docId, source_no: s.no, created_by: a } })
  ).id;
  ids.other = (
    await prisma.prdPartai.create({ data: { partai_no: f.key("P2"), partai_date: date, line_id: ids.line, routing_id: ids.routing, source_doc_type_id: s.docTypeId, source_doc_id: s.docId, source_no: s.no, created_by: a } })
  ).id;
});

after(async () => {
  await prisma.auditLog.deleteMany({ where: { entity_key: "prd_transfer", row_id: { in: transfers } } });
  await prisma.prdTransfer.deleteMany({ where: { id: { in: transfers } } });
  await cleanupProduction([f.material, f.product, f.byproduct]);
  await prisma.prdPartai.deleteMany({ where: { id: { in: [ids.partai, ids.other, ids.cp, ids.born, ids.pushed].filter(Boolean) } } });
  await prisma.prdRouting.deleteMany({ where: { id: { in: [ids.routing, ...routings] } } });
  await prisma.prdLine.deleteMany({ where: { id: ids.line } });
  await prisma.refUnit.deleteMany({ where: { id: { in: [ids.c, ids.z, ids.y].filter(Boolean) } } });
  await f.teardown();
  await prisma.refWorkstation.deleteMany({ where: { id: { in: [ids.ws1, ids.ws2] } } });
  await cleanupFixtures();
  await cleanupFiscalYear();
  await disconnect();
});

describe("Mulai Proses (Workspace-Alur-Proses-Plan §2.2)", () => {
  test("takes a Job whole and part of a loose No. Stok from Persiapan into the first process, gram as input gram", async () => {
    const lot = await prisma.prdTracking.create({ data: { tracking_no: f.key("MPS1"), tracking_date: date, item_id: f.material, source_no: s.no, created_by: f.actor } });
    const loose = await prisma.prdTracking.create({ data: { tracking_no: f.key("MPS2"), tracking_date: date, item_id: f.material, source_no: s.no, created_by: f.actor } });
    await tx(async (t) => {
      const j = await issueJob(t, { unitId: ids.c, lotId: lot.id, date, source: s, actorId: f.actor });
      await enterProduction(t, { lotId: lot.id, itemId: f.material, unitId: ids.c, baseQty: 40, value: 40_000, jobId: j.id, date, source: s, actorId: f.actor });
      await enterProduction(t, { lotId: loose.id, itemId: f.material, unitId: ids.c, baseQty: 100, value: 100_000, date, source: s, actorId: f.actor });
    });
    const held = await persiapan(ids.c);
    const job = held.find((b) => b.lotId === lot.id)!;
    const free = held.find((b) => b.lotId === loose.id)!;
    const r = await startProcessDoc({ unit_id: ids.c, transfer_date: today, note: "", lines: [{ bucket_id: job.id, qty: 10 }, { bucket_id: free.id, qty: 30 }] }, f.actor);
    assert.ok(r.ok, JSON.stringify(r));
    transfers.push(r.id);
    assert.ok(r.no.startsWith(`MPS_${f.key("C")}_`), r.no);
    assert.equal(r.kind, "Start");
    const working = await availableBuckets({ unitIds: [ids.c], stage: "Working" });
    const w1 = working.find((b) => b.lotId === lot.id)!;
    const w2 = working.find((b) => b.lotId === loose.id)!;
    assert.deepEqual([w1.jobId, w1.qty], [job.jobId, 40], "a Job is taken whole, whatever is typed, and keeps its number");
    assert.ok(w2.jobId, "a loose pickup gets a new No. Job");
    assert.deepEqual([w2.qty, w2.value], [30, 30_000]);
    assert.equal((await persiapan(ids.c)).find((b) => b.lotId === loose.id)?.qty, 70, "the rest stays in Persiapan");
    assert.equal(await prisma.accJournal.count({ where: { description: { startsWith: r.no } } }), 0, "no journal");
    // The rest starts too, so later tests find this Unit's Persiapan empty.
    const rest = await startProcessDoc({ unit_id: ids.c, transfer_date: today, note: "", lines: [{ bucket_id: free.id, qty: 70 }] }, f.actor);
    assert.ok(rest.ok, JSON.stringify(rest));
    transfers.push(rest.id);
  });
});

describe("Dokumen Push inside a Workstation", () => {
  test("it moves goods at once into the next Persiapan and gives a loose pickup its own No. Job (W92, T8)", async () => {
    const b = await stand(ids.a, 100, ids.partai);
    const r = await send({ lines: [{ bucket_id: b.id, qty: 40 }] });
    assert.ok(r.ok, JSON.stringify(r));
    assert.equal(r.kind, "Push");
    assert.equal(r.status, "Received");
    assert.match(r.no, new RegExp(`^PSH_${f.key("WSA")}_\\d{6}_00001$`));
    const [out] = (await persiapan(ids.b)).filter((x) => x.lotId === b.lotId);
    assert.equal(out.qty, 40);
    assert.ok(out.jobId, "the pickup made a No. Job");
    assert.equal(out.partaiId, ids.partai);
    assert.equal((await standBy(ids.a)).find((x) => x.lotId === b.lotId)?.qty, 60, "the rest stays in Stand By");
    const doc = (await getTransfer(r.id))!;
    assert.equal(doc.items[0].newJob, true);
    assert.equal(doc.items[0].qty, 40);
    assert.equal(await prisma.accJournal.count({ where: { description: { startsWith: r.no } } }), 0, "no journal: the value stays in WIP");
    assert.equal(await prisma.prdLedger.count({ where: { source_no: r.no } }), 2, "out of Stand By, into Persiapan");
  });

  test("the destination is the next Unit of the routing, nothing else", async () => {
    const b = (await standBy(ids.a))[0];
    const r = await send({ to_unit_id: ids.c, lines: [{ bucket_id: b.id, qty: 10 }] });
    assert.ok(!r.ok && /Unit berikutnya/.test(r.errors.to_unit_id), JSON.stringify(r));
    const same = await send({ to_unit_id: ids.a, lines: [{ bucket_id: b.id, qty: 10 }] });
    assert.ok(!same.ok && same.errors.to_unit_id);
  });

  test("it takes no more than Stand By holds, and nothing that is only in Persiapan", async () => {
    const b = (await standBy(ids.a))[0];
    const over = await send({ lines: [{ bucket_id: b.id, qty: b.qty + 1 }] });
    assert.ok(!over.ok && /Melebihi/.test(over.errors["lines.0.qty"]));
    const prep = (await persiapan(ids.b))[0];
    const wrong = await send({ lines: [{ bucket_id: prep.id, qty: 1 }] });
    assert.ok(!wrong.ok && /Stand By/.test(wrong.errors["lines.0.bucket_id"]));
    assert.ok(!(await send({ lines: [] })).ok);
  });

  test("a Job leaves whole, with every No. Stok of it (W96)", async () => {
    const job = await tx((t) => issueJob(t, { unitId: ids.a, lotId: f.lot, partaiId: ids.partai, date, source: s, actorId: f.actor }));
    const x = await stand(ids.a, 30, ids.partai);
    const y = await stand(ids.a, 20, ids.partai);
    await prisma.prdBalance.updateMany({ where: { id: { in: [x.id, y.id] } }, data: { job_id: job.id } });
    const half = await send({ lines: [{ bucket_id: x.id, qty: 30 }] });
    assert.ok(!half.ok && /utuh/.test(half.errors._lines), JSON.stringify(half));
    const whole = await send({ lines: [{ bucket_id: x.id, qty: 1 }, { bucket_id: y.id, qty: 1 }] });
    assert.ok(whole.ok, "the quantity typed on a Job row is ignored: the Job goes whole");
    const moved = (await persiapan(ids.b)).filter((p) => p.jobId === job.id);
    assert.deepEqual(moved.map((p) => p.qty).sort((a, b) => a - b), [20, 30]);
  });

  test("one document holds one partai (W76)", async () => {
    const a = await stand(ids.a, 10, ids.partai);
    const b = await stand(ids.a, 10, ids.other);
    const r = await send({ lines: [{ bucket_id: a.id, qty: 10 }, { bucket_id: b.id, qty: 10 }] });
    assert.ok(!r.ok && /satu partai/.test(r.errors._lines));
  });
});

describe("BSTB between Workstations", () => {
  test("it keeps the goods at the sender as Dalam Perjalanan until the receiver presses Terima (T4)", async () => {
    const b = await stand(ids.b, 50, ids.partai);
    const r = await send({ from_unit_id: ids.b, to_unit_id: ids.c, lines: [{ bucket_id: b.id, qty: 50 }] });
    assert.ok(r.ok, JSON.stringify(r));
    assert.equal(r.kind, "Bstb");
    assert.equal(r.status, "InTransit");
    assert.match(r.no, new RegExp(`^BST_${f.key("C")}_\\d{6}_\\d{5}$`), "numbered by the receiving Unit");

    const moving = (await inTransit(ids.b)).filter((x) => x.lotId === b.lotId);
    assert.equal(moving.length, 1);
    assert.equal(moving[0].qty, 50);
    assert.equal((await standBy(ids.b)).filter((x) => x.lotId === b.lotId).length, 0);
    assert.equal((await persiapan(ids.c)).length, 0, "nothing arrives before Terima");
    assert.ok((await incomingTransfers()).some((i) => i.id === r.id && i.toUnitId === ids.c));

    const got = await receiveTransfer(r.id, f.actor);
    assert.ok(got.ok, JSON.stringify(got));
    const [arrived] = (await persiapan(ids.c)).filter((x) => x.lotId === b.lotId);
    assert.equal(arrived.qty, 50);
    assert.equal(arrived.partaiId, ids.partai);
    assert.equal((await inTransit(ids.b)).filter((x) => x.lotId === b.lotId).length, 0);
    assert.equal((await getTransfer(r.id))!.status, "Received");
    const again = await receiveTransfer(r.id, f.actor);
    assert.ok(!again.ok && /sudah berubah/.test(again.errors._form), "Terima once");
  });

  test("the value follows the goods and the books add up (V, P114)", async () => {
    const b = await stand(ids.b, 8, ids.partai);
    const r = await send({ from_unit_id: ids.b, to_unit_id: ids.c, lines: [{ bucket_id: b.id, qty: 8 }] });
    assert.ok(r.ok);
    assert.ok((await receiveTransfer(r.id, f.actor)).ok);
    const [arrived] = (await persiapan(ids.c)).filter((x) => x.lotId === b.lotId);
    assert.equal(arrived.value, 8_000);
    const rows = await prisma.prdLedger.findMany({ where: { source_no: r.no } });
    assert.equal(rows.reduce((a, l) => a + l.value_change.toNumber(), 0), 0, "out and in cancel");
  });

  test("the options of a Unit name where each routing sends its Stand By", async () => {
    await stand(ids.a, 5, ids.partai);
    const o = (await transferOptions(ids.a))!;
    assert.ok(o.buckets.length >= 1);
    assert.deepEqual(o.routes.map((r) => [r.toUnitId, r.kind]), [[ids.b, "Push"]]);
  });
});

/** A routing of the test Line whose first step, Unit `first`, is marked Buat Partai; kept inactive beside the Line's active one. */
async function partaiRouting(tag: string, first: number) {
  const id = (
    await prisma.prdRouting.create({
      data: { routing_code: `test.${f.key(tag)}`, routing_label: f.key(tag), routing_name: tag, line_id: ids.line, status: "Inactive", created_by: f.actor, steps: { create: [{ seq: 1, unit_id: first, forms_partai: true }, { seq: 2, unit_id: ids.a }, { seq: 3, unit_id: ids.b }, { seq: 4, unit_id: ids.c }] } },
    })
  ).id;
  routings.push(id);
  return id;
}
const routings: number[] = [];

describe("leaving the step marked Buat Partai forms a partai (P379)", () => {
  test("by BSTB: two No. Stok leave as two Jobs, one per pickup, and both are the new partai's at Terima", async () => {
    const a = f.actor;
    ids.z = (await prisma.refUnit.create({ data: { unit_code: `test.${f.key("Z")}`, unit_label: f.key("Z"), unit_name: "Z", workstation_id: ids.ws2, created_by: a, steps: { create: [{ seq: 1, process: "Grading" }] } } })).id;
    const routing = await partaiRouting("RZ", ids.z);
    const lots: number[] = [];
    for (const qty of [40, 60]) {
      const b = await stand(ids.z, qty, null);
      await f.stamp([b.lotId], { lineId: ids.line, routingId: routing });
      lots.push(b.lotId);
    }
    const held = (await standBy(ids.z)).filter((b) => lots.includes(b.lotId));
    const r = await send({ from_unit_id: ids.z, to_unit_id: ids.a, lines: held.map((b) => ({ bucket_id: b.id, qty: b.qty })) });
    assert.ok(r.ok, JSON.stringify(r));
    assert.equal(r.kind, "BstbPartai");
    const lines = await prisma.prdTransferLine.findMany({ where: { transfer_id: r.id } });
    assert.equal(new Set(lines.map((l) => l.job_id)).size, 2, "one Job per pickup");
    assert.ok(lines.every((l) => l.is_new_job));
    const got = await receiveTransfer(r.id, a);
    assert.ok(got.ok, JSON.stringify(got));
    const partai = (await prisma.prdTransfer.findUniqueOrThrow({ where: { id: r.id } })).partai_id;
    assert.ok(partai, "the partai is born at Terima");
    const jobs = await prisma.prdJob.findMany({ where: { id: { in: lines.map((l) => l.job_id!) } } });
    assert.deepEqual(jobs.map((j) => j.partai_id), [partai, partai], "both Jobs are the new partai's");
    assert.equal((await prisma.prdPartai.findUniqueOrThrow({ where: { id: partai! } })).routing_id, routing, "the partai follows its goods' routing");
    ids.born = partai!;
  });

  test("by Push: the partai is born at once, and goods of another Line may not join it", async () => {
    const a = f.actor;
    ids.y = (await prisma.refUnit.create({ data: { unit_code: `test.${f.key("Y")}`, unit_label: f.key("Y"), unit_name: "Y", workstation_id: ids.ws1, created_by: a, steps: { create: [{ seq: 1, process: "Grading" }] } } })).id;
    const routing = await partaiRouting("RY", ids.y);
    const mine = await stand(ids.y, 30, null);
    const theirs = await stand(ids.y, 20, null);
    await f.stamp([mine.lotId], { lineId: ids.line, routingId: routing });
    await f.stamp([theirs.lotId], { lineId: f.line, routingId: routing });
    const mixed = await send({ from_unit_id: ids.y, to_unit_id: ids.a, lines: [mine, theirs].map((b) => ({ bucket_id: b.id, qty: b.qty })) });
    assert.ok(!mixed.ok && /satu Line/.test(mixed.errors._lines), JSON.stringify(mixed));
    const r = await send({ from_unit_id: ids.y, to_unit_id: ids.a, lines: [{ bucket_id: mine.id, qty: mine.qty }] });
    assert.ok(r.ok, JSON.stringify(r));
    assert.deepEqual([r.kind, r.status], ["Push", "Received"]);
    const doc = await prisma.prdTransfer.findUniqueOrThrow({ where: { id: r.id }, include: { lines: { include: { job: true } } } });
    assert.ok(doc.partai_id, "born on the Push");
    assert.deepEqual(doc.lines.map((l) => l.job?.partai_id), [doc.partai_id]);
    const landed = (await persiapan(ids.a)).find((b) => b.lotId === mine.lotId)!;
    assert.equal(landed.partaiId, doc.partai_id, "the goods arrive in the partai");
    ids.pushed = doc.partai_id!;
  });
});

describe("a checkpoint sends the whole partai at once (T5)", () => {
  test("goods of the partai elsewhere keep the checkpoint closed", async () => {
    await prisma.prdRoutingStep.updateMany({ where: { routing_id: ids.routing, unit_id: ids.b }, data: { is_checkpoint: true } });
    try {
      const partai = await prisma.prdPartai.create({ data: { partai_no: f.key("P3"), partai_date: date, line_id: ids.line, routing_id: ids.routing, source_doc_type_id: s.docTypeId, source_doc_id: s.docId, source_no: s.no, created_by: f.actor } });
      ids.cp = partai.id;
      const here = await stand(ids.b, 20, partai.id);
      const behind = await tx(async (t) => {
        const lot = await prisma.prdTracking.create({ data: { tracking_no: f.key("LCP"), tracking_date: date, item_id: f.material, source_no: s.no, created_by: f.actor } });
        const e = await enterProduction(t, { lotId: lot.id, itemId: f.material, unitId: ids.a, baseQty: 5, value: 5_000, date, source: s, actorId: f.actor });
        await t.prdBalance.update({ where: { id: e.bucketId }, data: { partai_id: partai.id } });
        return e.bucketId;
      });
      const early = await send({ from_unit_id: ids.b, to_unit_id: ids.c, lines: [{ bucket_id: here.id, qty: 20 }] });
      assert.ok(!early.ok && /checkpoint/.test(early.errors._lines), JSON.stringify(early));
      await prisma.prdLedger.deleteMany({ where: { bucket_id: behind } });
      await prisma.prdBalance.delete({ where: { id: behind } });
      const ok = await send({ from_unit_id: ids.b, to_unit_id: ids.c, lines: [{ bucket_id: here.id, qty: 20 }] });
      assert.ok(ok.ok, JSON.stringify(ok));
    } finally {
      await prisma.prdRoutingStep.updateMany({ where: { routing_id: ids.routing }, data: { is_checkpoint: false } });
    }
  });
});
