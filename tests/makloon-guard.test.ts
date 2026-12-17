import test, { after, before, describe } from "node:test";
import assert from "node:assert/strict";

import { InventoryRefusal, assertMakloonPoolsEmptied, issueStock, makloonGoods, receiveStock, revaluePool } from "../src/lib/erp/inventory";
import { checkItemMakloon } from "../src/lib/erp/item";
import { checkHppGroup } from "../src/lib/erp/makloon-master";
import { FIXTURE_PREFIX, cleanupStock, disconnect, makeAccount, prisma, stockIn, systemUserId } from "./helpers";

/**
 * The Barang Jadi Makloon guard (P390, Makloon-Plan.md step 1): its stock moves
 * at value 0 and only Penutupan HPP Makloon changes its value (M16, M18); the
 * mark is fixed once it moved; its Kelompok HPP shares its unit (M6).
 */

let actor = 0;
const f = {} as Record<string, number>;
const stamp = String(Date.now() % 100000);
const key = (s: string) => `${FIXTURE_PREFIX}${s}${stamp}`;
const day = (iso: string) => new Date(`${iso}T00:00:00Z`);
let src = { docTypeId: 0, docId: 0, no: "" };

before(async () => {
  actor = await systemUserId();
  f.pcs = (await prisma.refUom.create({ data: { uom_code: `test.${key("PCS")}`, uom_label: key("PCS"), uom_name: "Pcs", created_by: actor } })).id;
  f.kg = (await prisma.refUom.create({ data: { uom_code: `test.${key("KG")}`, uom_label: key("KG"), uom_name: "Kg", created_by: actor } })).id;
  f.wip = await makeAccount({ subcategoryLabel: "1.1.5" });
  f.hpp = await makeAccount({ subcategoryLabel: "5.1.1" });
  f.partnerAcc = await makeAccount({ subcategoryLabel: "1.1.3", partnerCategoryLabel: "Customer" });
  f.group = (
    await prisma.mklHppGroup.create({
      data: { hpp_group_code: `test.${key("G")}`, hpp_group_label: key("G"), hpp_group_name: "Makloon", uom_id: f.pcs, wip_account_id: f.wip, hpp_account_id: f.hpp, created_by: actor },
    })
  ).id;
  const cat = (await prisma.sysItemCategory.findUniqueOrThrow({ where: { category_label: "BRG-JADI" } })).id;
  const item = async (l: string, makloon: boolean) =>
    (
      await prisma.mItem.create({
        data: {
          item_code: `test.${key(l)}`,
          item_label: key(l),
          item_name: l,
          item_type: "Barang",
          category_id: cat,
          base_uom_id: f.pcs,
          track_stock: true,
          is_makloon_fg: makloon,
          mkl_hpp_group_id: makloon ? f.group : null,
          created_by: actor,
        },
      })
    ).id;
  f.fg = await item("FG", true);
  f.plain = await item("PLAIN", false);
  f.wh = (await prisma.refWarehouse.create({ data: { warehouse_code: `test.${key("W")}`, warehouse_label: key("W"), warehouse_name: "W", created_by: actor } })).id;
  const type = await prisma.sysDocType.findFirstOrThrow({ where: { doc_table: "log_stock_injection" } });
  src = { docTypeId: type.id, docId: 910_000 + Number(stamp), no: key("SRC") };
});

after(async () => {
  await cleanupStock([f.fg, f.plain]);
  await prisma.mItem.deleteMany({ where: { id: { in: [f.fg, f.plain] } } });
  await prisma.mklHppGroup.deleteMany({ where: { id: f.group } });
  await prisma.refWarehouse.deleteMany({ where: { id: f.wh } });
  await prisma.refUom.deleteMany({ where: { id: { in: [f.pcs, f.kg] } } });
  await prisma.accAccount.deleteMany({ where: { id: { in: [f.wip, f.hpp, f.partnerAcc] } } });
  await disconnect();
});

const pool = async (item: number) => {
  const p = await prisma.logStockValuationBalance.findUniqueOrThrow({ where: { item_id: item } });
  return [p.qty_balance.toNumber(), p.value_balance.toNumber()];
};

