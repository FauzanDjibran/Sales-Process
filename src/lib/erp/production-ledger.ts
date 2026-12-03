import "server-only";

import { prisma } from "@/lib/prisma";
import { Prisma } from "@/generated/prisma/client";
import { dailySeries, nextDailyNumber } from "./document-number";
import { claimDocumentNumber } from "./number-counter";
import { productionCostedRefusal } from "./production-period";
import type { HandoverCost } from "./handover";

/**
 * The production ledger (R3, step 3) — the book of what is inside production.
 *
 * A **bucket** (`prd_balance`) is one No. Stok · Unit · stage · Partai · Job
 * (P227; Partai and Job optional), holding quantity Q in the item's base unit
 * and value V in whole rupiah; Σ V is WIP. No. Stok is the stock register
 * (`prd_tracking`, Produksi's own, P341 C-5): stock issued in keeps its
 * number. A Unit holds goods in its Persiapan until Mulai Proses puts them in its
 * first process (Working); each process passes its result to the next, the last
 * to QC Check or Stand By (Workspace-Alur-Proses-Plan §2.1). Every movement is a row of `prd_ledger`, written
 * in the same transaction as the bucket it changes, with the balances after
 * it; one ledger number `MP/YYYY/MM/NNNN` per posting (P110).
 *
 * - **Taking** q from a bucket releases round(V × q ÷ Q), or V whole when q
 *   empties it, so a bucket always ends at 0 / 0 (as P114's pools).
 * - **Starting** moves goods from Persiapan into the first process, their gram
 *   becoming the input gram the last process charges the Unit rate on (§2.3).
 * - **Consuming** takes an execution's input out of its process, and **producing**
 *   places its result in the next process, QC Check or Stand By (W65).
 * - **Deciding** moves a whole QC Check row to Stand By, or back to Persiapan
 *   as a row of its own that says which QC Check turned it back (W66).
 * - **Transferring** sends Stand By goods to another Unit's Persiapan, at the
 *   value released (R7).
 *
 * Only a Barang with Kelola Stok enters production. Buckets are locked
 * `FOR UPDATE` in id order; a document that also moves stock locks the stock
 * pools first.
 *
 * The identities live here too: a partai, a No. Job, what a No. Stok locked
 * when it started, and what its Unit charged it.
 *
 * A book: it imports only the shared kernel and is called by the documents,
 * never the reverse (§3.1). It writes no journal — the document posts WIP
 * beside it.
 */

/** The unit a bulk item is held in, so its quantity is its gram (W19). */
const GRAM_UOM = "GR";

type Db = Prisma.TransactionClient | typeof prisma;
type Tx = Prisma.TransactionClient;
const D = Prisma.Decimal;
type Dec = Prisma.Decimal;

/** A movement production refuses — short quantity, an unknown lot, a lot number taken. */
export class ProductionRefusal extends Error {}

export type ProductionSource = { docTypeId: number; docId: number; no: string };

type Movement = "Issued" | "Consumed" | "Produced" | "TransferOut" | "TransferIn" | "Released";

const qtyText = (d: Dec) => d.toDecimalPlaces(6).toString().replace(".", ",");
const iso = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);

// ------------------------------------------------------------- masters

async function productionItem(tx: Tx, itemId: number) {
  const item = await tx.connectMItem.findUnique({
    where: { id: itemId },
    select: { item_label: true, item_type: true, track_stock: true, has_expiry: true, base_uom_id: true },
  });
  if (!item) throw new ProductionRefusal("Barang tidak ditemukan.");
  if (item.item_type !== "Barang" || !item.track_stock) {
    throw new ProductionRefusal(`${item.item_label} tidak dikelola stok (Kelola Stok tidak aktif), jadi tidak bisa masuk produksi.`);
  }
  return item;
}

async function activeUnit(tx: Tx, id: number) {
  const ws = await tx.connectRefUnit.findUnique({ where: { id }, select: { unit_label: true, status: true } });
  if (!ws) throw new ProductionRefusal("Unit tidak ditemukan.");
  if (ws.status !== "Active") throw new ProductionRefusal(`Unit ${ws.unit_label} nonaktif.`);
  return ws;
}

// ---------------------------------------------------------------- steps

/** One step of a Unit (T1); seq 1 is where goods received enter. */
export type UnitStep = { id: number; seq: number; process: "Grading" | "JobOrder" | "Assign" | "Work" | "Assembly" };

const stepCache = new WeakMap<object, Map<number, UnitStep[]>>();

/** A Unit's steps in order, asked once per transaction. */
export async function unitStepsOf(db: Db, unitId: number): Promise<UnitStep[]> {
  let byUnit = stepCache.get(db);
  if (!byUnit) stepCache.set(db, (byUnit = new Map()));
  let steps = byUnit.get(unitId);
  if (!steps) {
    steps = await db.connectRefUnitStep.findMany({ where: { unit_id: unitId }, orderBy: { seq: "asc" }, select: { id: true, seq: true, process: true } });
    byUnit.set(unitId, steps);
  }
  return steps;
}

/** The step of a Unit that does this process, or a refusal naming the Unit. */
export async function stepOfProcess(db: Db, unitId: number, process: UnitStep["process"]): Promise<UnitStep> {
  const step = (await unitStepsOf(db, unitId)).find((s) => s.process === process);
  if (!step) {
    const unit = await db.connectRefUnit.findUnique({ where: { id: unitId }, select: { unit_label: true } });
    throw new ProductionRefusal(`Unit ${unit?.unit_label ?? ""} tidak punya proses ${process}.`);
  }
  return step;
}

async function firstStep(tx: Tx, unitId: number): Promise<UnitStep> {
  const first = (await unitStepsOf(tx, unitId))[0];
  if (!first) {
    const unit = await tx.connectRefUnit.findUnique({ where: { id: unitId }, select: { unit_label: true } });
    throw new ProductionRefusal(`Unit ${unit?.unit_label ?? ""} belum punya proses. Isi tab Proses di Master › Unit.`);
  }
  return first;
}

/** Where goods go when a process is done: straight into the next process, or after the last QC Check where the Unit has QC, else Stand By (Workspace-Alur-Proses-Plan §2.1, P281). */
export async function destinationAfter(tx: Tx, stepId: number): Promise<{ stage: "Working" | "QcCheck" | "StandBy"; stepId: number | null }> {
  const step = await tx.connectRefUnitStep.findUniqueOrThrow({ where: { id: stepId }, select: { unit_id: true, seq: true, unit: { select: { has_qc: true } } } });
  const next = (await unitStepsOf(tx, step.unit_id)).find((s) => s.seq > step.seq);
  if (next) return { stage: "Working", stepId: next.id };
  return { stage: step.unit.has_qc ? "QcCheck" : "StandBy", stepId: null };
}

/** Whether a step is its Unit’s last: the one that charges the Unit rate (P281). */
export async function isLastStep(db: Db, stepId: number): Promise<boolean> {
  const step = await db.connectRefUnitStep.findUniqueOrThrow({ where: { id: stepId }, select: { unit_id: true, seq: true } });
  return !(await unitStepsOf(db, step.unit_id)).some((s) => s.seq > step.seq);
}

// ------------------------------------------------------------- locking

type Stage = "Preparation" | "Working" | "QcCheck" | "StandBy" | "InTransit";
type Bucket = {
  id: number;
  lotId: number;
  unitId: number;
  stage: Stage;
  stepId: number | null;
  partaiId: number | null;
  jobId: number | null;
  qcCheckId: number | null;
  auxiliary: boolean;
  itemId: number;
  qty: Dec;
  value: Dec;
  /** Input gram carried to the Unit's last process (Workspace-Alur-Proses-Plan §2.3). */
  entry: Dec;
};
type BucketKey = { lotId: number; unitId: number; stage: Stage; stepId?: number | null; partaiId: number | null; jobId: number | null; qcCheckId?: number | null; /** The document Dalam Perjalanan goods travel on. */ transit?: ProductionSource | null; auxiliary?: boolean; itemId: number; uomId: number };

