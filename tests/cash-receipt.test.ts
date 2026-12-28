import test, { after, before, describe } from "node:test";
import assert from "node:assert/strict";

import {
  cashReceiptOptions,
  checkCashReceipt,
  createCashReceipt,
  getCashReceipt,
  previewCashReceiptPosting,
  transitionCashReceipt,
  updateCashReceipt,
  type CashReceiptInput,
} from "../src/lib/erp/cash-bank-tx";
import { createCashPayment, cashPaymentOptions, openPayablesNow, transitionCashPayment, updateCashPayment } from "../src/lib/erp/cash-payment";
import { arBookEntriesPage } from "../src/lib/erp/ar-item";
import { CHECKS } from "../scripts/reconcile";
import { createSalesAdvance, getSalesAdvance, transitionSalesAdvance } from "../src/lib/erp/ar-advance";
import { createCustomerOrder, transitionCustomerOrder, type CustomerOrderLineInput } from "../src/lib/erp/customer-order";
import { availableCashReceiptActions, cashReceiptAbilities } from "../src/lib/erp/cash-bank-tx-workflow";
import { cashBankLedgerReport } from "../src/lib/erp/cash-bank";
import { attachDocumentNumbers } from "../src/lib/erp/document-numbers";
import { CASH_BANK_SUBCATEGORY } from "../src/lib/erp/records";
import {
  FIXTURE_PREFIX,
  cleanupFiscalYear,
  cleanupFixtures,
  disconnect,
  makeAccount,
  makePartner,
  openFiscalYear,
  prisma,
  systemUserId,
} from "./helpers";

/**
 * Penerimaan Kas & Bank (P66–P70): what one receipt may settle — the purpose's
 * documents, owed by one partner — how its money settles them, and what posting writes:
 * one balanced journal naming the customer, one Cash Bank Book entry, and the
 * settled figures per bill, with the bills locked so two receipts cannot both
 * clear the last of one. A posted receipt makes its bill refuse Batalkan.
 *
 * Figures: an Exclude order of 3 × 1.000.000, two units under a 1,5 % Jenis
 * PPh. A 30 % advance bill: DPP 900.000, PPN 99.000 (12 % × 825.000), total
 * 999.000; PPh on 2/3 of the DPP = 1,5 % × 600.000 = 9.000.
 */

let actor = 0;
const f = {} as Record<string, number>;
const orders: number[] = [];
const advances: number[] = [];
const receipts: number[] = [];
const cleanups: (() => Promise<unknown>)[] = [];
const savedSettings = new Map<string, string | null>();
const stamp = String(Date.now() % 100000);
const key = (s: string) => `${FIXTURE_PREFIX}${s}${stamp}`;
const today = new Date().toISOString().slice(0, 10);
/** What an advance bill has been paid, held by its item (P214). */
const paidOf = async (id: number) =>
  (await prisma.finArItem.findFirst({ where: { source_doc_type: { doc_table: "fin_ar_advance" }, source_doc_id: id } }))?.paid_amount.toNumber() ?? 0;

async function cashBank(label: string) {
  const currency = (await prisma.refCurrency.findFirstOrThrow({ where: { currency_label: "IDR" } })).id;
  const account = await makeAccount({ subcategoryLabel: CASH_BANK_SUBCATEGORY });
  const id = (
    await prisma.mCashBank.create({
      data: {
        cash_bank_code: `test.${key(label)}`,
        cash_bank_label: key(label),
        cash_bank_name: label,
        cash_bank_type: "Bank",
        currency_id: currency,
        account_id: account,
        created_by: actor,
      },
    })
  ).id;
  return { id, account };
}

async function customer() {
  const id = await makePartner({ categoryLabel: "Customer" });
  await prisma.mPartner.update({
    where: { id },
    data: { taxpayer_type: "Badan", tax_id_type: "NPWP", tax_id: "0987654321098765", tax_name: "PT FIXTURE", is_pkp: true },
  });
  const village = await prisma.sysRegionVillage.findFirstOrThrow({ orderBy: { code: "asc" } });
  const address = (await prisma.mPartnerAddress.create({ data: { partner_id: id, village_id: village.id, street: "Kantor", created_by: actor } })).id;
  return { id, address };
}

