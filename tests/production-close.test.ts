import test, { after, before, describe } from "node:test";
import assert from "node:assert/strict";

import { receiveStock } from "../src/lib/erp/inventory";
import { postJournal } from "../src/lib/erp/journal";
import { closeFigures, splitActual, type CloseLineIn } from "../src/lib/erp/production-close-shape";
import { periodCostFigures, productionClosePreview, runProductionClose, uncostedPeriodRefusal } from "../src/lib/erp/production-close";
import { createCostBill, transitionCostBill } from "../src/lib/erp/production-cost-bill";
import { productionCostedRefusal } from "../src/lib/erp/production-period";
import { sendInTransit, takeFromBucket } from "../src/lib/erp/production-ledger";
import { FIXTURE_PREFIX, cleanupFiscalYear, cleanupFixtures, disconnect, makeAccount, makePartner, openFiscalYear, prisma } from "./helpers";
import { enterProduction, makeProductionFixture, sourceOf, type ProductionFixture } from "./production-helpers";

/**
 * Penutupan Biaya Produksi (P426, Closing-Produksi-Plan.md §4–§6): the plan's own example, two Lines in
 * June 2017, worked by hand; what the close journals, stores and locks, and what it leaves open.
 */

const D = (d: string) => new Date(`${d}T00:00:00Z`);
const IN = "2017-06-15";
const END = "2017-06-30";
const JULY = "2017-07-10";
const KEYS = ["production_absorbed_account", "production_variance_account", "production_cost_payable_account"] as const;
let f: ProductionFixture;
const ids = {} as Record<string, number>;
const saved: Record<string, string | null> = {};
const bills: number[] = [];
const issues: number[] = [];
const journals: number[] = [];

const inLine = (over: Partial<CloseLineIn>): CloseLineIn => ({ lineId: 1, label: "L", name: "L", issued: 0, aux: 0, standard: 0, scrap: 0, returned: 0, output: 0, outputQty: 0, uomId: 1, uom: "GR", ...over });

describe("the arithmetic", () => {
  test("the plan's example: two HPP per Line, the variance their difference × qty", () => {
    const r = closeFigures(
      [inLine({ lineId: 1, issued: 950_000, aux: 50_000, standard: 260_000, output: 945_000, outputQty: 600 }), inLine({ lineId: 2, issued: 500_000, standard: 130_000, output: 630_000, outputQty: 400 })],
      [{ accountId: 9, label: "", name: "", amount: 420_000 }]
    );
    assert.deepEqual(r.lines.map((l) => [l.material, l.unfinished, l.hppStandard, l.actual, l.variance, l.hppActual]), [[1_000_000, 315_000, 1_575, 280_000, 20_000, 965_000 / 600], [500_000, 0, 1_575, 140_000, 10_000, 1_600]]);
    for (const l of r.lines) assert.ok(Math.abs((l.hppActual! - l.hppStandard!) * l.outputQty - l.variance) < 1e-6);
    assert.deepEqual([r.standard, r.actual, r.variance], [390_000, 420_000, 30_000]);
  });

  test("shares add up to the cost, a fraction stays with the heaviest, and less cost than standard is a gain", () => {
    const s = splitActual(100.25, [{ standard: 1 }, { standard: 1 }, { standard: 2 }]);
    assert.deepEqual(s.map((x) => x.actual), [25, 25, 50.25]);
    const r = closeFigures([inLine({ standard: 300 })], [{ accountId: 9, label: "", name: "", amount: 250 }]);
    assert.equal(r.variance, -50);
    assert.equal(r.lines[0].hppStandard, null, "no output, no HPP");
  });

  test("cost with no standard to share it by is one row without a Line", () => {
    const r = closeFigures([inLine({ issued: 100 })], [{ accountId: 9, label: "", name: "", amount: 70 }]);
    assert.deepEqual(r.lines.map((l) => [l.lineId, l.variance]), [[1, 0], [null, 70]]);
  });
});