async function lockBucketById(tx: Tx, id: number): Promise<Bucket | null> {
  const [row] = await tx.$queryRaw<
    { id: number; tracking_id: number; unit_id: number; stage: Stage; unit_step_id: number | null; partai_id: number | null; job_id: number | null; qc_check_id: number | null; auxiliary: boolean; item_id: number; qty_balance: Dec; value_balance: Dec; entry_grams_balance: Dec }[]
  >`
    SELECT "id", "tracking_id", "unit_id", "stage"::text AS "stage", "unit_step_id", "partai_id", "job_id", "qc_check_id", "auxiliary", "item_id", "qty_balance", "value_balance", "entry_grams_balance"
      FROM "prd_balance" WHERE "id" = ${id} FOR UPDATE`;
  return row
    ? {
        id: row.id,
        lotId: row.tracking_id,
        unitId: row.unit_id,
        stage: row.stage,
        stepId: row.unit_step_id,
        partaiId: row.partai_id,
        jobId: row.job_id,
        qcCheckId: row.qc_check_id,
        auxiliary: row.auxiliary,
        itemId: row.item_id,
        qty: new D(row.qty_balance),
        value: new D(row.value_balance),
        entry: new D(row.entry_grams_balance),
      }
    : null;
}

/** The bucket of this identity, created empty if missing, and locked. */
async function openBucket(tx: Tx, k: BucketKey, actorId: number): Promise<Bucket> {
  const qcCheckId = k.qcCheckId ?? null;
  const stepId = k.stepId ?? null;
  // Goods are at a process only while Working; Persiapan is the Unit's, before any process (Workspace-Alur-Proses-Plan §2.1).
  if ((k.stage === "Working") !== (stepId != null)) throw new ProductionRefusal("Barang di Proses harus punya prosesnya, dan tahap lain tidak.");
  // Dalam Perjalanan goods are their document's own row, so its value stays frozen (P317).
  if ((k.stage === "InTransit") !== (k.transit != null)) throw new ProductionRefusal("Barang Dalam Perjalanan harus menyebut dokumennya.");
  const transitType = k.transit?.docTypeId ?? null;
  const transitDoc = k.transit?.docId ?? null;
  await tx.$executeRaw`
    INSERT INTO "prd_balance" ("tracking_id", "unit_id", "stage", "unit_step_id", "partai_id", "job_id", "qc_check_id", "transit_doc_type_id", "transit_doc_id", "auxiliary", "item_id", "uom_id", "qty_balance", "value_balance", "created_by", "updated_at")
    VALUES (${k.lotId}, ${k.unitId}, ${k.stage}::"PrdStage", ${stepId}::int, ${k.partaiId}::int, ${k.jobId}::int, ${qcCheckId}::int, ${transitType}::int, ${transitDoc}::int, ${k.auxiliary ?? false}, ${k.itemId}, ${k.uomId}, 0, 0, ${actorId}, now())
    ON CONFLICT ("tracking_id", "unit_id", "stage", "unit_step_id", "partai_id", "job_id", "qc_check_id", "transit_doc_type_id", "transit_doc_id") DO NOTHING`;
  const [row] = await tx.$queryRaw<{ id: number }[]>`
    SELECT "id" FROM "prd_balance"
     WHERE "tracking_id" = ${k.lotId} AND "unit_id" = ${k.unitId} AND "stage" = ${k.stage}::"PrdStage"
       AND "unit_step_id" IS NOT DISTINCT FROM ${stepId}::int
       AND "partai_id" IS NOT DISTINCT FROM ${k.partaiId}::int AND "job_id" IS NOT DISTINCT FROM ${k.jobId}::int
       AND "qc_check_id" IS NOT DISTINCT FROM ${qcCheckId}::int
       AND "transit_doc_type_id" IS NOT DISTINCT FROM ${transitType}::int AND "transit_doc_id" IS NOT DISTINCT FROM ${transitDoc}::int`;
  return (await lockBucketById(tx, row.id))!;
}

// ------------------------------------------------------------ positions

/** One ledger number per posting (P110): the rows a document writes share it, a line each. */
async function position(tx: Tx, date: Date, s: ProductionSource) {
  const positions = postingOf(tx).positions;
  const key = `${s.docTypeId}:${s.docId}`;
  let at = positions.get(key);
  if (!at) {
    const last = await tx.prdLedger.findFirst({
      where: { source_doc_type_id: s.docTypeId, source_doc_id: s.docId },
      orderBy: { line_no: "desc" },
      select: { ledger_no: true, line_no: true },
    });
    at = last ?? { line_no: 0, ledger_no: await claimDocumentNumber(tx, "MP", date, highestLedgerNo(tx)) };
    positions.set(key, at);
  }
  at.line_no += 1;
  return { ledger_no: at.ledger_no, line_no: at.line_no };
}

/** Where an MP series stood before it had a counter; read once, when the counter is first made. */
const highestLedgerNo = (tx: Tx) => async (series: string) =>
  (await tx.prdLedger.findFirst({ where: { ledger_no: { startsWith: series }, line_no: 1 }, orderBy: { id: "desc" }, select: { ledger_no: true } }))?.ledger_no ?? null;

/**
 * What one posting has already asked, so a document of many rows asks its
 * period and its ledger number once, not per row (Workspace plan §4). Keyed by
 * the transaction, so it ends with it, a dry run included.
 */
const postings = new WeakMap<Tx, { periods: Map<string, Promise<string | null>>; positions: Map<string, { ledger_no: string; line_no: number }>; used: Set<string>; periodIds: Map<string, number | null> }>();
function postingOf(tx: Tx) {
  let p = postings.get(tx);
  if (!p) postings.set(tx, (p = { periods: new Map(), positions: new Map(), used: new Set(), periodIds: new Map() }));
  return p;
}

/**
 * Tells the ERP, once per posting, what production has used of its masters and periods
 * (`connect_prd_usage`, P341 step 6): only the first use of each is kept.
 */
async function markUsed(tx: Tx, rows: { table: string; id: number | null }[], date: Date): Promise<void> {
  const seen = postingOf(tx).used;
  const fresh = rows.filter((x): x is { table: string; id: number } => x.id != null && !seen.has(`${x.table}:${x.id}`));
  if (!fresh.length) return;
  for (const x of fresh) seen.add(`${x.table}:${x.id}`);
  await tx.connectPrdUsage.createMany({ data: fresh.map((x) => ({ source_table: x.table, source_id: x.id, first_used_date: date })), skipDuplicates: true });
}

/** The fiscal period a date falls in, from Produksi's copy; asked once per date per posting. */
async function periodIdOf(tx: Tx, date: Date): Promise<number | null> {
  const key = date.toISOString().slice(0, 10);
  const cache = postingOf(tx).periodIds;
  if (!cache.has(key)) cache.set(key, (await tx.connectAccFiscalPeriod.findFirst({ where: { start_date: { lte: date }, end_date: { gte: date } }, select: { id: true } }))?.id ?? null);
  return cache.get(key)!;
}

/** A costed period takes no production posting (R15); asked once per date per posting. */
function costedRefusal(tx: Tx, date: Date): Promise<string | null> {
  const periods = postingOf(tx).periods;
  const key = date.toISOString().slice(0, 10);
  if (!periods.has(key)) periods.set(key, productionCostedRefusal(tx, date));
  return periods.get(key)!;
}

// -------------------------------------------------------------- writing

