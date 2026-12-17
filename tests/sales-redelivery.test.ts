import test, { after, before, describe } from "node:test";
import assert from "node:assert/strict";

import { createRedelivery, getRedelivery, redeliveryOptions, transitionRedelivery, updateRedelivery } from "../src/lib/erp/sales-redelivery";
import { FIXTURE_PREFIX, cleanupFixtures, disconnect, makePartner, prisma, systemUserId } from "./helpers";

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
});

after(async () => {
  await prisma.salRedeliveryLine.deleteMany({ where: { redelivery_id: { in: ids } } });
  await prisma.salRedelivery.deleteMany({ where: { id: { in: ids } } });
  await prisma.auditLog.deleteMany({ where: { entity_key: "sal_return_redelivery", row_id: { in: ids } } });
  await prisma.mItem.deleteMany({ where: { id: { in: [f.goods, f.untracked] } } });
  await prisma.refUom.deleteMany({ where: { id: f.pcs } });
  await cleanupFixtures();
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
