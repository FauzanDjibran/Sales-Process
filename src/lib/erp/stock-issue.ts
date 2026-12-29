import "server-only";

import { prisma } from "@/lib/prisma";
import type { Prisma } from "@/generated/prisma/client";
import { dailySeries, documentSeries, nextDailyNumber, nextDocumentNumber } from "./document-number";
import { formatQty } from "@/lib/format";
import { BASE_CURRENCY_LABEL } from "./currency";
import { checkTransactionDate, holdPostingPeriod, PeriodShut } from "./fiscal";
import { PostingDryRun, describeJournalLines, journalNumbersByIds, postJournal, type JournalLineInput, type JournalPreviewResult } from "./journal";
import { InventoryRefusal, MAKLOON_GOODS_REFUSED, makloonGoods, issueStock, locationLabelsByIds, lotOptions, lotTrackedItems, type LotOption } from "./inventory";
import { HandoverRefusal, deliver, type HandoverLine, type HandoverMessage } from "./handover";
import { fallbackAccounts, isTransitWarehouse, notTransitWarehouse, TRANSIT_WAREHOUSE_REFUSED } from "./system-settings";
import { accountsForItems } from "./item-account";
import { DEFAULT_STOCK_ISSUE_PURPOSE, stockIssuePurpose } from "./stock-issue-purposes";
import {
  stockIssueIsEditable,
  stockIssueTransitionAllowed,
  stockIssueTransitions,
  type StockIssueAction,
  type StockIssueStatus,
} from "./stock-issue-workflow";

/**
 * The Stock Issue module (R4, generic since P317): its tables are
 * `log_stock_issue`, `log_stock_issue_line` and `log_stock_issue_tracking`, and
 * nothing else names them.
 *
 * **Standalone** (P106): goods leave a warehouse for a use inside the company,
 * and the purpose (`stock-issue-purposes.ts`) says where — the two BSTB Issues
 * (material into the first Unit of the routing, bahan penolong into any), and
 * Pemusnahan and Pengambilan Sampel, which nobody receives (P324).
 *
 * The user picks the warehouse, the Unit, the day and the items, each in its
 * base unit (as sales, P108), and the lots each leaves from, exactly as on a
 * Delivery Note (U15, P136): a Draft may be picked in part, Kirim needs every
 * line picked in full.
 *
 * **Kirim**, in one transaction dated the issue: each pick is issued through the
 * stock books at the moving average, which **freezes its value**, with one
 * journal Dr WIP / Cr Persediaan per line (WIP is the Kategori Item's, with no
 * fallback, R16) — so goods on their way to a Unit are already WIP, and a
 * purchase posted meanwhile cannot change what production takes in. The message
 * `IssueSent` leaves it waiting in Produksi's `connect_log_stock_issue`; the Production
 * Receipt the Unit makes from it answers `IssueReceived` at Terima, written to
 * `connect_prd_receipt`, which marks this issue *Diterima* (P341). It writes no
 * production book and reads none (P317).
 *
 * **Posting**, the same step of a purpose without a Unit: the goods leave the
 * same way with Dr the purpose's expense account (Account Mapping) / Cr
 * Persediaan, no message, and the issue is *Diposting* (P324).
 */

type Db = Prisma.TransactionClient | typeof prisma;

// ------------------------------------------------------------------ input

export type StockIssueHeaderInput = {
  /** The purpose's key; `production_issue` when omitted. */
  purpose?: string;
  warehouse_id: number | null;
  unit_id: number | null;
  /** Bahan ke Produksi: the Line the goods are for (Line-Rate-Plan §3.2). */
  line_id?: number | null;
  issue_date: string;
  note: string;
};

export type StockIssuePickInput = { tracking_id: number | null; location_id?: number | null; qty: number | string };

export type StockIssueLineInput = {
  item_id: number | null;
  qty: number | string;
  note: string;
  picks?: StockIssuePickInput[];
};

export type StockIssueResult = { ok: true; id: number; issueNo: string } | { ok: false; errors: Record<string, string> };

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const asDate = (d: string) => new Date(`${d}T00:00:00Z`);
const isoDay = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : "");
const lineKey = (i: number, field: string) => `lines.${i}.${field}`;
const text = (v: string | null | undefined) => String(v ?? "").trim() || null;

/** Quantities are `Decimal(18, 4)`, compared in ten-thousandths. */
const QTY_SCALE = 10_000;
const units = (n: number) => Math.round(n * QTY_SCALE);
const fromUnits = (u: number) => u / QTY_SCALE;
const qtyText = formatQty;

async function docTypeId(db: Db, table: string): Promise<number> {
  const row = await db.sysDocType.findFirst({ where: { doc_table: table }, select: { id: true } });
  if (!row) throw new Error(`Jenis dokumen ${table} belum terdaftar. Jalankan db:seed.`);
  return row.id;
}

// ---------------------------------------------------------------- options

export type StockIssuePlace = { id: number; label: string; name: string; active: boolean };

export type StockIssueItem = { id: number; label: string; name: string; uomId: number; uomLabel: string; isBjl: boolean; active: boolean };