describe("a Barang Jadi Makloon moves at value 0", () => {
  test("it comes in only at 0", async () => {
    await assert.rejects(
      prisma.$transaction((tx) =>
        receiveStock(tx, { itemId: f.fg, warehouseId: f.wh, lotNo: key("L0"), expiry: null, baseQty: 10, value: 5000, date: day("2026-10-01"), source: src, actorId: actor })
      ),
      (e) => e instanceof InventoryRefusal && /Barang Jadi Makloon/.test(e.message)
    );
    f.lot = await stockIn(f.fg, f.wh, key("L1"), 10, 0, null, "2026-10-01");
    assert.deepEqual(await pool(f.fg), [10, 0]);
  });

  test("only the closing gives it value, and a sale releases none of it", async () => {
    await assert.rejects(
      prisma.$transaction((tx) => revaluePool(tx, { itemId: f.fg, value: 8000, date: day("2026-10-31"), source: src, actorId: actor })),
      (e) => e instanceof InventoryRefusal && /Penutupan HPP Makloon/.test(e.message)
    );
    await prisma.$transaction((tx) => revaluePool(tx, { itemId: f.fg, value: 8000, date: day("2026-10-31"), source: src, actorId: actor, makloonClose: true }));
    const out = await prisma.$transaction((tx) => issueStock(tx, { itemId: f.fg, warehouseId: f.wh, lotId: f.lot, baseQty: 4, date: day("2026-11-02"), source: src, actorId: actor }));
    assert.equal(out.cost, 0);
    assert.deepEqual(await pool(f.fg), [6, 8000]);
  });

  test("sold out, its pool keeps the value until the closing empties it to 0 (P398)", async () => {
    await prisma.$transaction((tx) => issueStock(tx, { itemId: f.fg, warehouseId: f.wh, lotId: f.lot, baseQty: 6, date: day("2026-11-10"), source: src, actorId: actor }));
    assert.deepEqual(await pool(f.fg), [0, 8000]);
    // The month's cost comes in on the empty pool, then all of it goes to HPP.
    await assert.rejects(
      prisma.$transaction(async (tx) => {
        await revaluePool(tx, { itemId: f.fg, value: 2000, date: day("2026-11-30"), source: src, actorId: actor, makloonClose: true });
        await assertMakloonPoolsEmptied(tx, [f.fg]);
      }),
      /kosong tetapi masih bernilai/
    );
    assert.deepEqual(await pool(f.fg), [0, 8000]);
    await prisma.$transaction(async (tx) => {
      await revaluePool(tx, { itemId: f.fg, value: 2000, date: day("2026-11-30"), source: src, actorId: actor, makloonClose: true });
      await revaluePool(tx, { itemId: f.fg, value: -10000, date: day("2026-11-30"), source: src, actorId: actor, makloonClose: true });
      await assertMakloonPoolsEmptied(tx, [f.fg]);
    });
    assert.deepEqual(await pool(f.fg), [0, 0]);
  });

  test("another item keeps its moving average and cannot take the closing", async () => {
    const lot = await stockIn(f.plain, f.wh, key("P1"), 10, 1000, null, "2026-10-01");
    await assert.rejects(
      prisma.$transaction((tx) => revaluePool(tx, { itemId: f.plain, value: 100, date: day("2026-10-31"), source: src, actorId: actor, makloonClose: true })),
      /bukan Barang Jadi Makloon/
    );
    const out = await prisma.$transaction((tx) => issueStock(tx, { itemId: f.plain, warehouseId: f.wh, lotId: lot, baseQty: 4, date: day("2026-11-02"), source: src, actorId: actor }));
    assert.equal(out.cost, 400);
    assert.deepEqual([...(await makloonGoods([f.fg, f.plain]))], [f.fg]);
  });
});

describe("the Item's Makloon tab", () => {
  const values = (over: Record<string, unknown>) => ({ item_type: "Barang", track_stock: true, base_uom_id: f.pcs, is_makloon_fg: true, mkl_hpp_group_id: f.group, ...over });

  test("the mark is fixed once the item moved in stock", async () => {
    assert.match((await checkItemMakloon(values({ is_makloon_fg: false, mkl_hpp_group_id: null }), f.fg)).is_makloon_fg, /pergerakan stok/);
    assert.match((await checkItemMakloon(values({}), f.plain)).is_makloon_fg, /pergerakan stok/);
    assert.deepEqual(await checkItemMakloon(values({}), f.fg), {});
  });

  test("its Kelompok HPP is in the item's base unit", async () => {
    assert.match((await checkItemMakloon(values({ base_uom_id: f.kg }), null)).mkl_hpp_group_id, /Satuan kelompok/);
    assert.deepEqual(await checkItemMakloon(values({}), null), {});
    assert.deepEqual(await checkItemMakloon(values({ track_stock: false }), null), {});
  });

  test("a Kelompok HPP books to accounts that take no Partner", async () => {
    assert.match((await checkHppGroup({ wip_account_id: f.partnerAcc, hpp_account_id: f.hpp })).wip_account_id, /Partner/);
    assert.match((await checkHppGroup({ wip_account_id: f.wip, hpp_account_id: f.wip })).hpp_account_id, /berbeda/);
    assert.deepEqual(await checkHppGroup({ wip_account_id: f.wip, hpp_account_id: f.hpp }), {});
  });
});
