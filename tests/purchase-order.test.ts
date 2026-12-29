import test, { after, before, describe } from "node:test";
import { formatMoney } from "../src/lib/format";
import { printed } from "./print-check";
import assert from "node:assert/strict";

import {
  checkPurchaseOrder,
  createPurchaseOrder,
  getPurchaseOrder,
  orderLinesToReceive,
  receivedByRequestLines,
  requestLinesOnRunningOrders,
  purchaseOrderOptions,
  transitionPurchaseOrder,
  updatePurchaseOrder,
  type PurchaseOrderHeaderInput,
  type PurchaseOrderLineInput,
} from "../src/lib/erp/purchase-order";
import { checkItemBaseUom } from "../src/lib/erp/item";
import { createAdvancesFromPlans } from "../src/lib/erp/ap-advance";
import { ONE_PLAN, addDays, type AdvancePlanInput } from "../src/lib/erp/po-advance-plan";
import { todayDay } from "../src/lib/erp/fiscal";
import { createPurchaseRequest, getPurchaseRequest, transitionPurchaseRequest } from "../src/lib/erp/purchase-request";
import { sharePurchaseOrderLine } from "../src/lib/erp/purchase-order-workflow";
import { dueTag, requestTiles } from "../src/lib/erp/purchasing-overview";
import { FIXTURE_PREFIX, disconnect, partnerCategoryId, prisma, systemUserId } from "./helpers";

/**
 * The Purchase Order (P124, Purchasing-Concept.md B9–B16): one supplier, one
 * kind, lines only from Open requests, shared over them earliest need first,
 * the PO Customer's tax arithmetic, PPh doubled without an NPWP, approval,
 * and quantity given back to the requests on Tolak and Tutup.
 */

let actor = 0;
const f = {} as Record<string, number>;
const orders: number[] = [];
const requests: number[] = [];
const stamp = String(Date.now() % 100000);
const key = (s: string) => `${FIXTURE_PREFIX}${s}${stamp}`;

const header = (over: Partial<PurchaseOrderHeaderInput> = {}): PurchaseOrderHeaderInput => ({
  item_type: "Barang",
  order_date: "2026-10-06",
  supplier_id: f.pkp,
  term_id: f.term,
  delivery_date: "2026-10-15",
  warehouse_id: null,
  quotation_no: "",
  price_mode: "Exclude",
  is_taxable: true,
  note: "",
  ...over,
});
const line = (reqLines: number[], over: Partial<PurchaseOrderLineInput> = {}): PurchaseOrderLineInput => ({
  item_id: f.goods,
  uom_id: f.pcs,
  qty: 10,
  price: 1000,
  discount_type: null,
  discount_value: null,
  withholding_tax_id: null,
  note: "",
  request_line_ids: reqLines,
  ...over,
});

/** An Open request for the goods item: one line per (qty, needed date). */
async function openRequest(parts: [number, string][]) {
  const r = await createPurchaseRequest(
    { item_type: "Barang", request_date: "2026-10-01", needed_date: parts[0][1], requester: "", warehouse_id: null, note: "" },
    parts.map(([qty, d]) => ({ item_id: f.goods, qty, needed_date: d, note: "" })),
    actor
  );
  assert.ok(r.ok, JSON.stringify(r));
  requests.push(r.id);
  await transitionPurchaseRequest(r.id, "submit", actor);
  const lines = await prisma.purRequestLine.findMany({ where: { request_id: r.id }, orderBy: { line_no: "asc" } });
  return { id: r.id, lines: lines.map((l) => l.id) };
}

async function create(h = header(), lines: PurchaseOrderLineInput[]) {
  const r = await createPurchaseOrder(h, lines, actor);
  if (r.ok) orders.push(r.id);
  return r;
}

