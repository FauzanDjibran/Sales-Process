import test, { after, before, describe } from "node:test";
import assert from "node:assert/strict";

import { createReceiptNote, livePurchaseDecisionReceiptRefusal, redeliveryReceiptOptions, transitionReceiptNote, type ReceiptNoteLotInput } from "../src/lib/erp/receipt-note";
import { createPurchaseReturn, transitionPurchaseReturn } from "../src/lib/erp/purchase-return";
import { createDeliveryNote, transitionDeliveryNote, returnNoteOptions } from "../src/lib/erp/delivery-note";
import { createPurchaseInvoice, transitionPurchaseInvoice } from "../src/lib/erp/ap-invoice";
import { createPurchaseCreditNote, livePurchaseDecisionCreditRefusal, purchaseCreditNoteOptions, transitionPurchaseCreditNote } from "../src/lib/erp/ap-credit-note";
import {
  createPurchaseReturnDecision,
  getPurchaseReturnDecision,
  purchaseReturnDecisionOptions,
  purchaseReturnPosition,
  transitionPurchaseReturnDecision,
  type PurchaseReturnDecisionLineInput,
} from "../src/lib/erp/purchase-return-decision";
import type { ReturnOutcome } from "../src/lib/erp/return-decision-workflow";
import { createCashReceipt, draftRefundsByPurchaseCreditNotes, openReceivables, transitionCashReceipt } from "../src/lib/erp/cash-bank-tx";
import { createCashPayment, openPayablesNow, transitionCashPayment } from "../src/lib/erp/cash-payment";
import {
  applicationsOfPurchaseCreditNote,
  createPurchaseCreditApplication,
  purchaseCreditApplicationOptions,
  purchaseCreditApplicationPreview,
  transitionPurchaseCreditApplication,
} from "../src/lib/erp/ap-credit-application";
import { purchaseInvoicePayStates } from "../src/lib/erp/ap-invoice";
import { apBookEntriesPage } from "../src/lib/erp/ap-item";
import { CASH_BANK_SUBCATEGORY } from "../src/lib/erp/records";
import { CHECKS } from "../scripts/reconcile";
import { cleanupFiscalYear, cleanupFixtures, disconnect, makeAccount, openFiscalYear, prisma, stockIn } from "./helpers";
import { purchasingWorld, type PurchasingWorld } from "./purchasing-helpers";

/**
 * The Keputusan Retur Pembelian (P423): goods sent back after they were billed
 * wait on Penampung Retur Pembelian at the order's value until a decision is
 * carried out — money by a Credit Note Pembelian, goods by a Receipt Note — and
 * once all of it is, nothing waits.
 */

const today = new Date().toISOString().slice(0, 10);
let w: PurchasingWorld;
const f = { vat: 0, pay: 0, pph: 0, hold: 0, diff: 0, bank: 0 };
const ids = { rn: [] as number[], ret: [] as number[], dn: [] as number[], inv: [] as number[], cn: [] as number[], krb: [] as number[], tx: [] as number[], ca: [] as number[] };

before(async () => {
  await openFiscalYear();
  w = await purchasingWorld("KRB");
  const sub = async (label: string) => (await prisma.accAccountSubcategory.findFirstOrThrow({ where: { subcategory_label: { startsWith: label } }, orderBy: { id: "asc" } })).subcategory_label;
  f.vat = await makeAccount({ subcategoryLabel: await sub("1") });
  f.hold = await makeAccount({ subcategoryLabel: await sub("1") });
  f.pay = await makeAccount({ subcategoryLabel: await sub("2") });
  f.pph = await makeAccount({ subcategoryLabel: await sub("2") });
  f.diff = await makeAccount({ subcategoryLabel: await sub("5") });
  await w.setMapping("input_vat_account", String(f.vat));
  await w.setMapping("payable_account", String(f.pay));
  await w.setMapping("purchase_return_holding_account", String(f.hold));
  await w.setMapping("purchase_return_difference_account", String(f.diff));
  await prisma.refWithholdingTax.update({ where: { id: w.f.wht }, data: { account_id: f.pph } });
  f.bank = (
    await prisma.mCashBank.create({
      data: {
        cash_bank_code: `test.${w.key("BANK")}`,
        cash_bank_label: w.key("BANK"),
        cash_bank_name: "Bank Uji",
        cash_bank_type: "Bank",
        currency_id: (await prisma.refCurrency.findFirstOrThrow({ where: { currency_label: "IDR" } })).id,
        account_id: await makeAccount({ subcategoryLabel: CASH_BANK_SUBCATEGORY }),
        created_by: w.actor,
      },
    })
  ).id;
  const village = await prisma.sysRegionVillage.findFirstOrThrow({ select: { id: true } });
  await prisma.mPartnerAddress.create({ data: { partner_id: w.f.supplier, village_id: village.id, street: "Jl. Uji 2", is_shipping: true, created_by: w.actor } });
});

