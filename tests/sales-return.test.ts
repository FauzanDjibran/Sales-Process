import test, { after, before, describe } from "node:test";
import assert from "node:assert/strict";

import { createCustomerOrder, transitionCustomerOrder } from "../src/lib/erp/customer-order";
import { createSalesOrder, transitionSalesOrder } from "../src/lib/erp/sales-order";
import { createDeliveryOrder, transitionDeliveryOrder } from "../src/lib/erp/delivery-order";
import { createDeliveryNote, decisionDeliveryNotes, deliveryNotePreview, invoiceSourceLines, liveDecisionNoteRefusal, redeliveryNoteOptions, transitionDeliveryNote } from "../src/lib/erp/delivery-note";
import { createInvoice, invoiceOptions, invoicePayStates, transitionInvoice, unpaidSalesInvoiceIds } from "../src/lib/erp/ar-invoice";
import { cashReceiptOptions, createCashReceipt, transitionCashReceipt } from "../src/lib/erp/cash-bank-tx";
import { cashPaymentOptions, createCashPayment, draftRefundsByCreditNotes, transitionCashPayment } from "../src/lib/erp/cash-payment";
import { applyReturnCredit, arBook, createArItem, openArItemsAsOf } from "../src/lib/erp/ar-item";
import {
  applicationsOfCreditNote,
  createCreditApplication,
  creditApplicationOptions,
  creditApplicationPreview,
  getCreditApplication,
  transitionCreditApplication,
  updateCreditApplication,
} from "../src/lib/erp/ar-credit-application";
import { foldAging } from "../src/lib/erp/ar-aging";
import { createCreditNote, creditedOnReceiptLines, creditNoteOptions, decisionCreditNotes, liveDecisionCreditRefusal, creditNotePreview, transitionCreditNote, updateCreditNote } from "../src/lib/erp/ar-credit-note";
import {
  checkSalesReturn,
  createSalesReturn,
  getSalesReturn,
  salesReturnOptions,
  transitionSalesReturn,
  updateSalesReturn,
  type SalesReturnHeaderInput,
  type SalesReturnLineInput,
} from "../src/lib/erp/sales-return";
import { availableSalesReturnActions, salesReturnAbilities } from "../src/lib/erp/sales-return-workflow";
import { createReceiptNote, liveReturnReceiptRefusal, receiptNotePreview, returnReceiptOptions, transitionReceiptNote, updateReceiptNote } from "../src/lib/erp/receipt-note";
import { SALES_RETURN } from "../src/lib/erp/receipt-note-workflow";
import { CHECKS } from "../scripts/reconcile";
import {
  FIXTURE_PREFIX,
  cleanupFiscalYear,
  cleanupFixtures,
  cleanupStock,
  disconnect,
  makeAccount,
  makePartner,
  openFiscalYear,
  prisma,
  stockIn,
  systemUserId,
} from "./helpers";
import { transitionReturnDecision } from "../src/lib/erp/return-decision";
import { cleanupDecisions, decide } from "./sales-flow";

/**
 * The Sales Return (P287, `Sales-Return-Plan.md` §4): goods of one Customer
 * Order coming back from its posted Delivery Notes. What may be saved; that the
 * returns on a Delivery Note line never take more than what left on it — a
 * cancelled or rejected one gives it back, a closed one keeps only what was
 * received; the approval lifecycle; and that it posts nothing.
 */

const today = new Date().toISOString().slice(0, 10);
let actor = 0;
const f = {} as Record<string, number>;
const ids = { co: [] as number[], so: [] as number[], do: [] as number[], dn: [] as number[], sr: [] as number[], rn: [] as number[], inv: [] as number[], cn: [] as number[], rc: [] as number[], ca: [] as number[] };
/** Money back for goods of one Receipt Note line: the decision, and the header of its Credit Note. */
const refundDecision = async (rnId: number, rnLine: number, qty: number) => (await decide(rnId, today, flow.address, [[rnLine, "Refund", qty]], actor)).id;
const cnHead = (return_decision_id: number | null, invoice_id: number, over = {}) => ({ return_decision_id, invoice_id, credit_date: today, customer_return_no: "", note: "", ...over });
const cleanups: (() => Promise<unknown>)[] = [];
const savedSettings = new Map<string, string | null>();
const stamp = String(Date.now() % 100000);
const key = (s: string) => `${FIXTURE_PREFIX}${s}${stamp}`;

async function setMapping(k: string, v: string | null) {
  if (!savedSettings.has(k)) {
    savedSettings.set(k, (await prisma.sysSetting.findUnique({ where: { setting_key: k } }))?.setting_value ?? null);
  }
  await prisma.sysSetting.upsert({ where: { setting_key: k }, update: { setting_value: v }, create: { setting_key: k, setting_value: v, updated_by: actor } });
}

/** A posted Delivery Note of 40 of the 100 GOODS ordered, and the 50 OTHER not yet sent. */
const flow = { coId: 0, dnLine: 0, address: 0 };

const header = (over: Partial<SalesReturnHeaderInput> = {}): SalesReturnHeaderInput => ({
  customer_order_id: flow.coId,
  return_date: today,
  address_id: flow.address,
  reason: "damaged",
  reason_note: "",
  customer_return_no: "",
  customer_return_date: "",
  note: "",
  ...over,
});
const line = (qty: number | string, lineId = flow.dnLine): SalesReturnLineInput => ({ delivery_note_line_id: lineId, qty, note: "" });

async function create(h = header(), lines = [line(10)]) {
  const r = await createSalesReturn(h, lines, actor);
  if (r.ok) ids.sr.push(r.id);
  return r;
}

before(async () => {
  actor = await systemUserId();
  await openFiscalYear();
  f.pcs = (await prisma.refUom.create({ data: { uom_code: `test.${key("PCS")}`, uom_label: key("PCS"), uom_name: "Pcs", created_by: actor } })).id;
  const cat = (await prisma.sysItemCategory.findUniqueOrThrow({ where: { category_label: "BRG-JADI" } })).id;
  f.goods = (
    await prisma.mItem.create({
      data: { item_code: `test.${key("GOODS")}`, item_label: key("GOODS"), item_name: "Goods", item_type: "Barang", category_id: cat, base_uom_id: f.pcs, can_sell: true, track_stock: true, created_by: actor },
    })
  ).id;
  f.term = (await prisma.refPaymentTerm.create({ data: { term_code: `test.${key("T")}`, term_label: key("T"), term_name: "Net 30", due_days: 30, created_by: actor } })).id;
  f.warehouse = (await prisma.refWarehouse.create({ data: { warehouse_code: `test.${key("WH")}`, warehouse_label: key("WH"), warehouse_name: "Gudang Uji", created_by: actor } })).id;
  f.customer = await makePartner({ categoryLabel: "Customer" });
  await prisma.mPartner.update({
    where: { id: f.customer },
    data: { taxpayer_type: "Badan", tax_id_type: "NPWP", tax_id: "0987654321098765", tax_name: "PT FIXTURE", is_pkp: true },
  });
  const village = await prisma.sysRegionVillage.findFirstOrThrow({ orderBy: { code: "asc" } });
  flow.address = (await prisma.mPartnerAddress.create({ data: { partner_id: f.customer, village_id: village.id, street: "Kantor", created_by: actor } })).id;
  f.lot = await stockIn(f.goods, f.warehouse, key("G1"), 100, 1_000_000);

  const sub = async (label: string) =>
    (await prisma.accAccountSubcategory.findFirstOrThrow({ where: { subcategory_label: { startsWith: label } }, orderBy: { id: "asc" } })).subcategory_label;
  await setMapping("cogs_account", String(await makeAccount({ subcategoryLabel: await sub("5") })));
  await setMapping("inventory_account", String(await makeAccount({ subcategoryLabel: await sub("1") })));
  await setMapping("goods_delivered_account", String(await makeAccount({ subcategoryLabel: await sub("1"), partnerCategoryLabel: "Customer" })));
  await setMapping("return_holding_account", String(await makeAccount({ subcategoryLabel: await sub("2"), normalBalance: "Kredit", partnerCategoryLabel: "Customer" })));
  await setMapping("sales_return_difference_account", String(await makeAccount({ subcategoryLabel: await sub("5") })));
  const catAccounts = await prisma.accItemCategoryAccount.findUnique({ where: { category_id: cat } });
  if (catAccounts) {
    await prisma.accItemCategoryAccount.update({ where: { category_id: cat }, data: { inventory_account_id: null, cogs_account_id: null } });
    cleanups.push(() =>
      prisma.accItemCategoryAccount.update({
        where: { category_id: cat },
        data: { inventory_account_id: catAccounts.inventory_account_id, cogs_account_id: catAccounts.cogs_account_id },
      })
    );
  }

  const co = await createCustomerOrder(
    {
      order_date: today,
      customer_id: f.customer,
      address_id: flow.address,
      term_id: f.term,
      price_mode: "Exclude",
      is_taxable: true,
      po_no: "",
      po_date: "",
      salesperson: "",
      note: "",
    },
    [{ item_id: f.goods, uom_id: f.pcs, qty: 100, price: 1_000, discount_type: null, discount_value: null, withholding_tax_id: null, note: "" }],
    actor
  );
  assert.ok(co.ok, JSON.stringify(co));
  ids.co.push(co.id);
  await transitionCustomerOrder(co.id, "submit", actor);
  await transitionCustomerOrder(co.id, "approve", actor);
  const coLine = await prisma.salCustomerOrderLine.findFirstOrThrow({ where: { order_id: co.id } });
  const so = await createSalesOrder(
    { customer_order_id: co.id, order_date: today, delivery_date: today, address_id: flow.address, note: "" },
    [{ customer_order_line_id: coLine.id, qty: 100, note: "" }],
    actor
  );
  assert.ok(so.ok, JSON.stringify(so));
  ids.so.push(so.id);
  for (const a of ["submit", "approve", "confirm"] as const) await transitionSalesOrder(so.id, a, actor);
  const soLine = await prisma.salOrderLine.findFirstOrThrow({ where: { order_id: so.id } });
  const dOrder = await createDeliveryOrder(
    { customer_order_id: co.id, do_date: today, delivery_date: today, warehouse_id: f.warehouse, address_id: flow.address, note: "" },
    [{ sales_order_line_id: soLine.id, qty: 100, note: "" }],
    actor
  );
  assert.ok(dOrder.ok, JSON.stringify(dOrder));
  ids.do.push(dOrder.id);
  await transitionDeliveryOrder(dOrder.id, "issue", actor);
  const doLine = await prisma.salDeliveryOrderLine.findFirstOrThrow({ where: { delivery_order_id: dOrder.id } });
  const dn = await createDeliveryNote(
    { source_doc_id: dOrder.id, dn_date: today, vehicle_no: "", driver_name: "", note: "" },
    [{ source_doc_line_id: doLine.id, qty: 40, note: "", picks: [{ tracking_id: f.lot, base_qty: 40 }] }],
    actor
  );
  assert.ok(dn.ok, JSON.stringify(dn));
  ids.dn.push(dn.id);
  const posted = await transitionDeliveryNote(dn.id, "post", actor);
  assert.ok(posted.ok, JSON.stringify(posted));
  flow.coId = co.id;
  flow.dnLine = (await prisma.logDeliveryNoteLine.findFirstOrThrow({ where: { delivery_note_id: dn.id } })).id;

  cleanups.push(
    () => cleanupStock([f.goods]),
    () => prisma.mItem.deleteMany({ where: { id: f.goods } }),
    () => prisma.refUom.deleteMany({ where: { id: f.pcs } }),
    () => prisma.refPaymentTerm.deleteMany({ where: { id: f.term } }),
    () => prisma.refWarehouse.deleteMany({ where: { id: f.warehouse } })
  );
});