before(async () => {
  actor = await systemUserId();
  f.pcs = (await prisma.refUom.create({ data: { uom_code: `test.${key("PCS")}`, uom_label: key("PCS"), uom_name: "Pcs", created_by: actor } })).id;
  f.box = (await prisma.refUom.create({ data: { uom_code: `test.${key("BOX")}`, uom_label: key("BOX"), uom_name: "Box", created_by: actor } })).id;
  const cat = (await prisma.sysItemCategory.findUniqueOrThrow({ where: { category_label: "BHN-BAKU" } })).id;
  f.goods = (
    await prisma.mItem.create({
      data: { item_code: `test.${key("G")}`, item_label: key("G"), item_name: "Bahan", item_type: "Barang", category_id: cat, base_uom_id: f.pcs, can_buy: true, can_sell: false, created_by: actor },
    })
  ).id;
  await prisma.mItemUom.create({ data: { item_id: f.goods, uom_id: f.box, factor: 12, created_by: actor } });
  f.term = (await prisma.refPaymentTerm.create({ data: { term_code: `test.${key("T")}`, term_label: key("T"), term_name: "Net 30", due_days: 30, created_by: actor } })).id;
  f.whtBuy = (await prisma.refWithholdingTax.create({ data: { wht_code: `test.${key("WB")}`, wht_label: key("WB"), wht_name: "PPh 23 Beli", rate: 2, usage: "Purchase", created_by: actor } })).id;
  f.whtSell = (await prisma.refWithholdingTax.create({ data: { wht_code: `test.${key("WS")}`, wht_label: key("WS"), wht_name: "PPh 23 Jual", rate: 2, usage: "Sales", created_by: actor } })).id;
  const supplierCat = await partnerCategoryId("Supplier");
  const supplier = async (l: string, pkp: boolean, taxId: string | null) =>
    (
      await prisma.mPartner.create({
        data: { partner_code: `test.${key(l)}`, partner_label: key(l), partner_name: l, category_id: supplierCat, is_pkp: pkp, tax_id: taxId, tax_id_type: taxId ? "NPWP" : null, created_by: actor },
      })
    ).id;
  f.pkp = await supplier("PKP", true, "0123456789012345");
  f.nonPkp = await supplier("NONPKP", false, null);
});

after(async () => {
  const bills = (await prisma.finApAdvance.findMany({ where: { purchase_order_id: { in: orders } }, select: { id: true } })).map((b) => b.id);
  await prisma.auditLog.deleteMany({ where: { entity_key: "fin_ap_advance", row_id: { in: bills } } });
  await prisma.finApAdvance.deleteMany({ where: { id: { in: bills } } });
  await prisma.purOrderLineRequest.deleteMany({ where: { order_line: { order_id: { in: orders } } } });
  await prisma.purOrderLine.deleteMany({ where: { order_id: { in: orders } } });
  await prisma.purOrder.deleteMany({ where: { id: { in: orders } } });
  await prisma.auditLog.deleteMany({ where: { OR: [{ entity_key: "pur_order", row_id: { in: orders } }, { entity_key: "pur_request", row_id: { in: requests } }] } });
  await prisma.purRequestLine.deleteMany({ where: { request_id: { in: requests } } });
  await prisma.purRequest.deleteMany({ where: { id: { in: requests } } });
  await prisma.mPartner.deleteMany({ where: { id: { in: [f.pkp, f.nonPkp] } } });
  await prisma.refWithholdingTax.deleteMany({ where: { id: { in: [f.whtBuy, f.whtSell] } } });
  await prisma.refPaymentTerm.deleteMany({ where: { id: f.term } });
  await prisma.mItemUom.deleteMany({ where: { item_id: f.goods } });
  await prisma.mItem.deleteMany({ where: { id: f.goods } });
  await prisma.refUom.deleteMany({ where: { id: { in: [f.pcs, f.box] } } });
  await disconnect();
});

describe("sharing a line over its requests (B15)", () => {
  test("earliest need first; the rest beyond them belongs to no request", () => {
    const r = sharePurchaseOrderLine(130, [
      { id: 2, neededDate: "2026-11-01", left: 50 },
      { id: 1, neededDate: "2026-10-20", left: 60 },
    ]);
    assert.deepEqual([...r.shares], [[1, 60], [2, 50]]);
    assert.equal(r.excess, 20);
    const partial = sharePurchaseOrderLine(70, [
      { id: 1, neededDate: "2026-10-20", left: 60 },
      { id: 2, neededDate: "2026-11-01", left: 50 },
    ]);
    assert.deepEqual([...partial.shares], [[1, 60], [2, 10]]);
  });
});

