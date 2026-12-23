import test, { after, before, describe } from "node:test";
import assert from "node:assert/strict";

import { CHECKS } from "../scripts/reconcile";
import { openCashBankBook } from "../src/lib/erp/cash-bank";
import { createDeliveryNote, transitionDeliveryNote } from "../src/lib/erp/delivery-note";
import { MAKLOON_GOODS_REFUSED } from "../src/lib/erp/inventory";
import { getMakloonClosePage, runMakloonClose } from "../src/lib/erp/makloon-close";
import { createMakloonCostPayment, transitionMakloonCostPayment } from "../src/lib/erp/makloon-cost-payment";
import { createMakloonIssue, transitionMakloonIssue } from "../src/lib/erp/makloon-issue";
import { createMakloonReceipt, transitionMakloonReceipt } from "../src/lib/erp/makloon-receipt";
import { createRedelivery, transitionRedelivery } from "../src/lib/erp/sales-redelivery";
import { createStockIssue } from "../src/lib/erp/stock-issue";
import { CASH_BANK_SUBCATEGORY } from "../src/lib/erp/records";
import { FIXTURE_PREFIX, cleanupFiscalYear, cleanupFixtures, cleanupStock, disconnect, makeAccount, makePartner, openFiscalYear, prisma, stockIn, systemUserId } from "./helpers";

/**
 * Makloon over two fiscal periods (Makloon-Plan.md step 7), June and July 2018,
 * against figures worked by hand: material bought, used by two Kelompok HPP,
 * wages and electricity paid, finished goods received and partly sold, the
 * close with WIP Akhir in part; July opens on June's WIP Akhir and stock. Then
 * every Makloon check of `db:reconcile` is proven to catch a tampered row.
 */

const stamp = String(Date.now() % 100000);
const key = (s: string) => `${FIXTURE_PREFIX}${s}${stamp}`;
const f = {} as Record<string, number>;
const docs = { receipt: [] as number[], issue: [] as number[], pay: [] as number[], redelivery: [] as number[], dn: [] as number[] };
const SETTINGS = ["inventory_account", "cogs_account", "goods_delivered_account", "makloon_bop_applied_account"] as const;
const saved: Record<string, string | null> = {};
const JUNE = { day: "2018-06-15", sale: "2018-06-20" };
const JULY = { day: "2018-07-10", sale: "2018-07-20" };
const day = (d: string) => new Date(`${d}T00:00:00Z`);
const periodOf = async (d: string) => (await prisma.accFiscalPeriod.findFirstOrThrow({ where: { start_date: { lte: day(d) }, end_date: { gte: day(d) } } })).id;

async function issue(date: string, group: number, bookQty: number, qty: number) {
  const r = await createMakloonIssue({ issue_date: date, warehouse_id: f.wh, hpp_group_id: group, note: "" }, [{ item_id: f.material, tracking_no: key("BHN"), location_id: null, stock_status_id: f.available, book_qty: bookQty, base_qty: qty }], f.actor);
  assert.ok(r.ok, JSON.stringify(r));
  docs.issue.push(r.id);
  return r.id;
}
async function receive(date: string, item: number, qty: number) {
  const r = await createMakloonReceipt({ receipt_date: date, warehouse_id: f.wh, note: "" }, [{ item_id: item, base_qty: qty, tracking_no: "", expiry_date: "", location_id: null, stock_status_id: f.available }], f.actor);
  assert.ok(r.ok, JSON.stringify(r));
  docs.receipt.push(r.id);
  assert.ok((await transitionMakloonReceipt(r.id, "step", f.actor)).ok);
  return (await prisma.mklReceiptLine.findFirstOrThrow({ where: { receipt_id: r.id } })).tracking_id!;
}
async function pay(date: string, lines: [number, number][]) {
  const r = await createMakloonCostPayment({ payment_date: date, cash_bank_id: f.bank, payee_name: "", reference_no: "", note: "", fee_amount: 0 }, lines.map(([cost_type_id, amount]) => ({ cost_type_id, description: "", amount })), f.actor);
  assert.ok(r.ok, JSON.stringify(r));
  docs.pay.push(r.id);
  assert.ok((await transitionMakloonCostPayment(r.id, "step", f.actor)).ok);
}
/** A sale of finished goods: a Pengajuan Pengiriman Kembali shipped by its Delivery Note, which the close counts as sold (SR30). */
async function sell(date: string, lots: [number, number][]) {
  const qty = lots.reduce((s, [, q]) => s + q, 0);
  const p = await createRedelivery({ customer_id: f.customer, redelivery_date: date, ship_date: date, address_id: f.address, return_ref: "uji", note: "" }, [{ item_id: f.fgA, qty, note: "" }], f.actor);
  assert.ok(p.ok, JSON.stringify(p));
  docs.redelivery.push(p.id);
  assert.ok((await transitionRedelivery(p.id, "submit", f.actor)).ok);
  assert.ok((await transitionRedelivery(p.id, "approve", f.actor)).ok);
  const lineId = (await prisma.salRedeliveryLine.findFirstOrThrow({ where: { redelivery_id: p.id } })).id;
  const dn = await createDeliveryNote(
    { purpose: "return_redelivery", source_doc_id: p.id, warehouse_id: f.wh, dn_date: date, vehicle_no: "", driver_name: "", note: "" },
    [{ source_doc_line_id: lineId, qty, note: "", picks: lots.map(([tracking_id, base_qty]) => ({ tracking_id, location_id: null, base_qty })) }],
    f.actor
  );
  assert.ok(dn.ok, JSON.stringify(dn));
  docs.dn.push(dn.id);
  const posted = await transitionDeliveryNote(dn.id, "post", f.actor);
  assert.ok(posted.ok, JSON.stringify(posted));
  return dn.id;
}

