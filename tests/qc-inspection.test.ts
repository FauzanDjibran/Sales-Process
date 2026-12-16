import test, { after, before, describe } from "node:test";
import assert from "node:assert/strict";

import { createQcInspection, getQcInspection, qcStockChoices, transitionQcInspection, updateQcInspection, type QcInspectionLineInput } from "../src/lib/erp/qc-inspection";
import { cleanupFiscalYear, cleanupFixtures, disconnect, openFiscalYear, prisma, stockIn } from "./helpers";
import { makeProductionFixture, type ProductionFixture } from "./production-helpers";

/**
 * QC Inspection (P391): stock moved from one status to another. 1.000 of the
 * material at Rp 1.000.000, all Tersedia, to start with. A lot may be split over
 * several statuses; quantity, value and the average stay; no journal.
 */

const today = new Date().toISOString().slice(0, 10);
let f: ProductionFixture;
let available: number;
let quarantine: number;
let blocked: number;
const ids: number[] = [];

const row = (over: Partial<QcInspectionLineInput>): QcInspectionLineInput => ({
  item_id: f.material,
  tracking_no: f.key("L1"),
  location_id: null,
  from_stock_status_id: available,
  to_stock_status_id: quarantine,
  book_qty: 1_000,
  base_qty: 1,
  reason: "",
  ...over,
});
async function make(lines: QcInspectionLineInput[]) {
  const r = await createQcInspection({ inspection_date: today, warehouse_id: f.warehouse, inspector: "QC", note: "" }, lines, f.actor);
  if (r.ok) ids.push(r.id);
  return r;
}
async function post(lines: QcInspectionLineInput[]) {
  const r = await make(lines);
  assert.ok(r.ok, JSON.stringify(r));
  const done = await transitionQcInspection(r.id, "post", f.actor);
  assert.ok(done.ok, JSON.stringify(done));
  return (await getQcInspection(r.id))!;
}
const pool = async () => {
  const p = await prisma.logStockValuationBalance.findFirst({ where: { item_id: f.material } });
  return [p?.qty_balance.toNumber() ?? 0, p?.value_balance.toNumber() ?? 0];
};
const byStatus = async () => {
  const rows = await prisma.logStockBalance.findMany({ where: { item_id: f.material, warehouse_id: f.warehouse } });
  const out: Record<number, number> = {};
  for (const r of rows) out[r.stock_status_id] = (out[r.stock_status_id] ?? 0) + r.qty_balance.toNumber();
  return [out[available] ?? 0, out[quarantine] ?? 0, out[blocked] ?? 0];
};

before(async () => {
  await openFiscalYear();
  f = await makeProductionFixture("QCI");
  const id = async (label: string) => (await prisma.sysStockStatus.findUniqueOrThrow({ where: { status_label: label } })).id;
  [available, quarantine, blocked] = [await id("TERSEDIA"), await id("KARANTINA"), await id("DIBLOKIR")];
});

after(async () => {
  await prisma.logQcInspectionLine.deleteMany({ where: { qc_inspection_id: { in: ids } } });
  await prisma.logQcInspection.deleteMany({ where: { id: { in: ids } } });
  await prisma.auditLog.deleteMany({ where: { entity_key: "log_qc_inspection", row_id: { in: ids } } });
  await f.teardown();
  await cleanupFixtures();
  await cleanupFiscalYear();
  await disconnect();
});

describe("what a line may take", () => {
  test("the same status, more than the stock across lines, the same target twice and stock not held are refused", async () => {
    const same = await make([row({ to_stock_status_id: available })]);
    assert.ok(!same.ok && /sama dengan status sekarang/.test(same.errors["lines.0.to_stock_status_id"]));
    const over = await make([row({ base_qty: 700 }), row({ base_qty: 400, to_stock_status_id: blocked })]);
    assert.ok(!over.ok && /Melebihi stok/.test(over.errors["lines.1.base_qty"]), JSON.stringify(over));
    const twice = await make([row({ base_qty: 100 }), row({ base_qty: 100 })]);
    assert.ok(!twice.ok && /baris lain/.test(twice.errors["lines.1.to_stock_status_id"]));
    const none = await make([row({ from_stock_status_id: blocked })]);
    assert.ok(!none.ok && /habis/.test(none.errors["lines.0.base_qty"]), JSON.stringify(none));
    const decimals = await make([row({ base_qty: 1.23456 })]);
    assert.ok(!decimals.ok && /4 angka desimal/.test(decimals.errors["lines.0.base_qty"]));
  });

  test("a bucket that moved since it was picked refuses at Posting, and Batalkan asks a reason", async () => {
    const r = await make([row({ base_qty: 10 })]);
    assert.ok(r.ok, JSON.stringify(r));
    await stockIn(f.material, f.warehouse, f.key("L1"), 100, 100_000);
    const a = await transitionQcInspection(r.id, "post", f.actor);
    assert.ok(!a.ok && /berubah dari 1.000 menjadi 1.100/.test(a.errors._form), JSON.stringify(a));
    assert.ok(!(await transitionQcInspection(r.id, "cancel", f.actor, " ")).ok);
    assert.ok((await transitionQcInspection(r.id, "cancel", f.actor, "pilih ulang")).ok);
  });
});

describe("Posting moves the status only", () => {
  test("one lot split over two statuses: quantity and value stay, no journal", async () => {
    assert.deepEqual(await pool(), [1_100, 1_100_000]);
    const v = await post([row({ book_qty: 1_100, base_qty: 600 }), row({ book_qty: 1_100, base_qty: 300, to_stock_status_id: blocked, reason: "rusak" })]);
    assert.equal(v.status, "Posted");
    assert.deepEqual(await byStatus(), [200, 600, 300]);
    assert.deepEqual(await pool(), [1_100, 1_100_000], "the pool is untouched");
    const type = await prisma.sysDocType.findFirstOrThrow({ where: { doc_table: "log_qc_inspection" } });
    assert.equal(await prisma.accJournal.count({ where: { source_doc_type_id: type.id, source_doc_id: v.id } }), 0);
    const moved = await prisma.logStockValuationLedger.aggregate({ where: { source_doc_type_id: type.id, source_doc_id: v.id }, _sum: { value_change: true, qty_change: true } });
    assert.deepEqual([moved._sum.value_change?.toNumber(), moved._sum.qty_change?.toNumber()], [0, 0]);
    const costs = await prisma.logQcInspectionLine.findMany({ where: { qc_inspection_id: v.id }, orderBy: { line_no: "asc" } });
    assert.deepEqual(costs.map((c) => c.base_cost_amount.toNumber()), [600_000, 300_000]);
    assert.ok(!(await updateQcInspection(v.id, v.header, v.lines, f.actor)).ok, "final");
  });

  test("Karantina back to Tersedia whole; the choices show each status apart", async () => {
    const choices = await qcStockChoices(f.warehouse);
    assert.deepEqual(choices.rows.map((r) => [r.stock_status_id, r.book_qty]).sort(), [[available, 200], [quarantine, 600], [blocked, 300]].sort());
    await post([row({ from_stock_status_id: quarantine, to_stock_status_id: available, book_qty: 600, base_qty: 600 })]);
    assert.deepEqual(await byStatus(), [800, 0, 300]);
    assert.deepEqual(await pool(), [1_100, 1_100_000]);
  });
});