after(async () => {
  const items = (await prisma.finApItem.findMany({ where: { source_doc_id: { in: [...ids.inv, ...ids.cn] }, partner_id: { in: [w.f.supplier].filter(Boolean) } }, select: { id: true } })).map((i) => i.id);
  await prisma.finApLedger.deleteMany({ where: { item_id: { in: items } } });
  await prisma.finApItem.deleteMany({ where: { id: { in: items } } });
  await prisma.finCashBankTx.deleteMany({ where: { id: { in: ids.tx } } });
  await prisma.finApCreditApplication.deleteMany({ where: { id: { in: ids.ca } } });
  await prisma.finApCreditNote.deleteMany({ where: { id: { in: ids.cn } } });
  await prisma.finApInvoice.deleteMany({ where: { id: { in: ids.inv } } });
  await prisma.purReturnDecisionLine.deleteMany({ where: { decision_id: { in: ids.krb } } });
  await prisma.purReturnDecision.deleteMany({ where: { id: { in: ids.krb } } });
  await prisma.logDeliveryNoteTracking.deleteMany({ where: { line: { delivery_note_id: { in: ids.dn } } } });
  await prisma.logDeliveryNoteLine.deleteMany({ where: { delivery_note_id: { in: ids.dn } } });
  await prisma.logDeliveryNote.deleteMany({ where: { id: { in: ids.dn } } });
  await prisma.purReturnLine.deleteMany({ where: { return_id: { in: ids.ret } } });
  await prisma.purReturn.deleteMany({ where: { id: { in: ids.ret } } });
  await prisma.logReceiptNoteTracking.deleteMany({ where: { line: { receipt_note_id: { in: ids.rn } } } });
  await prisma.logReceiptNoteLine.deleteMany({ where: { receipt_note_id: { in: ids.rn } } });
  await prisma.logReceiptNote.deleteMany({ where: { id: { in: ids.rn } } });
  for (const [k, list] of Object.entries({ log_delivery_note: ids.dn, pur_return: ids.ret, log_receipt_note: ids.rn, fin_ap_invoice: ids.inv, fin_ap_credit_note: ids.cn, pur_return_decision: ids.krb, fin_cash_bank_tx: ids.tx, fin_ap_credit_application: ids.ca })) {
    await prisma.auditLog.deleteMany({ where: { entity_key: k, row_id: { in: list } } });
  }
  await prisma.mPartnerAddress.deleteMany({ where: { partner_id: { in: [w.f.supplier].filter(Boolean) } } });
  await prisma.refWithholdingTax.update({ where: { id: w.f.wht }, data: { account_id: null } });
  await w.teardown();
  await cleanupFixtures();
  await cleanupFiscalYear();
  await disconnect();
});

/** Net debit in rupiah on a fixture account. */
const net = async (accountId: number) => {
  const s = await prisma.accJournalLine.aggregate({ where: { account_id: accountId }, _sum: { debit_amount: true, kredit_amount: true } });
  return (s._sum.debit_amount?.toNumber() ?? 0) - (s._sum.kredit_amount?.toNumber() ?? 0);
};
const must = <T extends { ok: boolean }>(r: T): Extract<T, { ok: true }> => {
  assert.ok(r.ok, JSON.stringify(r));
  return r as Extract<T, { ok: true }>;
};
const head = { supplier_dn_no: "", note: "" };