describe("what a Purchase Order must satisfy", () => {
  test("the form offers Open request lines with something left", async () => {
    const pr = await openRequest([[100, "2026-10-20"]]);
    const o = await purchaseOrderOptions("Barang");
    const s = o.sources.find((x) => x.id === pr.lines[0]);
    assert.ok(s && s.qty === 100 && s.ordered === 0);
    assert.deepEqual(o.items.find((i) => i.id === f.goods)!.uoms.map((u) => u.factor), [1, 12], "base unit first, then conversions");
    assert.ok(!(await purchaseOrderOptions("Jasa")).sources.some((x) => x.id === pr.lines[0]));
  });

  test("a line comes from a request; a non-PKP supplier is not Kena PPN; a sales PPh is refused", async () => {
    const pr = await openRequest([[10, "2026-10-20"]]);
    const noReq = await checkPurchaseOrder(header(), [line([])]);
    assert.ok(!noReq.ok && /berasal dari Purchase Request/.test(noReq.errors["lines.0.item_id"]));
    const nonPkp = await checkPurchaseOrder(header({ supplier_id: f.nonPkp }), [line(pr.lines)]);
    assert.ok(!nonPkp.ok && /bukan PKP/.test(nonPkp.errors.is_taxable));
    const sell = await checkPurchaseOrder(header(), [line(pr.lines, { withholding_tax_id: f.whtSell })]);
    assert.ok(!sell.ok && /penjualan/.test(sell.errors["lines.0.withholding_tax_id"]));
    const twice = await checkPurchaseOrder(header(), [line(pr.lines), line(pr.lines)]);
    assert.ok(!twice.ok && /sudah dipakai/.test(twice.errors["lines.1.item_id"]));
  });

  test("another unit converts to base; PPh is doubled for a supplier without an NPWP (B12)", async () => {
    const pr = await openRequest([[24, "2026-10-20"]]);
    const box = await checkPurchaseOrder(header(), [line(pr.lines, { uom_id: f.box, qty: 2, price: 12000, withholding_tax_id: f.whtBuy })]);
    assert.ok(box.ok);
    assert.equal(box.lines[0].uom_factor, 12);
    assert.deepEqual([...box.lines[0].shares], [[pr.lines[0], 24]]);
    assert.equal(box.lines[0].withholding_rate, 2);
    const noNpwp = await checkPurchaseOrder(header({ supplier_id: f.nonPkp, is_taxable: false }), [line(pr.lines, { withholding_tax_id: f.whtBuy })]);
    assert.ok(noNpwp.ok);
    assert.equal(noNpwp.lines[0].withholding_rate, 4);
  });
});

