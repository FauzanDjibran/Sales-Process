import test, { after, before, describe } from "node:test";
import assert from "node:assert/strict";

import { createRedelivery, getRedelivery, redeliveryOptions, transitionRedelivery, updateRedelivery } from "../src/lib/erp/sales-redelivery";
import { createDeliveryNote, deliveredQtyByItems, liveRedeliveryNoteRefusal, redeliveryNoteOptions, transitionDeliveryNote } from "../src/lib/erp/delivery-note";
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

/**
 * The Pengajuan Pengiriman Kembali (P402, SR27, SR28): goods sent again in place
 * of returned ones. What may be saved, the approval lifecycle, and that it posts
 * nothing and names no return.
 */

const today = new Date().toISOString().slice(0, 10);
const stamp = String(Date.now() % 100000);
const key = (s: string) => `${FIXTURE_PREFIX}${s}${stamp}`;
let actor = 0;
const f = {} as Record<string, number>;
const ids: number[] = [];
const dnIds: number[] = [];
const savedSettings = new Map<string, string | null>();
const cleanups: (() => Promise<unknown>)[] = [];

async function setMapping(k: string, v: string | null) {
  if (!savedSettings.has(k)) savedSettings.set(k, (await prisma.sysSetting.findUnique({ where: { setting_key: k } }))?.setting_value ?? null);
  await prisma.sysSetting.upsert({ where: { setting_key: k }, update: { setting_value: v }, create: { setting_key: k, setting_value: v, updated_by: actor } });
}

const header = (over = {}) => ({
  customer_id: f.customer,
  redelivery_date: today,
  ship_date: today,
  address_id: f.address,
  return_ref: "SR/2026/12/0001",
  note: "",
  ...over,
});
const line = (qty: number | string, item_id = f.goods) => ({ item_id, qty, note: "" });

before(async () => {
  actor = await systemUserId();
  await openFiscalYear();
  f.pcs = (await prisma.refUom.create({ data: { uom_code: `test.${key("PCS")}`, uom_label: key("PCS"), uom_name: "Pcs", created_by: actor } })).id;
  const cat = (await prisma.sysItemCategory.findUniqueOrThrow({ where: { category_label: "BRG-JADI" } })).id;
  const item = (label: string, track_stock: boolean) =>
    prisma.mItem.create({
      data: { item_code: `test.${key(label)}`, item_label: key(label), item_name: label, item_type: "Barang", category_id: cat, base_uom_id: f.pcs, can_sell: true, track_stock, created_by: actor },
    });
  f.goods = (await item("GOODS", true)).id;
  f.untracked = (await item("LOOSE", false)).id;
  f.customer = await makePartner({ categoryLabel: "Customer" });
  const village = await prisma.sysRegionVillage.findFirstOrThrow({ orderBy: { code: "asc" } });
  f.address = (await prisma.mPartnerAddress.create({ data: { partner_id: f.customer, village_id: village.id, street: "Gudang Customer", created_by: actor } })).id;
  f.warehouse = (await prisma.refWarehouse.create({ data: { warehouse_code: `test.${key("WH")}`, warehouse_label: key("WH"), warehouse_name: "Gudang Uji", created_by: actor } })).id;
  f.lot = await stockIn(f.goods, f.warehouse, key("L1"), 10, 1_000_000);
  // HPP and Persediaan to fixture accounts, through Account Mapping alone.
  const sub = async (label: string) =>
    (await prisma.accAccountSubcategory.findFirstOrThrow({ where: { subcategory_label: { startsWith: label } }, orderBy: { id: "asc" } })).subcategory_label;
  f.cogs = await makeAccount({ subcategoryLabel: await sub("5") });
  f.inventory = await makeAccount({ subcategoryLabel: await sub("1") });
  await setMapping("cogs_account", String(f.cogs));
  await setMapping("inventory_account", String(f.inventory));
  const catAccounts = await prisma.accItemCategoryAccount.findUnique({ where: { category_id: cat } });
  if (catAccounts) {
    await prisma.accItemCategoryAccount.update({ where: { category_id: cat }, data: { inventory_account_id: null, cogs_account_id: null } });
    cleanups.push(() => prisma.accItemCategoryAccount.update({ where: { category_id: cat }, data: { inventory_account_id: catAccounts.inventory_account_id, cogs_account_id: catAccounts.cogs_account_id } }));
  }
});

