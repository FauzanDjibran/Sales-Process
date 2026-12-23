import test, { after, before, describe } from "node:test";
import assert from "node:assert/strict";

import { createCustomerOrder } from "../src/lib/erp/customer-order";
import {
  checkReturnDecision,
  createReturnDecision,
  getReturnDecision,
  returnDecisionOptions,
  returnPosition,
  transitionReturnDecision,
  updateReturnDecision,
  type CreditedOf,
  type ReturnDecisionHeaderInput,
  type ReturnDecisionLineInput,
} from "../src/lib/erp/return-decision";
import { availableReturnDecisionActions, returnDecisionAbilities, type ReturnDecisionAction, type ReturnOutcome } from "../src/lib/erp/return-decision-workflow";
import { returnDecisionTile } from "../src/lib/erp/sales-overview";
import { CHECKS } from "../scripts/reconcile";
import { FIXTURE_PREFIX, cleanupFixtures, disconnect, makePartner, prisma, systemUserId } from "./helpers";

/**
 * The Keputusan Retur (P413 SR38–SR40, P418 SR45, SR48): 30 billed pieces came
 * back and 4 more that were never billed. What may be decided, in how many
 * parts, what holds the balance, and that nothing is posted. The receipt is
 * written straight to its tables: how it posts is `sales-return.test.ts`'s.
 */

const today = new Date().toISOString().slice(0, 10);
const day = new Date(`${today}T00:00:00Z`);
const stamp = String(Date.now() % 100000);
const key = (s: string) => `${FIXTURE_PREFIX}${s}${stamp}`;
let actor = 0;
const f = {} as Record<string, number>;
const ids: number[] = [];

/** What Credit Notes took, as Finance would answer. */
let credits = new Map<number, { held: number; posted: number }>();
const credited: CreditedOf = async () => credits;

const header = (over: Partial<ReturnDecisionHeaderInput> = {}): ReturnDecisionHeaderInput => ({
  receipt_note_id: f.rn,
  decision_date: today,
  address_id: f.address,
  note: "",
  ...over,
});
const line = (outcome: ReturnOutcome | "", qty: number | string, id = f.billed): ReturnDecisionLineInput => ({ receipt_note_line_id: id, outcome, qty });
const create = async (lines: ReturnDecisionLineInput[], h = header()) => {
  const r = await createReturnDecision(h, lines, actor, credited);
  if (r.ok) ids.push(r.id);
  return r;
};
const check = (lines: ReturnDecisionLineInput[], h = header()) => checkReturnDecision(prisma, h, lines, null, credited);
const step = (id: number, action: ReturnDecisionAction, reason?: string) => transitionReturnDecision(id, action, actor, credited, reason);
const held = async () => (await returnDecisionOptions(credited, { id: 0, receiptNoteId: f.rn })).receipts[0].lines[0].held;

