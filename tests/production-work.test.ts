import test, { after, before, describe } from "node:test";
import assert from "node:assert/strict";

import { availableBuckets, issueJob } from "../src/lib/erp/production-ledger";
import { closeWork, getWork, startWork, type WorkInput } from "../src/lib/erp/production-work";
import { cleanupFiscalYear, cleanupFixtures, disconnect, makeAccount, openFiscalYear, prisma } from "./helpers";
import { cleanupProduction, journalsOfDocs, makeProductionFixture, sourceOf, startAll, type ProductionFixture, freeRateDay, enterProduction } from "./production-helpers";

/**
 * Cabut (P282, T13, P371). Unit K does Cabut only, with QC: Selesai is its last step, so it
 * charges the Unit rate and goes to QC Check. Unit KA does Cabut › Assign: Selesai is
 * not the last step, so it charges nothing and goes on into the Assign process (P281). Once
 * started, goods return to Persiapan only through a QC Balik (Workspace-Alur-Proses-Plan).
 */

const today = new Date().toISOString().slice(0, 10);
const date = new Date(`${today}T00:00:00Z`);
const ABSORBED = "production_absorbed_account";
let f: ProductionFixture;
let s: Awaited<ReturnType<typeof sourceOf>>;
const ids = {} as Record<string, number>;
const works: number[] = [];
let activeBefore: number[] = [];
let restoreRateDay = async () => {};
let savedAbsorbed: string | undefined;

const at = (unit: number, stage: "Preparation" | "Working" | "QcCheck" | "StandBy") => availableBuckets({ unitIds: [unit], stage });

/** A Job of `qty` grams at the unit's first step, worth Rp 10 a gram. */
async function job(unit: number, qty: number) {
  const lot = await prisma.prdTracking.create({
    data: { tracking_no: f.key(`K${Math.random().toString(36).slice(2, 6)}`), tracking_date: date, item_id: f.material, source_no: s.no, created_by: f.actor },
  });
  await prisma.$transaction(async (t) => {
    const j = await issueJob(t, { unitId: unit, lotId: lot.id, date, source: s, actorId: f.actor });
    await enterProduction(t, { lotId: lot.id, itemId: f.material, unitId: unit, baseQty: qty, value: qty * 10, jobId: j.id, date, source: s, actorId: f.actor });
  });
  return (await at(unit, "Preparation")).find((b) => b.lotId === lot.id)!;
}

async function start(over: Partial<WorkInput>) {
  const r = await startWork({ unit_id: ids.k, cleaning_date: today, note: "", lines: [], ...over }, f.actor);
  if (r.ok) works.push(r.id);
  return r;
}

before(async () => {
  await openFiscalYear();
  f = await makeProductionFixture("KJ");
  s = await sourceOf("log_stock_issue", "SI/TEST/KJ");
  const a = f.actor;
  ids.k = (await prisma.refUnit.create({ data: { unit_code: `test.${f.key("K")}`, unit_label: f.key("K"), unit_name: "Pengerjaan", has_qc: true, created_by: a, steps: { create: [{ seq: 1, process: "Work" }] } } })).id;
  ids.ka = (await prisma.refUnit.create({ data: { unit_code: `test.${f.key("KA")}`, unit_label: f.key("KA"), unit_name: "Pengerjaan Assign", created_by: a, steps: { create: [{ seq: 1, process: "Work" }, { seq: 2, process: "Assign" }] } } })).id;
  ids.emp = (await prisma.mEmployee.create({ data: { employee_code: `test.${f.key("E")}`, employee_label: f.key("E"), employee_name: "Uji", created_by: a } })).id;
  ids.emp2 = (await prisma.mEmployee.create({ data: { employee_code: `test.${f.key("E2")}`, employee_label: f.key("E2"), employee_name: "Uji Dua", created_by: a } })).id;
  ids.absorbed = await makeAccount({ subcategoryLabel: "5.1.1" });
  savedAbsorbed = (await prisma.sysSetting.findUnique({ where: { setting_key: ABSORBED } }))?.setting_value ?? undefined;
  await prisma.sysSetting.upsert({ where: { setting_key: ABSORBED }, update: { setting_value: String(ids.absorbed) }, create: { setting_key: ABSORBED, setting_value: String(ids.absorbed), updated_by: a } });
  activeBefore = (await prisma.prdRateVersion.findMany({ where: { status: "Active" }, select: { id: true } })).map((v) => v.id);
  restoreRateDay = await freeRateDay(new Date(`${today}T00:00:00Z`));
  await prisma.prdRateVersion.updateMany({ where: { status: "Active" }, data: { status: "Inactive" } });
  ids.version = (
    await prisma.prdRateVersion.create({
      data: { effective_from: new Date(`${today}T00:00:00Z`), rate_code: `test.${f.key("V")}`, rate_label: f.key("V"), rate_name: "Uji", status: "Active", created_by: a, lines: { create: [{ unit_id: ids.k, rate: 20 }, { unit_id: ids.ka, rate: 7 }] } },
    })
  ).id;
});