describe("a Purchase Order in another unit (P320)", () => {
  test("9 BOX for 100 PCS: bought and priced per box, the request covered, the rest beyond it", async () => {
    const pr = await openRequest([[100, "2026-10-20"]]);
    const r = await create(header(), [line(pr.lines, { uom_id: f.box, qty: 9, price: 24_000 })]);
    assert.ok(r.ok, JSON.stringify(r));
    // The conversion is frozen at Ajukan; a later change of the Item's leaves the order alone.
    await prisma.mItemUom.updateMany({ where: { item_id: f.goods }, data: { factor: 13 } });
    assert.deepEqual(await transitionPurchaseOrder(r.id, "submit", actor), { ok: true });
    await prisma.mItemUom.updateMany({ where: { item_id: f.goods }, data: { factor: 12 } });
    const v = (await getPurchaseOrder(r.id))!;
    assert.deepEqual([v.lines[0].qty, v.lines[0].uomFactor, v.lines[0].baseQty, v.totals.dpp], [9, 13, 117, 216_000]);
    assert.deepEqual(v.lines[0].shares.map((s) => s.baseQty), [100]);
    assert.equal((await getPurchaseRequest(pr.id))!.status, "Closed");
  });

  test("a unit that is not the item's, or a quantity left empty, is refused", async () => {
    const pr = await openRequest([[100, "2026-10-20"]]);
    const other = await prisma.refUom.findFirstOrThrow({ where: { id: { notIn: [f.pcs, f.box] } } });
    const unit = await checkPurchaseOrder(header(), [line(pr.lines, { uom_id: other.id })]);
    assert.ok(!unit.ok && /bukan satuan barang/.test(unit.errors["lines.0.uom_id"]));
    const empty = await checkPurchaseOrder(header(), [line(pr.lines, { uom_id: f.box, qty: 0, price: 0 })]);
    assert.ok(!empty.ok && /Qty harus/.test(empty.errors["lines.0.amount"]));
  });

  test("an item's base unit is fixed once it is used", async () => {
    const used = await checkItemBaseUom({ base_uom_id: f.box }, f.goods);
    assert.match(used.base_uom_id, /tidak dapat diubah/);
    assert.deepEqual(await checkItemBaseUom({ base_uom_id: f.pcs }, f.goods), {});
    const fresh = await prisma.mItem.create({
      data: { item_code: `test.${key("N")}`, item_label: key("N"), item_name: "Baru", item_type: "Barang", category_id: (await prisma.mItem.findUniqueOrThrow({ where: { id: f.goods } })).category_id, base_uom_id: f.pcs, created_by: actor },
    });
    assert.deepEqual(await checkItemBaseUom({ base_uom_id: f.box }, fresh.id), {});
    await prisma.mItem.delete({ where: { id: fresh.id } });
  });
});

describe("the lifecycle (B16)", () => {
  test("numbered PO/… or PO-NP/…; Ajukan writes the shares onto the requests, earliest first", async () => {
    const pr = await openRequest([
      [60, "2026-10-20"],
      [50, "2026-11-01"],
    ]);
    const np = await create(header({ is_taxable: false }), [line(pr.lines, { qty: 1 })]);
    assert.ok(np.ok && /^PO-NP\/2026\/10\/\d{4}$/.test(np.orderNo));
    await transitionPurchaseOrder(np.id, "cancel", actor, "uji");

    const r = await create(header(), [line(pr.lines, { qty: 130 })]);
    assert.ok(r.ok, JSON.stringify(r));
    assert.match(r.orderNo, /^PO\/2026\/10\/\d{4}$/);
    assert.equal((await getPurchaseRequest(pr.id))!.lines[0].ordered, 0, "a Draft reserves nothing");
    assert.deepEqual(await transitionPurchaseOrder(r.id, "submit", actor), { ok: true });
    const req = (await getPurchaseRequest(pr.id))!;
    assert.deepEqual(req.lines.map((l) => l.ordered), [60, 50]);
    assert.equal(req.status, "Closed", "a request fully ordered closes itself");
    const view = (await getPurchaseOrder(r.id))!;
    assert.deepEqual(view.lines[0].shares.map((s) => s.baseQty), [60, 50]);
    assert.ok(!(await updatePurchaseOrder(r.id, header(), [line(pr.lines)], actor)).ok, "a submitted order is locked");

    // Tolak gives everything back and opens the request again.
    assert.deepEqual(await transitionPurchaseOrder(r.id, "reject", actor), { ok: false, errors: { reason: "Alasan wajib diisi." } });
    assert.deepEqual(await transitionPurchaseOrder(r.id, "reject", actor, "harga terlalu tinggi"), { ok: true });
    const back = (await getPurchaseRequest(pr.id))!;
    assert.deepEqual(back.lines.map((l) => l.ordered), [0, 0]);
    assert.equal(back.status, "Open");
  });

  test("Setujui makes it Open; Tutup gives back what was never received", async () => {
    const pr = await openRequest([[40, "2026-10-20"]]);
    const r = await create(header(), [line(pr.lines, { qty: 30 })]);
    assert.ok(r.ok);
    await transitionPurchaseOrder(r.id, "submit", actor);
    assert.deepEqual(await transitionPurchaseOrder(r.id, "approve", actor), { ok: true });
    assert.equal((await getPurchaseOrder(r.id))!.status, "Open");
    assert.equal((await getPurchaseRequest(pr.id))!.lines[0].ordered, 30);
    // Cetak (P429): the order with its price, the request it came from without one.
    const po = await printed("purchase-order", r.id);
    const stored = (await getPurchaseOrder(r.id))!;
    assert.deepEqual([po.lines[0].qty, po.lines[0].line_amount, po.values.total_amount], ["30", formatMoney(stored.lines[0].amount), formatMoney(stored.totals.total)]);
    assert.equal((await printed("purchase-request", pr.id)).lines[0].qty, "40");
    assert.deepEqual(await transitionPurchaseOrder(r.id, "close", actor, "supplier tidak sanggup"), { ok: true });
    assert.equal((await getPurchaseRequest(pr.id))!.lines[0].ordered, 0);
  });

  test("a request closed by hand refuses a Draft that still names it", async () => {
    const pr = await openRequest([[5, "2026-10-20"]]);
    const r = await create(header(), [line(pr.lines, { qty: 5 })]);
    assert.ok(r.ok);
    await transitionPurchaseRequest(pr.id, "close", actor, "tidak jadi");
    const s = await transitionPurchaseOrder(r.id, "submit", actor);
    assert.ok(!s.ok && /sudah tidak Open/.test(s.errors._form));
  });
});

