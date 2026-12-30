import test, { after, before, describe } from "node:test";
import assert from "node:assert/strict";

import { issueStock } from "../src/lib/erp/inventory";
import { advanceToStandBy, consumeBucket, decideQcBucket, formPartai, linkTracking, partaiHoldings, startProcess, produceIntoBucket, sendInTransit, transferBucket } from "../src/lib/erp/production-ledger";
import { uncostedPeriodRefusal } from "../src/lib/erp/production-close";
import { productionBooksReconcile, productionCardEntriesPage, productionCardReport, productionLots, traceReport, wipBalanceReport } from "../src/lib/erp/production-report";
import { partaiCards, partaiEntries, productionValueCards, productionValueEntries, wipValueReport } from "../src/lib/erp/production-value-report";
import { cleanupFiscalYear, cleanupFixtures, disconnect, openFiscalYear, prisma } from "./helpers";
import { makeProductionFixture, sourceOf, type ProductionFixture, enterProduction } from "./production-helpers";

/**
 * The production reports (R18): Saldo Produksi as of a date from the ledger,
 * Kartu Produksi netted per document, Telusur Produksi for a lot; and the year-end guard
 * that reads the same ledger (R28).
 */

const today = new Date().toISOString().slice(0, 10);
const date = new Date(`${today}T00:00:00Z`);
const yesterday = new Date(date.getTime() - 86_400_000).toISOString().slice(0, 10);
let f: ProductionFixture;
const only = () => ({ unitIds: [f.wsA], itemIds: [] as number[], partaiIds: [] as number[], auxiliary: false });
const filter = () => ({ unitIds: [] as number[], itemIds: [f.material], lotIds: [] as number[] });

before(async () => {
  await openFiscalYear();
  f = await makeProductionFixture("RP");
  const s = await sourceOf("log_stock_issue", "SI-RP");
  await prisma.$transaction(async (tx) => {
    const { cost } = await issueStock(tx, { itemId: f.material, warehouseId: f.warehouse, lotId: f.lot, baseQty: 500, date, source: s, actorId: f.actor });
    await enterProduction(tx, { lotId: f.lot, itemId: f.material, unitId: f.wsA, baseQty: 500, value: cost, date, source: s, actorId: f.actor });
  });
});

after(async () => {
  await f.teardown();
  await cleanupFixtures();
  await cleanupFiscalYear();
  await disconnect();
});

describe("Saldo Produksi", () => {
  test("reads the ledger as of a date, per unit and lot", async () => {
    const rows = await wipBalanceReport(today, only());
    assert.deepEqual(rows.map((r) => [r.unit.id, r.item.label, r.qty, r.partai]), [[f.wsA, f.key("BAHAN"), 500, null]]);
    assert.deepEqual(await wipBalanceReport(today, { ...only(), itemIds: [f.product] }), []);
    assert.deepEqual(await wipBalanceReport(yesterday, only()), [], "nothing was in production yesterday");
    assert.ok(await productionBooksReconcile());
  });
});

describe("Kartu Produksi", () => {
  test("a Unit, narrowed to an item: what came in over the period, its opening and its closing", async () => {
    const { cards } = await productionCardReport("unit", filter(), { from: today, to: today });
    assert.deepEqual(cards.map((c) => [c.id, c.entryCount, c.figures.map((x) => [x.uomLabel, x.opening, x.totalIn, x.totalOut, x.closing])]), [[f.wsA, 1, [["GR", 0, 500, 0, 500]]]]);
    const { entries } = await productionCardEntriesPage("unit", f.wsA, filter(), { from: today, to: today }, null);
    assert.deepEqual(entries.map((e) => [e.text, e.process, e.crossed, e.stages.Preparation]), [["Dari gudang", "", 500, 500]]);
  });

  test("a No. Stok typed in any case; one that does not exist names nothing", async () => {
    const lotNo = (await prisma.logStockTracking.findUniqueOrThrow({ where: { id: f.lot } })).tracking_no;
    assert.deepEqual(await productionLots([lotNo.toLowerCase()]), [{ id: f.lot, no: lotNo, first: today }]);
    assert.deepEqual(await productionLots(["TIDAK-ADA"]), []);
  });
});

describe("Telusur Produksi", () => {
  test("a lot no execution made names its origin and where it is now", async () => {
    const lotNo = (await prisma.logStockTracking.findUniqueOrThrow({ where: { id: f.lot } })).tracking_no;
    const trace = await traceReport(lotNo);
    const start = trace!.start.find((n) => n.lotId === f.lot)!;
    assert.ok(start.origin);
    assert.deepEqual(start.now!.production.map((p) => p.qty), [500]);
    assert.equal(await traceReport("TIDAK-ADA"), null);
  });
});