after(async () => {
  await prisma.finArCreditApplication.deleteMany({ where: { id: { in: ids.ca } } });
  await prisma.finArCreditNoteLine.deleteMany({ where: { credit_note_id: { in: ids.cn } } });
  await prisma.finArCreditNote.deleteMany({ where: { id: { in: ids.cn } } });
  const items = await prisma.finArItem.findMany({ where: { partner_id: f.customer }, select: { id: true } });
  await prisma.finArLedger.deleteMany({ where: { item_id: { in: items.map((i) => i.id) } } });
  await prisma.finArItem.deleteMany({ where: { id: { in: items.map((i) => i.id) } } });
  await prisma.finArInvoiceLine.deleteMany({ where: { invoice_id: { in: ids.inv } } });
  await prisma.finArInvoice.deleteMany({ where: { id: { in: ids.inv } } });
  await prisma.finCashBankTx.deleteMany({ where: { id: { in: ids.rc } } });
  for (const [k, list] of Object.entries({ fin_ar_credit_application: ids.ca, fin_ar_credit_note: ids.cn, fin_ar_invoice: ids.inv, fin_cash_bank_tx: ids.rc })) {
    await prisma.auditLog.deleteMany({ where: { entity_key: k, row_id: { in: list } } });
  }
  await cleanupDecisions(ids.rn);
  await prisma.logReceiptNote.deleteMany({ where: { id: { in: ids.rn } } });
  await prisma.auditLog.deleteMany({ where: { entity_key: "log_receipt_note", row_id: { in: ids.rn } } });
  await prisma.salReturnLine.deleteMany({ where: { return_id: { in: ids.sr } } });
  await prisma.salReturn.deleteMany({ where: { id: { in: ids.sr } } });
  await prisma.logDeliveryNoteTracking.deleteMany({ where: { line: { delivery_note_id: { in: ids.dn } } } });
  await prisma.logDeliveryNoteLine.deleteMany({ where: { delivery_note_id: { in: ids.dn } } });
  await prisma.logDeliveryNote.deleteMany({ where: { id: { in: ids.dn } } });
  await prisma.salDeliveryOrderLine.deleteMany({ where: { delivery_order_id: { in: ids.do } } });
  await prisma.salDeliveryOrder.deleteMany({ where: { id: { in: ids.do } } });
  await prisma.salOrderLine.deleteMany({ where: { order_id: { in: ids.so } } });
  await prisma.salOrder.deleteMany({ where: { id: { in: ids.so } } });
  await prisma.salCustomerOrderLine.deleteMany({ where: { order_id: { in: ids.co } } });
  await prisma.salCustomerOrder.deleteMany({ where: { id: { in: ids.co } } });
  for (const [k, list] of Object.entries({ sal_return: ids.sr, log_delivery_note: ids.dn, sal_delivery_order: ids.do, sal_order: ids.so, sal_customer_order: ids.co })) {
    await prisma.auditLog.deleteMany({ where: { entity_key: k, row_id: { in: list } } });
  }
  for (const [k, v] of savedSettings) await prisma.sysSetting.update({ where: { setting_key: k }, data: { setting_value: v } });
  await cleanupFixtures();
  for (const c of cleanups) await c();
  await cleanupFiscalYear();
  await disconnect();
});

describe("what the form offers", () => {
  test("the PO Customer with a posted Delivery Note, and that note's line with what left", async () => {
    const o = await salesReturnOptions(flow.coId);
    assert.ok(o.orders.some((x) => x.id === flow.coId), "the order is offered");
    assert.deepEqual(
      o.source?.lines.map((l) => [l.id, l.baseQty, l.held]),
      [[flow.dnLine, 40, 0]],
      "only what left on a posted note, not the 60 never sent"
    );
  });
});

describe("what a Sales Return must satisfy", () => {
  test("an approved order, a reason, its own posted note lines within what left", async () => {
    const noReason = await checkSalesReturn(prisma, header({ reason: "" }), [line(1)], null);
    assert.ok(!noReason.ok && noReason.errors.reason);
    const other = await checkSalesReturn(prisma, header({ reason: "other" }), [line(1)], null);
    assert.ok(!other.ok && other.errors.reason_note, "Lainnya needs an explanation");
    const early = await checkSalesReturn(prisma, header({ return_date: "2020-01-01" }), [line(1)], null);
    assert.ok(!early.ok && early.errors.return_date);
    const twice = await checkSalesReturn(prisma, header(), [line(1), line(2)], null);
    assert.ok(!twice.ok && /lebih dari sekali/.test(twice.errors["lines.1.delivery_note_line_id"]));
    const tooMuch = await checkSalesReturn(prisma, header(), [line(40.0001)], null);
    assert.ok(!tooMuch.ok && /Melebihi sisa/.test(tooMuch.errors["lines.0.qty"]));
    const stranger = await checkSalesReturn(prisma, header(), [line(1, 0)], null);
    assert.ok(!stranger.ok && stranger.errors["lines.0.delivery_note_line_id"]);
    const none = await checkSalesReturn(prisma, header(), [], null);
    assert.ok(!none.ok && none.errors._lines);
    assert.ok((await checkSalesReturn(prisma, header(), [line(40)], null)).ok, "exactly what left");
  });
});

describe("returns share what left on a note line", () => {
  test("a Draft holds its quantity, numbered SR/YYYY/MM/NNNN, and writes nothing to the books", async () => {
    const journals = await prisma.accJournal.count();
    const stock = await prisma.logStockLedger.count();
    const r = await create(header(), [line(30)]);
    assert.ok(r.ok, JSON.stringify(r));
    assert.match(r.returnNo, /^SR\/\d{4}\/\d{2}\/\d{4,}$/);
    assert.equal(await prisma.accJournal.count(), journals);
    assert.equal(await prisma.logStockLedger.count(), stock);
    const o = await salesReturnOptions(flow.coId);
    assert.equal(o.source?.lines[0].held, 30);
    const second = await checkSalesReturn(prisma, header(), [line(11)], null);
    assert.ok(!second.ok && /Melebihi sisa/.test(second.errors["lines.0.qty"]), "only 10 left");
    // Its own quantity never counts against itself on edit.
    const upd = await updateSalesReturn(r.id, header({ note: "ubah" }), [line(40)], actor);
    assert.ok(upd.ok, JSON.stringify(upd));
  });

  test("cancelling and rejecting give the quantity back", async () => {
    const draft = (await getSalesReturn(ids.sr[0]))!;
    assert.deepEqual(await transitionSalesReturn(draft.id, "cancel", actor, "salah input"), { ok: true });
    const r = await create(header(), [line(40)]);
    assert.ok(r.ok);
    assert.deepEqual(await transitionSalesReturn(r.id, "submit", actor), { ok: true });
    assert.deepEqual(await transitionSalesReturn(r.id, "reject", actor, "tidak terbukti rusak"), { ok: true });
    const o = await salesReturnOptions(flow.coId);
    assert.equal(o.source?.lines[0].held, 0);
  });

  test("approved, then closed by hand: it keeps only what was received", async () => {
    const r = await create(header(), [line(25)]);
    assert.ok(r.ok);
    assert.deepEqual(await transitionSalesReturn(r.id, "approve", actor), {
      ok: false,
      errors: { _form: "Sales Return berstatus ini tidak dapat di-setujui." },
    });
    assert.deepEqual(await transitionSalesReturn(r.id, "submit", actor), { ok: true });
    const locked = await updateSalesReturn(r.id, header(), [line(5)], actor);
    assert.ok(!locked.ok && locked.errors._form, "a submitted return is not edited");
    assert.deepEqual(await transitionSalesReturn(r.id, "approve", actor), { ok: true });
    assert.equal((await getSalesReturn(r.id))!.status, "Open");
    const noReason = await transitionSalesReturn(r.id, "close", actor, "");
    assert.ok(!noReason.ok && noReason.errors.reason);
    // What a Receipt Note would write once received (step 2).
    await prisma.salReturnLine.updateMany({ where: { return_id: r.id }, data: { received_qty: 5 } });
    assert.deepEqual(await transitionSalesReturn(r.id, "close", actor, "sisanya tidak dikirim"), { ok: true });
    const o = await salesReturnOptions(flow.coId);
    assert.equal(o.source?.lines[0].held, 5);
  });

  test("the header offers only what the status and the permissions allow", () => {
    const all = salesReturnAbilities(["SALES_RETURN_SUBMIT", "SALES_RETURN_APPROVE", "SALES_RETURN_CANCEL", "SALES_RETURN_CLOSE"]);
    assert.deepEqual(availableSalesReturnActions("Draft", all), ["cancel", "submit"]);
    assert.deepEqual(availableSalesReturnActions("Submitted", all), ["reject", "approve"]);
    assert.deepEqual(availableSalesReturnActions("Open", all), ["close"]);
    assert.deepEqual(availableSalesReturnActions("Closed", all), []);
  });
});

