import test, { after, before, describe } from "node:test";
import assert from "node:assert/strict";

import { openCashBankBook } from "../src/lib/erp/cash-bank";
import { closeFigures, wipEndErrors } from "../src/lib/erp/makloon-close-shape";
import { getMakloonClosePage, makloonHppReport, runMakloonClose, unclosedMakloonPeriodRefusal } from "../src/lib/erp/makloon-close";
import { createMakloonCostPayment, transitionMakloonCostPayment } from "../src/lib/erp/makloon-cost-payment";
import { createMakloonIssue, transitionMakloonIssue } from "../src/lib/erp/makloon-issue";
import { createMakloonReceipt, transitionMakloonReceipt } from "../src/lib/erp/makloon-receipt";
import { lockedAccountRefusal } from "../src/lib/erp/period-lock";
import { CASH_BANK_SUBCATEGORY } from "../src/lib/erp/records";
import { FIXTURE_PREFIX, cleanupFiscalYear, cleanupFixtures, cleanupStock, disconnect, makeAccount, openFiscalYear, prisma, stockIn, systemUserId } from "./helpers";

/**
 * Penutupan HPP Makloon (Makloon-Plan.md step 5). The arithmetic as the
 * artifact's `figures`, then one whole period in March 2019: material issued,
 * goods received, costs paid, WIP Akhir typed, the close posted, the period locked.
 */

const g = (id: number, wipOpen: number, issued: number) => ({ id, label: `G${id}`, name: `Kelompok ${id}`, uomId: 1, uom: "PCS", active: true, wipOpen, issued });
const it = (id: number, groupId: number, o: Partial<{ openQ: number; openV: number; prod: number; sold: number }>) => ({ id, label: `I${id}`, name: `Item ${id}`, groupId, openQ: 0, openV: 0, prod: 0, sold: 0, ...o });

describe("the arithmetic of the close", () => {
  test("material used, BOP by quantity, cost per item, HPP at the average", () => {
    const f = closeFigures(
      [g(1, 100_000, 900_000), g(2, 0, 500_000)],
      [it(11, 1, { prod: 60, sold: 30 }), it(12, 1, { prod: 40 }), it(21, 2, { openQ: 10, openV: 50_000, prod: 100, sold: 110 })],
      [{ costTypeId: 1, label: "GAJI", name: "Gaji", amount: 1_000_000 }],
      { 1: 200_000, 2: 0 }
    );
    const [a, b] = f.rows;
    assert.deepEqual([a.avail, a.used, a.wipEnd, b.used], [1_000_000, 800_000, 200_000, 500_000]);
    // BOP by quantity produced: 100 vs 100.
    assert.deepEqual([a.bop, b.bop], [500_000, 500_000]);
    assert.equal(a.cost, 1_300_000);
    // Group 1's cost by item 60 : 40; item 11 sells half of its 60.
    assert.deepEqual(a.items.map((i) => [i.cost, i.hpp, i.endV]), [[780_000, 390_000, 390_000], [520_000, 0, 520_000]]);
    // Group 2 sells all it holds: HPP is the whole value, the pool ends at 0 · 0.
    assert.deepEqual([b.items[0].avV, b.items[0].hpp, b.items[0].endQ, b.items[0].endV], [1_050_000, 1_050_000, 0, 0]);
    assert.equal(f.cost, f.used + f.bop);
  });

  test("returns beyond sales lower HPP at the month's average (P398)", () => {
    const f = closeFigures([g(1, 0, 100_000)], [it(11, 1, { openQ: 10, openV: 0, prod: 10, sold: -2 })], [], { 1: 0 });
    assert.equal(f.items[0].hpp, -10_000);
    assert.deepEqual([f.items[0].endQ, f.items[0].endV], [22, 110_000]);
  });

  test("WIP Akhir is required where goods were made, and stays within what was available", () => {
    const f = closeFigures([g(1, 0, 100_000), g(2, 50_000, 0)], [it(11, 1, { prod: 5 })], []);
    assert.deepEqual(Object.keys(wipEndErrors(f)), ["1"], "a group without goods carries all of it");
    assert.match(wipEndErrors(closeFigures([g(1, 0, 100_000)], [it(11, 1, { prod: 5 })], [], { 1: 100_001 }))[1], /melebihi/);
  });
});

const stamp = String(Date.now() % 100000);
const key = (s: string) => `${FIXTURE_PREFIX}${s}${stamp}`;
const f = {} as Record<string, number>;
const docs = { receipt: [] as number[], issue: [] as number[], pay: [] as number[] };
const SETTINGS = ["inventory_account", "makloon_bop_applied_account"] as const;
const saved: Record<string, string | null> = {};
const MARCH = { day: "2019-03-15", end: "2019-03-31" };