after(async () => {
  const journals = await journalsOfDocs("prd_cleaning", works);
  await prisma.auditLog.deleteMany({ where: { entity_key: "prd_cleaning", row_id: { in: works } } });
  await prisma.prdCleaning.deleteMany({ where: { id: { in: works } } });
  await prisma.accJournalLine.deleteMany({ where: { journal_id: { in: journals } } });
  await prisma.accJournal.deleteMany({ where: { id: { in: journals } } });
  await cleanupProduction([f.material, f.product, f.byproduct]);
  await prisma.prdRateVersion.deleteMany({ where: { id: ids.version } });
  await prisma.prdRateVersion.updateMany({ where: { id: { in: activeBefore } }, data: { status: "Active" } });
  await restoreRateDay();
  if (savedAbsorbed === undefined) await prisma.sysSetting.deleteMany({ where: { setting_key: ABSORBED } });
  else await prisma.sysSetting.update({ where: { setting_key: ABSORBED }, data: { setting_value: savedAbsorbed } });
  await prisma.mEmployee.deleteMany({ where: { id: { in: [ids.emp, ids.emp2] } } });
  await prisma.refUnit.deleteMany({ where: { id: { in: [ids.k, ids.ka] } } });
  await f.teardown();
  await cleanupFixtures();
  await cleanupFiscalYear();
  await disconnect();
});

