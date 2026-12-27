import "server-only";

import { prisma } from "@/lib/prisma";
import type { Prisma } from "@/generated/prisma/client";
import { nextDocumentNumber, taxSeriesPrefix } from "./document-number";
import { formatQty } from "@/lib/format";
import { BASE_CURRENCY_LABEL } from "./currency";
import { checkTransactionDate, holdPostingPeriod, PeriodShut } from "./fiscal";
import { PostingDryRun, describeJournalLines, journalNumbersByIds, postJournal, type JournalLineInput, type JournalPreviewResult } from "./journal";
import { weigh, type Weighing, type WeighingResult, type WeighingRule } from "./receipt-weighting";
import { lockPurchaseOrder, receiptNoteSources, recordPurchaseOrderReceived, type ReceiptNoteSource } from "./purchase-order";
import { AVAILABLE_STATUS, InventoryRefusal, assertNewTrackingNo, receiveStock, warehouseLocationOptions, type WarehouseLocationOption } from "./inventory";
import { fallbackAccounts, isTransitWarehouse, notTransitWarehouse, TRANSIT_WAREHOUSE_REFUSED } from "./system-settings";
import { accountsForItems } from "./item-account";
import { lockSalesReturn, recordSalesReturnReceived, returnReceiptSources, type ReturnReceiptSource } from "./sales-return";
import { carryOutPurchaseDecision, lockPurchaseReturnDecision, purchaseDecisionsToCarry, type CarriedPurchaseDecision } from "./purchase-return-decision";
import { RETURN_OUTCOME_TEXT, type ReturnOutcome } from "./return-decision-workflow";
import { noteLineClearing, recordDeliveryNoteReturned, returnSourceTrackings, type ReturnSourceTracking } from "./delivery-note";
import {
  PURCHASE_RECEIPT,
  RETURN_REDELIVERY,
  SALES_RETURN,
  RECEIPT_NOTE_HOLDS_QTY,
  RECEIPT_NOTE_TRANSITIONS,
  cumulativeShare,
  lotBaseQtys,
  receiptNoteIsEditable,
  receivedBaseQty,
  receivesRest,
  receiptNoteTransitionAllowed,
  type ReceiptNoteAction,
  type ReceiptNoteStatus,
} from "./receipt-note-workflow";
import { receiptNotePurpose, type ReceiptNotePurposeKey } from "./receipt-note-purposes";
import { taxScale } from "./sales-tax";

/**
 * The Receipt Note module (P125, Purchasing-Concept.md B17–B22): its tables are
 * `log_receipt_note`, `log_receipt_note_line` and `log_receipt_note_tracking`, and
 * nothing else names them.
 *
 * **Standalone** (P106): a purpose and a weak source pair, each line naming
 * its source line and carrying its own item, unit and factor. Its one purpose,
 * `purchase_receipt`, takes from one Open Purchase Order; one order may be
 * received in many notes, never beyond its lines. A **Barang with Kelola Stok**
 * comes in split into lots made here (B19); any other Barang and every **Jasa**
 * is an expense — a Jasa receipt is the service acceptance. Each line is worth
 * its cumulative share of the PO line's DPP (B20), PPN never entering stock or
 * expense. Posting writes the stock books through the inventory module and one
 * journal: Dr Persediaan / Beban, Cr Barang Diterima Belum Ditagih (B21, B22).
 *
 * The Purchase Order is read through `receiptNoteSources`, locked through
 * `lockPurchaseOrder` and told what came in through `recordPurchaseOrderReceived`.
 */

type Db = Prisma.TransactionClient | typeof prisma;

export type ReceiptNoteHeaderInput = {
  /** `purchase_receipt` when not said; fixed once saved. */
  purpose?: string;
  source_doc_id: number | null;
  rn_date: string;
  warehouse_id: number | null;
  supplier_dn_no: string;
  note: string;
};

/** One lot a line comes in as — and, in a warehouse that has locations, where it is put. */
export type ReceiptNoteLotInput = {
  tracking_no: string;
  expiry_date: string;
  location_id?: number | null;
  /** In the line's unit (P338); the base quantity is worked out here, never sent. */
  qty: number | string;
  /** `sales_return`: the Delivery Note tracking row the goods left on, and the status they come back under. */
  source_tracking_id?: number | null;
  stock_status_id?: number | null;
};

export type ReceiptNoteLineInput = {
  source_doc_line_id: number | null;
  /** In the source line's unit. For a weighed line, what the supplier's SJ says (P321). */
  qty: number | string;
  note: string;
  /** What the scale said, in Kg; empty while the line is not weighed yet. */
  qty_weighting?: number | string | null;
  /** The Timbangan a saved weighing was made with; read at Posting only, never from a form. */
  weighing_rule?: WeighingRule;
  /** Only for a Kelola Stok line. */
  lots?: ReceiptNoteLotInput[];
};

export type ReceiptNoteResult = { ok: true; id: number; rnNo: string } | { ok: false; errors: Record<string, string> };

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const asDate = (d: string) => new Date(`${d}T00:00:00Z`);
const isoDay = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : "");
const lineKey = (i: number, field: string) => `lines.${i}.${field}`;
const text = (v: string | null | undefined) => String(v ?? "").trim() || null;
const QTY_SCALE = 10_000;
const units = (n: number) => Math.round(n * QTY_SCALE);
const fromUnits = (u: number) => u / QTY_SCALE;
/** A quantity in the PO's unit may carry six decimals (P320). */
const fine = (n: number) => Math.round(n * 1_000_000);
const fromFine = (n: number) => n / 1_000_000;
const qtyText = formatQty;
const num = (v: unknown) => Number(String(v ?? "").replace(",", "."));

async function docTypeId(db: Db, table: string): Promise<number> {
  const row = await db.sysDocType.findFirst({ where: { doc_table: table }, select: { id: true } });
  if (!row) throw new Error(`Jenis dokumen ${table} belum terdaftar. Jalankan db:seed.`);
  return row.id;
}

/** What other notes — Draft or Posted, not `exceptId` — hold of each PO line. */
async function heldByLines(db: Db, lineIds: number[], exceptId: number | null): Promise<Map<number, { qty: number; base: number }>> {
  if (!lineIds.length) return new Map();
  const rows = await db.logReceiptNoteLine.groupBy({
    by: ["source_doc_line_id"],
    where: {
      source_doc_line_id: { in: lineIds },
      receipt_note: { purpose: PURCHASE_RECEIPT, status: { in: RECEIPT_NOTE_HOLDS_QTY }, ...(exceptId ? { id: { not: exceptId } } : {}) },
    },
    _sum: { qty: true, base_qty: true },
  });
  return new Map(rows.map((r) => [r.source_doc_line_id, { qty: r._sum?.qty?.toNumber() ?? 0, base: r._sum?.base_qty?.toNumber() ?? 0 }]));
}

// ---------------------------------------------------------------- options

export type RnSourceLine = ReceiptNoteSource["lines"][number] & { held: number; heldBase: number };
export type RnSourceOption = Omit<ReceiptNoteSource, "lines"> & { lines: RnSourceLine[] };

export type ReceiptNoteOptions = {
  orders: RnSourceOption[];
  warehouses: {
    id: number;
    label: string;
    name: string;
    active: boolean;
    /** The warehouse has locations (P267): each lot row names one of `locations`. */
    useLocation: boolean;
    locations: WarehouseLocationOption[];
  }[];
};

async function sourceOptions(db: Db, filter: { ids?: number[]; openOnly?: boolean }, exceptId: number | null): Promise<RnSourceOption[]> {
  const sources = await receiptNoteSources(filter, db);
  const held = await heldByLines(db, sources.flatMap((s) => s.lines.map((l) => l.id)), exceptId);
  return sources.map((s) => ({ ...s, lines: s.lines.map((l) => ({ ...l, held: held.get(l.id)?.qty ?? 0, heldBase: held.get(l.id)?.base ?? 0 })) }));
}

/** Open Purchase Orders with something left to receive, or the one a stored note names. */
export async function receiptNoteOptions(current: { id: number; sourceId: number } | null = null): Promise<ReceiptNoteOptions> {
  const [orders, warehouses] = await Promise.all([
    current
      ? sourceOptions(prisma, { ids: [current.sourceId] }, current.id)
      : sourceOptions(prisma, { openOnly: true }, null).then((os) => os.filter((o) => o.lines.some((l) => fine(l.qty) > fine(l.held)))),
    prisma.refWarehouse.findMany({ where: await notTransitWarehouse(), orderBy: { warehouse_label: "asc" } }),
  ]);
  const locations = await warehouseLocationOptions(warehouses.map((w) => w.id));
  return {
    orders,
    warehouses: warehouses.map((w) => ({
      id: w.id,
      label: w.warehouse_label,
      name: w.warehouse_name,
      active: w.status === "Active",
      useLocation: (locations.get(w.id)?.length ?? 0) > 0,
      locations: locations.get(w.id) ?? [],
    })),
  };
}

// ------------------------------------------------------------- validation

type CheckedLot = {
  seq: number;
  tracking_no: string | null;
  expiry_date: Date | null;
  location_id: number | null;
  qty: number;
  base_qty: number;
  tracking_id?: number;
  source_tracking_id?: number;
  stock_status_id: number;
};

/** Where a receipt's lots may be put: nothing to choose, or one of the warehouse's locations. */
type Place = { useLocation: boolean; locations: Map<number, WarehouseLocationOption> };
type CheckedLine = {
  line_no: number;
  source_doc_line_id: number;
  item_id: number;
  uom_id: number;
  uom_factor: number;
  qty: number;
  base_qty: number;
  is_stock: boolean;
  note: string | null;
  lots: CheckedLot[];
  weighting: (Weighing & { sj: number; scale: number; rule: WeighingRule }) | null;
};
type Checked = {
  source: RnSourceOption;
  data: {
    purpose: string;
    source_doc_type_id: number;
    source_doc_id: number;
    source_no: string;
    partner_id: number;
    warehouse_id: number | null;
    rn_date: Date;
    supplier_dn_no: string | null;
    note: string | null;
  };
  lines: CheckedLine[];
};

/**
 * Every rule a Receipt Note must satisfy to be saved — and, run again inside
 * the posting transaction with the Purchase Order locked and `forPosting`, to
 * be posted. A Draft's lots may be partial; posting needs them in full.
 */