/** What a production posting told the ERP, as its message leaves it; the document itself is not under test. */
async function posted(line: number, amount: number, aux = 0, scrap = 0) {
  await prisma.connectPrdPosting.create({
    data: {
      source_doc_type_id: ids.type, source_doc_id: line, source_no: f.key("POST"), posting_date: D(IN), description: "uji", line_id: line, base_aux_amount: aux, base_scrap_amount: scrap,
      costs: { create: [{ unit_id: f.wsA, rate_version_id: ids.version, tracking_no: f.key("L1"), line_id: line, base_qty: amount / 10, rate: 10, base_process_amount: amount }] },
    },
  });
}
async function sent(line: number, qty: number, value: number, purpose = "finish_goods") {
  const no = `${f.key("BFG")}-${issues.length}`;
  const r = await prisma.connectPrdIssue.create({
    data: { issue_no: no, purpose, issue_date: D(IN), unit_id: f.wsB, warehouse_id: f.warehouse, lines: { create: [{ seq: 1, item_id: f.product, tracking_no: no, base_qty: qty, base_cost_amount: value, line_id: line }] } },
  });
  issues.push(r.id);
}
async function bill(date: string, amount: number) {
  const r = await createCostBill({ bill_date: date, partner_id: ids.supplier, supplier_ref: "", due_date: date, description: "Upah", note: "" }, [{ cost_type_id: ids.costType, amount }], f.actor);
  assert.ok(r.ok, JSON.stringify(r));
  bills.push(r.id);
  return r.id;
}

before(async () => {
  ids.year = await openFiscalYear(D(IN));
  f = await makeProductionFixture("PC");
  const at = async (d: string) => (await prisma.accFiscalPeriod.findFirstOrThrow({ where: { start_date: { lte: D(d) }, end_date: { gte: D(d) } } })).id;
  ids.june = await at(IN);
  ids.july = await at(JULY);
  ids.type = (await prisma.sysDocType.findFirstOrThrow({ where: { doc_table: "prd_assign" } })).id;
  ids.line2 = (await prisma.prdLine.create({ data: { line_code: `test.${f.key("L2")}`, line_label: f.key("ZL2"), line_name: "Line Dua", created_by: f.actor } })).id;
  ids.version = (await prisma.prdRateVersion.create({ data: { rate_code: `test.${f.key("V")}`, rate_label: f.key("V"), rate_name: "Uji", effective_from: D("2017-01-01"), status: "Inactive", created_by: f.actor } })).id;
  for (const k of KEYS) saved[k] = (await prisma.sysSetting.findUnique({ where: { setting_key: k } }))?.setting_value ?? null;
  ids.absorbed = await makeAccount({ subcategoryLabel: "5.1.1" });
  ids.variance = await makeAccount({ subcategoryLabel: "5.1.1" });
  ids.expense = await makeAccount({ subcategoryLabel: "5.1.1" });
  ids.payable = await makeAccount({ subcategoryLabel: "2.1.3", normalBalance: "Kredit" });
  for (const [k, v] of [[KEYS[0], ids.absorbed], [KEYS[1], ids.variance], [KEYS[2], ids.payable]] as const)
    await prisma.sysSetting.upsert({ where: { setting_key: k }, update: { setting_value: String(v) }, create: { setting_key: k, setting_value: String(v), updated_by: f.actor } });
  ids.costType = (await prisma.accCostType.create({ data: { cost_type_code: `test.${f.key("CT")}`, cost_type_label: f.key("CT"), cost_type_name: "Upah", expense_account_id: ids.expense, created_by: f.actor } })).id;
  ids.supplier = await makePartner({ categoryLabel: "Supplier" });

  // June 2017: 950.000 and 500.000 of material sent, standard cost 260.000 and 130.000, 600 gr and 400 gr made.
  for (const [n, [line, value]] of ([[f.line, 950_000], [ids.line2, 500_000]] as const).entries())
    await prisma.logStockIssue.create({ data: { issue_no: `${f.key("SI")}-${n}`, issue_date: D(IN), status: "Received", purpose: "production_issue", warehouse_id: f.warehouse, unit_id: f.wsA, line_id: line, base_cost_amount: value, created_by: f.actor } });
  await posted(f.line, 260_000, 50_000);
  await posted(ids.line2, 130_000);
  await sent(f.line, 600, 945_000);
  await sent(ids.line2, 400, 630_000);
});