after(async () => {
  await prisma.logDeliveryNoteTracking.deleteMany({ where: { line: { delivery_note_id: { in: dnIds } } } });
  await prisma.logDeliveryNoteLine.deleteMany({ where: { delivery_note_id: { in: dnIds } } });
  await prisma.logDeliveryNote.deleteMany({ where: { id: { in: dnIds } } });
  await prisma.auditLog.deleteMany({ where: { entity_key: "log_delivery_note", row_id: { in: dnIds } } });
  await cleanupStock([f.goods]);
  await prisma.salRedeliveryLine.deleteMany({ where: { redelivery_id: { in: ids } } });
  await prisma.salRedelivery.deleteMany({ where: { id: { in: ids } } });
  await prisma.auditLog.deleteMany({ where: { entity_key: "sal_return_redelivery", row_id: { in: ids } } });
  await prisma.mItem.deleteMany({ where: { id: { in: [f.goods, f.untracked] } } });
  await prisma.refUom.deleteMany({ where: { id: f.pcs } });
  await prisma.refWarehouse.deleteMany({ where: { id: f.warehouse } });
  for (const [k, v] of savedSettings) await prisma.sysSetting.update({ where: { setting_key: k }, data: { setting_value: v } });
  await cleanupFixtures();
  for (const c of cleanups) await c();
  await cleanupFiscalYear();
  await disconnect();
});

describe("a Pengajuan Pengiriman Kembali", () => {
  test("offers the customer with its address and only stocked, saleable Barang", async () => {
    const o = await redeliveryOptions();
    assert.deepEqual(o.customers.find((c) => c.id === f.customer)?.addresses.map((a) => a.id), [f.address]);
    assert.ok(o.items.some((i) => i.id === f.goods));
    assert.ok(!o.items.some((i) => i.id === f.untracked), "an item without Kelola Stok cannot be shipped");
  });

  test("refuses what cannot be sent", async () => {
    const r = await createRedelivery(header({ customer_id: null, ship_date: "2000-01-01" }), [line(0), line(1, f.untracked)], actor);
    assert.ok(!r.ok);
    assert.ok(r.errors.customer_id && r.errors.ship_date && r.errors["lines.0.qty"] && r.errors["lines.1.item_id"]);
    const twice = await createRedelivery(header(), [line(1), line(2)], actor);
    assert.ok(!twice.ok && twice.errors["lines.1.item_id"], "an item once");
  });

  test("is numbered PPK, keeps the return as text only, and edits while Draft", async () => {
    const r = await createRedelivery(header(), [line(5)], actor);
    assert.ok(r.ok, JSON.stringify(r));
    ids.push(r.id);
    assert.match(r.redeliveryNo, /^PPK\/\d{4}\/\d{2}\/\d{4,}$/);
    assert.ok((await updateRedelivery(r.id, header({ return_ref: "RN/2026/12/0009" }), [line(6)], actor)).ok);
    const v = await getRedelivery(r.id);
    assert.deepEqual([v?.header.return_ref, v?.lines.map((l) => [l.qty, l.delivered])], ["RN/2026/12/0009", [[6, 0]]]);
  });

  test("is approved like a Sales Return, posts nothing, and locks once submitted", async () => {
    const id = ids[0];
    const journals = await prisma.accJournal.count();
    assert.ok((await transitionRedelivery(id, "submit", actor)).ok);
    assert.ok(!(await updateRedelivery(id, header(), [line(1)], actor)).ok, "a submitted one is locked");
    assert.ok(!(await transitionRedelivery(id, "reject", actor)).ok, "Tolak asks for a reason");
    assert.ok((await transitionRedelivery(id, "approve", actor)).ok);
    assert.equal((await getRedelivery(id))?.status, "Open");
    assert.ok((await transitionRedelivery(id, "close", actor, "Diganti uang")).ok);
    const v = await getRedelivery(id);
    assert.deepEqual([v?.status, v?.statusReason], ["Closed", "Diganti uang"]);
    assert.equal(await prisma.accJournal.count(), journals, "no journal at any step");
  });

  test("Batalkan a Draft and Tolak a submitted one are final", async () => {
    const a = await createRedelivery(header(), [line(1)], actor);
    const b = await createRedelivery(header(), [line(1)], actor);
    assert.ok(a.ok && b.ok);
    ids.push(a.id, b.id);
    assert.ok((await transitionRedelivery(a.id, "cancel", actor, "Salah input")).ok);
    assert.ok((await transitionRedelivery(b.id, "submit", actor)).ok);
    assert.ok((await transitionRedelivery(b.id, "reject", actor, "Diganti uang")).ok);
    assert.ok(!(await transitionRedelivery(a.id, "submit", actor)).ok);
    assert.ok(!(await transitionRedelivery(b.id, "approve", actor)).ok);
  });
});

