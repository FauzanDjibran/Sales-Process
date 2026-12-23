import test, { after, before, describe } from "node:test";
import assert from "node:assert/strict";

import { createCustomerOrder, transitionCustomerOrder } from "../src/lib/erp/customer-order";
import { createSalesOrder, liveSalesOrderRefusal, transitionSalesOrder } from "../src/lib/erp/sales-order";
import { createDeliveryOrder, liveDeliveryOrderRefusal, salesOrderDeliveries, transitionDeliveryOrder } from "../src/lib/erp/delivery-order";
import {
  checkDeliveryNote,
  createDeliveryNote,
  deliveryNoteOptions,
  deliveryNotePreview,
  deliveryOrderNotes,
  getDeliveryNote,
  liveDeliveryNoteRefusal,
  transitionDeliveryNote,
  updateDeliveryNote,
  type DeliveryNoteHeaderInput,
  type DeliveryNoteLineInput,
} from "../src/lib/erp/delivery-note";
import { availableDeliveryNoteActions, deliveryNoteAbilities } from "../src/lib/erp/delivery-note-workflow";
import { injectStock } from "../src/lib/erp/inventory";
import {
  FIXTURE_PREFIX,
  cleanupFiscalYear,
  cleanupFixtures,
  disconnect,
  makeAccount,
  makePartner,
  openFiscalYear,
  prisma,
  cleanupStock,
  stockIn,
  systemUserId,
} from "./helpers";

/**
 * The Delivery Note (C28, U11–U14): the document the goods leave on, made from
 * one issued Delivery Order. What may be saved; that the notes on a Delivery
 * Order line never take more than the line; that Posting issues the goods
 * through the stock books (P120) and writes Dr Barang Terkirim Belum Ditagih / Cr Persediaan at the
 * moving average (P114), cost of goods only, refusing short stock; that it records what left on the Delivery
 * Order and Sales Order, which close themselves once fully delivered; and that
 * closing either by hand releases only what never left. And the stock picking
 * (U15): a Barang with Kelola Stok leaves lot by lot, each pick its own stock
 * movement, and posts only when picked in full.
 */

const today = new Date().toISOString().slice(0, 10);
let actor = 0;
const f = {} as Record<string, number>;
const ids = { co: [] as number[], so: [] as number[], do: [] as number[], dn: [] as number[] };
const cleanups: (() => Promise<unknown>)[] = [];
const day = (iso: string) => new Date(`${iso}T00:00:00Z`);
const savedSettings = new Map<string, string | null>();
const stamp = String(Date.now() % 100000);
const key = (s: string) => `${FIXTURE_PREFIX}${s}${stamp}`;

async function setMapping(k: string, v: string | null) {
  if (!savedSettings.has(k)) {
    savedSettings.set(k, (await prisma.sysSetting.findUnique({ where: { setting_key: k } }))?.setting_value ?? null);
  }
  await prisma.sysSetting.upsert({ where: { setting_key: k }, update: { setting_value: v }, create: { setting_key: k, setting_value: v, updated_by: actor } });
}

async function fixtureCustomer() {
  const id = await makePartner({ categoryLabel: "Customer" });
  const village = await prisma.sysRegionVillage.findFirstOrThrow({ orderBy: { code: "asc" } });
  await prisma.mPartner.update({
    where: { id },
    data: { taxpayer_type: "Badan", tax_id_type: "NPWP", tax_id: "0987654321098765", tax_name: "PT FIXTURE", is_pkp: true },
  });
  await prisma.mPartnerAddress.create({ data: { partner_id: id, village_id: village.id, street: "Kantor", created_by: actor } });
  return id;
}

/**
 * An Open PO Customer — 100 PCS of GOODS and 50 PCS of OTHER, each in its
 * base unit, as sales sells (P108) — one Open Sales Order for all of it, and one issued Delivery Order
 * for all of that. Returns the Delivery Order and its line ids.
 */
async function issuedDeliveryOrder(
  items: [item: number, uom: number, qty: number][] = [
    [f.goods, f.pcs, 100],
    [f.other, f.pcs, 50],
  ],
  warehouseId = f.warehouse
) {
  const address = (await prisma.mPartnerAddress.findFirstOrThrow({ where: { partner_id: f.customer } })).id;
  const line = (item: number, uom: number, qty: number) => ({
    item_id: item,
    uom_id: uom,
    qty,
    price: 1_000,
    discount_type: null,
    discount_value: null,
    withholding_tax_id: null,
    note: "",
  });
  const co = await createCustomerOrder(
    {
      order_date: today,
      customer_id: f.customer,
      address_id: address,
      term_id: f.term,
      price_mode: "Exclude",
      is_taxable: false,
      po_no: "",
      po_date: "",
      salesperson: "",
      note: "",
    },
    items.map(([item, uom, qty]) => line(item, uom, qty)),
    actor
  );
  assert.ok(co.ok, JSON.stringify(co));
  ids.co.push(co.id);
  await transitionCustomerOrder(co.id, "submit", actor);
  await transitionCustomerOrder(co.id, "approve", actor);
  const coLines = await prisma.salCustomerOrderLine.findMany({ where: { order_id: co.id }, orderBy: { line_no: "asc" } });

  const so = await createSalesOrder(
    { customer_order_id: co.id, order_date: today, delivery_date: today, address_id: address, note: "" },
    coLines.map((l) => ({ customer_order_line_id: l.id, qty: l.qty.toNumber(), note: "" })),
    actor
  );
  assert.ok(so.ok, JSON.stringify(so));
  ids.so.push(so.id);
  for (const a of ["submit", "approve", "confirm"] as const) await transitionSalesOrder(so.id, a, actor);
  const soLines = await prisma.salOrderLine.findMany({ where: { order_id: so.id }, orderBy: { line_no: "asc" } });

  const dOrder = await createDeliveryOrder(
    { customer_order_id: co.id, do_date: today, delivery_date: today, warehouse_id: warehouseId, address_id: address, note: "" },
    soLines.map((l) => ({ sales_order_line_id: l.id, qty: l.qty.toNumber(), note: "" })),
    actor
  );
  assert.ok(dOrder.ok, JSON.stringify(dOrder));
  ids.do.push(dOrder.id);
  assert.deepEqual(await transitionDeliveryOrder(dOrder.id, "issue", actor), { ok: true });
  const doLines = await prisma.salDeliveryOrderLine.findMany({ where: { delivery_order_id: dOrder.id }, orderBy: { line_no: "asc" } });
  return { coId: co.id, soId: so.id, doId: dOrder.id, goods: doLines[0].id, other: doLines[1]?.id ?? 0 };
}