after(async () => {
  const closes = (await prisma.prdCostClose.findMany({ where: { fiscal_period_id: { in: [ids.june, ids.july] } }, select: { id: true } })).map((c) => c.id);
  await prisma.auditLog.deleteMany({ where: { entity_key: "prd_cost_close", row_id: { in: closes } } });
  await prisma.prdCostClose.deleteMany({ where: { id: { in: closes } } });
  await prisma.accFiscalPeriodLock.deleteMany({ where: { period_id: { in: [ids.june, ids.july] } } });
  await prisma.accFiscalPeriod.updateMany({ where: { id: { in: [ids.june, ids.july] } }, data: { production_costed_at: null, production_costed_by: null } });
  await prisma.accJournalLine.deleteMany({ where: { journal_id: { in: journals } } });
  await prisma.accJournal.deleteMany({ where: { id: { in: journals } } });
  await prisma.auditLog.deleteMany({ where: { entity_key: "prd_cost_bill", row_id: { in: bills } } });
  await prisma.prdCostBill.deleteMany({ where: { id: { in: bills } } });
  await prisma.connectPrdIssueLine.deleteMany({ where: { prd_issue_id: { in: issues } } });
  await prisma.connectPrdIssue.deleteMany({ where: { id: { in: issues } } });
  await prisma.connectPrdPostingCost.deleteMany({ where: { rate_version_id: { in: [ids.version] } } });
  await prisma.connectPrdPosting.deleteMany({ where: { source_no: { in: [f.key("POST")] } } });
  await prisma.logStockIssue.deleteMany({ where: { issue_no: { in: [0, 1].map((n) => `${f.key("SI")}-${n}`) } } });
  await prisma.prdRateVersion.deleteMany({ where: { id: { in: [ids.version] } } });
  await prisma.accCostType.deleteMany({ where: { id: { in: [ids.costType] } } });
  await prisma.connectPrdUsage.deleteMany({ where: { source_table: "acc_fiscal_period", source_id: { in: [ids.june, ids.july] } } });
  for (const k of KEYS) {
    if (saved[k] === null) await prisma.sysSetting.deleteMany({ where: { setting_key: k } });
    else await prisma.sysSetting.update({ where: { setting_key: k }, data: { setting_value: saved[k] } });
  }
  await f.teardown();
  await prisma.prdLine.deleteMany({ where: { id: { in: [ids.line2] } } });
  await cleanupFixtures();
  await prisma.mPartner.deleteMany({ where: { id: { in: [ids.supplier] }, partner_code: { startsWith: `test.${FIXTURE_PREFIX}` } } });
  await cleanupFiscalYear();
  await disconnect();
});