async function write(tx: Tx, b: Bucket, m: { movement: Movement; qty: Dec; value: Dec; entry?: Dec; date: Date; source: ProductionSource; actorId: number }) {
  const costed = await costedRefusal(tx, m.date);
  if (costed) throw new ProductionRefusal(costed);
  const qty = b.qty.add(m.qty);
  const value = b.value.add(m.value);
  const entryChange = m.entry ?? new D(0);
  const entry = b.entry.add(entryChange);
  if (qty.lt(0) || value.lt(0) || entry.lt(0)) throw new ProductionRefusal("Saldo produksi tidak boleh negatif.");
  if (qty.isZero() && !value.isZero()) throw new ProductionRefusal("Saldo produksi yang kosong tidak boleh bernilai.");
  // The input gram lives only while goods are in a process: the last one charges it (§2.3).
  if (!entry.isZero() && (b.stage !== "Working" || qty.isZero())) throw new ProductionRefusal("Gram masuk hanya ada selama barang di Proses.");
  // A bucket rising from empty starts its *Sejak* again (W111).
  const entered = b.qty.isZero() && qty.gt(0) ? { entered_at: m.date } : {};
  await tx.prdBalance.update({ where: { id: b.id }, data: { qty_balance: qty, value_balance: value, entry_grams_balance: entry, ...entered, updated_by: m.actorId } });
  await markUsed(tx, [{ table: "m_item", id: b.itemId }, { table: "ref_unit_step", id: b.stepId }, { table: "acc_fiscal_period", id: await periodIdOf(tx, m.date) }], m.date);
  await tx.prdLedger.create({
    data: {
      ...(await position(tx, m.date, m.source)),
      posting_date: m.date,
      source_doc_type_id: m.source.docTypeId,
      source_doc_id: m.source.docId,
      source_no: m.source.no,
      movement: m.movement,
      bucket_id: b.id,
      tracking_id: b.lotId,
      unit_id: b.unitId,
      stage: b.stage,
      unit_step_id: b.stepId,
      partai_id: b.partaiId,
      job_id: b.jobId,
      item_id: b.itemId,
      qty_change: m.qty,
      qty_balance: qty,
      value_change: m.value,
      value_balance: value,
      entry_grams_change: entryChange,
      created_by: m.actorId,
    },
  });
  b.qty = qty;
  b.value = value;
  b.entry = entry;
}

/** round(V × q ÷ Q), or V whole when q empties the bucket. */
function release(b: Bucket, qty: Dec): Dec {
  return qty.eq(b.qty) ? b.value : b.value.mul(qty).div(b.qty).toDecimalPlaces(0, D.ROUND_HALF_UP);
}

/** The input gram that leaves with q: round₆(E × q ÷ Q), or E whole when q empties the bucket (§2.3). */
function releaseEntry(b: Bucket, qty: Dec): Dec {
  return qty.eq(b.qty) ? b.entry : b.entry.mul(qty).div(b.qty).toDecimalPlaces(6, D.ROUND_HALF_UP);
}

async function takeLocked(tx: Tx, b: Bucket, qty: Dec, movement: Movement, date: Date, source: ProductionSource, actorId: number): Promise<{ value: Dec; entry: Dec }> {
  if (!qty.gt(0)) throw new ProductionRefusal("Jumlah yang diambil harus lebih dari 0.");
  if (qty.decimalPlaces() > 6) throw new ProductionRefusal("Jumlah paling banyak 6 angka desimal.");
  if (b.qty.lt(qty)) {
    const lot = await tx.prdTracking.findUnique({ where: { id: b.lotId }, select: { tracking_no: true, item: { select: { item_label: true } } } });
    const ws = await tx.connectRefUnit.findUnique({ where: { id: b.unitId }, select: { unit_label: true } });
    throw new ProductionRefusal(
      `Saldo produksi ${lot?.item.item_label ?? ""} No. Stok ${lot?.tracking_no ?? ""} di ${ws?.unit_label ?? ""} tidak cukup: tersedia ${qtyText(b.qty)}, diminta ${qtyText(qty)}.`
    );
  }
  const value = release(b, qty);
  const entry = releaseEntry(b, qty);
  await write(tx, b, { movement, qty: qty.neg(), value: value.neg(), entry: entry.neg(), date, source, actorId });
  return { value, entry };
}

// --------------------------------------------------------------- entering

export type ProductionEntry = {
  /** A No. Stok of the item in Produksi's register (`prd_tracking`). */
  lotId: number;
  itemId: number;
  unitId: number;
  /** In the item's base unit. */
  baseQty: number | string | Dec;
  /** Whole rupiah — what the stock issue released. */
  value: number | string | Dec;
  /** Bahan penolong: a balance of the Unit, never goods being worked (V8). */
  auxiliary?: boolean;
  /** The No. Job the goods enter under: one per pickup at the BSTB Issue (W98, P262). */
  jobId?: number | null;
  date: Date;
  source: ProductionSource;
  actorId: number;
};

/** Places a stock lot in a Unit's Persiapan (Stock Issue, R4; W29). */
export async function enterProduction(tx: Tx, e: ProductionEntry): Promise<{ bucketId: number }> {
  const qty = new D(e.baseQty);
  const value = new D(e.value);
  if (!qty.gt(0)) throw new ProductionRefusal("Jumlah yang masuk produksi harus lebih dari 0.");
  if (qty.decimalPlaces() > 6) throw new ProductionRefusal("Jumlah paling banyak 6 angka desimal.");
  if (value.lt(0) || !value.isInteger()) throw new ProductionRefusal("Nilai harus rupiah utuh, tidak negatif.");
  const item = await productionItem(tx, e.itemId);
  await activeUnit(tx, e.unitId);
  const lot = await tx.prdTracking.findFirst({ where: { id: e.lotId, item_id: e.itemId }, select: { id: true } });
  if (!lot) throw new ProductionRefusal(`No. Stok ${item.item_label} tidak ditemukan.`);
  await firstStep(tx, e.unitId);
  const bucket = await openBucket(
    tx,
    { lotId: lot.id, unitId: e.unitId, stage: "Preparation", partaiId: null, jobId: e.jobId ?? null, auxiliary: e.auxiliary, itemId: e.itemId, uomId: item.base_uom_id },
    e.actorId
  );
  if (bucket.auxiliary !== Boolean(e.auxiliary)) {
    throw new ProductionRefusal(`${item.item_label} sudah ada di unit ini dengan tujuan pemakaian yang lain.`);
  }
  await write(tx, bucket, { movement: "Issued", qty, value, date: e.date, source: e.source, actorId: e.actorId });
  return { bucketId: bucket.id };
}

// ---------------------------------------------------------------- taking

export type ProductionTake = {
  bucketId: number;
  /** In the item's base unit. */
  baseQty: number | string | Dec;
  date: Date;
  source: ProductionSource;
  actorId: number;
};

export type TakenFromProduction = {
  value: number;
  lotId: number;
  lotNo: string;
  itemId: number;
  unitId: number;
  expiry: Date | null;
};

/**
 * Takes goods out of production: the bucket
 * releases round(V × q ÷ Q), or V whole when q empties it. Refuses short
 * quantity. Says what the goods were — lot and expiry — so the caller can
 * carry them into stock.
 */
export async function takeFromBucket(tx: Tx, t: ProductionTake): Promise<TakenFromProduction> {
  const b = await lockBucketById(tx, t.bucketId);
  if (!b) throw new ProductionRefusal("Saldo produksi tidak ditemukan. Pilih ulang.");
  const { value } = await takeLocked(tx, b, new D(t.baseQty), "Released", t.date, t.source, t.actorId);
  const lot = await tx.prdTracking.findUniqueOrThrow({ where: { id: b.lotId }, select: { tracking_no: true, expiry_date: true } });
  return { value: value.toNumber(), lotId: b.lotId, lotNo: lot.tracking_no, itemId: b.itemId, unitId: b.unitId, expiry: lot.expiry_date };
}

/**
 * Pengerjaan (T13, P282): moves a whole bucket inside its Unit, keeping No. Stok,
 * Partai and Job. Mulai: the Unit's Persiapan → Sedang Dikerjakan (Working of the
 * Pengerjaan process, always the Unit's first), carrying its gram as input gram.
 * Selesai: on to what follows the process, with `addValue` (the Unit cost, when it
 * is the last process) added. There is no way back but QC Balik (Workspace-Alur-Proses-Plan Q6).
 */
