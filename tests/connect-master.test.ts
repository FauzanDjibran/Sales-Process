import test, { after, describe } from "node:test";
import assert from "node:assert/strict";

import { ENTITIES } from "../src/lib/erp/entities";
import { entityPermissions } from "../src/lib/erp/entity-access";
import { FIXTURE_PREFIX, disconnect, prisma, systemUserId } from "./helpers";

/**
 * The connect_ copies of the ERP masters (P341 step 1): a trigger on each master
 * writes its copy in the same transaction, so a saved, changed or removed master
 * is the same in Produksi; and Produksi's menus over the copies are view only.
 */

after(disconnect);

const CONNECT = ENTITIES.filter((e) => e.key.startsWith("connect_"));

describe("Master ERP in Produksi is view only", () => {
  test("every copy menu asks only to view", () => {
    assert.equal(CONNECT.length, 8); // BoM Packing dropped (P375)
    for (const e of CONNECT) {
      const p = entityPermissions(e.key);
      assert.equal(e.module, "production", e.key);
      assert.deepEqual(Object.keys(p), ["view"], `${e.key} must offer nothing but view`);
    }
  });
});

describe("a master and its copy move together", () => {
  test("create, change and remove reach the copy in the same transaction", async () => {
    const by = await systemUserId();
    const tag = `${FIXTURE_PREFIX}${Date.now() % 1_000_000}`;
    const uom = await prisma.refUom.create({ data: { uom_code: `${tag}.u`, uom_label: `${tag}U`, uom_name: "Uji", created_by: by } });
    const category = await prisma.sysItemCategory.findFirstOrThrow({ where: { item_type: "Barang" } });
    const item = await prisma.mItem.create({
      data: { item_code: `${tag}.i`, item_label: `${tag}I`, item_name: "Uji", item_type: "Barang", category_id: category.id, base_uom_id: uom.id, track_stock: true, created_by: by },
    });
    try {
      const copy = await prisma.connectMItem.findUniqueOrThrow({ where: { id: item.id } });
      assert.equal(copy.item_label, item.item_label);
      assert.equal(copy.base_uom_id, uom.id);
      assert.equal(copy.track_stock, true);

      await prisma.mItem.update({ where: { id: item.id }, data: { item_name: "Diubah", is_bjl: true, status: "Inactive" } });
      const changed = await prisma.connectMItem.findUniqueOrThrow({ where: { id: item.id } });
      assert.deepEqual([changed.item_name, changed.is_bjl, changed.status], ["Diubah", true, "Inactive"]);

      // A change that fails takes its copy back with it.
      await assert.rejects(
        prisma.$transaction(async (tx) => {
          await tx.mItem.update({ where: { id: item.id }, data: { item_name: "Batal" } });
          throw new Error("rollback");
        })
      );
      assert.equal((await prisma.connectMItem.findUniqueOrThrow({ where: { id: item.id } })).item_name, "Diubah");
    } finally {
      await prisma.mItem.delete({ where: { id: item.id } });
      await prisma.refUom.delete({ where: { id: uom.id } });
    }
    assert.equal(await prisma.connectMItem.count({ where: { id: item.id } }), 0);
    assert.equal(await prisma.connectRefUom.count({ where: { id: uom.id } }), 0);
  });
});

describe("one No. Stok register in two copies (P341 step 2b)", () => {
  test("a number either side makes is in both under one id, and a removal follows", async () => {
    const by = await systemUserId();
    const tag = `${FIXTURE_PREFIX}${Date.now() % 1_000_000}`;
    const uom = await prisma.refUom.create({ data: { uom_code: `${tag}.u2`, uom_label: `${tag}U2`, uom_name: "Uji", created_by: by } });
    const category = await prisma.sysItemCategory.findFirstOrThrow({ where: { item_type: "Barang" } });
    const item = await prisma.mItem.create({ data: { item_code: `${tag}.i2`, item_label: `${tag}I2`, item_name: "Uji", item_type: "Barang", category_id: category.id, base_uom_id: uom.id, track_stock: true, created_by: by } });
    const source = await prisma.sysDocType.findFirstOrThrow({ where: { doc_table: "log_stock_receipt" } });
    const day = new Date("2026-11-30T00:00:00Z");
    try {
      const erp = await prisma.logStockTracking.create({ data: { tracking_no: `${tag}-E`, tracking_date: day, item_id: item.id, source_doc_type_id: source.id, source_doc_id: 1, source_no: "SRC/UJI", created_by: by } });
      assert.ok(erp.id < 1_000_000_000, "the ERP numbers its own below 1.000.000.000");
      assert.equal((await prisma.prdTracking.findUniqueOrThrow({ where: { id: erp.id } })).tracking_no, erp.tracking_no);

      const made = await prisma.prdTracking.create({ data: { tracking_no: `${tag}-P`, tracking_date: day, item_id: item.id, source_no: "NG_UJI", created_by: by } });
      assert.ok(made.id >= 1_000_000_000, "Produksi numbers its own from 1.000.000.000");
      const copy = await prisma.logStockTracking.findUniqueOrThrow({ where: { id: made.id } });
      assert.deepEqual([copy.tracking_no, copy.source_no, copy.source_doc_type_id], [made.tracking_no, "NG_UJI", null]);

      // The same number from the other side is refused, as one No. Stok is one stock (W10).
      await assert.rejects(prisma.logStockTracking.create({ data: { tracking_no: made.tracking_no, tracking_date: day, item_id: item.id, source_no: "X", created_by: by } }));

      await prisma.prdTracking.delete({ where: { id: made.id } });
      await prisma.logStockTracking.delete({ where: { id: erp.id } });
      assert.equal(await prisma.logStockTracking.count({ where: { id: made.id } }), 0);
      assert.equal(await prisma.prdTracking.count({ where: { id: erp.id } }), 0);
    } finally {
      await prisma.prdTracking.deleteMany({ where: { item_id: item.id } });
      await prisma.logStockTracking.deleteMany({ where: { item_id: item.id } });
      await prisma.mItem.delete({ where: { id: item.id } });
      await prisma.refUom.delete({ where: { id: uom.id } });
    }
  });
});
