import test, { after, before, describe } from "node:test";
import assert from "node:assert/strict";

import { CHECKS } from "../scripts/reconcile";
import { createCustomerOrder, transitionCustomerOrder } from "../src/lib/erp/customer-order";
import { createSalesOrder, transitionSalesOrder } from "../src/lib/erp/sales-order";
import { createDeliveryOrder, transitionDeliveryOrder } from "../src/lib/erp/delivery-order";
import { createDeliveryNote, transitionDeliveryNote } from "../src/lib/erp/delivery-note";
import { createInvoice, transitionInvoice } from "../src/lib/erp/ar-invoice";
import { createCreditNote, transitionCreditNote } from "../src/lib/erp/ar-credit-note";
import { createSalesReturn, transitionSalesReturn } from "../src/lib/erp/sales-return";
import { createReceiptNote, transitionReceiptNote } from "../src/lib/erp/receipt-note";
import { SALES_RETURN } from "../src/lib/erp/receipt-note-workflow";
import { createRedelivery, transitionRedelivery } from "../src/lib/erp/sales-redelivery";
import { createQcInspection, transitionQcInspection } from "../src/lib/erp/qc-inspection";
import { createStockReceipt, receiveStockReceipt } from "../src/lib/erp/stock-receipt";
import { openCashBankBook } from "../src/lib/erp/cash-bank";
import { postJournal } from "../src/lib/erp/journal";
import { getMakloonClosePage, runMakloonClose } from "../src/lib/erp/makloon-close";
import { createMakloonCostPayment, transitionMakloonCostPayment } from "../src/lib/erp/makloon-cost-payment";
import { createMakloonIssue, transitionMakloonIssue } from "../src/lib/erp/makloon-issue";
import { createMakloonReceipt, transitionMakloonReceipt } from "../src/lib/erp/makloon-receipt";
import { CASH_BANK_SUBCATEGORY } from "../src/lib/erp/records";
import { createTaxDocsForInvoice } from "../src/lib/erp/tax-document";
import { FIXTURE_PREFIX, cleanupFiscalYear, cleanupFixtures, cleanupStock, disconnect, makeAccount, makePartner, openFiscalYear, prisma, stockIn, systemUserId } from "./helpers";

/**
 * One month of sales and Makloon end to end, March 2019, against figures worked
 * by hand (Script Penjelasan/Makloon/05): material used by two Kelompok HPP,
 * wages and electricity paid with a bank charge, a manual accrual on the wage
 * account, finished goods received, sold through the whole sales flow (PO
 * Customer → Sales Order → Delivery Order → Delivery Note → Invoice), part of a
 * sale returned, part of the return credited and the rest shipped again, a QC
 * Inspection, a Draft that blocks the close, the close, and every
 * `db:reconcile` check against its baseline. Then April and May probe the gaps
 * the month brought up; each probe asserts what the application does today.
 */

const stamp = String(Date.now() % 100000);
const key = (s: string) => `${FIXTURE_PREFIX}${s}${stamp}`;
const f = {} as Record<string, number>;
const SETTINGS = ["inventory_account", "cogs_account", "goods_delivered_account", "makloon_bop_applied_account", "receivable_account", "sales_revenue_account", "output_vat_account", "sales_return_account", "bank_charge_account", "stock_other_receipt_account"] as const;
const saved: Record<string, string | null> = {};
let savedCategory: { inventory_account_id: number | null; cogs_account_id: number | null } | null = null;
const day = (d: string) => new Date(`${d}T00:00:00Z`);
const periodOf = async (d: string) => (await prisma.accFiscalPeriod.findFirstOrThrow({ where: { start_date: { lte: day(d) }, end_date: { gte: day(d) } } })).id;
const n = (d: { toNumber(): number }) => d.toNumber();
let baseline: number[] = [];

async function issue(date: string, group: number, bookQty: number, qty: number, post = true) {
  const r = await createMakloonIssue({ issue_date: date, warehouse_id: f.wh, hpp_group_id: group, note: "" }, [{ item_id: f.material, tracking_no: key("BHN"), location_id: null, stock_status_id: f.available, book_qty: bookQty, base_qty: qty }], f.actor);
  assert.ok(r.ok, JSON.stringify(r));
  if (post) assert.ok((await transitionMakloonIssue(r.id, "step", f.actor)).ok);
  return r.id;
}
async function receive(date: string, lines: [number, number][]) {
  const r = await createMakloonReceipt({ receipt_date: date, warehouse_id: f.wh, note: "" }, lines.map(([item_id, base_qty]) => ({ item_id, base_qty, tracking_no: "", expiry_date: "", location_id: null, stock_status_id: f.available })), f.actor);
  assert.ok(r.ok, JSON.stringify(r));
  assert.ok((await transitionMakloonReceipt(r.id, "step", f.actor)).ok);
  const rows = await prisma.mklReceiptLine.findMany({ where: { receipt_id: r.id }, orderBy: { id: "asc" } });
  return rows.map((l) => l.tracking_id!);
}
/** Goods shipped again in place of returned ones: a Pengajuan Pengiriman Kembali and its Delivery Note `return_redelivery`. */
async function redeliver(date: string, item: number, lot: number, qty: number) {
  const p = await createRedelivery({ customer_id: f.customer, redelivery_date: date, ship_date: date, address_id: f.address, return_ref: "SR uji", note: "" }, [{ item_id: item, qty, note: "" }], f.actor);
  assert.ok(p.ok, JSON.stringify(p));
  assert.ok((await transitionRedelivery(p.id, "submit", f.actor)).ok);
  assert.ok((await transitionRedelivery(p.id, "approve", f.actor)).ok);
  const lineId = (await prisma.salRedeliveryLine.findFirstOrThrow({ where: { redelivery_id: p.id } })).id;
  const dn = await createDeliveryNote(
    { purpose: "return_redelivery", source_doc_id: p.id, warehouse_id: f.wh, dn_date: date, vehicle_no: "", driver_name: "", note: "" },
    [{ source_doc_line_id: lineId, qty, note: "", picks: [{ tracking_id: lot, location_id: null, base_qty: qty }] }],
    f.actor
  );
  assert.ok(dn.ok, JSON.stringify(dn));
  return { dnId: dn.id, posted: await transitionDeliveryNote(dn.id, "post", f.actor) };
}
const glBalance = async (account: number, upTo: string) => {
  const rows = await prisma.accJournalLine.findMany({ where: { account_id: account, journal: { status: "Posted", posting_date: { lte: day(upTo) } } }, select: { debit_amount: true, kredit_amount: true } });
  return rows.reduce((s, l) => s + l.debit_amount.toNumber() - l.kredit_amount.toNumber(), 0);
};
const checkRows = async () => Promise.all(CHECKS.map(async (c) => ((await prisma.$queryRawUnsafe(c.sql)) as unknown[]).length));