export async function moveWork(
  tx: Tx,
  m: { bucketId: number; move: "start" | "finish"; addValue?: number; date: Date; source: ProductionSource; actorId: number }
): Promise<{ value: number; toBucketId: number; qty: number; entry: number }> {
  const from = await lockBucketById(tx, m.bucketId);
  if (!from || !from.qty.gt(0)) throw new ProductionRefusal("Saldo produksi tidak ditemukan. Pilih ulang.");
  const first = await firstStep(tx, from.unitId);
  if (first.process !== "Work") throw new ProductionRefusal("Unit ini tidak memulai dengan proses Pengerjaan.");
  if (m.move === "start" ? from.stage !== "Preparation" || from.auxiliary : from.stage !== "Working" || from.stepId !== first.id) {
    throw new ProductionRefusal(m.move === "start" ? "Barang ini tidak lagi di Persiapan." : "Barang ini tidak lagi Sedang Dikerjakan.");
  }
  const dest = m.move === "start" ? { stage: "Working" as const, stepId: first.id } : await destinationAfter(tx, first.id);
  const item = await productionItem(tx, from.itemId);
  const to = await openBucket(
    tx,
    { lotId: from.lotId, unitId: from.unitId, stage: dest.stage, stepId: dest.stepId, partaiId: from.partaiId, jobId: from.jobId, qcCheckId: m.move === "start" ? from.qcCheckId : null, itemId: from.itemId, uomId: item.base_uom_id },
    m.actorId
  );
  const qty = from.qty;
  const taken = await takeLocked(tx, from, qty, "Consumed", m.date, m.source, m.actorId);
  const carried = taken.value.add(m.addValue ?? 0);
  // Mulai sets the input gram; Selesai carries it on only into another process.
  const entry = m.move === "start" ? await gramsOf(tx, { lotId: from.lotId, itemId: from.itemId, qty }) : dest.stage === "Working" ? taken.entry : new D(0);
  await write(tx, to, { movement: "Produced", qty, value: carried, entry, date: m.date, source: m.source, actorId: m.actorId });
  return { value: carried.toNumber(), toBucketId: to.id, qty: qty.toNumber(), entry: (m.move === "start" ? entry : taken.entry).toNumber() };
}

/**
 * Mulai Proses (Workspace-Alur-Proses-Plan §2.2): q of a Persiapan bucket into the
 * Unit's first process, its gram becoming the input gram the last process charges.
 * `jobId` gives the pickup its new No. Job; a Unit that starts with Pengerjaan uses Mulai Kerja.
 */
export async function startProcess(tx: Tx, t: ProductionTake & { jobId?: number | null }): Promise<{ value: number; toBucketId: number; lotId: number; itemId: number }> {
  const from = await lockBucketById(tx, t.bucketId);
  if (!from) throw new ProductionRefusal("Saldo produksi tidak ditemukan. Pilih ulang.");
  if (from.stage !== "Preparation" || from.auxiliary) throw new ProductionRefusal("Hanya barang di Persiapan yang dapat masuk proses.");
  const first = await firstStep(tx, from.unitId);
  if (first.process === "Work") throw new ProductionRefusal("Unit ini memulai dengan Pengerjaan: pakai Mulai Kerja.");
  const item = await productionItem(tx, from.itemId);
  const qty = new D(t.baseQty);
  const to = await openBucket(
    tx,
    { lotId: from.lotId, unitId: from.unitId, stage: "Working", stepId: first.id, partaiId: from.partaiId, jobId: t.jobId === undefined ? from.jobId : t.jobId, qcCheckId: from.qcCheckId, itemId: from.itemId, uomId: item.base_uom_id },
    t.actorId
  );
  const { value } = await takeLocked(tx, from, qty, "Consumed", t.date, t.source, t.actorId);
  await write(tx, to, { movement: "Produced", qty, value, entry: await gramsOf(tx, { lotId: from.lotId, itemId: from.itemId, qty }), date: t.date, source: t.source, actorId: t.actorId });
  return { value: value.toNumber(), toBucketId: to.id, lotId: from.lotId, itemId: from.itemId };
}

/**
 * Moves q from Persiapan or a process straight to Stand By at the same Unit, No. Stok, Partai and
 * Job, at the value released and charging nothing. Documents never call it: tests use it to stage goods.
 */
export async function advanceToStandBy(tx: Tx, t: ProductionTake): Promise<{ value: number; toBucketId: number }> {
  const from = await lockBucketById(tx, t.bucketId);
  if (!from) throw new ProductionRefusal("Saldo produksi tidak ditemukan. Pilih ulang.");
  if (from.stage !== "Preparation" && from.stage !== "Working") throw new ProductionRefusal("Barang ini sudah di Stand By.");
  const item = await productionItem(tx, from.itemId);
  const to = await openBucket(tx, { lotId: from.lotId, unitId: from.unitId, stage: "StandBy", partaiId: from.partaiId, jobId: from.jobId, itemId: from.itemId, uomId: item.base_uom_id }, t.actorId);
  const { value } = await takeLocked(tx, from, new D(t.baseQty), "Consumed", t.date, t.source, t.actorId);
  await write(tx, to, { movement: "Produced", qty: new D(t.baseQty), value, date: t.date, source: t.source, actorId: t.actorId });
  return { value: value.toNumber(), toBucketId: to.id };
}

export type TakenInput = { value: number; /** Input gram carried with it (§2.3). */ entry: number; stepId: number | null; lotId: number; itemId: number; unitId: number; partaiId: number | null; jobId: number | null; qcCheckId: number | null; expiry: Date | null };

/** Takes an execution's input out of its process (§2.1), or bahan penolong out of the Unit's Persiapan. */
export async function consumeBucket(tx: Tx, t: ProductionTake): Promise<TakenInput> {
  const b = await lockBucketById(tx, t.bucketId);
  if (!b) throw new ProductionRefusal("Saldo produksi tidak ditemukan. Pilih ulang.");
  if (b.auxiliary ? b.stage !== "Preparation" : b.stage !== "Working") throw new ProductionRefusal("Hanya barang di Proses yang dapat dikerjakan.");
  const { value, entry } = await takeLocked(tx, b, new D(t.baseQty), "Consumed", t.date, t.source, t.actorId);
  const lot = await tx.prdTracking.findUniqueOrThrow({ where: { id: b.lotId }, select: { expiry_date: true } });
  return { value: value.toNumber(), entry: entry.toNumber(), stepId: b.stepId, lotId: b.lotId, itemId: b.itemId, unitId: b.unitId, partaiId: b.partaiId, jobId: b.jobId, qcCheckId: b.qcCheckId, expiry: lot.expiry_date };
}

/**
 * Places a process result at its Unit: straight into the next process, or QC Check / Stand By after the last (§2.1).
 * `entry`: the input gram it carries; kept only into another process, the last having charged it (§2.3).
 */
export async function produceIntoBucket(
  tx: Tx,
  p: { lotId: number; itemId: number; unitId: number; afterStepId: number; partaiId: number | null; jobId: number | null; baseQty: number | string | Dec; value: number; entry?: number | string | Dec; date: Date; source: ProductionSource; actorId: number }
): Promise<{ bucketId: number }> {
  const item = await productionItem(tx, p.itemId);
  const to = await destinationAfter(tx, p.afterStepId);
  const bucket = await openBucket(tx, { lotId: p.lotId, unitId: p.unitId, stage: to.stage, stepId: to.stepId, partaiId: p.partaiId, jobId: p.jobId, itemId: p.itemId, uomId: item.base_uom_id }, p.actorId);
  const entry = to.stage === "Working" ? new D(p.entry ?? 0).toDecimalPlaces(6, D.ROUND_HALF_UP) : new D(0);
  await write(tx, bucket, { movement: "Produced", qty: new D(p.baseQty), value: new D(p.value), entry, date: p.date, source: p.source, actorId: p.actorId });
  return { bucketId: bucket.id };
}

/**
 * QC's decision on one whole row (W65, W87): Lulus to Stand By, Balik to
 * Persiapan as a row of its own naming the QC Check (W66). The row must still be
 * exactly what the document holds.
 */