describe("Saldo Produksi with a backdated movement", () => {
  test("counts it from its own date, and today holds both", async () => {
    const s = await sourceOf("log_stock_issue", "SI-RP-2");
    await prisma.$transaction(async (tx) => {
      const { cost } = await issueStock(tx, { itemId: f.material, warehouseId: f.warehouse, lotId: f.lot, baseQty: 10, date, source: s, actorId: f.actor });
      await enterProduction(tx, { lotId: f.lot, itemId: f.material, unitId: f.wsA, baseQty: 10, value: cost, date: new Date(`${yesterday}T00:00:00Z`), source: s, actorId: f.actor });
    });
    assert.deepEqual((await wipBalanceReport(yesterday, only())).map((r) => r.qty), [10]);
    assert.deepEqual((await wipBalanceReport(today, only())).map((r) => r.qty), [510]);
  });
});

describe("Kartu Produksi reads moves off the stage columns", () => {
  const range = { from: yesterday, to: today };
  const page = (kind: "unit" | "item" | "lot", id: number) => productionCardEntriesPage(kind, id, kind === "unit" ? filter() : { unitIds: [], itemIds: [], lotIds: [] }, range, null);

  test("a stage move crosses nothing; a move between Units is out of one and into the other", async () => {
    const bucket = await prisma.prdBalance.findFirstOrThrow({ where: { tracking_id: f.lot, unit_id: f.wsA } });
    const work = await sourceOf("prd_assign", "ASG-RP");
    const push = await sourceOf("prd_transfer", "PSH-RP");
    await prisma.$transaction(async (tx) => {
      const { toBucketId } = await advanceToStandBy(tx, { bucketId: bucket.id, baseQty: 200, date, source: work, actorId: f.actor });
      await transferBucket(tx, { bucketId: toBucketId, baseQty: 150, date, source: push, actorId: f.actor, toUnitId: f.wsB });
    });
    const { cards } = await productionCardReport("unit", filter(), range);
    assert.deepEqual(
      new Map(cards.map((c) => [c.label, c.figures.map((x) => [x.opening, x.totalIn, x.totalOut, x.closing])])),
      new Map([
        [f.key("WSA"), [[0, 510, 150, 360]]],
        [f.key("WSB"), [[0, 150, 0, 150]]],
      ])
    );
    for (const c of cards) {
      const rows = await wipBalanceReport(today, { ...only(), unitIds: [c.id] });
      for (const stage of ["Preparation", "Working", "QcCheck", "StandBy", "InTransit"] as const) {
        assert.equal(rows.filter((r) => r.stage === stage).reduce((s, r) => s + r.qty, 0), c.figures[0].stageClosing[stage], "each stage closes on Saldo Produksi");
      }
    }
    // A row is one place: a stage move is out of one and into the other.
    assert.deepEqual((await page("unit", f.wsA)).entries.map((e) => [e.text, e.crossed, e.stage, e.qty]), [
      ["Dari gudang", 10, "Preparation", 10],
      ["Dari gudang", 500, "Preparation", 500],
      ["Pindah tahap", 0, "Preparation", -200],
      ["Pindah tahap", 0, "StandBy", 200],
      [`Ke ${f.key("WSB")}`, -150, "StandBy", -150],
    ]);
    assert.deepEqual((await page("unit", f.wsB)).entries.map((e) => [e.text, e.crossed]), [[`Dari ${f.key("WSA")}`, 150]]);
  });

  test("an item and a No. Stok read across Units, a row in each; a page resumes after its cursor", async () => {
    for (const [kind, id] of [["item", f.material], ["lot", f.lot]] as const) {
      const { cards } = await productionCardReport(kind, { unitIds: [], itemIds: kind === "item" ? [id] : [], lotIds: kind === "lot" ? [id] : [] }, range);
      assert.deepEqual(cards.map((c) => [c.id, c.entryCount, c.figures.map((x) => [x.opening, x.closing])]), [[id, 6, [[0, 510]]]]);
      const { entries } = await page(kind, id);
      assert.deepEqual(entries.slice(4).map((e) => [e.unitLabel, e.crossed]), [[f.key("WSA"), -150], [f.key("WSB"), 150]]);
      const rest = await productionCardEntriesPage(kind, id, { unitIds: [], itemIds: [], lotIds: [] }, range, { date: entries[3].date, id: entries[3].id });
      assert.deepEqual(rest.entries.map((e) => e.id), entries.slice(4).map((e) => e.id));
      if (kind === "lot") assert.equal(cards[0].lot!.now.length, 3, "Persiapan and Stand By at A, Persiapan at B");
    }
  });

  test("what a document consumed and did not produce is the Unit's Keluar", async () => {
    const bucket = await prisma.prdBalance.findFirstOrThrow({ where: { tracking_id: f.lot, unit_id: f.wsB, stage: "Preparation" } });
    const work = await sourceOf("prd_assign", "ASG-RP-2", 900_500_000);
    const child = await prisma.prdTracking.create({
      data: {
        tracking_no: f.key("ANAK"),
        item_id: f.product,
        tracking_date: new Date(),
        source_no: "ASG-RP-2",
        created_by: f.actor,
      },
    });
    await prisma.$transaction(async (tx) => {
      // Mulai Proses and the Assign in one go, so the document is one subject of the card.
      const started = await startProcess(tx, { bucketId: bucket.id, baseQty: 100, date, source: work, actorId: f.actor });
      const taken = await consumeBucket(tx, { bucketId: started.toBucketId, baseQty: 100, date, source: work, actorId: f.actor });
      await produceIntoBucket(tx, { lotId: child.id, itemId: f.product, unitId: f.wsB, lineId: taken.lineId, afterStepId: taken.stepId!, partaiId: null, jobId: null, baseQty: 97, value: taken.value, date, source: work, actorId: f.actor });
    });
    const all = { unitIds: [f.wsB], itemIds: [], lotIds: [] };
    const { cards } = await productionCardReport("unit", all, range);
    assert.deepEqual(cards[0].figures.map((x) => [x.opening, x.totalIn, x.totalOut, x.closing]), [[0, 150, 3, 147]], "what the Assign lost is Keluar");
    const { entries } = await productionCardEntriesPage("unit", f.wsB, all, range, null);
    assert.deepEqual(entries.map((e) => [e.lotNo === f.key("ANAK"), e.crossed]), [[false, 150], [false, 0], [false, 0], [true, 0]]);
    // An item filter sees only the product made, as Masuk.
    const narrowed = await productionCardReport("unit", { ...all, itemIds: [f.product] }, range);
    assert.deepEqual(narrowed.cards[0].figures.map((x) => [x.totalIn, x.totalOut, x.closing]), [[97, 0, 97]]);
  });

  test("goods Dalam Perjalanan stay at the sender", async () => {
    const bucket = await prisma.prdBalance.findFirstOrThrow({ where: { tracking_id: f.lot, unit_id: f.wsA, stage: "StandBy" } });
    const bstb = await sourceOf("prd_transfer", "BST-RP", 900_600_000);
    await prisma.$transaction((tx) => sendInTransit(tx, { bucketId: bucket.id, baseQty: 20, date, source: bstb, doc: bstb, actorId: f.actor }));
    const rows = await wipBalanceReport(today, only());
    assert.deepEqual(rows.filter((r) => r.stage === "InTransit").map((r) => r.qty), [20]);
    const sent = (await page("unit", f.wsA)).entries.slice(-2);
    assert.deepEqual(sent.map((e) => [e.text, e.crossed, e.stage, e.qty]), [["Pindah tahap", 0, "StandBy", -20], ["Pindah tahap", 0, "InTransit", 20]]);
    const { cards } = await productionCardReport("unit", filter(), range);
    assert.deepEqual(cards.find((c) => c.id === f.wsA)!.figures.map((x) => [x.totalIn, x.totalOut]), [[510, 150]], "a stage move does not cross the Unit's border");
  });
});

