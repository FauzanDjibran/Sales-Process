import test, { after, before, describe } from "node:test";
import assert from "node:assert/strict";

import { ENTITIES } from "../src/lib/erp/entities";
import { checkItemBjl } from "../src/lib/erp/item";
import { abilitiesFor } from "../src/lib/erp/entity-access";
import { checkRateCollections, checkRoutingCollections, checkUnitCollections, routingCollections, writeRateCollections, writeRoutingCollections, writeUnitCollections } from "../src/lib/erp/production-master";
import { STEPS_KEY, exitRoutes, stepRuleErrors, unitStepRuleErrors } from "../src/lib/erp/production-master-shape";
import { InventoryRefusal, injectStock, receiveStock } from "../src/lib/erp/inventory";

import { FIXTURE_PREFIX, cleanupFixtures, disconnect, prisma, systemUserId } from "./helpers";
import { makeProductionFixture, sourceOf, enterProduction } from "./production-helpers";

/**
 * The production masters (P225, W33): Unit and Workstation are data, a Unit does
 * one kind of work, a routing is the order of Units and how goods leave is worked
 * out from it (W64), the BJL flag locks once used, and a No. Stok is one stock in
 * the whole system (W10).
 */

let actor = 0;
const stamp = String(Date.now() % 100000);
const key = (s: string) => `${FIXTURE_PREFIX}${s}${stamp}`;
const f = {} as Record<string, number>;
/** The versions active before the suite: a test's version closes them. */
let activeBefore: number[] = [];

before(async () => {
  actor = await systemUserId();
  f.ws = (await prisma.refWorkstation.create({ data: { workstation_code: `test.${key("W")}`, workstation_label: key("W"), workstation_name: "Uji", created_by: actor } })).id;
  const unit = async (tag: string, processes: ("Grading" | "Assign" | "Packing")[]) =>
    (
      await prisma.refUnit.create({
        data: { unit_code: `test.${key(tag)}`, unit_label: key(tag), unit_name: tag, workstation_id: f.ws, created_by: actor, steps: { create: processes.map((process, i) => ({ seq: i + 1, process })) } },
      })
    ).id;
  f.grade = await unit("G", ["Grading"]);
  f.former = await unit("F", ["Assign"]);
  f.mould = await unit("M", ["Assign"]);
  f.pack = await unit("P", ["Packing"]);
  const line = async (tag: string) =>
    (await prisma.prdLine.create({ data: { line_code: `test.${key(tag)}`, line_label: key(tag), line_name: "Uji", created_by: actor } })).id;
  f.line = await line("L");
  f.line2 = await line("L2");
  activeBefore = (await prisma.prdRateVersion.findMany({ where: { status: "Active" }, select: { id: true } })).map((v) => v.id);
});

after(async () => {
  await prisma.prdRoutingStep.deleteMany({ where: { unit_id: { in: [f.grade, f.former, f.mould, f.pack] } } });
  await prisma.prdRouting.deleteMany({ where: { routing_label: { startsWith: FIXTURE_PREFIX } } });
  await prisma.prdRateVersionLine.deleteMany({ where: { unit_id: { in: [f.grade, f.former, f.mould, f.pack] } } });
  await prisma.auditLog.deleteMany({ where: { entity_key: "prd_rate_version", row_id: { in: activeBefore } } });
  await prisma.prdRateVersion.deleteMany({ where: { rate_label: { startsWith: FIXTURE_PREFIX } } });
  await prisma.prdRateVersion.updateMany({ where: { id: { in: activeBefore } }, data: { status: "Active" } });
  await prisma.prdLine.deleteMany({ where: { id: { in: [f.line, f.line2] } } });
  await prisma.refUnit.deleteMany({ where: { id: { in: [f.grade, f.former, f.mould, f.pack] } } });
  await prisma.refWorkstation.deleteMany({ where: { id: f.ws } });
  await cleanupFixtures();
  await disconnect();
});

const step = (unit: number, over: Record<string, unknown> = {}) => ({ unit_id: unit, is_checkpoint: false, is_skippable: false, ...over });