describe("the work tiles above the registers (Purchasing-Overview-Plan.md)", () => {
  test("a PO line's received quantity is shared over its requests earliest need first", async () => {
    const pr = await openRequest([
      [60, "2026-10-20"],
      [50, "2026-11-01"],
    ]);
    const r = await create(header(), [line(pr.lines, { qty: 130 })]);
    assert.ok(r.ok);
    await transitionPurchaseOrder(r.id, "submit", actor);
    await transitionPurchaseOrder(r.id, "approve", actor);
    // Stands in for a posted Receipt Note of 70: only the order's received figure is read.
    await prisma.purOrderLine.updateMany({ where: { order_id: r.id }, data: { received_qty: 70, received_base_qty: 70 } });
    const received = await receivedByRequestLines(pr.lines);
    assert.deepEqual([received.get(pr.lines[0]), received.get(pr.lines[1])], [60, 10]);
    assert.ok((await requestLinesOnRunningOrders("Barang")).includes(pr.lines[1]));
    const waiting = (await orderLinesToReceive("Barang")).find((l) => l.orderId === r.id);
    assert.deepEqual([waiting?.qty, waiting?.received], [130, 70]);
  });

  test("a date's tag: late, today, within seven days, or none", () => {
    assert.deepEqual(dueTag("2026-12-01", "2026-12-04"), { text: "Terlambat 3 hari", tone: "t-bad" });
    assert.deepEqual(dueTag("2026-12-04", "2026-12-04"), { text: "Hari ini", tone: "t-warn" });
    assert.deepEqual(dueTag("2026-12-11", "2026-12-04"), { text: "H-7", tone: "t-warn" });
    assert.equal(dueTag("2026-12-12", "2026-12-04"), undefined);
  });

  test("the request tiles count what is left to order and to receive (P414)", () => {
    const base = { requestOpen: true, itemLabel: "X", itemName: "X", uomLabel: "PCS", qty: 10 };
    const tiles = requestTiles(
      "goods",
      [
        { ...base, lineId: 1, requestId: 1, requestNo: "PR/1", neededDate: "2026-12-02", ordered: 0, received: 0 },
        { ...base, lineId: 2, requestId: 2, requestNo: "PR/2", neededDate: "2026-12-30", ordered: 10, received: 4 },
      ],
      "2026-12-04"
    );
    assert.deepEqual(
      tiles.map((t) => [t.key, t.value, t.rows.length]),
      [
        ["to-order", 1, 1],
        ["to-receive", 1, 1],
      ]
    );
    // A date is a tag on its row, never a tile of its own: the late line says so, the one weeks away does not.
    assert.ok(tiles[0].rows[0].cells[2].tag);
    assert.equal(tiles[1].rows[0].cells[2].tag, undefined);
  });
});