async function openOrder(cust: { id: number; address: number }) {
  const line = (over: Partial<CustomerOrderLineInput> = {}): CustomerOrderLineInput => ({
    item_id: f.goods,
    uom_id: f.pcs,
    qty: 1,
    price: 1_000_000,
    discount_type: null,
    discount_value: null,
    withholding_tax_id: null,
    note: "",
    ...over,
  });
  const r = await createCustomerOrder(
    { order_date: "2026-09-10", customer_id: cust.id, address_id: cust.address, term_id: f.term, price_mode: "Exclude", is_taxable: true, po_no: "", po_date: "", salesperson: "", note: "" },
    [line({ qty: 2, withholding_tax_id: f.wht }), line()],
    actor
  );
  assert.ok(r.ok, JSON.stringify(r));
  orders.push(r.id);
  await transitionCustomerOrder(r.id, "submit", actor);
  await transitionCustomerOrder(r.id, "approve", actor);
  return r.id;
}

/** An issued 30 % bill: total 999.000, PPh 9.000. */
async function issuedBill(orderId: number) {
  const r = await createSalesAdvance(
    { order_id: orderId, advance_date: "2026-09-11", due_date: "2026-09-18", cash_bank_id: f.bank, description: "UM 30%", note: "", amount_type: "Percent", amount_value: 30 },
    actor
  );
  assert.ok(r.ok, JSON.stringify(r));
  advances.push(r.id);
  assert.deepEqual(await transitionSalesAdvance(r.id, "issue", actor), { ok: true });
  return r.id;
}

const input = (over: Partial<CashReceiptInput> = {}): CashReceiptInput => ({
  purpose: "customer_receipt",
  tx_date: today,
  partner_id: f.customer,
  cash_bank_id: f.bank,
  bank_ref: "TRF-1",
  note: "",
  bank_charge: 0,
  lines: [{ doc_id: f.bill1, settled: 999_000 }],
  ...over,
});

async function create(i: CashReceiptInput) {
  const r = await createCashReceipt(i, actor);
  if (r.ok) receipts.push(r.id);
  return r;
}

async function setMapping(k: string, v: string | null) {
  if (!savedSettings.has(k)) {
    savedSettings.set(k, (await prisma.sysSetting.findUnique({ where: { setting_key: k } }))?.setting_value ?? null);
  }
  await prisma.sysSetting.upsert({
    where: { setting_key: k },
    update: { setting_value: v },
    create: { setting_key: k, setting_value: v, updated_by: actor },
  });
}

before(async () => {
  actor = await systemUserId();
  await openFiscalYear();
  f.pcs = (await prisma.refUom.create({ data: { uom_code: `test.${key("PCS")}`, uom_label: key("PCS"), uom_name: "Pcs", created_by: actor } })).id;
  const cat = (await prisma.sysItemCategory.findUniqueOrThrow({ where: { category_label: "BRG-JADI" } })).id;
  f.goods = (
    await prisma.mItem.create({
      data: { item_code: `test.${key("G")}`, item_label: key("G"), item_name: "Barang", item_type: "Barang", category_id: cat, base_uom_id: f.pcs, can_sell: true, created_by: actor },
    })
  ).id;
  f.term = (await prisma.refPaymentTerm.create({ data: { term_code: `test.${key("T")}`, term_label: key("T"), term_name: "Net 30", due_days: 30, created_by: actor } })).id;

  // Posting targets, all fixture accounts: the PPh on the Jenis PPh, the rest
  // in Account Mapping (restored afterwards).
  const sub = async (label: string) => (await prisma.accAccountSubcategory.findFirstOrThrow({ where: { subcategory_label: { startsWith: label } }, orderBy: { id: "asc" } })).subcategory_label;
  f.pphAcc = await makeAccount({ subcategoryLabel: await sub("1") });
  f.advAcc = await makeAccount({ subcategoryLabel: await sub("2"), normalBalance: "Kredit", partnerCategoryLabel: "Customer" });
  f.vatAcc = await makeAccount({ subcategoryLabel: await sub("2"), normalBalance: "Kredit" });
  f.feeAcc = await makeAccount({ subcategoryLabel: await sub("5") });
  f.wht = (await prisma.refWithholdingTax.create({ data: { wht_code: `test.${key("WHT")}`, wht_label: key("WHT"), wht_name: "PPh Uji", rate: 1.5, account_id: f.pphAcc, created_by: actor } })).id;
  await setMapping("sales_advance_account", String(f.advAcc));
  await setMapping("output_vat_account", String(f.vatAcc));
  await setMapping("bank_charge_account", String(f.feeAcc));

  const bank = await cashBank("BANK");
  f.bank = bank.id;
  f.bankAcc = bank.account;
  const c = await customer();
  f.customer = c.id;
  const o = await customer();
  f.other = o.id;
  const order = await openOrder(c);
  f.bill1 = await issuedBill(order);
  f.bill2 = await issuedBill(order);
  f.bill3 = await issuedBill(order);
  f.otherBill = await issuedBill(await openOrder(o));

  cleanups.push(
    () => prisma.mItem.deleteMany({ where: { id: f.goods } }),
    () => prisma.refUom.deleteMany({ where: { id: f.pcs } }),
    () => prisma.refPaymentTerm.deleteMany({ where: { id: f.term } }),
    () => prisma.refWithholdingTax.deleteMany({ where: { id: f.wht } })
  );
});