describe("Unit, Workstation and the masters around them", () => {
  test("a Unit belongs to a Workstation and does its steps in order (T1)", async () => {
    const m = await prisma.refUnit.findUniqueOrThrow({ where: { id: f.grade }, include: { workstation: true, steps: { orderBy: { seq: "asc" } } } });
    assert.deepEqual(m.steps.map((x) => x.process), ["Grading"]);
    assert.equal(m.workstation?.id, f.ws);
  });

  test("a Unit's steps: each process once, Packing alone; QC is not a step (T1, P281)", () => {
    const of = (...p: string[]) => unitStepRuleErrors(p.map((process) => ({ process })) as never);
    assert.deepEqual(of("Grading"), []);
    assert.deepEqual(of("Grading", "JobOrder", "Assign"), []);
    assert.deepEqual(of("Grading", "JobOrder"), [], "Job Order may end a Unit (P370)");
    assert.match(of().join(" "), /minimal satu/);
    assert.match(of("Grading", "Grading").join(" "), /sekali per Unit/);
    assert.match(of("Packing", "Assign").join(" "), /Packing berdiri sendiri/);
  });

  test("the Unit form saves its steps with it and keeps the id of a step that stays", async () => {
    const before = await prisma.refUnitStep.findFirstOrThrow({ where: { unit_id: f.grade, process: "Grading" } });
    const draft = (...p: string[]) => ({ _unit_steps: JSON.stringify(p.map((process, i) => ({ key: `s${i}`, process }))) });
    const bad = await checkUnitCollections(draft("Grading", "Grading"), f.grade);
    assert.match(bad.errors._unit_steps, /sekali per Unit/);
    const ok = await checkUnitCollections(draft("Grading", "Assign"), f.grade);
    assert.deepEqual(ok.errors, {});
    await prisma.$transaction((tx) => writeUnitCollections(tx, f.grade, ok.clean));
    const after = await prisma.refUnitStep.findMany({ where: { unit_id: f.grade }, orderBy: { seq: "asc" } });
    assert.deepEqual(after.map((x) => x.process), ["Grading", "Assign"]);
    assert.equal(after[0].id, before.id, "a step that stays keeps its id: buckets and rates name it");
    await prisma.$transaction((tx) => writeUnitCollections(tx, f.grade, { steps: [{ process: "Grading" }] }));
  });

  test("every master is a registry entity with its permissions", () => {
    for (const k of ["ref_workstation", "ref_unit", "prd_line", "prd_routing", "prd_rate_version", "m_employee"]) {
      assert.ok(ENTITIES.some((e) => e.key === k), k);
    }
  });
});

describe("a routing is the order of Units (P230)", () => {
  test("a line's routing round-trips with its order and per-step flags", async () => {
    const routing = await prisma.prdRouting.create({
      data: { routing_code: `test.${key("R")}`, routing_label: key("R"), routing_name: "Uji", line_id: f.line, created_by: actor },
    });
    const values = { line_id: f.line, [STEPS_KEY]: JSON.stringify([step(f.grade), step(f.mould, { is_checkpoint: true }), step(f.pack, { is_skippable: true })]) };
    const checked = await checkRoutingCollections(values, routing.id);
    assert.deepEqual(checked.errors, {});
    await prisma.$transaction((tx) => writeRoutingCollections(tx, routing.id, checked.clean));
    const back = (await routingCollections(routing.id)).steps;
    assert.deepEqual(back.map((s) => s.unit_id), [f.grade, f.mould, f.pack]);
    assert.equal(back[1].is_checkpoint, true);
    assert.equal(back[2].is_skippable, true);
  });

  test("a Unit appears once in a routing", async () => {
    const twice = await checkRoutingCollections({ line_id: f.line, [STEPS_KEY]: JSON.stringify([step(f.grade), step(f.grade)]) }, null);
    assert.match(twice.errors[STEPS_KEY], /sudah ada di routing/);
  });

  test("Keluar Lewat is worked out: Push inside a Workstation, BSTB across (W64)", () => {
    assert.deepEqual(exitRoutes([1, 1, 2, 2], true), ["Push", "BSTB", "Push", null]);
    assert.deepEqual(exitRoutes([1, 1], false), ["Push", "BSTB"], "the segment leaves by the BSTB that forms the partai");
    assert.deepEqual(exitRoutes([null, null], true), ["BSTB", null], "no Workstation is never taken for the same one");
  });

  test("the segment before the partai ends at a Grading Unit; a line starts in another Workstation (W73)", () => {
    const u = (id: number, process: string, workstation_id: number) => ({ id, processes: [process], workstation_id });
    const units = new Map([[1, u(1, "Assign", 7)], [2, u(2, "Grading", 7)], [3, u(3, "Assign", 8)], [4, u(4, "Assign", 7)]]);
    const of = (id: number) => units.get(id);
    assert.deepEqual(stepRuleErrors([step(1), step(2)] as never, false, of, null), []);
    assert.match(stepRuleErrors([step(1)] as never, false, of, null).join(" "), /unit Grading/);
    const end = units.get(2)!;
    assert.deepEqual(stepRuleErrors([step(3), step(4)] as never, true, of, end), []);
    assert.match(stepRuleErrors([step(4)] as never, true, of, end).join(" "), /Workstation lain/);
    assert.match(stepRuleErrors([step(3), step(2)] as never, true, of, end).join(" "), /sesudah partai lahir/);
  });

  test("several checkpoints are allowed, but never the first step (T5)", () => {
    const of = (id: number) => ({ id, processes: ["Grading"], workstation_id: 1 });
    assert.deepEqual(stepRuleErrors([step(1), step(2, { is_checkpoint: true }), step(3, { is_checkpoint: true })] as never, true, of, null), []);
    assert.match(stepRuleErrors([step(1, { is_checkpoint: true }), step(2)] as never, true, of, null).join(" "), /pertama/);
    assert.deepEqual(stepRuleErrors([step(1), step(2, { is_checkpoint: true })] as never, true, of, null), []);
  });

  test("another line's routing is only data: a different order of the same Units is accepted", async () => {
    const other = await checkRoutingCollections({ line_id: f.line2, [STEPS_KEY]: JSON.stringify([step(f.mould), step(f.grade), step(f.pack)]) }, null);
    assert.deepEqual(other.errors, {});
  });

  test("a line has one active routing; older versions stay inactive (P347, amends P227)", async () => {
    const second = await checkRoutingCollections({ line_id: f.line, status: "Active", [STEPS_KEY]: JSON.stringify([step(f.grade)]) }, null);
    assert.match(second.errors.status ?? "", /sudah punya routing aktif/);
    const inactive = await checkRoutingCollections({ line_id: f.line, status: "Inactive", [STEPS_KEY]: JSON.stringify([step(f.grade)]) }, null);
    assert.deepEqual(inactive.errors, {});
    const row = await prisma.prdRouting.create({ data: { routing_code: `test.${key("R2")}`, routing_label: key("R2"), routing_name: "Uji", line_id: f.line, status: "Inactive", created_by: actor } });
    assert.equal(row.line_id, f.line);
    await assert.rejects(prisma.prdRouting.update({ where: { id: row.id }, data: { status: "Active" } }), "the database holds one active routing per line too");
  });
});