let order = {} as Awaited<ReturnType<typeof issuedDeliveryOrder>>;

const header = (over: Partial<DeliveryNoteHeaderInput> = {}): DeliveryNoteHeaderInput => ({
  source_doc_id: order.doId,
  dn_date: today,
  vehicle_no: "B 1234 XYZ",
  driver_name: "Slamet",
  note: "",
  ...over,
});
/** A line of the first order, picked whole from its item's lot: GOODS from G1, OTHER from O1. */
const line = (qty: number | string, lineId = order.goods): DeliveryNoteLineInput => ({
  source_doc_line_id: lineId,
  qty,
  note: "",
  picks: Number(qty) > 0 ? [{ tracking_id: lineId === order.other ? f.lotO1 : f.lotG1, base_qty: qty }] : [],
});

async function create(h = header(), lines = [line(40)]) {
  const r = await createDeliveryNote(h, lines, actor);
  if (r.ok) ids.dn.push(r.id);
  return r;
}

before(async () => {
  actor = await systemUserId();
  await openFiscalYear();
  f.pcs = (await prisma.refUom.create({ data: { uom_code: `test.${key("PCS")}`, uom_label: key("PCS"), uom_name: "Pcs", created_by: actor } })).id;
  f.box = (await prisma.refUom.create({ data: { uom_code: `test.${key("BOX")}`, uom_label: key("BOX"), uom_name: "Box", created_by: actor } })).id;
  const cat = (await prisma.sysItemCategory.findUniqueOrThrow({ where: { category_label: "BRG-JADI" } })).id;
  const item = async (l: string) =>
    (
      await prisma.mItem.create({
        data: { item_code: `test.${key(l)}`, item_label: key(l), item_name: l, item_type: "Barang", category_id: cat, base_uom_id: f.pcs, can_sell: true, created_by: actor },
      })
    ).id;
  f.goods = await item("GOODS");
  f.other = await item("OTHER");
  f.lotted = await item("LOTTED");
  f.plain = await item("PLAIN");
  // Every sold Barang is kept in stock (P120); PLAIN is the one that is not.
  await prisma.mItem.updateMany({ where: { id: { in: [f.goods, f.other] } }, data: { track_stock: true } });
  await prisma.mItem.update({ where: { id: f.lotted }, data: { track_stock: true, has_expiry: true } });
  await prisma.mItemUom.create({ data: { item_id: f.goods, uom_id: f.box, factor: 12, created_by: actor } });
  f.term = (await prisma.refPaymentTerm.create({ data: { term_code: `test.${key("T")}`, term_label: key("T"), term_name: "Net 30", due_days: 30, created_by: actor } })).id;
  f.warehouse = (await prisma.refWarehouse.create({ data: { warehouse_code: `test.${key("WH")}`, warehouse_label: key("WH"), warehouse_name: "Gudang Uji", created_by: actor } })).id;
  f.customer = await fixtureCustomer();
  f.warehouse2 = (await prisma.refWarehouse.create({ data: { warehouse_code: `test.${key("WH2")}`, warehouse_label: key("WH2"), warehouse_name: "Gudang Lain", created_by: actor } })).id;
  // A warehouse with Gunakan Lokasi, its stock picked by lot and location.
  f.located = (
    await prisma.refWarehouse.create({
      data: { warehouse_code: `test.${key("WHL")}`, warehouse_label: key("WHL"), warehouse_name: "Gudang Berlokasi", created_by: actor },
    })
  ).id;
  const location = async (label: string) =>
    (await prisma.refWarehouseLocation.create({
      data: { warehouse_id: f.located, location_code: `test.${key(label)}`, location_label: label, location_name: `Rak ${label}`, created_by: actor },
    })).id;
  f.a01 = await location("A-01");
  f.a02 = await location("A-02");
  // GOODS starts with only 10 in its lot, so the first posting finds it short.
  f.lotG1 = await stockIn(f.goods, f.warehouse, key("G1"), 10, 300_000);
  f.lotO1 = await stockIn(f.other, f.warehouse, key("O1"), 1_000, 1_000_000);

  const sub = async (label: string) =>
    (await prisma.accAccountSubcategory.findFirstOrThrow({ where: { subcategory_label: { startsWith: label } }, orderBy: { id: "asc" } })).subcategory_label;
  f.cogsAcc = await makeAccount({ subcategoryLabel: await sub("5") });
  f.invAcc = await makeAccount({ subcategoryLabel: await sub("1") });
  await setMapping("cogs_account", String(f.cogsAcc));
  await setMapping("inventory_account", String(f.invAcc));
  f.sentAcc = await makeAccount({ subcategoryLabel: await sub("1"), partnerCategoryLabel: "Customer" });
  await setMapping("goods_delivered_account", String(f.sentAcc));
  // The items' category may carry its own accounts (db:seed-accounts fills
  // them); cleared here so the postings below fall back to Account Mapping.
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

  order = await issuedDeliveryOrder();

  cleanups.push(
    () => cleanupStock([f.goods, f.other, f.lotted, f.plain]),
    () => prisma.mItemUom.deleteMany({ where: { item_id: f.goods } }),
    () => prisma.mItem.deleteMany({ where: { id: { in: [f.goods, f.other, f.lotted, f.plain] } } }),
    () => prisma.refUom.deleteMany({ where: { id: { in: [f.pcs, f.box] } } }),
    () => prisma.refPaymentTerm.deleteMany({ where: { id: f.term } }),
    () => prisma.refWarehouseLocation.deleteMany({ where: { warehouse_id: f.located } }),
    () => prisma.refWarehouse.deleteMany({ where: { id: { in: [f.warehouse, f.warehouse2, f.located] } } })
  );
});