// ------------------------------------------- step 2: the goods come back (P288)

describe("a Receipt Note sales_return brings the goods back", () => {
  let srId = 0;
  let srLine = 0;
  let dnTracking = 0;
  const lot = (qty: number, statusId: number) => ({ tracking_no: "", expiry_date: "", source_tracking_id: dnTracking, qty, location_id: null, stock_status_id: statusId });
  const head = () => ({ purpose: SALES_RETURN, source_doc_id: srId, rn_date: today, warehouse_id: f.warehouse, supplier_dn_no: "", note: "" });

  before(async () => {
    const r = await create(header(), [line(10)]);
    assert.ok(r.ok, JSON.stringify(r));
    srId = r.id;
    for (const a of ["submit", "approve"] as const) assert.deepEqual(await transitionSalesReturn(srId, a, actor), { ok: true });
    srLine = (await prisma.salReturnLine.findFirstOrThrow({ where: { return_id: srId } })).id;
    dnTracking = (await prisma.logDeliveryNoteTracking.findFirstOrThrow({ where: { delivery_note_line_id: flow.dnLine } })).id;
    f.available = (await prisma.sysStockStatus.findUniqueOrThrow({ where: { status_label: "TERSEDIA" } })).id;
    f.blocked = (await prisma.sysStockStatus.findFirstOrThrow({ where: { status_label: { not: "TERSEDIA" } } })).id;
  });

  test("offers the Open return with the lot that left and what may come back", async () => {
    const o = await returnReceiptOptions();
    const mine = o.returns.find((r) => r.id === srId)!;
    assert.ok(mine, "the Open return is offered");
    assert.deepEqual(mine.lines.map((l) => [l.qty, l.held, l.warehouseId, l.trackings.map((t) => [t.id, t.baseQty, t.room, t.cost])]), [
      [10, 0, f.warehouse, [[dnTracking, 40, 40, 400_000]]],
    ]);
  });

  test("refuses lots it cannot take, and a Draft holds the return and blocks Tutup", async () => {
    const tooMuch = await createReceiptNote(head(), [{ source_doc_line_id: srLine, qty: 11, note: "", lots: [lot(11, f.available)] }], actor);
    assert.ok(!tooMuch.ok && /Melebihi sisa Sales Return/.test(tooMuch.errors["lines.0.qty"]));
    const noStatus = await createReceiptNote(head(), [{ source_doc_line_id: srLine, qty: 4, note: "", lots: [lot(4, 0)] }], actor);
    assert.ok(!noStatus.ok && /status stok/.test(noStatus.errors["lines.0.lots"]));
    const r = await createReceiptNote(head(), [{ source_doc_line_id: srLine, qty: 4, note: "", lots: [lot(4, f.available)] }], actor);
    assert.ok(r.ok, JSON.stringify(r));
    ids.rn.push(r.id);
    assert.match(r.rnNo, /^RN\/\d{4}\/\d{2}\/\d{4,}$/, "the PO Customer has PPN, so the plain series (P109)");
    assert.match((await prisma.$transaction((tx) => liveReturnReceiptRefusal(tx, srId))) ?? "", /Receipt Note Draft/);
    const partial = await transitionReceiptNote(r.id, "post", actor);
    assert.ok(partial.ok, JSON.stringify(partial));
    // One No. Stok is one tracking row of a line.
    const twice = await createReceiptNote(head(), [{ source_doc_line_id: srLine, qty: 6, note: "", lots: [lot(4, f.available), lot(1, f.blocked)] }], actor);
    assert.ok(!twice.ok && /lebih dari sekali/.test(twice.errors["lines.0.lots"]));
    // The second receipt brings the rest.
    const rest = await createReceiptNote(head(), [{ source_doc_line_id: srLine, qty: 6, note: "", lots: [lot(5, f.available)] }], actor);
    assert.ok(rest.ok, JSON.stringify(rest));
    ids.rn.push(rest.id);
    const short = await transitionReceiptNote(rest.id, "post", actor);
    assert.ok(!short.ok && /Lengkapi lotnya/.test(short.errors._form), "posting needs the lots in full");
    assert.ok((await updateReceiptNote(rest.id, head(), [{ source_doc_line_id: srLine, qty: 6, note: "", lots: [lot(6, f.available)] }], actor)).ok);
  });

  test("not billed yet: posting returns the stock at the value it left at, out of Barang Terkirim Belum Ditagih, and closes the return (P413)", async () => {
    const [first, second] = ids.rn;
    const firstNote = await prisma.logReceiptNote.findUniqueOrThrow({ where: { id: first }, include: { lines: { include: { trackings: true } } } });
    assert.equal(firstNote.base_cost_amount.toNumber(), 40_000, "4 of the 40 that left at 400.000");
    const posted = await transitionReceiptNote(second, "post", actor);
    assert.ok(posted.ok, JSON.stringify(posted));
    assert.deepEqual(posted.closed, [(await getSalesReturn(srId))!.returnNo], "every line back: the return closes itself");
    const note = await prisma.logReceiptNote.findUniqueOrThrow({ where: { id: second } });
    assert.equal(note.base_cost_amount.toNumber(), 60_000, "6 of the 40 at 10.000 each, cumulative");
    const noteLine = await prisma.logReceiptNoteLine.findFirstOrThrow({ where: { receipt_note_id: second } });
    assert.equal(noteLine.cost_amount.toNumber(), 60_000, "a return has one measure (MC2)");
    const lines = await prisma.accJournalLine.findMany({ where: { journal_id: note.journal_id! } });
    const sent = await mapped("goods_delivered_account");
    const inv = Number((await prisma.sysSetting.findUniqueOrThrow({ where: { setting_key: "inventory_account" } })).setting_value);
    assert.equal(lines.filter((l) => l.account_id === inv).reduce((a, l) => a + l.debit_amount.toNumber(), 0), 60_000);
    assert.deepEqual(lines.filter((l) => l.kredit_amount.toNumber() > 0).map((l) => [l.account_id, l.partner_id, l.kredit_amount.toNumber()]), [[sent, f.customer, 60_000]], "HPP was never booked, so none is reversed");
    assert.equal(noteLine.is_invoiced, false);
    assert.equal(await glBalance(sent), 300_000, "30 of the 40 still wait for their Invoice");
    assert.equal(await waiting(), 300_000);
    const back = await prisma.logStockBalance.findMany({ where: { item_id: f.goods, warehouse_id: f.warehouse, tracking_id: f.lot } });
    assert.equal(back.find((b) => b.stock_status_id === f.available)?.qty_balance.toNumber(), 60 + 10, "the same lot, Tersedia");
    assert.equal((await prisma.salReturnLine.findUniqueOrThrow({ where: { id: srLine } })).received_qty.toNumber(), 10);
    assert.equal((await prisma.logDeliveryNoteLine.findUniqueOrThrow({ where: { id: flow.dnLine } })).returned_qty.toNumber(), 10);
  });
});

// ------------------------------------- step 3: the Invoice bills what is left (P287)

const mapped = async (k: string) => Number((await prisma.sysSetting.findUniqueOrThrow({ where: { setting_key: k } })).setting_value);
const glBalance = async (accountId: number) => {
  const s = await prisma.accJournalLine.aggregate({ where: { account_id: accountId }, _sum: { debit_amount: true, kredit_amount: true } });
  return (s._sum.debit_amount?.toNumber() ?? 0) - (s._sum.kredit_amount?.toNumber() ?? 0);
};
const waiting = async () => (await prisma.logDeliveryNoteLine.findUniqueOrThrow({ where: { id: flow.dnLine } })).base_unbilled_amount.toNumber();

describe("the Invoice bills what is left after returns", () => {
  test("a note line with 10 of its 40 back offers 30 to bill, and says what came back", async () => {
    const [line] = await invoiceSourceLines({ lineIds: [flow.dnLine] });
    assert.equal(line.qty, 30);
    assert.equal(line.returnedQty, 10);
    const o = await invoiceOptions();
    const mine = o.orders.find((x) => x.id === flow.coId)?.noteLines.find((l) => l.id === flow.dnLine);
    assert.equal(mine?.qty, 30, "the form offers the same 30");
  });
});

