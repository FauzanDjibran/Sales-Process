import assert from "node:assert/strict";
import { test } from "node:test";
import { hasRest, purchaseBillingTile } from "../src/lib/erp/purchasing-overview";
import { deliveryWaitingTile, salesOrderTiles } from "../src/lib/erp/sales-overview";

const today = "2026-12-16";
const order = { customerId: 1, customerLabel: "C1", customerName: "Cust" };
// Only the fields the tiles read; the rest of the source shape does not matter here.
const so = (id: number, deliveryDate: string, qty: number, held: number, delivered: number) =>
  ({ id, salesOrderId: id, salesOrderNo: `SO-${id}`, deliveryDate, qty, held, delivered, itemLabel: "I", itemName: "Item", uomLabel: "PCS", order }) as never;

test("Sales Order tiles list everything open, however far its date (P414)", () => {
  const [toOrder, toSend] = salesOrderTiles(
    [so(1, "2026-12-18", 10, 4, 0), so(2, "2027-03-30", 10, 0, 0), so(3, "2026-12-10", 10, 10, 6), so(4, "2026-12-10", 10, 10, 10)],
    today
  );
  assert.deepEqual(toOrder.rows.map((r) => r.key), ["1", "2"]); // SO 3 and 4 are fully on a DO
  assert.deepEqual(toSend.rows.map((r) => r.key), ["1", "2", "3"]); // SO 4 is delivered
  assert.match(toSend.detail ?? "", /1 SO terlambat/);
  assert.equal(toSend.tone, "t-bad");
});

test("the Delivery Order tile holds late and far ones alike (P414)", () => {
  const doc = (id: number, deliveryDate: string) => ({ id, doNo: `DO-${id}`, deliveryDate, customerId: 1, customerLabel: "C", customerName: "C", warehouseLabel: "G" });
  const line = (id: number, d: string) => ({ id, qty: 5, delivered: 1, itemLabel: "I", itemName: "I", uomLabel: "PCS", doc: doc(id, d) }) as never;
  const tile = deliveryWaitingTile([line(1, "2026-12-15"), line(2, "2026-12-16"), line(3, "2027-03-24")], today);
  assert.equal(tile.value, 3);
  assert.match(tile.detail ?? "", /1 DO terlambat/);
});

test("a receipt line waiting more than seven days warns", () => {
  const l = (rnDate: string) => ({ lineId: 1, receiptNoteId: 1, rnNo: "RN", rnDate, orderId: 1, orderNo: "PO", itemType: "Barang" as const, supplierLabel: "S", supplierName: "S", itemLabel: "I", itemName: "I", uomLabel: "KG", qty: 1 });
  assert.equal(purchaseBillingTile([l("2026-12-15")], today).tone, "t-info");
  assert.equal(purchaseBillingTile([l("2026-12-01")], today).tone, "t-warn");
});

test("dust below four decimals is nothing left (P359)", () => {
  assert.equal(hasRest(1, 0.99999), false);
  assert.equal(hasRest(1, 0.9998), true);
});