export type StockIssueOptions = {
  warehouses: StockIssuePlace[];
  units: StockIssuePlace[];
  /** Production Lines with an active routing: what Bahan ke Produksi is issued for. */
  lines: StockIssuePlace[];
  /** The first Unit of the routing, the only one `production_issue` may name. */
  /** Each Line's first Unit, where its goods enter production (P379). */
  firstUnitByLine: Record<number, number>;
  /** Barang with Kelola Stok — the only items that leave by lot (P120). */
  items: StockIssueItem[];
  /** The lots each item may be picked from, per warehouse id, then item id; earliest expiry first. */
  lots: Record<number, Record<number, LotOption[]>>;
};

/**
 * What the form offers: active warehouses and units, every Barang with
 * Kelola Stok, and the lots with stock of each in each warehouse. `current` is
 * a stored issue: its own warehouse, unit, items and lots stay readable
 * whatever their status now.
 */
export async function stockIssueOptions(
  current: { warehouseId: number; unitId: number | null; lineId?: number | null; itemIds: number[]; lotIds: number[] } | null = null,
  db: Db = prisma,
  /** The warehouses the user works in (OD-9), or null for all. */
  mine: number[] | null = null
): Promise<StockIssueOptions> {
  const [warehouses, units, items, prodLines] = await Promise.all([
    db.refWarehouse.findMany({
      where: { AND: [await notTransitWarehouse(), mine ? { id: { in: mine } } : {}, { OR: [{ status: "Active" }, ...(current ? [{ id: current.warehouseId }] : [])] }] },
      orderBy: { warehouse_label: "asc" },
      select: { id: true, warehouse_label: true, warehouse_name: true, status: true },
    }),
    db.refUnit.findMany({
      where: { OR: [{ status: "Active" }, ...(current?.unitId ? [{ id: current.unitId }] : [])] },
      orderBy: { unit_label: "asc" },
      select: { id: true, unit_label: true, unit_name: true, status: true },
    }),
    db.mItem.findMany({
      where: { item_type: "Barang", track_stock: true, is_makloon_fg: false, OR: [{ status: "Active" }, ...(current?.itemIds.length ? [{ id: { in: current.itemIds } }] : [])] },
      orderBy: { item_label: "asc" },
      select: { id: true, item_label: true, item_name: true, status: true, is_bjl: true, base_uom_id: true, base_uom: { select: { uom_label: true } } },
    }),
    // Bahan enters production in a Persiapan Line only; a Transfer Line sends it on (P433).
    db.prdLine.findMany({
      where: { OR: [{ status: "Active", line_type: "Start", routings: { some: { status: "Active" } } }, ...(current?.lineId ? [{ id: current.lineId }] : [])] },
      orderBy: { line_label: "asc" },
      select: { id: true, line_label: true, line_name: true, status: true, routings: { where: { status: "Active" }, select: { id: true, steps: { orderBy: { seq: "asc" }, take: 1, select: { unit_id: true } } } } },
    }),
  ]);
  const byWarehouse = await lotOptions(
    items.map((i) => i.id),
    warehouses.map((w) => w.id),
    db,
    current?.lotIds ?? []
  );
  const lots: StockIssueOptions["lots"] = {};
  for (const [w, byItem] of byWarehouse) lots[w] = Object.fromEntries(byItem.entries());
  return {
    warehouses: warehouses.map((w) => ({ id: w.id, label: w.warehouse_label, name: w.warehouse_name, active: w.status === "Active" })),
    units: units.map((w) => ({ id: w.id, label: w.unit_label, name: w.unit_name, active: w.status === "Active" })),
    lines: prodLines.map((l) => ({ id: l.id, label: l.line_label, name: l.line_name, active: l.status === "Active" && l.routings.length > 0 })),
    firstUnitByLine: Object.fromEntries(prodLines.flatMap((l) => (l.routings[0]?.steps[0] ? [[l.id, l.routings[0].steps[0].unit_id]] : []))),
    items: items.map((i) => ({ id: i.id, label: i.item_label, name: i.item_name, uomId: i.base_uom_id, uomLabel: i.base_uom.uom_label, isBjl: i.is_bjl, active: i.status === "Active" })),
    lots,
  };
}

// ------------------------------------------------------------- validation

type CheckedPick = { pick_no: number; tracking_id: number; location_id: number | null; stock_status_id: number; tracking_no: string; expiry_date: Date | null; base_qty: number };

type CheckedLine = {
  line_no: number;
  item_id: number;
  base_qty: number;
  note: string | null;
  picks: CheckedPick[];
};

type Checked = {
  data: {
    purpose: string;
    warehouse_id: number;
    unit_id: number | null;
    line_id: number | null;
    issue_date: Date;
    note: string | null;
  };
  warehouseLabel: string;
  unitLabel: string;
  itemLabels: Map<number, { label: string; uomLabel: string }>;
  lines: CheckedLine[];
};

/**
 * Every rule a BSTB Issue must satisfy to be saved — and, run again inside the
 * posting transaction with `forPosting`, to be posted: every line then picked
 * in full, the warehouse, unit and items still active.
 */