// ------------------------------ step 4: a Credit Note for goods back after billing (P292)

describe("a Credit Note credits what came back after the Invoice", () => {
  let srId = 0;
  let invId = 0;
  let invLine = 0;
  let rnId = 0;
  let rnLine = 0;
  const acc = {} as Record<string, number>;
  const krt: number[] = [];

  before(async () => {
    const sub = async (label: string) =>
      (await prisma.accAccountSubcategory.findFirstOrThrow({ where: { subcategory_label: { startsWith: label } }, orderBy: { id: "asc" } })).subcategory_label;
    acc.ar = await makeAccount({ subcategoryLabel: await sub("1"), partnerCategoryLabel: "Customer" });
    acc.vat = await makeAccount({ subcategoryLabel: await sub("2"), normalBalance: "Kredit" });
    acc.rev = await makeAccount({ subcategoryLabel: await sub("4"), normalBalance: "Kredit" });
    acc.ret = await makeAccount({ subcategoryLabel: await sub("4") });
    for (const [k, v] of [
      ["receivable_account", acc.ar],
      ["sales_revenue_account", acc.rev],
      ["output_vat_account", acc.vat],
      ["sales_return_account", acc.ret],
    ] as const) {
      await setMapping(k, String(v));
    }
    const idr = (await prisma.refCurrency.findFirstOrThrow({ where: { currency_label: "IDR" } })).id;
    const bankAcc = await makeAccount({ subcategoryLabel: await sub("1") });
    f.bank = (
      await prisma.mCashBank.create({
        data: { cash_bank_code: `test.${key("BANK")}`, cash_bank_label: key("BANK"), cash_bank_name: "Bank Uji", cash_bank_type: "Bank", currency_id: idr, account_id: bankAcc, created_by: actor },
      })
    ).id;
    // Bill the 30 left on the note: DPP 30.000, PPN round(12 % × 27.500) = 3.300.
    const inv = await createInvoice(
      { customer_order_id: flow.coId, invoice_date: today, address_id: flow.address, cash_bank_id: f.bank, note: "" },
      [{ delivery_note_line_id: flow.dnLine }],
      [],
      actor
    );
    assert.ok(inv.ok, JSON.stringify(inv));
    ids.inv.push(inv.id);
    invId = inv.id;
    const posted = await transitionInvoice(inv.id, "post", actor);
    assert.ok(posted.ok, JSON.stringify(posted));
    f.hppAfterInvoice = await glBalance(await mapped("cogs_account"));
    f.sentAfterInvoice = await glBalance(await mapped("goods_delivered_account"));
    invLine = (await prisma.finArInvoiceLine.findFirstOrThrow({ where: { invoice_id: inv.id } })).id;
    // Then 5 more come back.
    const r = await create(header(), [line(5)]);
    assert.ok(r.ok, JSON.stringify(r));
    srId = r.id;
    for (const a of ["submit", "approve"] as const) await transitionSalesReturn(srId, a, actor);
    const srLine = (await prisma.salReturnLine.findFirstOrThrow({ where: { return_id: srId } })).id;
    const dnTracking = (await prisma.logDeliveryNoteTracking.findFirstOrThrow({ where: { delivery_note_line_id: flow.dnLine } })).id;
    const lots = [{ tracking_no: "", expiry_date: "", source_tracking_id: dnTracking, qty: 5, location_id: null, stock_status_id: f.available }];
    const rn = await createReceiptNote(
      { purpose: SALES_RETURN, source_doc_id: srId, rn_date: today, warehouse_id: f.warehouse, supplier_dn_no: "", note: "" },
      [{ source_doc_line_id: srLine, qty: 5, note: "", lots }],
      actor
    );
    assert.ok(rn.ok, JSON.stringify(rn));
    ids.rn.push(rn.id);
    assert.ok((await transitionReceiptNote(rn.id, "post", actor)).ok);
    rnId = rn.id;
    rnLine = (await prisma.logReceiptNoteLine.findFirstOrThrow({ where: { receipt_note_id: rn.id } })).id;
  });

  test("the Invoice booked HPP for the 30 it billed and emptied the clearing account; a return after it waits in Penampung Retur, HPP untouched (P413)", async () => {
    assert.deepEqual([f.hppAfterInvoice, f.sentAfterInvoice], [300_000, 0]);
    const dn = await prisma.logDeliveryNoteLine.findUniqueOrThrow({ where: { id: flow.dnLine } });
    assert.deepEqual([dn.billed_qty.toNumber(), dn.base_unbilled_amount.toNumber()], [30, 0]);
    assert.equal((await prisma.logReceiptNoteLine.findUniqueOrThrow({ where: { id: rnLine } })).is_invoiced, true);
    assert.deepEqual([await glBalance(await mapped("cogs_account")), await glBalance(await mapped("goods_delivered_account")), await glBalance(await mapped("return_holding_account"))], [300_000, 0, -50_000]);
    assert.equal((await prisma.logReceiptNoteLine.findUniqueOrThrow({ where: { id: rnLine } })).base_held_amount?.toNumber(), 50_000);
  });

  test("db:reconcile proves the clearing account against the note lines, and catches a tampered one", async () => {
    const checks = CHECKS.filter((c) => c.area === "billing" && /P413/.test(c.name));
    assert.equal(checks.length, 3);
    const rows = async (db: Pick<typeof prisma, "$queryRawUnsafe">, i: number) => ((await db.$queryRawUnsafe(checks[i].sql)) as unknown[]).length;
    const base = [await rows(prisma, 0), await rows(prisma, 1), await rows(prisma, 2)];
    for (const [i, sql] of [
      `UPDATE log_delivery_note_line SET base_unbilled_amount = 1 WHERE id = ${flow.dnLine}`,
      `UPDATE log_receipt_note_line SET base_held_amount = 1 WHERE id = ${rnLine}`,
      `UPDATE log_delivery_note_line SET billed_qty = 29 WHERE id = ${flow.dnLine}`,
    ].entries()) {
      await assert.rejects(
        prisma.$transaction(async (tx) => {
          await tx.$executeRawUnsafe(sql);
          assert.ok((await rows(tx, i)) > base[i], checks[i].name);
          throw new Error("rollback");
        }),
        /rollback/
      );
    }
  });

  test("offers an Open Keputusan Retur with the Invoice that billed its Ganti Uang goods (SR41)", async () => {
    assert.ok(!(await creditNoteOptions()).decisions.some((d) => d.receiptNoteId === rnId), "nothing before it is decided");
    // Decided in two parts, 2 then 3.
    for (const q of [2, 3]) krt.push(await refundDecision(rnId, rnLine, q));
    const mine = (await creditNoteOptions()).decisions.find((d) => d.id === krt[0])?.invoices.find((i) => i.id === invId);
    assert.deepEqual(mine?.lines.map((l) => [l.id, l.credit?.receiptNoteLineId, l.credit?.qty, l.returnedAfter, l.held]), [[invLine, rnLine, 2, 5, 0]]);
  });

  test("a decision is required, and each of its lines goes whole into one Credit Note", async () => {
    const none = await createCreditNote(cnHead(null, invId), actor);
    assert.ok(!none.ok && none.errors.return_decision_id);
    const a = await createCreditNote(cnHead(krt[0], invId, { customer_return_no: "NR-1" }), actor);
    assert.ok(a.ok, JSON.stringify(a));
    ids.cn.push(a.id);
    assert.match(a.creditNo, /^CNS\/\d{4}\/\d{2}\/\d{4,}$/);
    const again = await createCreditNote(cnHead(krt[0], invId), actor);
    assert.ok(!again.ok && again.errors.invoice_id, "the Draft already takes the line");
    const b = await createCreditNote(cnHead(krt[1], invId), actor);
    assert.ok(b.ok, JSON.stringify(b));
    ids.cn.push(b.id);
    assert.ok((await updateCreditNote(b.id, cnHead(krt[1], invId, { note: "x" }), actor)).ok);
    assert.ok(!(await updateCreditNote(b.id, cnHead(krt[0], invId), actor)).ok, "its decision is locked");
    const guard = await transitionReturnDecision(krt[0], "close", actor, creditedOnReceiptLines, "x", liveDecisionCreditRefusal);
    assert.ok(!guard.ok && /Credit Note Draft/.test(guard.errors._form), JSON.stringify(guard));
  });

  test("a Draft made before Keputusan Retur can only be cancelled", async () => {
    const c = await prisma.finArCreditNote.findUniqueOrThrow({ where: { id: ids.cn[0] } });
    await prisma.finArCreditNote.update({ where: { id: c.id }, data: { return_decision_id: null } });
    const edit = await updateCreditNote(c.id, cnHead(null, invId), actor);
    assert.ok(!edit.ok && /Keputusan Retur/.test(edit.errors._form));
    const post = await transitionCreditNote(c.id, "post", actor);
    assert.ok(!post.ok && /Keputusan Retur/.test(post.errors._form));
    await prisma.finArCreditNote.update({ where: { id: c.id }, data: { return_decision_id: c.return_decision_id } });
  });

  test("goods whose return reversed HPP itself (before Penampung Retur) are credited without touching either", async () => {
    await prisma.logReceiptNoteLine.update({ where: { id: rnLine }, data: { base_held_amount: null } });
    const p = await creditNotePreview(ids.cn[0], actor);
    await prisma.logReceiptNoteLine.update({ where: { id: rnLine }, data: { base_held_amount: 50_000 } });
    assert.ok(p.ok && p.lines.length === 3, JSON.stringify(p));
  });

  test("posting reverses revenue and PPN, and leaves the Invoice whole until the credit is applied", async () => {
    const [a, b] = ids.cn;
    const preview = await creditNotePreview(a, actor);
    assert.ok(preview.ok, JSON.stringify(preview));
    assert.ok((await transitionCreditNote(a, "post", actor)).ok);
    assert.ok((await transitionCreditNote(b, "post", actor)).ok);
    assert.equal((await creditedOnReceiptLines(prisma, [rnLine])).get(rnLine)?.held ?? 0, 0, "a note made from a decision is the decision's to count");
    for (const id of krt) assert.equal((await prisma.salReturnDecision.findUniqueOrThrow({ where: { id } })).status, "Closed", "carried out whole, it closes itself");
    assert.deepEqual((await decisionCreditNotes(krt[0])).map((n) => [n.id, n.status]), [[a, "Posted"]]);
    const notes = await prisma.finArCreditNote.findMany({ where: { id: { in: [a, b] } }, orderBy: { id: "asc" } });
    // 2/30, then 2..5 of 30, of 30.000 and 3.300 — each rounded once, cumulatively.
    assert.deepEqual(
      notes.map((n) => [n.dpp_amount.toNumber(), n.ppn_amount.toNumber(), n.total_amount.toNumber()]),
      [
        [2_000, 220, 2_220],
        [3_000, 330, 3_330],
      ]
    );
    const lines = await prisma.accJournalLine.findMany({ where: { journal_id: { in: notes.map((n) => n.journal_id!) } } });
    const sum = (id: number, side: "debit_amount" | "kredit_amount") => lines.filter((l) => l.account_id === id).reduce((x, l) => x + l[side].toNumber(), 0);
    assert.deepEqual([sum(acc.ret, "debit_amount"), sum(acc.vat, "debit_amount"), sum(acc.ar, "kredit_amount")], [5_000, 550, 5_550]);
    const [hold, hpp] = [await mapped("return_holding_account"), await mapped("cogs_account")];
    assert.deepEqual([sum(hold, "debit_amount"), sum(hpp, "kredit_amount")], [50_000, 50_000], "what waited becomes the HPP given back");
    assert.deepEqual([await glBalance(hold), await glBalance(hpp)], [0, 250_000]);
    const where = { item_type: "Invoice", source_doc_id: invId, partner_id: f.customer } as const;
    const whole = await prisma.finArItem.findFirstOrThrow({ where });
    assert.equal(whole.current_balance.toNumber(), 33_300, "posting a Credit Note never lowers its Invoice (P330)");
    // Applying it is a step of its own.
    const docTypeId = (await prisma.finArItem.findUniqueOrThrow({ where: { id: notes[0].ar_item_id! } })).source_doc_type_id;
    await prisma.$transaction(async (tx) => {
      for (const n of notes) {
        const move = await applyReturnCredit(tx, {
          returnItemId: n.ar_item_id!,
          invoiceItemId: whole.id,
          amount: n.total_amount.toNumber(),
          date: today,
          doc: { docTypeId, docId: n.id, no: n.credit_no },
          notes: { invoice: "Uji", ret: "Uji" },
          actorId: actor,
        });
        assert.equal(move.fx, 0);
      }
    });
    const item = await prisma.finArItem.findFirstOrThrow({ where });
    assert.equal(item.current_balance.toNumber(), 33_300 - 5_550);
    const ret = await prisma.finArItem.findMany({ where: { item_type: "Return", partner_id: f.customer }, orderBy: { id: "asc" } });
    assert.deepEqual(
      ret.map((r) => [r.original_amount.toNumber(), r.current_balance.toNumber()]),
      [
        [2_220, 0],
        [3_330, 0],
      ],
      "used up against the Invoice"
    );
    assert.ok(!(await creditNoteOptions()).decisions.some((d) => krt.includes(d.id)), "nothing left to credit");
    const stored = await prisma.finArCreditNoteLine.findMany({ where: { credit_note_id: { in: [a, b] } } });
    assert.ok(stored.every((l) => l.receipt_note_line_id === rnLine), "each line names the Receipt Note line it credits");
    assert.ok(!(await transitionCreditNote(a, "cancel", actor, "x")).ok, "a posted Credit Note is final");
  });
});