describe("the value reports (P436)", () => {
  test("a Grading reads as its charge, then its loss with the BJL apart; a QC that failed stays; BJL names its partai but no Job", async () => {
    await prisma.mItem.update({ where: { id: f.byproduct }, data: { is_bjl: true } });
    const [birth, grade, qc] = [await sourceOf("prd_line_transfer", "TRL-RP", 900_700_000), await sourceOf("prd_grading", "NG-RP", 900_700_001), await sourceOf("prd_qc_check", "QCK-RP", 900_700_002)];
    const lot = (no: string, item: number) => prisma.prdTracking.create({ data: { tracking_no: f.key(no), item_id: item, tracking_date: date, source_no: "NG-RP", created_by: f.actor } });
    const [raw, good, waste] = [await lot("PRAW", f.material), await lot("PGOOD", f.product), await lot("PBJL", f.byproduct)];
    const partai = await prisma.$transaction(async (tx) => {
      const by = { date, actorId: f.actor };
      const p = await formPartai(tx, { lineId: f.line, unitLabel: f.key("WSA"), source: birth, ...by });
      const born = await produceIntoBucket(tx, { lotId: raw.id, itemId: f.material, unitId: f.wsA, lineId: f.line, afterStepId: null, partaiId: p.id, jobId: null, baseQty: 100, value: 1_000, source: birth, ...by });
      const taken = await consumeBucket(tx, { bucketId: born.bucketId, baseQty: 100, source: grade, fromStandBy: true, ...by });
      const made = { unitId: f.wsA, lineId: f.line, afterStepId: null, partaiId: p.id, jobId: null, source: grade, ...by };
      const out = await produceIntoBucket(tx, { ...made, lotId: good.id, itemId: f.product, baseQty: 90, value: taken.value + 80 });
      await produceIntoBucket(tx, { ...made, lotId: waste.id, itemId: f.byproduct, baseQty: 6, value: 0 });
      await linkTracking(tx, { fromBucketId: born.bucketId, fromLotId: raw.id, toLotId: good.id, qty: 90, value: 1_080, source: grade });
      await tx.prdBalance.update({ where: { id: out.bucketId }, data: { stage: "QcCheck" } });
      const check = await tx.prdQcCheck.create({ data: { qc_no: f.key("QCK"), qc_date: date, unit_id: f.wsA, created_by: f.actor } });
      await decideQcBucket(tx, { bucketId: out.bucketId, baseQty: 90, decision: "Return", qcCheckId: check.id, source: qc, ...by });
      return p;
    });
    try {
      const [card] = await partaiCards([partai.id], { from: today, to: today });
      assert.deepEqual([card.no, card.running, card.qty, card.value], [partai.no, true, 90, 1_080], "BJL is not in the quantity the HPP divides by");
      const rows = await partaiEntries(partai.id, today);
      assert.deepEqual(rows.map((r) => [r.source.no, r.text, r.qty, r.value, r.qtyAfter, r.valueAfter]), [
        ["TRL-RP", "Transfer Line", 100, 1_000, 100, 1_000],
        ["NG-RP", "Grading 100 GR", 0, 80, 100, 1_080],
        ["NG-RP", "Susut 4 GR · BJL 6 GR", -10, 0, 90, 1_080],
        ["QCK-RP", "QC tidak lolos 90 GR", 0, 0, 90, 1_080],
      ]);
      const bjl = await prisma.prdBalance.findFirstOrThrow({ where: { tracking_id: waste.id } });
      assert.deepEqual([bjl.partai_id, bjl.job_id, bjl.stage], [partai.id, null, "StandBy"]);
      assert.ok((await partaiHoldings(partai.id)).every((h) => h.lotNo !== f.key("PBJL")), "a checkpoint does not wait for BJL");

      const cards = (await productionValueCards({ itemIds: [f.material, f.product, f.byproduct], lotIds: [] }, { from: today, to: today })).cards;
      assert.ok(!cards.some((c) => c.id === waste.id), "BJL holds no value");
      assert.deepEqual((await productionValueCards({ itemIds: [], lotIds: [waste.id] }, { from: today, to: today })).cards.map((c) => c.no), [f.key("PBJL")], "unless its number is asked for");
      assert.deepEqual(cards.filter((c) => c.id === good.id).map((c) => [c.openingValue, c.valueIn, c.valueOut, c.closingValue, c.entryCount]), [[0, 1_080, 0, 1_080, 2]]);
      assert.deepEqual((await productionValueEntries(good.id, { from: today, to: today })).map((e) => [e.text, e.qty, e.value]), [["Hasil Grading", 90, 1_080], ["QC tidak lolos", 0, 0]]);
      const wip = await wipValueReport(today, { ...only(), partaiIds: [partai.id] });
      assert.deepEqual(wip.map((r) => [r.lotNo, r.qty, r.value, r.qcReturn]), [[f.key("PGOOD"), 90, 1_080, true]]);
      const back = (await traceReport(f.key("PGOOD")))!.backward;
      assert.deepEqual(back.map((n) => [n.lotNo, n.via[0].qty, n.uom]), [[f.key("PRAW"), 100, "GR"]], "an input says what the document took of it, not its share of the output");
    } finally {
      const own = { tracking_id: { in: [raw.id, good.id, waste.id] } };
      await prisma.prdTrackingLink.deleteMany({ where: { from_tracking_id: raw.id } });
      await prisma.prdLedger.deleteMany({ where: own });
      await prisma.prdBalance.deleteMany({ where: own });
      await prisma.prdTracking.deleteMany({ where: { id: { in: [raw.id, good.id, waste.id] } } });
      await prisma.prdQcCheck.deleteMany({ where: { qc_no: f.key("QCK") } });
      await prisma.prdPartai.deleteMany({ where: { id: partai.id } });
    }
  });
});

describe("the year-end guard (R28)", () => {
  test("a period with a production movement refuses until it is costed", async () => {
    const period = await prisma.accFiscalPeriod.findFirstOrThrow({ where: { start_date: { lte: date }, end_date: { gte: date } } });
    assert.match((await uncostedPeriodRefusal(period.fiscal_year_id)) ?? "", /belum ditutup biayanya/);
  });
});