export async function decideQcBucket(
  tx: Tx,
  d: { bucketId: number; baseQty: number | string | Dec; decision: "Pass" | "Return"; qcCheckId: number; date: Date; source: ProductionSource; actorId: number }
): Promise<{ value: number; toBucketId: number }> {
  const from = await lockBucketById(tx, d.bucketId);
  if (!from) throw new ProductionRefusal("Saldo produksi tidak ditemukan. Pilih ulang.");
  const qty = new D(d.baseQty);
  if (from.stage !== "QcCheck" || !from.qty.eq(qty)) throw new ProductionRefusal("Baris ini sudah berubah sejak dokumen dibuat. Buat QC Check baru.");
  const item = await productionItem(tx, from.itemId);
  // Lulus to Stand By; Balik to the Unit's Persiapan, carrying the cost it already took (P281, Workspace-Alur-Proses-Plan Q1).
  const dest = d.decision === "Pass" ? { stage: "StandBy" as const, stepId: null } : { stage: "Preparation" as const, stepId: null };
  const to = await openBucket(
    tx,
    {
      lotId: from.lotId,
      unitId: from.unitId,
      stage: dest.stage,
      stepId: dest.stepId,
      partaiId: from.partaiId,
      jobId: from.jobId,
      qcCheckId: d.decision === "Pass" ? null : d.qcCheckId,
      itemId: from.itemId,
      uomId: item.base_uom_id,
    },
    d.actorId
  );
  const { value } = await takeLocked(tx, from, qty, "Consumed", d.date, d.source, d.actorId);
  await write(tx, to, { movement: "Produced", qty, value, date: d.date, source: d.source, actorId: d.actorId });
  return { value: value.toNumber(), toBucketId: to.id };
}

/**
 * Registers a grading output: every one is a new No. Stok `<induk>-<n>`, its n
 * running on across pickups of the same parent (W60), keeping the parent's
 * expiry and made by the document that graded it.
 */
export async function registerDerivedStock(
  tx: Tx,
  r: { parentLotId: number; itemId: number; date: Date; source: ProductionSource; actorId: number }
): Promise<{ id: number; no: string }> {
  await productionItem(tx, r.itemId);
  const parent = await tx.prdTracking.findUniqueOrThrow({ where: { id: r.parentLotId }, select: { tracking_no: true, expiry_date: true } });
  const stem = `${parent.tracking_no}-`;
  await lockSeries(tx, stem);
  const siblings = await tx.prdTracking.findMany({ where: { tracking_no: { startsWith: stem } }, select: { tracking_no: true } });
  const n = siblings.reduce((max, s) => {
    const rest = s.tracking_no.slice(stem.length);
    return /^\d+$/.test(rest) ? Math.max(max, Number(rest)) : max;
  }, 0);
  const no = `${stem}${n + 1}`;
  const row = await tx.prdTracking.create({
    data: {
      tracking_no: no,
      tracking_date: r.date,
      item_id: r.itemId,
      source_no: r.source.no,
      expiry_date: parent.expiry_date,
      created_by: r.actorId,
    },
  });
  return { id: row.id, no };
}

/**
 * Registers an assembled kotak: a new No. Stok `<prefix>-<ddmmyy>-<nnn>`, the series
 * running per day (P284, P280 §5.4). Unique system-wide like every No. Stok (W10).
 */
export async function registerAssembledStock(
  tx: Tx,
  r: { prefix: string; itemId: number; date: Date; source: ProductionSource; actorId: number }
): Promise<{ id: number; no: string }> {
  await productionItem(tx, r.itemId);
  const d = r.date.toISOString();
  const stem = `${r.prefix}-${d.slice(8, 10)}${d.slice(5, 7)}${d.slice(2, 4)}-`;
  await lockSeries(tx, stem);
  const last = await tx.prdTracking.findFirst({ where: { tracking_no: { startsWith: stem } }, orderBy: { tracking_no: "desc" }, select: { tracking_no: true } });
  const no = `${stem}${String((Number(last?.tracking_no.slice(stem.length)) || 0) + 1).padStart(3, "0")}`;
  const row = await tx.prdTracking.create({
    data: { tracking_no: no, tracking_date: r.date, item_id: r.itemId, source_no: r.source.no, created_by: r.actorId },
  });
  return { id: row.id, no };
}

/** Genealogy: what one input gave one output (read by Kartu Lot and Telusur). */
export async function linkTracking(
  tx: Tx,
  l: { fromBucketId: number; fromLotId: number; toLotId: number; qty: number | string | Dec; value: number; source: ProductionSource }
): Promise<void> {
  await tx.prdTrackingLink.create({
    data: {
      source_doc_type_id: l.source.docTypeId,
      source_doc_id: l.source.docId,
      source_no: l.source.no,
      from_bucket_id: l.fromBucketId,
      from_tracking_id: l.fromLotId,
      to_tracking_id: l.toLotId,
      base_qty: new D(l.qty),
      base_cost_amount: l.value,
    },
  });
}

/**
 * The gram of a quantity (W19): for an item held in GR its quantity, otherwise
 * quantity × the gram its No. Stok was made with. Nothing else counts gram, so
 * an item with neither is refused rather than costed as 0.
 */
export async function gramsOf(tx: Tx, b: { lotId: number; itemId: number; qty: number | string | Dec }): Promise<Dec> {
  const item = await tx.connectMItem.findUniqueOrThrow({ where: { id: b.itemId }, select: { item_label: true, base_uom: { select: { uom_label: true } } } });
  if (item.base_uom.uom_label === GRAM_UOM) return new D(b.qty);
  const info = await tx.prdTrackingInfo.findUnique({ where: { tracking_id: b.lotId }, select: { grams: true } });
  if (!info?.grams) throw new ProductionRefusal(`${item.item_label} tidak bersatuan ${GRAM_UOM} dan No. Stok-nya tidak punya gram.`);
  return new D(b.qty).mul(info.grams);
}

/**
 * The Standard Cost version goods are costed at: their partai's, or before a
 * partai the one their No. Stok locked (§7), locked here the first time a No.
 * Stok is worked (W36). Also says the segment it follows, for its outputs.
 */
export async function lockRateVersion(tx: Tx, b: { lotId: number; partaiId: number | null; actorId: number }): Promise<{ rateVersionId: number; routingId: number | null }> {
  const info = await recordTrackingInfo(tx, { lotId: b.lotId, actorId: b.actorId });
  if (!b.partaiId) return info;
  const partai = await tx.prdPartai.findUniqueOrThrow({ where: { id: b.partaiId }, select: { rate_version_id: true } });
  return { rateVersionId: partai.rate_version_id, routingId: info.routingId };
}

/**
 * Sends q of a Stand By bucket to another Unit's Persiapan (BSTB, R7, W29):
 * out at round(V × q ÷ Q) — V whole when it empties — and in at the same value.
 * `partaiId` and `jobId` give the goods a new identity; left out, they keep
 * theirs, and null drops it (W21, Penyebaran).
 */
export async function transferBucket(
  tx: Tx,
  /** `fromStage`: Stand By for a Push or a BSTB sent, Dalam Perjalanan for a BSTB received (T4). */
  t: ProductionTake & { toUnitId: number; partaiId?: number | null; jobId?: number | null; fromStage?: "StandBy" | "InTransit" }
): Promise<{ value: number; toBucketId: number; lotId: number; itemId: number }> {
  const from = await lockBucketById(tx, t.bucketId);
  if (!from) throw new ProductionRefusal("Saldo produksi tidak ditemukan. Pilih ulang.");
  if (from.unitId === t.toUnitId) throw new ProductionRefusal("Unit tujuan sama dengan asalnya.");
  if (from.stage !== (t.fromStage ?? "StandBy")) {
    throw new ProductionRefusal(t.fromStage === "InTransit" ? "Barang ini tidak lagi Dalam Perjalanan." : "Hanya barang di Stand By yang dapat dikirim: barang Persiapan belum dikerjakan.");
  }
  await activeUnit(tx, t.toUnitId);
  const item = await productionItem(tx, from.itemId);
  await firstStep(tx, t.toUnitId);
  // The destination exists before either is locked twice; locks then follow id order.
  const to = await openBucket(
    tx,
    {
      lotId: from.lotId,
      unitId: t.toUnitId,
      stage: "Preparation",
      partaiId: t.partaiId === undefined ? from.partaiId : t.partaiId,
      jobId: t.jobId === undefined ? from.jobId : t.jobId,
      itemId: from.itemId,
      uomId: item.base_uom_id,
    },
    t.actorId
  );
  const { value } = await takeLocked(tx, from, new D(t.baseQty), "TransferOut", t.date, t.source, t.actorId);
  await write(tx, to, { movement: "TransferIn", qty: new D(t.baseQty), value, date: t.date, source: t.source, actorId: t.actorId });
  return { value: value.toNumber(), toBucketId: to.id, lotId: from.lotId, itemId: from.itemId };
}