before(async () => {
  f.year = await openFiscalYear(new Date(`${MARCH.day}T00:00:00Z`));
  f.actor = await systemUserId();
  f.period = (await prisma.accFiscalPeriod.findFirstOrThrow({ where: { start_date: { lte: new Date(`${MARCH.day}T00:00:00Z`) }, end_date: { gte: new Date(`${MARCH.day}T00:00:00Z`) } } })).id;
  f.pcs = (await prisma.refUom.create({ data: { uom_code: `test.${key("PCS")}`, uom_label: key("PCS"), uom_name: "Pcs", created_by: f.actor } })).id;
  f.kg = (await prisma.refUom.create({ data: { uom_code: `test.${key("KG")}`, uom_label: key("KG"), uom_name: "Kg", created_by: f.actor } })).id;
  f.wip = await makeAccount({ subcategoryLabel: "1.1.5" });
  f.hpp = await makeAccount({ subcategoryLabel: "5.1.1" });
  f.inv = await makeAccount({ subcategoryLabel: "1.1.5" });
  f.bop = await makeAccount({ subcategoryLabel: "5.1.1" });
  f.expense = await makeAccount({ subcategoryLabel: "5.1.1" });
  for (const s of SETTINGS) saved[s] = (await prisma.sysSetting.findUnique({ where: { setting_key: s } }))?.setting_value ?? null;
  const put = (k: string, v: number) => prisma.sysSetting.upsert({ where: { setting_key: k }, update: { setting_value: String(v) }, create: { setting_key: k, setting_value: String(v), updated_by: f.actor } });
  await put("inventory_account", f.inv);
  await put("makloon_bop_applied_account", f.bop);
  f.group = (
    await prisma.mklHppGroup.create({ data: { hpp_group_code: `test.${key("G")}`, hpp_group_label: key("G"), hpp_group_name: "Makloon Uji", uom_id: f.pcs, wip_account_id: f.wip, hpp_account_id: f.hpp, created_by: f.actor } })
  ).id;
  const cat = async (label: string) => (await prisma.sysItemCategory.findUniqueOrThrow({ where: { category_label: label } })).id;
  const item = async (l: string, category: string, uom: number, makloon: boolean) =>
    (
      await prisma.mItem.create({
        data: { item_code: `test.${key(l)}`, item_label: key(l), item_name: l, item_type: "Barang", category_id: await cat(category), base_uom_id: uom, track_stock: true, is_makloon_fg: makloon, mkl_hpp_group_id: makloon ? f.group : null, created_by: f.actor },
      })
    ).id;
  f.fg = await item("FG", "BRG-JADI", f.pcs, true);
  f.material = await item("BAHAN", "BHN-BAKU", f.kg, false);
  f.wh = (await prisma.refWarehouse.create({ data: { warehouse_code: `test.${key("W")}`, warehouse_label: key("W"), warehouse_name: "Gudang Makloon", created_by: f.actor } })).id;
  await stockIn(f.material, f.wh, key("BHN1"), 100, 1_000_000, null, "2019-03-01");
  f.available = (await prisma.sysStockStatus.findUniqueOrThrow({ where: { status_label: "TERSEDIA" } })).id;
  const idr = (await prisma.refCurrency.findFirstOrThrow({ where: { currency_label: "IDR" } })).id;
  const bank = await prisma.mCashBank.create({
    data: { cash_bank_code: `test.${key("B")}`, cash_bank_label: key("B"), cash_bank_name: "Bank Uji", cash_bank_type: "Bank", currency_id: idr, account_id: await makeAccount({ subcategoryLabel: CASH_BANK_SUBCATEGORY }), created_by: f.actor },
  });
  f.bank = bank.id;
  await openCashBankBook(prisma, { cashBankId: f.bank, openingBalance: 10_000_000, rate: 1, date: "2019-03-01", actorId: f.actor });
  f.costType = (
    await prisma.mklCostType.create({ data: { cost_type_code: `test.${key("CT")}`, cost_type_label: key("CT"), cost_type_name: "Gaji Produksi", expense_account_id: f.expense, created_by: f.actor } })
  ).id;

  const issue = await createMakloonIssue({ issue_date: MARCH.day, warehouse_id: f.wh, hpp_group_id: f.group, note: "" }, [{ item_id: f.material, tracking_no: key("BHN1"), location_id: null, stock_status_id: f.available, book_qty: 100, base_qty: 30 }], f.actor);
  assert.ok(issue.ok, JSON.stringify(issue));
  docs.issue.push(issue.id);
  assert.ok((await transitionMakloonIssue(issue.id, "step", f.actor)).ok);
  const receipt = await createMakloonReceipt({ receipt_date: MARCH.day, warehouse_id: f.wh, note: "" }, [{ item_id: f.fg, base_qty: 100, tracking_no: "", expiry_date: "", location_id: null, stock_status_id: f.available }], f.actor);
  assert.ok(receipt.ok, JSON.stringify(receipt));
  docs.receipt.push(receipt.id);
  assert.ok((await transitionMakloonReceipt(receipt.id, "step", f.actor)).ok);
  const pay = await createMakloonCostPayment({ payment_date: MARCH.day, cash_bank_id: f.bank, payee_name: "", reference_no: "", note: "", fee_amount: 0 }, [{ cost_type_id: f.costType, description: "", amount: 200_000 }], f.actor);
  assert.ok(pay.ok, JSON.stringify(pay));
  docs.pay.push(pay.id);
  assert.ok((await transitionMakloonCostPayment(pay.id, "step", f.actor)).ok);
});

