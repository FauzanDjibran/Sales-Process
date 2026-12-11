import test, { after, before, describe } from "node:test";
import assert from "node:assert/strict";

import { createReceiptNote, transitionReceiptNote } from "../src/lib/erp/receipt-note";
import {
  checkPurchaseReturn,
  createPurchaseReturn,
  getPurchaseReturn,
  purchaseReturnOptions,
  transitionPurchaseReturn,
  updatePurchaseReturn,
  type PurchaseReturnHeaderInput,
} from "../src/lib/erp/purchase-return";
import { availablePurchaseReturnActions, purchaseReturnAbilities } from "../src/lib/erp/purchase-return-workflow";
import { cleanupFiscalYear, cleanupFixtures, disconnect, openFiscalYear, prisma } from "./helpers";
import { purchasingWorld, type PurchasingWorld } from "./purchasing-helpers";

/**
 * The Purchase Return (P383, `Purchase-Return-Plan.md` §4): goods of one
 * Purchase Order sent back from its posted stock Receipt Notes. What may be
 * saved; that the returns on a Receipt Note line never take more than came in on
 * it — a cancelled or rejected one gives it back, a closed one keeps only what
 * was sent; the approval lifecycle; and that it posts nothing.
 */

const today = new Date().toISOString().slice(0, 10);
let w: PurchasingWorld;
const rns: number[] = [];
const returns: number[] = [];

const header = (po: number, over: Partial<PurchaseReturnHeaderInput> = {}): PurchaseReturnHeaderInput => ({
  purchase_order_id: po,
  return_date: today,
  reason: "damaged",
  reason_note: "",
  supplier_return_no: "",
  note: "",
  ...over,
});

/** A PO of 10 stock items, all received on a posted Receipt Note; the note's line id. */
async function received(item: number, qty = 10) {
  const po = await w.openPO([{ item, qty, price: 1_000 }]);
  const rn = await createReceiptNote(
    { source_doc_id: po.id, rn_date: today, warehouse_id: w.f.warehouse, supplier_dn_no: "SJ-1", note: "" },
    [{ source_doc_line_id: po.lineIds[0], qty, note: "", lots: [{ tracking_no: w.key(`L${po.id}`), expiry_date: "", qty }] }],
    w.actor
  );
  assert.ok(rn.ok, JSON.stringify(rn));
  rns.push(rn.id);
  assert.ok((await transitionReceiptNote(rn.id, "post", w.actor)).ok);
  const line = await prisma.logReceiptNoteLine.findFirstOrThrow({ where: { receipt_note_id: rn.id } });
  return { po, rnLine: line.id };
}

async function create(...args: Parameters<typeof createPurchaseReturn>) {
  const r = await createPurchaseReturn(...args);
  if (r.ok) returns.push(r.id);
  return r;
}

before(async () => {
  await openFiscalYear();
  w = await purchasingWorld("PRT");
});

after(async () => {
  await prisma.purReturnLine.deleteMany({ where: { return_id: { in: returns } } });
  await prisma.purReturn.deleteMany({ where: { id: { in: returns } } });
  await prisma.auditLog.deleteMany({ where: { entity_key: "pur_return", row_id: { in: returns } } });
  await prisma.logReceiptNoteTracking.deleteMany({ where: { line: { receipt_note_id: { in: rns } } } });
  await prisma.logReceiptNoteLine.deleteMany({ where: { receipt_note_id: { in: rns } } });
  await prisma.logReceiptNote.deleteMany({ where: { id: { in: rns } } });
  await prisma.auditLog.deleteMany({ where: { entity_key: "log_receipt_note", row_id: { in: rns } } });
  await w.teardown();
  await cleanupFixtures();
  await cleanupFiscalYear();
  await disconnect();
});