export async function checkReceiptNote(
  db: Db,
  header: ReceiptNoteHeaderInput,
  lines: ReceiptNoteLineInput[],
  selfId: number | null,
  forPosting = false
): Promise<{ ok: true; c: Checked } | { ok: false; errors: Record<string, string> }> {
  const errors: Record<string, string> = {};
  // A purchase comes in as Tersedia (P341 step 0: every tracking row names its status).
  const available = (await db.sysStockStatus.findUniqueOrThrow({ where: { status_label: AVAILABLE_STATUS }, select: { id: true } })).id;
  const poId = Number(header.source_doc_id) || null;
  const source = poId ? (await sourceOptions(db, { ids: [poId] }, selfId))[0] : undefined;
  if (!poId) errors.source_doc_id = "Pilih Purchase Order.";
  else if (!source) errors.source_doc_id = "Purchase Order tidak ditemukan.";
  else if (source.status !== "Open") errors.source_doc_id = "Purchase Order harus berstatus Open.";
  else if (!source.supplierActive) errors.source_doc_id = "Supplier pada Purchase Order ini sudah nonaktif.";

  const rnDate = String(header.rn_date ?? "").trim();
  if (!DAY.test(rnDate)) errors.rn_date = "Tanggal terima wajib diisi.";
  else if (source && rnDate < source.orderDate) errors.rn_date = "Tidak boleh sebelum tanggal Purchase Order.";

  // A Barang receipt names where the goods come in; a Jasa receipt has none.
  let warehouseId: number | null = null;
  const place: Place = { useLocation: false, locations: new Map() };
  if (source?.itemType === "Barang") {
    warehouseId = Number(header.warehouse_id) || null;
    if (!warehouseId) errors.warehouse_id = "Pilih Gudang.";
    else {
      const w = await db.refWarehouse.findUnique({ where: { id: warehouseId }, select: { status: true } });
    if (w && (await isTransitWarehouse(warehouseId, db))) errors.warehouse_id = TRANSIT_WAREHOUSE_REFUSED;
      if (!w || w.status !== "Active") errors.warehouse_id = "Gudang tidak ditemukan atau nonaktif.";
      else {
        const own = (await warehouseLocationOptions([warehouseId], db)).get(warehouseId) ?? [];
        place.useLocation = own.length > 0;
        place.locations = new Map(own.map((l) => [l.id, l]));
      }
    }
  }

  const raw = Array.isArray(lines) ? lines : [];
  if (!raw.length) errors._lines = "Tambahkan minimal satu baris.";
  const byId = new Map((source?.lines ?? []).map((l) => [l.id, l]));
  const seen = new Set<number>();
  const out: CheckedLine[] = [];
  for (const [i, l] of raw.entries()) {
    const lineId = Number(l.source_doc_line_id) || null;
    const po = lineId ? byId.get(lineId) : undefined;
    if (!po) {
      if (source) errors[lineKey(i, "source_doc_line_id")] = "Baris bukan bagian Purchase Order ini.";
      continue;
    }
    if (seen.has(po.id)) {
      errors[lineKey(i, "source_doc_line_id")] = `${po.itemLabel} dipilih lebih dari sekali.`;
      continue;
    }
    seen.add(po.id);
    const qty = num(l.qty);
    const left = fromFine(fine(po.qty) - fine(po.held));
    if (!Number.isFinite(qty) || !(qty > 0)) {
      errors[lineKey(i, "qty")] = "Isi jumlah lebih dari 0.";
      continue;
    }
    // What a line has left may carry more decimals than anyone types.
    if (Math.abs(qty * QTY_SCALE - units(qty)) > 1e-6 && fine(qty) !== fine(left)) {
      errors[lineKey(i, "qty")] = "Paling banyak 4 angka desimal.";
      continue;
    }
    // No over-receipt (B18): more than ordered is a change to the PO.
    if (fine(qty) > fine(left)) {
      errors[lineKey(i, "qty")] = `Melebihi sisa Purchase Order (${qtyText(left)} ${po.uomLabel}).`;
      continue;
    }
    let lineQty = receivesRest(qty, po) ? left : fromFine(fine(qty));
    let baseQty = receivedBaseQty(qty, po);
    // A weighed line's SJ is only what the supplier says: the scale decides (P321).
    // Posting keeps the Timbangan the weighing was made with.
    const rule = po.isStock ? ((forPosting ? l.weighing_rule : undefined) ?? po.weighting) : null;
    let weighting: CheckedLine["weighting"] = null;
    if (rule) {
      const typed = String(l.qty_weighting ?? "").trim();
      if (typed) {
        const scale = num(typed);
        if (!Number.isFinite(scale) || !(scale > 0) || scale >= 1e12) {
          errors[lineKey(i, "qty")] = "Isi hasil timbangan lebih dari 0.";
          continue;
        }
        const w = weigh({ sj: lineQty, sjBase: baseQty, factor: po.uomFactor, scale: fromFine(fine(scale)), rule });
        if (!(w.receivedBase > 0) || !(w.received > 0)) {
          errors[lineKey(i, "qty")] = "Hasil timbangan tidak menghasilkan Qty Terima. Hapus barisnya.";
          continue;
        }
        weighting = { ...w, sj: lineQty, scale: fromFine(fine(scale)), rule };
        lineQty = w.received;
        baseQty = w.receivedBase;
      } else if (forPosting) {
        errors[lineKey(i, "qty")] = `${po.itemLabel} belum ditimbang.`;
        continue;
      }
    }
    if (!(baseQty > 0)) {
      errors[lineKey(i, "qty")] = "Qty terlalu kecil dalam satuan dasar.";
      continue;
    }
    const lots = checkLots(l.lots, po, lineQty, baseQty, place, forPosting, available);
    if (!lots.ok) {
      errors[lineKey(i, "lots")] = lots.error;
      continue;
    }
    out.push({
      line_no: out.length + 1,
      source_doc_line_id: po.id,
      item_id: po.itemId,
      uom_id: po.uomId,
      uom_factor: po.uomFactor,
      qty: lineQty,
      base_qty: baseQty,
      is_stock: po.isStock,
      note: text(l.note),
      lots: lots.lots,
      weighting,
    });
  }
  if (!errors._lines && Object.keys(errors).some((k) => k.startsWith("lines."))) errors._lines = "Ada baris yang perlu diperbaiki.";
  if (Object.keys(errors).length || !source) return { ok: false, errors };
  return {
    ok: true,
    c: {
      source,
      data: {
        purpose: PURCHASE_RECEIPT,
        source_doc_type_id: await docTypeId(db, "pur_order"),
        source_doc_id: source.id,
        source_no: source.orderNo,
        partner_id: source.supplierId,
        warehouse_id: warehouseId,
        rn_date: asDate(rnDate),
        supplier_dn_no: text(header.supplier_dn_no),
        note: text(header.note),
      },
      lines: out,
    },
  };
}

/**
 * A line's lots (B19), counted in the line's unit (P338), each lot's base
 * quantity being its share of the line's. A Kelola Stok line comes in as one or
 * more lots, each more than 0, an expiry where the item has one; together never
 * more than the line, and to be posted exactly the line. Any other line takes
 * none. In a warehouse that has locations each lot row names one of its active locations
 * (a Draft may leave it empty; posting may not), and one lot may be split over
 * several locations, once in each.
 */
function checkLots(
  raw: ReceiptNoteLotInput[] | undefined,
  line: Pick<RnSourceLine, "isStock" | "itemLabel" | "uomLabel" | "baseUomLabel" | "hasExpiry">,
  lineQty: number,
  lineBase: number,
  place: Place,
  forPosting: boolean,
  statusId: number
): { ok: true; lots: CheckedLot[] } | { ok: false; error: string } {
  const list = Array.isArray(raw) ? raw : [];
  if (!line.isStock) return list.length ? { ok: false, error: `${line.itemLabel} tidak dikelola stok, jadi tidak memakai lot.` } : { ok: true, lots: [] };
  const seen = new Set<string>();
  const lots: Omit<CheckedLot, "base_qty">[] = [];
  let total = 0;
  for (const p of list) {
    const lotNo = String(p.tracking_no ?? "").trim().toUpperCase() || null;
    const locationId = Number(p.location_id) || null;
    const location = locationId ? place.locations.get(locationId) : undefined;
    if (!place.useLocation && locationId) return { ok: false, error: "Gudang ini tidak memakai lokasi." };
    if (locationId && !location) return { ok: false, error: "Lokasi tidak ada di gudang ini. Pilih ulang lokasinya." };
    if (location && !location.active) return { ok: false, error: `Lokasi ${location.label} nonaktif.` };
    if (place.useLocation && !locationId && forPosting) return { ok: false, error: `${line.itemLabel}: pilih lokasi setiap lot.` };
    const key = `${lotNo}:${locationId ?? 0}`;
    if (lotNo && seen.has(key)) return { ok: false, error: `Lot ${lotNo}${location ? ` di ${location.label}` : ""} diisi lebih dari sekali.` };
    if (lotNo) seen.add(key);
    const qty = num(p.qty);
    if (!Number.isFinite(qty) || !(qty > 0)) return { ok: false, error: "Isi jumlah setiap lot lebih dari 0." };
    // Six is what a column holds; who may use more than four is checked below.
    if (Math.abs(qty - fromFine(fine(qty))) > 1e-9) return { ok: false, error: "Jumlah lot paling banyak 6 angka desimal." };
    const expiry = String(p.expiry_date ?? "").trim();
    if (expiry && !DAY.test(expiry)) return { ok: false, error: "Tanggal kadaluarsa tidak valid." };
    if (line.hasExpiry && !expiry && forPosting) return { ok: false, error: `${line.itemLabel} memiliki kadaluarsa: isi tanggal kadaluarsa setiap lot.` };
    total += fine(qty);
    lots.push({ seq: lots.length + 1, tracking_no: lotNo, expiry_date: expiry ? asDate(expiry) : null, location_id: locationId, stock_status_id: statusId, qty: fromFine(fine(qty)) });
  }
  if (total > fine(lineQty)) return { ok: false, error: `Jumlah lot (${qtyText(fromFine(total))}) melebihi yang diterima (${qtyText(lineQty)} ${line.uomLabel}).` };
  // Four decimals are typed (P359); only the one lot taking the rest of a
  // calculated line quantity may carry more.
  const finer = lots.filter((x) => Math.abs(x.qty * QTY_SCALE - units(x.qty)) > 1e-6).length;
  if (finer > 1 || (finer === 1 && total !== fine(lineQty))) {
    return { ok: false, error: "Jumlah lot paling banyak 4 angka desimal; hanya lot yang mengambil sisa baris boleh lebih." };
  }
  if (forPosting && total !== fine(lineQty)) {
    return { ok: false, error: `${line.itemLabel}: lot baru ${qtyText(fromFine(total))} dari ${qtyText(lineQty)} ${line.uomLabel}. Lengkapi lotnya.` };
  }
  const base = lotBaseQtys(lineQty, lineBase, lots.map((x) => x.qty));
  if (base.some((b) => !(b > 0))) return { ok: false, error: `Jumlah lot terlalu kecil dalam ${line.baseUomLabel}.` };
  return { ok: true, lots: lots.map((x, i) => ({ ...x, base_qty: base[i] })) };
}

// ------------------------------------------------------------------ writes

async function nextRnNo(db: Db, date: Date, isTaxable: boolean): Promise<string> {
  return nextDocumentNumber(taxSeriesPrefix("RN", isTaxable), date, async (series) => {
    const row = await db.logReceiptNote.findFirst({ where: { rn_no: { startsWith: series } }, orderBy: { id: "desc" }, select: { rn_no: true } });
    return row?.rn_no ?? null;
  });
}

async function audit(db: Db, id: number, action: "TAMBAH" | "UPDATE", event: string, by: number) {
  await db.auditLog.create({ data: { entity_key: "log_receipt_note", row_id: id, action, event, by } });
}

class Refused extends Error {
  constructor(readonly errors: Record<string, string>) {
    super("refused");
  }
}

async function refusable<T>(run: () => Promise<T>): Promise<T | { ok: false; errors: Record<string, string> }> {
  try {
    return await run();
  } catch (e) {
    if (e instanceof Refused) return { ok: false, errors: e.errors };
    if (e instanceof PeriodShut) return { ok: false, errors: { _form: e.message } };
    if (e instanceof InventoryRefusal) return { ok: false, errors: { _form: `Belum bisa diposting: ${e.message}` } };
    if (e instanceof PostingDryRun) return { ok: true, journal: e.lines } as T;
    throw e;
  }
}

const weightingData = (w: NonNullable<CheckedLine["weighting"]>) => ({
  qty_sj: w.sj,
  item_weight: w.rule.itemWeight,
  qty_calculated: w.calculated,
  receiving_tolerance: w.rule.tolerance,
  lower_tolerance: w.lower,
  upper_tolerance: w.upper,
  qty_weighting: w.scale,
  weighting_result: w.result,
  qty_received: w.received,
  qty_bonus: w.bonus,
});

const lineCreate = ({ lots, weighting, ...l }: CheckedLine) => ({
  ...l,
  trackings: { create: lots },
  ...(weighting ? { weighting: { create: { ...weightingData(weighting), uom_id: l.uom_id, uom_factor: l.uom_factor } } } : {}),
});

/** What saving a note asks of its purpose: the lock its source takes, and its rules (P268). */
function byPurpose(purpose: string | undefined): {
  lock(tx: Prisma.TransactionClient, sourceId: number): Promise<void>;
  check(
    tx: Prisma.TransactionClient,
    header: ReceiptNoteHeaderInput,
    lines: ReceiptNoteLineInput[],
    selfId: number | null
  ): Promise<{ ok: true; c: { data: Checked["data"]; lines: CheckedLine[]; isTaxable: boolean } } | { ok: false; errors: Record<string, string> }>;
} {
  if (purpose === RETURN_REDELIVERY) return { lock: lockPurchaseReturnDecision, check: checkRedeliveryReceipt };
  const [lock, check] = purpose === SALES_RETURN ? ([lockSalesReturn, checkReturnReceipt] as const) : ([lockPurchaseOrder, checkReceiptNote] as const);
  return {
    lock,
    async check(...args) {
      const r = await check(...args);
      return r.ok ? { ok: true, c: { data: r.c.data, lines: r.c.lines, isTaxable: r.c.source.isTaxable } } : r;
    },
  };
}