export async function checkStockIssue(
  db: Db,
  header: StockIssueHeaderInput,
  lines: StockIssueLineInput[],
  selfId: number | null,
  forPosting = false
): Promise<{ ok: true; c: Checked } | { ok: false; errors: Record<string, string> }> {
  const errors: Record<string, string> = {};
  const purpose = stockIssuePurpose(header.purpose ?? DEFAULT_STOCK_ISSUE_PURPOSE);
  if (!purpose) return { ok: false, errors: { purpose: "Tujuan Stock Issue tidak dikenal." } };

  const stored = selfId
    ? await db.logStockIssue.findUnique({ where: { id: selfId }, select: { warehouse_id: true, unit_id: true, line_id: true, lines: { select: { item_id: true, trackings: { select: { tracking_id: true } } } } } })
    : null;
  const options = await stockIssueOptions(
    stored
      ? {
          warehouseId: stored.warehouse_id,
          unitId: stored.unit_id,
          lineId: stored.line_id,
          itemIds: stored.lines.map((l) => l.item_id),
          lotIds: stored.lines.flatMap((l) => l.trackings.map((p) => p.tracking_id)),
        }
      : null,
    db
  );

  const warehouseId = Number(header.warehouse_id) || null;
  const warehouse = warehouseId ? options.warehouses.find((w) => w.id === warehouseId) : undefined;
  if (!warehouseId) errors.warehouse_id = "Pilih gudang.";
  else if (await isTransitWarehouse(warehouseId, db)) errors.warehouse_id = TRANSIT_WAREHOUSE_REFUSED;
  else if (!warehouse || (!warehouse.active && (forPosting || stored?.warehouse_id !== warehouseId))) errors.warehouse_id = "Gudang tidak ditemukan atau nonaktif.";

  const unitId = Number(header.unit_id) || null;
  const unit = unitId ? options.units.find((w) => w.id === unitId) : undefined;
  if (purpose.needsUnit) {
    if (!unitId) errors.unit_id = "Pilih Unit.";
    else if (!unit || (!unit.active && (forPosting || stored?.unit_id !== unitId))) {
      errors.unit_id = "Unit tidak ditemukan atau nonaktif.";
    } else if (purpose.firstUnitOnly && Number(header.line_id) && unitId !== options.firstUnitByLine[Number(header.line_id)]) {
      errors.unit_id = "Bahan masuk produksi lewat Unit pertama routing Line.";
    }
  }

  // One Stock Issue, one Line: a Persiapan Line, whose first Unit receives the goods (P433).
  const lineId = Number(header.line_id) || null;
  const prodLine = lineId ? options.lines.find((l) => l.id === lineId) : undefined;
  if (purpose.needsLine) {
    if (!lineId) errors.line_id = "Pilih Line Produksi.";
    else if (!prodLine || (!prodLine.active && (forPosting || stored?.line_id !== lineId))) errors.line_id = "Pilih line Persiapan yang aktif dan punya routing aktif.";
  }

  if (purpose.noteLabel && !text(header.note)) errors.note = `${purpose.noteLabel} wajib diisi.`;

  const issueDate = String(header.issue_date ?? "").trim();
  if (!DAY.test(issueDate)) errors.issue_date = "Tanggal wajib diisi.";

  const raw = Array.isArray(lines) ? lines : [];
  const out: CheckedLine[] = [];
  if (!raw.length) errors._lines = "Tambahkan minimal satu barang.";
  const itemById = new Map(options.items.map((i) => [i.id, i]));
  const tracked = await lotTrackedItems([...itemById.keys()], db);
  const makloon = await makloonGoods(raw.map((l) => Number(l.item_id) || 0).filter(Boolean), db);
  const seen = new Set<number>();
  for (const [i, l] of raw.entries()) {
    const itemId = Number(l.item_id) || null;
    const item = itemId ? itemById.get(itemId) : undefined;
    if (!itemId) {
      errors[lineKey(i, "item_id")] = "Pilih barang.";
      continue;
    }
    // Before the pickable check: the options leave makloon goods out, so they would read as untracked.
    if (makloon.has(itemId)) {
      errors[lineKey(i, "item_id")] = MAKLOON_GOODS_REFUSED;
      continue;
    }
    if (!item || !tracked.has(item.id)) {
      errors[lineKey(i, "item_id")] = "Hanya Barang dengan Kelola Stok yang dapat dikeluarkan.";
      continue;
    }
    if (purpose.needsLine && item.isBjl) {
      errors[lineKey(i, "item_id")] = `${item.label} BJL: tidak bisa menjadi bahan produksi.`;
      continue;
    }
    if (!item.active && forPosting) {
      errors[lineKey(i, "item_id")] = `${item.label} nonaktif.`;
      continue;
    }
    if (seen.has(item.id)) {
      errors[lineKey(i, "item_id")] = `${item.label} dipilih lebih dari sekali.`;
      continue;
    }
    seen.add(item.id);
    const qty = Number(String(l.qty ?? "").replace(",", "."));
    if (!Number.isFinite(qty) || !(qty > 0)) {
      errors[lineKey(i, "qty")] = "Isi jumlah lebih dari 0.";
      continue;
    }
    if (Math.abs(qty * QTY_SCALE - units(qty)) > 1e-6) {
      errors[lineKey(i, "qty")] = "Paling banyak 4 angka desimal.";
      continue;
    }
    const lots = warehouse ? (options.lots[warehouse.id]?.[item.id] ?? []) : [];
    const picks = checkPicks(l.picks, item, lots, fromUnits(units(qty)), forPosting);
    if (!picks.ok) {
      errors[lineKey(i, "picks")] = picks.error;
      continue;
    }
    out.push({
      line_no: out.length + 1,
      item_id: item.id,
      base_qty: fromUnits(units(qty)),
      note: text(l.note),
      picks: picks.picks,
    });
  }
  if (!errors._lines && Object.keys(errors).some((k) => k.startsWith("lines."))) errors._lines = "Ada baris yang perlu diperbaiki.";

  if (Object.keys(errors).length || !warehouse) return { ok: false, errors };
  return {
    ok: true,
    c: {
      data: {
        purpose: purpose.key,
        warehouse_id: warehouse.id,
        unit_id: purpose.needsUnit ? unitId : null,
        line_id: purpose.needsLine ? lineId : null,
        issue_date: asDate(issueDate),
        note: text(header.note),
      },
      warehouseLabel: warehouse.label,
      unitLabel: purpose.needsUnit ? (unit?.label ?? "") : "",
      itemLabels: new Map(options.items.map((i) => [i.id, { label: i.label, uomLabel: i.uomLabel }])),
      lines: out,
    },
  };
}