describe("the advance plan (P388)", () => {
  const plan = (over: Partial<AdvancePlanInput> = {}): AdvancePlanInput => ({
    amount_type: "Percent",
    amount_value: 30,
    planned_date: "2026-10-06",
    due_days: 7,
    description: "Uang muka 30%",
    note: "",
    ...over,
  });
  const approve = (id: number) => transitionPurchaseOrder(id, "approve", actor, undefined, undefined, (tx, orderId) => createAdvancesFromPlans(tx, orderId, actor));

  async function planned(plans: AdvancePlanInput[]) {
    const req = await openRequest([[10, "2026-10-20"]]);
    const r = await createPurchaseOrder(header(), [line(req.lines)], actor, plans);
    if (r.ok) orders.push(r.id);
    return r;
  }

  test("the tab plans one advance, never more than the order is worth", async () => {
    const two = await planned([plan(), plan({ amount_value: 10 })]);
    assert.equal(two.ok, false);
    assert.equal(!two.ok ? two.errors.advance_plans : "", ONE_PLAN);
    const over = await planned([plan({ amount_type: "Amount", amount_value: 10_001 })]);
    assert.equal(over.ok, false);
    assert.match(!over.ok ? over.errors.advance_plans : "", /Uang muka ke-1: Melebihi sisa nilai Purchase Order/);
  });

  test("Setujui issues the planned advance at once (P395) and the row names it", async () => {
    const r = await planned([plan()]);
    assert.ok(r.ok, JSON.stringify(r));
    // Saving without the plan keeps it.
    const kept = await getPurchaseOrder(r.id);
    assert.ok(kept);
    assert.deepEqual(await updatePurchaseOrder(r.id, kept.header, kept.lines, actor), { ok: true, id: r.id, orderNo: r.orderNo });
    assert.equal((await getPurchaseOrder(r.id))!.advancePlans.length, 1);
    assert.equal(await prisma.finApAdvance.count({ where: { purchase_order_id: r.id } }), 0);

    assert.deepEqual(await transitionPurchaseOrder(r.id, "submit", actor), { ok: true });
    assert.deepEqual(await approve(r.id), { ok: true });
    const bills = await prisma.finApAdvance.findMany({ where: { purchase_order_id: r.id }, orderBy: { id: "asc" } });
    assert.equal(bills.length, 1);
    const today = todayDay();
    const first = "2026-10-06" < today ? today : "2026-10-06";
    assert.deepEqual(
      bills.map((b) => [b.status, b.advance_date.toISOString().slice(0, 10), b.due_date.toISOString().slice(0, 10), b.dpp_amount.toNumber(), b.ppn_amount.toNumber(), b.total_amount.toNumber()]),
      [["Issued", first, addDays(first, 7), 3000, 330, 3330]]
    );
    assert.deepEqual((await getPurchaseOrder(r.id))!.advancePlans.map((p) => p.advanceId), bills.map((b) => b.id));
  });

  test("a bill that cannot be made refuses Setujui and leaves the order Diajukan", async () => {
    const r = await planned([plan()]);
    assert.ok(r.ok);
    await transitionPurchaseOrder(r.id, "submit", actor);
    await prisma.mPartner.update({ where: { id: f.pkp }, data: { status: "Inactive" } });
    try {
      const a = await approve(r.id);
      assert.equal(a.ok, false);
      assert.match(!a.ok ? a.errors._form : "", /Uang muka ke-1 belum bisa dibuat/);
    } finally {
      await prisma.mPartner.update({ where: { id: f.pkp }, data: { status: "Active" } });
    }
    assert.equal((await prisma.purOrder.findUniqueOrThrow({ where: { id: r.id } })).status, "Submitted");
    assert.equal(await prisma.finApAdvance.count({ where: { purchase_order_id: r.id } }), 0);
  });

  test("Tolak makes nothing", async () => {
    const r = await planned([plan()]);
    assert.ok(r.ok);
    await transitionPurchaseOrder(r.id, "submit", actor);
    assert.deepEqual(await transitionPurchaseOrder(r.id, "reject", actor, "uji"), { ok: true });
    assert.equal(await prisma.finApAdvance.count({ where: { purchase_order_id: r.id } }), 0);
  });
});