// ------------------------------------- step 5: receipts and reports after a credit (P293)

describe("receipts and reports read an Invoice net of its Credit Notes", () => {
  const invId = () => ids.inv[0];

  test("the receipt asks for the total less what Credit Notes applied", async () => {
    const bill = (await cashReceiptOptions()).bills.find((b) => b.kind === "fin_ar_invoice" && b.id === invId())!;
    assert.deepEqual([bill.total, bill.paid, bill.open, bill.dpp, bill.ppn], [27_750, 0, 27_750, 25_000, 2_750]);
    assert.deepEqual([(await invoicePayStates([invId()]))[invId()].open], [27_750]);
  });

  test("paying what is left settles the Invoice, and no more is taken", async () => {
    const receipt = (cash: number) => ({
      purpose: "customer_receipt",
      tx_date: today,
      partner_id: f.customer,
      cash_bank_id: f.bank,
      bank_ref: "TRF",
      note: "",
      bank_charge: 0,
      lines: [{ doc_type: "fin_ar_invoice" as const, doc_id: invId(), settled: cash }],
    });
    assert.ok(!(await createCashReceipt(receipt(27_751), actor)).ok, "more than is left is refused");
    const r = await createCashReceipt(receipt(27_750), actor);
    assert.ok(r.ok, JSON.stringify(r));
    ids.rc.push(r.id);
    assert.deepEqual(await transitionCashReceipt(r.id, "post", actor), { ok: true });
    const state = (await invoicePayStates([invId()]))[invId()];
    assert.deepEqual([state.state, state.open], ["Paid", 0]);
    assert.ok(!(await unpaidSalesInvoiceIds()).includes(invId()));
    const item = await prisma.finArItem.findFirstOrThrow({ where: { item_type: "Invoice", source_doc_id: invId(), partner_id: f.customer } });
    assert.equal(item.current_balance.toNumber(), 0);
  });

  test("Piutang Usaha holds the Retur items, turned round, and nets to the General Ledger", async () => {
    const book = await arBook("Invoice", { from: today, to: today }, [f.customer]);
    const [subject] = book.subjects;
    // Invoice 33.300 raised, then lowered by 5.550 credited and 27.750 paid; each Retur item lowers by its total and rises back as it is used.
    assert.deepEqual([subject.raised, subject.lowered, subject.closing], [33_300 + 5_550, 33_300 + 5_550, 0]);
    assert.equal(subject.items.length, 3, "the Invoice and its two Credit Notes");
  });

  test("Umur Piutang shows open customer credit in its own column, out of the buckets", () => {
    const row = { id: 1, partnerId: 9, partnerLabel: "C", partnerName: "C", date: today, dueDate: today, open: 1_000, sourceNo: "X", sourceTable: "fin_ar_invoice", sourceId: 1 };
    const r = foldAging([row], [], today, [{ ...row, id: 2, open: 300, sourceTable: "fin_ar_credit_note" }]);
    assert.deepEqual([r.totals.invoice, r.totals.credit, r.totals.net], [1_000, 300, 700]);
    assert.equal(r.partners[0].credits.length, 1);
  });

  test("no Retur item of this customer is left open once used up", async () => {
    assert.equal((await openArItemsAsOf("Return", today, f.customer)).length, 0);
  });
});

// ---------------------- step 7: customer credit refunded or used by the next Invoice (P295)