/**
 * A line's picking, as the Delivery Note's (U15): lots of its item in the
 * issue's warehouse — a lot in a location being one pick — each once, each more
 * than 0, together never more than the line and, to be posted, exactly it.
 */
function checkPicks(
  raw: StockIssuePickInput[] | undefined,
  item: StockIssueItem,
  lots: LotOption[],
  lineQty: number,
  forPosting: boolean
): { ok: true; picks: CheckedPick[] } | { ok: false; error: string } {
  const list = Array.isArray(raw) ? raw : [];
  const seen = new Set<string>();
  const picks: CheckedPick[] = [];
  let total = 0;
  for (const p of list) {
    // Stock Issue takes Tersedia only, so a lot in a location names its bucket.
    const lot = lots.find((o) => o.id === Number(p.tracking_id) && o.locationId === (Number(p.location_id) || null));
    if (!lot) return { ok: false, error: `Lot tidak ada di gudang ini untuk ${item.label}. Pilih ulang lotnya.` };
    const where = lot.locationLabel ? ` di ${lot.locationLabel}` : "";
    if (seen.has(lot.key)) return { ok: false, error: `Lot ${lot.lotNo}${where} dipilih lebih dari sekali.` };
    seen.add(lot.key);
    const qty = Number(String(p.qty ?? "").replace(",", "."));
    if (!Number.isFinite(qty) || !(qty > 0)) return { ok: false, error: `Isi jumlah lot ${lot.lotNo} lebih dari 0.` };
    if (Math.abs(qty * QTY_SCALE - units(qty)) > 1e-6) return { ok: false, error: "Jumlah lot paling banyak 4 angka desimal." };
    total += units(qty);
    picks.push({
      pick_no: picks.length + 1,
      tracking_id: lot.id,
      location_id: lot.locationId,
      stock_status_id: lot.statusId,
      tracking_no: lot.lotNo,
      expiry_date: lot.expiry ? asDate(lot.expiry) : null,
      base_qty: fromUnits(units(qty)),
    });
  }
  if (total > units(lineQty)) {
    return { ok: false, error: `Lot yang dipilih (${qtyText(fromUnits(total))}) melebihi Qty baris (${qtyText(lineQty)} ${item.uomLabel}).` };
  }
  if (forPosting && total !== units(lineQty)) {
    return { ok: false, error: `${item.label}: lot baru ${qtyText(fromUnits(total))} dari ${qtyText(lineQty)} ${item.uomLabel}. Pilih lot sampai penuh.` };
  }
  return { ok: true, picks };
}

// ------------------------------------------------------------------ writes

/**
 * `BSTB_<unit>_<ddmmyy>_`, per day per receiving Unit (W11); without a Unit
 * `SIS/YYYY/MM/` (P15). No -NP series: it carries no tax (P109).
 */
const issueSeries = (unitLabel: string, date: Date) => (unitLabel ? dailySeries(`BSTB_${unitLabel}`, date) : documentSeries("SIS", date));