describe("closing June 2017", () => {
  test("a Draft cost bill holds the close; the projection already shows the figures", async () => {
    ids.bill = await bill(IN, 420_000);
    const refused = await runProductionClose(ids.june, f.actor);
    assert.ok(!refused.ok && /masih Draft/.test(refused.errors._form), JSON.stringify(refused));
    assert.ok((await transitionCostBill(ids.bill, "post", f.actor)).ok);
    const p = (await periodCostFigures(ids.june))!;
    assert.equal(p.closed, false);
    assert.ok(p.checks!.every((c) => c.ok), JSON.stringify(p.checks));
    assert.deepEqual(p.figures.lines.map((l) => [l.lineId, l.material, l.standard, l.output, l.outputQty, l.actual, l.variance]), [
      [f.line, 1_000_000, 260_000, 945_000, 600, 280_000, 20_000],
      [ids.line2, 500_000, 130_000, 630_000, 400, 140_000, 10_000],
    ]);
    assert.deepEqual(p.units.map((u) => u.amount).sort((a, b) => a - b), [130_000, 260_000]);
    assert.match((await uncostedPeriodRefusal(ids.year)) ?? "", /belum ditutup biayanya/);
  });

  test("the preview writes nothing; the close journals the variance only, a row per Line", async () => {
    const preview = await productionClosePreview(ids.june, f.actor);
    assert.ok(preview.ok, JSON.stringify(preview));
    assert.equal(await prisma.prdCostClose.count({ where: { fiscal_period_id: ids.june } }), 0);
    const stockBefore = await prisma.logStockValuationLedger.count();
    const wipBefore = await prisma.prdLedger.count();

    const r = await runProductionClose(ids.june, f.actor);
    assert.ok(r.ok, JSON.stringify(r));
    const close = await prisma.prdCostClose.findUniqueOrThrow({ where: { fiscal_period_id: ids.june }, include: { lines: true, costs: true } });
    assert.match(close.close_no, /^PBP\/2017\/06\/\d{4}$/);
    journals.push(close.journal_id!);
    const j = await prisma.accJournal.findUniqueOrThrow({ where: { id: close.journal_id! }, include: { lines: { orderBy: { id: "asc" } } } });
    assert.equal(j.posting_date!.toISOString().slice(0, 10), END);
    const rows = j.lines.map((l) => [l.account_id, l.debit_amount.toNumber(), l.kredit_amount.toNumber()]);
    assert.deepEqual(rows, [[ids.variance, 20_000, 0], [ids.variance, 10_000, 0], [ids.absorbed, 0, 30_000]]);
    assert.deepEqual(preview.lines.map((l) => [l.debit, l.credit]), rows.map((x) => [x[1], x[2]]));
    assert.deepEqual([await prisma.logStockValuationLedger.count(), await prisma.prdLedger.count()], [stockBefore, wipBefore], "stock and WIP stay (CP7)");
    assert.deepEqual(close.costs.map((c) => [c.account_id, c.base_amount.toNumber()]), [[ids.expense, 420_000]]);
    assert.equal(close.lines.length, 2);
  });

  test("the closed period reads what was stored, cannot close twice, and the year no longer waits for it", async () => {
    const p = (await periodCostFigures(ids.june))!;
    assert.equal(p.closed, true);
    assert.deepEqual([p.figures.standard, p.figures.actual, p.figures.variance], [390_000, 420_000, 30_000]);
    assert.equal(p.figures.lines[0].hppStandard, 1_575);
    const again = await runProductionClose(ids.june, f.actor);
    assert.ok(!again.ok && /sudah ditutup biayanya/.test(again.errors._form));
    assert.equal(await uncostedPeriodRefusal(ids.year), null);
  });

  test("it locks production's documents and the cost accounts, not stock (CP9)", async () => {
    const s = await sourceOf("log_stock_issue", "SI-PC");
    assert.match((await productionCostedRefusal(prisma as never, IN)) ?? "", /tidak ada posting produksi/);
    await assert.rejects(prisma.$transaction((tx) => enterProduction(tx, { lotId: f.lot, itemId: f.material, unitId: f.wsA, baseQty: 1, value: 1, date: D(IN), source: s, actorId: f.actor })), /sudah ditutup biayanya/);

    const late = await bill(IN, 1_000);
    const refused = await transitionCostBill(late, "post", f.actor);
    assert.ok(!refused.ok && /sudah ditutup biayanya/.test(JSON.stringify(refused)), JSON.stringify(refused));
    const idr = (await prisma.refCurrency.findFirstOrThrow({ where: { currency_label: "IDR" } })).id;
    await assert.rejects(
      prisma.$transaction((tx) => postJournal(tx, { description: "uji", sourceDocTypeId: ids.type, sourceDocId: 1, postingDate: D(IN), actorId: f.actor, lines: [{ accountId: ids.absorbed, currencyId: idr, rate: 1, debit: 1, credit: 0, description: "uji" }, { accountId: ids.payable, currencyId: idr, rate: 1, debit: 0, credit: 1, description: "uji" }] })),
      /sudah ditutup biayanya/
    );

    await prisma.$transaction((tx) => receiveStock(tx, { itemId: f.byproduct, warehouseId: f.warehouse, lotNo: f.key("LATE"), expiry: null, baseQty: 1, value: 10, date: D(IN), source: s, actorId: f.actor }));
  });

  test("the warehouse may still take in, dated in the closed period, what production sent in it", async () => {
    const s = await sourceOf("prd_issue", "BFG-PC");
    const july = await prisma.$transaction((tx) => enterProduction(tx, { lotId: f.lot, itemId: f.material, unitId: f.wsA, baseQty: 5, value: 5_000, date: D(JULY), source: s, actorId: f.actor }));
    void july;
    const b = await prisma.prdBalance.findFirstOrThrow({ where: { tracking_id: f.lot, unit_id: f.wsA, qty_balance: { gt: 0 } } });
    const moved = await prisma.$transaction((tx) => sendInTransit(tx, { bucketId: b.id, baseQty: 5, date: D(JULY), source: s, actorId: f.actor, doc: s, fromPreparation: true }));
    const out = await prisma.$transaction((tx) => takeFromBucket(tx, { bucketId: moved.toBucketId, baseQty: 5, date: D(END), source: s, actorId: f.actor }));
    assert.equal(out.value, 5_000);
  });

  test("a period with a movement but no cost closes without a journal", async () => {
    const r = await runProductionClose(ids.july, f.actor);
    assert.ok(r.ok, JSON.stringify(r));
    const close = await prisma.prdCostClose.findUniqueOrThrow({ where: { fiscal_period_id: ids.july } });
    assert.deepEqual([close.journal_id, close.base_variance_amount.toNumber()], [null, 0]);
  });
});