after(async () => {
  // AR items a posted receipt created: their Buku Piutang entries first.
  if (receipts.length) {
    const items = await prisma.finArItem.findMany({ where: { entries: { some: { event: "Create", doc_id: { in: receipts }, doc_type: { doc_table: "fin_cash_bank_tx" } } } }, select: { id: true } });
    await prisma.finArLedger.deleteMany({ where: { item_id: { in: items.map((i) => i.id) } } });
    await prisma.finArItem.deleteMany({ where: { id: { in: items.map((i) => i.id) } } });
    await prisma.finCashBankTx.deleteMany({ where: { id: { in: receipts } } });
  }
  await prisma.auditLog.deleteMany({ where: { entity_key: "fin_cash_bank_tx", row_id: { in: receipts } } });
  await prisma.finArAdvance.deleteMany({ where: { id: { in: advances } } });
  await prisma.auditLog.deleteMany({ where: { entity_key: "fin_ar_advance", row_id: { in: advances } } });
  await prisma.salCustomerOrderLine.deleteMany({ where: { order_id: { in: orders } } });
  await prisma.salCustomerOrder.deleteMany({ where: { id: { in: orders } } });
  await prisma.auditLog.deleteMany({ where: { entity_key: "sal_customer_order", row_id: { in: orders } } });
  for (const [k, v] of savedSettings) {
    await prisma.sysSetting.update({ where: { setting_key: k }, data: { setting_value: v } });
  }
  // Guarded: with the id undefined, `where` would match every Jenis PPh.
  if (f.wht) await prisma.refWithholdingTax.update({ where: { id: f.wht }, data: { account_id: null } });
  await cleanupFixtures();
  for (const c of cleanups) await c();
  await cleanupFiscalYear();
  await disconnect();
});

// ----------------------------------------------------------------- options