before(async () => {
  actor = await systemUserId();
  f.pcs = (await prisma.refUom.create({ data: { uom_code: `test.${key("PCS")}`, uom_label: key("PCS"), uom_name: "Pcs", created_by: actor } })).id;
  const cat = (await prisma.sysItemCategory.findUniqueOrThrow({ where: { category_label: "BRG-JADI" } })).id;
  f.goods = (
    await prisma.mItem.create({
      data: { item_code: `test.${key("GOODS")}`, item_label: key("GOODS"), item_name: "Serum", item_type: "Barang", category_id: cat, base_uom_id: f.pcs, can_sell: true, track_stock: true, created_by: actor },
    })
  ).id;
  f.term = (await prisma.refPaymentTerm.create({ data: { term_code: `test.${key("T")}`, term_label: key("T"), term_name: "Net 30", due_days: 30, created_by: actor } })).id;
  f.customer = await makePartner({ categoryLabel: "Customer" });
  await prisma.mPartner.update({
    where: { id: f.customer },
    data: { taxpayer_type: "Badan", tax_id_type: "NPWP", tax_id: "0987654321098765", tax_name: "PT FIXTURE", is_pkp: true },
  });
  const village = await prisma.sysRegionVillage.findFirstOrThrow({ orderBy: { code: "asc" } });
  f.address = (await prisma.mPartnerAddress.create({ data: { partner_id: f.customer, village_id: village.id, street: "Kantor", created_by: actor } })).id;
  const co = await createCustomerOrder(
    { order_date: today, customer_id: f.customer, address_id: f.address, term_id: f.term, price_mode: "Exclude", is_taxable: false, po_no: "", po_date: "", salesperson: "", note: "" },
    [{ item_id: f.goods, uom_id: f.pcs, qty: 100, price: 10_000, discount_type: null, discount_value: null, withholding_tax_id: null, note: "" }],
    actor
  );
  assert.ok(co.ok, JSON.stringify(co));
  f.co = co.id;
  const sr = await prisma.salReturn.create({
    data: {
      return_no: key("SR"),
      return_date: day,
      status: "Closed",
      customer_order_id: f.co,
      customer_id: f.customer,
      address_id: f.address,
      reason: "damaged",
      created_by: actor,
      lines: {
        create: [
          { line_no: 1, delivery_note_id: 0, delivery_note_line_id: -1, item_id: f.goods, uom_id: f.pcs, base_qty: 30, received_qty: 30 },
          { line_no: 2, delivery_note_id: 0, delivery_note_line_id: -2, item_id: f.goods, uom_id: f.pcs, base_qty: 4, received_qty: 4 },
        ],
      },
    },
    include: { lines: { orderBy: { line_no: "asc" } } },
  });
  f.sr = sr.id;
  const rn = await prisma.logReceiptNote.create({
    data: {
      rn_no: key("RN"),
      rn_date: day,
      status: "Posted",
      purpose: "sales_return",
      source_doc_type_id: (await prisma.sysDocType.findFirstOrThrow({ where: { doc_table: "sal_return" } })).id,
      source_doc_id: sr.id,
      source_no: sr.return_no,
      partner_id: f.customer,
      created_by: actor,
    },
  });
  f.rn = rn.id;
  for (const [i, l] of sr.lines.entries()) {
    const made = await prisma.logReceiptNoteLine.create({
      data: { receipt_note_id: rn.id, line_no: i + 1, source_doc_line_id: l.id, item_id: f.goods, uom_id: f.pcs, uom_factor: 1, qty: l.base_qty, base_qty: l.base_qty, is_invoiced: i === 0 },
    });
    f[i === 0 ? "billed" : "unbilled"] = made.id;
  }
});

/** Prisma reads `undefined` as no filter at all, so a teardown after a failed setup must name a list. */
const made = (k: string) => ({ in: f[k] ? [f[k]] : [] });

after(async () => {
  await prisma.salReturnDecisionLine.deleteMany({ where: { decision_id: { in: ids } } });
  await prisma.salReturnDecision.deleteMany({ where: { id: { in: ids } } });
  await prisma.auditLog.deleteMany({ where: { entity_key: "sal_return_decision", row_id: { in: ids } } });
  await prisma.logReceiptNoteLine.deleteMany({ where: { receipt_note_id: made("rn") } });
  await prisma.logReceiptNote.deleteMany({ where: { id: made("rn") } });
  await prisma.salReturnLine.deleteMany({ where: { return_id: made("sr") } });
  await prisma.salReturn.deleteMany({ where: { id: made("sr") } });
  await prisma.salCustomerOrderLine.deleteMany({ where: { order_id: made("co") } });
  await prisma.salCustomerOrder.deleteMany({ where: { id: made("co") } });
  await prisma.auditLog.deleteMany({ where: { entity_key: "sal_customer_order", row_id: made("co") } });
  await prisma.mItem.deleteMany({ where: { id: made("goods") } });
  await prisma.refPaymentTerm.deleteMany({ where: { id: made("term") } });
  await cleanupFixtures();
  await prisma.refUom.deleteMany({ where: { id: made("pcs") } });
  await disconnect();
});

