import { enterProduction as realEnter, startProcess } from "../src/lib/erp/production-ledger";
import { takeInShipment } from "../src/lib/erp/production-receipt";
import { createStockReceipt } from "../src/lib/erp/stock-receipt";
import { cleanupStock, makeAccount, prisma, stockIn, systemUserId } from "./helpers";

/**
 * A production fixture (P200): a category with its own Persediaan and WIP
 * accounts, a material and two products, a warehouse, two units and a
 * stock lot of the material.
 * Everything is the test's own and goes in `teardown`.
 */
export type ProductionFixture = {
  actor: number;
  category: number;
  inventoryAcc: number;
  wipAcc: number;
  scrapAcc: number;
  uom: number;
  material: number;
  product: number;
  byproduct: number;
  warehouse: number;
  wsA: number;
  wsB: number;
  /** 1.000 base units of the material at Rp 1.000.000. */
  lot: number;
  /** The fixture's own Lanjutan Line and its one routing (P433). */
  line: number;
  lineRouting: number;
  key: (s: string) => string;
  teardown: () => Promise<void>;
};

export async function makeProductionFixture(tag: string): Promise<ProductionFixture> {
  const actor = await systemUserId();
  const stamp = `${tag}${Date.now() % 1_000_000}`;
  const key = (s: string) => `T${s}-${stamp}`.toUpperCase();
  const inventoryAcc = await makeAccount({ subcategoryLabel: "1.1.5" });
  const wipAcc = await makeAccount({ subcategoryLabel: "1.1.5" });
  const scrapAcc = await makeAccount({ subcategoryLabel: "5.1.9" });
  const category = (
    await prisma.sysItemCategory.create({
      data: { category_code: `test.${key("CAT")}`, category_label: key("CAT"), category_name: "Kategori Uji Produksi", item_type: "Barang", created_by: actor },
    })
  ).id;
  await prisma.accItemCategoryAccount.create({ data: { category_id: category, inventory_account_id: inventoryAcc, cogs_account_id: scrapAcc, wip_account_id: wipAcc, created_by: actor } });
  const uom = (await prisma.refUom.findFirstOrThrow({ where: { uom_label: "GR" } })).id;
  const item = async (label: string) =>
    (
      await prisma.mItem.create({
        data: { item_code: `test.${key(label)}`, item_label: key(label), item_name: label, item_type: "Barang", category_id: category, base_uom_id: uom, track_stock: true, created_by: actor },
      })
    ).id;
  const material = await item("BAHAN");
  const product = await item("PRODUK");
  const byproduct = await item("SISA");
  const warehouse = (await prisma.refWarehouse.create({ data: { warehouse_code: `test.${key("WH")}`, warehouse_label: key("WH"), warehouse_name: "Gudang Uji Produksi", created_by: actor } })).id;
  const ws = async (label: string) =>
    (await prisma.refUnit.create({ data: { unit_code: `test.${key(label)}`, unit_label: key(label), unit_name: label, created_by: actor, steps: { create: [{ seq: 1, process: "Assign" }] } } })).id;
  const wsA = await ws("WSA");
  const wsB = await ws("WSB");
  const lot = await stockIn(material, warehouse, key("L1"), 1_000, 1_000_000);
  const items = [material, product, byproduct];
  const line = (await prisma.prdLine.create({ data: { line_code: `test.${key("FLN")}`, line_label: key("FLN"), line_name: "Line Uji", created_by: actor } })).id;
  const lineRouting = (await prisma.prdRouting.create({ data: { routing_code: `test.${key("FRT")}`, routing_label: key("FRT"), routing_name: "Routing Uji", line_id: line, created_by: actor } })).id;

  return {
    actor,
    category,
    inventoryAcc,
    wipAcc,
    scrapAcc,
    uom,
    material,
    product,
    byproduct,
    warehouse,
    wsA,
    wsB,
    lot,
    line,
    lineRouting,
    key,
    teardown: async () => {
      await cleanupProduction(items);
      await prisma.prdPartai.deleteMany({ where: { line_id: line } });
      await prisma.prdRouting.deleteMany({ where: { line_id: line } });
      await prisma.prdLine.deleteMany({ where: { id: line } });
      await cleanupStock(items);
      await prisma.mItem.deleteMany({ where: { id: { in: items } } });
      await prisma.accItemCategoryAccount.deleteMany({ where: { category_id: category } });
      await prisma.sysItemCategory.deleteMany({ where: { id: category } });
      await prisma.refUnit.deleteMany({ where: { id: { in: [wsA, wsB] } } });
      await prisma.refWarehouse.deleteMany({ where: { id: warehouse } });
    },
  };
}

