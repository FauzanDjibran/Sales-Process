import test, { after, before, describe } from "node:test";
import assert from "node:assert/strict";

import { createReceiptNote, transitionReceiptNote } from "../src/lib/erp/receipt-note";
import { createPurchaseReturn, transitionPurchaseReturn } from "../src/lib/erp/purchase-return";
import { createDeliveryNote, transitionDeliveryNote, returnNoteOptions } from "../src/lib/erp/delivery-note";
import { createPurchaseInvoice, purchaseInvoiceOptions, transitionPurchaseInvoice } from "../src/lib/erp/ap-invoice";
import { cleanupFiscalYear, cleanupFixtures, disconnect, openFiscalYear, prisma } from "./helpers";
import { purchasingWorld, type PurchasingWorld } from "./purchasing-helpers";

/**
 * The Delivery Note `purchase_return` (P383, `Purchase-Return-Plan.md` §5):
 * goods leave from the lots their Receipt Note brought in, the Barang Diterima
 * Belum Ditagih account is reversed at what they came in at, the return counts
 * what was sent and closes itself when all of it is out.
 */

const today = new Date().toISOString().slice(0, 10);
let w: PurchasingWorld;
const rns: number[] = [];
const returns: number[] = [];
const notes: number[] = [];
const invoices: number[] = [];

before(async () => {
  await openFiscalYear();
  w = await purchasingWorld("PRN");
  const village = await prisma.sysRegionVillage.findFirstOrThrow({ select: { id: true } });
  await prisma.mPartnerAddress.create({ data: { partner_id: w.f.supplier, village_id: village.id, street: "Jl. Uji 1", is_shipping: true, created_by: w.actor } });
});

after(async () => {
  const items = await prisma.finApItem.findMany({ where: { partner_id: w.f.supplier }, select: { id: true } });
  await prisma.finApLedger.deleteMany({ where: { item_id: { in: items.map((i) => i.id) } } });
  await prisma.finApItem.deleteMany({ where: { id: { in: items.map((i) => i.id) } } });
  await prisma.finApInvoice.deleteMany({ where: { id: { in: invoices } } });
  await prisma.auditLog.deleteMany({ where: { entity_key: "fin_ap_invoice", row_id: { in: invoices } } });
  await prisma.logDeliveryNoteTracking.deleteMany({ where: { line: { delivery_note_id: { in: notes } } } });
  await prisma.logDeliveryNoteLine.deleteMany({ where: { delivery_note_id: { in: notes } } });
  await prisma.logDeliveryNote.deleteMany({ where: { id: { in: notes } } });
  await prisma.auditLog.deleteMany({ where: { entity_key: "log_delivery_note", row_id: { in: notes } } });
  await prisma.purReturnLine.deleteMany({ where: { return_id: { in: returns } } });
  await prisma.purReturn.deleteMany({ where: { id: { in: returns } } });
  await prisma.auditLog.deleteMany({ where: { entity_key: "pur_return", row_id: { in: returns } } });
  await prisma.logReceiptNoteTracking.deleteMany({ where: { line: { receipt_note_id: { in: rns } } } });
  await prisma.logReceiptNoteLine.deleteMany({ where: { receipt_note_id: { in: rns } } });
  await prisma.logReceiptNote.deleteMany({ where: { id: { in: rns } } });
  await prisma.mPartnerAddress.deleteMany({ where: { partner_id: w.f.supplier } });
  await w.teardown();
  await cleanupFixtures();
  await cleanupFiscalYear();
  await disconnect();
});