describe("Cabut: Mulai and Selesai", () => {
  test("Mulai needs goods already moved in by Mulai Proses, and moves nothing itself (P371)", async () => {
    const b = await job(ids.k, 100);
    const early = await start({ lines: [{ bucket_id: b.id, employee_id: ids.emp }] });
    assert.ok(!early.ok && /Mulai Proses/.test(early.errors["lines.0.bucket_id"]), JSON.stringify(early));
    await startAll(ids.k, f.actor);
    const inProcess = (await at(ids.k, "Working")).find((x) => x.lotId === b.lotId)!;
    const r = await start({ lines: [{ bucket_id: inProcess.id, employee_id: ids.emp }] });
    assert.ok(r.ok, JSON.stringify(r));
    assert.match(r.no, new RegExp(`^CBT_${f.key("K")}_\\d{6}_00001$`));
    const after = (await at(ids.k, "Working")).find((x) => x.lotId === b.lotId)!;
    assert.equal(after.id, inProcess.id, "the same bucket, not moved");
    assert.equal(after.value, 1_000, "value carried in, nothing added");
    assert.equal(await prisma.connectPrdPostingCost.count({ where: { prd_posting: { source_no: r.no } } }), 0);
    const again = await start({ lines: [{ bucket_id: inProcess.id, employee_id: ids.emp }] });
    assert.ok(!again.ok && /Sedang Dikerjakan/.test(again.errors["lines.0.bucket_id"]), "a Job in an open Cabut is not started twice");
  });

  test("one Cabut works the goods of one Line (P425)", async () => {
    const [a, b] = [await job(ids.k, 11), await job(ids.k, 12)];
    await startAll(ids.k, f.actor);
    const line = await prisma.prdLine.create({ data: { line_code: `test.${f.key("L2")}`, line_label: f.key("L2"), line_name: "Line Dua", created_by: f.actor } });
    const stamp = await prisma.prdTrackingInfo.findUniqueOrThrow({ where: { tracking_id: b.lotId } });
    await prisma.prdTrackingInfo.update({ where: { id: stamp.id }, data: { line_id: line.id } });
    try {
      const working = (await at(ids.k, "Working")).filter((x) => x.lotId === a.lotId || x.lotId === b.lotId);
      const r = await start({ lines: working.map((x) => ({ bucket_id: x.id, employee_id: ids.emp })) });
      assert.ok(!r.ok && /satu Line/.test(r.errors._lines), JSON.stringify(r));
    } finally {
      await prisma.prdTrackingInfo.update({ where: { id: stamp.id }, data: { line_id: stamp.line_id } });
      await prisma.prdLine.delete({ where: { id: line.id } });
    }
  });

  test("a Single line needs a karyawan", async () => {
    const b = await job(ids.k, 10);
    await startAll(ids.k, f.actor);
    const inProcess = (await at(ids.k, "Working")).find((x) => x.lotId === b.lotId)!;
    const none = await start({ lines: [{ bucket_id: inProcess.id, employee_id: null }] });
    assert.ok(!none.ok && none.errors["lines.0.employee_id"]);
  });

  test("Selesai of the first process charges grams × the Unit rate with its journal, then QC Check (P370)", async () => {
    const working = (await at(ids.k, "Working")).find((x) => x.qty === 100)!;
    const r = await closeWork([working.id], "finish", today, f.actor);
    assert.ok(r.ok, JSON.stringify(r));
    assert.equal(r.cost, 2_000, "100 g × Rp 20");
    const qc = (await at(ids.k, "QcCheck")).find((x) => x.lotId === working.lotId)!;
    assert.equal(qc.value, 3_000, "carried Rp 1.000 plus the cost");
    const line = await prisma.prdCleaningLine.findFirstOrThrow({ where: { cleaning_bucket_id: working.id } });
    assert.ok(line.finished_at);
    const jl = await prisma.accJournalLine.findMany({ where: { journal_id: { in: await journalsOfDocs("prd_cleaning", [line.cleaning_id]) } } });
    assert.equal(jl.find((l) => l.account_id === ids.absorbed)?.kredit_amount.toNumber(), 2_000);
    assert.equal(jl.find((l) => l.account_id === f.wipAcc)?.debit_amount.toNumber(), 2_000);
    const doc = (await getWork(line.cleaning_id))!;
    assert.equal(doc.status, "Finished");
  });

  test("Selesai charges the Unit rate even when another process follows, and goes on into it (P370)", async () => {
    const b = await job(ids.ka, 50);
    await startAll(ids.ka, f.actor);
    const working = (await at(ids.ka, "Working")).find((x) => x.lotId === b.lotId)!;
    const r = await start({ unit_id: ids.ka, lines: [{ bucket_id: working.id, employee_id: ids.emp }] });
    assert.ok(r.ok, JSON.stringify(r));
    const done = await closeWork([working.id], "finish", today, f.actor);
    assert.ok(done.ok && done.cost === 350, JSON.stringify(done));
    const next = (await at(ids.ka, "Working")).find((x) => x.lotId === b.lotId && x.stepId !== working.stepId)!;
    const assign = (await prisma.refUnitStep.findFirstOrThrow({ where: { unit_id: ids.ka, process: "Assign" } })).id;
    assert.equal(next.stepId, assign);
    assert.equal(next.value, 500 + 350, "its value plus the Unit cost");
  });

  test("a Team works several Jobs with several karyawan and finishes them together (P371)", async () => {
    const [a, b] = [await job(ids.k, 30), await job(ids.k, 40)];
    await startAll(ids.k, f.actor);
    const inProcess = (await at(ids.k, "Working")).filter((x) => x.lotId === a.lotId || x.lotId === b.lotId);
    const noTeam = await start({ cleaning_type: "Team", lines: inProcess.map((x) => ({ bucket_id: x.id, employee_id: null })) });
    assert.ok(!noTeam.ok && noTeam.errors.employee_ids);
    const r = await start({ cleaning_type: "Team", employee_ids: [ids.emp, ids.emp2], lines: inProcess.map((x) => ({ bucket_id: x.id, employee_id: null })) });
    assert.ok(r.ok, JSON.stringify(r));
    const doc = (await getWork(r.id))!;
    assert.equal(doc.type, "Team");
    assert.equal(doc.team.length, 2);
    assert.ok(doc.items.every((l) => l.employee === null));
    const one = await closeWork([inProcess[0].id], "finish", today, f.actor);
    assert.ok(!one.ok && /selesai bersama/.test(one.errors._form), "one Job of a Team does not finish alone");
    const both = await closeWork(inProcess.map((x) => x.id), "finish", today, f.actor);
    assert.ok(both.ok && both.cost === 1_400, JSON.stringify(both));
    assert.equal((await getWork(r.id))!.status, "Finished");
  });
});