export async function createReceiptNote(header: ReceiptNoteHeaderInput, lines: ReceiptNoteLineInput[], actorId: number): Promise<ReceiptNoteResult> {
  const sourceId = Number(header.source_doc_id) || null;
  const p = byPurpose(header.purpose);
  return refusable(async () => {
    const made = await prisma.$transaction(async (tx) => {
      if (sourceId) await p.lock(tx, sourceId);
      const r = await p.check(tx, header, lines, null);
      if (!r.ok) throw new Refused(r.errors);
      const row = await tx.logReceiptNote.create({
        data: {
          ...r.c.data,
          // A receipt follows its source's series (P109).
          rn_no: await nextRnNo(tx, r.c.data.rn_date, r.c.isTaxable),
          created_by: actorId,
          lines: { create: r.c.lines.map(lineCreate) },
        },
      });
      await audit(tx, row.id, "TAMBAH", "create", actorId);
      return row;
    });
    return { ok: true as const, id: made.id, rnNo: made.rn_no };
  });
}

export async function updateReceiptNote(id: number, header: ReceiptNoteHeaderInput, lines: ReceiptNoteLineInput[], actorId: number): Promise<ReceiptNoteResult> {
  const current = await prisma.logReceiptNote.findUnique({ where: { id }, select: { status: true, rn_no: true, source_doc_id: true, purpose: true } });
  if (!current) return { ok: false, errors: { _form: "Receipt Note tidak ditemukan." } };
  if (!receiptNoteIsEditable(current.status as ReceiptNoteStatus)) return { ok: false, errors: { _form: "Receipt Note yang sudah diposting atau dibatalkan tidak dapat diubah." } };
  if (Number(header.source_doc_id) !== current.source_doc_id) {
    return { ok: false, errors: { source_doc_id: "Sumber tidak dapat diganti. Buat Receipt Note baru untuk sumber lain." } };
  }
  const p = byPurpose(current.purpose);
  return refusable(async () => {
    await prisma.$transaction(async (tx) => {
      await p.lock(tx, current.source_doc_id);
      const r = await p.check(tx, header, lines, id);
      if (!r.ok) throw new Refused(r.errors);
      const done = await tx.logReceiptNote.updateMany({ where: { id, status: "Draft" }, data: { ...r.c.data, updated_by: actorId } });
      if (done.count !== 1) throw new Refused({ _form: "Receipt Note berubah saat diproses. Muat ulang halaman." });
      await tx.logReceiptNoteLine.deleteMany({ where: { receipt_note_id: id } });
      for (const l of r.c.lines) await tx.logReceiptNoteLine.create({ data: { ...lineCreate(l), receipt_note_id: id } });
      await audit(tx, id, "UPDATE", "update", actorId);
    });
    return { ok: true as const, id, rnNo: current.rn_no };
  });
}

type StoredNote = Prisma.LogReceiptNoteGetPayload<{ include: { lines: { include: { trackings: true; weighting: true } } } }>;
const WITH_LOTS = { lines: { include: { trackings: { orderBy: { seq: "asc" as const } }, weighting: true }, orderBy: { line_no: "asc" as const } } };

function asInput(n: StoredNote): { header: ReceiptNoteHeaderInput; lines: ReceiptNoteLineInput[] } {
  return {
    header: {
      purpose: n.purpose,
      source_doc_id: n.source_doc_id,
      rn_date: isoDay(n.rn_date),
      warehouse_id: n.warehouse_id,
      supplier_dn_no: n.supplier_dn_no ?? "",
      note: n.note ?? "",
    },
    lines: [...n.lines]
      .sort((a, b) => a.line_no - b.line_no)
      .map((l) => ({
        source_doc_line_id: l.source_doc_line_id,
        qty: (l.weighting?.qty_sj ?? l.qty).toNumber(),
        note: l.note ?? "",
        ...(l.weighting
          ? {
              qty_weighting: l.weighting.qty_weighting.toNumber(),
              weighing_rule: { itemWeight: l.weighting.item_weight.toNumber(), tolerance: l.weighting.receiving_tolerance.toNumber() },
            }
          : {}),
        lots: l.trackings.map((p) => ({
          tracking_no: p.tracking_no ?? "",
          expiry_date: isoDay(p.expiry_date),
          location_id: p.location_id,
          qty: p.qty.toNumber(),
          source_tracking_id: p.source_tracking_id,
          stock_status_id: p.stock_status_id,
        })),
      })),
  };
}

// --------------------------------------------------------------- posting

/** The journal Posting would write now — Posting run as a dry run and rolled back (P103). */
export async function receiptNotePreview(id: number, actorId: number): Promise<JournalPreviewResult> {
  try {
    const r = await transitionReceiptNote(id, "post", actorId, undefined, { dryRun: true });
    if (!r.ok) return r;
    return { ok: true, lines: await describeJournalLines(r.journal ?? []) };
  } catch (e) {
    if (e instanceof Error) return { ok: false, errors: { _form: e.message } };
    throw e;
  }
}

export type ReceiptPostOptions = { dryRun?: boolean };

export type ReceiptNoteTransitionResult =
  | { ok: true; closed?: string[]; journal?: JournalLineInput[] }
  | { ok: false; errors: Record<string, string> };

/**
 * Runs one lifecycle step. **Posting**, in one transaction with the Purchase
 * Order locked: checks the stored note again, values each line at its
 * cumulative share of the PO line's DPP after what posted receipts brought in
 * (B20) and each lot at its share of the line, brings the Kelola Stok lots in
 * through `receiveStock` — a lot left without a number is numbered after the
 * note — writes Dr Persediaan / Beban per item's Kategori Item, Cr Barang
 * Diterima Belum Ditagih naming the supplier, dated Tanggal Terima, and tells
 * the Purchase Order what came in, which may close it. **Batalkan** (Draft
 * only) asks for a reason and writes nothing else.
 */
export async function transitionReceiptNote(
  id: number,
  action: ReceiptNoteAction,
  actorId: number,
  reason?: string,
  options: ReceiptPostOptions = {}
): Promise<ReceiptNoteTransitionResult> {
  const note = await prisma.logReceiptNote.findUnique({ where: { id }, include: WITH_LOTS });
  if (!note) return { ok: false, errors: { _form: "Receipt Note tidak ditemukan." } };
  const t = RECEIPT_NOTE_TRANSITIONS[action];
  if (!receiptNoteTransitionAllowed(action, note.status as ReceiptNoteStatus)) {
    return { ok: false, errors: { _form: `Receipt Note berstatus ini tidak dapat di-${t.label.toLowerCase()}.` } };
  }
  const moved = "Receipt Note berubah saat diproses. Muat ulang halaman.";

  if (action === "cancel") {
    const why = String(reason ?? "").trim();
    if (!why) return { ok: false, errors: { reason: "Alasan wajib diisi." } };
    await prisma.$transaction(async (tx) => {
      const done = await tx.logReceiptNote.updateMany({ where: { id, status: "Draft" }, data: { status: "Cancelled", status_reason: why, updated_by: actorId } });
      if (done.count !== 1) throw new Error(moved);
      await audit(tx, id, "UPDATE", "cancel", actorId);
    });
    return { ok: true };
  }

  const period = await checkTransactionDate(isoDay(note.rn_date));
  if (!period.ok) return { ok: false, errors: { _form: period.message } };
  if (note.purpose === SALES_RETURN) return postReturnReceipt(note, actorId, options);
  if (note.purpose === RETURN_REDELIVERY) return postRedeliveryReceipt(note, actorId, options);
  // Stock lines to the category's Persediaan (Account Mapping's where none);
  // any other line to the category's Beban, which has no fallback (P122).
  const fallback = await fallbackAccounts(["inventory_account", "goods_received_account"] as const);
  if (!fallback.goods_received_account) return { ok: false, errors: { _form: "Lengkapi Account Mapping dulu: Account Barang Diterima Belum Ditagih." } };
  const byCategory = await accountsForItems([...new Set(note.lines.map((l) => l.item_id))]);
  const items = new Map((await prisma.mItem.findMany({ where: { id: { in: [...byCategory.keys()] } }, select: { id: true, item_label: true } })).map((i) => [i.id, i.item_label]));
  const debitOf = new Map<number, number>();
  for (const l of note.lines) {
    const c = byCategory.get(l.item_id);
    const account = l.is_stock ? (c?.inventory ?? fallback.inventory_account) : (c?.expense ?? null);
    if (!account) {
      const what = l.is_stock ? "Account Persediaan" : "Account Beban";
      return { ok: false, errors: { _form: `Lengkapi Account Kategori Item dulu: ${what} untuk kategori barang ${items.get(l.item_id) ?? ""}.` } };
    }
    debitOf.set(l.item_id, account);
  }
  const baseCurrency = await prisma.refCurrency.findFirst({ where: { currency_label: BASE_CURRENCY_LABEL }, select: { id: true } });
  if (!baseCurrency) return { ok: false, errors: { _form: "Mata uang dasar tidak ditemukan." } };

  return refusable(async () => {
    const closed = await prisma.$transaction(async (tx) => {
      await holdPostingPeriod(tx, isoDay(note.rn_date));
      await lockPurchaseOrder(tx, note.source_doc_id);
      const input = asInput(note);
      const r = await checkReceiptNote(tx, input.header, input.lines, id, true);
      if (!r.ok) {
        const first = Object.entries(r.errors).find(([k]) => k !== "_lines")?.[1] ?? r.errors._lines;
        throw new Refused({ _form: `Belum bisa diposting: ${first}` });
      }
      const done = await tx.logReceiptNote.updateMany({ where: { id, status: "Draft" }, data: { status: "Posted", updated_by: actorId } });
      if (done.count !== 1) throw new Refused({ _form: moved });

      const typeId = await docTypeId(tx, "log_receipt_note");
      const source = { docTypeId: typeId, docId: id, no: note.rn_no };
      const byId = new Map(r.c.source.lines.map((l) => [l.id, l]));
      const journalLines: JournalLineInput[] = [];
      const received = new Map<number, { qty: number; baseQty: number }>();
      const madeHere = new Set<string>();
      let total = 0;
      for (const line of r.c.lines) {
        const po = byId.get(line.source_doc_line_id)!;
        // The stock comes in at the PO's DPP in base, at the order's rate (MC7); the
        // same quantity's DPP in the order's currency is kept for the Invoice that bills it.
        const value = cumulativeShare(po.baseDpp, po.qty, po.received, line.qty);
        const cost = cumulativeShare(po.dpp, po.qty, po.received, line.qty, taxScale(r.c.source.currency));
        const stored = await tx.logReceiptNoteLine.findUniqueOrThrow({
          where: { receipt_note_id_source_doc_line_id: { receipt_note_id: id, source_doc_line_id: line.source_doc_line_id } },
          select: { id: true },
        });
        if (line.weighting) {
          await tx.logReceiptNoteWeighting.update({ where: { receipt_note_line_id: stored.id }, data: weightingData(line.weighting) });
          // A bonus waits on the weighing until the warehouse receives it by a Stock Receipt (P339).
        }
        if (line.is_stock) {
          let before = 0;
          for (const lot of line.lots) {
            const baseQty = lot.base_qty;
            const lotValue = cumulativeShare(value, line.base_qty, before, baseQty);
            before += baseQty;
            const lotNo = lot.tracking_no ?? `${note.rn_no.replace(/[^A-Z0-9]/gi, "")}-${line.line_no}-${lot.seq}`;
            // A receipt brings a new No. Stok (W10); only this posting's own lots may share one.
            if (!madeHere.has(lotNo)) await assertNewTrackingNo(tx, lotNo);
            madeHere.add(lotNo);
            const inn = await receiveStock(tx, {
              itemId: line.item_id,
              warehouseId: r.c.data.warehouse_id!,
              locationId: lot.location_id,
              lotNo,
              expiry: lot.expiry_date,
              baseQty,
              value: lotValue,
              date: r.c.data.rn_date,
              source,
              partnerId: r.c.data.partner_id,
              actorId,
            });
            await tx.logReceiptNoteTracking.update({
              where: { receipt_note_line_id_seq: { receipt_note_line_id: stored.id, seq: lot.seq } },
              // The line's base may have moved since the save, and the lots' with it.
              data: { tracking_no: inn.trackingNo, base_qty: baseQty, base_cost_amount: lotValue, tracking_id: inn.trackingId },
            });
          }
        }
        await tx.logReceiptNoteLine.update({ where: { id: stored.id }, data: { qty: line.qty, base_qty: line.base_qty, base_cost_amount: value, cost_amount: cost } });
        received.set(line.source_doc_line_id, { qty: line.qty, baseQty: line.base_qty });
        total += value;
        if (value > 0) {
          const what = `${po.itemLabel} · ${qtyText(line.qty)} ${po.uomLabel}`;
          journalLines.push({
            accountId: debitOf.get(line.item_id)!,
            currencyId: baseCurrency.id,
            rate: 1,
            debit: value,
            credit: 0,
            description: `${line.is_stock ? "Masuk" : "Beban"} ${what}`,
          });
        }
      }
      if (total > 0) {
        journalLines.push({
          accountId: fallback.goods_received_account!,
          currencyId: baseCurrency.id,
          rate: 1,
          debit: 0,
          credit: total,
          partnerId: r.c.data.partner_id,
          description: `Diterima belum ditagih · ${r.c.source.orderNo}`,
        });
      }
      const journal = !journalLines.length ? null : await postJournal(tx, {
        description: `${note.rn_no} · Penerimaan ${r.c.source.orderNo} — ${r.c.source.supplierName}`,
        sourceDocTypeId: typeId,
        sourceDocId: id,
        postingDate: r.c.data.rn_date,
        actorId,
        lines: journalLines,
      });
      await tx.logReceiptNote.update({ where: { id }, data: { journal_id: journal?.id ?? null, base_cost_amount: total } });
      await audit(tx, id, "UPDATE", "post", actorId);
      const closed = await recordPurchaseOrderReceived(tx, received, actorId);
      if (options.dryRun) throw new PostingDryRun(journalLines);
      return closed;
    });
    return { ok: true as const, closed };
  });
}