describe("saving a Purchase Return", () => {
  test("goods of a received order come back, numbered RTB, in the order line's unit", async () => {
    const { po, rnLine } = await received(w.f.stock);
    const options = await purchaseReturnOptions(null);
    assert.ok(options.orders.some((o) => o.id === po.id), "an order with a posted stock receipt is offered");
    const r = await create(header(po.id), [{ receipt_note_line_id: rnLine, qty: 4, note: "" }], w.actor);
    assert.ok(r.ok, JSON.stringify(r));
    assert.match(r.returnNo, /^RTB(-NP)?\/\d{4}\/\d{2}\/\d{4}$/);
    const v = (await getPurchaseReturn(r.id))!;
    assert.equal(v.status, "Draft");
    assert.equal(v.lines[0].qty, 4);
    const row = await prisma.purReturnLine.findFirstOrThrow({ where: { return_id: r.id } });
    assert.equal(row.base_qty.toNumber(), 4, "base quantity follows the receipt's ratio");
  });

  test("returns on one line never exceed what came in; a cancelled one gives it back", async () => {
    const { po, rnLine } = await received(w.f.stock);
    const a = await create(header(po.id), [{ receipt_note_line_id: rnLine, qty: 6, note: "" }], w.actor);
    assert.ok(a.ok);
    const over = await create(header(po.id), [{ receipt_note_line_id: rnLine, qty: 5, note: "" }], w.actor);
    assert.ok(!over.ok && /Melebihi sisa/.test(over.errors["lines.0.qty"]));
    const b = await create(header(po.id), [{ receipt_note_line_id: rnLine, qty: 4, note: "" }], w.actor);
    assert.ok(b.ok, "the rest fits exactly");
    assert.ok((await transitionPurchaseReturn(a.id, "cancel", w.actor, "salah")).ok);
    const again = await create(header(po.id), [{ receipt_note_line_id: rnLine, qty: 6, note: "" }], w.actor);
    assert.ok(again.ok, "a cancelled return gives its quantity back");
  });

  test("only stock lines, only a line of the chosen order, four decimals, a reason", async () => {
    const plain = await received(w.f.plain, 3).catch(() => null);
    const { po, rnLine } = await received(w.f.stock);
    const other = await received(w.f.stock);
    const check = (h: PurchaseReturnHeaderInput, qty: string | number, line = rnLine) =>
      checkPurchaseReturn(prisma, h, [{ receipt_note_line_id: line, qty, note: "" }], null);
    const foreign = await check(header(po.id), 1, other.rnLine);
    assert.ok(!foreign.ok && /bukan bagian/.test(foreign.errors["lines.0.receipt_note_line_id"]));
    if (plain) {
      const expense = await check(header(plain.po.id), 1, plain.rnLine);
      assert.ok(!expense.ok, "a line that never entered stock cannot be returned");
    }
    const decimals = await check(header(po.id), "1.00001");
    assert.ok(!decimals.ok && /4 angka desimal/.test(decimals.errors["lines.0.qty"]));
    const none = await check(header(po.id, { reason: "" }), 1);
    assert.ok(!none.ok && none.errors.reason);
    const other2 = await check(header(po.id, { reason: "other" }), 1);
    assert.ok(!other2.ok && other2.errors.reason_note);
    const early = await check(header(po.id, { return_date: "2000-01-01" }), 1);
    assert.ok(!early.ok && early.errors.return_date);
  });

  test("a Draft is edited, an order is never swapped", async () => {
    const { po, rnLine } = await received(w.f.stock);
    const r = await create(header(po.id), [{ receipt_note_line_id: rnLine, qty: 2, note: "" }], w.actor);
    assert.ok(r.ok);
    assert.ok((await updatePurchaseReturn(r.id, header(po.id, { reason: "expired" }), [{ receipt_note_line_id: rnLine, qty: 3, note: "" }], w.actor)).ok);
    assert.equal((await getPurchaseReturn(r.id))!.lines[0].qty, 3);
    const swap = await updatePurchaseReturn(r.id, header(po.id + 999_999), [{ receipt_note_line_id: rnLine, qty: 3, note: "" }], w.actor);
    assert.ok(!swap.ok && swap.errors.purchase_order_id);
  });
});

describe("the lifecycle", () => {
  test("Draft → Ajukan → Setujui → Open; Tutup with a reason; nothing is posted", async () => {
    const { po, rnLine } = await received(w.f.stock);
    const journals = await prisma.accJournal.count();
    const r = await create(header(po.id), [{ receipt_note_line_id: rnLine, qty: 5, note: "" }], w.actor);
    assert.ok(r.ok);
    assert.ok((await transitionPurchaseReturn(r.id, "submit", w.actor)).ok);
    const frozen = await updatePurchaseReturn(r.id, header(po.id), [{ receipt_note_line_id: rnLine, qty: 5, note: "" }], w.actor);
    assert.ok(!frozen.ok, "a submitted return is locked");
    assert.ok((await transitionPurchaseReturn(r.id, "approve", w.actor)).ok);
    assert.equal((await getPurchaseReturn(r.id))!.status, "Open");
    const noReason = await transitionPurchaseReturn(r.id, "close", w.actor);
    assert.ok(!noReason.ok && noReason.errors.reason);
    assert.ok((await transitionPurchaseReturn(r.id, "close", w.actor, "tidak jadi")).ok);
    // A closed return holds only what was sent out of it — nothing yet.
    const again = await create(header(po.id), [{ receipt_note_line_id: rnLine, qty: 10, note: "" }], w.actor);
    assert.ok(again.ok);
    assert.equal(await prisma.accJournal.count(), journals, "a Purchase Return posts nothing");
  });

  test("a rejected return gives its quantity back; abilities follow the permissions", async () => {
    const { po, rnLine } = await received(w.f.stock);
    const r = await create(header(po.id), [{ receipt_note_line_id: rnLine, qty: 10, note: "" }], w.actor);
    assert.ok(r.ok);
    await transitionPurchaseReturn(r.id, "submit", w.actor);
    assert.ok((await transitionPurchaseReturn(r.id, "reject", w.actor, "ditolak")).ok);
    assert.ok((await create(header(po.id), [{ receipt_note_line_id: rnLine, qty: 10, note: "" }], w.actor)).ok);
    const can = purchaseReturnAbilities(["PURCHASE_RETURN_VIEW", "PURCHASE_RETURN_SUBMIT"]);
    assert.deepEqual(availablePurchaseReturnActions("Draft", can), ["submit"]);
    assert.deepEqual(availablePurchaseReturnActions("Open", can), []);
  });
});
