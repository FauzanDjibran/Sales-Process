import test, { after, before, describe } from "node:test";
import assert from "node:assert/strict";

import {
  createStockIssue,
  getStockIssue,
  stockIssuePreview,
  transitionStockIssue,
  updateStockIssue,
  type StockIssueHeaderInput,
  type StockIssueLineInput,
} from "../src/lib/erp/stock-issue";
import { cleanupFiscalYear, cleanupFixtures, disconnect, openFiscalYear, prisma, stockIn } from "./helpers";
import { makeProductionFixture, takeIn, type ProductionFixture } from "./production-helpers";
import { firstProductionUnit } from "../src/lib/erp/production-master";
import { deliver } from "../src/lib/erp/handover";

/**
 * The Stock Issue (P317): material leaves a warehouse lot by lot for a Unit, at
 * the value the stock books release at Kirim, which never changes again. What may
 * be saved; that Kirim needs every line picked in full and a WIP account on the
 * item's category (no fallback, R16); that it writes Dr WIP / Cr Persediaan and
 * the dry run equals it; that the Unit takes in that very value whatever is
 * bought meanwhile; that a message said twice changes nothing.
 */

const today = new Date().toISOString().slice(0, 10);
let f: ProductionFixture;
const ids: number[] = [];

const header = (over: Partial<StockIssueHeaderInput> = {}): StockIssueHeaderInput => ({ purpose: "auxiliary_issue", warehouse_id: f.warehouse, unit_id: f.wsA, line_id: f.line, issue_date: today, note: "", ...over });
const line = (qty: number, picks: { lot: number; qty: number }[], itemId = f.material): StockIssueLineInput => ({
  item_id: itemId,
  qty,
  note: "",
  picks: picks.map((p) => ({ tracking_id: p.lot, location_id: null, qty: p.qty })),
});
async function create(h: StockIssueHeaderInput, lines: StockIssueLineInput[]) {
  const r = await createStockIssue(h, lines, f.actor);
  if (r.ok) ids.push(r.id);
  return r;
}

before(async () => {
  await openFiscalYear();
  f = await makeProductionFixture("SI");
});

after(async () => {
  await prisma.logStockIssueTracking.deleteMany({ where: { line: { stock_issue_id: { in: ids } } } });
  await prisma.logStockIssueLine.deleteMany({ where: { stock_issue_id: { in: ids } } });
  await prisma.logStockIssue.deleteMany({ where: { id: { in: ids } } });
  await prisma.auditLog.deleteMany({ where: { entity_key: "log_stock_issue", row_id: { in: ids } } });
  await f.teardown();
  await cleanupFixtures();
  await cleanupFiscalYear();
  await disconnect();
});

describe("a Stock Issue is checked before it is saved", () => {
  test("it names a warehouse, a unit and items picked within their quantity", async () => {
    const r = await create(header({ unit_id: null }), [line(10, [{ lot: f.lot, qty: 11 }])]);
    assert.ok(!r.ok);
    if (!r.ok) {
      assert.match(r.errors.unit_id, /Unit/);
      assert.match(r.errors["lines.0.picks"], /melebihi/);
    }
  });

  test("a Draft may be picked in part; Kirim needs it in full", async () => {
    const r = await create(header(), [line(10, [{ lot: f.lot, qty: 4 }])]);
    assert.ok(r.ok, JSON.stringify(r));
    const p = await transitionStockIssue(r.id, "submit", f.actor);
    assert.ok(!p.ok && /Pilih lot sampai penuh/.test(p.errors._form));
    assert.ok((await transitionStockIssue(r.id, "cancel", f.actor, "uji")).ok);
  });
});