/** Buys, receives and bills one line; returns its order and Receipt Note line. */
async function bought(line: Parameters<PurchasingWorld["openPO"]>[0][number], lot: string, over: Parameters<PurchasingWorld["openPO"]>[1] = {}, beforeBilling?: (po: number, rnLine: number) => Promise<void>) {
  const po = await w.openPO([line], over);
  const rn = must(
    await createReceiptNote(
      { source_doc_id: po.id, rn_date: today, warehouse_id: w.f.warehouse, ...head },
      [{ source_doc_line_id: po.lineIds[0], qty: line.qty, note: "", lots: [{ tracking_no: w.key(lot), expiry_date: "", qty: line.qty }] }],
      w.actor
    )
  );
  ids.rn.push(rn.id);
  must(await transitionReceiptNote(rn.id, "post", w.actor));
  const rnLine = (await prisma.logReceiptNoteLine.findFirstOrThrow({ where: { receipt_note_id: rn.id } })).id;
  await beforeBilling?.(po.id, rnLine);
  const inv = must(
    await createPurchaseInvoice(
      { purchase_order_id: po.id, invoice_date: today, supplier_invoice_no: `INV-${w.key(lot)}`, supplier_invoice_date: today, supplier_tax_invoice_no: "", supplier_total: null, note: "" },
      [{ receipt_note_line_id: rnLine }],
      [],
      w.actor
    )
  );
  ids.inv.push(inv.id);
  must(await transitionPurchaseInvoice(inv.id, "post", w.actor));
  return { po: po.id, rnLine, inv: inv.id };
}

/** Sends a quantity (order's unit) back to the supplier; returns the Delivery Note line. */
async function sentBack(po: number, rnLine: number, qty: number) {
  const ret = must(await createPurchaseReturn({ purchase_order_id: po, return_date: today, reason: "damaged", reason_note: "", supplier_return_no: "RMA-9", note: "" }, [{ receipt_note_line_id: rnLine, qty, note: "" }], w.actor));
  ids.ret.push(ret.id);
  must(await transitionPurchaseReturn(ret.id, "submit", w.actor));
  must(await transitionPurchaseReturn(ret.id, "approve", w.actor));
  const line = (await returnNoteOptions()).returns.find((r) => r.id === ret.id)!.lines[0];
  const base = (await prisma.purReturnLine.findFirstOrThrow({ where: { return_id: ret.id } })).base_qty.toNumber();
  const lot = line.lots[0];
  const dn = must(
    await createDeliveryNote(
      { purpose: "purchase_return", source_doc_id: ret.id, dn_date: today, vehicle_no: "", driver_name: "", note: "" },
      [{ source_doc_line_id: line.id, qty: base, note: "", picks: [{ tracking_id: lot.id, location_id: lot.locationId, stock_status_id: lot.statusId, base_qty: base }] }],
      w.actor
    )
  );
  ids.dn.push(dn.id);
  must(await transitionDeliveryNote(dn.id, "post", w.actor));
  return { ret: ret.id, dn: dn.id, line: await prisma.logDeliveryNoteLine.findFirstOrThrow({ where: { delivery_note_id: dn.id }, include: { trackings: true } }) };
}

async function decided(dn: number, dnLine: number, lines: [ReturnOutcome, number][]) {
  const krb = must(
    await createPurchaseReturnDecision(
      { delivery_note_id: dn, decision_date: today, note: "" },
      lines.map(([outcome, qty]): PurchaseReturnDecisionLineInput => ({ delivery_note_line_id: dnLine, outcome, qty })),
      w.actor
    )
  );
  ids.krb.push(krb.id);
  must(await transitionPurchaseReturnDecision(krb.id, "submit", w.actor));
  must(await transitionPurchaseReturnDecision(krb.id, "approve", w.actor));
  return krb.id;
}

async function credit(krb: number, inv: number, post = true) {
  const cn = must(await createPurchaseCreditNote({ return_decision_id: krb, invoice_id: inv, credit_date: today, supplier_return_no: "RMA-9", note: "" }, w.actor));
  ids.cn.push(cn.id);
  if (post) must(await transitionPurchaseCreditNote(cn.id, "post", w.actor));
  return prisma.finApCreditNote.findUniqueOrThrow({ where: { id: cn.id } });
}

const receive = async (krb: number, line: number, qty: number, lots: ReceiptNoteLotInput[]) => {
  const r = await createReceiptNote({ purpose: "return_redelivery", source_doc_id: krb, rn_date: today, warehouse_id: w.f.warehouse, ...head }, [{ source_doc_line_id: line, qty, note: "", lots }], w.actor);
  if (r.ok) ids.rn.push(r.id);
  return r;
};