/** Removes every production book row of fixture items — a test's own teardown. */
export async function cleanupProduction(itemIds: number[]): Promise<void> {
  await cleanupHandovers(itemIds);
  const registered = await prisma.prdTracking.findMany({ where: { item_id: { in: itemIds } }, select: { id: true, tracking_no: true } });
  const lots = registered.map((l) => l.id);
  await prisma.prdTrackingLink.deleteMany({ where: { OR: [{ from_tracking_id: { in: lots } }, { to_tracking_id: { in: lots } }] } });
  await prisma.prdLedger.deleteMany({ where: { item_id: { in: itemIds } } });
  await prisma.prdBalance.deleteMany({ where: { item_id: { in: itemIds } } });
  // What production told the ERP about these goods: the whole posting goes, its moves and costs with it.
  const postings = (await prisma.connectPrdPosting.findMany({ where: { OR: [{ moves: { some: { item_id: { in: itemIds } } } }, { costs: { some: { tracking_no: { in: registered.map((l) => l.tracking_no) } } } }] }, select: { id: true } })).map((p) => p.id);
  await prisma.connectPrdPostingMove.deleteMany({ where: { prd_posting_id: { in: postings } } });
  await prisma.connectPrdPostingCost.deleteMany({ where: { prd_posting_id: { in: postings } } });
  await prisma.connectPrdPosting.deleteMany({ where: { id: { in: postings } } });
  // Transfer Lines of these goods, and every partai born from them (P433).
  const moved = await prisma.prdLineTransfer.findMany({ where: { lines: { some: { item_id: { in: itemIds } } } }, select: { id: true, partai_id: true } });
  await prisma.auditLog.deleteMany({ where: { entity_key: "prd_line_transfer", row_id: { in: moved.map((m) => m.id) } } });
  await prisma.prdLineTransfer.deleteMany({ where: { id: { in: moved.map((m) => m.id) } } });
  // The Plannings that ordered them (P437).
  const plans = (await prisma.prdSpreadPlan.findMany({ where: { orders: { some: { boxes: { some: { item_id: { in: itemIds } } } } } }, select: { id: true } })).map((p) => p.id);
  await prisma.auditLog.deleteMany({ where: { entity_key: "prd_spread_plan", row_id: { in: plans } } });
  await prisma.prdSpreadPlan.deleteMany({ where: { id: { in: plans } } });
  await prisma.prdJob.deleteMany({ where: { tracking_id: { in: lots } } });
  await prisma.prdTracking.deleteMany({ where: { id: { in: lots } } });
  await prisma.prdPartai.deleteMany({ where: { OR: [{ id: { in: moved.flatMap((m) => (m.partai_id ? [m.partai_id] : [])) } }, ...registered.flatMap((l) => [{ partai_no: l.tracking_no }, { partai_no: { startsWith: `${l.tracking_no}/` } }])] } });
  await cleanupTestLine();
}

/** The Unit makes a Production Receipt from what a Stock Issue sent, and receives it (P341). */
export async function takeIn(issueNo: string, actor: number, date?: string) {
  return takeInShipment(issueNo, actor, date);
}

/**
 * The warehouse makes a Stock Receipt from what a Production Issue sent (P339),
 * dated the day it was sent, every No. Stok in the place given; its id.
 */