describe("what one receipt may settle (P67)", () => {
  test("the form offers each partner's issued, open bills", async () => {
    const o = await cashReceiptOptions();
    const mine = o.bills.filter((b) => b.customerId === f.customer).map((b) => b.id);
    assert.ok([f.bill1, f.bill2, f.bill3].every((id) => mine.includes(id)));
    const b = o.bills.find((x) => x.id === f.bill1)!;
    assert.equal(b.total, 999_000);
    assert.equal(b.open, 999_000);
    assert.deepEqual(b.withholdings.map((w) => [w.dpp, w.amount]), [[600_000, 9_000]]);
    assert.ok(o.purposes.every((p) => p.direction === "In"));
  });

  test("a bill's open amount and a line's split read its item's paid_amount, not earlier receipts (P214)", async () => {
    // No receipt names bill1 yet; its item alone says 400.000 was paid.
    const bill = await prisma.finArAdvance.findUniqueOrThrow({ where: { id: f.bill1 } });
    const docType = await prisma.sysDocType.findFirstOrThrow({ where: { doc_table: "fin_ar_advance" } });
    const planted = await prisma.finArItem.create({
      data: {
        ar_item_no: key("ARI-P214-"), item_type: "Advance", direction: "Decrease", partner_id: bill.customer_id,
        currency_id: (await prisma.refCurrency.findFirstOrThrow({ where: { currency_label: "IDR" } })).id, item_date: bill.advance_date, source_doc_type_id: docType.id, source_doc_id: bill.id,
        source_no: bill.advance_no, current_balance: 0, original_amount: 0, base_current_balance: 0, base_original_amount: 0, paid_amount: 400_000, created_by: bill.created_by,
      },
    });
    try {
      const b = (await cashReceiptOptions()).bills.find((x) => x.kind === "fin_ar_advance" && x.id === f.bill1)!;
      assert.deepEqual([b.paid, b.open], [400_000, 599_000]);
      // The line is split from that `before`: the positional share 400.000 → 999.000.
      const r = await checkCashReceipt(prisma, input({ lines: [{ doc_id: f.bill1, settled: 100_000 }] }));
      assert.ok(r.ok, JSON.stringify(r));
      assert.equal(r.c.lines[0].ppnPart, Math.round((99_000 * 500_000) / 999_000) - Math.round((99_000 * 400_000) / 999_000));
    } finally {
      await prisma.finArItem.delete({ where: { id: planted.id } });
    }
  });

  test("another partner's bill, a repeated bill, or no bill is refused", async () => {
    const other = await checkCashReceipt(prisma, input({ lines: [{ doc_id: f.otherBill, settled: 999_000 }] }));
    assert.ok(!other.ok && /bukan tagihan partner ini/.test(other.errors["lines.0.doc_id"]));
    const twice = await checkCashReceipt(
      prisma,
      input({ lines: [{ doc_id: f.bill1, settled: 500_000 }, { doc_id: f.bill1, settled: 490_000 }] })
    );
    assert.ok(!twice.ok && /lebih dari sekali/.test(twice.errors["lines.1.doc_id"]));
    const none = await checkCashReceipt(prisma, input({ lines: [] }));
    assert.ok(!none.ok && none.errors._lines);
  });

  test("a line may not settle more than is left of the bill", async () => {
    const r = await checkCashReceipt(prisma, input({ lines: [{ doc_id: f.bill1, settled: 999_001 }] }));
    assert.ok(!r.ok && /Melebihi sisa/.test(r.errors["lines.0.settled"]));
  });
});

// -------------------------------------------------------------- the money

describe("the receipt's money follows its lines (P302)", () => {
  test("the bill settled in full: the money is it less its PPh", async () => {
    const r = await checkCashReceipt(prisma, input());
    assert.ok(r.ok, JSON.stringify(!r.ok && r.errors));
    assert.equal(r.c.data.cash_amount, 990_000);
    assert.equal(r.c.data.settled_amount, 999_000);
    assert.equal(r.c.data.pph_amount, 9_000);
    assert.equal(r.c.lines[0].ppnPart, 99_000);
    assert.equal(r.c.lines[0].dppPart, 900_000);
  });

  test("a partial payment carries its share of the PPh, the same way", async () => {
    const r = await checkCashReceipt(prisma, input({ lines: [{ doc_id: f.bill1, settled: 499_500 }] }));
    assert.ok(r.ok, JSON.stringify(!r.ok && r.errors));
    assert.equal(r.c.data.cash_amount, 495_000);
    assert.equal(r.c.data.pph_amount, 4_500);
  });

  test("the bank charge comes off what reached the bank, not off the bill", async () => {
    const r = await checkCashReceipt(prisma, input({ bank_charge: 6_500 }));
    assert.ok(r.ok);
    assert.equal(r.c.data.cash_amount, 983_500);
    assert.equal(r.c.data.settled_amount, 999_000);
    const all = await checkCashReceipt(prisma, input({ bank_charge: 990_000 }));
    assert.ok(!all.ok && /lebih kecil/.test(all.errors.bank_charge));
  });

  test("there is no Potong PPh switch: a bill with PPh is always withheld (P302)", async () => {
    const r = await checkCashReceipt(prisma, input({ lines: [{ doc_id: f.bill1, settled: 999_000 }] }));
    assert.ok(r.ok);
    assert.equal(r.c.data.pph_amount, 9_000);
    assert.equal(r.c.data.settled_amount, 999_000);
  });
});