/** The checks of this flow find nothing wrong while its documents stand. */
async function reconciles() {
  const mine = CHECKS.filter((c) => /P423/.test(c.name));
  assert.equal(mine.length, 6);
  // The mapping points at this test's accounts, so another supplier's real postings do not count.
  const { partner_label } = await prisma.mPartner.findUniqueOrThrow({ where: { id: w.f.supplier } });
  for (const c of mine) {
    const rows = await prisma.$queryRawUnsafe<{ partner_label?: string }[]>(c.sql);
    assert.deepEqual(rows.filter((r) => !r.partner_label || r.partner_label === partner_label), [], c.name);
  }
}

describe("goods sent back after billing", () => {
  test("money, other goods and the same goods: each releases its part of what waits, and nothing is left", async () => {
    const b = await bought({ item: w.f.stock, qty: 100, price: 10_000 }, "A");
    // Other stock moves the average to 10.200, so what leaves is not worth what it came in at.
    await stockIn(w.f.stock, w.f.warehouse, w.key("OTHER"), 100, 1_040_000);
    const s = await sentBack(b.po, b.rnLine, 30);
    assert.equal(await net(f.hold), 300_000, "waits at the order's value");
    assert.equal(await net(f.diff), 6_000, "the average's difference");
    assert.equal(await net(w.f.grirAcc), 0);
    assert.equal(s.line.is_invoiced, true);
    assert.equal(await prisma.finApCreditNote.count({ where: { invoice_id: b.inv } }), 0, "no Credit Note by itself");

    const beyond = await createPurchaseReturnDecision(
      { delivery_note_id: s.dn, decision_date: today, note: "" },
      [
        { delivery_note_line_id: s.line.id, outcome: "Refund", qty: 20 },
        { delivery_note_line_id: s.line.id, outcome: "Replacement", qty: 11 },
      ],
      w.actor
    );
    assert.ok(!beyond.ok && /Melebihi sisa/.test(beyond.errors["lines.1.qty"]), JSON.stringify(beyond));

    const krb = await decided(s.dn, s.line.id, [["Refund", 15], ["Replacement", 10], ["SentBack", 5]]);
    assert.equal((await purchaseReturnDecisionOptions()).notes.some((n) => n.id === s.dn), false, "nothing left to decide");
    const lineOf = Object.fromEntries((await prisma.purReturnDecisionLine.findMany({ where: { decision_id: krb } })).map((l) => [l.outcome, l.id]));

    // A Draft holds its line and stops Tutup.
    const draft = await credit(krb, b.inv, false);
    assert.equal((await purchaseCreditNoteOptions()).decisions.some((d) => d.id === krb), false);
    const again = await createPurchaseCreditNote({ return_decision_id: krb, invoice_id: b.inv, credit_date: today, supplier_return_no: "", note: "" }, w.actor);
    assert.ok(!again.ok && again.errors.invoice_id);
    const shut = await transitionPurchaseReturnDecision(krb, "close", w.actor, "uji", livePurchaseDecisionCreditRefusal);
    assert.ok(!shut.ok && /Credit Note Draft/.test(shut.errors._form));
    must(await transitionPurchaseCreditNote(draft.id, "post", w.actor));
    const cn = await prisma.finApCreditNote.findUniqueOrThrow({ where: { id: draft.id } });
    assert.deepEqual([cn.dpp_amount.toNumber(), cn.ppn_amount.toNumber(), cn.total_amount.toNumber()], [150_000, 16_500, 166_500]);
    assert.equal(await net(f.hold), 150_000);
    const item = await prisma.finApItem.findUniqueOrThrow({ where: { id: cn.ap_item_id! } });
    assert.deepEqual([item.item_type, item.current_balance.toNumber()], ["Return", 166_500], "open supplier credit");

    // The supplier pays it back (P431): Dr Kas & Bank / Cr Hutang Usaha, no tax.
    assert.ok((await openReceivables()).some((b) => b.kind === "fin_ap_credit_note" && b.id === cn.id && b.open === 166_500));
    const owed = await net(f.pay);
    for (const settled of [66_500, 100_000]) {
      const rc = must(
        await createCashReceipt(
          { purpose: "supplier_refund", tx_date: today, partner_id: w.f.supplier, cash_bank_id: f.bank, bank_ref: "", note: "", bank_charge: 0, lines: [{ doc_type: "fin_ap_credit_note", doc_id: cn.id, settled }] },
          w.actor
        )
      );
      ids.tx.push(rc.id);
      must(await transitionCashReceipt(rc.id, "post", w.actor));
    }
    assert.equal((await net(f.pay)) - owed, -166_500);
    const paidBack = await prisma.finApItem.findUniqueOrThrow({ where: { id: cn.ap_item_id! } });
    assert.deepEqual([paidBack.current_balance.toNumber(), paidBack.paid_amount.toNumber()], [0, 166_500]);
    const book = await apBookEntriesPage("Invoice", w.f.supplier, { from: today, to: today }, null);
    assert.equal(book.entries.filter((e) => e.eventText === "Dikembalikan").length, 2);
    for (const c of CHECKS.filter((x) => /P431/.test(x.name))) assert.deepEqual(await prisma.$queryRawUnsafe(c.sql), [], c.name);

    // Other goods: a new No. Stok, in two parts; an existing number is refused.
    const taken = must(await receive(krb, lineOf.Replacement, 4, [{ tracking_no: w.key("A"), expiry_date: "", qty: 4 }]));
    const refused = await transitionReceiptNote(taken.id, "post", w.actor);
    assert.ok(!refused.ok, "a known No. Stok is not new goods");
    const live = await prisma.$transaction((tx) => livePurchaseDecisionReceiptRefusal(tx, krb));
    assert.match(live ?? "", /Receipt Note Draft/);
    must(await transitionReceiptNote(taken.id, "cancel", w.actor, "uji"));
    for (const [n, qty] of [[1, 4], [2, 6]]) {
      const r = must(await receive(krb, lineOf.Replacement, qty, [{ tracking_no: w.key(`NEW${n}`), expiry_date: "", qty }]));
      must(await transitionReceiptNote(r.id, "post", w.actor));
    }
    assert.equal(await net(f.hold), 50_000);
    const over = await receive(krb, lineOf.Replacement, 1, []);
    assert.ok(!over.ok && /Melebihi sisa/.test(over.errors["lines.0.qty"]));

    // The same goods: only the lot that left, under a status of choice, no more than left.
    const t = s.line.trackings[0];
    const quarantine = (await prisma.sysStockStatus.findFirstOrThrow({ where: { status_label: "KARANTINA" } })).id;
    const back = (qty: number, source = t.id) => receive(krb, lineOf.SentBack, 5, [{ tracking_no: "", expiry_date: "", qty, source_tracking_id: source, stock_status_id: quarantine }]);
    const wrong = await back(5, 0);
    assert.ok(!wrong.ok && /bukan lot/.test(wrong.errors["lines.0.lots"]));
    const five = must(await back(5));
    const done = must(await transitionReceiptNote(five.id, "post", w.actor));
    assert.equal(done.closed?.length, 1, "the decision closes itself");
    assert.equal((await getPurchaseReturnDecision(krb))!.status, "Closed");
    const lot = await prisma.logStockBalance.findFirstOrThrow({ where: { tracking_id: t.tracking_id, stock_status_id: quarantine } });
    assert.equal(lot.qty_balance.toNumber(), 5, "under its own No. Stok");

    assert.equal(await net(f.hold), 0, "nothing waits");
    assert.equal(await net(f.diff), 6_000, "no further difference");
    assert.equal((await prisma.purOrderLine.findFirstOrThrow({ where: { order_id: b.po } })).received_qty.toNumber(), 100, "not a receipt of the order");
    const [row] = (await purchaseReturnPosition(s.ret)).rows;
    assert.deepEqual([row.received, row.unbilled, row.waiting, row.outcomes.Refund.done, row.outcomes.Replacement.done, row.outcomes.SentBack.done], [30, 0, 0, 15, 10, 5]);
    assert.equal((await redeliveryReceiptOptions()).decisions.some((d) => d.id === krb), false);
    await reconciles();
  });

  test("a line sent back before billing never waits for a decision", async () => {
    const was = await net(f.hold);
    let s: Awaited<ReturnType<typeof sentBack>> | undefined;
    await bought({ item: w.f.stock, qty: 10, price: 10_200 }, "B", {}, async (po, rnLine) => {
      s = await sentBack(po, rnLine, 3);
    });
    assert.equal(s!.line.is_invoiced, false);
    assert.equal(s!.line.base_held_amount, null);
    assert.equal(await net(f.hold), was);
    assert.equal(await net(w.f.grirAcc), 0, "the Invoice of the other 7 clears it");
    assert.equal((await purchaseReturnDecisionOptions()).notes.some((n) => n.id === s!.dn), false);
    await reconciles();
  });

  for (const cur of ["IDR", "USD"]) {
    test(`bought by the box in ${cur} with PPh, credited in uneven parts: Hutang, PPN, PPh and what waits all end at nothing`, async () => {
      const over = cur === "USD" ? { currencyId: (await prisma.refCurrency.findFirstOrThrow({ where: { currency_label: "USD" } })).id, rate: 15_037 } : {};
      const at = [await net(f.pay), await net(f.vat), await net(f.pph), await net(f.hold)];
      const b = await bought({ item: w.f.stock, qty: 3, price: cur === "USD" ? 33.37 : 100_001, uom: w.f.box, wht: w.f.wht }, cur, over);
      const s = await sentBack(b.po, b.rnLine, 3);
      assert.equal(s.line.base_qty.toNumber(), 36);
      let qty = 0;
      for (const part of [7, 11, 18]) {
        const cn = await credit(await decided(s.dn, s.line.id, [["Refund", part]]), b.inv);
        assert.equal(cn.status, "Posted");
        qty += (await prisma.finApCreditNoteLine.findFirstOrThrow({ where: { credit_note_id: cn.id } })).qty.toNumber();
      }
      assert.ok(Math.abs(qty - 3) < 1e-9, `all three boxes: ${qty}`);
      assert.equal(await net(f.vat), at[1], "PPN Masukan");
      assert.equal(await net(f.pph), at[2], "Hutang PPh");
      assert.equal(await net(f.hold), at[3], "Penampung");
      assert.equal(await net(f.pay), at[0], "Hutang Usaha");
      await reconciles();
    });
  }
});