describe("Standard Cost versions", () => {
  test("a rate is 0 or more with at most six decimals, once per Unit (P281)", async () => {
    const grade = f.grade;
    const ok = await checkRateCollections({ _rates: JSON.stringify([{ unit_id: grade, rate: "182.8637" }, { unit_id: f.mould, rate: "0" }]) });
    assert.deepEqual(ok.errors, {});
    const bad = await checkRateCollections({ _rates: JSON.stringify([{ unit_id: grade, rate: "-1" }]) });
    assert.match(bad.errors._rates, /0 atau lebih/);
    const dup = await checkRateCollections({ _rates: JSON.stringify([{ unit_id: grade, rate: "1" }, { unit_id: grade, rate: "2" }]) });
    assert.match(dup.errors._rates, /sudah punya rate/);
  });

  test("a new version begins after the latest one (Line-Rate-Plan §3.3)", async () => {
    const latest = await prisma.prdRateVersion.findFirst({ orderBy: { effective_from: "desc" } });
    const day = latest ? latest.effective_from.toISOString().slice(0, 10) : null;
    if (!day) return; // nothing to begin after
    const same = await checkRateCollections({ _rates: "[]", effective_from: day });
    assert.match(same.errors.effective_from ?? "", /Harus sesudah/);
    const later = await checkRateCollections({ _rates: "[]", effective_from: "2999-12-31" });
    assert.equal(later.errors.effective_from, undefined);
  });

  test("a saved version has no edit and no toggle, for anyone", () => {
    const can = abilitiesFor("prd_rate_version", ["RATE_VERSION_VIEW", "RATE_VERSION_CREATE", "RATE_VERSION_EDIT", "RATE_VERSION_ACTIVATE", "RATE_VERSION_DEACTIVATE"]);
    assert.deepEqual(can, { create: true, edit: false, activate: false, deactivate: false });
  });

  test("saving a version makes it the one active; the closed one keeps its rates and its id (P226)", async () => {
    const save = async (tag: string, rate: string) => {
      // Far ahead, a day each: versions are one per day and must not take a real one's place.
      const v = await prisma.prdRateVersion.create({ data: { rate_code: `test.${key(tag)}`, rate_label: key(tag), rate_name: tag, effective_from: new Date(Date.UTC(2999, 0, Number(tag.slice(1)))), created_by: actor } });
      assert.equal(v.status, "Inactive", "born closed, made active by saving");
      await prisma.$transaction((tx) => writeRateCollections(tx, v.id, { rates: [{ unit_id: f.grade, rate }] }, actor));
      return v.id;
    };
    const first = await save("V1", "10");
    const second = await save("V2", "20");
    const rows = await prisma.prdRateVersion.findMany({ where: { status: "Active" } });
    assert.deepEqual(rows.map((r) => r.id), [second]);
    const old = await prisma.prdRateVersion.findUniqueOrThrow({ where: { id: first }, include: { lines: true } });
    assert.equal(old.status, "Inactive");
    assert.equal(old.lines[0].rate.toNumber(), 10);
    await assert.rejects(prisma.prdRateVersion.update({ where: { id: first }, data: { status: "Active" } }), /Unique constraint/);
  });
});