describe("Kirim moves the goods and freezes their value (P317)", () => {
  test("a category without a WIP account is refused by name (R16)", async () => {
    const r = await create(header(), [line(300, [{ lot: f.lot, qty: 300 }])]);
    assert.ok(r.ok, JSON.stringify(r));
    ids.push(r.id);
    await prisma.accItemCategoryAccount.update({ where: { category_id: f.category }, data: { wip_account_id: null } });
    try {
      const p = await transitionStockIssue(r.id, "submit", f.actor);
      assert.ok(!p.ok && /Account WIP/.test(p.errors._form));
    } finally {
      await prisma.accItemCategoryAccount.update({ where: { category_id: f.category }, data: { wip_account_id: f.wipAcc } });
    }
    const updated = await updateStockIssue(r.id, header(), [line(300, [{ lot: f.lot, qty: 300 }])], f.actor);
    assert.ok(updated.ok);
  });

  test("the preview is the journal Kirim writes: Dr WIP / Cr Persediaan at moving average; the Unit holds nothing yet", async () => {
    const id = ids.at(-1)!;
    const preview = await stockIssuePreview(id, f.actor);
    assert.ok(preview.ok, JSON.stringify(preview));
    if (preview.ok) assert.deepEqual(preview.lines.map((l) => [l.debit, l.credit]), [[300_000, 0], [0, 300_000]]);
    assert.equal((await getStockIssue(id))!.status, "Draft");
    assert.equal(await prisma.prdReceipt.count({ where: { lines: { some: { tracking_id: f.lot } } } }), 0, "a dry run makes no Production Receipt");
    assert.ok((await transitionStockIssue(id, "submit", f.actor)).ok);
    const v = (await getStockIssue(id))!;
    assert.equal(v.status, "InTransit");
    assert.equal(v.cost, 300_000);
    assert.equal(v.lines[0].unitCost, 1_000, "derived, not stored");
    const lines = await prisma.accJournalLine.findMany({ where: { journal_id: v.journalId! }, orderBy: { sequence_no: "asc" } });
    assert.deepEqual(lines.map((l) => [l.account_id, l.debit_amount.toNumber(), l.kredit_amount.toNumber()]), [[f.wipAcc, 300_000, 0], [f.inventoryAcc, 0, 300_000]]);
    assert.equal((await prisma.logStockBalance.findFirstOrThrow({ where: { tracking_id: f.lot } })).qty_balance.toNumber(), 700);
    assert.equal(await prisma.prdLedger.count({ where: { tracking_id: f.lot } }), 0, "nothing in the Unit before Terima");
    assert.match(v.issueNo, /^BSTB_.+_\d{6}_\d{5}$/);
    assert.ok(!(await transitionStockIssue(id, "cancel", f.actor, "x")).ok, "Batalkan is for a Draft");
  });

  test("a purchase in between moves the average, not what the Unit takes in (Goods-Movement-Plan §6.1)", async () => {
    const id = ids.at(-1)!;
    const no = (await getStockIssue(id))!.issueNo;
    await stockIn(f.material, f.warehouse, f.key("L2"), 700, 2_100_000);
    const got = await takeIn(no, f.actor);
    assert.ok(got.ok, JSON.stringify(got));
    const v = (await getStockIssue(id))!;
    assert.deepEqual([v.status, v.receivedAt, v.cost], ["Received", today, 300_000]);
    const bucket = await prisma.prdBalance.findFirstOrThrow({ where: { tracking_id: f.lot, unit_id: f.wsA } });
    assert.deepEqual([bucket.qty_balance.toNumber(), bucket.value_balance.toNumber()], [300, 300_000], "the frozen value");
    assert.deepEqual([bucket.stage, bucket.partai_id, bucket.job_id], ["Preparation", null, null], "a Unit's balance, not a partai's contents");
    const pool = await prisma.logStockValuationBalance.findFirstOrThrow({ where: { item_id: f.material } });
    assert.deepEqual([pool.qty_balance.toNumber(), pool.value_balance.toNumber()], [1_400, 2_800_000]);
    assert.ok(!(await takeIn(no, f.actor)).ok, "Terima once");
  });

  test("a message said twice changes nothing, and one nobody sent is refused", async () => {
    const id = ids.at(-1)!;
    const issue = (await getStockIssue(id))!;
    const before = await prisma.prdLedger.count({ where: { tracking_id: f.lot } });
    const receipt = await prisma.prdReceipt.findFirstOrThrow({ where: { shipment: { issue_no: issue.issueNo } } });
    await prisma.$transaction(async (tx) => {
      await deliver(tx, { type: "IssueReceived", no: issue.issueNo, receiptNo: receipt.receipt_no, date: today }, f.actor);
      await deliver(tx, { type: "IssueSent", no: issue.issueNo, purpose: "auxiliary_issue", date: today, unitCode: "?", unitLabel: "?", lineCode: null, warehouseCode: "?", warehouseName: "?", note: null, lines: [] }, f.actor);
    });
    assert.equal(await prisma.connectLogStockIssue.count({ where: { issue_no: issue.issueNo } }), 1);
    assert.equal(await prisma.prdReceipt.count({ where: { shipment: { issue_no: issue.issueNo } } }), 1);
    assert.equal(await prisma.prdLedger.count({ where: { tracking_id: f.lot } }), before);
    await assert.rejects(prisma.$transaction((tx) => deliver(tx, { type: "IssueReceived", no: "BSTB_TIDAK_ADA", receiptNo: "PRC_TIDAK_ADA", date: today }, f.actor)), /tidak ditemukan/);
  });

  test("short stock is refused, and a posted issue is final", async () => {
    const r = await create(header(), [line(800, [{ lot: f.lot, qty: 800 }])]);
    assert.ok(!r.ok || !(await transitionStockIssue(r.id, "submit", f.actor)).ok, "only 700 left in the lot");
    const posted = ids[ids.length - (r.ok ? 2 : 1)];
    assert.ok(!(await updateStockIssue(posted, header(), [line(1, [{ lot: f.lot, qty: 1 }])], f.actor)).ok);
    assert.ok(!(await transitionStockIssue(posted, "cancel", f.actor, "x")).ok);
  });
});