before(async () => {
  await purge();
  f.year = await openFiscalYear(day("2019-03-01"));
  f.actor = await systemUserId();
  f.march = await periodOf("2019-03-15");
  f.april = await periodOf("2019-04-15");
  f.may = await periodOf("2019-05-15");
  f.pcs = (await prisma.refUom.create({ data: { uom_code: `test.${key("PCS")}`, uom_label: key("PCS"), uom_name: "Pcs Makloon", created_by: f.actor } })).id;
  f.kg = (await prisma.refUom.create({ data: { uom_code: `test.${key("KG")}`, uom_label: key("KG"), uom_name: "Kg Makloon", created_by: f.actor } })).id;
  for (const k of ["wipA", "wipB", "inv", "fgInv"]) f[k] = await makeAccount({ subcategoryLabel: "1.1.5" });
  for (const k of ["hppA", "hppB", "bop", "gaji", "listrik", "cogs", "bankFee"]) f[k] = await makeAccount({ subcategoryLabel: "5.1.1" });
  f.receivable = await makeAccount({ subcategoryLabel: "1.1.3", partnerCategoryLabel: "Customer" });
  f.sent = await makeAccount({ subcategoryLabel: "1.1.5", partnerCategoryLabel: "Customer" });
  f.sales = await makeAccount({ subcategoryLabel: "4.1.1", normalBalance: "Kredit" });
  f.salesReturn = await makeAccount({ subcategoryLabel: "4.1.8" });
  f.vat = await makeAccount({ subcategoryLabel: "2.1.2", normalBalance: "Kredit" });
  f.otherIn = await makeAccount({ subcategoryLabel: "4.9.1", normalBalance: "Kredit" });
  f.accrual = await makeAccount({ subcategoryLabel: "2.1.3", normalBalance: "Kredit" });
  for (const s of SETTINGS) saved[s] = (await prisma.sysSetting.findUnique({ where: { setting_key: s } }))?.setting_value ?? null;
  const put = (k: string, v: number) => prisma.sysSetting.upsert({ where: { setting_key: k }, update: { setting_value: String(v) }, create: { setting_key: k, setting_value: String(v), updated_by: f.actor } });
  const map: Record<(typeof SETTINGS)[number], number> = {
    inventory_account: f.fgInv, cogs_account: f.cogs, goods_delivered_account: f.sent, makloon_bop_applied_account: f.bop, receivable_account: f.receivable, sales_revenue_account: f.sales,
    output_vat_account: f.vat, sales_return_account: f.salesReturn, bank_charge_account: f.bankFee, stock_other_receipt_account: f.otherIn,
  };
  for (const s of SETTINGS) await put(s, map[s]);
  // The finished goods' Persediaan reads Account Mapping, so the GL figures below are this run's alone.
  const fgCat = (await prisma.sysItemCategory.findUniqueOrThrow({ where: { category_label: "BRG-JADI" } })).id;
  const catRow = await prisma.accItemCategoryAccount.findUnique({ where: { category_id: fgCat } });
  if (catRow) {
    savedCategory = { inventory_account_id: catRow.inventory_account_id, cogs_account_id: catRow.cogs_account_id };
    await prisma.accItemCategoryAccount.update({ where: { category_id: fgCat }, data: { inventory_account_id: null, cogs_account_id: null } });
  }
  f.fgCat = fgCat;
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
  f.fgA1 = await item("FGA1", "BRG-JADI", f.pcs, f.gA);
  f.fgA2 = await item("FGA2", "BRG-JADI", f.pcs, f.gA);
  f.fgB = await item("FGB", "BRG-JADI", f.pcs, f.gB);
  f.material = await item("BAHAN", "BHN-BAKU", f.kg, null);
  f.wh = (await prisma.refWarehouse.create({ data: { warehouse_code: `test.${key("W")}`, warehouse_label: key("W"), warehouse_name: "Gudang Makloon Bulanan", created_by: f.actor } })).id;
  // Bought: 200 kg at Rp 10.000 per kg, on the material's own Persediaan (category or mapping).
  await stockIn(f.material, f.wh, key("BHN"), 200, 2_000_000, null, "2019-03-01");
  f.available = (await prisma.sysStockStatus.findUniqueOrThrow({ where: { status_label: "TERSEDIA" } })).id;
  f.quarantine = (await prisma.sysStockStatus.findUniqueOrThrow({ where: { status_label: "KARANTINA" } })).id;
  const idr = (await prisma.refCurrency.findFirstOrThrow({ where: { currency_label: "IDR" } })).id;
  f.bankAcc = await makeAccount({ subcategoryLabel: CASH_BANK_SUBCATEGORY });
  f.bank = (
    await prisma.mCashBank.create({ data: { cash_bank_code: `test.${key("B")}`, cash_bank_label: key("B"), cash_bank_name: "Bank Uji", cash_bank_type: "Bank", currency_id: idr, account_id: f.bankAcc, created_by: f.actor } })
  ).id;
  await openCashBankBook(prisma, { cashBankId: f.bank, openingBalance: 10_000_000, rate: 1, date: "2019-03-01", actorId: f.actor });
  const costType = async (l: string, account: number) =>
    (await prisma.mklCostType.create({ data: { cost_type_code: `test.${key(l)}`, cost_type_label: key(l), cost_type_name: l, expense_account_id: account, created_by: f.actor } })).id;
  f.ctGaji = await costType("GAJI", f.gaji);
  f.ctListrik = await costType("LISTRIK", f.listrik);
  f.customer = await makePartner({ categoryLabel: "Customer" });
  await prisma.mPartner.update({ where: { id: f.customer }, data: { taxpayer_type: "Badan", tax_id_type: "NPWP", tax_id: "0987654321098765", tax_name: "PT FIXTURE", is_pkp: true } });
  const village = await prisma.sysRegionVillage.findFirstOrThrow({ orderBy: { code: "asc" } });
  f.address = (await prisma.mPartnerAddress.create({ data: { partner_id: f.customer, village_id: village.id, street: "Gudang Customer", created_by: f.actor } })).id;
  f.term = (await prisma.refPaymentTerm.create({ data: { term_code: `test.${key("T")}`, term_label: key("T"), term_name: "Net 30 Makloon", due_days: 30, created_by: f.actor } })).id;
  baseline = await checkRows();
});