describe("sending goods back", () => {
  test("two notes take a return out of its lot, reverse the GR/IR and close it", async () => {
    const po = await w.openPO([{ item: w.f.stock, qty: 10, price: 1_000 }]);
    const rn = await createReceiptNote(
      { source_doc_id: po.id, rn_date: today, warehouse_id: w.f.warehouse, supplier_dn_no: "SJ-9", note: "" },
      [{ source_doc_line_id: po.lineIds[0], qty: 10, note: "", lots: [{ tracking_no: w.key("LOT"), expiry_date: "", qty: 10 }] }],
      w.actor
    );
    assert.ok(rn.ok, JSON.stringify(rn));
    rns.push(rn.id);
    assert.ok((await transitionReceiptNote(rn.id, "post", w.actor)).ok);
    const rnLine = await prisma.logReceiptNoteLine.findFirstOrThrow({ where: { receipt_note_id: rn.id }, include: { trackings: true } });

    const ret = await createPurchaseReturn(
      { purchase_order_id: po.id, return_date: today, reason: "damaged", reason_note: "", supplier_return_no: "", note: "" },
      [{ receipt_note_line_id: rnLine.id, qty: 10, note: "" }],
      w.actor
    );
    assert.ok(ret.ok, JSON.stringify(ret));
    returns.push(ret.id);
    assert.ok((await transitionPurchaseReturn(ret.id, "submit", w.actor)).ok);
    assert.ok((await transitionPurchaseReturn(ret.id, "approve", w.actor)).ok);

    const opt = (await returnNoteOptions()).returns.find((r) => r.id === ret.id)!;
    assert.equal(opt.lines[0].lots.length, 1, "the lot of its own receipt is offered");
    const lot = opt.lines[0].lots[0];
    const pick = (qty: number) => [{ tracking_id: lot.id, location_id: lot.locationId, stock_status_id: lot.statusId, base_qty: qty }];

    const send = async (qty: number) => {
      const dn = await createDeliveryNote(
        { purpose: "purchase_return", source_doc_id: ret.id, dn_date: today, vehicle_no: "", driver_name: "", note: "" },
        [{ source_doc_line_id: opt.lines[0].id, qty, note: "", picks: pick(qty) }],
        w.actor
      );
      assert.ok(dn.ok, JSON.stringify(dn));
      notes.push(dn.id);
      const posted = await transitionDeliveryNote(dn.id, "post", w.actor);
      assert.ok(posted.ok, JSON.stringify(posted));
      return dn.id;
    };

    const first = await send(4);
    const j = await prisma.accJournalLine.findMany({ where: { journal: { source_doc_id: first } }, orderBy: { id: "asc" } });
    const sum = (side: "debit_amount" | "kredit_amount", acc: number) => j.filter((l) => l.account_id === acc).reduce((s, l) => s + l[side].toNumber(), 0);
    assert.equal(sum("debit_amount", w.f.grirAcc), 4_000, "GR/IR reversed at what came in");
    assert.equal(sum("kredit_amount", w.f.catInvAcc), 4_000, "Persediaan released at the average");
    assert.equal((await prisma.purReturn.findUniqueOrThrow({ where: { id: ret.id } })).status, "Open");

    await send(6);
    const done = await prisma.purReturn.findUniqueOrThrow({ where: { id: ret.id }, include: { lines: true } });
    assert.equal(done.status, "Closed", "everything sent closes the return");
    assert.equal(done.lines[0].shipped_base_qty.toNumber(), 10);
    const stock = await prisma.logStockBalance.findMany({ where: { tracking_id: lot.id } });
    assert.equal(stock.reduce((s, b) => s + b.qty_balance.toNumber(), 0), 0, "the lot is out of stock");
  });

  test("goods sent back before billing are billed net of the return, and the GR/IR clears (P392)", async () => {
    const po = await w.openPO([{ item: w.f.stock, qty: 10, price: 1_000 }, { item: w.f.expiring, qty: 2, price: 500 }]);
    const rn = await createReceiptNote(
      { source_doc_id: po.id, rn_date: today, warehouse_id: w.f.warehouse, supplier_dn_no: "SJ-10", note: "" },
      [
        { source_doc_line_id: po.lineIds[0], qty: 10, note: "", lots: [{ tracking_no: w.key("LOTA"), expiry_date: "", qty: 10 }] },
        { source_doc_line_id: po.lineIds[1], qty: 2, note: "", lots: [{ tracking_no: w.key("LOTB"), expiry_date: "2030-12-31", qty: 2 }] },
      ],
      w.actor
    );
    assert.ok(rn.ok, JSON.stringify(rn));
    rns.push(rn.id);
    assert.ok((await transitionReceiptNote(rn.id, "post", w.actor)).ok);
    const [lineA, lineB] = await prisma.logReceiptNoteLine.findMany({ where: { receipt_note_id: rn.id }, orderBy: { line_no: "asc" } });

    const ret = await createPurchaseReturn(
      { purchase_order_id: po.id, return_date: today, reason: "damaged", reason_note: "", supplier_return_no: "", note: "" },
      [{ receipt_note_line_id: lineA.id, qty: 3, note: "" }, { receipt_note_line_id: lineB.id, qty: 2, note: "" }],
      w.actor
    );
    assert.ok(ret.ok, JSON.stringify(ret));
    returns.push(ret.id);
    assert.ok((await transitionPurchaseReturn(ret.id, "submit", w.actor)).ok);
    assert.ok((await transitionPurchaseReturn(ret.id, "approve", w.actor)).ok);
    const opt = (await returnNoteOptions()).returns.find((r) => r.id === ret.id)!;
    const dn = await createDeliveryNote(
      { purpose: "purchase_return", source_doc_id: ret.id, dn_date: today, vehicle_no: "", driver_name: "", note: "" },
      opt.lines.map((l, i) => {
        const lot = l.lots[0];
        const qty = i === 0 ? 3 : 2;
        return { source_doc_line_id: l.id, qty, note: "", picks: [{ tracking_id: lot.id, location_id: lot.locationId, stock_status_id: lot.statusId, base_qty: qty }] };
      }),
      w.actor
    );
    assert.ok(dn.ok, JSON.stringify(dn));
    notes.push(dn.id);
    assert.ok((await transitionDeliveryNote(dn.id, "post", w.actor)).ok);

    const o = (await purchaseInvoiceOptions()).orders.find((x) => x.id === po.id)!;
    const a = o.receiptLines.find((l) => l.id === lineA.id)!;
    const b = o.receiptLines.find((l) => l.id === lineB.id)!;
    assert.deepEqual([a.qty, a.returnedQty, a.cost, a.baseCost], [7, 3, 7_000, 7_000], "billed net of what went back");
    assert.equal(b.qty, 0, "a line sent back whole has nothing to bill");

    const header = { purchase_order_id: po.id, invoice_date: today, supplier_invoice_no: `INV-RET-${w.key("1")}`, supplier_invoice_date: today, supplier_tax_invoice_no: "", supplier_total: null, note: "" };
    const refused = await createPurchaseInvoice(header, [{ receipt_note_line_id: lineB.id }], [], w.actor);
    assert.ok(!refused.ok && /diretur seluruhnya/.test(Object.values(refused.errors).join(" ")), JSON.stringify(refused));

    const inv = await createPurchaseInvoice(header, [{ receipt_note_line_id: lineA.id }], [], w.actor);
    assert.ok(inv.ok, JSON.stringify(inv));
    invoices.push(inv.id);
    const posted = await transitionPurchaseInvoice(inv.id, "post", w.actor);
    assert.ok(posted.ok, JSON.stringify(posted));
    const line = await prisma.finApInvoiceLine.findFirstOrThrow({ where: { invoice_id: inv.id } });
    assert.equal(line.qty.toNumber(), 7);

    
    const grir = await prisma.accJournalLine.aggregate({ where: { account_id: w.f.grirAcc, partner_id: w.f.supplier }, _sum: { debit_amount: true, kredit_amount: true } });
    assert.equal((grir._sum.debit_amount?.toNumber() ?? 0) - (grir._sum.kredit_amount?.toNumber() ?? 0), 0, "receipt − return − invoice leaves nothing unbilled");
  });
});