describe("a purpose without a Unit charges an expense and nobody receives it (P324)", () => {
  for (const [purpose, key] of [["disposal", "stock_disposal_account"], ["sample", "stock_sample_account"]] as const) {
    test(purpose, async () => {
      const noNote = await create(header({ purpose, unit_id: null }), [line(1, [{ lot: f.lot, qty: 1 }])]);
      assert.ok(!noNote.ok && /wajib diisi/.test(noNote.errors.note));
      const r = await create(header({ purpose, unit_id: f.wsA, note: "uji" }), [line(5, [{ lot: f.lot, qty: 5 }])]);
      assert.ok(r.ok, JSON.stringify(r));
      assert.match(r.issueNo, /^SIS\/\d{4}\/\d{2}\/\d{4}$/);
      const before = await prisma.sysSetting.findUnique({ where: { setting_key: key } });
      const map = (value: string | null) =>
        prisma.sysSetting.upsert({ where: { setting_key: key }, update: { setting_value: value }, create: { setting_key: key, setting_value: value, updated_by: f.actor } });
      try {
        await map(null);
        const unmapped = await transitionStockIssue(r.id, "submit", f.actor);
        assert.ok(!unmapped.ok && /Account Mapping/.test(unmapped.errors._form));
        await map(String(f.scrapAcc));
        const preview = await stockIssuePreview(r.id, f.actor);
        assert.ok(preview.ok, JSON.stringify(preview));
        assert.equal((await getStockIssue(r.id))!.status, "Draft", "a dry run writes nothing");
        const done = await transitionStockIssue(r.id, "submit", f.actor);
        assert.ok(done.ok, JSON.stringify(done));
      } finally {
        if (before) await map(before.setting_value);
        else await prisma.sysSetting.delete({ where: { setting_key: key } });
      }
      const v = (await getStockIssue(r.id))!;
      assert.deepEqual([v.status, v.header.unit_id, v.cost > 0], ["Posted", null, true]);
      const lines = await prisma.accJournalLine.findMany({ where: { journal_id: v.journalId! }, orderBy: { sequence_no: "asc" } });
      assert.deepEqual(lines.map((l) => [l.account_id, l.debit_amount.toNumber(), l.kredit_amount.toNumber()]), [[f.scrapAcc, v.cost, 0], [f.inventoryAcc, 0, v.cost]]);
      assert.equal(await prisma.connectLogStockIssue.count({ where: { issue_no: v.issueNo } }), 0, "nothing sent to Produksi");
      assert.ok(!(await transitionStockIssue(r.id, "cancel", f.actor, "x")).ok, "final");
    });
  }
});