// ----------------------------------------------------------------- posting

describe("posting a receipt of two bills (P66)", () => {
  test("one journal, one Cash Bank Book entry, the bills paid", async () => {
    // bill2 in full with a 6.500 fee; bill3 half, its PPh share withheld too.
    const i = input({
      bank_charge: 6_500,
      lines: [
        { doc_id: f.bill2, settled: 999_000 },
        { doc_id: f.bill3, settled: 499_500 },
      ],
    });
    const r = await create(i);
    assert.ok(r.ok, JSON.stringify(r));
    assert.match(r.txNo, /^BKM\/\d{4}\/\d{2}\/\d{4}$/);
    assert.equal((await paidOf(f.bill2)), 0, "a Draft settles nothing");

    // The Posting dialog's journal is Posting itself run as a dry run and rolled back (P103).
    const journals = await prisma.accJournal.count();
    const bookRows = await prisma.cashBankLedger.count({ where: { cash_bank_id: f.bank } });
    const preview = await previewCashReceiptPosting(r.id, actor);
    assert.ok(preview.ok, !preview.ok ? JSON.stringify(preview.errors) : "");
    assert.equal(await prisma.accJournal.count(), journals, "a dry run writes no journal");
    assert.equal(await prisma.cashBankLedger.count({ where: { cash_bank_id: f.bank } }), bookRows, "nor a Cash Bank Book entry");
    assert.equal((await getCashReceipt(r.id))!.status, "Draft", "and leaves the receipt a Draft");

    assert.deepEqual(await transitionCashReceipt(r.id, "post", actor), { ok: true });
    assert.equal(await prisma.accJournal.count(), journals + 1);

    const rec = (await getCashReceipt(r.id))!;
    assert.equal(rec.status, "Posted");
    assert.ok(rec.journal);
    const lines = await prisma.accJournalLine.findMany({ where: { journal_id: rec.journal!.id }, orderBy: { sequence_no: "asc" } });
    const debit = lines.reduce((a, l) => a + l.debit_amount.toNumber(), 0);
    const credit = lines.reduce((a, l) => a + l.kredit_amount.toNumber(), 0);
    assert.equal(debit, credit);
    assert.deepEqual(
      preview.lines.map((l) => [l.debit, l.credit, l.description]),
      lines.map((l) => [l.debit_amount.toNumber(), l.kredit_amount.toNumber(), l.description]),
      "the dialog showed the journal Posting wrote"
    );
    const on = (acc: number, side: "debit_amount" | "kredit_amount") =>
      lines.filter((l) => l.account_id === acc).reduce((a, l) => a + l[side].toNumber(), 0);
    assert.equal(on(f.bankAcc, "debit_amount"), 1_478_500);
    assert.equal(on(f.feeAcc, "debit_amount"), 6_500);
    assert.equal(on(f.pphAcc, "debit_amount"), 13_500);
    // PPN: bill2 99.000 + bill3 half of 99.000 = 49.500
    assert.equal(on(f.vatAcc, "kredit_amount"), 148_500);
    assert.equal(on(f.advAcc, "kredit_amount"), 900_000 + 450_000);
    assert.ok(lines.filter((l) => l.account_id === f.advAcc).every((l) => l.partner_id === f.customer), "the advance names the customer");

    const book = await prisma.cashBankLedger.findMany({ where: { cash_bank_id: f.bank } });
    assert.equal(book.length, 1);
    assert.equal(book[0].movement.toNumber(), 1_478_500, "money in is a positive movement");

    // Posting records what it settled on each bill (P132).
    assert.equal(await paidOf(f.bill2), 999_000);
    assert.equal(await paidOf(f.bill3), 499_500);

    const whts = await prisma.finCashBankTxLineWht.findMany({ where: { line: { tx_id: r.id } } });
    assert.deepEqual(whts.map((w) => [w.dpp_amount.toNumber(), w.amount.toNumber()]), [[600_000, 9_000], [300_000, 4_500]], "one Bukti Potong unit per bill per type (P69)");

    const events = (await prisma.auditLog.findMany({ where: { entity_key: "fin_cash_bank_tx", row_id: r.id }, orderBy: { id: "asc" } })).map((a) => a.event);
    assert.deepEqual(events, ["create", "post"]);

    // One Uang Muka AR item per bill, at its DPP part (P73), about the bill
    // and numbered ARI/… (U1), each with its Create entry in Buku Piutang
    // naming the receipt, and carrying its Faktur Pajak Uang Muka (U9).
    const items = await prisma.finArItem.findMany({
      where: { entries: { some: { event: "Create", doc_id: r.id, doc_type: { doc_table: "fin_cash_bank_tx" } } } },
      include: { entries: true },
      orderBy: { id: "asc" },
    });
    assert.deepEqual(
      items.map((i) => [i.item_type, i.direction, i.source_doc_id, i.current_balance.toNumber()]),
      [["Advance", "Decrease", f.bill2, 900_000], ["Advance", "Decrease", f.bill3, 450_000]]
    );
    assert.ok(items.every((i) => i.partner_id === f.customer && i.scope_doc_id === orders[0] && /^ARI\/\d{4}\/\d{2}\/\d{4}$/.test(i.ar_item_no)));
    assert.ok(
      items.every((i) => i.original_amount.toNumber() === i.current_balance.toNumber()),
      "each item keeps the DPP it was born at beside its balance (P116); its tax is its faktur's"
    );
    assert.ok(items.every((i) => i.entries.length === 1 && i.entries[0].event === "Create" && i.entries[0].doc_no === r.txNo));
    assert.equal(
      items.reduce((a, i) => a + i.current_balance.toNumber(), 0),
      on(f.advAcc, "kredit_amount"),
      "the Uang Muka items reconcile with the Uang Muka Penjualan account"
    );
  });

  test("Buku Kas & Bank names the receipt, by table and id together", async () => {
    const report = await cashBankLedgerReport(f.bank, { from: "2000-01-01", to: "2100-01-01" });
    assert.ok(report);
    const entry = report.entries.find((e) => e.sourceDocTable === "fin_cash_bank_tx");
    assert.ok(entry);
    const stranger = { ...entry, sourceDocTable: "some_other_table" };
    await attachDocumentNumbers([entry, stranger]);
    assert.match(entry.sourceDocNo ?? "", /^BKM\//);
    assert.equal(stranger.sourceDocNo, null, "the same id in another table is another document");
  });

  test("a posted receipt is permanent; its bill refuses Batalkan", async () => {
    const [id] = receipts.slice(-1);
    assert.ok(!(await transitionCashReceipt(id, "cancel", actor, "x")).ok);
    assert.ok(!(await updateCashReceipt(id, input(), actor)).ok);
    const cancel = await transitionSalesAdvance(f.bill3, "cancel", actor, "batal");
    assert.ok(!cancel.ok && /sudah dibayar/.test(cancel.errors._form));
  });

  test("the second half of a bill takes what is left, and the bill cannot be over-settled", async () => {
    const over = await checkCashReceipt(prisma, input({ lines: [{ doc_id: f.bill3, settled: 999_000 }] }));
    assert.ok(!over.ok, "only 499.500 is open");
    const r = await create(input({ lines: [{ doc_id: f.bill3, settled: 499_500 }] }));
    assert.ok(r.ok, JSON.stringify(r));
    assert.deepEqual(await transitionCashReceipt(r.id, "post", actor), { ok: true });
    const parts = await prisma.finCashBankTxLine.findMany({ where: { doc_id: f.bill3, tx: { status: "Posted" } } });
    assert.equal(parts.reduce((a, l) => a + l.ppn_part.toNumber(), 0), 99_000, "the PPN parts add up to the bill's");
    assert.equal(parts.reduce((a, l) => a + l.dpp_part.toNumber(), 0), 900_000);

    // One document, one item (P133): the second payment raised the bill's one
    // Uang Muka item instead of making another.
    const items = await prisma.finArItem.findMany({
      where: { item_type: "Advance", source_doc_id: f.bill3, source_doc_type: { doc_table: "fin_ar_advance" } },
      include: { entries: { orderBy: { id: "asc" } } },
    });
    assert.equal(items.length, 1, "one Uang Muka item per bill");
    const [item] = items;
    assert.deepEqual(item.entries.map((e) => [e.event, e.movement.toNumber()]), [
      ["Create", 450_000],
      ["AdvanceReceived", 450_000],
    ]);
    assert.deepEqual([item.original_amount.toNumber(), item.current_balance.toNumber()], [900_000, 900_000], "its original amount is what it received");
    assert.equal(item.entries[1].doc_id, r.id);
  });

  test("two drafts on one bill: the second cannot post once the first has", async () => {
    const a = await create(input());
    const b = await create(input());
    assert.ok(a.ok && b.ok);
    assert.deepEqual(await transitionCashReceipt(a.id, "post", actor), { ok: true });
    const late = await transitionCashReceipt(b.id, "post", actor);
    assert.ok(!late.ok && /Melebihi|Belum bisa diposting/.test(late.errors._form));
    assert.deepEqual(await transitionCashReceipt(b.id, "cancel", actor, "duplikat"), { ok: true });
    assert.equal((await getCashReceipt(b.id))!.status, "Cancelled");
  });
});

describe("Pengembalian Dana Customer gives an Uang Muka back (P431)", () => {
  const refund = (settled: number, over: Record<string, unknown> = {}) => ({
    purpose: "customer_refund",
    tx_date: today,
    partner_id: f.customer,
    cash_bank_id: f.bank,
    bank_ref: "",
    note: "",
    bank_charge: 0,
    lines: [{ doc_type: "fin_ar_advance" as const, doc_id: f.bill3, settled }],
    ...over,
  });
  const make = async (settled: number, over: Record<string, unknown> = {}) => {
    const r = await createCashPayment(refund(settled, over), actor);
    if (r.ok) receipts.push(r.id);
    return r;
  };
  const item = () => prisma.finArItem.findFirstOrThrow({ where: { source_doc_type: { doc_table: "fin_ar_advance" }, source_doc_id: f.bill3 } });
  const journalOf = async (id: number) => {
    const t = await prisma.finCashBankTx.findUniqueOrThrow({ where: { id } });
    return (await prisma.accJournalLine.findMany({ where: { journal_id: t.journal_id! }, orderBy: { id: "asc" } })).map((l) => [l.account_id, l.debit_amount.toNumber(), l.kredit_amount.toNumber(), l.partner_id]);
  };

  test("the picker offers what the item still holds, PPN and PPh with it; the register's open bills do not", async () => {
    const bill = (await cashPaymentOptions()).bills.find((b) => b.kind === "fin_ar_advance" && b.id === f.bill3)!;
    assert.deepEqual([bill.open, bill.dpp, bill.ppn, bill.withholdings[0].amount, bill.supplierId], [999_000, 900_000, 99_000, 9_000, f.customer]);
    assert.ok(!(await openPayablesNow()).some((b) => b.kind === "fin_ar_advance"));
  });

  test("refused: more than is left, another customer's, an advance not paid yet, a day before its money came", async () => {
    const over = await make(999_001);
    assert.ok(!over.ok && /Melebihi sisa/.test(over.errors["lines.0.settled"]));
    const wrong = await make(1_000, { partner_id: f.other });
    assert.ok(!wrong.ok && /bukan tagihan partner/.test(wrong.errors["lines.0.doc_id"]));
    const unpaid = await make(1_000, { partner_id: f.other, lines: [{ doc_type: "fin_ar_advance", doc_id: f.otherBill, settled: 1_000 }] });
    assert.ok(!unpaid.ok && /belum menerima dana/.test(unpaid.errors["lines.0.doc_id"]), JSON.stringify(unpaid));
    const early = await make(1_000, { tx_date: "2026-09-12" });
    assert.ok(!early.ok && early.errors["lines.0.doc_id"]);
    const asBill = await make(1_000, { purpose: "supplier_payment" });
    assert.ok(!asBill.ok, "only a refund gives an advance back");
  });

  test("a part: Dr Uang Muka · PPN Keluaran · Beban Bank / Cr Kas & Bank · PPh Dibayar Dimuka; the bill keeps its standing", async () => {
    const r = await make(100_000, { bank_charge: 2_500 });
    assert.ok(r.ok, JSON.stringify(r));
    assert.match(r.txNo, /^BKK\//);
    // A Draft may still be changed: a third of the advance.
    assert.ok((await updateCashPayment(r.id, refund(333_000, { bank_charge: 2_500 }), actor)).ok);
    assert.deepEqual(await transitionCashPayment(r.id, "post", actor), { ok: true });
    assert.deepEqual(await journalOf(r.id), [
      [f.advAcc, 300_000, 0, f.customer],
      [f.vatAcc, 33_000, 0, null],
      [f.feeAcc, 2_500, 0, null],
      [f.bankAcc, 0, 332_500, null],
      [f.pphAcc, 0, 3_000, null],
    ]);
    const i = await item();
    assert.deepEqual([i.current_balance.toNumber(), i.original_amount.toNumber(), i.paid_amount.toNumber()], [600_000, 900_000, 999_000]);
    const last = await prisma.finArLedger.findFirstOrThrow({ where: { item_id: i.id }, orderBy: { id: "desc" } });
    assert.deepEqual([last.event, last.movement.toNumber(), last.doc_id], ["Refunded", -300_000, r.id]);
    const book = await arBookEntriesPage("Advance", f.customer, { from: today, to: today }, null);
    assert.ok(book.entries.some((e) => e.eventText === "Dikembalikan" && e.movement === -300_000));
    const bill = (await getSalesAdvance(f.bill3))!;
    assert.deepEqual([bill.status, bill.paid], ["Issued", 999_000], "the refund never touches the bill's lifecycle (U-D2)");
  });

  test("a closed bill's rest comes back whole; two Drafts cannot both take it", async () => {
    assert.deepEqual(await transitionSalesAdvance(f.bill3, "close", actor, "pesanan batal"), { ok: true });
    const a = await make(666_000);
    const b = await make(666_000);
    assert.ok(a.ok && b.ok, JSON.stringify([a, b]));
    assert.deepEqual(await transitionCashPayment(a.id, "post", actor), { ok: true });
    const late = await transitionCashPayment(b.id, "post", actor);
    assert.ok(!late.ok && /Belum bisa diposting/.test(late.errors._form));
    assert.deepEqual(await transitionCashPayment(b.id, "cancel", actor, "duplikat"), { ok: true });
    const i = await item();
    assert.deepEqual([i.current_balance.toNumber(), i.base_current_balance.toNumber(), i.paid_amount.toNumber()], [0, 0, 999_000]);
    const parts = await prisma.finCashBankTxLine.findMany({ where: { doc_id: f.bill3, tx: { status: "Posted", purpose: "customer_refund" } } });
    const sum = (k: "dpp_part" | "ppn_part" | "pph_amount") => parts.reduce((x, l) => x + l[k].toNumber(), 0);
    assert.deepEqual([sum("dpp_part"), sum("ppn_part"), sum("pph_amount")], [900_000, 99_000, 9_000], "exactly what was received");
    assert.ok(!(await cashPaymentOptions()).bills.some((x) => x.kind === "fin_ar_advance" && x.id === f.bill3));
  });

  test("the checks that read advances agree while the refunds stand", async () => {
    const mine = CHECKS.filter((c) => /P431|P133|P361/.test(c.name) || /carries its document's figure/.test(c.name));
    assert.ok(mine.length >= 6);
    for (const c of mine) assert.deepEqual(await prisma.$queryRawUnsafe(c.sql), [], c.name);
  });
});

describe("posting refuses what it cannot book", () => {
  test("a missing mapping is named", async () => {
    const r = await create(input({ partner_id: f.other, lines: [{ doc_id: f.otherBill, settled: 999_000 }] }));
    assert.ok(r.ok);
    await setMapping("output_vat_account", null);
    try {
      const p = await transitionCashReceipt(r.id, "post", actor);
      assert.ok(!p.ok && /PPN Keluaran/.test(p.errors._form));
    } finally {
      await setMapping("output_vat_account", String(f.vatAcc));
    }
  });

  test("the buttons follow the table and the permissions", () => {
    const all = cashReceiptAbilities(["CASH_RECEIPT_POST", "CASH_RECEIPT_CANCEL"]);
    assert.deepEqual(availableCashReceiptActions("Draft", all), ["cancel", "post"]);
    assert.deepEqual(availableCashReceiptActions("Posted", all), []);
    assert.deepEqual(availableCashReceiptActions("Draft", cashReceiptAbilities([])), []);
  });
});