/**
 * Removes every row this suite writes, found from its fixture items and masters
 * by code rather than from ids, so a run that died half way is cleared by the
 * next one too (`before` calls it as well as `after`).
 */
async function purge() {
  const like = (re: RegExp) => (codes: { id: number; code: string }[]) => codes.filter((c) => re.test(c.code)).map((c) => c.id);
  const items = like(/^test\.ZZTEST(FGA1|FGA2|FGB|BAHAN)\d+$/)((await prisma.mItem.findMany({ where: { item_code: { startsWith: "test.ZZTEST" } }, select: { id: true, item_code: true } })).map((r) => ({ id: r.id, code: r.item_code })));
  const groups = like(/^test\.ZZTEST(GA|GB)\d+$/)((await prisma.mklHppGroup.findMany({ where: { hpp_group_code: { startsWith: "test.ZZTEST" } }, select: { id: true, hpp_group_code: true } })).map((r) => ({ id: r.id, code: r.hpp_group_code })));
  const costTypes = like(/^test\.ZZTEST(GAJI|LISTRIK)\d+$/)((await prisma.mklCostType.findMany({ where: { cost_type_code: { startsWith: "test.ZZTEST" } }, select: { id: true, cost_type_code: true } })).map((r) => ({ id: r.id, code: r.cost_type_code })));
  const ids = async <T extends { id: number }>(rows: Promise<T[]>) => [...new Set((await rows).map((r) => r.id))];
  const via = async (rows: Promise<Record<string, number>[]>, k: string) => [...new Set((await rows).map((r) => r[k]))];
  const it = { item_id: { in: items } };
  const dn = await via(prisma.logDeliveryNoteLine.findMany({ where: it, select: { delivery_note_id: true } }), "delivery_note_id");
  const rn = await via(prisma.logReceiptNoteLine.findMany({ where: it, select: { receipt_note_id: true } }), "receipt_note_id");
  const co = await via(prisma.salCustomerOrderLine.findMany({ where: it, select: { order_id: true } }), "order_id");
  const so = await ids(prisma.salOrder.findMany({ where: { customer_order_id: { in: co } }, select: { id: true } }));
  const dOrder = await ids(prisma.salDeliveryOrder.findMany({ where: { customer_order_id: { in: co } }, select: { id: true } }));
  const inv = await ids(prisma.finArInvoice.findMany({ where: { customer_order_id: { in: co } }, select: { id: true } }));
  const cn = await ids(prisma.finArCreditNote.findMany({ where: { invoice_id: { in: inv } }, select: { id: true } }));
  const sr = await ids(prisma.salReturn.findMany({ where: { customer_order_id: { in: co } }, select: { id: true } }));
  const red = await via(prisma.salRedeliveryLine.findMany({ where: it, select: { redelivery_id: true } }), "redelivery_id");
  const qc = await via(prisma.logQcInspectionLine.findMany({ where: it, select: { qc_inspection_id: true } }), "qc_inspection_id");
  const src = await via(prisma.logStockReceiptLine.findMany({ where: it, select: { stock_receipt_id: true } }), "stock_receipt_id");
  const mi = await via(prisma.mklIssueLine.findMany({ where: it, select: { issue_id: true } }), "issue_id");
  const mr = await via(prisma.mklReceiptLine.findMany({ where: it, select: { receipt_id: true } }), "receipt_id");
  const mp = await via(prisma.mklCostPaymentLine.findMany({ where: { cost_type_id: { in: costTypes } }, select: { cost_payment_id: true } }), "cost_payment_id");
  const closes = await via(prisma.mklCloseLine.findMany({ where: { hpp_group_id: { in: groups } }, select: { close_id: true } }), "close_id");
  const customers = await via(prisma.salCustomerOrder.findMany({ where: { id: { in: co } }, select: { customer_id: true } }), "customer_id");

  const closed = await prisma.mklClose.findMany({ where: { id: { in: closes } }, select: { fiscal_period_id: true } });
  const periods = closed.map((c) => c.fiscal_period_id);
  await prisma.auditLog.deleteMany({ where: { entity_key: "mkl_close", row_id: { in: closes } } });
  await prisma.mklClose.deleteMany({ where: { id: { in: closes } } });
  await prisma.accFiscalPeriodLock.deleteMany({ where: { period_id: { in: periods } } });
  await prisma.accFiscalPeriod.updateMany({ where: { id: { in: periods } }, data: { makloon_closed_at: null, makloon_closed_by: null } });
  const fakturs = await ids(prisma.taxFaktur.findMany({ where: { customer_id: { in: customers } }, select: { id: true } }));
  await prisma.taxFakturRef.deleteMany({ where: { OR: [{ faktur_id: { in: fakturs } }, { ref_faktur_id: { in: fakturs } }] } });
  await prisma.taxFakturLine.deleteMany({ where: { faktur_id: { in: fakturs } } });
  await prisma.taxFaktur.deleteMany({ where: { id: { in: fakturs } } });
  await prisma.finArCreditNoteLine.deleteMany({ where: { credit_note_id: { in: cn } } });
  await prisma.finArCreditNote.deleteMany({ where: { id: { in: cn } } });
  await prisma.finArInvoiceLine.deleteMany({ where: { invoice_id: { in: inv } } });
  await prisma.finArInvoice.deleteMany({ where: { id: { in: inv } } });
  await prisma.logReceiptNoteTracking.deleteMany({ where: { line: { receipt_note_id: { in: rn } } } });
  await prisma.logReceiptNoteLine.deleteMany({ where: { receipt_note_id: { in: rn } } });
  await prisma.logReceiptNote.deleteMany({ where: { id: { in: rn } } });
  await prisma.salReturnLine.deleteMany({ where: { return_id: { in: sr } } });
  await prisma.salReturn.deleteMany({ where: { id: { in: sr } } });
  await prisma.logQcInspectionLine.deleteMany({ where: { qc_inspection_id: { in: qc } } });
  await prisma.logQcInspection.deleteMany({ where: { id: { in: qc } } });
  await prisma.logStockReceiptTracking.deleteMany({ where: { line: { stock_receipt_id: { in: src } } } });
  await prisma.logStockReceiptLine.deleteMany({ where: { stock_receipt_id: { in: src } } });
  await prisma.logStockReceipt.deleteMany({ where: { id: { in: src } } });
  await prisma.logDeliveryNoteTracking.deleteMany({ where: { line: { delivery_note_id: { in: dn } } } });
  await prisma.logDeliveryNoteLine.deleteMany({ where: { delivery_note_id: { in: dn } } });
  await prisma.logDeliveryNote.deleteMany({ where: { id: { in: dn } } });
  await prisma.salDeliveryOrderLine.deleteMany({ where: { delivery_order_id: { in: dOrder } } });
  await prisma.salDeliveryOrder.deleteMany({ where: { id: { in: dOrder } } });
  await prisma.salOrderLine.deleteMany({ where: { order_id: { in: so } } });
  await prisma.salOrder.deleteMany({ where: { id: { in: so } } });
  await prisma.salCustomerOrderLine.deleteMany({ where: { order_id: { in: co } } });
  await prisma.salCustomerOrder.deleteMany({ where: { id: { in: co } } });
  await prisma.salRedeliveryLine.deleteMany({ where: { redelivery_id: { in: red } } });
  await prisma.salRedelivery.deleteMany({ where: { id: { in: red } } });
  const audited: [string, number[]][] = [
    ["mkl_receipt", mr], ["mkl_issue", mi], ["mkl_cost_payment", mp], ["log_delivery_note", dn], ["sal_return_redelivery", red], ["sal_customer_order", co], ["sal_order", so],
    ["sal_delivery_order", dOrder], ["fin_ar_invoice", inv], ["fin_ar_credit_note", cn], ["sal_return", sr], ["log_receipt_note", rn], ["log_qc_inspection", qc], ["log_stock_receipt", src],
  ];
  for (const [table, list] of audited) await prisma.auditLog.deleteMany({ where: { entity_key: table, row_id: { in: list } } });
  await prisma.mklReceipt.deleteMany({ where: { id: { in: mr } } });
  await prisma.mklIssue.deleteMany({ where: { id: { in: mi } } });
  await prisma.mklCostPayment.deleteMany({ where: { id: { in: mp } } });
  await prisma.mklCostType.deleteMany({ where: { id: { in: costTypes } } });
  await cleanupStock(items);
  await prisma.mItem.deleteMany({ where: { id: { in: items } } });
  await prisma.mklHppGroup.deleteMany({ where: { id: { in: groups } } });
  await prisma.refWarehouse.deleteMany({ where: { warehouse_code: { startsWith: "test.ZZTESTW" }, warehouse_name: "Gudang Makloon Bulanan" } });
  await prisma.refPaymentTerm.deleteMany({ where: { term_code: { startsWith: "test.ZZTESTT" }, term_name: "Net 30 Makloon" } });
  await prisma.refUom.deleteMany({ where: { uom_code: { startsWith: "test.ZZTEST" }, uom_name: { in: ["Pcs Makloon", "Kg Makloon"] } } });
}