async function nextIssueNo(tx: Prisma.TransactionClient, unitLabel: string, date: Date): Promise<string> {
  const series = issueSeries(unitLabel, date);
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${series}))`;
  const row = await tx.logStockIssue.findFirst({ where: { issue_no: { startsWith: series } }, orderBy: { issue_no: "desc" }, select: { issue_no: true } });
  return unitLabel ? nextDailyNumber(series, row?.issue_no ?? null) : nextDocumentNumber("SIS", date, async () => row?.issue_no ?? null);
}

async function audit(db: Db, id: number, action: "TAMBAH" | "UPDATE", event: string, by: number) {
  await db.auditLog.create({ data: { entity_key: "log_stock_issue", row_id: id, action, event, by } });
}

/** Rules failing inside a transaction roll it back and come out as errors. */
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
    if (e instanceof InventoryRefusal || e instanceof HandoverRefusal) return { ok: false, errors: { _form: `Belum bisa diproses: ${e.message}` } };
    // A dry run reached the end of the posting: its journal, with every write rolled back (P103).
    if (e instanceof PostingDryRun) return { ok: true, journal: e.lines } as T;
    throw e;
  }
}

export async function createStockIssue(header: StockIssueHeaderInput, lines: StockIssueLineInput[], actorId: number): Promise<StockIssueResult> {
  return refusable(async () => {
    const made = await prisma.$transaction(async (tx) => {
      const r = await checkStockIssue(tx, header, lines, null);
      if (!r.ok) throw new Refused(r.errors);
      const row = await tx.logStockIssue.create({
        data: {
          ...r.c.data,
          issue_no: await nextIssueNo(tx, r.c.unitLabel, r.c.data.issue_date),
          created_by: actorId,
          lines: { create: r.c.lines.map(({ picks, ...l }) => ({ ...l, trackings: { create: picks } })) },
        },
      });
      await audit(tx, row.id, "TAMBAH", "create", actorId);
      return row;
    });
    return { ok: true as const, id: made.id, issueNo: made.issue_no };
  });
}

export async function updateStockIssue(id: number, header: StockIssueHeaderInput, lines: StockIssueLineInput[], actorId: number): Promise<StockIssueResult> {
  const current = await prisma.logStockIssue.findUnique({ where: { id }, select: { status: true, issue_no: true, purpose: true } });
  if (!current) return { ok: false, errors: { _form: "Stock Issue tidak ditemukan." } };
  if (!stockIssueIsEditable(current.status as StockIssueStatus)) {
    return { ok: false, errors: { _form: "Stock Issue yang sudah dikirim atau dibatalkan tidak dapat diubah." } };
  }
  return refusable(async () => {
    const issueNo = await prisma.$transaction(async (tx) => {
      const r = await checkStockIssue(tx, { ...header, purpose: current.purpose }, lines, id);
      if (!r.ok) throw new Refused(r.errors);
      // The number names the Unit and the day, or the month: a Draft that changes it takes a new one.
      const series = issueSeries(r.c.unitLabel, r.c.data.issue_date);
      const no = current.issue_no.startsWith(series) ? current.issue_no : await nextIssueNo(tx, r.c.unitLabel, r.c.data.issue_date);
      const done = await tx.logStockIssue.updateMany({ where: { id, status: "Draft" }, data: { ...r.c.data, issue_no: no, updated_by: actorId } });
      if (done.count !== 1) throw new Refused({ _form: "Stock Issue berubah saat diproses. Muat ulang halaman." });
      // A Draft's lines and picks are rewritten whole: nothing names them yet.
      await tx.logStockIssueTracking.deleteMany({ where: { line: { stock_issue_id: id } } });
      await tx.logStockIssueLine.deleteMany({ where: { stock_issue_id: id } });
      for (const { picks, ...l } of r.c.lines) {
        await tx.logStockIssueLine.create({ data: { ...l, stock_issue_id: id, trackings: { create: picks } } });
      }
      await audit(tx, id, "UPDATE", "update", actorId);
      return no;
    });
    return { ok: true as const, id, issueNo };
  });
}

const WITH_PICKS = { lines: { include: { trackings: { orderBy: { pick_no: "asc" as const } } }, orderBy: { line_no: "asc" as const } } };
type StoredIssue = Prisma.LogStockIssueGetPayload<{ include: typeof WITH_PICKS }>;

function asInput(n: StoredIssue): { header: StockIssueHeaderInput; lines: StockIssueLineInput[] } {
  return {
    header: {
      purpose: n.purpose,
      warehouse_id: n.warehouse_id,
      unit_id: n.unit_id,
      line_id: n.line_id,
      issue_date: isoDay(n.issue_date),
      note: n.note ?? "",
    },
    lines: n.lines.map((l) => ({
      item_id: l.item_id,
      qty: l.base_qty.toNumber(),
      note: l.note ?? "",
      picks: l.trackings.map((p) => ({ tracking_id: p.tracking_id, location_id: p.location_id, qty: p.base_qty.toNumber() })),
    })),
  };
}

// --------------------------------------------------------------- posting

/**
 * The journal Kirim would write now, for its dialog (P103):
 * `transitionStockIssue` run as a dry run, rolled back.
 */
export async function stockIssuePreview(id: number, actorId: number): Promise<JournalPreviewResult> {
  try {
    const r = await transitionStockIssue(id, "submit", actorId, undefined, { dryRun: true });
    if (!r.ok) return r;
    return { ok: true, lines: await describeJournalLines(r.journal ?? []) };
  } catch (e) {
    if (e instanceof Error) return { ok: false, errors: { _form: e.message } };
    throw e;
  }
}

export type StockIssueTransitionResult =
  | { ok: true; /** Only on a dry run: the journal Posting would write. */ journal?: JournalLineInput[] }
  | { ok: false; errors: Record<string, string> };

/**
 * Runs one lifecycle step. **Kirim** rechecks the stored issue, issues every pick
 * from stock, freezes what each released, writes the journal and tells Produksi.
 * **Batalkan** (Draft only) asks for a reason and writes nothing else. Every step
 * is conditional on the status just read.
 */
export async function transitionStockIssue(
  id: number,
  action: StockIssueAction,
  actorId: number,
  reason?: string,
  options: { dryRun?: boolean } = {}
): Promise<StockIssueTransitionResult> {
  const issue = await prisma.logStockIssue.findUnique({ where: { id }, include: WITH_PICKS });
  if (!issue) return { ok: false, errors: { _form: "Stock Issue tidak ditemukan." } };
  const purpose = stockIssuePurpose(issue.purpose);
  if (!purpose) return { ok: false, errors: { _form: "Tujuan Stock Issue tidak dikenal." } };
  const t = stockIssueTransitions(issue.purpose)[action];
  if (!stockIssueTransitionAllowed(action, issue.status as StockIssueStatus)) {
    return { ok: false, errors: { _form: `Stock Issue berstatus ini tidak dapat di-${t.label.toLowerCase()}.` } };
  }
  const moved = "Stock Issue berubah saat diproses. Muat ulang halaman.";

  if (action === "cancel") {
    const why = String(reason ?? "").trim();
    if (!why) return { ok: false, errors: { reason: "Alasan wajib diisi." } };
    await prisma.$transaction(async (tx) => {
      const done = await tx.logStockIssue.updateMany({ where: { id, status: "Draft" }, data: { status: "Cancelled", status_reason: why, updated_by: actorId } });
      if (done.count !== 1) throw new Error(moved);
      await audit(tx, id, "UPDATE", "cancel", actorId);
    });
    return { ok: true };
  }

  const period = await checkTransactionDate(isoDay(issue.issue_date));
  if (!period.ok) return { ok: false, errors: { _form: period.message } };
  // To a Unit, WIP is the item's Kategori Item's, with no fallback (R16); else
  // the purpose's expense. Persediaan is the category's, else Account Mapping's (P122).
  const fallback = await fallbackAccounts(["inventory_account", "stock_disposal_account", "stock_sample_account"] as const);
  const expense = purpose.expenseAccount ? fallback[purpose.expenseAccount] : null;
  if (purpose.expenseAccount && !expense) return { ok: false, errors: { _form: `Lengkapi Account Mapping dulu: Account Beban ${purpose.name}.` } };
  const byCategory = await accountsForItems([...new Set(issue.lines.map((l) => l.item_id))]);
  const lineAccounts = new Map<number, { debit: number; inventory: number }>();
  for (const [itemId, c] of byCategory) {
    const inventory = c.inventory ?? fallback.inventory_account;
    const debit = purpose.needsUnit ? c.wip : expense;
    if (!debit || !inventory) {
      const item = await prisma.mItem.findUnique({ where: { id: itemId }, select: { item_label: true, category: { select: { category_label: true } } } });
      const missing = [!debit && "WIP", !inventory && "Persediaan"].filter(Boolean).join(" dan ");
      return {
        ok: false,
        errors: { _form: `Lengkapi Account Kategori Item ${item?.category.category_label ?? ""} dulu: Account ${missing} untuk ${item?.item_label ?? "barang"}.` },
      };
    }
    lineAccounts.set(itemId, { debit, inventory });
  }
  const baseCurrency = await prisma.refCurrency.findFirst({ where: { currency_label: BASE_CURRENCY_LABEL }, select: { id: true } });
  if (!baseCurrency) return { ok: false, errors: { _form: "Mata uang dasar tidak ditemukan." } };

  const recheck = async (tx: Prisma.TransactionClient) => {
    const input = asInput(issue);
    const r = await checkStockIssue(tx, input.header, input.lines, id, true);
    if (!r.ok) {
      const first = Object.entries(r.errors).find(([k]) => k !== "_lines")?.[1] ?? r.errors._lines;
      throw new Refused({ _form: `Belum bisa diproses: ${first}` });
    }
    return r.c;
  };

  return refusable(async () => {
    await prisma.$transaction(async (tx) => {
      await holdPostingPeriod(tx, isoDay(issue.issue_date));
      const r = { c: await recheck(tx) };
      const done = await tx.logStockIssue.updateMany({ where: { id, status: "Draft" }, data: { status: t.to, updated_by: actorId } });
      if (done.count !== 1) throw new Refused({ _form: moved });

      const typeId = await docTypeId(tx, "log_stock_issue");
      const source = { docTypeId: typeId, docId: id, no: issue.issue_no };
      const date = r.c.data.issue_date;
      const codes = new Map((await tx.mItem.findMany({ where: { id: { in: r.c.lines.map((l) => l.item_id) } }, select: { id: true, item_code: true } })).map((m) => [m.id, m.item_code]));
      const journalLines: JournalLineInput[] = [];
      const sent: HandoverLine[] = [];
      let total = 0;
      for (const line of r.c.lines) {
        const stored = await tx.logStockIssueLine.findUniqueOrThrow({
          where: { stock_issue_id_line_no: { stock_issue_id: id, line_no: line.line_no } },
          select: { id: true },
        });
        let cost = 0;
        for (const p of line.picks) {
          const baseQty = p.base_qty;
          const out = await issueStock(tx, {
            itemId: line.item_id,
            warehouseId: r.c.data.warehouse_id,
            locationId: p.location_id,
            lotId: p.tracking_id,
            statusId: p.stock_status_id,
            baseQty,
            date,
            source,
            actorId,
          });
          await tx.logStockIssueTracking.update({
            where: { stock_issue_line_id_pick_no: { stock_issue_line_id: stored.id, pick_no: p.pick_no } },
            data: { base_qty: baseQty, base_cost_amount: out.cost },
          });
          sent.push({ trackingNo: p.tracking_no, itemCode: codes.get(line.item_id)!, qty: String(baseQty), value: out.cost, expiry: isoDay(p.expiry_date) || null, jobNo: null, partaiNo: null });
          cost += out.cost;
        }
        await tx.logStockIssueLine.update({ where: { id: stored.id }, data: { base_qty: line.base_qty, base_cost_amount: cost } });
        total += cost;
        if (cost > 0) {
          const what = `${r.c.itemLabels.get(line.item_id)?.label ?? ""} · ${qtyText(line.base_qty)} ${r.c.itemLabels.get(line.item_id)?.uomLabel ?? ""}`;
          const acc = lineAccounts.get(line.item_id)!;
          journalLines.push(
            { accountId: acc.debit, currencyId: baseCurrency.id, rate: 1, debit: cost, credit: 0, description: `${purpose.needsUnit ? `WIP ${r.c.unitLabel}` : purpose.name} · ${what}` },
            { accountId: acc.inventory, currencyId: baseCurrency.id, rate: 1, debit: 0, credit: cost, description: `Keluar ${r.c.warehouseLabel} · ${what}` }
          );
        }
      }
      // Stock carried at no value moves with no journal: nothing changes in the books.
      const journal = !journalLines.length
        ? null
        : await postJournal(tx, {
            description: `${issue.issue_no} · ${purpose.name} ${r.c.warehouseLabel}${purpose.needsUnit ? ` → ${r.c.unitLabel}` : ""}`,
            sourceDocTypeId: typeId,
            sourceDocId: id,
            postingDate: date,
            actorId,
            lines: journalLines,
          });
      await tx.logStockIssue.update({ where: { id }, data: { journal_id: journal?.id ?? null, base_cost_amount: total } });
      if (purpose.needsUnit) {
        const warehouse = await tx.refWarehouse.findUniqueOrThrow({ where: { id: r.c.data.warehouse_id }, select: { warehouse_code: true, warehouse_name: true } });
        const unit = await tx.refUnit.findUniqueOrThrow({ where: { id: r.c.data.unit_id! }, select: { unit_code: true } });
        const line = r.c.data.line_id ? await tx.prdLine.findUniqueOrThrow({ where: { id: r.c.data.line_id }, select: { line_code: true } }) : null;
        await deliver(
          tx,
          {
            type: "IssueSent",
            no: issue.issue_no,
            purpose: issue.purpose === "auxiliary_issue" ? "auxiliary_issue" : "production_issue",
            date: isoDay(date),
            unitCode: unit.unit_code,
            unitLabel: r.c.unitLabel,
            lineCode: line?.line_code ?? null,
            warehouseCode: warehouse.warehouse_code,
            warehouseName: warehouse.warehouse_name,
            note: r.c.data.note,
            lines: sent,
          },
          actorId
        );
      }
      await audit(tx, id, "UPDATE", purpose.needsUnit ? "submit" : "issue", actorId);
      if (options.dryRun) throw new PostingDryRun(journalLines);
    });
    return { ok: true as const };
  });
}

/** Produksi took the goods in: the issue is Diterima. Said twice, it changes nothing. */
export async function takeIssueReceived(tx: Prisma.TransactionClient, m: Extract<HandoverMessage, { type: "IssueReceived" }>, actorId: number): Promise<void> {
  if (await tx.connectPrdReceipt.findUnique({ where: { receipt_no: m.receiptNo }, select: { id: true } })) return;
  await tx.connectPrdReceipt.create({ data: { receipt_no: m.receiptNo, issue_no: m.no, receipt_date: asDate(m.date) } });
  const issue = await tx.logStockIssue.findUnique({ where: { issue_no: m.no }, select: { id: true, status: true } });
  if (!issue || issue.status === "Draft" || issue.status === "Cancelled") throw new HandoverRefusal(`Stock Issue ${m.no} tidak ditemukan atau belum dikirim.`);
  const done = await tx.logStockIssue.updateMany({ where: { id: issue.id, status: "InTransit" }, data: { status: "Received", received_at: asDate(m.date), received_by: actorId, updated_by: actorId } });
  if (done.count === 1) await audit(tx, issue.id, "UPDATE", "post", actorId);
}

// ------------------------------------------------------------------- reads

export type StockIssueListRow = {
  id: number;
  issueNo: string;
  issueDate: string;
  status: StockIssueStatus;
  purpose: string;
  warehouseLabel: string;
  warehouseName: string;
  unitLabel: string;
  unitName: string;
  lines: number;
  cost: number;
};

/** `warehouses`: the actor's (OD-9), or null for all. */
export async function listStockIssues(warehouses: number[] | null = null): Promise<StockIssueListRow[]> {
  const rows = await prisma.logStockIssue.findMany({
    where: warehouses ? { warehouse_id: { in: warehouses } } : undefined,
    orderBy: [{ issue_date: "desc" }, { id: "desc" }],
    include: { warehouse: true, unit: true, _count: { select: { lines: true } } },
  });
  return rows.map((r) => ({
    id: r.id,
    issueNo: r.issue_no,
    issueDate: isoDay(r.issue_date),
    status: r.status as StockIssueStatus,
    purpose: r.purpose,
    warehouseLabel: r.warehouse.warehouse_label,
    warehouseName: r.warehouse.warehouse_name,
    unitLabel: r.unit?.unit_label ?? "",
    unitName: r.unit?.unit_name ?? "",
    lines: r._count.lines,
    cost: r.base_cost_amount.toNumber(),
  }));
}

/** The warehouse an issue leaves, checked per user (OD-9). */
export async function stockIssueWarehouse(id: number): Promise<number | null> {
  return (await prisma.logStockIssue.findUnique({ where: { id }, select: { warehouse_id: true } }))?.warehouse_id ?? null;
}

export type StockIssueView = {
  id: number;
  issueNo: string;
  status: StockIssueStatus;
  header: StockIssueHeaderInput;
  lines: (StockIssueLineInput & {
    id: number;
    baseQty: number;
    /** Derived from the cost, never stored (P213). */
    unitCost: number;
    cost: number;
    /** The lots picked, as stored (snapshotted lot no and expiry). */
    pickedLots: { lotId: number; locationId: number | null; locationLabel: string | null; lotNo: string; expiry: string | null; qty: number; cost: number }[];
  })[];
  cost: number;
  journalId: number | null;
  journalNo: string | null;
  receivedAt: string | null;
  cancelReason: string | null;
};

export async function getStockIssue(id: number): Promise<StockIssueView | null> {
  const n = await prisma.logStockIssue.findUnique({ where: { id }, include: WITH_PICKS });
  if (!n) return null;
  const input = asInput(n);
  const journalNo = n.journal_id ? ((await journalNumbersByIds([n.journal_id])).get(n.journal_id) ?? null) : null;
  const locations = await locationLabelsByIds(n.lines.flatMap((l) => l.trackings.flatMap((p) => (p.location_id ? [p.location_id] : []))));
  return {
    id: n.id,
    issueNo: n.issue_no,
    status: n.status as StockIssueStatus,
    header: input.header,
    lines: input.lines.map((l, i) => ({
      ...l,
      id: n.lines[i].id,
      baseQty: n.lines[i].base_qty.toNumber(),
      unitCost: n.lines[i].base_qty.gt(0) ? n.lines[i].base_cost_amount.div(n.lines[i].base_qty).toNumber() : 0,
      cost: n.lines[i].base_cost_amount.toNumber(),
      pickedLots: n.lines[i].trackings.map((p) => ({
        lotId: p.tracking_id,
        locationId: p.location_id,
        locationLabel: p.location_id ? (locations.get(p.location_id) ?? null) : null,
        lotNo: p.tracking_no,
        expiry: p.expiry_date ? isoDay(p.expiry_date) : null,
        qty: p.base_qty.toNumber(),
        cost: p.base_cost_amount.toNumber(),
      })),
    })),
    cost: n.base_cost_amount.toNumber(),
    journalId: n.journal_id,
    journalNo,
    receivedAt: isoDay(n.received_at) || null,
    cancelReason: n.status_reason,
  };
}

/** What a stored issue's form must keep readable, whatever its status now. */
export function stockIssueCurrent(v: StockIssueView) {
  return {
    warehouseId: Number(v.header.warehouse_id),
    unitId: v.header.unit_id ? Number(v.header.unit_id) : null,
    lineId: v.header.line_id ? Number(v.header.line_id) : null,
    itemIds: v.lines.map((l) => Number(l.item_id)),
    lotIds: v.lines.flatMap((l) => l.pickedLots.map((p) => p.lotId)),
  };
}

/** BSTB Issue numbers by id, for the audit panel. */
export async function stockIssueNumbersByIds(ids: number[]): Promise<Map<number, string>> {
  const rows = await prisma.logStockIssue.findMany({ where: { id: { in: ids } }, select: { id: true, issue_no: true } });
  return new Map(rows.map((r) => [r.id, r.issue_no]));
}

/**
 * For the Lokasi Gudang master (P267): how many Draft BSTB Issues take goods
 * out of the warehouse, and which of the locations a pick of any issue names.
 */
export async function stockIssueLocationUse(warehouseId: number, locationIds: number[]): Promise<{ drafts: number; named: Set<number> }> {
  const [drafts, named] = await Promise.all([
    prisma.logStockIssue.count({ where: { warehouse_id: warehouseId, status: "Draft" } }),
    locationIds.length
      ? prisma.logStockIssueTracking.findMany({ where: { location_id: { in: locationIds } }, distinct: ["location_id"], select: { location_id: true } })
      : [],
  ]);
  return { drafts, named: new Set(named.flatMap((r) => (r.location_id ? [r.location_id] : []))) };
}

/** Issues not yet received, dated up to a day — the month-end close's checklist (R28, §10). */
export async function draftStockIssuesUpTo(to: Date, db: Db = prisma): Promise<number> {
  return db.logStockIssue.count({ where: { status: { in: ["Draft", "InTransit"] }, issue_date: { lte: to } } });
}

/** Bahan ke Produksi sent from `from` to `to`, by its Kirim date and value, per Line (Penutupan Biaya Produksi). */
export async function issuedToLines(from: Date, to: Date, db: Db = prisma): Promise<Map<number | null, number>> {
  const rows = await db.logStockIssue.groupBy({
    by: ["line_id"],
    where: { purpose: "production_issue", status: { in: ["InTransit", "Received"] }, issue_date: { gte: from, lte: to } },
    _sum: { base_cost_amount: true },
  });
  return new Map(rows.map((r) => [r.line_id, r._sum.base_cost_amount?.toNumber() ?? 0]));
}