describe("customer credit left on a Credit Note is refunded or used by the next Invoice", () => {
  let cnId = 0;
  let retItem = 0;

  before(async () => {
    // Five more come back after the Invoice was paid: the credit has nothing to apply to.
    const r = await create(header(), [line(5)]);
    assert.ok(r.ok, JSON.stringify(r));
    for (const a of ["submit", "approve"] as const) await transitionSalesReturn(r.id, a, actor);
    const srLine = (await prisma.salReturnLine.findFirstOrThrow({ where: { return_id: r.id } })).id;
    const dnTracking = (await prisma.logDeliveryNoteTracking.findFirstOrThrow({ where: { delivery_note_line_id: flow.dnLine } })).id;
    const lots = [{ tracking_no: "", expiry_date: "", source_tracking_id: dnTracking, qty: 5, location_id: null, stock_status_id: f.available }];
    const rn = await createReceiptNote(
      { purpose: SALES_RETURN, source_doc_id: r.id, rn_date: today, warehouse_id: f.warehouse, supplier_dn_no: "", note: "" },
      [{ source_doc_line_id: srLine, qty: 5, note: "", lots }],
      actor
    );
    assert.ok(rn.ok, JSON.stringify(rn));
    ids.rn.push(rn.id);
    assert.ok((await transitionReceiptNote(rn.id, "post", actor)).ok);
    const rnLine = (await prisma.logReceiptNoteLine.findFirstOrThrow({ where: { receipt_note_id: rn.id } })).id;
    const cn = await createCreditNote(cnHead(await refundDecision(rn.id, rnLine, 5), ids.inv[0]), actor);
    assert.ok(cn.ok, JSON.stringify(cn));
    ids.cn.push(cn.id);
    cnId = cn.id;
    assert.ok((await transitionCreditNote(cn.id, "post", actor)).ok);
    const n = await prisma.finArCreditNote.findUniqueOrThrow({ where: { id: cn.id } });
    retItem = n.ar_item_id!;
    assert.equal(n.total_amount.toNumber(), 5_550);
  });

  test("Umur Piutang reads the open credit", async () => {
    const open = await openArItemsAsOf("Return", today, f.customer);
    assert.deepEqual(open.map((o) => o.open), [5_550]);
  });

  test("a refund pays part of it back: Dr Piutang Usaha / Cr Kas & Bank, no tax", async () => {
    const refund = (cash: number) => ({
      purpose: "customer_refund",
      tx_date: today,
      partner_id: f.customer,
      cash_bank_id: f.bank,
      bank_ref: "",
      note: "",
      bank_charge: 0,
      lines: [{ doc_type: "fin_ar_credit_note" as const, doc_id: cnId, settled: cash }],
    });
    const offered = (await cashPaymentOptions()).bills.find((b) => b.kind === "fin_ar_credit_note" && b.id === cnId);
    assert.deepEqual([offered?.total, offered?.open], [5_550, 5_550]);
    assert.ok(!(await createCashPayment(refund(5_551), actor)).ok, "never more than the credit left");
    const p = await createCashPayment(refund(2_000), actor);
    assert.ok(p.ok, JSON.stringify(p));
    ids.rc.push(p.id);
    const posted = await transitionCashPayment(p.id, "post", actor);
    assert.ok(posted.ok, JSON.stringify(posted));
    const t = await prisma.finCashBankTx.findUniqueOrThrow({ where: { id: p.id } });
    const jl = await prisma.accJournalLine.findMany({ where: { journal_id: t.journal_id! }, orderBy: { sequence_no: "asc" } });
    const ar = Number((await prisma.sysSetting.findUniqueOrThrow({ where: { setting_key: "receivable_account" } })).setting_value);
    assert.deepEqual(
      jl.map((l) => [l.account_id === ar, l.partner_id, l.debit_amount.toNumber(), l.kredit_amount.toNumber()]),
      [
        [true, f.customer, 2_000, 0],
        [false, null, 0, 2_000],
      ]
    );
    const item = await prisma.finArItem.findUniqueOrThrow({ where: { id: retItem } });
    assert.deepEqual([item.current_balance.toNumber(), item.paid_amount.toNumber()], [3_550, 2_000]);
  });

  test("receiving goods already billed posts no Credit Note; it is made by hand from the decision and left open (P402, P413)", async () => {
    // Ten more leave on a new Delivery Note, billed by a new Invoice: DPP 10.000, PPN 1.100. Five come back.
    const doLine = await prisma.salDeliveryOrderLine.findFirstOrThrow({ where: { delivery_order_id: ids.do[0] } });
    const dn = await createDeliveryNote(
      { source_doc_id: ids.do[0], dn_date: today, vehicle_no: "", driver_name: "", note: "" },
      [{ source_doc_line_id: doLine.id, qty: 10, note: "", picks: [{ tracking_id: f.lot, base_qty: 10 }] }],
      actor
    );
    assert.ok(dn.ok, JSON.stringify(dn));
    ids.dn.push(dn.id);
    assert.ok((await transitionDeliveryNote(dn.id, "post", actor)).ok);
    const dnLine = (await prisma.logDeliveryNoteLine.findFirstOrThrow({ where: { delivery_note_id: dn.id } })).id;
    const inv = await createInvoice({ customer_order_id: flow.coId, invoice_date: today, address_id: flow.address, cash_bank_id: f.bank, note: "" }, [{ delivery_note_line_id: dnLine }], [], actor);
    assert.ok(inv.ok, JSON.stringify(inv));
    ids.inv.push(inv.id);
    assert.ok((await transitionInvoice(inv.id, "post", actor)).ok);

    const r = await create(header({ customer_return_no: "NR-0380" }), [{ ...line(5), delivery_note_line_id: dnLine }]);
    assert.ok(r.ok, JSON.stringify(r));
    for (const a of ["submit", "approve"] as const) await transitionSalesReturn(r.id, a, actor);
    const srLine = (await prisma.salReturnLine.findFirstOrThrow({ where: { return_id: r.id } })).id;
    const dnTracking = (await prisma.logDeliveryNoteTracking.findFirstOrThrow({ where: { delivery_note_line_id: dnLine } })).id;
    const rn = await createReceiptNote(
      { purpose: SALES_RETURN, source_doc_id: r.id, rn_date: today, warehouse_id: f.warehouse, supplier_dn_no: "", note: "" },
      [{ source_doc_line_id: srLine, qty: 5, note: "", lots: [{ tracking_no: "", expiry_date: "", source_tracking_id: dnTracking, qty: 5, location_id: null, stock_status_id: f.available }] }],
      actor
    );
    assert.ok(rn.ok, JSON.stringify(rn));
    ids.rn.push(rn.id);
    // The confirmation shows the stock journal only: nothing on Penjualan, HPP or Piutang (SR23, SR37).
    const preview = await receiptNotePreview(rn.id, actor);
    assert.ok(preview.ok, JSON.stringify(preview));
    assert.equal(preview.lines.length, 2, "Persediaan / Penampung Retur only");
    const posted = await transitionReceiptNote(rn.id, "post", actor);
    assert.ok(posted.ok, JSON.stringify(posted));
    assert.equal(await prisma.finArCreditNote.count({ where: { invoice_id: inv.id } }), 0, "receiving credits nothing");
    const invoiceItem = await prisma.finArItem.findFirstOrThrow({ where: { item_type: "Invoice", source_doc_id: inv.id } });
    assert.equal(invoiceItem.current_balance.toNumber(), 11_100, "Piutang is untouched by the receipt");

    // Money back: the Credit Note is made by hand from the decision (SR41).
    const rnLine = (await prisma.logReceiptNoteLine.findFirstOrThrow({ where: { receipt_note_id: rn.id } })).id;
    const krt = await refundDecision(rn.id, rnLine, 5);
    const made = await createCreditNote(cnHead(krt, inv.id, { customer_return_no: "NR-0380" }), actor);
    assert.ok(made.ok, JSON.stringify(made));
    ids.cn.push(made.id);
    assert.ok((await transitionCreditNote(made.id, "post", actor)).ok);
    const n = await prisma.finArCreditNote.findUniqueOrThrow({ where: { id: made.id } });
    assert.deepEqual([n.status, n.customer_return_no, n.total_amount.toNumber(), n.dpp_amount.toNumber()], ["Posted", "NR-0380", 5_550, 5_000]);
    assert.ok(!(await createCreditNote(cnHead(krt, inv.id), actor)).ok, "nothing more in the decision to credit");
    assert.equal((await prisma.finArItem.findUniqueOrThrow({ where: { id: n.ar_item_id! } })).current_balance.toNumber(), 5_550, "the whole credit is open");
    // The receipt still asks for the whole Invoice; its DPP and PPh base fell with the credit (SR16).
    const bill = (await cashReceiptOptions()).bills.find((b) => b.kind === "fin_ar_invoice" && b.id === inv.id)!;
    assert.deepEqual([bill.total, bill.open, bill.dpp], [11_100, 11_100, 5_000]);
  });
});

// --------------------------------------- Penerapan Kredit (P332)