// ------------------------------- Penerapan Kredit Pembelian (P432)

describe("a Penerapan Kredit Pembelian takes supplier credit off an unpaid Invoice", () => {
  const checks = async () => {
    const mine = CHECKS.filter((c) => /P432/.test(c.name));
    assert.equal(mine.length, 3);
    for (const c of mine) assert.deepEqual(await prisma.$queryRawUnsafe(c.sql), [], c.name);
  };
  const refund = (doc_id: number, settled: number) =>
    createCashReceipt(
      { purpose: "supplier_refund", tx_date: today, partner_id: w.f.supplier, cash_bank_id: f.bank, bank_ref: "", note: "", bank_charge: 0, lines: [{ doc_type: "fin_ap_credit_note", doc_id, settled }] },
      w.actor
    );

  test("billed, nothing paid, then part returned: the same Invoice is lowered and the rest is paid", async () => {
    const idr = (await prisma.refCurrency.findFirstOrThrow({ where: { currency_label: "IDR" } })).id;
    const b = await bought({ item: w.f.stock, qty: 20, price: 10_000 }, "PKB");
    const s = await sentBack(b.po, b.rnLine, 5);
    const cn = await credit(await decided(s.dn, s.line.id, [["Refund", 5]]), b.inv);
    assert.equal(cn.total_amount.toNumber(), 55_500);
    const open = async () => (await openPayablesNow()).find((p) => p.kind === "fin_ap_invoice" && p.id === b.inv)?.open;
    assert.equal(await open(), 222_000, "a Credit Note never lowers the Invoice itself");

    const head = (over = {}) => ({ partner_id: w.f.supplier, currency_id: idr, application_date: today, note: "", ...over });
    const make = (amount: number, over = {}) =>
      createPurchaseCreditApplication(head(over), [{ credit_note_id: cn.id, invoice_id: b.inv, amount }], w.actor, draftRefundsByPurchaseCreditNotes);
    const beyond = await make(55_501);
    assert.ok(!beyond.ok && /Melebihi sisa kredit/.test(beyond.errors["lines.0.amount"]));
    const stranger = await make(1, { partner_id: w.f.noNpwp });
    assert.ok(!stranger.ok && /bukan kredit supplier/.test(stranger.errors["lines.0.credit_note_id"]));

    // A Draft refund and a Draft application each hold the credit against the other.
    const rc = must(await refund(cn.id, 55_500));
    ids.tx.push(rc.id);
    assert.equal((await make(1)).ok, false, "a Draft refund holds the credit");
    must(await transitionCashReceipt(rc.id, "cancel", w.actor, "uji"));
    const a = must(await make(55_500));
    ids.ca.push(a.id);
    assert.match(a.applicationNo, /^PKB\//);
    assert.equal((await refund(cn.id, 1)).ok, false, "a Draft application holds the credit");
    assert.equal((await purchaseCreditApplicationOptions()).credits.some((c) => c.id === cn.id), false);

    const owed = await net(f.pay);
    assert.deepEqual(await purchaseCreditApplicationPreview(a.id, w.actor), { ok: true, lines: [] });
    must(await transitionPurchaseCreditApplication(a.id, "post", w.actor));
    assert.equal(await net(f.pay), owed, "one supplier's Hutang on both sides: no journal in rupiah");
    assert.equal(await open(), 166_500);
    assert.deepEqual((await purchaseInvoicePayStates([b.inv]))[b.inv].state, "Unpaid", "credit is not a payment");
    assert.equal((await applicationsOfPurchaseCreditNote(cn.id))[0].invoiceId, b.inv);
    assert.equal((await transitionPurchaseCreditApplication(a.id, "cancel", w.actor, "x")).ok, false, "a posted one is final");

    const pay = (settled: number) =>
      createCashPayment(
        { purpose: "supplier_payment", tx_date: today, partner_id: w.f.supplier, cash_bank_id: f.bank, bank_ref: "", note: "", bank_charge: 0, lines: [{ doc_type: "fin_ap_invoice", doc_id: b.inv, settled }] },
        w.actor
      );
    assert.equal((await pay(166_501)).ok, false, "never more than what is left");
    const bk = must(await pay(166_500));
    ids.tx.push(bk.id);
    must(await transitionCashPayment(bk.id, "post", w.actor));
    assert.deepEqual((await purchaseInvoicePayStates([b.inv]))[b.inv], { state: "Paid", open: 0, overdue: false });
    assert.equal(await open(), undefined);
    const events = (await apBookEntriesPage("Invoice", w.f.supplier, { from: today, to: today }, null)).entries.map((e) => e.eventText);
    assert.ok(events.includes("Retur Diterapkan") && events.includes("Retur Dipakai Invoice"));
    await checks();
  });

  test("in USD each side leaves at its own rate and the difference is selisih kurs", async () => {
    const usd = (await prisma.refCurrency.findFirstOrThrow({ where: { currency_label: "USD" } })).id;
    const fx = await makeAccount({ subcategoryLabel: (await prisma.accAccountSubcategory.findFirstOrThrow({ where: { subcategory_label: { startsWith: "5" } } })).subcategory_label });
    await w.setMapping("fx_account", String(fx));
    const old = await bought({ item: w.f.stock, qty: 4, price: 10 }, "FXA", { currencyId: usd, rate: 15_000, taxable: false });
    const s = await sentBack(old.po, old.rnLine, 4);
    const cn = await credit(await decided(s.dn, s.line.id, [["Refund", 4]]), old.inv);
    // Another Purchase Order's Invoice, at a dearer rate: clearing it with cheaper credit is a gain.
    const next = await bought({ item: w.f.stock, qty: 10, price: 10 }, "FXB", { currencyId: usd, rate: 16_000, taxable: false });
    const owed = await net(f.pay);
    const a = must(
      await createPurchaseCreditApplication(
        { partner_id: w.f.supplier, currency_id: usd, application_date: today, note: "" },
        [{ credit_note_id: cn.id, invoice_id: next.inv, amount: 30.5 }],
        w.actor
      )
    );
    ids.ca.push(a.id);
    const preview = await purchaseCreditApplicationPreview(a.id, w.actor);
    assert.ok(preview.ok && preview.lines.length === 3, JSON.stringify(preview));
    must(await transitionPurchaseCreditApplication(a.id, "post", w.actor));
    const l = await prisma.finApCreditApplicationLine.findFirstOrThrow({ where: { application_id: a.id } });
    assert.deepEqual([l.base_return_amount.toNumber(), l.base_invoice_amount.toNumber(), l.fx_difference.toNumber()], [457_500, 488_000, 30_500]);
    assert.equal(await net(fx), -30_500, "a gain is credited");
    assert.equal((await net(f.pay)) - owed, 30_500);
    await checks();
  });
});