describe("what a Keputusan Retur must satisfy", () => {
  test("only goods billed before they came back are offered", async () => {
    const r = (await returnDecisionOptions(credited)).receipts.find((x) => x.id === f.rn)!;
    assert.deepEqual(r.lines.map((l) => [l.id, l.received, l.held]), [[f.billed, 30, 0]]);
    const no = await check([line("Refund", 1, f.unbilled)]);
    assert.ok(!no.ok && no.errors["lines.0.receipt_note_line_id"]);
  });

  test("an outcome each, once per item, a day not before the receipt, an address when goods leave", async () => {
    const none = await check([line("", 1)]);
    assert.ok(!none.ok && none.errors["lines.0.outcome"]);
    const twice = await check([line("Refund", 1), line("Refund", 2)]);
    assert.ok(!twice.ok && /sudah ada di baris lain/.test(twice.errors["lines.1.outcome"]));
    const early = await check([line("Refund", 1)], header({ decision_date: "2020-01-01" }));
    assert.ok(!early.ok && early.errors.decision_date);
    const nowhere = await check([line("SentBack", 1)], header({ address_id: null }));
    assert.ok(!nowhere.ok && nowhere.errors.address_id);
    const money = await check([line("Refund", 1)]);
    assert.ok(money.ok && money.c.data.address_id === null, "money back keeps no address");
    for (const q of [0, "", -1, 0.00001]) assert.ok(!(await check([line("Refund", q)])).ok, String(q));
    assert.ok(!(await check([])).ok);
  });

  test("the outcomes of one item share its balance: 15 / 10 / 5 fits, one more does not", async () => {
    assert.ok((await check([line("Refund", 15), line("Replacement", 10), line("SentBack", 5)])).ok);
    const over = await check([line("Refund", 15), line("Replacement", 10), line("SentBack", 6)]);
    assert.ok(!over.ok && /Melebihi sisa: 30/.test(over.errors["lines.2.qty"]));
  });

  test("what a Credit Note already took is no longer waiting", async () => {
    credits = new Map([[f.billed, { held: 12, posted: 10 }]]);
    const over = await check([line("Refund", 19)]);
    assert.ok(!over.ok && /Melebihi sisa: 18/.test(over.errors["lines.0.qty"]));
    const p = await returnPosition(f.sr, credited);
    assert.deepEqual([p.rows[0].waiting, p.rows[0].outcomes.Refund], [18, { decided: 12, done: 10 }], "money back without a decision");
    credits = new Map();
  });
});