/**
 * Sends q of a Stand By bucket on a BSTB: the goods stay at the sending Unit as
 * Dalam Perjalanan, a status rather than a reservation, until the receiving Unit
 * presses Terima (T4). `jobId` gives them the No. Job the pickup made; left out
 * they keep theirs.
 */
export async function sendInTransit(
  tx: Tx,
  /** `fromPreparation`: BSTB Pengeluaran may also send goods not yet worked (W29, P304). */
  t: ProductionTake & { jobId?: number | null; doc: ProductionSource; fromPreparation?: boolean }
): Promise<{ value: number; toBucketId: number; lotId: number; itemId: number }> {
  const from = await lockBucketById(tx, t.bucketId);
  if (!from) throw new ProductionRefusal("Saldo produksi tidak ditemukan. Pilih ulang.");
  if (from.stage !== "StandBy" && !(t.fromPreparation && from.stage === "Preparation")) {
    throw new ProductionRefusal(t.fromPreparation ? "Hanya barang di Persiapan atau Stand By yang dapat dikeluarkan." : "Hanya barang di Stand By yang dapat dikirim: barang Persiapan belum dikerjakan.");
  }
  const item = await productionItem(tx, from.itemId);
  const to = await openBucket(
    tx,
    { lotId: from.lotId, unitId: from.unitId, stage: "InTransit", partaiId: from.partaiId, jobId: t.jobId === undefined ? from.jobId : t.jobId, transit: t.doc, auxiliary: from.auxiliary, itemId: from.itemId, uomId: item.base_uom_id },
    t.actorId
  );
  const { value } = await takeLocked(tx, from, new D(t.baseQty), "TransferOut", t.date, t.source, t.actorId);
  await write(tx, to, { movement: "TransferIn", qty: new D(t.baseQty), value, date: t.date, source: t.source, actorId: t.actorId });
  return { value: value.toNumber(), toBucketId: to.id, lotId: from.lotId, itemId: from.itemId };
}

// ------------------------------------------------------------- identities

/** The one active Standard Cost version, or a refusal: production needs a version to lock (W36). */
async function activeRateVersion(tx: Tx): Promise<number> {
  const v = await tx.connectPrdRateVersion.findFirst({ where: { status: "Active" }, select: { id: true } });
  if (!v) throw new ProductionRefusal("Belum ada Standard Cost aktif. Buat dulu di Master.");
  return v.id;
}

