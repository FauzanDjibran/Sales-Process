import test, { after, before, describe } from "node:test";
import assert from "node:assert/strict";

import { createReceiptNote, transitionReceiptNote } from "../src/lib/erp/receipt-note";
import { createPurchaseReturn, transitionPurchaseReturn } from "../src/lib/erp/purchase-return";
import { createDeliveryNote, transitionDeliveryNote, returnNoteOptions } from "../src/lib/erp/delivery-note";
import { createPurchaseInvoice, transitionPurchaseInvoice } from "../src/lib/erp/ap-invoice";
import {
  createPurchaseCreditNote,
  creditPurchaseReturnedGoods,
  purchaseCreditNoteOptions,
  transitionPurchaseCreditNote,
} from "../src/lib/erp/ap-credit-note";
import { cleanupFiscalYear, cleanupFixtures, disconnect, makeAccount, openFiscalYear, prisma } from "./helpers";
import { purchasingWorld, type PurchasingWorld } from "./purchasing-helpers";

/**
 * The Credit Note Pembelian (P393, `Purchase-Return-Plan.md` §6, PD2): goods sent
 * back after they were invoiced are credited at the Invoice line's own figures —
 * by the Delivery Note's posting when the hook is given, or by hand — and once
 * everything is credited, Barang Diterima Belum Ditagih, Hutang PPh, PPN
 * Masukan and Hutang Usaha net to nothing for the supplier.
 */

const today = new Date().toISOString().slice(0, 10);
let w: PurchasingWorld;
const f = { vat: 0, pay: 0, pph: 0 };
const ids = { rn: [] as number[], ret: [] as number[], dn: [] as number[], inv: [] as number[], cn: [] as number[] };

before(async () => {
  await openFiscalYear();
  w = await purchasingWorld("PCN");
  const sub = async (label: string) => (await prisma.accAccountSubcategory.findFirstOrThrow({ where: { subcategory_label: { startsWith: label } }, orderBy: { id: "asc" } })).subcategory_label;
  f.vat = await makeAccount({ subcategoryLabel: await sub("1") });
  f.pay = await makeAccount({ subcategoryLabel: await sub("2") });
  f.pph = await makeAccount({ subcategoryLabel: await sub("2") });
  await w.setMapping("input_vat_account", String(f.vat));
  await w.setMapping("payable_account", String(f.pay));
  await prisma.refWithholdingTax.update({ where: { id: w.f.wht }, data: { account_id: f.pph } });
  const village = await prisma.sysRegionVillage.findFirstOrThrow({ select: { id: true } });
  await prisma.mPartnerAddress.create({ data: { partner_id: w.f.supplier, village_id: village.id, street: "Jl. Uji 2", is_shipping: true, created_by: w.actor } });
});

after(async () => {
  const items = await prisma.finApItem.findMany({ where: { partner_id: w.f.supplier }, select: { id: true } });
  await prisma.finApLedger.deleteMany({ where: { item_id: { in: items.map((i) => i.id) } } });
  await prisma.finApItem.deleteMany({ where: { id: { in: items.map((i) => i.id) } } });
  await prisma.finApCreditNote.deleteMany({ where: { supplier_id: w.f.supplier } });
  await prisma.finApInvoice.deleteMany({ where: { id: { in: ids.inv } } });
  await prisma.logDeliveryNoteTracking.deleteMany({ where: { line: { delivery_note_id: { in: ids.dn } } } });
  await prisma.logDeliveryNoteLine.deleteMany({ where: { delivery_note_id: { in: ids.dn } } });
  await prisma.logDeliveryNote.deleteMany({ where: { id: { in: ids.dn } } });
  await prisma.purReturnLine.deleteMany({ where: { return_id: { in: ids.ret } } });
  await prisma.purReturn.deleteMany({ where: { id: { in: ids.ret } } });
  await prisma.logReceiptNoteTracking.deleteMany({ where: { line: { receipt_note_id: { in: ids.rn } } } });
  await prisma.logReceiptNoteLine.deleteMany({ where: { receipt_note_id: { in: ids.rn } } });
  await prisma.logReceiptNote.deleteMany({ where: { id: { in: ids.rn } } });
  for (const [k, list] of Object.entries({ log_delivery_note: ids.dn, pur_return: ids.ret, log_receipt_note: ids.rn, fin_ap_invoice: ids.inv })) {
    await prisma.auditLog.deleteMany({ where: { entity_key: k, row_id: { in: list } } });
  }
  await prisma.auditLog.deleteMany({ where: { entity_key: "fin_ap_credit_note" , row_id: { in: ids.cn } } });
  await prisma.mPartnerAddress.deleteMany({ where: { partner_id: w.f.supplier } });
  await prisma.refWithholdingTax.update({ where: { id: w.f.wht }, data: { account_id: null } });
  await w.teardown();
  await cleanupFixtures();
  await cleanupFiscalYear();
  await disconnect();
});