describe("BJL and No. Stok", () => {
  test("BJL can change until the Item has been in production, then it is locked", async () => {
    const p = await makeProductionFixture("BJL");
    try {
      assert.deepEqual(await checkItemBjl({ is_bjl: true }, p.material), {});
      const date = new Date();
      const src = await sourceOf("log_stock_issue", "SI/TEST");
      await prisma.$transaction((tx) =>
        enterProduction(tx, { lotId: p.lot, itemId: p.material, unitId: p.wsA, baseQty: 10, value: 10_000, date, source: src, actorId: p.actor })
      );
      assert.match((await checkItemBjl({ is_bjl: true }, p.material)).is_bjl, /sudah dipakai di produksi/);
      // Unchanged is never an error, locked or not.
      assert.deepEqual(await checkItemBjl({ is_bjl: false }, p.material), {});
    } finally {
      await p.teardown();
    }
  });

  test("one No. Stok is one stock: another item cannot take the number, an injection cannot reuse it", async () => {
    const uom = await prisma.refUom.findFirstOrThrow();
    const cat = await prisma.sysItemCategory.findFirstOrThrow({ where: { item_type: "Barang" } });
    const wh = await prisma.refWarehouse.create({ data: { warehouse_code: `test.${key("WH")}`, warehouse_label: key("WH"), warehouse_name: "Uji", created_by: actor } });
    const mk = (tag: string) =>
      prisma.mItem.create({
        data: { item_code: `test.${key(tag)}`, item_label: key(tag), item_name: tag, item_type: "Barang", category_id: cat.id, base_uom_id: uom.id, track_stock: true, created_by: actor },
      });
    const a = await mk("A");
    const b = await mk("B");
    const type = await prisma.sysDocType.findFirstOrThrow();
    const no = key("NS");
    try {
      await prisma.$transaction((tx) =>
        receiveStock(tx, { itemId: a.id, warehouseId: wh.id, lotNo: no, expiry: null, baseQty: "5", value: "5000", date: new Date(), source: { docTypeId: type.id, docId: 1, no: "X" }, actorId: actor })
      );
      await assert.rejects(
        prisma.$transaction((tx) =>
          receiveStock(tx, { itemId: b.id, warehouseId: wh.id, lotNo: no, expiry: null, baseQty: "5", value: "5000", date: new Date(), source: { docTypeId: type.id, docId: 2, no: "Y" }, actorId: actor })
        ),
        (e: unknown) => e instanceof InventoryRefusal && /satu nomor satu stok/.test(e.message)
      );
      await assert.rejects(
        injectStock([{ itemId: a.id, warehouseId: wh.id, lotNo: no, expiry: null, qty: "1", value: "1000", date: new Date() }], actor),
        (e: unknown) => e instanceof InventoryRefusal && /sudah ada/.test(e.message)
      );
    } finally {
      const ids = [a.id, b.id];
      await prisma.logStockLedger.deleteMany({ where: { item_id: { in: ids } } });
      await prisma.logStockBalance.deleteMany({ where: { item_id: { in: ids } } });
      await prisma.logStockValuationLedger.deleteMany({ where: { item_id: { in: ids } } });
      await prisma.logStockValuationBalance.deleteMany({ where: { item_id: { in: ids } } });
      await prisma.logStockTracking.deleteMany({ where: { item_id: { in: ids } } });
      await prisma.mItem.deleteMany({ where: { id: { in: ids } } });
      await prisma.refWarehouse.delete({ where: { id: wh.id } });
    }
  });
});
