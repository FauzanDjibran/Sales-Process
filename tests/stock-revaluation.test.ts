import test, { after, before, describe } from "node:test";
import assert from "node:assert/strict";

import { createStockRevaluation, getStockRevaluation, stockRevaluationPreview, transitionStockRevaluation, updateStockRevaluation, type StockRevaluationLineInput } from "../src/lib/erp/stock-revaluation";
import { cleanupFiscalYear, cleanupFixtures, disconnect, makeAccount, openFiscalYear, prisma } from "./helpers";
import { makeProductionFixture, type ProductionFixture } from "./production-helpers";

/**
 * The Stock Revaluation (P356): value without quantity. 1.000 of the material at
 * Rp 1.000.000 to start with (average 1.000). A rise and a fall move V and the
 * average and leave Q; Persediaan against Penyesuaian Nilai Persediaan; an empty
 * pool and a value below nothing are refused.
 */

const today = new Date().toISOString().slice(0, 10);
const KEY = "stock_revaluation_account";
let f: ProductionFixture;
let revAcc: number;
let saved: string | undefined;
const ids: number[] = [];

async function make(lines: StockRevaluationLineInput[], note = "koreksi harga pokok") {
  const r = await createStockRevaluation({ revaluation_date: today, note }, lines, f.actor);
  if (r.ok) ids.push(r.id);
  return r;
}
const pool = async (item: number) => {
  const p = await prisma.logStockValuationBalance.findFirst({ where: { item_id: item } });
  return [p?.qty_balance.toNumber() ?? 0, p?.value_balance.toNumber() ?? 0];
};

before(async () => {
  await openFiscalYear();
  f = await makeProductionFixture("SRV");
  revAcc = await makeAccount({ subcategoryLabel: "5.1.9" });
  saved = (await prisma.sysSetting.findUnique({ where: { setting_key: KEY } }))?.setting_value ?? undefined;
  await prisma.sysSetting.upsert({ where: { setting_key: KEY }, update: { setting_value: String(revAcc) }, create: { setting_key: KEY, setting_value: String(revAcc), updated_by: f.actor } });
});

after(async () => {
  await prisma.logStockRevaluationLine.deleteMany({ where: { stock_revaluation_id: { in: ids } } });
  await prisma.logStockRevaluation.deleteMany({ where: { id: { in: ids } } });
  await prisma.auditLog.deleteMany({ where: { entity_key: "log_stock_revaluation", row_id: { in: ids } } });
  if (saved === undefined) await prisma.sysSetting.deleteMany({ where: { setting_key: KEY } });
  else await prisma.sysSetting.update({ where: { setting_key: KEY }, data: { setting_value: saved } });
  await f.teardown();
  await cleanupFixtures();
  await cleanupFiscalYear();
  await disconnect();
});

describe("a value correction", () => {
  test("a reason, a stock item once and a whole non-zero rupiah are required", async () => {
    const noNote = await make([{ item_id: f.material, amount: 1, note: "" }], " ");
    assert.ok(!noNote.ok && noNote.errors.note);
    const twice = await make([{ item_id: f.material, amount: 1, note: "" }, { item_id: f.material, amount: 2, note: "" }]);
    assert.ok(!twice.ok && /baris lain/.test(twice.errors["lines.1.item_id"]));
    const zero = await make([{ item_id: f.material, amount: 0, note: "" }]);
    assert.ok(!zero.ok && zero.errors["lines.0.amount"]);
  });

  test("a rise moves V and the average, never Q: Dr Persediaan / Cr Penyesuaian, the preview the same", async () => {
    const r = await make([{ item_id: f.material, amount: 50_000, note: "" }]);
    assert.ok(r.ok, JSON.stringify(r));
    const preview = await stockRevaluationPreview(r.id, f.actor);
    assert.ok(preview.ok, JSON.stringify(preview));
    if (preview.ok) assert.deepEqual(preview.lines.map((l) => [l.debit, l.credit]), [[50_000, 0], [0, 50_000]]);
    assert.deepEqual(await pool(f.material), [1_000, 1_000_000], "a dry run moves nothing");
    assert.ok((await transitionStockRevaluation(r.id, "post", f.actor)).ok);
    const v = (await getStockRevaluation(r.id))!;
    const j = await prisma.accJournalLine.findMany({ where: { journal_id: v.journalId! }, orderBy: { sequence_no: "asc" } });
    assert.deepEqual(j.map((l) => [l.account_id, l.debit_amount.toNumber(), l.kredit_amount.toNumber()]), [[f.inventoryAcc, 50_000, 0], [revAcc, 0, 50_000]]);
    assert.deepEqual(await pool(f.material), [1_000, 1_050_000]);
    assert.equal(await prisma.logStockLedger.count({ where: { source_no: v.no } }), 0, "the quantity book has no row");
    assert.ok(!(await updateStockRevaluation(r.id, v.header, v.lines, f.actor)).ok, "final");
  });

  test("a fall takes value the other way; one below nothing is refused and posts nothing", async () => {
    const down = await make([{ item_id: f.material, amount: -250_000, note: "" }]);
    assert.ok(down.ok, JSON.stringify(down));
    assert.ok((await transitionStockRevaluation(down.id, "post", f.actor)).ok);
    assert.deepEqual(await pool(f.material), [1_000, 800_000]);
    const tooMuch = await make([{ item_id: f.material, amount: -900_000, note: "" }]);
    assert.ok(tooMuch.ok);
    const t = await transitionStockRevaluation(tooMuch.id, "post", f.actor);
    assert.ok(!t.ok && /negatif/.test(t.errors._form), JSON.stringify(t));
    assert.equal((await getStockRevaluation(tooMuch.id))!.status, "Draft");
    assert.ok((await transitionStockRevaluation(tooMuch.id, "cancel", f.actor, "uji")).ok);
  });

  test("an item the company holds none of is refused", async () => {
    const r = await make([{ item_id: f.product, amount: 1_000, note: "" }]);
    assert.ok(r.ok, JSON.stringify(r));
    const t = await transitionStockRevaluation(r.id, "post", f.actor);
    assert.ok(!t.ok && /kosong/.test(t.errors._form), JSON.stringify(t));
  });
});