// ------------------------------------------------ purpose sales_return (P288)

/** A lot of the Delivery Note line, and how much of it may still come back. */
export type RrSourceTracking = ReturnSourceTracking & { room: number };
export type RrSourceLine = ReturnReceiptSource["lines"][number] & {
  /** What other notes — Draft or Posted, not this one — hold of the return line. */
  held: number;
  /** The warehouse the goods left from: where they start coming back to. */
  warehouseId: number | null;
  trackings: RrSourceTracking[];
};
export type RrSourceOption = Omit<ReturnReceiptSource, "lines"> & { lines: RrSourceLine[] };

export type ReturnReceiptOptions = {
  returns: RrSourceOption[];
  warehouses: ReceiptNoteOptions["warehouses"];
  statuses: { id: number; label: string; name: string }[];
};

/** What other return notes hold of each source tracking row, in base units; Posted only with `postedOnly`. */
async function heldByTrackings(db: Db, trackingIds: number[], exceptId: number | null, postedOnly = false): Promise<Map<number, number>> {
  if (!trackingIds.length) return new Map();
  const rows = await db.logReceiptNoteTracking.groupBy({
    by: ["source_tracking_id"],
    where: {
      source_tracking_id: { in: trackingIds },
      line: {
        receipt_note: {
          // A tracking row leaves once, to a customer or to a supplier, so either purpose may ask.
          purpose: { in: [SALES_RETURN, RETURN_REDELIVERY] },
          status: postedOnly ? "Posted" : { in: RECEIPT_NOTE_HOLDS_QTY },
          ...(exceptId ? { id: { not: exceptId } } : {}),
        },
      },
    },
    _sum: { base_qty: true },
  });
  return new Map(rows.map((r) => [r.source_tracking_id!, r._sum?.base_qty?.toNumber() ?? 0]));
}

async function returnSourceOptions(db: Db, filter: { ids?: number[]; openOnly?: boolean }, exceptId: number | null): Promise<RrSourceOption[]> {
  const sources = await returnReceiptSources(filter, db);
  const lineIds = sources.flatMap((s) => s.lines.map((l) => l.id));
  const held = lineIds.length
    ? new Map(
        (
          await db.logReceiptNoteLine.groupBy({
            by: ["source_doc_line_id"],
            where: {
              source_doc_line_id: { in: lineIds },
              receipt_note: { purpose: SALES_RETURN, status: { in: RECEIPT_NOTE_HOLDS_QTY }, ...(exceptId ? { id: { not: exceptId } } : {}) },
            },
            _sum: { qty: true },
          })
        ).map((r) => [r.source_doc_line_id, r._sum?.qty?.toNumber() ?? 0])
      )
    : new Map<number, number>();
  const { warehouseOf, trackings } = await returnSourceTrackings(sources.flatMap((s) => s.lines.map((l) => l.deliveryNoteLineId)), db);
  const used = await heldByTrackings(db, trackings.map((t) => t.id), exceptId);
  return sources.map((s) => ({
    ...s,
    lines: s.lines.map((l) => ({
      ...l,
      held: held.get(l.id) ?? 0,
      warehouseId: warehouseOf.get(l.deliveryNoteLineId) ?? null,
      trackings: trackings
        .filter((t) => t.deliveryNoteLineId === l.deliveryNoteLineId)
        .map((t) => ({ ...t, room: fromUnits(units(t.baseQty) - units(used.get(t.id) ?? 0)) })),
    })),
  }));
}

/** Open Sales Returns with something left to receive, or the one a stored note names. */
export async function returnReceiptOptions(current: { id: number; sourceId: number } | null = null): Promise<ReturnReceiptOptions> {
  const [returns, base, statuses] = await Promise.all([
    current
      ? returnSourceOptions(prisma, { ids: [current.sourceId] }, current.id)
      : returnSourceOptions(prisma, { openOnly: true }, null).then((rs) => rs.filter((r) => r.lines.some((l) => units(l.qty) > units(l.held)))),
    receiptNoteOptions(current ? { id: current.id, sourceId: 0 } : null),
    prisma.sysStockStatus.findMany({ orderBy: { id: "asc" } }),
  ]);
  return {
    returns,
    warehouses: base.warehouses,
    statuses: statuses.map((s) => ({ id: s.id, label: s.status_label, name: s.status_name })),
  };
}

/**
 * The lots goods come back as: each one a lot that left on the source's Delivery
 * Note line, once, no more than may still come back of it, under a stock status
 * and — in a warehouse that has any — in a location. A Draft may be partial;
 * posting needs exactly the line.
 */
function checkSourceLots(
  raw: ReceiptNoteLotInput[] | undefined,
  line: { itemLabel: string; uomLabel: string; trackings: RrSourceTracking[] },
  lineQty: number,
  place: Place,
  statuses: Set<number>,
  forPosting: boolean
): { ok: true; lots: CheckedLot[] } | { ok: false; error: string } {
  const tracks = new Map(line.trackings.map((t) => [t.id, t]));
  const taken = new Map<number, number>();
  const keys = new Set<string>();
  const lots: CheckedLot[] = [];
  let total = 0;
  let lotError: string | null = null;
  for (const p of Array.isArray(raw) ? raw : []) {
    const t = tracks.get(Number(p.source_tracking_id) || 0);
    const locationId = Number(p.location_id) || null;
    const statusId = Number(p.stock_status_id) || null;
    const location = locationId ? place.locations.get(locationId) : undefined;
    const q = num(p.qty);
    if (!t) lotError = "Lot bukan lot yang dikirim pada Delivery Note ini.";
    else if (!statusId || !statuses.has(statusId)) lotError = `Lot ${t.trackingNo}: pilih status stok.`;
    else if (!place.useLocation && locationId) lotError = "Gudang ini tidak memakai lokasi.";
    else if (locationId && !location) lotError = "Lokasi tidak ada di gudang ini. Pilih ulang lokasinya.";
    else if (location && !location.active) lotError = `Lokasi ${location.label} nonaktif.`;
    else if (place.useLocation && !locationId && forPosting) lotError = `Lot ${t.trackingNo}: pilih lokasinya.`;
    else if (!Number.isFinite(q) || !(q > 0)) lotError = "Isi jumlah setiap lot lebih dari 0.";
    else if (Math.abs(q * QTY_SCALE - units(q)) > 1e-6) lotError = "Jumlah lot paling banyak 4 angka desimal.";
    // One No. Stok is one tracking row of a return line.
    else if (keys.has(String(t.id))) lotError = `Lot ${t.trackingNo} diisi lebih dari sekali.`;
    if (lotError || !t) break;
    keys.add(String(t.id));
    const after = units(taken.get(t.id) ?? 0) + units(q);
    if (after > units(t.room)) {
      lotError = `Lot ${t.trackingNo} melebihi yang bisa kembali (${qtyText(t.room)} ${line.uomLabel}).`;
      break;
    }
    taken.set(t.id, fromUnits(after));
    total += units(q);
    lots.push({
      seq: lots.length + 1,
      tracking_no: t.trackingNo,
      expiry_date: t.expiryDate ? asDate(t.expiryDate) : null,
      location_id: locationId,
      qty: fromUnits(units(q)),
      base_qty: fromUnits(units(q)),
      tracking_id: t.trackingId,
      source_tracking_id: t.id,
      stock_status_id: statusId!,
    });
  }
  if (!lotError && total > units(lineQty)) lotError = `Jumlah lot (${qtyText(fromUnits(total))}) melebihi Qty baris (${qtyText(lineQty)} ${line.uomLabel}).`;
  if (!lotError && forPosting && total !== units(lineQty)) {
    lotError = `${line.itemLabel}: lot baru ${qtyText(fromUnits(total))} dari ${qtyText(lineQty)} ${line.uomLabel}. Lengkapi lotnya.`;
  }
  return lotError ? { ok: false, error: lotError } : { ok: true, lots };
}

/** The warehouse goods come into and where in it they may be put; a refusal goes into `errors`. */
async function checkPlace(db: Db, header: ReceiptNoteHeaderInput, errors: Record<string, string>): Promise<{ warehouseId: number | null; place: Place }> {
  const warehouseId = Number(header.warehouse_id) || null;
  const place: Place = { useLocation: false, locations: new Map() };
  if (!warehouseId) {
    errors.warehouse_id = "Pilih Gudang.";
    return { warehouseId, place };
  }
  const w = await db.refWarehouse.findUnique({ where: { id: warehouseId }, select: { status: true } });
  if (!w || w.status !== "Active") errors.warehouse_id = "Gudang tidak ditemukan atau nonaktif.";
  else if (await isTransitWarehouse(warehouseId, db)) errors.warehouse_id = TRANSIT_WAREHOUSE_REFUSED;
  else {
    const own = (await warehouseLocationOptions([warehouseId], db)).get(warehouseId) ?? [];
    place.useLocation = own.length > 0;
    place.locations = new Map(own.map((l) => [l.id, l]));
  }
  return { warehouseId, place };
}

type ReturnChecked = {
  source: RrSourceOption;
  data: Checked["data"];
  lines: CheckedLine[];
};

/**
 * Every rule a returning Receipt Note must satisfy (P288). Its source is one
 * Open Sales Return; each line takes a base quantity of one return line, never
 * more than is left of it; and comes in as lots of the Delivery Note line the
 * goods left on, each no more than what is left of that lot, in a location of
 * the warehouse where it has any, under a stock status of the user's choosing
 * (damaged goods may come back Karantina or Diblokir). A Draft's lots may be
 * partial; posting needs them in full.
 */