describe("which Unit takes what", () => {
  test("material enters at the first Unit of its Line's routing; bahan penolong at any Unit", async () => {
    // The fixture's Line, made a Persiapan one, starts at Unit B (P433).
    const refused = await create(header({ purpose: "production_issue", unit_id: f.wsB }), [line(1, [{ lot: f.lot, qty: 1 }])]);
    assert.ok(!refused.ok && /line Persiapan/.test(refused.errors.line_id), "a Lanjutan line takes no bahan from the warehouse");
    await prisma.prdLine.update({ where: { id: f.line }, data: { line_type: "Start" } });
    await prisma.prdRoutingStep.create({ data: { routing_id: f.lineRouting, seq: 1, unit_id: f.wsB } });
    try {
      const wrong = await create(header({ purpose: "production_issue", unit_id: f.wsA }), [line(1, [{ lot: f.lot, qty: 1 }])]);
      assert.ok(!wrong.ok && /Unit pertama routing/.test(wrong.errors.unit_id));
      // Bahan ke Produksi names the Line its goods are for (Line-Rate-Plan §3.2).
      const noLine = await create(header({ purpose: "production_issue", line_id: null }), [line(1, [{ lot: f.lot, qty: 1 }])]);
      assert.ok(!noLine.ok && /Pilih Line Produksi/.test(noLine.errors.line_id));
      const aux = await create(header({ unit_id: f.wsA }), [line(1, [{ lot: f.lot, qty: 1 }])]);
      assert.ok(aux.ok, "bahan penolong goes to any Unit");
      await transitionStockIssue(aux.id, "cancel", f.actor, "uji");
      const right = await create(header({ purpose: "production_issue", unit_id: f.wsB }), [line(1, [{ lot: f.lot, qty: 1 }])]);
      assert.ok(right.ok, JSON.stringify(right));
      await transitionStockIssue(right.id, "cancel", f.actor, "uji");
      await prisma.mItem.update({ where: { id: f.material }, data: { is_bjl: true } });
      const bjl = await create(header({ purpose: "production_issue", unit_id: f.wsB }), [line(1, [{ lot: f.lot, qty: 1 }])]);
      await prisma.mItem.update({ where: { id: f.material }, data: { is_bjl: false } });
      assert.ok(!bjl.ok && /BJL/.test(JSON.stringify(bjl.errors)), "BJL never comes back as bahan");
    } finally {
      await prisma.prdRoutingStep.deleteMany({ where: { routing_id: f.lineRouting } });
    }
  });

  test("goods to be worked enter as their first partai, numbered as the No. Stok, with their Sejak (P433)", async () => {
    await prisma.prdRoutingStep.create({ data: { routing_id: f.lineRouting, seq: 1, unit_id: f.wsB } });
    try {
      const first = (await firstProductionUnit(f.line))!;
      const r = await create(header({ purpose: "production_issue", unit_id: first }), [line(2, [{ lot: f.lot, qty: 2 }])]);
      assert.ok(r.ok, JSON.stringify(r));
      ids.push(r.id);
      assert.ok((await transitionStockIssue(r.id, "submit", f.actor)).ok);
      assert.ok((await takeIn(r.issueNo, f.actor)).ok);
      const bucket = await prisma.prdBalance.findFirstOrThrow({ where: { tracking_id: f.lot, unit_id: first }, include: { partai: true, tracking: true } });
      assert.deepEqual([bucket.partai?.partai_no, bucket.job_id, bucket.line_id], [bucket.tracking.tracking_no, null, f.line], "a partai and no No. Job yet");
      assert.equal(bucket.entered_at?.toISOString().slice(0, 10), today, "Sejak is the day it entered");
      const aux = await prisma.prdBalance.findFirstOrThrow({ where: { tracking_id: f.lot, unit_id: f.wsA, auxiliary: true } });
      assert.deepEqual([aux.job_id, aux.partai_id, aux.line_id], [null, null, null], "bahan penolong takes none of them");
    } finally {
      await prisma.prdRoutingStep.deleteMany({ where: { routing_id: f.lineRouting } });
    }
  });

  test("a Draft that changes its Unit takes that Unit's number", async () => {
    const r = await create(header(), [line(1, [{ lot: f.lot, qty: 1 }])]);
    assert.ok(r.ok);
    const moved = await updateStockIssue(r.id, header({ unit_id: f.wsB }), [line(1, [{ lot: f.lot, qty: 1 }])], f.actor);
    assert.ok(moved.ok && moved.issueNo !== r.issueNo);
    await transitionStockIssue(r.id, "cancel", f.actor, "uji");
  });
});