after(async () => {
  await purge();
  if (savedCategory) await prisma.accItemCategoryAccount.update({ where: { category_id: f.fgCat }, data: savedCategory });
  for (const s of SETTINGS) {
    if (saved[s] === null) await prisma.sysSetting.deleteMany({ where: { setting_key: s } });
    else await prisma.sysSetting.update({ where: { setting_key: s }, data: { setting_value: saved[s] } });
  }
  await cleanupFixtures();
  // A year a dead run made is not this run's to clean through the helper, so it goes by its fixture code.
  await cleanupFiscalYear();
  const left = await prisma.accFiscalYear.findFirst({ where: { year_code: `fyr.${FIXTURE_PREFIX}2019` }, select: { id: true } });
  if (left) {
    await prisma.accFiscalClosing.deleteMany({ where: { fiscal_year_id: left.id } });
    await prisma.accFiscalPeriod.deleteMany({ where: { fiscal_year_id: left.id } });
    await prisma.accFiscalYear.deleteMany({ where: { id: left.id } });
  }
  await disconnect();
});


describe("Sales and Makloon over March 2019", () => {
  test("02–12/03: material used, costs paid with a bank charge, an accrual on the wage account, goods received", async () => {
    // A takes 60 kg (Rp 600.000), B 40 kg (Rp 400.000).
    await issue("2019-03-02", f.gA, 200, 60);
    await issue("2019-03-02", f.gB, 140, 40);
    const r = await createMakloonCostPayment(
      { payment_date: "2019-03-05", cash_bank_id: f.bank, payee_name: "Koperasi", reference_no: "TRF-01", note: "", fee_amount: 5_000 },
      [{ cost_type_id: f.ctGaji, description: "Upah Maret", amount: 600_000 }, { cost_type_id: f.ctListrik, description: "PLN", amount: 150_000 }],
      f.actor
    );
    assert.ok(r.ok, JSON.stringify(r));
    assert.ok((await transitionMakloonCostPayment(r.id, "step", f.actor)).ok);
    // An accrual of wages by hand: it reaches the wage account but not the BOP pool, which reads Pengeluaran Biaya only (M23).
    await prisma.$transaction((tx) =>
      postJournal(tx, {
        description: "Akrual upah makloon",
        postingDate: day("2019-03-06"),
        actorId: f.actor,
        lines: [
          { accountId: f.gaji, currencyId: 1, rate: 1, debit: 100_000, credit: 0, description: "Akrual" },
          { accountId: f.accrual, currencyId: 1, rate: 1, debit: 0, credit: 100_000, description: "Akrual" },
        ],
      } as Parameters<typeof postJournal>[1])
    );
    [f.lotA1, f.lotA2, f.lotB] = await receive("2019-03-10", [[f.fgA1, 100], [f.fgA2, 50], [f.fgB, 80]]);
    // A takes 10 kg more after the goods came: still March's material.
    await issue("2019-03-12", f.gA, 100, 10);
    const pool = await prisma.logStockValuationBalance.findFirstOrThrow({ where: { item_id: f.fgA1 } });
    assert.deepEqual([n(pool.qty_balance), n(pool.value_balance)], [100, 0], "received at value 0, no journal (M18)");
  });

  test("15–16/03: the sales flow ships 60 FGA1 and 30 FGB with no stock journal, and the Invoice books revenue only", async () => {
    const co = await createCustomerOrder(
      { order_date: "2019-03-14", customer_id: f.customer, address_id: f.address, term_id: f.term, price_mode: "Exclude", is_taxable: true, po_no: "PO-CUST-01", po_date: "2019-03-14", salesperson: "", note: "" },
      [
        { item_id: f.fgA1, uom_id: f.pcs, qty: 60, price: 15_000, discount_type: null, discount_value: null, withholding_tax_id: null, note: "" },
        { item_id: f.fgB, uom_id: f.pcs, qty: 30, price: 20_000, discount_type: null, discount_value: null, withholding_tax_id: null, note: "" },
      ],
      f.actor
    );
    assert.ok(co.ok, JSON.stringify(co));
    f.co = co.id;
    for (const a of ["submit", "approve"] as const) assert.ok((await transitionCustomerOrder(co.id, a, f.actor)).ok);
    const coLines = await prisma.salCustomerOrderLine.findMany({ where: { order_id: co.id }, orderBy: { id: "asc" } });
    const so = await createSalesOrder({ customer_order_id: co.id, order_date: "2019-03-14", delivery_date: "2019-03-15", address_id: f.address, note: "" }, coLines.map((l) => ({ customer_order_line_id: l.id, qty: n(l.qty), note: "" })), f.actor);
    assert.ok(so.ok, JSON.stringify(so));
    for (const a of ["submit", "approve", "confirm"] as const) assert.ok((await transitionSalesOrder(so.id, a, f.actor)).ok);
    const soLines = await prisma.salOrderLine.findMany({ where: { order_id: so.id }, orderBy: { id: "asc" } });
    const dOrder = await createDeliveryOrder({ customer_order_id: co.id, do_date: "2019-03-15", delivery_date: "2019-03-15", warehouse_id: f.wh, address_id: f.address, note: "" }, soLines.map((l) => ({ sales_order_line_id: l.id, qty: n(l.qty), note: "" })), f.actor);
    assert.ok(dOrder.ok, JSON.stringify(dOrder));
    assert.ok((await transitionDeliveryOrder(dOrder.id, "issue", f.actor)).ok);
    const doLines = await prisma.salDeliveryOrderLine.findMany({ where: { delivery_order_id: dOrder.id }, orderBy: { id: "asc" } });
    const dn = await createDeliveryNote(
      { source_doc_id: dOrder.id, dn_date: "2019-03-15", vehicle_no: "B 1234 XY", driver_name: "", note: "" },
      [
        { source_doc_line_id: doLines[0].id, qty: 60, note: "", picks: [{ tracking_id: f.lotA1, base_qty: 60 }] },
        { source_doc_line_id: doLines[1].id, qty: 30, note: "", picks: [{ tracking_id: f.lotB, base_qty: 30 }] },
      ],
      f.actor
    );
    assert.ok(dn.ok, JSON.stringify(dn));
    const posted = await transitionDeliveryNote(dn.id, "post", f.actor);
    assert.ok(posted.ok, JSON.stringify(posted));
    const note = await prisma.logDeliveryNote.findUniqueOrThrow({ where: { id: dn.id }, include: { lines: { orderBy: { id: "asc" } } } });
    assert.equal(note.journal_id, null, "finished goods leave with no journal (P399)");
    assert.deepEqual(note.lines.map((l) => n(l.base_cost_amount)), [0, 0]);
    f.dnLineA = note.lines[0].id;

    const inv = await createInvoice({ customer_order_id: co.id, invoice_date: "2019-03-16", address_id: f.address, cash_bank_id: f.bank, note: "" }, note.lines.map((l) => ({ delivery_note_line_id: l.id })), [], f.actor);
    assert.ok(inv.ok, JSON.stringify(inv));
    f.inv = inv.id;
    // The Server Action passes the tax hook, so the faktur is made as in the application.
    assert.ok((await transitionInvoice(inv.id, "post", f.actor, undefined, (tx) => createTaxDocsForInvoice(tx, inv.id, f.actor))).ok);
    const i = await prisma.finArInvoice.findUniqueOrThrow({ where: { id: inv.id } });
    // DPP 900.000 + 600.000; PPN per line round(12 % × 825.000) + round(12 % × 550.000) = 99.000 + 66.000.
    assert.deepEqual([n(i.dpp_amount), n(i.ppn_amount), n(i.total_amount)], [1_500_000, 165_000, 1_665_000]);
    assert.equal(await glBalance(f.cogs, "2019-03-31"), 0, "nothing reaches HPP before the close");
    assert.equal(await glBalance(f.sent, "2019-03-31"), 0, "nor Barang Terkirim Belum Ditagih: Makloon goods have no stock journal (SR34)");
  });

  test("18–22/03: 10 FGA1 come back; 6 are credited, 4 shipped again", async () => {
    const sr = await createSalesReturn(
      { customer_order_id: f.co, return_date: "2019-03-18", address_id: f.address, reason: "damaged", reason_note: "", customer_return_no: "NR-01", customer_return_date: "2019-03-18", note: "" },
      [{ delivery_note_line_id: f.dnLineA, qty: 10, note: "" }],
      f.actor
    );
    assert.ok(sr.ok, JSON.stringify(sr));
    for (const a of ["submit", "approve"] as const) assert.ok((await transitionSalesReturn(sr.id, a, f.actor)).ok);
    const srLine = (await prisma.salReturnLine.findFirstOrThrow({ where: { return_id: sr.id } })).id;
    const dnTracking = (await prisma.logDeliveryNoteTracking.findFirstOrThrow({ where: { delivery_note_line_id: f.dnLineA } })).id;
    const rn = await createReceiptNote(
      { purpose: SALES_RETURN, source_doc_id: sr.id, rn_date: "2019-03-20", warehouse_id: f.wh, supplier_dn_no: "", note: "" },
      [{ source_doc_line_id: srLine, qty: 10, note: "", lots: [{ tracking_no: "", expiry_date: "", source_tracking_id: dnTracking, qty: 10, location_id: null, stock_status_id: f.available }] }],
      f.actor
    );
    assert.ok(rn.ok, JSON.stringify(rn));
    assert.ok((await transitionReceiptNote(rn.id, "post", f.actor)).ok);
    const receipt = await prisma.logReceiptNote.findUniqueOrThrow({ where: { id: rn.id } });
    assert.equal(receipt.journal_id, null, "returned finished goods come back at 0 with no journal (P398)");

    const rnLine = (await prisma.logReceiptNoteLine.findFirstOrThrow({ where: { receipt_note_id: rn.id } })).id;
    const cn = await createCreditNote({ receipt_note_id: rn.id, invoice_id: f.inv, credit_date: "2019-03-21", customer_return_no: "NR-01", note: "" }, [{ receipt_note_line_id: rnLine, qty: 6 }], f.actor);
    assert.ok(cn.ok, JSON.stringify(cn));
    assert.ok((await transitionCreditNote(cn.id, "post", f.actor)).ok);
    const c = await prisma.finArCreditNote.findUniqueOrThrow({ where: { id: cn.id } });
    // 6 × 15.000 = 90.000; PPN round(12 % × 82.500) = 9.900.
    assert.deepEqual([n(c.dpp_amount), n(c.ppn_amount), n(c.total_amount)], [90_000, 9_900, 99_900]);

    const { posted } = await redeliver("2019-03-22", f.fgA1, f.lotA1, 4);
    assert.ok(posted.ok, JSON.stringify(posted));
  });

  test("26/03: a QC Inspection moves 10 FGB to Karantina, quantity and value unchanged", async () => {
    const qc = await createQcInspection(
      { inspection_date: "2019-03-26", warehouse_id: f.wh, inspector: "QC", note: "" },
      [{ item_id: f.fgB, tracking_no: (await prisma.logStockTracking.findUniqueOrThrow({ where: { id: f.lotB } })).tracking_no, location_id: null, from_stock_status_id: f.available, to_stock_status_id: f.quarantine, book_qty: 50, base_qty: 10, reason: "cek ulang" }],
      f.actor
    );
    assert.ok(qc.ok, JSON.stringify(qc));
    const done = await transitionQcInspection(qc.id, "post", f.actor);
    assert.ok(done.ok, JSON.stringify(done));
    const pool = await prisma.logStockValuationBalance.findFirstOrThrow({ where: { item_id: f.fgB } });
    assert.deepEqual([n(pool.qty_balance), n(pool.value_balance)], [50, 0]);
  });

  test("the close page before closing: net sold, a Draft blocks it, and the WIP Akhir must be typed", async () => {
    const draft = await issue("2019-03-28", f.gB, 100, 1, false);
    const page = await getMakloonClosePage(f.march);
    const it = (id: number) => page!.inputs.items.find((i) => i.id === id)!;
    // Sold FGA1 = 60 shipped + 4 shipped again − 10 returned (SR30).
    assert.deepEqual([it(f.fgA1).prod, it(f.fgA1).sold, it(f.fgB).sold, it(f.fgA2).sold], [100, 54, 30, 0]);
    assert.deepEqual(page!.inputs.costs.map((x) => x.amount).sort(), [150_000, 600_000], "BOP = Pengeluaran Biaya lines only: no bank charge, no accrual");
    const drafts = page!.checks!.find((c) => c.t.startsWith("Tidak ada Draft"))!;
    assert.equal(drafts.ok, false, "a Draft Pemakaian Bahan dated in March blocks the close");
    const refused = await runMakloonClose(f.march, { [f.gA]: 70_000, [f.gB]: 0 }, "uji", f.actor);
    assert.ok(!refused.ok, JSON.stringify(refused));
    assert.ok((await transitionMakloonIssue(draft, "cancel", f.actor, "salah input")).ok);
    const noWip = await runMakloonClose(f.march, { [f.gA]: 70_000 }, "uji", f.actor);
    assert.ok(!noWip.ok, "B's WIP Akhir left empty is refused (M22)");
  });

  test("31/03: the close against figures worked by hand", async () => {
    const done = await runMakloonClose(f.march, { [f.gA]: 70_000, [f.gB]: 0 }, "hitung fisik 31/03", f.actor);
    assert.ok(done.ok, JSON.stringify(done));
    const close = await prisma.mklClose.findUniqueOrThrow({ where: { fiscal_period_id: f.march }, include: { lines: true, items: true } });
    const line = (g: number) => close.lines.find((l) => l.hpp_group_id === g)!;
    const item = (id: number) => close.items.find((i) => i.item_id === id)!;
    // A: 700.000 − 70.000 = 630.000; BOP 750.000 by 150 : 80 → 489.131 (absorbs 1) : 260.869.
    assert.deepEqual([n(line(f.gA).base_material_amount), n(line(f.gA).base_bop_amount), n(line(f.gA).base_cost_amount)], [630_000, 489_131, 1_119_131]);
    assert.deepEqual([n(line(f.gB).base_material_amount), n(line(f.gB).base_bop_amount), n(line(f.gB).base_cost_amount)], [400_000, 260_869, 660_869]);
    // A's cost by 100 : 50 → 746.088 (absorbs 1) : 373.043.
    assert.deepEqual([n(item(f.fgA1).base_cost_amount), n(item(f.fgA2).base_cost_amount)], [746_088, 373_043]);
    // FGA1 54 of 100 → round(746.088 × 54 ÷ 100) = 402.888; FGB 30 of 80 → round(660.869 × 30 ÷ 80) = 247.826.
    assert.deepEqual([n(item(f.fgA1).base_hpp_amount), n(item(f.fgA1).end_qty), n(item(f.fgA1).base_end_amount)], [402_888, 46, 343_200]);
    assert.deepEqual([n(item(f.fgB).base_hpp_amount), n(item(f.fgB).end_qty), n(item(f.fgB).base_end_amount)], [247_826, 50, 413_043]);
    assert.deepEqual([n(item(f.fgA2).base_hpp_amount), n(item(f.fgA2).base_end_amount)], [0, 373_043]);

    const gl = async (a: number) => glBalance(a, "2019-03-31");
    assert.equal(await gl(f.wipA), 70_000, "WIP A = WIP Akhir");
    assert.equal(await gl(f.wipB), 0);
    assert.equal(await gl(f.bop), -750_000);
    assert.equal(await gl(f.gaji), 700_000, "the wage account holds the accrual the BOP did not absorb");
    assert.equal(await gl(f.bankFee), 5_000);
    assert.equal(await gl(f.hppA), 402_888);
    assert.equal(await gl(f.hppB), 247_826);
    assert.equal(await gl(f.fgInv), 343_200 + 373_043 + 413_043, "finished goods in the GL = Σ Persediaan Akhir");
    assert.equal(await gl(f.receivable), 1_665_000 - 99_900, "Piutang: Invoice less the open credit");
    assert.equal(await gl(f.sales), -1_500_000);
    assert.equal(await gl(f.salesReturn), 90_000);
    assert.equal(await gl(f.vat), -165_000 + 9_900);
    assert.equal(await gl(f.bankAcc), -755_000, "the Saldo Awal at registration writes no journal; only the payment moves the GL");
    for (const [id, q, v] of [[f.fgA1, 46, 343_200], [f.fgA2, 50, 373_043], [f.fgB, 50, 413_043]]) {
      const pool = await prisma.logStockValuationBalance.findFirstOrThrow({ where: { item_id: id } });
      assert.deepEqual([n(pool.qty_balance), n(pool.value_balance)], [q, v]);
    }
  });

  test("every db:reconcile check stays at its baseline", async () => {
    const now = await checkRows();
    const worse = CHECKS.flatMap((c, i) => (now[i] > baseline[i] ? [`${c.area}/${c.name}: ${baseline[i]} → ${now[i]}`] : []));
    assert.deepEqual(worse, []);
  });

  test("closed March refuses a finished good shipped or an accrual on a locked account dated in it", async () => {
    const { posted } = await redeliver("2019-03-30", f.fgA1, f.lotA1, 1);
    assert.ok(!posted.ok && /ditutup HPP Makloon/.test(JSON.stringify(posted)), JSON.stringify(posted));
    await assert.rejects(
      prisma.$transaction((tx) =>
        postJournal(tx, {
          description: "Akrual terlambat",
          postingDate: day("2019-03-31"),
          actorId: f.actor,
          lines: [
            { accountId: f.gaji, currencyId: 1, rate: 1, debit: 1, credit: 0, description: "x" },
            { accountId: f.accrual, currencyId: 1, rate: 1, debit: 0, credit: 1, description: "x" },
          ],
        } as Parameters<typeof postJournal>[1])
      )
    );
  });
});