export async function checkReturnReceipt(
  db: Db,
  header: ReceiptNoteHeaderInput,
  lines: ReceiptNoteLineInput[],
  selfId: number | null,
  forPosting = false
): Promise<{ ok: true; c: ReturnChecked } | { ok: false; errors: Record<string, string> }> {
  const errors: Record<string, string> = {};
  const srId = Number(header.source_doc_id) || null;
  const source = srId ? (await returnSourceOptions(db, { ids: [srId] }, selfId))[0] : undefined;
  if (!srId) errors.source_doc_id = "Pilih Sales Return.";
  else if (!source) errors.source_doc_id = "Sales Return tidak ditemukan.";
  else if (source.status !== "Open") errors.source_doc_id = "Sales Return harus berstatus Open.";

  const rnDate = String(header.rn_date ?? "").trim();
  if (!DAY.test(rnDate)) errors.rn_date = "Tanggal terima wajib diisi.";
  else if (source && rnDate < source.returnDate) errors.rn_date = "Tidak boleh sebelum tanggal Sales Return.";

  const { warehouseId, place } = await checkPlace(db, header, errors);
  const statuses = new Set((await db.sysStockStatus.findMany({ select: { id: true } })).map((s) => s.id));

  const raw = Array.isArray(lines) ? lines : [];
  if (!raw.length) errors._lines = "Tambahkan minimal satu baris.";
  const byId = new Map((source?.lines ?? []).map((l) => [l.id, l]));
  const seen = new Set<number>();
  const out: CheckedLine[] = [];
  for (const [i, l] of raw.entries()) {
    const sr = byId.get(Number(l.source_doc_line_id) || 0);
    if (!sr) {
      if (source) errors[lineKey(i, "source_doc_line_id")] = "Baris bukan bagian Sales Return ini.";
      continue;
    }
    if (seen.has(sr.id)) {
      errors[lineKey(i, "source_doc_line_id")] = `${sr.itemLabel} dipilih lebih dari sekali.`;
      continue;
    }
    seen.add(sr.id);
    const qty = num(l.qty);
    const left = fromUnits(units(sr.qty) - units(sr.held));
    if (!Number.isFinite(qty) || !(qty > 0)) {
      errors[lineKey(i, "qty")] = "Isi jumlah lebih dari 0.";
      continue;
    }
    if (Math.abs(qty * QTY_SCALE - units(qty)) > 1e-6) {
      errors[lineKey(i, "qty")] = "Paling banyak 4 angka desimal.";
      continue;
    }
    if (units(qty) > units(left)) {
      errors[lineKey(i, "qty")] = `Melebihi sisa Sales Return (${qtyText(left)} ${sr.uomLabel}).`;
      continue;
    }
    const lineQty = fromUnits(units(qty));
    const lots = checkSourceLots(l.lots, sr, lineQty, place, statuses, forPosting);
    if (!lots.ok) {
      errors[lineKey(i, "lots")] = lots.error;
      continue;
    }
    out.push({
      line_no: out.length + 1,
      source_doc_line_id: sr.id,
      item_id: sr.itemId,
      uom_id: sr.uomId,
      uom_factor: 1,
      qty: lineQty,
      base_qty: lineQty,
      is_stock: true,
      note: text(l.note),
      lots: lots.lots,
      weighting: null,
    });
  }
  if (!errors._lines && Object.keys(errors).some((k) => k.startsWith("lines."))) errors._lines = "Ada baris yang perlu diperbaiki.";
  if (Object.keys(errors).length || !source) return { ok: false, errors };
  return {
    ok: true,
    c: {
      source,
      data: {
        purpose: SALES_RETURN,
        source_doc_type_id: await docTypeId(db, "sal_return"),
        source_doc_id: source.id,
        source_no: source.returnNo,
        partner_id: source.customerId,
        warehouse_id: warehouseId,
        rn_date: asDate(rnDate),
        supplier_dn_no: text(header.supplier_dn_no),
        note: text(header.note),
      },
      lines: out,
    },
  };
}

/**
 * Posting a return (P288), in one transaction under the PO Customer's lock:
 * each lot comes back into the stock books under its own No. Stok at the value
 * it left at — its cumulative share of the Delivery Note tracking row's cost
 * after what posted returns brought back of it (P112, P114). Dr Persediaan, dated
 * Tanggal Terima, against what those goods were booked to: Barang Terkirim Belum
 * Ditagih when not billed yet (P413, SR36), else Penampung Retur Penjualan, where
 * the value waits for its Keputusan Retur (SR37) — so neither HPP nor Piutang
 * moves here; then the Sales Return and the Delivery Note are told what came
 * back. No price, no PPN and no Piutang: those are the Credit Note's.
 */
async function postReturnReceipt(note: StoredNote, actorId: number, options: ReceiptPostOptions): Promise<ReceiptNoteTransitionResult> {
  const fallback = await fallbackAccounts(["inventory_account", "cogs_account", "goods_delivered_account", "return_holding_account"] as const);
  const byCategory = await accountsForItems([...new Set(note.lines.map((l) => l.item_id))]);
  const accounts = new Map<number, { debit: number; credit: number }>();
  for (const itemId of new Set(note.lines.map((l) => l.item_id))) {
    const c = byCategory.get(itemId);
    const debit = c?.inventory ?? fallback.inventory_account;
    const credit = c?.cogs ?? fallback.cogs_account;
    if (!debit || !credit) {
      const missing = [!debit && "Account Persediaan", !credit && "Account HPP"].filter(Boolean).join(", ");
      return { ok: false, errors: { _form: `Lengkapi Account Mapping atau Account Kategori Item dulu: ${missing}.` } };
    }
    accounts.set(itemId, { debit, credit });
  }
  const baseCurrency = await prisma.refCurrency.findFirst({ where: { currency_label: BASE_CURRENCY_LABEL }, select: { id: true } });
  if (!baseCurrency) return { ok: false, errors: { _form: "Mata uang dasar tidak ditemukan." } };
  const id = note.id;

  return refusable(async () => {
    const closed = await prisma.$transaction(async (tx) => {
      await holdPostingPeriod(tx, isoDay(note.rn_date));
      await lockSalesReturn(tx, note.source_doc_id);
      const input = asInput(note);
      const r = await checkReturnReceipt(tx, input.header, input.lines, id, true);
      if (!r.ok) {
        const first = Object.entries(r.errors).find(([k]) => k !== "_lines")?.[1] ?? r.errors._lines;
        throw new Refused({ _form: `Belum bisa diposting: ${first}` });
      }
      const done = await tx.logReceiptNote.updateMany({ where: { id, status: "Draft" }, data: { status: "Posted", updated_by: actorId } });
      if (done.count !== 1) throw new Refused({ _form: "Receipt Note berubah saat diproses. Muat ulang halaman." });

      const typeId = await docTypeId(tx, "log_receipt_note");
      const source = { docTypeId: typeId, docId: id, no: note.rn_no };
      const byLine = new Map(r.c.source.lines.map((l) => [l.id, l]));
      const allTracks = new Map(r.c.source.lines.flatMap((l) => l.trackings.map((t) => [t.id, t] as const)));
      const before = await heldByTrackings(tx, [...allTracks.keys()], id, true);
      const journalLines: JournalLineInput[] = [];
      const backSr = new Map<number, number>();
      const backDn = new Map<number, { qty: number; cleared: number }>();
      // Billed or not is judged per line, here and now (SR35).
      const clearing = await noteLineClearing(tx, r.c.lines.map((l) => byLine.get(l.source_doc_line_id)!.deliveryNoteLineId));
      let total = 0;
      for (const line of r.c.lines) {
        const sr = byLine.get(line.source_doc_line_id)!;
        const stored = await tx.logReceiptNoteLine.findUniqueOrThrow({
          where: { receipt_note_id_source_doc_line_id: { receipt_note_id: id, source_doc_line_id: line.source_doc_line_id } },
          select: { id: true },
        });
        let value = 0;
        for (const lot of line.lots) {
          const t = allTracks.get(lot.source_tracking_id!)!;
          const was = before.get(t.id) ?? 0;
          const lotValue = cumulativeShare(t.cost, t.baseQty, was, lot.base_qty);
          before.set(t.id, fromUnits(units(was) + units(lot.base_qty)));
          await receiveStock(tx, {
            itemId: line.item_id,
            warehouseId: r.c.data.warehouse_id!,
            locationId: lot.location_id,
            lotNo: t.trackingNo,
            expiry: lot.expiry_date,
            baseQty: lot.base_qty,
            value: lotValue,
            date: r.c.data.rn_date,
            source,
            partnerId: r.c.data.partner_id,
            statusId: lot.stock_status_id,
            actorId,
          });
          await tx.logReceiptNoteTracking.update({
            where: { receipt_note_line_id_seq: { receipt_note_line_id: stored.id, seq: lot.seq } },
            data: { base_cost_amount: lotValue },
          });
          value += lotValue;
        }
        // A return is valued in base only, so its two measures are one (MC2).
        const at = clearing.get(sr.deliveryNoteLineId)!;
        await tx.logReceiptNoteLine.update({ where: { id: stored.id }, data: { cost_amount: value, base_cost_amount: value, is_invoiced: at.billed, base_held_amount: at.billed ? value : null } });
        // Not billed yet: the goods leave the clearing account they wait on (SR36). A note
        // posted before P413 waits with nothing — it wrote HPP itself, so HPP is reversed.
        const cleared = !at.billed && at.unbilled > 0 ? value : 0;
        backSr.set(sr.id, line.qty);
        backDn.set(sr.deliveryNoteLineId, { qty: line.qty, cleared });
        total += value;
        if (value > 0) {
          const what = `${sr.itemLabel} · ${qtyText(line.qty)} ${sr.uomLabel}`;
          const acc = accounts.get(line.item_id)!;
          if (cleared && !fallback.goods_delivered_account) throw new Refused({ _form: "Lengkapi Account Mapping dulu: Account Barang Terkirim Belum Ditagih." });
          if (at.billed && !fallback.return_holding_account) throw new Refused({ _form: "Lengkapi Account Mapping dulu: Account Penampung Retur Penjualan." });
          journalLines.push(
            { accountId: acc.debit, currencyId: baseCurrency.id, rate: 1, debit: value, credit: 0, description: `Retur masuk ${what}` },
            at.billed
              ? { accountId: fallback.return_holding_account!, partnerId: r.c.data.partner_id, currencyId: baseCurrency.id, rate: 1, debit: 0, credit: value, description: `Menunggu keputusan ${what}` }
              : cleared
              ? { accountId: fallback.goods_delivered_account!, partnerId: r.c.data.partner_id, currencyId: baseCurrency.id, rate: 1, debit: 0, credit: value, description: `Batal ditagih ${what}` }
              : { accountId: acc.credit, currencyId: baseCurrency.id, rate: 1, debit: 0, credit: value, description: `HPP dibalik ${what}` }
          );
        }
      }
      const journal = !journalLines.length ? null : await postJournal(tx, {
        description: `${note.rn_no} · Retur ${r.c.source.returnNo} — ${r.c.source.customerName}`,
        sourceDocTypeId: typeId,
        sourceDocId: id,
        postingDate: r.c.data.rn_date,
        actorId,
        lines: journalLines,
      });
      await tx.logReceiptNote.update({ where: { id }, data: { journal_id: journal?.id ?? null, base_cost_amount: total } });
      await audit(tx, id, "UPDATE", "post", actorId);
      await recordDeliveryNoteReturned(tx, backDn);
      const closed = await recordSalesReturnReceived(tx, backSr, actorId);
      if (options.dryRun) throw new PostingDryRun(journalLines);
      return closed;
    });
    return { ok: true as const, closed };
  });
}

// --------------------------------------- purpose return_redelivery (P423)

const RECEIVED_OUTCOMES: ReturnOutcome[] = ["Replacement", "SentBack"];

export type RdSourceLine = CarriedPurchaseDecision["lines"][number] & {
  /** What other notes — Draft or Posted, not this one — hold of the decision line. */
  held: number;
  trackings: RrSourceTracking[];
};
export type RdSourceOption = Omit<CarriedPurchaseDecision, "lines"> & { lines: RdSourceLine[] };
export type RedeliveryReceiptOptions = { decisions: RdSourceOption[]; warehouses: ReceiptNoteOptions["warehouses"]; statuses: ReturnReceiptOptions["statuses"] };