before(async () => {
  f.year = await openFiscalYear(day(JUNE.day));
  f.actor = await systemUserId();
  f.june = await periodOf(JUNE.day);
  f.july = await periodOf(JULY.day);
  f.pcs = (await prisma.refUom.create({ data: { uom_code: `test.${key("PCS")}`, uom_label: key("PCS"), uom_name: "Pcs", created_by: f.actor } })).id;
  f.kg = (await prisma.refUom.create({ data: { uom_code: `test.${key("KG")}`, uom_label: key("KG"), uom_name: "Kg", created_by: f.actor } })).id;
  for (const k of ["wipA", "wipB", "inv", "fgInv"]) f[k] = await makeAccount({ subcategoryLabel: "1.1.5" });
  for (const k of ["hppA", "hppB", "bop", "gaji", "listrik", "cogs"]) f[k] = await makeAccount({ subcategoryLabel: "5.1.1" });
  for (const s of SETTINGS) saved[s] = (await prisma.sysSetting.findUnique({ where: { setting_key: s } }))?.setting_value ?? null;
  const put = (k: string, v: number) => prisma.sysSetting.upsert({ where: { setting_key: k }, update: { setting_value: String(v) }, create: { setting_key: k, setting_value: String(v), updated_by: f.actor } });
  await put("inventory_account", f.inv);
  await put("cogs_account", f.cogs);
  await put("goods_delivered_account", await makeAccount({ subcategoryLabel: "1.1.5", partnerCategoryLabel: "Customer" }));
  await put("makloon_bop_applied_account", f.bop);
  const group = async (l: string, wip: number, hpp: number) =>
    (await prisma.mklHppGroup.create({ data: { hpp_group_code: `test.${key(l)}`, hpp_group_label: key(l), hpp_group_name: l, uom_id: f.pcs, wip_account_id: wip, hpp_account_id: hpp, created_by: f.actor } })).id;
  f.gA = await group("GA", f.wipA, f.hppA);
  f.gB = await group("GB", f.wipB, f.hppB);
  const cat = async (label: string) => (await prisma.sysItemCategory.findUniqueOrThrow({ where: { category_label: label } })).id;
  const item = async (l: string, category: string, uom: number, g: number | null) =>
    (
      await prisma.mItem.create({
        data: { item_code: `test.${key(l)}`, item_label: key(l), item_name: l, item_type: "Barang", category_id: await cat(category), base_uom_id: uom, track_stock: true, can_sell: g !== null, is_makloon_fg: g !== null, mkl_hpp_group_id: g, created_by: f.actor },
      })
    ).id;
  f.fgA = await item("FGA", "BRG-JADI", f.pcs, f.gA);
  f.fgB = await item("FGB", "BRG-JADI", f.pcs, f.gB);
  f.material = await item("BAHAN", "BHN-BAKU", f.kg, null);
  f.wh = (await prisma.refWarehouse.create({ data: { warehouse_code: `test.${key("W")}`, warehouse_label: key("W"), warehouse_name: "Gudang Makloon", created_by: f.actor } })).id;
  // Bought: 100 kg at Rp 10.000 per kg.
  await stockIn(f.material, f.wh, key("BHN"), 100, 1_000_000, null, "2018-06-01");
  f.available = (await prisma.sysStockStatus.findUniqueOrThrow({ where: { status_label: "TERSEDIA" } })).id;
  const idr = (await prisma.refCurrency.findFirstOrThrow({ where: { currency_label: "IDR" } })).id;
  f.bank = (
    await prisma.mCashBank.create({
      data: { cash_bank_code: `test.${key("B")}`, cash_bank_label: key("B"), cash_bank_name: "Bank Uji", cash_bank_type: "Bank", currency_id: idr, account_id: await makeAccount({ subcategoryLabel: CASH_BANK_SUBCATEGORY }), created_by: f.actor },
    })
  ).id;
  await openCashBankBook(prisma, { cashBankId: f.bank, openingBalance: 10_000_000, rate: 1, date: "2018-06-01", actorId: f.actor });
  const costType = async (l: string, account: number) =>
    (await prisma.mklCostType.create({ data: { cost_type_code: `test.${key(l)}`, cost_type_label: key(l), cost_type_name: l, expense_account_id: account, created_by: f.actor } })).id;
  f.ctGaji = await costType("GAJI", f.gaji);
  f.ctListrik = await costType("LISTRIK", f.listrik);
  f.customer = await makePartner({ categoryLabel: "Customer" });
  const village = await prisma.sysRegionVillage.findFirstOrThrow({ orderBy: { code: "asc" } });
  f.address = (await prisma.mPartnerAddress.create({ data: { partner_id: f.customer, village_id: village.id, street: "Gudang Customer", created_by: f.actor } })).id;
});