after(async () => {
  const closes = await prisma.mklClose.findMany({ where: { fiscal_period_id: f.period }, select: { id: true } });
  await prisma.auditLog.deleteMany({ where: { entity_key: "mkl_close", row_id: { in: closes.map((c) => c.id) } } });
  await prisma.mklClose.deleteMany({ where: { fiscal_period_id: f.period } });
  for (const [table, ids] of [["mkl_receipt", docs.receipt], ["mkl_issue", docs.issue], ["mkl_cost_payment", docs.pay]] as const) await prisma.auditLog.deleteMany({ where: { entity_key: table, row_id: { in: ids } } });
  await prisma.mklReceipt.deleteMany({ where: { id: { in: docs.receipt } } });
  await prisma.mklIssue.deleteMany({ where: { id: { in: docs.issue } } });
  await prisma.mklCostPayment.deleteMany({ where: { id: { in: docs.pay } } });
  await prisma.cashBankLedger.deleteMany({ where: { cash_bank_id: f.bank } });
  await prisma.cashBankPeriod.deleteMany({ where: { cash_bank_id: f.bank } });
  await prisma.cashBankBalance.deleteMany({ where: { cash_bank_id: f.bank } });
  await prisma.mCashBank.deleteMany({ where: { id: f.bank } });
  await prisma.mklCostType.deleteMany({ where: { id: f.costType } });
  await cleanupStock([f.fg, f.material]);
  await prisma.mItem.deleteMany({ where: { id: { in: [f.fg, f.material] } } });
  await prisma.mklHppGroup.deleteMany({ where: { id: f.group } });
  await prisma.refWarehouse.deleteMany({ where: { id: f.wh } });
  await prisma.refUom.deleteMany({ where: { id: { in: [f.pcs, f.kg] } } });
  for (const s of SETTINGS) {
    if (saved[s] === null) await prisma.sysSetting.deleteMany({ where: { setting_key: s } });
    else await prisma.sysSetting.update({ where: { setting_key: s }, data: { setting_value: saved[s] } });
  }
  await cleanupFixtures();
  await cleanupFiscalYear();
  await disconnect();
});