const net = async (accountId: number) => {
  const s = await prisma.accJournalLine.aggregate({ where: { account_id: accountId, OR: [{ partner_id: w.f.supplier }, { partner_id: null }] }, _sum: { debit_amount: true, kredit_amount: true } });
  return (s._sum.debit_amount?.toNumber() ?? 0) - (s._sum.kredit_amount?.toNumber() ?? 0);
};

describe("crediting goods sent back after billing", () => {
  test("the Delivery Note credits what was invoiced; a later return is credited by hand; everything nets to nothing", async () => {
    const po = await w.openPO([{ item: w.f.stock, qty: 10, price: 100_000, wht: w.f.wht }]);
    const rn = await createReceiptNote(
      { source_doc_id: po.id, rn_date: today, warehouse_id: w.f.warehouse, supplier_dn_no: "SJ-1", note: "" },
      [{ source_doc_line_id: po.lineIds[0], qty: 10, note: "", lots: [{ tracking_no: w.key("LOT"), expiry_date: "", qty: 10 }] }],
      w.actor
    );
    assert.ok(rn.ok, JSON.stringify(rn));
    ids.rn.push(rn.id);
    assert.ok((await transitionReceiptNote(rn.id, "post", w.actor)).ok);
    const rnLine = await prisma.logReceiptNoteLine.findFirstOrThrow({ where: { receipt_note_id: rn.id } });

    const inv = await createPurchaseInvoice(
      { purchase_order_id: po.id, invoice_date: today, supplier_invoice_no: `INV-${w.key("1")}`, supplier_invoice_date: today, supplier_tax_invoice_no: "", supplier_total: null, note: "" },
      [{ receipt_note_line_id: rnLine.id }],
      [],
      w.actor
    );
    assert.ok(inv.ok, JSON.stringify(inv));
    ids.inv.push(inv.id);
    assert.ok((await transitionPurchaseInvoice(inv.id, "post", w.actor)).ok);
    const invoice = await prisma.finApInvoice.findUniqueOrThrow({ where: { id: inv.id } });
    assert.deepEqual([invoice.dpp_amount.toNumber(), invoice.ppn_amount.toNumber(), invoice.pph_amount.toNumber()], [1_000_000, 110_000, 20_000]);

    const ret = await createPurchaseReturn(
      { purchase_order_id: po.id, return_date: today, reason: "damaged", reason_note: "", supplier_return_no: "RMA-9", note: "" },
      [{ receipt_note_line_id: rnLine.id, qty: 10, note: "" }],
      w.actor
    );
    assert.ok(ret.ok, JSON.stringify(ret));
    ids.ret.push(ret.id);
    assert.ok((await transitionPurchaseReturn(ret.id, "submit", w.actor)).ok);
    assert.ok((await transitionPurchaseReturn(ret.id, "approve", w.actor)).ok);
    const opt = (await returnNoteOptions()).returns.find((r) => r.id === ret.id)!;
    const lot = opt.lines[0].lots[0];
    const send = async (qty: number, hook: boolean) => {
      const dn = await createDeliveryNote(
        { purpose: "purchase_return", source_doc_id: ret.id, dn_date: today, vehicle_no: "", driver_name: "", note: "" },
        [{ source_doc_line_id: opt.lines[0].id, qty, note: "", picks: [{ tracking_id: lot.id, location_id: lot.locationId, stock_status_id: lot.statusId, base_qty: qty }] }],
        w.actor
      );
      assert.ok(dn.ok, JSON.stringify(dn));
      ids.dn.push(dn.id);
      const posted = await transitionDeliveryNote(dn.id, "post", w.actor, undefined, hook ? { creditReturn: creditPurchaseReturnedGoods } : {});
      assert.ok(posted.ok, JSON.stringify(posted));
      return posted;
    };

    // 4 sent back with the hook: the Credit Note is born and posted with the Delivery Note.
    const first = await send(4, true);
    assert.ok(first.ok && first.credited?.length === 1, JSON.stringify(first));
    const auto = await prisma.finApCreditNote.findFirstOrThrow({ where: { invoice_id: inv.id }, include: { lines: true } });
    ids.cn.push(auto.id);
    assert.equal(auto.status, "Posted");
    assert.equal(auto.supplier_return_no, "RMA-9");
    assert.deepEqual([auto.dpp_amount.toNumber(), auto.ppn_amount.toNumber(), auto.pph_amount.toNumber(), auto.total_amount.toNumber()], [400_000, 44_000, 8_000, 436_000]);
    const item = await prisma.finApItem.findUniqueOrThrow({ where: { id: auto.ap_item_id! } });
    assert.deepEqual([item.item_type, item.current_balance.toNumber()], ["Return", 436_000], "open supplier credit");
    const invItem = await prisma.finApItem.findUniqueOrThrow({ where: { id: invoice.ap_item_id! } });
    assert.equal(invItem.current_balance.toNumber(), 1_090_000, "the Invoice is never lowered by its Credit Note");

    // 6 more without the hook: room for exactly 6 on the Invoice line, credited by hand.
    await send(6, false);
    const o = (await purchaseCreditNoteOptions()).invoices.find((x) => x.id === inv.id)!;
    assert.equal(o.lines[0].returnedAfter - o.lines[0].held, 6);
    const over = await createPurchaseCreditNote({ invoice_id: inv.id, credit_date: today, supplier_return_no: "", note: "" }, [{ invoice_line_id: o.lines[0].id, qty: 7 }], w.actor);
    assert.ok(!over.ok);
    const cn = await createPurchaseCreditNote({ invoice_id: inv.id, credit_date: today, supplier_return_no: "", note: "" }, [{ invoice_line_id: o.lines[0].id, qty: 6 }], w.actor);
    assert.ok(cn.ok, JSON.stringify(cn));
    ids.cn.push(cn.id);
    assert.ok((await transitionPurchaseCreditNote(cn.id, "post", w.actor)).ok);
    const manual = await prisma.finApCreditNote.findUniqueOrThrow({ where: { id: cn.id } });
    // PPh telescoped: the PPh on everything credited less what was given back before.
    assert.deepEqual([manual.dpp_amount.toNumber(), manual.ppn_amount.toNumber(), manual.pph_amount.toNumber(), manual.total_amount.toNumber()], [600_000, 66_000, 12_000, 654_000]);

    assert.equal(await net(w.f.grirAcc), 0, "Barang Diterima Belum Ditagih clears");
    assert.equal(await net(f.pph), 0, "Hutang PPh given back whole");
    assert.equal(await net(f.vat), 0, "PPN Masukan reversed whole");
    assert.equal(await net(f.pay), 0, "Hutang Usaha: invoice less both credits");
  });
});