after(async () => {
  const periods = [f.june, f.july];
  const closes = await prisma.mklClose.findMany({ where: { fiscal_period_id: { in: periods } }, select: { id: true } });
  await prisma.auditLog.deleteMany({ where: { entity_key: "mkl_close", row_id: { in: closes.map((c) => c.id) } } });
  await prisma.mklClose.deleteMany({ where: { fiscal_period_id: { in: periods } } });
  await prisma.accFiscalPeriodLock.deleteMany({ where: { period_id: { in: periods } } });
  await prisma.accFiscalPeriod.updateMany({ where: { id: { in: periods } }, data: { makloon_closed_at: null, makloon_closed_by: null } });
  await prisma.logDeliveryNoteTracking.deleteMany({ where: { line: { delivery_note_id: { in: docs.dn } } } });
  await prisma.logDeliveryNoteLine.deleteMany({ where: { delivery_note_id: { in: docs.dn } } });
  await prisma.logDeliveryNote.deleteMany({ where: { id: { in: docs.dn } } });
  await prisma.salRedeliveryLine.deleteMany({ where: { redelivery_id: { in: docs.redelivery } } });
  await prisma.salRedelivery.deleteMany({ where: { id: { in: docs.redelivery } } });
  for (const [table, ids] of [["mkl_receipt", docs.receipt], ["mkl_issue", docs.issue], ["mkl_cost_payment", docs.pay], ["log_delivery_note", docs.dn], ["sal_return_redelivery", docs.redelivery]] as const)
    await prisma.auditLog.deleteMany({ where: { entity_key: table, row_id: { in: ids } } });
  await prisma.mklReceipt.deleteMany({ where: { id: { in: docs.receipt } } });
  await prisma.mklIssue.deleteMany({ where: { id: { in: docs.issue } } });
  await prisma.mklCostPayment.deleteMany({ where: { id: { in: docs.pay } } });
  await prisma.cashBankLedger.deleteMany({ where: { cash_bank_id: f.bank } });
  await prisma.cashBankPeriod.deleteMany({ where: { cash_bank_id: f.bank } });
  await prisma.cashBankBalance.deleteMany({ where: { cash_bank_id: f.bank } });
  await prisma.mCashBank.deleteMany({ where: { id: f.bank } });
  await prisma.mklCostType.deleteMany({ where: { id: { in: [f.ctGaji, f.ctListrik] } } });
  await cleanupStock([f.fgA, f.fgB, f.material]);
  await prisma.mItem.deleteMany({ where: { id: { in: [f.fgA, f.fgB, f.material] } } });
  await prisma.mklHppGroup.deleteMany({ where: { id: { in: [f.gA, f.gB] } } });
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

const glBalance = async (account: number, upTo: string) => {
  const rows = await prisma.accJournalLine.findMany({ where: { account_id: account, journal: { status: "Posted", posting_date: { lte: day(upTo) } } }, select: { debit_amount: true, kredit_amount: true } });
  return rows.reduce((s, l) => s + l.debit_amount.toNumber() - l.kredit_amount.toNumber(), 0);
};

describe("Makloon over June and July 2018", () => {
  test("June: two groups, wages and electricity, goods received and part sold, closed with WIP Akhir in part", async () => {
    // Group A takes 30 kg (Rp 300.000), group B 20 kg (Rp 200.000).
    assert.ok((await transitionMakloonIssue(await issue(JUNE.day, f.gA, 100, 30), "step", f.actor)).ok);
    assert.ok((await transitionMakloonIssue(await issue(JUNE.day, f.gB, 70, 20), "step", f.actor)).ok);
    await pay(JUNE.day, [[f.ctGaji, 300_000], [f.ctListrik, 100_000]]);
    f.lotA1 = await receive(JUNE.day, f.fgA, 100);
    await receive(JUNE.day, f.fgB, 60);
    const dn = await sell(JUNE.sale, [[f.lotA1, 40]]);
    assert.equal((await prisma.logDeliveryNote.findUniqueOrThrow({ where: { id: dn } })).journal_id, null, "a Barang Jadi Makloon leaves with no journal");

    const done = await runMakloonClose(f.june, { [f.gA]: 100_000, [f.gB]: 0 }, "hitung fisik 30/06", f.actor);
    assert.ok(done.ok, JSON.stringify(done));
    const close = await prisma.mklClose.findUniqueOrThrow({ where: { fiscal_period_id: f.june }, include: { lines: true, items: true } });
    const line = (g: number) => close.lines.find((l) => l.hpp_group_id === g)!;
    const n = (d: { toNumber(): number }) => d.toNumber();
    // A: used 300.000 − 100.000 = 200.000; BOP 400.000 by 100 : 60 → 250.000 : 150.000.
    assert.deepEqual([n(line(f.gA).base_material_amount), n(line(f.gA).base_bop_amount), n(line(f.gA).base_cost_amount)], [200_000, 250_000, 450_000]);
    assert.deepEqual([n(line(f.gB).base_material_amount), n(line(f.gB).base_bop_amount), n(line(f.gB).base_cost_amount)], [200_000, 150_000, 350_000]);
    // A sold 40 of 100 at Rp 450.000 → HPP 180.000, 60 left at 270.000.
    const a = close.items.find((i) => i.item_id === f.fgA)!;
    assert.deepEqual([n(a.base_hpp_amount), n(a.end_qty), n(a.base_end_amount)], [180_000, 60, 270_000]);
    assert.equal(await glBalance(f.wipA, "2018-06-30"), 100_000, "WIP A in the GL = WIP Akhir");
    assert.equal(await glBalance(f.wipB, "2018-06-30"), 0);
    assert.equal(await glBalance(f.bop, "2018-06-30"), -400_000);
    assert.equal(await glBalance(f.hppA, "2018-06-30"), 180_000);
    const pool = await prisma.logStockValuationBalance.findFirstOrThrow({ where: { item_id: f.fgA } });
    assert.deepEqual([n(pool.qty_balance), n(pool.value_balance)], [60, 270_000]);
  });

  test("a Makloon document dated in closed June is refused, and a Stock Issue of a Barang Jadi Makloon at all", async () => {
    const late = await issue(JUNE.day, f.gA, 50, 1);
    const refused = await transitionMakloonIssue(late, "step", f.actor);
    assert.ok(!refused.ok && /ditutup HPP Makloon/.test(refused.errors._form), JSON.stringify(refused));
    assert.ok((await transitionMakloonIssue(late, "cancel", f.actor, "uji")).ok);
    const si = await createStockIssue({ purpose: "disposal", warehouse_id: f.wh, unit_id: null, issue_date: JULY.day, note: "uji" }, [{ item_id: f.fgA, qty: 1, note: "", picks: [{ tracking_id: f.lotA1, location_id: null, qty: 1 }] }], f.actor);
    assert.ok(!si.ok && Object.values(si.errors).some((e) => e.includes(MAKLOON_GOODS_REFUSED)), JSON.stringify(si));
  });

  test("July opens on June's WIP Akhir and stock, and closes against them", async () => {
    // A takes 10 kg more (Rp 100.000); electricity Rp 50.000; 40 received; 50 sold.
    assert.ok((await transitionMakloonIssue(await issue(JULY.day, f.gA, 50, 10), "step", f.actor)).ok);
    await pay(JULY.day, [[f.ctListrik, 50_000]]);
    const lotA2 = await receive(JULY.day, f.fgA, 40);
    await sell(JULY.sale, [[f.lotA1, 50]]);

    const page = await getMakloonClosePage(f.july);
    const g = page!.inputs.groups.find((x) => x.id === f.gA)!;
    assert.deepEqual([g.wipOpen, g.issued], [100_000, 100_000], "WIP awal = June's WIP Akhir");
    const it = page!.inputs.items.find((i) => i.id === f.fgA)!;
    assert.deepEqual([it.openQ, it.openV, it.prod, it.sold], [60, 270_000, 40, 50]);

    const done = await runMakloonClose(f.july, { [f.gA]: 0 }, "habis terpakai", f.actor);
    assert.ok(done.ok, JSON.stringify(done));
    const close = await prisma.mklClose.findUniqueOrThrow({ where: { fiscal_period_id: f.july }, include: { items: true } });
    // Used 200.000 + BOP 50.000 = 250.000; available 100 at 520.000 (the average carries June's); 50 sold → HPP 260.000.
    const a = close.items.find((i) => i.item_id === f.fgA)!;
    assert.deepEqual([a.base_cost_amount.toNumber(), a.base_hpp_amount.toNumber(), a.end_qty.toNumber(), a.base_end_amount.toNumber()], [250_000, 260_000, 50, 260_000]);
    assert.equal(await glBalance(f.wipA, "2018-07-31"), 0);
    assert.ok(lotA2);
  });

  test("every Makloon check of db:reconcile agrees, and catches a tampered row", async () => {
    const checks = CHECKS.filter((c) => c.area === "makloon");
    assert.equal(checks.length, 9);
    const rows = (tx: typeof prisma | Parameters<Parameters<typeof prisma.$transaction>[0]>[0], i: number) => tx.$queryRawUnsafe(checks[i].sql) as Promise<unknown[]>;
    const baseline = await Promise.all(checks.map((_, i) => rows(prisma, i).then((r) => r.length)));
    const juneIssue = docs.issue[0];
    const juneReceipt = docs.receipt[0];
    const juneClose = (await prisma.mklClose.findUniqueOrThrow({ where: { fiscal_period_id: f.june } })).id;
    const tampers: string[] = [
      `UPDATE mkl_issue SET base_cost_amount = base_cost_amount + 1 WHERE id = ${juneIssue}`,
      `UPDATE mkl_receipt_line SET base_qty = base_qty + 1 WHERE receipt_id = ${juneReceipt}`,
      `UPDATE log_delivery_note_tracking SET base_cost_amount = 1 WHERE delivery_note_line_id IN (SELECT id FROM log_delivery_note_line WHERE delivery_note_id = ${docs.dn[0]})`,
      `UPDATE log_stock_valuation_ledger SET value_change = 1 WHERE item_id = ${f.fgB} AND source_doc_type_id = (SELECT id FROM sys_doc_type WHERE doc_table = 'mkl_receipt')`,
      `UPDATE mkl_cost_payment SET fee_amount = fee_amount + 1 WHERE id = ${docs.pay[0]}`,
      `UPDATE mkl_close_item SET base_end_amount = base_end_amount + 1 WHERE close_id = ${juneClose} AND item_id = ${f.fgA}`,
      `UPDATE mkl_close SET bop_amount = bop_amount + 1 WHERE id = ${juneClose}`,
      `UPDATE mkl_close_line SET base_wip_end_amount = base_wip_end_amount + 1, base_material_amount = base_material_amount - 1, base_cost_amount = base_cost_amount - 1 WHERE close_id = ${juneClose} AND hpp_group_id = ${f.gA}`,
      `UPDATE mkl_receipt SET received_at = now() + interval '1 day' WHERE id = ${juneReceipt}`,
    ];
    for (const [i, sql] of tampers.entries()) {
      await assert.rejects(
        prisma.$transaction(async (tx) => {
          await tx.$executeRawUnsafe(sql);
          const n = (await rows(tx, i)).length;
          assert.ok(n > baseline[i], `${checks[i].name} misses: ${sql}`);
          throw new Error("rollback");
        }),
        /rollback/
      );
    }
  });
});
