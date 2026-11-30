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
    assert.equal(CONNECT.length, 9);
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
