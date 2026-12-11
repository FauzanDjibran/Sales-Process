import test, { after, before, describe } from "node:test";
import assert from "node:assert/strict";

import { createReceiptNote, transitionReceiptNote } from "../src/lib/erp/receipt-note";
import { createPurchaseReturn, transitionPurchaseReturn } from "../src/lib/erp/purchase-return";
import { createDeliveryNote, transitionDeliveryNote, returnNoteOptions } from "../src/lib/erp/delivery-note";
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

before(async () => {
  await openFiscalYear();
  w = await purchasingWorld("PRN");
  const village = await prisma.sysRegionVillage.findFirstOrThrow({ select: { id: true } });
  await prisma.mPartnerAddress.create({ data: { partner_id: w.f.supplier, village_id: village.id, street: "Jl. Uji 1", is_shipping: true, created_by: w.actor } });
});

after(async () => {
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
});