describe("a Delivery Note return_redelivery (step 14)", () => {
  const note = (id: number, qty: number, picks: number) => ({
    header: { purpose: "return_redelivery", source_doc_id: id, warehouse_id: f.warehouse, dn_date: today, vehicle_no: "", driver_name: "", note: "" },
    lines: (lineId: number) => [{ source_doc_line_id: lineId, qty, note: "", picks: picks ? [{ tracking_id: f.lot, location_id: null, base_qty: picks }] : [] }],
  });

  test("ships an Open Pengajuan from a chosen warehouse, books HPP, and closes it once all has left", async () => {
    const p = await createRedelivery(header(), [line(4)], actor);
    assert.ok(p.ok);
    ids.push(p.id);
    const lineId = (await prisma.salRedeliveryLine.findFirstOrThrow({ where: { redelivery_id: p.id } })).id;
    const n = note(p.id, 4, 4);
    assert.ok(!(await createDeliveryNote(n.header, n.lines(lineId), actor)).ok, "a Draft Pengajuan cannot be shipped");
    assert.ok((await transitionRedelivery(p.id, "submit", actor)).ok);
    assert.ok((await transitionRedelivery(p.id, "approve", actor)).ok);

    const o = await redeliveryNoteOptions();
    assert.ok(o.redeliveries.some((r) => r.id === p.id), "an Open Pengajuan is offered");
    assert.equal(o.lots[f.warehouse]?.[f.goods]?.[0]?.id, f.lot, "the warehouse's Tersedia lot is offered");

    const over = note(p.id, 5, 5);
    const refused = await createDeliveryNote(over.header, over.lines(lineId), actor);
    assert.ok(!refused.ok && refused.errors["lines.0.qty"], "never more than the Pengajuan");
    const noWh = await createDeliveryNote({ ...n.header, warehouse_id: null }, n.lines(lineId), actor);
    assert.ok(!noWh.ok && noWh.errors.warehouse_id, "the warehouse is chosen on the note");

    const dn = await createDeliveryNote(n.header, n.lines(lineId), actor);
    assert.ok(dn.ok, JSON.stringify(dn));
    dnIds.push(dn.id);
    assert.match(dn.dnNo, /^SJ\//, "the plain series: a redelivery carries no tax");
    assert.ok(await liveRedeliveryNoteRefusal(prisma, p.id), "Tutup waits for the Draft note");

    const posted = await transitionDeliveryNote(dn.id, "post", actor);
    assert.ok(posted.ok, JSON.stringify(posted));
    assert.deepEqual(posted.closed, [p.redeliveryNo], "fully shipped, the Pengajuan closes itself");
    const v = await getRedelivery(p.id);
    assert.deepEqual([v?.status, v?.lines[0].delivered], ["Closed", 4]);

    const stored = await prisma.logDeliveryNote.findUniqueOrThrow({ where: { id: dn.id } });
    assert.equal(stored.base_cost_amount.toNumber(), 400_000, "4 of 10 at the average 100.000");
    const lines = await prisma.accJournalLine.findMany({ where: { journal_id: stored.journal_id! } });
    assert.deepEqual(
      lines.map((l) => [l.account_id, l.debit_amount.toNumber(), l.kredit_amount.toNumber()]).sort((a, b) => b[1] - a[1]),
      [[f.cogs, 400_000, 0], [f.inventory, 0, 400_000]],
      "Dr HPP / Cr Persediaan, as the sale it replaces"
    );
    const day = new Date(`${today}T00:00:00Z`);
    assert.equal((await deliveredQtyByItems([f.goods], day, day)).get(f.goods), 4, "the close counts it as sold (SR30)");
  });
});