describe("closing March 2019", () => {
  test("the page reads the period and its checklist passes", async () => {
    const page = await getMakloonClosePage(f.period);
    assert.ok(page && page.checks, "an open period has a checklist");
    assert.deepEqual(page.checks.filter((c) => !c.ok), []);
    assert.equal(page.state, "Siap Ditutup");
    const row = page.inputs.groups.find((x) => x.id === f.group)!;
    assert.deepEqual([row.wipOpen, row.issued], [0, 300_000]);
    assert.equal(page.inputs.items.find((i) => i.id === f.fg)!.prod, 100);
    // The report reads the open period as it stands, marked Sementara.
    const [open] = await makloonHppReport(f.period, f.period);
    assert.equal(open?.closed, false);
    assert.equal(open.figures.rows.find((r) => r.group.id === f.group)!.issued, 300_000);
    assert.equal(await unclosedMakloonPeriodRefusal(f.year), `Fiscal period ${(await prisma.accFiscalPeriod.findUniqueOrThrow({ where: { id: f.period } })).period_name} belum ditutup HPP Makloon.`);
  });

  test("a WIP Akhir beyond what was available, or none, is refused", async () => {
    const none = await runMakloonClose(f.period, {}, "hitung fisik", f.actor);
    assert.ok(!none.ok && /WIP Akhir wajib/.test(none.errors._form));
    const over = await runMakloonClose(f.period, { [f.group]: 300_001 }, "hitung fisik", f.actor);
    assert.ok(!over.ok && /melebihi/.test(over.errors._form));
    const noNote = await runMakloonClose(f.period, { [f.group]: 100_000 }, " ", f.actor);
    assert.ok(!noNote.ok && noNote.errors.note);
  });

  test("the close values the goods, writes its journal and locks the period", async () => {
    const preview = await runMakloonClose(f.period, { [f.group]: 100_000 }, "", f.actor, { dryRun: true });
    assert.ok(preview.ok && preview.journal?.length, JSON.stringify(preview));
    assert.equal(await prisma.mklClose.count({ where: { fiscal_period_id: f.period } }), 0, "the dry run writes nothing");

    const done = await runMakloonClose(f.period, { [f.group]: 100_000 }, "hitung fisik 31/03", f.actor);
    assert.ok(done.ok, JSON.stringify(done));
    const pool = await prisma.logStockValuationBalance.findUniqueOrThrow({ where: { item_id: f.fg } });
    // Used 300.000 − 100.000 = 200.000, plus BOP 200.000: the 100 goods are worth 400.000.
    assert.deepEqual([pool.qty_balance.toNumber(), pool.value_balance.toNumber()], [100, 400_000]);
    const close = await prisma.mklClose.findUniqueOrThrow({ where: { fiscal_period_id: f.period }, include: { lines: true } });
    const line = close.lines.find((l) => l.hpp_group_id === f.group)!;
    assert.deepEqual([line.base_material_amount.toNumber(), line.base_wip_end_amount.toNumber(), line.base_cost_amount.toNumber()], [200_000, 100_000, 400_000]);
    const journal = await prisma.accJournal.findUniqueOrThrow({ where: { id: close.journal_id! }, include: { lines: true } });
    const side = (account: number, k: "debit_amount" | "kredit_amount") => journal.lines.filter((l) => l.account_id === account).reduce((s, l) => s + l[k].toNumber(), 0);
    // Dr Persediaan (the goods' category) 400.000 / Cr WIP 200.000 · Cr BOP Makloon Dibebankan 200.000.
    assert.deepEqual([journal.lines.reduce((t, l) => t + l.debit_amount.toNumber(), 0), side(f.wip, "kredit_amount"), side(f.bop, "kredit_amount")], [400_000, 200_000, 200_000]);

    const page = await getMakloonClosePage(f.period);
    assert.equal(page?.state, "Ditutup");
    // Closed: the report reads what the close stored, WIP Akhir and goods value included.
    const [shut] = await makloonHppReport(f.period, f.period);
    const r = shut.figures.rows.find((x) => x.group.id === f.group)!;
    assert.deepEqual([shut.closed, r.wipEnd, r.used, r.cost], [true, 100_000, 200_000, 400_000]);
    assert.equal(shut.figures.items.find((i) => i.id === f.fg)!.endV + shut.figures.items.find((i) => i.id === f.fg)!.hpp, 400_000);
    assert.equal(await unclosedMakloonPeriodRefusal(f.year), null);
    assert.match((await lockedAccountRefusal("2019-03-20", [f.expense])) ?? "", /ditutup HPP Makloon/);
    assert.equal(await lockedAccountRefusal("2019-04-02", [f.expense]), null);
    const again = await runMakloonClose(f.period, { [f.group]: 100_000 }, "lagi", f.actor);
    assert.ok(!again.ok && /sudah ditutup/.test(again.errors._form));
  });

  test("nothing Makloon posts in the closed period", async () => {
    const issue = await createMakloonIssue({ issue_date: "2019-03-20", warehouse_id: f.wh, hpp_group_id: f.group, note: "" }, [{ item_id: f.material, tracking_no: key("BHN1"), location_id: null, stock_status_id: f.available, book_qty: 70, base_qty: 5 }], f.actor);
    assert.ok(issue.ok, JSON.stringify(issue));
    docs.issue.push(issue.id);
    const refused = await transitionMakloonIssue(issue.id, "step", f.actor);
    assert.ok(!refused.ok && /ditutup HPP Makloon/.test(refused.errors._form), JSON.stringify(refused));
    assert.ok((await transitionMakloonIssue(issue.id, "cancel", f.actor, "uji")).ok);
  });
});