async function redeliverySourceOptions(db: Db, filter: { ids?: number[]; openOnly?: boolean }, exceptId: number | null): Promise<RdSourceOption[]> {
  const decisions = await purchaseDecisionsToCarry(filter, RECEIVED_OUTCOMES, db);
  const lines = decisions.flatMap((d) => d.lines);
  if (!lines.length) return [];
  const [rows, used] = await Promise.all([
    db.logReceiptNoteLine.groupBy({
      by: ["source_doc_line_id"],
      where: {
        source_doc_line_id: { in: lines.map((l) => l.id) },
        receipt_note: { purpose: RETURN_REDELIVERY, status: { in: RECEIPT_NOTE_HOLDS_QTY }, ...(exceptId ? { id: { not: exceptId } } : {}) },
      },
      _sum: { base_qty: true },
    }),
    heldByTrackings(db, lines.flatMap((l) => l.from.trackings.map((t) => t.id)), exceptId),
  ]);
  const held = new Map(rows.map((r) => [r.source_doc_line_id, r._sum?.base_qty?.toNumber() ?? 0]));
  return decisions.map((d) => ({
    ...d,
    lines: d.lines.map((l) => ({
      ...l,
      held: held.get(l.id) ?? 0,
      trackings: l.from.trackings.map((t) => ({ ...t, room: fromUnits(units(t.baseQty) - units(used.get(t.id) ?? 0)) })),
    })),
  }));
}

/** Open decisions with goods still to come from the supplier. */
export async function decisionsToReceive(): Promise<RdSourceOption[]> {
  return (await redeliverySourceOptions(prisma, { openOnly: true }, null)).filter((d) => d.lines.some((l) => units(l.qty) > units(l.held)));
}

/** Those decisions, or the one a stored note names. */
export async function redeliveryReceiptOptions(current: { id: number; sourceId: number } | null = null): Promise<RedeliveryReceiptOptions> {
  const [decisions, base] = await Promise.all([
    current ? redeliverySourceOptions(prisma, { ids: [current.sourceId] }, current.id) : decisionsToReceive(),
    returnReceiptOptions({ id: 0, sourceId: 0 }),
  ]);
  return { decisions, warehouses: base.warehouses, statuses: base.statuses };
}

type RedeliveryChecked = { source: RdSourceOption; data: Checked["data"]; lines: CheckedLine[]; isTaxable: boolean };

/**
 * Every rule a note receiving what a supplier settles a return with must satisfy
 * (P423). Its source is one Open Keputusan Retur Pembelian; each line takes a
 * base quantity of one of its lines, never more than is left. *Ganti Barang*
 * comes in as new lots, *Dikembalikan* only as the lots that left. A Draft's lots
 * may be partial; posting needs them in full.
 */
async function checkRedeliveryReceipt(
  db: Db,
  header: ReceiptNoteHeaderInput,
  lines: ReceiptNoteLineInput[],
  selfId: number | null,
  forPosting = false
): Promise<{ ok: true; c: RedeliveryChecked } | { ok: false; errors: Record<string, string> }> {
  const errors: Record<string, string> = {};
  const srcId = Number(header.source_doc_id) || null;
  const [source] = srcId ? await redeliverySourceOptions(db, { ids: [srcId] }, selfId) : [];
  if (!srcId) errors.source_doc_id = "Pilih Keputusan Retur Pembelian.";
  else if (!source) errors.source_doc_id = "Keputusan ini tidak punya barang yang diterima.";
  else if (source.status !== "Open") errors.source_doc_id = "Keputusan Retur Pembelian harus berstatus Open.";

  const rnDate = String(header.rn_date ?? "").trim();
  if (!DAY.test(rnDate)) errors.rn_date = "Tanggal terima wajib diisi.";
  else if (source && rnDate < source.decisionDate) errors.rn_date = "Tidak boleh sebelum tanggal Keputusan Retur.";

  const { warehouseId, place } = await checkPlace(db, header, errors);
  const stock = await db.sysStockStatus.findMany({ select: { id: true, status_label: true } });
  const statuses = new Set(stock.map((s) => s.id));
  const available = stock.find((s) => s.status_label === AVAILABLE_STATUS)!.id;

  const raw = Array.isArray(lines) ? lines : [];
  if (!raw.length) errors._lines = "Tambahkan minimal satu baris.";
  const byId = new Map((source?.lines ?? []).map((l) => [l.id, l]));
  const seen = new Set<number>();
  const out: CheckedLine[] = [];
  for (const [i, l] of raw.entries()) {
    const src = byId.get(Number(l.source_doc_line_id) || 0);
    if (!src) {
      if (source) errors[lineKey(i, "source_doc_line_id")] = "Baris bukan bagian keputusan ini.";
      continue;
    }
    const { itemId, itemLabel, uomId, uomLabel, hasExpiry } = src.from;
    if (seen.has(src.id)) {
      errors[lineKey(i, "source_doc_line_id")] = `${itemLabel} dipilih lebih dari sekali.`;
      continue;
    }
    seen.add(src.id);
    const qty = num(l.qty);
    const left = units(src.qty) - units(src.held);
    if (!Number.isFinite(qty) || !(units(qty) > 0)) errors[lineKey(i, "qty")] = "Isi jumlah lebih dari 0.";
    else if (Math.abs(qty * QTY_SCALE - units(qty)) > 1e-6) errors[lineKey(i, "qty")] = "Paling banyak 4 angka desimal.";
    else if (units(qty) > left) errors[lineKey(i, "qty")] = `Melebihi sisa keputusan (${qtyText(fromUnits(Math.max(0, left)))} ${uomLabel}).`;
    if (errors[lineKey(i, "qty")]) continue;
    const lineQty = fromUnits(units(qty));
    const lots =
      src.outcome === "SentBack"
        ? checkSourceLots(l.lots, { itemLabel, uomLabel, trackings: src.trackings }, lineQty, place, statuses, forPosting)
        : checkLots(l.lots, { isStock: true, itemLabel, uomLabel, baseUomLabel: uomLabel, hasExpiry }, lineQty, lineQty, place, forPosting, available);
    if (!lots.ok) {
      errors[lineKey(i, "lots")] = lots.error;
      continue;
    }
    out.push({
      line_no: out.length + 1,
      source_doc_line_id: src.id,
      item_id: itemId,
      uom_id: uomId,
      uom_factor: 1,
      qty: lineQty,
      base_qty: lineQty,
      is_stock: true,
      note: text(l.note),
      lots: lots.lots,
      weighting: null,
    });
  }
  if (!errors._lines && Object.keys(errors).some((k) => k.startsWith("lines."))) errors._lines = "Ada baris yang perlu diperbaiki.";
  if (Object.keys(errors).length || !source) return { ok: false, errors };
  return {
    ok: true,
    c: {
      source,
      // A decision has one series, tax or not, and so have the notes made from it.
      isTaxable: true,
      data: {
        purpose: RETURN_REDELIVERY,
        source_doc_type_id: await docTypeId(db, "pur_return_decision"),
        source_doc_id: source.id,
        source_no: source.decisionNo,
        partner_id: source.note.supplierId,
        warehouse_id: warehouseId,
        rn_date: asDate(rnDate),
        supplier_dn_no: text(header.supplier_dn_no),
        note: text(header.note),
      },
      lines: out,
    },
  };
}

/**
 * Posting it, in one transaction under the Purchase Order's lock: the decision's
 * lines take the quantity and release what waited for it on Penampung Retur
 * Pembelian, and the goods enter stock at exactly that — Dr Persediaan / Cr
 * Penampung Retur Pembelian. The Purchase Order, Hutang and PPN are untouched:
 * it is not a receipt of the order, so nothing bills it.
 */
async function postRedeliveryReceipt(note: StoredNote, actorId: number, options: ReceiptPostOptions): Promise<ReceiptNoteTransitionResult> {
  const fallback = await fallbackAccounts(["inventory_account", "purchase_return_holding_account"] as const);
  const byCategory = await accountsForItems([...new Set(note.lines.map((l) => l.item_id))]);
  const inventoryOf = (itemId: number) => byCategory.get(itemId)?.inventory ?? fallback.inventory_account;
  const missing = [note.lines.some((l) => !inventoryOf(l.item_id)) && "Account Persediaan", !fallback.purchase_return_holding_account && "Account Penampung Retur Pembelian"].filter(Boolean);
  if (missing.length) return { ok: false, errors: { _form: `Lengkapi Account Mapping atau Account Kategori Item dulu: ${missing.join(", ")}.` } };
  const baseCurrency = await prisma.refCurrency.findFirst({ where: { currency_label: BASE_CURRENCY_LABEL }, select: { id: true } });
  if (!baseCurrency) return { ok: false, errors: { _form: "Mata uang dasar tidak ditemukan." } };
  const id = note.id;

  return refusable(async () => {
    const closed = await prisma.$transaction(async (tx) => {
      await holdPostingPeriod(tx, isoDay(note.rn_date));
      await lockPurchaseReturnDecision(tx, note.source_doc_id);
      const input = asInput(note);
      const r = await checkRedeliveryReceipt(tx, input.header, input.lines, id, true);
      if (!r.ok) {
        const first = Object.entries(r.errors).find(([k]) => k !== "_lines")?.[1] ?? r.errors._lines;
        throw new Refused({ _form: `Belum bisa diposting: ${first}` });
      }
      const done = await tx.logReceiptNote.updateMany({ where: { id, status: "Draft" }, data: { status: "Posted", updated_by: actorId } });
      if (done.count !== 1) throw new Refused({ _form: "Receipt Note berubah saat diproses. Muat ulang halaman." });

      const typeId = await docTypeId(tx, "log_receipt_note");
      const source = { docTypeId: typeId, docId: id, no: note.rn_no };
      const { released, closed } = await carryOutPurchaseDecision(tx, note.source_doc_id, new Map(r.c.lines.map((l) => [l.source_doc_line_id, l.base_qty])), actorId);
      const byLine = new Map(r.c.source.lines.map((l) => [l.id, l]));
      const madeHere = new Set<string>();
      const journalLines: JournalLineInput[] = [];
      let total = 0;
      for (const line of r.c.lines) {
        const src = byLine.get(line.source_doc_line_id)!;
        const value = released.get(line.source_doc_line_id)!;
        const stored = await tx.logReceiptNoteLine.findUniqueOrThrow({
          where: { receipt_note_id_source_doc_line_id: { receipt_note_id: id, source_doc_line_id: line.source_doc_line_id } },
          select: { id: true },
        });
        let before = 0;
        for (const lot of line.lots) {
          const lotValue = cumulativeShare(value, line.base_qty, before, lot.base_qty);
          before += lot.base_qty;
          const lotNo = lot.tracking_no ?? `${note.rn_no.replace(/[^A-Z0-9]/gi, "")}-${line.line_no}-${lot.seq}`;
          // Goods in place of the returned ones are a new No. Stok (W10); the same goods keep theirs.
          if (src.outcome === "Replacement" && !madeHere.has(lotNo)) await assertNewTrackingNo(tx, lotNo);
          madeHere.add(lotNo);
          const inn = await receiveStock(tx, {
            itemId: line.item_id,
            warehouseId: r.c.data.warehouse_id!,
            locationId: lot.location_id,
            lotNo,
            expiry: lot.expiry_date,
            baseQty: lot.base_qty,
            value: lotValue,
            date: r.c.data.rn_date,
            source,
            partnerId: r.c.data.partner_id,
            statusId: lot.stock_status_id,
            actorId,
          });
          await tx.logReceiptNoteTracking.update({
            where: { receipt_note_line_id_seq: { receipt_note_line_id: stored.id, seq: lot.seq } },
            data: { tracking_no: inn.trackingNo, tracking_id: inn.trackingId, base_cost_amount: lotValue },
          });
        }
        await tx.logReceiptNoteLine.update({ where: { id: stored.id }, data: { cost_amount: value, base_cost_amount: value } });
        total += value;
        if (value > 0) {
          const what = `${RETURN_OUTCOME_TEXT[src.outcome]} ${src.from.itemLabel} · ${qtyText(line.qty)} ${src.from.uomLabel}`;
          const both = { currencyId: baseCurrency.id, rate: 1, description: what };
          journalLines.push(
            { ...both, accountId: inventoryOf(line.item_id)!, debit: value, credit: 0 },
            { ...both, accountId: fallback.purchase_return_holding_account!, partnerId: r.c.data.partner_id, debit: 0, credit: value }
          );
        }
      }
      const journal = !journalLines.length ? null : await postJournal(tx, {
        description: `${note.rn_no} · Keputusan Retur ${r.c.source.decisionNo} — ${r.c.source.note.supplierName}`,
        sourceDocTypeId: typeId,
        sourceDocId: id,
        postingDate: r.c.data.rn_date,
        actorId,
        lines: journalLines,
      });
      await tx.logReceiptNote.update({ where: { id }, data: { journal_id: journal?.id ?? null, base_cost_amount: total } });
      await audit(tx, id, "UPDATE", "post", actorId);
      if (options.dryRun) throw new PostingDryRun(journalLines);
      return closed;
    });
    return { ok: true as const, closed };
  });
}