/** Numbers within a day never collide: the series is locked until the transaction ends. */
async function lockSeries(tx: Tx, series: string) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${series}))`;
}

/**
 * Forms a partai on one line: it names the routing it follows, which must be
 * that line's, and keeps the id of the Standard Cost active today.
 */
export async function formPartai(
  tx: Tx,
  p: { lineId: number; routingId: number; date: Date; source: ProductionSource; actorId: number }
): Promise<{ id: number; no: string; rateVersionId: number }> {
  const line = await tx.connectPrdLine.findUnique({ where: { id: p.lineId }, select: { line_label: true, status: true } });
  if (!line) throw new ProductionRefusal("Line tidak ditemukan.");
  if (line.status !== "Active") throw new ProductionRefusal(`Line ${line.line_label} nonaktif.`);
  const routing = await tx.connectPrdRouting.findUnique({ where: { id: p.routingId }, select: { routing_label: true, line_id: true, status: true } });
  if (!routing) throw new ProductionRefusal("Routing tidak ditemukan.");
  if (routing.line_id !== p.lineId) throw new ProductionRefusal(`Routing ${routing.routing_label} bukan milik line ${line.line_label}.`);
  if (routing.status !== "Active") throw new ProductionRefusal(`Routing ${routing.routing_label} nonaktif.`);
  const rateVersionId = await activeRateVersion(tx);
  const series = dailySeries("P", p.date);
  await lockSeries(tx, series);
  const last = await tx.prdPartai.findFirst({ where: { partai_no: { startsWith: series } }, orderBy: { partai_no: "desc" }, select: { partai_no: true } });
  const no = nextDailyNumber(series, last?.partai_no ?? null);
  const row = await tx.prdPartai.create({
    data: {
      partai_no: no,
      partai_date: p.date,
      line_id: p.lineId,
      routing_id: p.routingId,
      rate_version_id: rateVersionId,
      source_doc_type_id: p.source.docTypeId,
      source_doc_id: p.source.docId,
      source_no: p.source.no,
      created_by: p.actorId,
    },
  });
  await markUsed(tx, [{ table: "prd_routing", id: p.routingId }], p.date);
  return { id: row.id, no, rateVersionId };
}

/** The Jobs a BSTB Penyebaran carried join the partai its Terima forms (P347, W92): a Job born before the partai. */
export async function joinPartai(tx: Tx, jobIds: number[], partaiId: number): Promise<void> {
  if (jobIds.length) await tx.prdJob.updateMany({ where: { id: { in: jobIds }, partai_id: null }, data: { partai_id: partaiId } });
}

/** A No. Job: one pickup of one No. Stok at the Unit issuing it (W31). */
export async function issueJob(
  tx: Tx,
  /** `lotId`: the No. Stok picked up; none for a Job of several (W103). */
  j: { unitId: number; lotId?: number | null; partaiId?: number | null; date: Date; source: ProductionSource; actorId: number }
): Promise<{ id: number; no: string }> {
  const unit = await activeUnit(tx, j.unitId);
  const series = dailySeries(unit.unit_label, j.date);
  await lockSeries(tx, series);
  const last = await tx.prdJob.findFirst({ where: { job_no: { startsWith: series } }, orderBy: { job_no: "desc" }, select: { job_no: true } });
  const no = nextDailyNumber(series, last?.job_no ?? null);
  const row = await tx.prdJob.create({
    data: {
      job_no: no,
      job_date: j.date,
      unit_id: j.unitId,
      tracking_id: j.lotId ?? null,
      partai_id: j.partaiId ?? null,
      source_doc_type_id: j.source.docTypeId,
      source_doc_id: j.source.docId,
      source_no: j.source.no,
      created_by: j.actorId,
    },
  });
  return { id: row.id, no };
}

/**
 * Records what a No. Stok locked when it came into production (§7; at Terima of its Production Receipt, P347): the Standard
 * Cost active today and the segment before the partai, unless given (an output
 * inherits its input's). Once only: a later call returns what was locked.
 */
export async function recordTrackingInfo(
  tx: Tx,
  i: { lotId: number; grams?: number | string | Dec | null; form?: "Bulk" | "Piece" | "Box"; rateVersionId?: number; routingId?: number | null; actorId: number }
): Promise<{ rateVersionId: number; routingId: number | null }> {
  const known = await tx.prdTrackingInfo.findUnique({ where: { tracking_id: i.lotId } });
  if (known) return { rateVersionId: known.rate_version_id, routingId: known.routing_id };
  const rateVersionId = i.rateVersionId ?? (await activeRateVersion(tx));
  let routingId = i.routingId;
  if (routingId === undefined) {
    const segment = await tx.connectPrdRouting.findFirst({ where: { line_id: null, status: "Active" }, select: { id: true } });
    if (!segment) throw new ProductionRefusal("Belum ada routing sebelum partai. Buat dulu di Master.");
    routingId = segment.id;
  }
  await tx.prdTrackingInfo.create({
    data: {
      tracking_id: i.lotId,
      rate_version_id: rateVersionId,
      routing_id: routingId,
      grams: i.grams == null ? null : new D(i.grams),
      form: i.form ?? "Bulk",
      created_by: i.actorId,
    },
  });
  await markUsed(tx, [{ table: "prd_routing", id: routingId }], new Date(new Date().toISOString().slice(0, 10)));
  return { rateVersionId, routingId };
}

/** A Unit's rate charged to one No. Stok, as the ledger worked it out; the ERP records it (P318). */
export type CostCharge = { unitId: number; rateVersionId: number; lotId: number; partaiId: number | null; grams: Dec; rate: Dec; amount: number; isRework: boolean };

/**
 * What the Unit charges for this work (P281): round(gram × rate) at the Unit's
 * last step — a Unit left out of the version charges 0 — and nothing at an
 * earlier one. It records nothing: the document hands its charges to the ERP.
 */
export async function chargeUnit(
  tx: Tx,
  c: { unitId: number; stepId: number; rateVersionId: number; lotId: number; partaiId?: number | null; grams: number | string | Dec; isRework?: boolean; date: Date }
): Promise<{ amount: number; rate: number; charge: CostCharge | null }> {
  const costed = await costedRefusal(tx, c.date);
  if (costed) throw new ProductionRefusal(costed);
  const grams = new D(c.grams);
  if (grams.lt(0)) throw new ProductionRefusal("Gram tidak boleh negatif.");
  // Charged once, at the last process, on the input gram (§2.3); BJL carries none.
  if (grams.isZero() || !(await isLastStep(tx, c.stepId))) return { amount: 0, rate: 0, charge: null };
  const line = await tx.connectPrdRateVersionLine.findUnique({ where: { rate_version_id_unit_id: { rate_version_id: c.rateVersionId, unit_id: c.unitId } }, select: { rate: true } });
  const rate = line ? new D(line.rate) : new D(0);
  const amount = grams.mul(rate).toDecimalPlaces(0, D.ROUND_HALF_UP).toNumber();
  return { amount, rate: rate.toNumber(), charge: { unitId: c.unitId, rateVersionId: c.rateVersionId, lotId: c.lotId, partaiId: c.partaiId ?? null, grams, rate, amount, isRework: c.isRework ?? false } };
}

/** Charges by name, as a message carries them. */
export async function describeCharges(tx: Tx, charges: CostCharge[]): Promise<HandoverCost[]> {
  if (!charges.length) return [];
  const ids = <K extends keyof CostCharge>(k: K) => [...new Set(charges.map((c) => c[k]))] as number[];
  const [units, versions, trackings, partais] = await Promise.all([
    tx.connectRefUnit.findMany({ where: { id: { in: ids("unitId") } }, select: { id: true, unit_label: true } }),
    tx.connectPrdRateVersion.findMany({ where: { id: { in: ids("rateVersionId") } }, select: { id: true, rate_code: true } }),
    tx.prdTracking.findMany({ where: { id: { in: ids("lotId") } }, select: { id: true, tracking_no: true } }),
    tx.prdPartai.findMany({ where: { id: { in: ids("partaiId").filter(Boolean) } }, select: { id: true, partai_no: true, line: { select: { line_code: true } } } }),
  ]);
  const unit = new Map(units.map((u) => [u.id, u.unit_label]));
  const version = new Map(versions.map((v) => [v.id, v.rate_code]));
  const no = new Map(trackings.map((t) => [t.id, t.tracking_no]));
  const partai = new Map(partais.map((p) => [p.id, p]));
  return charges.map((c) => ({
    unitLabel: unit.get(c.unitId)!,
    rateVersionCode: version.get(c.rateVersionId)!,
    trackingNo: no.get(c.lotId)!,
    partaiNo: c.partaiId ? (partai.get(c.partaiId)?.partai_no ?? null) : null,
    lineCode: c.partaiId ? (partai.get(c.partaiId)?.line.line_code ?? null) : null,
    grams: c.grams.toString(),
    rate: c.rate.toString(),
    amount: c.amount,
    isRework: c.isRework,
  }));
}

// ---------------------------------------------------------------- reads

export type BucketView = {
  id: number;
  lotId: number;
  lotNo: string;
  itemId: number;
  itemLabel: string;
  itemName: string;
  uomLabel: string;
  unitId: number;
  unitLabel: string;
  unitName: string;
  stage: Stage;
  /** The step goods wait at (Persiapan / Sedang Dikerjakan), and what it does. */
  stepId: number | null;
  stepProcess: UnitStep["process"] | null;
  partaiId: number | null;
  partaiNo: string | null;
  /** The partai's line, and the routing the goods follow: the partai's, or before it the segment the No. Stok locked (P263, P347). */
  partaiLineId: number | null;
  partaiLineName: string | null;
  partaiRoutingId: number | null;
  jobId: number | null;
  jobNo: string | null;
  /** Bahan penolong (V8). */
  auxiliary: boolean;
  /** Turned back by this QC Check (W66). */
  qcCheckId: number | null;
  /** Gram held; null for an item with no gram of its own to read (`gramsOf`). */
  grams: number | null;
  /** Gram of one base unit: 1 for an item held in GR; for a document line of this bucket. */
  gramsEach: number | null;
  isBjl: boolean;
  expiry: string | null;
  qty: number;
  value: number;
  /** Input gram carried to the Unit's last process; non-zero only while Working (§2.3). */
  entryGrams: number;
  /** When it entered this stage: the Workspace's *Sejak* (W111). */
  since: string | null;
};

const bucketInclude = {
  tracking: { select: { tracking_no: true, expiry_date: true, prd_info: { select: { grams: true, routing_id: true } } } },
  item: { select: { item_label: true, item_name: true, is_bjl: true } },
  uom: { select: { uom_label: true } },
  unit: { select: { unit_label: true, unit_name: true } },
  step: { select: { process: true } },
  partai: { select: { partai_no: true, line_id: true, routing_id: true, line: { select: { line_name: true } } } },
  job: { select: { job_no: true } },
} as const;

type BucketRow = Prisma.PrdBalanceGetPayload<{ include: typeof bucketInclude }>;

function bucketGrams(b: BucketRow): number | null {
  if (b.uom.uom_label === GRAM_UOM) return b.qty_balance.toNumber();
  const each = b.tracking.prd_info?.grams;
  return each ? b.qty_balance.mul(each).toNumber() : null;
}

const view = (b: BucketRow): BucketView => ({
  id: b.id,
  lotId: b.tracking_id,
  lotNo: b.tracking.tracking_no,
  itemId: b.item_id,
  itemLabel: b.item.item_label,
  itemName: b.item.item_name,
  uomLabel: b.uom.uom_label,
  unitId: b.unit_id,
  unitLabel: b.unit.unit_label,
  unitName: b.unit.unit_name,
  stage: b.stage,
  stepId: b.unit_step_id,
  stepProcess: b.step?.process ?? null,
  partaiId: b.partai_id,
  partaiNo: b.partai?.partai_no ?? null,
  partaiLineId: b.partai?.line_id ?? null,
  partaiLineName: b.partai?.line.line_name ?? null,
  partaiRoutingId: b.partai?.routing_id ?? b.tracking.prd_info?.routing_id ?? null,
  jobId: b.job_id,
  jobNo: b.job?.job_no ?? null,
  auxiliary: b.auxiliary,
  qcCheckId: b.qc_check_id,
  grams: bucketGrams(b),
  gramsEach: b.uom.uom_label === GRAM_UOM ? 1 : (b.tracking.prd_info?.grams?.toNumber() ?? null),
  isBjl: b.item.is_bjl,
  expiry: iso(b.tracking.expiry_date),
  qty: b.qty_balance.toNumber(),
  value: b.value_balance.toNumber(),
  entryGrams: b.entry_grams_balance.toNumber(),
  since: iso(b.entered_at),
});

/**
 * Every bucket holding quantity, for the pickers of executions, transfers and
 * releases — filtered by unit or item; earliest expiry first, then lot.
 * `withIds` brings in buckets a stored document names, whatever they hold now.
 */
export async function availableBuckets(
  filter: { unitIds?: number[]; itemIds?: number[]; withIds?: number[]; stage?: Stage } = {},
  db: Db = prisma
): Promise<BucketView[]> {
  const rows = await db.prdBalance.findMany({
    where: {
      OR: [
        {
          qty_balance: { gt: 0 },
          ...(filter.stage ? { stage: filter.stage } : {}),
          ...(filter.unitIds?.length ? { unit_id: { in: filter.unitIds } } : {}),
          ...(filter.itemIds?.length ? { item_id: { in: filter.itemIds } } : {}),
        },
        ...(filter.withIds?.length ? [{ id: { in: filter.withIds } }] : []),
      ],
    },
    include: bucketInclude,
  });
  return rows
    .map(view)
    .sort((a, b) => (a.expiry ?? "9999").localeCompare(b.expiry ?? "9999") || a.lotNo.localeCompare(b.lotNo) || a.unitLabel.localeCompare(b.unitLabel));
}

/** The buckets by id, whatever they hold — for a stored document's lines. */
export async function bucketsByIds(ids: number[], db: Db = prisma): Promise<Map<number, BucketView>> {
  if (!ids.length) return new Map();
  const rows = await db.prdBalance.findMany({ where: { id: { in: [...new Set(ids)] } }, include: bucketInclude });
  return new Map(rows.map((r) => [r.id, view(r)]));
}

/** The rate each bucket would be costed at today, by bucket id, without locking anything (a form's preview); 0 before the Unit's last step. */
export async function ratesOfBuckets(rows: { id: number; lotId: number; unitId: number; partaiId: number | null; stepId: number | null }[], db: Db = prisma): Promise<Map<number, number>> {
  if (!rows.length) return new Map();
  const [partais, infos, active] = await Promise.all([
    db.prdPartai.findMany({ where: { id: { in: rows.flatMap((r) => (r.partaiId ? [r.partaiId] : [])) } }, select: { id: true, rate_version_id: true } }),
    db.prdTrackingInfo.findMany({ where: { tracking_id: { in: rows.map((r) => r.lotId) } }, select: { tracking_id: true, rate_version_id: true } }),
    db.connectPrdRateVersion.findFirst({ where: { status: "Active" }, select: { id: true } }),
  ]);
  const byPartai = new Map(partais.map((p) => [p.id, p.rate_version_id]));
  const byLot = new Map(infos.map((i) => [i.tracking_id, i.rate_version_id]));
  const versionOf = (r: (typeof rows)[number]) => (r.partaiId ? byPartai.get(r.partaiId) : (byLot.get(r.lotId) ?? active?.id)) ?? null;
  const versions = [...new Set(rows.flatMap((r) => versionOf(r) ?? []))];
  const [lines, steps] = await Promise.all([
    db.connectPrdRateVersionLine.findMany({ where: { rate_version_id: { in: versions } }, select: { rate_version_id: true, unit_id: true, rate: true } }),
    db.connectRefUnitStep.findMany({ where: { unit_id: { in: [...new Set(rows.map((r) => r.unitId))] } }, select: { id: true, unit_id: true, seq: true } }),
  ]);
  const lastSeq = new Map<number, number>();
  for (const s of steps) lastSeq.set(s.unit_id, Math.max(lastSeq.get(s.unit_id) ?? 0, s.seq));
  const lastStep = new Set(steps.filter((s) => lastSeq.get(s.unit_id) === s.seq).map((s) => s.id));
  const rate = new Map(lines.map((l) => [`${l.rate_version_id}:${l.unit_id}`, l.rate.toNumber()]));
  return new Map(rows.map((r) => [r.id, r.stepId != null && lastStep.has(r.stepId) ? (rate.get(`${versionOf(r)}:${r.unitId}`) ?? 0) : 0]));
}

/** Σ value held in production now, per item — what the WIP accounts should hold. */
export async function wipByItem(db: Db = prisma): Promise<Map<number, number>> {
  const rows = await db.prdBalance.groupBy({ by: ["item_id"], _sum: { value_balance: true }, where: { value_balance: { not: 0 } } });
  return new Map(rows.map((r) => [r.item_id, r._sum.value_balance?.toNumber() ?? 0]));
}

/** The Assign Unit before the partai: they carry a result note to Penyebaran (W42). */
export async function preparationNoteUnits(db: Db = prisma): Promise<Set<number>> {
  const steps = await db.connectPrdRoutingStep.findMany({
    where: { routing: { line_id: null, status: "Active" }, unit: { steps: { some: { process: "Assign" } } } },
    select: { unit_id: true },
  });
  return new Set(steps.map((s) => s.unit_id));
}

/**
 * Whether a Unit is a checkpoint of the routing a partai follows (T5): leaving it
 * takes the whole partai at once. Says where the rest of the partai is, so the
 * caller can name it.
 */
export async function partaiHoldings(partaiId: number, db: Db = prisma): Promise<{ id: number; unitId: number; unitLabel: string; stage: Stage; qty: number; lotNo: string }[]> {
  const rows = await db.prdBalance.findMany({
    where: { partai_id: partaiId, qty_balance: { gt: 0 }, auxiliary: false },
    select: { id: true, unit_id: true, stage: true, qty_balance: true, unit: { select: { unit_label: true } }, tracking: { select: { tracking_no: true } } },
  });
  return rows.map((r) => ({ id: r.id, unitId: r.unit_id, unitLabel: r.unit.unit_label, stage: r.stage, qty: r.qty_balance.toNumber(), lotNo: r.tracking.tracking_no }));
}

/** The No. Stok by id with their item, for documents that name goods by id only. */
/**
 * Takes a No. Stok the ERP sent into Produksi's register (P341 C-5): the same number, item and
 * expiry, named by the document that took it in. One already known is used again, if it is the
 * same item; goods may come back to production under the number they left with.
 */
export async function registerReceivedStock(
  tx: Tx,
  r: { trackingNo: string; itemId: number; expiry: Date | null; date: Date; sourceNo: string; actorId: number }
): Promise<{ id: number }> {
  const known = await tx.prdTracking.findUnique({ where: { tracking_no: r.trackingNo }, select: { id: true, item_id: true } });
  if (known) {
    if (known.item_id !== r.itemId) throw new ProductionRefusal(`No. Stok ${r.trackingNo} sudah dipakai barang lain di Produksi.`);
    return { id: known.id };
  }
  const row = await tx.prdTracking.create({
    data: { tracking_no: r.trackingNo, item_id: r.itemId, expiry_date: r.expiry, tracking_date: r.date, source_no: r.sourceNo, created_by: r.actorId },
    select: { id: true },
  });
  return row;
}

/** A No. Stok by its number: how a message from the ERP names goods (P317). */
export async function trackingByNo(db: Db, no: string): Promise<{ id: number; itemId: number } | null> {
  const t = await db.prdTracking.findUnique({ where: { tracking_no: no }, select: { id: true, item_id: true } });
  return t ? { id: t.id, itemId: t.item_id } : null;
}

export async function trackingsByIds(ids: number[], db: Db = prisma): Promise<Map<number, { no: string; itemLabel: string; itemName: string; uomLabel: string }>> {
  if (!ids.length) return new Map();
  const rows = await db.prdTracking.findMany({
    where: { id: { in: [...new Set(ids)] } },
    select: { id: true, tracking_no: true, item: { select: { item_label: true, item_name: true, base_uom: { select: { uom_label: true } } } } },
  });
  return new Map(rows.map((r) => [r.id, { no: r.tracking_no, itemLabel: r.item.item_label, itemName: r.item.item_name, uomLabel: r.item.base_uom.uom_label }]));
}

/** The Jobs by id: their number and the No. Stok each was picked up from (W98). */
export async function jobsByIds(ids: number[], db: Db = prisma): Promise<Map<number, { no: string; trackingId: number | null }>> {
  if (!ids.length) return new Map();
  const rows = await db.prdJob.findMany({ where: { id: { in: [...new Set(ids)] } }, select: { id: true, job_no: true, tracking_id: true } });
  return new Map(rows.map((r) => [r.id, { no: r.job_no, trackingId: r.tracking_id }]));
}

/** Partai numbers by id, for documents that keep a partai per line. */
export async function partaiNosByIds(ids: number[], db: Db = prisma): Promise<Map<number, string>> {
  if (!ids.length) return new Map();
  const rows = await db.prdPartai.findMany({ where: { id: { in: ids } }, select: { id: true, partai_no: true } });
  return new Map(rows.map((r) => [r.id, r.partai_no]));
}

/** Every partai, newest first: a report's filter. */
export async function allPartai(db: Db = prisma): Promise<{ id: number; no: string }[]> {
  const rows = await db.prdPartai.findMany({ orderBy: { id: "desc" }, select: { id: true, partai_no: true } });
  return rows.map((p) => ({ id: p.id, no: p.partai_no }));
}