describe("its life", () => {
  test("decided in parts, 15 then 10 / 5, posting nothing; a thirty-first is refused", async () => {
    const before = [await prisma.accJournal.count(), await prisma.logStockLedger.count()];
    const a = await create([line("Refund", 15)]);
    assert.ok(a.ok, JSON.stringify(a));
    assert.match(a.decisionNo, /^KRT\/\d{4}\/\d{2}\/\d{4,}$/);
    assert.equal(await held(), 15, "a Draft holds its quantity");
    const b = await create([line("Replacement", 10), line("SentBack", 5)]);
    assert.ok(b.ok, JSON.stringify(b));
    const more = await create([line("Refund", 1)]);
    assert.ok(!more.ok && /Melebihi sisa: 0/.test(more.errors["lines.0.qty"]));
    assert.ok(!(await returnDecisionOptions(credited)).receipts.some((r) => r.id === f.rn), "nothing left to offer");
    assert.ok((await updateReturnDecision(a.id, header({ note: "ubah" }), [line("Refund", 15)], actor, credited)).ok, "its own quantity never counts against itself");
    assert.equal((await returnPosition(f.sr, credited)).rows[0].waiting, 30, "a Draft decides nothing yet");

    for (const id of [a.id, b.id]) for (const s of ["submit", "approve"] as const) assert.deepEqual(await step(id, s), { ok: true });
    assert.ok(!(await updateReturnDecision(a.id, header(), [line("Refund", 1)], actor, credited)).ok, "submitted is locked");
    const p = await returnPosition(f.sr, credited);
    assert.deepEqual(
      [p.rows.length, p.rows[0].received, p.rows[0].unbilled, p.rows[0].waiting, ...Object.values(p.rows[0].outcomes).map((o) => o.decided)],
      [1, 34, 4, 0, 15, 10, 5]
    );
    assert.deepEqual([await prisma.accJournal.count(), await prisma.logStockLedger.count()], before);
  });

  test("Tutup gives back what was not carried out", async () => {
    const [, b] = ids;
    const why = await step(b, "close");
    assert.ok(!why.ok && why.errors.reason);
    // What step 17's Delivery Note will write.
    await prisma.salReturnDecisionLine.updateMany({ where: { decision_id: b, outcome: "Replacement" }, data: { settled_qty: 4 } });
    assert.deepEqual(await step(b, "close", "lot sudah terpakai"), { ok: true });
    assert.equal(await held(), 19);
    const p = await returnPosition(f.sr, credited);
    assert.deepEqual([p.rows[0].waiting, p.rows[0].outcomes.Replacement], [11, { decided: 4, done: 4 }]);
    const tile = returnDecisionTile((await returnDecisionOptions(credited)).receipts.filter((r) => r.id === f.rn), "x");
    assert.deepEqual([tile.value, tile.rows.length], [1, 1]);
  });

  test("Batalkan and Tolak give everything back; Ajukan checks the balance again", async () => {
    const c = await create([line("Refund", 11)]);
    assert.ok(c.ok);
    credits = new Map([[f.billed, { held: 1, posted: 0 }]]);
    const stale = await step(c.id, "submit");
    assert.ok(!stale.ok && /Belum bisa diajukan: Melebihi sisa: 10/.test(stale.errors._form));
    credits = new Map();
    assert.deepEqual(await step(c.id, "submit"), { ok: true });
    assert.deepEqual(await step(c.id, "reject", "belum terbukti"), { ok: true });
    assert.equal(await held(), 19);
    const d = await create([line("Refund", 11)]);
    assert.ok(d.ok);
    assert.deepEqual(await step(d.id, "cancel", "salah input"), { ok: true });
    assert.equal(await held(), 19);
    assert.equal((await getReturnDecision(d.id))!.statusReason, "salah input");
  });

  test("two decisions at once never take one balance", async () => {
    const both = await Promise.all([create([line("Refund", 8)]), create([line("SentBack", 8)])]);
    assert.equal(both.filter((r) => r.ok).length, 1, "11 were left");
  });

  test("the header offers what the status and the permissions allow", () => {
    const all = returnDecisionAbilities(["SUBMIT", "APPROVE", "CANCEL", "CLOSE"].map((c) => `SALES_RETURN_DECISION_${c}`));
    assert.deepEqual(availableReturnDecisionActions("Draft", all), ["cancel", "submit"]);
    assert.deepEqual(availableReturnDecisionActions("Submitted", all), ["reject", "approve"]);
    assert.deepEqual(availableReturnDecisionActions("Open", all), ["close"]);
    assert.deepEqual(availableReturnDecisionActions("Rejected", all), []);
  });

  test("db:reconcile catches a decision beyond what was received", async () => {
    const c = CHECKS.find((x) => /live Keputusan Retur/.test(x.name))!;
    const mine = (rows: unknown[]) => (rows as { receipt_line: number }[]).filter((r) => r.receipt_line === f.billed).length;
    assert.equal(mine(await prisma.$queryRawUnsafe<unknown[]>(c.sql)), 0);
    await prisma
      .$transaction(async (tx) => {
        await tx.salReturnDecisionLine.updateMany({ where: { decision_id: ids[0] }, data: { base_qty: 31 } });
        assert.equal(mine(await tx.$queryRawUnsafe<unknown[]>(c.sql)), 1);
        throw new Error("rollback");
      })
      .catch((e: Error) => assert.equal(e.message, "rollback"));
  });
});