/** Why a Keputusan Retur Pembelian may not be closed yet, or null: a Receipt Note on it is still Draft. Handed to its Tutup by the action. */
export async function livePurchaseDecisionReceiptRefusal(tx: Prisma.TransactionClient, decisionId: number): Promise<string | null> {
  const live = await tx.logReceiptNote.findMany({ where: { purpose: RETURN_REDELIVERY, source_doc_id: decisionId, status: "Draft" }, orderBy: { id: "asc" }, select: { rn_no: true } });
  return live.length ? `Masih ada Receipt Note Draft: ${live.map((n) => n.rn_no).join(", ")}. Posting atau batalkan dulu.` : null;
}

/** The Receipt Notes made from a Keputusan Retur Pembelian, for its own page. */
export async function purchaseDecisionReceipts(decisionId: number): Promise<{ id: number; rnNo: string; rnDate: string; status: ReceiptNoteStatus }[]> {
  const rows = await prisma.logReceiptNote.findMany({ where: { purpose: RETURN_REDELIVERY, source_doc_id: decisionId }, orderBy: [{ rn_date: "asc" }, { id: "asc" }] });
  return rows.map((r) => ({ id: r.id, rnNo: r.rn_no, rnDate: isoDay(r.rn_date), status: r.status as ReceiptNoteStatus }));
}

/**
 * What a Keputusan Retur's line takes off Penampung Retur Penjualan as it is
 * carried out (SR37): its share of what still waits on the Receipt Note line,
 * by what is left of it after `before`, the last one taking all of it (P114). Null when nothing ever waited there: that return reversed HPP itself.
 * The caller holds the PO Customer's lock.
 */
export async function releaseHeldReturn(tx: Prisma.TransactionClient, lineId: number, qty: number, before: number): Promise<number | null> {
  const row = await tx.logReceiptNoteLine.findUniqueOrThrow({ where: { id: lineId }, select: { base_held_amount: true, base_qty: true } });
  if (row.base_held_amount === null) return null;
  const held = row.base_held_amount.toNumber();
  const left = units(row.base_qty.toNumber()) - units(before);
  const out = units(qty) >= left ? held : Math.round((held * units(qty)) / left);
  if (out) await tx.logReceiptNoteLine.update({ where: { id: lineId }, data: { base_held_amount: { decrement: out } } });
  return out;
}

/** The lots posted return Receipt Note lines came back as, and the warehouse they came into: what `Dikembalikan` may send (SR47). */
export async function returnedLots(lineIds: number[], db: Db = prisma): Promise<Map<number, { warehouseId: number; trackingIds: number[] }>> {
  if (!lineIds.length) return new Map();
  const rows = await db.logReceiptNoteLine.findMany({
    where: { id: { in: lineIds }, receipt_note: { purpose: SALES_RETURN, status: "Posted" } },
    select: { id: true, receipt_note: { select: { warehouse_id: true } }, trackings: { select: { tracking_id: true } } },
  });
  return new Map(rows.map((l) => [l.id, { warehouseId: l.receipt_note.warehouse_id ?? 0, trackingIds: l.trackings.flatMap((t) => (t.tracking_id ? [t.tracking_id] : [])) }]));
}

/** Why a Sales Return may not be closed yet: a Receipt Note on it is still Draft. */
export async function liveReturnReceiptRefusal(tx: Prisma.TransactionClient, salesReturnId: number): Promise<string | null> {
  const live = await tx.logReceiptNote.findMany({
    where: { purpose: SALES_RETURN, source_doc_id: salesReturnId, status: "Draft" },
    orderBy: { id: "asc" },
    select: { rn_no: true },
  });
  if (!live.length) return null;
  return `Masih ada Receipt Note Draft: ${live.map((n) => n.rn_no).slice(0, 3).join(", ")}. Posting atau batalkan dulu.`;
}

/** A Sales Return's receipts, for its own page. */
export async function salesReturnReceipts(salesReturnId: number): Promise<{ id: number; rnNo: string; rnDate: string; status: ReceiptNoteStatus }[]> {
  const rows = await prisma.logReceiptNote.findMany({
    where: { purpose: SALES_RETURN, source_doc_id: salesReturnId },
    orderBy: [{ rn_date: "asc" }, { id: "asc" }],
  });
  return rows.map((r) => ({ id: r.id, rnNo: r.rn_no, rnDate: isoDay(r.rn_date), status: r.status as ReceiptNoteStatus }));
}

/** Why a Purchase Order may not be closed yet: a Receipt Note on it is still Draft. */
export async function liveReceiptNoteRefusal(tx: Prisma.TransactionClient, purchaseOrderId: number): Promise<string | null> {
  const live = await tx.logReceiptNote.findMany({
    where: { purpose: PURCHASE_RECEIPT, source_doc_id: purchaseOrderId, status: "Draft" },
    orderBy: { id: "asc" },
    select: { rn_no: true },
  });
  if (!live.length) return null;
  return `Masih ada Receipt Note Draft: ${live.map((n) => n.rn_no).slice(0, 3).join(", ")}. Posting atau batalkan dulu.`;
}

// ------------------------------------------------------------------- reads

export type ReceiptNoteListRow = {
  purpose: ReceiptNotePurposeKey;
  id: number;
  rnNo: string;
  rnDate: string;
  status: ReceiptNoteStatus;
  sourceId: number;
  sourceNo: string;
  supplierLabel: string;
  supplierName: string;
  warehouseLabel: string | null;
  lines: number;
  value: number;
};

export async function listReceiptNotes(): Promise<ReceiptNoteListRow[]> {
  const rows = await prisma.logReceiptNote.findMany({
    orderBy: [{ rn_date: "desc" }, { id: "desc" }],
    include: { partner: true, warehouse: true, _count: { select: { lines: true } } },
  });
  return rows.map((r) => ({
    id: r.id,
    purpose: receiptNotePurpose(r.purpose).key,
    rnNo: r.rn_no,
    rnDate: isoDay(r.rn_date),
    status: r.status as ReceiptNoteStatus,
    sourceId: r.source_doc_id,
    sourceNo: r.source_no,
    supplierLabel: r.partner.partner_label,
    supplierName: r.partner.partner_name,
    warehouseLabel: r.warehouse?.warehouse_label ?? null,
    lines: r._count.lines,
    value: r.base_cost_amount.toNumber(),
  }));
}

export type WeighingView = { sj: number; scale: number; rule: WeighingRule; result: WeighingResult; bonus: number };

export type ReceiptNoteView = {
  id: number;
  rnNo: string;
  status: ReceiptNoteStatus;
  header: ReceiptNoteHeaderInput;
  lines: (ReceiptNoteLineInput & { id: number; received: number; baseQty: number; value: number; isStock: boolean; lotValues: number[]; weighing: WeighingView | null })[];
  value: number;
  journalId: number | null;
  journalNo: string | null;
  cancelReason: string | null;
};

const weighingView = (w: StoredNote["lines"][number]["weighting"]): WeighingView | null =>
  w && {
    sj: w.qty_sj.toNumber(),
    scale: w.qty_weighting.toNumber(),
    rule: { itemWeight: w.item_weight.toNumber(), tolerance: w.receiving_tolerance.toNumber() },
    result: w.weighting_result,
    bonus: w.qty_bonus.toNumber(),
  };

export async function getReceiptNote(id: number): Promise<ReceiptNoteView | null> {
  const n = await prisma.logReceiptNote.findUnique({ where: { id }, include: WITH_LOTS });
  if (!n) return null;
  const input = asInput(n);
  const journalNo = n.journal_id ? ((await journalNumbersByIds([n.journal_id])).get(n.journal_id) ?? null) : null;
  return {
    id: n.id,
    rnNo: n.rn_no,
    status: n.status as ReceiptNoteStatus,
    header: input.header,
    lines: input.lines.map((l, i) => ({
      ...l,
      id: n.lines[i].id,
      received: n.lines[i].qty.toNumber(),
      baseQty: n.lines[i].base_qty.toNumber(),
      weighing: weighingView(n.lines[i].weighting),
      value: n.lines[i].base_cost_amount.toNumber(),
      isStock: n.lines[i].is_stock,
      lotValues: n.lines[i].trackings.map((p) => p.base_cost_amount.toNumber()),
    })),
    value: n.base_cost_amount.toNumber(),
    journalId: n.journal_id,
    journalNo,
    cancelReason: n.status_reason,
  };
}

/**
 * For the Lokasi Gudang master (P267): how many Draft Receipt Notes bring
 * goods into the warehouse, and which of the locations named a lot row of any
 * note puts goods in.
 */
export async function receiptNoteLocationUse(warehouseId: number, locationIds: number[]): Promise<{ drafts: number; named: Set<number> }> {
  const [drafts, named] = await Promise.all([
    prisma.logReceiptNote.count({ where: { warehouse_id: warehouseId, status: "Draft" } }),
    locationIds.length
      ? prisma.logReceiptNoteTracking.findMany({ where: { location_id: { in: locationIds } }, distinct: ["location_id"], select: { location_id: true } })
      : [],
  ]);
  return { drafts, named: new Set(named.flatMap((r) => (r.location_id ? [r.location_id] : []))) };
}

/** What a posted purchase Receipt Note weighed beyond its tolerance, waiting for a Stock Receipt (P321, P339). */
export type BonusSource = {
  id: number;
  no: string;
  date: string;
  warehouseId: number;
  partnerId: number;
  partnerName: string;
  lines: { key: number; itemId: number; baseQty: number; lotNo: string; expiry: string | null; locationId: number | null }[];
};

/**
 * The posted purchase Receipt Notes with a bonus, in these warehouses (null for
 * all) or of these ids. Each bonus line starts on a lot number of its own and
 * on the expiry and location of the line's first lot (P321).
 */
export async function postedBonuses(filter: { warehouseIds?: number[] | null; ids?: number[] }): Promise<BonusSource[]> {
  const notes = await prisma.logReceiptNote.findMany({
    where: {
      status: "Posted",
      purpose: "purchase_receipt",
      lines: { some: { weighting: { is: { qty_bonus: { gt: 0 } } } } },
      ...(filter.warehouseIds ? { warehouse_id: { in: filter.warehouseIds } } : {}),
      ...(filter.ids ? { id: { in: filter.ids } } : {}),
    },
    orderBy: [{ rn_date: "asc" }, { id: "asc" }],
    include: {
      partner: { select: { partner_name: true } },
      lines: { where: { weighting: { is: { qty_bonus: { gt: 0 } } } }, orderBy: { line_no: "asc" }, include: { weighting: true, trackings: { orderBy: { seq: "asc" }, take: 1 } } },
    },
  });
  return notes.map((n) => ({
    id: n.id,
    no: n.rn_no,
    date: n.rn_date.toISOString().slice(0, 10),
    warehouseId: n.warehouse_id!,
    partnerId: n.partner_id,
    partnerName: n.partner.partner_name,
    lines: n.lines.map((l) => ({
      key: l.id,
      itemId: l.item_id,
      baseQty: l.weighting!.qty_bonus.toNumber(),
      lotNo: `${n.rn_no.replace(/[^A-Z0-9]/gi, "")}-${l.line_no}-BONUS`,
      expiry: l.trackings[0]?.expiry_date?.toISOString().slice(0, 10) ?? null,
      locationId: l.trackings[0]?.location_id ?? null,
    })),
  }));
}

export async function receiptNoteNumbersByIds(ids: number[]): Promise<Map<number, string>> {
  const rows = await prisma.logReceiptNote.findMany({ where: { id: { in: ids } }, select: { id: true, rn_no: true } });
  return new Map(rows.map((r) => [r.id, r.rn_no]));
}

/** A Purchase Order's receipts, for its own page. */
export async function purchaseOrderReceipts(purchaseOrderId: number): Promise<{ id: number; rnNo: string; rnDate: string; status: ReceiptNoteStatus }[]> {
  const rows = await prisma.logReceiptNote.findMany({
    where: { purpose: PURCHASE_RECEIPT, source_doc_id: purchaseOrderId },
    orderBy: [{ rn_date: "asc" }, { id: "asc" }],
  });
  return rows.map((r) => ({ id: r.id, rnNo: r.rn_no, rnDate: isoDay(r.rn_date), status: r.status as ReceiptNoteStatus }));
}