describe("Gaps found by the month, as the application behaves today", () => {
  test("GAP-1: a month with sales but no Penerimaan Barang Jadi cannot close, and blocks the next month", async () => {
    const { posted } = await redeliver("2019-04-05", f.fgB, f.lotB, 5);
    assert.ok(posted.ok, JSON.stringify(posted));
    const april = await getMakloonClosePage(f.april);
    assert.equal(april!.checks!.find((c) => c.t === "Ada barang jadi yang diterima")!.ok, false, "April sold 5 FGB but received nothing");
    await receive("2019-05-10", [[f.fgB, 10]]);
    const may = await getMakloonClosePage(f.may);
    const behind = may!.checks!.find((c) => c.t === "Fiscal period sebelumnya sudah ditutup")!;
    assert.equal(behind.ok, false, "May waits for April, which can never close");
    assert.match(behind.d, /April/i);
  });

  test("GAP-2: Penerimaan Lain-lain takes a Barang Jadi Makloon at value 0 and the close never sees it", async () => {
    const r = await createStockReceipt(
      { purpose: "other_receipt", warehouse_id: f.wh, source_id: null, receipt_date: "2019-04-08", note: "temuan stok", rows: [{ item_id: f.fgA2, tracking_no: key("TMN"), expiry_date: "", location_id: null, stock_status_id: f.available, base_qty: 3, value: 0 }] } as Parameters<typeof createStockReceipt>[0],
      f.actor
    );
    assert.ok(r.ok, "accepted today: nothing refuses a finished good on Penerimaan Lain-lain");
    const got = await receiveStockReceipt(r.id, f.actor);
    assert.ok(got.ok, JSON.stringify(got));
    // The pool now holds 3 the close never counted (not production, not a sale): April's quantity check fails too.
    const april = await getMakloonClosePage(f.april);
    const qty = april!.checks!.find((c) => c.t === "Qty persediaan cocok dengan stok")!;
    assert.equal(qty.ok, false);
    assert.match(qty.d, /FGA2/);
  });

  test("GAP-3: a month whose only Makloon movement is a return receipt counts as without activity", async () => {
    const sr = await createSalesReturn(
      { customer_order_id: f.co, return_date: "2019-06-03", address_id: f.address, reason: "damaged", reason_note: "", customer_return_no: "NR-02", customer_return_date: "2019-06-03", note: "" },
      [{ delivery_note_line_id: f.dnLineA, qty: 2, note: "" }],
      f.actor
    );
    assert.ok(sr.ok, JSON.stringify(sr));
    for (const a of ["submit", "approve"] as const) assert.ok((await transitionSalesReturn(sr.id, a, f.actor)).ok);
    const srLine = (await prisma.salReturnLine.findFirstOrThrow({ where: { return_id: sr.id } })).id;
    const dnTracking = (await prisma.logDeliveryNoteTracking.findFirstOrThrow({ where: { delivery_note_line_id: f.dnLineA } })).id;
    const rn = await createReceiptNote(
      { purpose: SALES_RETURN, source_doc_id: sr.id, rn_date: "2019-06-05", warehouse_id: f.wh, supplier_dn_no: "", note: "" },
      [{ source_doc_line_id: srLine, qty: 2, note: "", lots: [{ tracking_no: "", expiry_date: "", source_tracking_id: dnTracking, qty: 2, location_id: null, stock_status_id: f.available }] }],
      f.actor
    );
    assert.ok(rn.ok, JSON.stringify(rn));
    assert.ok((await transitionReceiptNote(rn.id, "post", f.actor)).ok);
    const june = await getMakloonClosePage(await periodOf("2019-06-15"));
    assert.equal(june!.state, "Tanpa Aktivitas", "the return receipt is not activity, so June is skipped");
    assert.equal(june!.inputs.items.find((i) => i.id === f.fgA1)!.sold, -2, "yet June's figures carry the return");
  });
});