export async function stockReceiptOf(issueNo: string, actor: number, place: { location_id?: number | null; stock_status_id?: number | null } = {}) {
  const x = await prisma.connectPrdIssue.findUniqueOrThrow({ where: { issue_no: issueNo }, include: { lines: true } });
  const r = await createStockReceipt(
    { purpose: x.purpose, warehouse_id: x.warehouse_id, source_id: x.id, receipt_date: x.issue_date.toISOString().slice(0, 10), note: "", rows: x.lines.map((l) => ({ key: l.seq, ...place })) },
    actor
  );
  if (!r.ok) throw new Error(JSON.stringify(r.errors));
  return r.id;
}

/** Removes the handover documents of fixture items, both sides. */
async function cleanupHandovers(itemIds: number[]): Promise<void> {
  const where = { item_id: { in: itemIds } };
  const shipped = (await prisma.connectLogStockIssueLine.findMany({ where })).map((l) => l.log_stock_issue_id);
  const pr = (await prisma.prdReceipt.findMany({ where: { connect_log_stock_issue_id: { in: shipped } } })).map((r) => r.id);
  const pi = (await prisma.prdIssueLine.findMany({ where })).map((l) => l.issue_id);
  const sr = (await prisma.logStockReceiptLine.findMany({ where })).map((l) => l.stock_receipt_id);
  const inbox = (await prisma.connectPrdIssueLine.findMany({ where })).map((l) => l.prd_issue_id);
  const acks = [...(await prisma.prdReceipt.findMany({ where: { id: { in: pr } }, select: { receipt_no: true } })).map((r) => r.receipt_no)];
  await prisma.prdReceiptLine.deleteMany({ where: { receipt_id: { in: pr } } });
  await prisma.prdReceipt.deleteMany({ where: { id: { in: pr } } });
  await prisma.connectPrdReceipt.deleteMany({ where: { receipt_no: { in: acks } } });
  await prisma.connectLogStockIssueLine.deleteMany({ where: { log_stock_issue_id: { in: shipped } } });
  await prisma.connectLogStockIssue.deleteMany({ where: { id: { in: shipped } } });
  await prisma.prdIssueLine.deleteMany({ where });
  await prisma.prdIssue.deleteMany({ where: { id: { in: pi } } });
  await prisma.logStockReceiptTracking.deleteMany({ where: { line: where } });
  await prisma.logStockReceiptLine.deleteMany({ where });
  const journals = (await prisma.logStockReceipt.findMany({ where: { id: { in: sr } } })).flatMap((r) => (r.journal_id ? [r.journal_id] : []));
  const srNos = (await prisma.logStockReceipt.findMany({ where: { OR: [{ id: { in: sr } }, { connect_prd_issue_id: { in: inbox } }] }, select: { receipt_no: true } })).map((r) => r.receipt_no);
  await prisma.logStockReceipt.deleteMany({ where: { OR: [{ id: { in: sr } }, { connect_prd_issue_id: { in: inbox } }] } });
  await prisma.connectLogStockReceipt.deleteMany({ where: { receipt_no: { in: srNos } } });
  await prisma.connectPrdIssueLine.deleteMany({ where });
  await prisma.connectPrdIssue.deleteMany({ where: { id: { in: inbox } } });
  await prisma.accJournalLine.deleteMany({ where: { journal_id: { in: journals } } });
  await prisma.accJournal.deleteMany({ where: { id: { in: journals } } });
  await prisma.auditLog.deleteMany({ where: { OR: [{ entity_key: "prd_receipt", row_id: { in: pr } }, { entity_key: "prd_issue", row_id: { in: pi } }, { entity_key: "log_stock_receipt", row_id: { in: sr } }] } });
}

/** A source for direct book calls: the given document type, a made-up id. */
export async function sourceOf(table: string, no: string, docId = 900_000_000 + (Date.now() % 1_000_000)) {
  const t = await prisma.sysDocType.findFirstOrThrow({ where: { doc_table: table }, select: { id: true } });
  return { docTypeId: t.id, docId, no };
}