// ---------------------------------------------- for the Invoice Pembelian

/**
 * A Receipt Note line as an Invoice Pembelian reads it (B28): a quantity of one
 * PO line received on a posted note, and what it was valued at — the PO's DPP
 * for that quantity, which the invoice bills (B29a). A posted note never
 * changes, so what an invoice bills does not move.
 */
export type ApInvoiceSourceLine = {
  id: number;
  receiptNoteId: number;
  rnNo: string;
  rnDate: string;
  status: ReceiptNoteStatus;
  purchaseOrderId: number;
  purchaseOrderLineId: number;
  qty: number;
  baseQty: number;
  /** Cost in the PO currency (its DPP for this quantity, MC7), and in base. */
  cost: number;
  baseCost: number;
};

/** Every posted receipt line, ids only, with its PO — to find the POs with something to bill. */
export async function postedReceiptLineIds(db: Db = prisma): Promise<{ id: number; purchaseOrderId: number }[]> {
  const rows = await db.logReceiptNoteLine.findMany({
    where: { receipt_note: { purpose: PURCHASE_RECEIPT, status: "Posted" } },
    select: { id: true, receipt_note: { select: { source_doc_id: true } } },
  });
  return rows.map((r) => ({ id: r.id, purchaseOrderId: r.receipt_note.source_doc_id }));
}

/** Lines of the POs' posted notes, or the lines named whatever their note's status. */
export async function apInvoiceSourceLines(filter: { orderIds?: number[]; lineIds?: number[] }, db: Db = prisma): Promise<ApInvoiceSourceLine[]> {
  const rows = await db.logReceiptNoteLine.findMany({
    where: filter.lineIds
      ? { id: { in: filter.lineIds } }
      : { receipt_note: { purpose: PURCHASE_RECEIPT, status: "Posted", source_doc_id: { in: filter.orderIds ?? [] } } },
    include: { receipt_note: true },
    orderBy: [{ receipt_note: { rn_date: "asc" } }, { receipt_note_id: "asc" }, { line_no: "asc" }],
  });
  return rows.map((l) => ({
    id: l.id,
    receiptNoteId: l.receipt_note_id,
    rnNo: l.receipt_note.rn_no,
    rnDate: isoDay(l.receipt_note.rn_date),
    status: l.receipt_note.status as ReceiptNoteStatus,
    purchaseOrderId: l.receipt_note.source_doc_id,
    purchaseOrderLineId: l.source_doc_line_id,
    qty: l.qty.toNumber(),
    baseQty: l.base_qty.toNumber(),
    cost: l.cost_amount.toNumber(),
    baseCost: l.base_cost_amount.toNumber(),
  }));
}

/** An Invoice Pembelian posting bills these lines, each by a quantity in its own unit: what comes back after that waits for a decision (P423). */
export async function billReceiptNoteLines(tx: Prisma.TransactionClient, billed: Map<number, number>): Promise<void> {
  for (const [id, qty] of billed) await tx.logReceiptNoteLine.update({ where: { id }, data: { billed_qty: { increment: qty } } });
}

/** Drafts dated up to a day — the month-end close's checklist (R28). */
export async function draftReceiptNotesUpTo(to: Date, db: Db = prisma): Promise<number> {
  return db.logReceiptNote.count({ where: { status: "Draft", rn_date: { lte: to } } });
}

// ------------------------------------------------ for the Purchase Return

/**
 * A posted purchase Receipt Note line a Purchase Return may send back (P383):
 * stock lines only, in the Purchase Order line's unit and in base units. What
 * returns already hold of it is the return's own figure.
 */
export type ReturnableReceiptLine = {
  id: number;
  receiptNoteId: number;
  rnNo: string;
  rnDate: string;
  purchaseOrderId: number;
  purchaseOrderLineId: number;
  itemId: number;
  itemLabel: string;
  itemName: string;
  uomId: number;
  uomLabel: string;
  baseUomLabel: string;
  qty: number;
  baseQty: number;
};

/** Lines of the POs' posted stock receipts, or the lines named — always stock lines of a posted note. */
export async function returnableReceiptLines(filter: { orderIds?: number[]; lineIds?: number[] }, db: Db = prisma): Promise<ReturnableReceiptLine[]> {
  const rows = await db.logReceiptNoteLine.findMany({
    where: {
      is_stock: true,
      receipt_note: { purpose: PURCHASE_RECEIPT, status: "Posted", ...(filter.lineIds ? {} : { source_doc_id: { in: filter.orderIds ?? [] } }) },
      ...(filter.lineIds ? { id: { in: filter.lineIds } } : {}),
    },
    include: { receipt_note: true, item: { include: { base_uom: true } }, uom: true },
    orderBy: [{ receipt_note: { rn_date: "asc" } }, { receipt_note_id: "asc" }, { line_no: "asc" }],
  });
  return rows.map((l) => ({
    id: l.id,
    receiptNoteId: l.receipt_note_id,
    rnNo: l.receipt_note.rn_no,
    rnDate: isoDay(l.receipt_note.rn_date),
    purchaseOrderId: l.receipt_note.source_doc_id,
    purchaseOrderLineId: l.source_doc_line_id,
    itemId: l.item_id,
    itemLabel: l.item.item_label,
    itemName: l.item.item_name,
    uomId: l.uom_id,
    uomLabel: l.uom.uom_label,
    baseUomLabel: l.item.base_uom.uom_label,
    qty: l.qty.toNumber(),
    baseQty: l.base_qty.toNumber(),
  }));
}

/** The Purchase Orders with a posted stock receipt — the Purchase Return's picker. */
export async function returnableOrderIds(db: Db = prisma): Promise<number[]> {
  const rows = await db.logReceiptNote.findMany({
    where: { purpose: PURCHASE_RECEIPT, status: "Posted", lines: { some: { is_stock: true } } },
    distinct: ["source_doc_id"],
    select: { source_doc_id: true },
  });
  return rows.map((r) => r.source_doc_id);
}

/**
 * What a Delivery Note `purchase_return` needs of the Receipt Note lines it
 * sends back (P383): the warehouse they came into, what they were valued at
 * (the cumulative share of the order line's DPP, so the Barang Diterima Belum
 * Ditagih account clears exactly) and the lots they became.
 */
export type ReturnReceiptDetail = { lineId: number; warehouseId: number; baseQty: number; baseCostAmount: number; /** A posted Invoice Pembelian billed it (P423). */ billed: boolean; trackingIds: number[] };

export async function returnReceiptDetails(lineIds: number[], db: Db = prisma): Promise<Map<number, ReturnReceiptDetail>> {
  if (!lineIds.length) return new Map();
  const rows = await db.logReceiptNoteLine.findMany({
    where: { id: { in: lineIds }, receipt_note: { purpose: PURCHASE_RECEIPT, status: "Posted" } },
    include: { receipt_note: { select: { warehouse_id: true } }, trackings: { select: { tracking_id: true } } },
  });
  return new Map(
    rows.flatMap((l) =>
      l.receipt_note.warehouse_id
        ? [[l.id, {
            lineId: l.id,
            warehouseId: l.receipt_note.warehouse_id,
            baseQty: l.base_qty.toNumber(),
            baseCostAmount: l.base_cost_amount.toNumber(),
            billed: l.billed_qty.toNumber() > 0,
            trackingIds: l.trackings.flatMap((t) => (t.tracking_id ? [t.tracking_id] : [])),
          }] as const]
        : []
    )
  );
}

/** What posted Receipt Notes `sales_return` brought back of each item, in its base unit, dated in [from, to] (Penutupan HPP Makloon's net sold, P398). */
export async function returnedQtyByItems(itemIds: number[], from: Date, to: Date, db: Db = prisma): Promise<Map<number, number>> {
  if (!itemIds.length) return new Map();
  const rows = await db.logReceiptNoteLine.groupBy({
    by: ["item_id"],
    where: { item_id: { in: itemIds }, receipt_note: { purpose: SALES_RETURN, status: "Posted", rn_date: { gte: from, lte: to } } },
    _sum: { base_qty: true },
  });
  return new Map(rows.map((r) => [r.item_id, r._sum.base_qty?.toNumber() ?? 0]));
}

/** Drafts of return Receipt Notes holding any of these items, dated up to a day (Penutupan HPP Makloon's checklist). */
export async function draftReturnReceiptsOfItems(itemIds: number[], to: Date, db: Db = prisma): Promise<string[]> {
  if (!itemIds.length) return [];
  const rows = await db.logReceiptNote.findMany({
    where: { purpose: SALES_RETURN, status: "Draft", rn_date: { lte: to }, lines: { some: { item_id: { in: itemIds } } } },
    select: { rn_no: true },
    orderBy: { rn_no: "asc" },
  });
  return rows.map((r) => r.rn_no);
}

/** A posted return Receipt Note as the Credit Note and the Keputusan Retur read it (P402 SR24, P413): each line and the Delivery Note line it brought back. */
export type CreditableReturnReceipt = {
  id: number;
  rnNo: string;
  rnDate: string;
  customerId: number;
  salesReturnId: number;
  returnNo: string;
  customerReturnNo: string | null;
  customerOrderId: number;
  customerOrderNo: string;
  customerLabel: string;
  customerName: string;
  /** Where the Sales Return collected the goods. */
  addressId: number;
  lines: {
    id: number;
    deliveryNoteId: number;
    deliveryNoteLineId: number;
    itemId: number;
    itemLabel: string;
    itemName: string;
    uomLabel: string;
    baseQty: number;
    /** Billed when it came back (SR35): only these wait for a Keputusan Retur. */
    invoiced: boolean;
  }[];
};

/**
 * Posted return Receipt Notes: the ones named, a Sales Return's, or every one.
 * The Credit Note and Keputusan Retur modules keep those with something left.
 * shortcut: without `ids` it reads every posted return receipt; filter by date once returns pile up.
 */
export async function creditableReturnReceipts(filter: { ids?: number[]; salesReturnId?: number }, db: Db = prisma): Promise<CreditableReturnReceipt[]> {
  const rows = await db.logReceiptNote.findMany({
    where: { purpose: SALES_RETURN, status: "Posted", ...(filter.ids ? { id: { in: filter.ids } } : {}), ...(filter.salesReturnId ? { source_doc_id: filter.salesReturnId } : {}) },
    select: {
      id: true,
      rn_no: true,
      rn_date: true,
      partner_id: true,
      source_doc_id: true,
      lines: { orderBy: { line_no: "asc" }, select: { id: true, source_doc_line_id: true, item_id: true, base_qty: true, is_invoiced: true } },
    },
    orderBy: [{ rn_date: "asc" }, { id: "asc" }],
  });
  if (!rows.length) return [];
  const returns = new Map((await returnReceiptSources({ ids: [...new Set(rows.map((r) => r.source_doc_id))] }, db)).map((s) => [s.id, s]));
  return rows.map((r) => {
    const sr = returns.get(r.source_doc_id);
    const from = new Map((sr?.lines ?? []).map((l) => [l.id, l]));
    return {
      id: r.id,
      rnNo: r.rn_no,
      rnDate: isoDay(r.rn_date),
      customerId: r.partner_id,
      salesReturnId: r.source_doc_id,
      returnNo: sr?.returnNo ?? "",
      customerReturnNo: sr?.customerReturnNo ?? null,
      customerOrderId: sr?.customerOrderId ?? 0,
      customerOrderNo: sr?.customerOrderNo ?? "",
      customerLabel: sr?.customerLabel ?? "",
      customerName: sr?.customerName ?? "",
      addressId: sr?.addressId ?? 0,
      lines: r.lines.flatMap((l) => {
        const s = from.get(l.source_doc_line_id);
        return s
          ? [
              {
                id: l.id,
                deliveryNoteId: s.deliveryNoteId,
                deliveryNoteLineId: s.deliveryNoteLineId,
                itemId: l.item_id,
                itemLabel: s.itemLabel,
                itemName: s.itemName,
                uomLabel: s.uomLabel,
                baseQty: l.base_qty.toNumber(),
                invoiced: l.is_invoiced === true,
              },
            ]
          : [];
      }),
    };
  });
}