after(async () => {
  await prisma.logDeliveryNoteTracking.deleteMany({ where: { line: { delivery_note_id: { in: ids.dn } } } });
  await prisma.logDeliveryNoteLine.deleteMany({ where: { delivery_note_id: { in: ids.dn } } });
  await prisma.logDeliveryNote.deleteMany({ where: { id: { in: ids.dn } } });
  await prisma.salDeliveryOrderLine.deleteMany({ where: { delivery_order_id: { in: ids.do } } });
  await prisma.salDeliveryOrder.deleteMany({ where: { id: { in: ids.do } } });
  await prisma.salOrderLine.deleteMany({ where: { order_id: { in: ids.so } } });
  await prisma.salOrder.deleteMany({ where: { id: { in: ids.so } } });
  await prisma.salCustomerOrderLine.deleteMany({ where: { order_id: { in: ids.co } } });
  await prisma.salCustomerOrder.deleteMany({ where: { id: { in: ids.co } } });
  for (const [k, list] of Object.entries({ log_delivery_note: ids.dn, sal_delivery_order: ids.do, sal_order: ids.so, sal_customer_order: ids.co })) {
    await prisma.auditLog.deleteMany({ where: { entity_key: k, row_id: { in: list } } });
  }
  for (const [k, v] of savedSettings) await prisma.sysSetting.update({ where: { setting_key: k }, data: { setting_value: v } });
  await cleanupFixtures();
  for (const c of cleanups) await c();
  await cleanupFiscalYear();
  await disconnect();
});

// ----------------------------------------------------------------- options

describe("what the form offers", () => {
  test("issued Delivery Orders with something left, with their lines", async () => {
    const o = await deliveryNoteOptions();
    const mine = o.orders.find((x) => x.id === order.doId)!;
    assert.ok(mine, "the issued order is offered");
    assert.deepEqual(
      mine.lines.map((l) => [l.qty, l.uomFactor, l.held]),
      [
        [100, 1, 0],
        [50, 1, 0],
      ]
    );
  });
});

// -------------------------------------------------------------- validation

describe("what a Delivery Note must satisfy", () => {
  test("an issued Delivery Order, a date not before it, and its own lines within what is left", async () => {
    const early = await checkDeliveryNote(prisma, header({ dn_date: "2020-01-01" }), [line(1)], null);
    assert.ok(!early.ok && /sebelum tanggal Delivery Order/.test(early.errors.dn_date));
    const twice = await checkDeliveryNote(prisma, header(), [line(1), line(2)], null);
    assert.ok(!twice.ok && /lebih dari sekali/.test(twice.errors["lines.1.source_doc_line_id"]));
    const blank = await checkDeliveryNote(prisma, header(), [line("")], null);
    assert.ok(!blank.ok && blank.errors["lines.0.qty"], "a blank quantity is refused on its row");
    const tooMuch = await checkDeliveryNote(prisma, header(), [line(100.0001)], null);
    assert.ok(!tooMuch.ok && /Melebihi sisa Delivery Order/.test(tooMuch.errors["lines.0.qty"]));
    const none = await checkDeliveryNote(prisma, header(), [], null);
    assert.ok(!none.ok && none.errors._lines);
    assert.ok((await checkDeliveryNote(prisma, header(), [line(100), line(50, order.other)], null)).ok, "exactly what is left");
  });
});

// ------------------------------------------------------------ the quantity