/** A No. Stok's number in Produksi's register, how the ERP names it on a Unit charge (P341). */
export async function lotNoOf(lotId: number): Promise<string> {
  return (await prisma.prdTracking.findUniqueOrThrow({ where: { id: lotId }, select: { tracking_no: true } })).tracking_no;
}

/** The ERP journals of production documents, found by their source pair (P341: a document no longer names its journal). */
export async function journalsOfDocs(table: string, ids: number[]): Promise<number[]> {
  const t = await prisma.sysDocType.findFirstOrThrow({ where: { doc_table: table }, select: { id: true } });
  return (await prisma.accJournal.findMany({ where: { source_doc_type_id: t.id, source_doc_id: { in: ids } }, select: { id: true } })).map((j) => j.id);
}

/**
 * Mulai Proses on everything in a Unit's Persiapan (Workspace-Alur-Proses-Plan): tests stage goods
 * with `enterProduction` or a Terima, which put them in Persiapan; a process document takes them
 * from the Unit's first process.
 */
export async function startAll(unitId: number, actor: number, date = new Date(`${new Date().toISOString().slice(0, 10)}T00:00:00Z`)) {
  const source = await sourceOf("prd_transfer", "MPS/TEST");
  const prep = await prisma.prdBalance.findMany({ where: { unit_id: unitId, stage: "Preparation", auxiliary: false, qty_balance: { gt: 0 } }, select: { id: true, qty_balance: true } });
  await prisma.$transaction(async (t) => {
    for (const b of prep) await startProcess(t, { bucketId: b.id, baseQty: b.qty_balance, date, source, actorId: actor });
  });
}

/**
 * Makes `date` free for a test's own Standard Cost version (Line-Rate-Plan §3.3): a version begun that day
 * steps aside to a day of its own until the returned restore runs. Versions are one per day.
 */
export async function freeRateDay(date: Date): Promise<() => Promise<void>> {
  const there = await prisma.prdRateVersion.findMany({ where: { effective_from: date }, select: { id: true } });
  for (const v of there) await prisma.prdRateVersion.update({ where: { id: v.id }, data: { effective_from: new Date(Date.UTC(1900, 0, 1) + v.id * 86_400_000) } });
  return async () => {
    for (const v of there) await prisma.prdRateVersion.update({ where: { id: v.id }, data: { effective_from: date } });
  };
}

/**
 * Production's own entry for tests that put goods in a Unit without a Production Receipt: on the
 * file's own test Line unless the test names one (P433).
 */
export async function enterProduction(tx: Parameters<typeof realEnter>[0], e: Omit<Parameters<typeof realEnter>[1], "lineId"> & { lineId?: number | null }) {
  return realEnter(tx, { ...e, lineId: e.lineId === undefined ? (e.auxiliary ? null : await testLine()) : e.lineId });
}

let lineOfFile: Promise<number> | null = null;
/** One active Line with one active routing, made the first time a file needs it; `cleanupTestLine` removes it. */
function testLine(): Promise<number> {
  lineOfFile ??= (async () => {
    const actor = await systemUserId();
    const tag = `TL${process.pid}${Date.now() % 100_000}`;
    const line = await prisma.prdLine.create({ data: { line_code: `test.${tag}`, line_label: tag, line_name: "Line Uji Berkas", created_by: actor } });
    await prisma.prdRouting.create({ data: { routing_code: `test.${tag}R`, routing_label: `${tag}R`, routing_name: "Routing Uji Berkas", line_id: line.id, created_by: actor } });
    return line.id;
  })();
  return lineOfFile;
}

/** Removes the file's test Line once no goods are on it. */
export async function cleanupTestLine(): Promise<void> {
  if (!lineOfFile) return;
  const line = await lineOfFile;
  if (await prisma.prdBalance.count({ where: { line_id: line } })) return;
  await prisma.prdPartai.deleteMany({ where: { line_id: line } });
  await prisma.prdRouting.deleteMany({ where: { line_id: line } });
  await prisma.prdLine.deleteMany({ where: { id: line } });
  lineOfFile = null;
}