describe("a Penerapan Kredit takes open credit off an open Invoice", () => {
  // Open after the tests above: the first credit's 3.550 and the second's 5.550; the second Invoice's 11.100.
  const credit = () => ids.cn[2];
  const credit2 = () => ids.cn[3];
  const invoice = () => ids.inv[1];
  const head = (over = {}) => ({ customer_id: f.customer, currency_id: f.idr, application_date: today, note: "", ...over });
  const row = (credit_note_id: number, invoice_id: number, amount: number) => ({ credit_note_id, invoice_id, amount });
  const balance = async (source: number, type: "Invoice" | "Return") =>
    (await prisma.finArItem.findFirstOrThrow({ where: { partner_id: f.customer, item_type: type, source_doc_id: source } })).current_balance.toNumber();

  before(async () => {
    f.idr = (await prisma.refCurrency.findFirstOrThrow({ where: { currency_label: "IDR" } })).id;
  });

  test("offers open credit and open Invoices, and refuses what is beyond them", async () => {
    const o = await creditApplicationOptions();
    assert.equal(o.credits.find((c) => c.id === credit())?.free, 3_550);
    assert.equal(o.invoices.find((i) => i.id === invoice())?.free, 11_100);
    assert.ok(!o.invoices.some((i) => i.id === ids.inv[0]), "a paid Invoice is not offered");
    const over = await createCreditApplication(head(), [row(credit(), invoice(), 3_551)], actor);
    assert.ok(!over.ok && /Melebihi sisa kredit/.test(over.errors["lines.0.amount"]));
    const both = await createCreditApplication(head(), [row(credit2(), invoice(), 5_550), row(credit2(), ids.inv[0], 1)], actor);
    assert.ok(!both.ok && /Melebihi sisa kredit/.test(both.errors["lines.1.amount"]), "the lines of one credit add up");
    const twice = await createCreditApplication(head(), [row(credit(), invoice(), 1), row(credit(), invoice(), 1)], actor);
    assert.ok(!twice.ok && twice.errors["lines.1.invoice_id"]);
    const part = await createCreditApplication(head(), [row(credit(), invoice(), 1.5)], actor);
    assert.ok(!part.ok && /rupiah penuh/.test(part.errors["lines.0.amount"]));
    const early = await createCreditApplication(head({ application_date: "2020-01-01" }), [row(credit(), invoice(), 1)], actor);
    assert.ok(!early.ok);
    const stranger = await createCreditApplication(head({ customer_id: f.customer + 1 }), [row(credit(), invoice(), 1)], actor);
    assert.ok(!stranger.ok && stranger.errors["lines.0.credit_note_id"]);
  });

  test("a Draft holds its credit from other applications and refunds, and Batalkan gives it back", async () => {
    const a = await createCreditApplication(head(), [row(credit(), invoice(), 3_000)], actor);
    assert.ok(a.ok, JSON.stringify(a));
    ids.ca.push(a.id);
    assert.match(a.applicationNo, /^PKR\/\d{4}\/\d{2}\/\d{4,}$/);
    assert.equal(await balance(credit(), "Return"), 3_550, "a Draft moves nothing");
    assert.equal((await creditApplicationOptions()).credits.find((c) => c.id === credit())?.free, 550);
    assert.equal((await cashPaymentOptions()).bills.find((b) => b.kind === "fin_ar_credit_note" && b.id === credit())?.open, 550);
    assert.ok((await updateCreditApplication(a.id, head(), [row(credit(), invoice(), 3_550)], actor)).ok, "its own hold does not count against it");
    assert.ok(!(await updateCreditApplication(a.id, head({ customer_id: f.customer + 1 }), [row(credit(), invoice(), 1)], actor)).ok);
    const noReason = await transitionCreditApplication(a.id, "cancel", actor, " ");
    assert.ok(!noReason.ok && noReason.errors.reason);
    assert.deepEqual(await transitionCreditApplication(a.id, "cancel", actor, "salah"), { ok: true });
    assert.equal((await creditApplicationOptions()).credits.find((c) => c.id === credit())?.free, 3_550);
  });

  test("a Draft refund holds the credit too", async () => {
    const p = await createCashPayment(
      { purpose: "customer_refund", tx_date: today, partner_id: f.customer, cash_bank_id: f.bank, bank_ref: "", note: "", bank_charge: 0, lines: [{ doc_type: "fin_ar_credit_note", doc_id: credit(), settled: 1_000 }] },
      actor
    );
    assert.ok(p.ok, JSON.stringify(p));
    ids.rc.push(p.id);
    const r = await createCreditApplication(head(), [row(credit(), invoice(), 3_000)], actor, draftRefundsByCreditNotes);
    assert.ok(!r.ok && /Melebihi sisa kredit/.test(r.errors["lines.0.amount"]));
    assert.deepEqual(await transitionCashPayment(p.id, "cancel", actor, "uji"), { ok: true });
  });

  test("posting lowers both items and writes no journal in rupiah; the receipt asks for the rest", async () => {
    const a = await createCreditApplication(head(), [row(credit(), invoice(), 3_550), row(credit2(), invoice(), 1_000)], actor);
    assert.ok(a.ok, JSON.stringify(a));
    ids.ca.push(a.id);
    const journals = await prisma.accJournal.count();
    assert.deepEqual(await creditApplicationPreview(a.id, actor), { ok: true, lines: [] });
    assert.equal(await balance(credit(), "Return"), 3_550, "the preview writes nothing");
    assert.deepEqual(await transitionCreditApplication(a.id, "post", actor), { ok: true });
    assert.equal(await prisma.accJournal.count(), journals);
    assert.deepEqual([await balance(credit(), "Return"), await balance(credit2(), "Return"), await balance(invoice(), "Invoice")], [0, 4_550, 6_550]);
    const bill = (await cashReceiptOptions()).bills.find((b) => b.kind === "fin_ar_invoice" && b.id === invoice())!;
    assert.deepEqual([bill.total, bill.open, bill.dpp], [6_550, 6_550, 5_000], "asked less, its PPh base untouched by the application (SR16)");
    assert.equal((await getCreditApplication(a.id))?.status, "Posted");
    assert.ok(!(await transitionCreditApplication(a.id, "cancel", actor, "x")).ok, "a posted one is final");
    const item = await prisma.finArItem.findFirstOrThrow({ where: { item_type: "Invoice", source_doc_id: invoice(), partner_id: f.customer } });
    assert.equal(item.paid_amount.toNumber(), 0, "credit is not a payment");
    // The Credit Note's page lists what used it (P335).
    const used = await applicationsOfCreditNote(credit());
    assert.ok(used.some((u) => u.id === a.id && u.status === "Posted" && u.amount === 3_550 && u.invoiceId === invoice()));
  });

  test("in USD, across PO Customer: both legs of Piutang at their own base, the rest selisih kurs", async () => {
    const usd = await prisma.refCurrency.findFirst({ where: { currency_label: "USD" } });
    assert.ok(usd, "USD is seeded");
    const sub = (await prisma.accAccountSubcategory.findFirstOrThrow({ where: { subcategory_label: { startsWith: "5" } }, orderBy: { id: "asc" } })).subcategory_label;
    const fxAcc = await makeAccount({ subcategoryLabel: sub });
    await setMapping("fx_account", String(fxAcc));
    const docType = async (t: string) => (await prisma.sysDocType.findFirstOrThrow({ where: { doc_table: t } })).id;
    const coType = await docType("sal_customer_order");
    const inv = await prisma.finArInvoice.findUniqueOrThrow({ where: { id: invoice() } });
    const cn = await prisma.finArCreditNote.findUniqueOrThrow({ where: { id: credit() } });
    // The Invoice: 100 USD at 16.000, of another PO Customer; the credit: 40 USD at 15.000.
    const invRow = await prisma.finArInvoice.create({ data: { ...inv, id: undefined, invoice_no: key("INVUSD"), currency_id: usd.id, customer_order_id: flow.coId + 1_000_000, total_amount: 100, ar_item_id: null, journal_id: null } });
    ids.inv.push(invRow.id);
    const cnRow = await prisma.finArCreditNote.create({ data: { ...cn, id: undefined, credit_no: key("CNUSD"), currency_id: usd.id, total_amount: 40, ar_item_id: null, journal_id: null } });
    ids.cn.push(cnRow.id);
    const item = async (type: "Invoice" | "Return", table: string, docId: number, no: string, amount: number, base: number, scope: number) =>
      createArItem(prisma as never, {
        type, partnerId: f.customer, currencyId: usd!.id, date: today, dueDate: today,
        source: { docTypeId: await docType(table), docId, no }, createdBy: { docTypeId: await docType(table), docId, no },
        scope: { docTypeId: coType, docId: scope }, amount, base, note: "", actorId: actor,
      });
    const invItem = await item("Invoice", "fin_ar_invoice", invRow.id, invRow.invoice_no, 100, 1_600_000, flow.coId + 1_000_000);
    const retItem = await item("Return", "fin_ar_credit_note", cnRow.id, cnRow.credit_no, 40, 600_000, flow.coId);
    await prisma.finArInvoice.update({ where: { id: invRow.id }, data: { ar_item_id: invItem } });
    await prisma.finArCreditNote.update({ where: { id: cnRow.id }, data: { ar_item_id: retItem } });

    const cross = await createCreditApplication(head(), [row(credit2(), invRow.id, 10)], actor);
    assert.ok(!cross.ok && cross.errors["lines.0.invoice_id"], "an IDR credit never lowers a USD Invoice");
    const a = await createCreditApplication(head({ currency_id: usd.id }), [row(cnRow.id, invRow.id, 30.5)], actor);
    assert.ok(a.ok, JSON.stringify(a));
    ids.ca.push(a.id);
    const preview = await creditApplicationPreview(a.id, actor);
    assert.ok(preview.ok && preview.lines.length === 3, JSON.stringify(preview));
    assert.deepEqual(await transitionCreditApplication(a.id, "post", actor), { ok: true });
    const l = await prisma.finArCreditApplicationLine.findFirstOrThrow({ where: { application_id: a.id } });
    assert.deepEqual([l.base_return_amount.toNumber(), l.base_invoice_amount.toNumber(), l.fx_difference.toNumber()], [457_500, 488_000, 30_500]);
    const head2 = await prisma.finArCreditApplication.findUniqueOrThrow({ where: { id: a.id } });
    const jl = await prisma.accJournalLine.findMany({ where: { journal_id: head2.journal_id! }, orderBy: { sequence_no: "asc" } });
    assert.deepEqual(jl.map((x) => [x.debit_amount.toNumber(), x.kredit_amount.toNumber()]), [[457_500, 0], [0, 488_000], [30_500, 0]], "a loss is debited");
    assert.equal(jl[2].account_id, fxAcc);
    const items = await prisma.finArItem.findMany({ where: { id: { in: [retItem, invItem] } }, orderBy: { id: "asc" } });
    assert.deepEqual(items.map((x) => [x.current_balance.toNumber(), x.base_current_balance.toNumber()]), [[69.5, 1_112_000], [9.5, 142_500]]);
  });
});

// --------------------------- step 17: the decision tree carried out (P413 §2.2)