describe("Delivery Notes split a Delivery Order", () => {
  test("a Draft reserves its quantity, numbered SJ-NP/YYYY/MM/NNNN for an order without PPN (P109), and writes no journal", async () => {
    const journals = await prisma.accJournal.count();
    const r = await create(header(), [line(40)]);
    assert.ok(r.ok, JSON.stringify(r));
    assert.match(r.dnNo, /^SJ-NP\/\d{4}\/\d{2}\/\d{4}$/);
    assert.equal(await prisma.accJournal.count(), journals);
    const over = await create(header(), [line(61)]);
    assert.ok(!over.ok && /Melebihi sisa Delivery Order \(60/.test(over.errors["lines.0.qty"]), "the Draft holds 40 of 100");
    const kept = await updateDeliveryNote(r.id, header({ vehicle_no: "B 9 UJI" }), [line(40)], actor);
    assert.ok(kept.ok, "editing a Draft does not count against itself");
  });

  test("a cancelled Draft gives its quantity back", async () => {
    const r = await create(header(), [line(10)]);
    assert.ok(r.ok);
    assert.deepEqual(await transitionDeliveryNote(r.id, "cancel", actor), { ok: false, errors: { reason: "Alasan wajib diisi." } });
    assert.deepEqual(await transitionDeliveryNote(r.id, "cancel", actor, "salah input"), { ok: true });
    assert.deepEqual((await deliveryOrderNotes(order.doId)).lines.map((l) => l.held), [40, 0]);
  });
});

// ----------------------------------------------------------------- posting

describe("Posting issues the goods; HPP waits for the Invoice (P413)", () => {
  test("refused while the lot holds less than it takes, naming the lot and both figures", async () => {
    const [first] = ids.dn;
    const preview = await deliveryNotePreview(first, actor);
    assert.ok(!preview.ok && /tidak cukup: tersedia 10, diminta 40/.test(preview.errors._form), "the dialog refuses in Posting's own words");
    const refused = await transitionDeliveryNote(first, "post", actor);
    assert.ok(!refused.ok && /tidak cukup/.test(refused.errors._form));
    assert.equal((await getDeliveryNote(first))!.status, "Draft", "nothing was written");
  });

  test("refused while Account Mapping lacks Barang Terkirim Belum Ditagih or Persediaan", async () => {
    // The rest of the lot arrives: 1.000 PCS worth 30.000.000 in all, 30.000 each.
    await stockIn(f.goods, f.warehouse, key("G1"), 990, 29_700_000);
    await setMapping("goods_delivered_account", null);
    const refused = await transitionDeliveryNote(ids.dn[0], "post", actor);
    await setMapping("goods_delivered_account", String(f.sentAcc));
    assert.ok(!refused.ok && /Account Mapping/.test(refused.errors._form));
  });

  test("40 PCS at an average of 30.000: Dr Barang Terkirim Belum Ditagih 1.200.000 / Cr Persediaan 1.200.000, dated Tanggal Kirim", async () => {
    const [first] = ids.dn;
    const movesBefore = await prisma.logStockLedger.count();
    const preview = await deliveryNotePreview(first, actor);
    assert.ok(preview.ok, !preview.ok ? JSON.stringify(preview.errors) : "");
    assert.deepEqual(preview.lines.map((l) => [l.debit, l.credit]), [[1_200_000, 0], [0, 1_200_000]]);
    assert.equal(await prisma.logStockLedger.count(), movesBefore, "a dry run issues no stock");
    assert.equal((await getDeliveryNote(first))!.status, "Draft", "and leaves the note a Draft");
    const arCount = await prisma.finArItem.count();
    const r = await transitionDeliveryNote(first, "post", actor);
    assert.ok(r.ok, JSON.stringify(r));
    const note = (await getDeliveryNote(first))!;
    assert.equal(note.status, "Posted");
    assert.deepEqual(note.lines.map((l) => [l.qty, l.baseQty, (l.baseQty ? Math.round((l.cost / l.baseQty) * 1e6) / 1e6 : 0), l.cost]), [[40, 40, 30_000, 1_200_000]]);
    assert.equal(note.cost, 1_200_000);
    const journalLines = await prisma.accJournalLine.findMany({ where: { journal_id: note.journalId! }, orderBy: { sequence_no: "asc" } });
    assert.deepEqual(
      journalLines.map((l) => [l.account_id, l.partner_id !== null, l.debit_amount.toNumber(), l.kredit_amount.toNumber()]),
      [
        [f.sentAcc, true, 1_200_000, 0],
        [f.invAcc, false, 0, 1_200_000],
      ]
    );
    assert.deepEqual(
      preview.lines.map((l) => [l.debit, l.credit, l.description]),
      journalLines.map((l) => [l.debit_amount.toNumber(), l.kredit_amount.toNumber(), l.description]),
      "the dialog showed the journal Posting wrote"
    );
    const journal = await prisma.accJournal.findUniqueOrThrow({ where: { id: note.journalId! } });
    assert.equal(journal.posting_date?.toISOString().slice(0, 10), today);
    assert.equal(await prisma.finArItem.count(), arCount, "no Piutang: the Invoice recognises it");
    const moves = await prisma.logStockLedger.findMany({ where: { source_doc_id: first, item_id: f.goods, source_doc_type: { doc_table: "log_delivery_note" } } });
    assert.deepEqual(
      moves.map((m) => [m.warehouse_id, m.tracking_id, m.qty_change.toNumber(), m.qty_balance.toNumber(), m.value_change.toNumber()]),
      [[f.warehouse, f.lotG1, -40, 960, -1_200_000]]
    );
    const pool = await prisma.logStockValuationBalance.findUniqueOrThrow({ where: { item_id: f.goods } });
    assert.deepEqual([pool.qty_balance.toNumber(), pool.value_balance.toNumber()], [960, 28_800_000]);
  });

  test("a posted note is final, and keeps its cost when the average moves", async () => {
    const [first] = ids.dn;
    assert.ok(!(await updateDeliveryNote(first, header(), [line(1)], actor)).ok);
    assert.ok(!(await transitionDeliveryNote(first, "cancel", actor, "x")).ok);
    // 100 more at 42.000 lift the average to 33.000.000 ÷ 1.060.
    await stockIn(f.goods, f.warehouse, key("G2"), 100, 4_200_000);
    assert.equal((await getDeliveryNote(first))!.lines[0].cost / 40, 30_000);
  });

  test("posting records what left on the Delivery Order and the Sales Order", async () => {
    const doLines = await prisma.salDeliveryOrderLine.findMany({ where: { delivery_order_id: order.doId }, orderBy: { line_no: "asc" } });
    assert.deepEqual(doLines.map((l) => l.delivered_qty.toNumber()), [40, 0]);
    const so = await salesOrderDeliveries(order.soId, order.coId);
    assert.deepEqual(so.lines.map((l) => l.delivered), [40, 0]);
  });
});

// ------------------------------------------------------------------ closing

describe("orders close themselves once fully delivered (U14)", () => {
  test("a Delivery Order with a Draft note refuses Tutup", async () => {
    const draft = await create(header(), [line(60), line(50, order.other)]);
    assert.ok(draft.ok, JSON.stringify(draft));
    const refused = await transitionDeliveryOrder(order.doId, "close", actor, "selesai", liveDeliveryNoteRefusal);
    assert.ok(!refused.ok && new RegExp(draft.dnNo.replace(/\//g, "\\/")).test(refused.errors._form));
  });

  test("the note that sends the rest closes the Delivery Order, the Sales Order and the PO Customer", async () => {
    const last = ids.dn[ids.dn.length - 1];
    const r = await transitionDeliveryNote(last, "post", actor);
    assert.ok(r.ok, JSON.stringify(r));
    assert.equal(r.ok && r.closed?.length, 3, "the Delivery Order, the Sales Order and the PO Customer (U21) named");
    // 60 PCS of a pool of 1.060 worth 33.000.000: round(33.000.000 × 60 ÷ 1.060) = 1.867.925; 50 PCS × 1.000.
    assert.equal((await getDeliveryNote(last))!.cost, 1_867_925 + 50_000);
    const dOrder = await prisma.salDeliveryOrder.findUniqueOrThrow({ where: { id: order.doId } });
    const sOrder = await prisma.salOrder.findUniqueOrThrow({ where: { id: order.soId } });
    const cOrder = await prisma.salCustomerOrder.findUniqueOrThrow({ where: { id: order.coId } });
    assert.deepEqual(
      [dOrder.status, dOrder.status_reason, sOrder.status, sOrder.status_reason, cOrder.status, cOrder.status_reason],
      ["Closed", null, "Closed", null, "Closed", null]
    );
    // Each table with its own id: across two tables an id alone can belong to another record.
    const events = await prisma.auditLog.findMany({
      where: {
        event: "fulfil",
        OR: [
          { entity_key: "sal_delivery_order", row_id: order.doId },
          { entity_key: "sal_order", row_id: order.soId },
        ],
      },
    });
    assert.equal(events.length, 2);
    assert.ok(!(await deliveryNoteOptions()).orders.some((o) => o.id === order.doId), "a closed order takes no new note");
  });

  test("closing by hand after a partial delivery releases what never left", async () => {
    const second = await issuedDeliveryOrder();
    const r = await create(header({ source_doc_id: second.doId }), [
      { source_doc_line_id: second.goods, qty: 30, note: "", picks: [{ tracking_id: f.lotG1, base_qty: 30 }] },
    ]);
    assert.ok(r.ok);
    assert.ok((await transitionDeliveryNote(r.id, "post", actor)).ok);
    assert.deepEqual(await transitionDeliveryOrder(second.doId, "close", actor, "sisa tidak dikirim", liveDeliveryNoteRefusal), { ok: true });
    // The Sales Order line held 100 PCS by this Delivery Order; now only the 30 that left.
    assert.deepEqual((await salesOrderDeliveries(second.soId, second.coId)).lines.map((l) => l.held), [30, 0]);
    assert.deepEqual(await transitionSalesOrder(second.soId, "close", actor, "selesai", liveDeliveryOrderRefusal), { ok: true });
    // And the PO Customer line now holds only the 30 the Sales Order delivered.
    const coLine = await prisma.salCustomerOrderLine.findFirstOrThrow({ where: { order_id: second.coId }, orderBy: { line_no: "asc" } });
    const held = await prisma.salOrderLine.findFirstOrThrow({ where: { customer_order_line_id: coLine.id } });
    assert.equal(held.delivered_qty.toNumber(), 30);
    assert.deepEqual(await transitionCustomerOrder(second.coId, "close", actor, "selesai", liveSalesOrderRefusal), { ok: true });
  });

  test("Posting and Batalkan are separate permissions; a posted note offers nothing", () => {
    assert.deepEqual(availableDeliveryNoteActions("Draft", deliveryNoteAbilities(["DELIVERY_NOTE_POST"])), ["post"]);
    assert.deepEqual(availableDeliveryNoteActions("Draft", deliveryNoteAbilities(["DELIVERY_NOTE_POST", "DELIVERY_NOTE_CANCEL"])), ["cancel", "post"]);
    assert.deepEqual(availableDeliveryNoteActions("Posted", deliveryNoteAbilities(["DELIVERY_NOTE_POST", "DELIVERY_NOTE_CANCEL"])), []);
  });
});

// ------------------------------------------------------------ stock picking

describe("a Barang with Kelola Stok leaves lot by lot (U15, P120)", () => {
  const lot = {} as Record<string, number>;
  let lotted = {} as Awaited<ReturnType<typeof issuedDeliveryOrder>>;
  const pick = (qty: number, picks: [lot: number, qty: number | string][]): DeliveryNoteLineInput => ({
    source_doc_line_id: lotted.goods,
    qty,
    note: "",
    picks: picks.map(([tracking_id, q]) => ({ tracking_id, base_qty: q })),
  });
  const lotHeader = () => header({ source_doc_id: lotted.doId });

  test("the form offers the lots with stock in the order's warehouse, earliest expiry first, with what each holds", async () => {
    // 100 each at 1.500: a pool of 200 worth 300.000. Lot "away" is only in another warehouse.
    lot.late = await stockIn(f.lotted, f.warehouse, key("late").toLowerCase(), 100, 150_000, "2031-12-31");
    lot.early = await stockIn(f.lotted, f.warehouse, key("early"), 100, 150_000, "2030-06-30");
    lot.away = await stockIn(f.lotted, f.warehouse2, key("away"), 5, 7_500, "2029-01-31");
    lotted = await issuedDeliveryOrder([[f.lotted, f.pcs, 30]]);
    const o = (await deliveryNoteOptions()).orders.find((x) => x.id === lotted.doId)!;
    assert.deepEqual(o.lines.map((l) => l.lotTracked), [true]);
    assert.deepEqual(
      o.lots[f.lotted].map((l) => [l.id, l.available, l.expiry]),
      [
        [lot.early, 100, "2030-06-30"],
        [lot.late, 100, "2031-12-31"],
      ],
      "the other warehouse's lot is not offered"
    );
  });

  test("picks are lots of the item, each once, never more than the line", async () => {
    const wrong = await checkDeliveryNote(prisma, lotHeader(), [pick(10, [[f.lotG1, 10]])], null);
    assert.ok(!wrong.ok && /Lot tidak ada/.test(wrong.errors["lines.0.picks"]), "another item's lot");
    const away = await checkDeliveryNote(prisma, lotHeader(), [pick(10, [[lot.away, 10]])], null);
    assert.ok(!away.ok && /Lot tidak ada/.test(away.errors["lines.0.picks"]), "a lot in another warehouse");
    const twice = await checkDeliveryNote(prisma, lotHeader(), [pick(10, [[lot.early, 5], [lot.early, 5]])], null);
    assert.ok(!twice.ok && /lebih dari sekali/.test(twice.errors["lines.0.picks"]));
    const over = await checkDeliveryNote(prisma, lotHeader(), [pick(10, [[lot.early, 6], [lot.late, 5]])], null);
    assert.ok(!over.ok && /melebihi Qty baris/.test(over.errors["lines.0.picks"]));
  });

  test("an item without Kelola Stok may sit in a Draft but never posts", async () => {
    const plain = await issuedDeliveryOrder([[f.plain, f.pcs, 1]]);
    const onPlain = await checkDeliveryNote(
      prisma,
      header({ source_doc_id: plain.doId }),
      [{ source_doc_line_id: plain.goods, qty: 1, note: "", picks: [{ tracking_id: lot.early, base_qty: 1 }] }],
      null
    );
    assert.ok(!onPlain.ok && /tidak dikelola per lot/.test(onPlain.errors["lines.0.picks"]));
    const r = await create(header({ source_doc_id: plain.doId }), [{ source_doc_line_id: plain.goods, qty: 1, note: "" }]);
    assert.ok(r.ok, JSON.stringify(r));
    const refused = await transitionDeliveryNote(r.id, "post", actor);
    assert.ok(!refused.ok && /tidak dikelola stok/.test(refused.errors._form));
    assert.deepEqual(await transitionDeliveryNote(r.id, "cancel", actor, "uji"), { ok: true });
  });

  test("a Draft may be picked in part; Posting refuses it, naming the line", async () => {
    const r = await create(lotHeader(), [pick(30, [[lot.early, 10]])]);
    assert.ok(r.ok, JSON.stringify(r));
    assert.deepEqual((await getDeliveryNote(r.id))!.lines[0].pickedLots.map((p) => [p.lotId, p.baseQty, p.expiry, p.statusLabel]), [[lot.early, 10, "2030-06-30", "TERSEDIA"]], "a tracking row names its bucket, status included (P268)");
    const preview = await deliveryNotePreview(r.id, actor);
    assert.ok(!preview.ok && /Pilih lot sampai penuh/.test(preview.errors._form), "the dialog refuses in Posting's own words");
    const refused = await transitionDeliveryNote(r.id, "post", actor);
    assert.ok(!refused.ok && /Pilih lot sampai penuh/.test(refused.errors._form));
    assert.equal((await getDeliveryNote(r.id))!.status, "Draft");
  });

  test("picked in full, each lot leaves as its own movement in both books and the line costs what its picks cost", async () => {
    const id = ids.dn[ids.dn.length - 1];
    assert.ok((await updateDeliveryNote(id, lotHeader(), [pick(30, [[lot.early, 20], [lot.late, 10]])], actor)).ok);
    const preview = await deliveryNotePreview(id, actor);
    assert.ok(preview.ok, !preview.ok ? JSON.stringify(preview.errors) : "");
    assert.equal(preview.lines.reduce((t, l) => t + l.debit, 0), 45_000, "costed pick by pick, as Posting costs it");
    const r = await transitionDeliveryNote(id, "post", actor);
    assert.ok(r.ok, JSON.stringify(r));
    const note = (await getDeliveryNote(id))!;
    assert.deepEqual(note.lines.map((l) => [l.qty, l.baseQty, (l.baseQty ? Math.round((l.cost / l.baseQty) * 1e6) / 1e6 : 0), l.cost]), [[30, 30, 1_500, 45_000]]);
    assert.deepEqual(note.lines[0].pickedLots.map((p) => [p.lotId, p.baseQty, p.cost]), [
      [lot.early, 20, 30_000],
      [lot.late, 10, 15_000],
    ]);
    const src = { source_doc_id: id, item_id: f.lotted, source_doc_type: { doc_table: "log_delivery_note" } };
    const moves = await prisma.logStockLedger.findMany({ where: src, orderBy: { id: "asc" } });
    assert.deepEqual(
      moves.map((m) => [m.tracking_id, m.qty_change.toNumber(), m.qty_balance.toNumber(), m.value_change.toNumber()]),
      [
        [lot.early, -20, 80, -30_000],
        [lot.late, -10, 90, -15_000],
      ]
    );
    // One posting, one ledger number per book: its movements share it, a line each (P110).
    assert.equal(new Set(moves.map((m) => m.ledger_no)).size, 1);
    assert.match(moves[0].ledger_no, /^MS\/\d{4}\/\d{2}\/\d{4}$/);
    assert.deepEqual(moves.map((m) => m.line_no), [1, 2]);
    const values = await prisma.logStockValuationLedger.findMany({ where: src, orderBy: { id: "asc" } });
    assert.match(values[0].ledger_no, /^MN\/\d{4}\/\d{2}\/\d{4}$/);
    assert.deepEqual(
      values.map((v) => [v.qty_change.toNumber(), v.value_change.toNumber(), v.qty_balance.toNumber(), v.value_balance.toNumber()]),
      [
        [-20, -30_000, 185, 277_500],
        [-10, -15_000, 175, 262_500],
      ],
      "the pool counts the other warehouse's 5 too"
    );
    const journalLines = await prisma.accJournalLine.findMany({ where: { journal_id: note.journalId! }, orderBy: { sequence_no: "asc" } });
    assert.deepEqual(journalLines.map((l) => [l.debit_amount.toNumber(), l.kredit_amount.toNumber()]), [
      [45_000, 0],
      [0, 45_000],
    ]);
  });

  test("an uneven average: each lot rounds once; the line's unit cost is derived from its value (P114)", async () => {
    // 7 more in a third lot worth 8.642: the pool is 182 worth 271.142.
    lot.odd = await stockIn(f.lotted, f.warehouse, key("odd"), 7, 8_642, "2032-01-31");
    const again = await issuedDeliveryOrder([[f.lotted, f.pcs, 7]]);
    const r = await create(header({ source_doc_id: again.doId }), [
      { source_doc_line_id: again.goods, qty: 7, note: "", picks: [{ tracking_id: lot.early, base_qty: 4 }, { tracking_id: lot.odd, base_qty: 3 }] },
    ]);
    assert.ok(r.ok, JSON.stringify(r));
    assert.ok((await transitionDeliveryNote(r.id, "post", actor)).ok);
    const note = (await getDeliveryNote(r.id))!;
    // round(271.142 × 4 ÷ 182) = 5.959; then round(265.183 × 3 ÷ 178) = 4.469.
    assert.deepEqual(note.lines[0].pickedLots.map((p) => p.cost), [5_959, 4_469]);
    assert.equal(note.lines[0].cost, 10_428, "the line is the sum of its lots");
    assert.equal(Math.round((note.lines[0].cost / note.lines[0].baseQty) * 1e6) / 1e6, 1_489.714286, "10.428 ÷ 7, a description of the line");
  });

  test("Persediaan left empty on the Kategori Item falls back to Account Mapping (P122); its own HPP waits for the Invoice (P413)", async () => {
    const cat = (await prisma.mItem.findUniqueOrThrow({ where: { id: f.lotted } })).category_id;
    const before = await prisma.accItemCategoryAccount.findUnique({ where: { category_id: cat } });
    const sub = (await prisma.accAccountSubcategory.findFirstOrThrow({ where: { subcategory_label: { startsWith: "5" } }, orderBy: { id: "asc" } })).subcategory_label;
    const ownCogs = await makeAccount({ subcategoryLabel: sub });
    await prisma.accItemCategoryAccount.upsert({
      where: { category_id: cat },
      update: { cogs_account_id: ownCogs, inventory_account_id: null },
      create: { category_id: cat, cogs_account_id: ownCogs, created_by: actor },
    });
    try {
      const again = await issuedDeliveryOrder([[f.lotted, f.pcs, 1]]);
      const r = await create(header({ source_doc_id: again.doId }), [
        { source_doc_line_id: again.goods, qty: 1, note: "", picks: [{ tracking_id: lot.early, base_qty: 1 }] },
      ]);
      assert.ok(r.ok && (await transitionDeliveryNote(r.id, "post", actor)).ok);
      const note = (await getDeliveryNote(r.id))!;
      const lines = await prisma.accJournalLine.findMany({ where: { journal_id: note.journalId! }, orderBy: { sequence_no: "asc" } });
      assert.deepEqual(lines.map((l) => l.account_id), [f.sentAcc, f.invAcc]);
    } finally {
      if (before) await prisma.accItemCategoryAccount.update({ where: { category_id: cat }, data: { cogs_account_id: before.cogs_account_id, inventory_account_id: before.inventory_account_id } });
      else await prisma.accItemCategoryAccount.deleteMany({ where: { category_id: cat } });
    }
  });

  test("stock taken by another note after a Draft was picked stops the Draft from posting", async () => {
    const big = await issuedDeliveryOrder([[f.lotted, f.pcs, 90]]);
    const r = await create(header({ source_doc_id: big.doId }), [
      { source_doc_line_id: big.goods, qty: 90, note: "", picks: [{ tracking_id: lot.late, base_qty: 90 }] },
    ]);
    assert.ok(r.ok, JSON.stringify(r));
    const small = await issuedDeliveryOrder([[f.lotted, f.pcs, 5]]);
    const first = await create(header({ source_doc_id: small.doId }), [
      { source_doc_line_id: small.goods, qty: 5, note: "", picks: [{ tracking_id: lot.late, base_qty: 5 }] },
    ]);
    assert.ok(first.ok && (await transitionDeliveryNote(first.id, "post", actor)).ok);
    const refused = await transitionDeliveryNote(r.id, "post", actor);
    assert.ok(!refused.ok && /tidak cukup: tersedia 85, diminta 90/.test(refused.errors._form));
    assert.equal((await getDeliveryNote(r.id))!.status, "Draft");
  });
});

describe("picking by location in a warehouse with Gunakan Lokasi", () => {
  test("a pick is a lot in a location; one lot leaves from two locations, each its own movement", async () => {
    // OTHER's lot X1 is kept in A-01 (3) and A-02 (4).
    await injectStock(
      [
        { itemId: f.other, warehouseId: f.located, locationId: f.a01, lotNo: key("X1"), expiry: null, qty: "3", value: "3000", date: day(today) },
        { itemId: f.other, warehouseId: f.located, locationId: f.a02, lotNo: key("X1"), expiry: null, qty: "4", value: "4000", date: day(today) },
      ],
      actor
    );
    const lotX = (await prisma.logStockTracking.findUniqueOrThrow({ where: { tracking_no: key("X1") } })).id;
    const located = await issuedDeliveryOrder([[f.other, f.pcs, 5]], f.located);
    const offered = (await deliveryNoteOptions()).orders.find((o) => o.id === located.doId)!;
    assert.deepEqual(
      offered.lots[f.other].map((l) => [l.locationLabel, l.available]),
      [
        [`${key("WHL")}-A-01`, 3],
        [`${key("WHL")}-A-02`, 4],
      ]
    );

    const lineOf = (picks: { tracking_id: number; location_id?: number | null; base_qty: number }[]) => [
      { source_doc_line_id: located.goods, qty: 5, note: "", picks },
    ];
    const noLocation = await create(header({ source_doc_id: located.doId }), lineOf([{ tracking_id: lotX, base_qty: 5 }]));
    assert.ok(!noLocation.ok && /Pilih ulang lotnya/.test(noLocation.errors["lines.0.picks"]), "a pick names its location");
    const twice = await create(
      header({ source_doc_id: located.doId }),
      lineOf([
        { tracking_id: lotX, location_id: f.a01, base_qty: 2 },
        { tracking_id: lotX, location_id: f.a01, base_qty: 1 },
      ])
    );
    assert.ok(!twice.ok && /dipilih lebih dari sekali/.test(twice.errors["lines.0.picks"]));

    const r = await create(
      header({ source_doc_id: located.doId }),
      lineOf([
        { tracking_id: lotX, location_id: f.a01, base_qty: 3 },
        { tracking_id: lotX, location_id: f.a02, base_qty: 2 },
      ])
    );
    assert.ok(r.ok, JSON.stringify(r));
    assert.ok((await transitionDeliveryNote(r.id, "post", actor)).ok);
    const buckets = await prisma.logStockBalance.findMany({ where: { warehouse_id: f.located }, orderBy: { location_id: "asc" } });
    assert.deepEqual(buckets.map((b) => [b.location_id, b.qty_balance.toNumber()]), [
      [f.a01, 0],
      [f.a02, 2],
    ]);
    const view = (await getDeliveryNote(r.id))!;
    assert.deepEqual(view.lines[0].pickedLots.map((p) => [p.locationLabel, p.baseQty]), [
      [`${key("WHL")}-A-01`, 3],
      [`${key("WHL")}-A-02`, 2],
    ]);
  });
});