describe("30 come back after the Invoice: 15 Ganti Uang, 10 Ganti Barang, 5 Dikembalikan", () => {
  let krt = { id: 0, lines: [] as number[] };
  let other = 0;
  const acc = {} as Record<string, number>;
  const start = {} as Record<string, number>;
  const moved = async (k: string) => (await glBalance(acc[k])) - start[k];
  const note = (lines: { source_doc_line_id: number; qty: number; picks: { tracking_id: number; stock_status_id?: number; base_qty: number }[] }[]) =>
    createDeliveryNote({ purpose: "return_redelivery", source_doc_id: krt.id, warehouse_id: f.warehouse, dn_date: today, vehicle_no: "", driver_name: "", note: "" }, lines.map((l) => ({ note: "", ...l, picks: l.picks.map((p) => ({ location_id: null, ...p })) })), actor);

  before(async () => {
    const doLine = await prisma.salDeliveryOrderLine.findFirstOrThrow({ where: { delivery_order_id: ids.do[0] } });
    const dn = await createDeliveryNote({ source_doc_id: ids.do[0], dn_date: today, vehicle_no: "", driver_name: "", note: "" }, [{ source_doc_line_id: doLine.id, qty: 30, note: "", picks: [{ tracking_id: f.lot, base_qty: 30 }] }], actor);
    assert.ok(dn.ok, JSON.stringify(dn));
    ids.dn.push(dn.id);
    assert.ok((await transitionDeliveryNote(dn.id, "post", actor)).ok);
    const dnLine = (await prisma.logDeliveryNoteLine.findFirstOrThrow({ where: { delivery_note_id: dn.id } })).id;
    const inv = await createInvoice({ customer_order_id: flow.coId, invoice_date: today, address_id: flow.address, cash_bank_id: f.bank, note: "" }, [{ delivery_note_line_id: dnLine }], [], actor);
    assert.ok(inv.ok, JSON.stringify(inv));
    ids.inv.push(inv.id);
    f.inv30 = inv.id;
    assert.ok((await transitionInvoice(inv.id, "post", actor)).ok);
    for (const [k, s] of [["hold", "return_holding_account"], ["diff", "sales_return_difference_account"], ["hpp", "cogs_account"], ["stock", "inventory_account"]] as const) {
      acc[k] = await mapped(s);
      start[k] = await glBalance(acc[k]);
    }
    const r = await create(header(), [{ ...line(30), delivery_note_line_id: dnLine }]);
    assert.ok(r.ok, JSON.stringify(r));
    for (const a of ["submit", "approve"] as const) await transitionSalesReturn(r.id, a, actor);
    const srLine = (await prisma.salReturnLine.findFirstOrThrow({ where: { return_id: r.id } })).id;
    const dnTracking = (await prisma.logDeliveryNoteTracking.findFirstOrThrow({ where: { delivery_note_line_id: dnLine } })).id;
    const rn = await createReceiptNote(
      { purpose: SALES_RETURN, source_doc_id: r.id, rn_date: today, warehouse_id: f.warehouse, supplier_dn_no: "", note: "" },
      [{ source_doc_line_id: srLine, qty: 30, note: "", lots: [{ tracking_no: "", expiry_date: "", source_tracking_id: dnTracking, qty: 30, location_id: null, stock_status_id: f.blocked }] }],
      actor
    );
    assert.ok(rn.ok, JSON.stringify(rn));
    ids.rn.push(rn.id);
    assert.ok((await transitionReceiptNote(rn.id, "post", actor)).ok);
    const rnLine = (await prisma.logReceiptNoteLine.findFirstOrThrow({ where: { receipt_note_id: rn.id } })).id;
    // A new lot at another price moves the average, so what leaves again no longer costs what came back.
    other = await stockIn(f.goods, f.warehouse, key("G2"), 50, 777_777);
    krt = await decide(rn.id, today, flow.address, [[rnLine, "Refund", 15], [rnLine, "Replacement", 10], [rnLine, "SentBack", 5]], actor);
  });

  test("the receipt holds all 300.000, and nothing touches HPP", async () => {
    assert.deepEqual([await moved("hold"), await moved("hpp"), await moved("stock")], [-300_000, 0, 300_000]);
  });

  test("Ganti Barang takes only a Tersedia lot, Dikembalikan only the lot that came back", async () => {
    const o = await redeliveryNoteOptions();
    const mine = o.decisions.find((d) => d.id === krt.id)!;
    assert.deepEqual(mine.lines.map((l) => [l.outcome, l.qty, l.held]), [["Replacement", 10, 0], ["SentBack", 5, 0]], "Ganti Uang is not shipped");
    const lots = o.lots[f.warehouse];
    assert.ok(lots[krt.lines[1]].every((l) => l.statusLabel === "TERSEDIA"));
    assert.ok(lots[krt.lines[2]].length > 0 && lots[krt.lines[2]].every((l) => l.id === f.lot));
    const bad = await note([{ source_doc_line_id: krt.lines[1], qty: 1, picks: [{ tracking_id: f.lot, stock_status_id: f.blocked, base_qty: 1 }] }]);
    assert.ok(!bad.ok && /Tersedia/.test(bad.errors["lines.0.picks"]), JSON.stringify(bad));
    const wrong = await note([{ source_doc_line_id: krt.lines[2], qty: 1, picks: [{ tracking_id: other, base_qty: 1 }] }]);
    assert.ok(!wrong.ok && /hanya dari lot/.test(wrong.errors["lines.0.picks"]), JSON.stringify(wrong));
    const over = await note([{ source_doc_line_id: krt.lines[1], qty: 11, picks: [{ tracking_id: other, base_qty: 11 }] }]);
    assert.ok(!over.ok && /Melebihi sisa keputusan/.test(over.errors["lines.0.qty"]));
    const money = await note([{ source_doc_line_id: krt.lines[0], qty: 1, picks: [{ tracking_id: other, base_qty: 1 }] }]);
    assert.ok(!money.ok && money.errors["lines.0.source_doc_line_id"]);
  });

  test("sent in two notes: Penampung falls by its share, Persediaan by the average, the rest is Selisih Retur", async () => {
    const a = await note([{ source_doc_line_id: krt.lines[1], qty: 4, picks: [{ tracking_id: other, base_qty: 4 }] }]);
    assert.ok(a.ok, JSON.stringify(a));
    ids.dn.push(a.id);
    const guard = await transitionReturnDecision(krt.id, "close", actor, creditedOnReceiptLines, "x", liveDecisionNoteRefusal);
    assert.ok(!guard.ok && /Draft/.test(guard.errors._form), JSON.stringify(guard));
    const p = await deliveryNotePreview(a.id, actor);
    assert.ok(p.ok && p.lines.length === 3, JSON.stringify(p));
    assert.equal(await moved("hold"), -300_000, "the preview writes nothing");
    const posted = await transitionDeliveryNote(a.id, "post", actor);
    assert.ok(posted.ok && !posted.closed?.length, JSON.stringify(posted));
    assert.equal(await moved("hold"), -260_000);
    const b = await note([
      { source_doc_line_id: krt.lines[1], qty: 6, picks: [{ tracking_id: other, base_qty: 6 }] },
      { source_doc_line_id: krt.lines[2], qty: 5, picks: [{ tracking_id: f.lot, stock_status_id: f.blocked, base_qty: 5 }] },
    ]);
    assert.ok(b.ok, JSON.stringify(b));
    ids.dn.push(b.id);
    assert.ok((await transitionDeliveryNote(b.id, "post", actor)).ok);
    const cost = (await prisma.logDeliveryNote.findMany({ where: { id: { in: [a.id, b.id] } } })).reduce((s, n) => s + n.base_cost_amount.toNumber(), 0);
    assert.notEqual(cost, 150_000, "the average moved");
    assert.deepEqual([await moved("hold"), await moved("stock"), await moved("diff"), await moved("hpp")], [-150_000, 300_000 - cost, cost - 150_000, 0]);
    assert.deepEqual((await decisionDeliveryNotes(krt.id)).map((n) => n.status), ["Posted", "Posted"]);
  });

  test("the Credit Note takes the last 15, HPP falls by them, Penampung is empty and the decision closes itself", async () => {
    const cn = await createCreditNote(cnHead(krt.id, f.inv30), actor);
    assert.ok(cn.ok, JSON.stringify(cn));
    ids.cn.push(cn.id);
    assert.ok((await transitionCreditNote(cn.id, "post", actor)).ok);
    assert.deepEqual([await moved("hold"), await moved("hpp")], [0, -150_000]);
    assert.equal((await prisma.finArCreditNote.findUniqueOrThrow({ where: { id: cn.id } })).dpp_amount.toNumber(), 15_000);
    assert.equal((await prisma.salReturnDecision.findUniqueOrThrow({ where: { id: krt.id } })).status, "Closed");
  });

  test("db:reconcile catches a decision line, a second Credit Note and a lot that do not agree", async () => {
    const [settled, once] = CHECKS.filter((c) => /line carried out = its posted|taken by at most one live/.test(c.name));
    const rows = async (db: Pick<typeof prisma, "$queryRawUnsafe">, c: (typeof CHECKS)[number]) => ((await db.$queryRawUnsafe(c.sql)) as unknown[]).length;
    const base = [await rows(prisma, settled), await rows(prisma, once)];
    for (const [c, was, sql] of [
      [settled, base[0], `UPDATE sal_return_decision_line SET settled_qty = 9 WHERE id = ${krt.lines[1]}`],
      [settled, base[0], `UPDATE sal_return_decision SET status = 'Open' WHERE id = ${krt.id}`],
      [once, base[1], `UPDATE fin_ar_credit_note_line SET return_decision_line_id = ${krt.lines[0]} WHERE credit_note_id = ${ids.cn[0]}`],
      [once, base[1], `UPDATE log_delivery_note_tracking SET tracking_id = ${other} WHERE delivery_note_line_id IN (SELECT id FROM log_delivery_note_line WHERE source_doc_line_id = ${krt.lines[2]})`],
    ] as const) {
      await assert.rejects(
        prisma.$transaction(async (tx) => {
          await tx.$executeRawUnsafe(sql);
          assert.ok((await rows(tx, c)) > was, c.name);
          throw new Error("rollback");
        }),
        /rollback/
      );
    }
  });
});
