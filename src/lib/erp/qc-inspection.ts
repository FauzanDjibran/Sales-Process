import "server-only";

import { prisma } from "@/lib/prisma";
import type { Prisma } from "@/generated/prisma/client";
import { formatQty } from "@/lib/format";
import { nextDocumentNumber } from "./document-number";
import { checkTransactionDate, holdPostingPeriod, PeriodShut } from "./fiscal";
import { InventoryRefusal, issueStock, locationLabelsByIds, lockItemPools, lotTrackedItems, receiveStock, stockBuckets, trackingsByNo, warehouseLocationOptions } from "./inventory";
import { isTransitWarehouse, notTransitWarehouse, TRANSIT_WAREHOUSE_REFUSED } from "./system-settings";
import { QC_INSPECTION_TRANSITIONS, qcInspectionIsEditable, type QcInspectionAction, type QcInspectionStatus } from "./qc-inspection-workflow";

/**
 * QC Inspection (P391, `QC-Inspection-Plan.md`): stock a warehouse holds moved
 * from one status to another — same lot, location, quantity and value. Its
 * tables are `log_qc_inspection` and `log_qc_inspection_line`, and nothing else
 * names them. A line is part of one bucket (lot · location · status) still
 * holding something, the quantity moved and its new status; a bucket may be
 * split over several lines, each to another status.
 *
 * **Posting**, Draft → Posted with no approval: the items' pools are locked,
 * then each line leaves its bucket at the moving average (`issueStock`) and
 * comes back in at exactly what it released (`receiveStock`) under the new
 * status, as Transfer Kirim moves goods (P301): the pool's Q and V end as they
 * began, so the average never moves and **no journal** is written.
 */

type Db = Prisma.TransactionClient | typeof prisma;
type Tx = Prisma.TransactionClient;

export type QcInspectionHeaderInput = { inspection_date: string; warehouse_id: number | null; inspector: string; note: string };
export type QcInspectionLineInput = {
  item_id: number | null;
  tracking_no: string;
  location_id: number | null;
  from_stock_status_id: number | null;
  to_stock_status_id: number | null;
  /** What the bucket held when it was picked. */
  book_qty: number | string;
  /** What moves to the new status. */
  base_qty: number | string;
  reason: string;
};
export type QcInspectionResult = { ok: true; id: number; no: string } | { ok: false; errors: Record<string, string> };

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const asDate = (d: string) => new Date(`${d}T00:00:00Z`);
const isoDay = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : "");
const text = (v: string | null | undefined) => String(v ?? "").trim() || null;
const lineKey = (i: number, field: string) => `lines.${i}.${field}`;
/** The books keep six decimals; compared in millionths. */
const SCALE = 1_000_000;
const micro = (n: number) => Math.round(n * SCALE);
const parse = (v: unknown) => Number(String(v ?? "").replace(",", "."));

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
    if (e instanceof InventoryRefusal) return { ok: false, errors: { _form: `Belum bisa diproses: ${e.message}` } };
    throw e;
  }
}

async function audit(db: Db, id: number, action: "TAMBAH" | "UPDATE", event: string, by: number) {
  await db.auditLog.create({ data: { entity_key: "log_qc_inspection", row_id: id, action, event, by } });
}

// ---------------------------------------------------------------- options

export type QcInspectionOptions = {
  warehouses: { id: number; label: string; name: string; active: boolean }[];
  items: { id: number; label: string; name: string; uomLabel: string; active: boolean }[];
  statuses: { id: number; label: string; name: string }[];
};

/** `mine`: the warehouses the user works in (OD-9), or null for all; `keep`: a stored inspection's own. */
export async function qcInspectionOptions(mine: number[] | null, keep: number | null = null, db: Db = prisma): Promise<QcInspectionOptions> {
  const [warehouses, items, statuses] = await Promise.all([
    db.refWarehouse.findMany({
      where: { AND: [await notTransitWarehouse(), { OR: [{ status: "Active", ...(mine ? { id: { in: mine } } : {}) }, ...(keep ? [{ id: keep }] : [])] }] },
      orderBy: { warehouse_label: "asc" },
    }),
    db.mItem.findMany({ where: { item_type: "Barang", track_stock: true }, orderBy: { item_label: "asc" }, select: { id: true, item_label: true, item_name: true, status: true, base_uom: { select: { uom_label: true } } } }),
    db.sysStockStatus.findMany({ orderBy: { sort_order: "asc" } }),
  ]);
  return {
    warehouses: warehouses.map((w) => ({ id: w.id, label: w.warehouse_label, name: w.warehouse_name, active: w.status === "Active" })),
    items: items.map((i) => ({ id: i.id, label: i.item_label, name: i.item_name, uomLabel: i.base_uom.uom_label, active: i.status === "Active" })),
    statuses: statuses.map((s) => ({ id: s.id, label: s.status_label, name: s.status_name })),
  };
}

export type QcStockChoices = {
  locations: { id: number; label: string; name: string }[];
  rows: { item_id: number; tracking_no: string; location_id: number | null; stock_status_id: number; book_qty: number }[];
};

/** What a warehouse holds now, a row per bucket with qty > 0: what a line may be picked from. */
export async function qcStockChoices(warehouseId: number): Promise<QcStockChoices> {
  const [buckets, locations] = await Promise.all([stockBuckets(warehouseId), warehouseLocationOptions([warehouseId])]);
  return {
    locations: (locations.get(warehouseId) ?? []).map((l) => ({ id: l.id, label: l.label, name: l.name })),
    rows: buckets.map((b) => ({ item_id: b.itemId, tracking_no: b.trackingNo, location_id: b.locationId, stock_status_id: b.statusId, book_qty: b.qty })),
  };
}

// ------------------------------------------------------------- validation

type CheckedLine = {
  line_no: number;
  item_id: number;
  tracking_id: number;
  tracking_no: string;
  location_id: number | null;
  from_stock_status_id: number;
  to_stock_status_id: number;
  book_qty: number;
  base_qty: number;
  reason: string | null;
};

type Checked = { data: { inspection_date: Date; warehouse_id: number; inspector: string | null; note: string | null }; lines: CheckedLine[] };

/** Every rule of an inspection, the same at Simpan and at Posting. */
async function check(db: Db, header: QcInspectionHeaderInput, lines: QcInspectionLineInput[]): Promise<{ ok: true; c: Checked } | { ok: false; errors: Record<string, string> }> {
  const errors: Record<string, string> = {};
  const warehouseId = Number(header.warehouse_id) || null;
  const warehouse = warehouseId ? await db.refWarehouse.findUnique({ where: { id: warehouseId } }) : null;
  if (!warehouseId) errors.warehouse_id = "Pilih gudang.";
  else if (await isTransitWarehouse(warehouseId, db)) errors.warehouse_id = TRANSIT_WAREHOUSE_REFUSED;
  else if (!warehouse || warehouse.status !== "Active") errors.warehouse_id = "Gudang tidak ditemukan atau nonaktif.";
  const date = String(header.inspection_date ?? "").trim();
  if (!DAY.test(date)) errors.inspection_date = "Tanggal wajib diisi.";

  const raw = Array.isArray(lines) ? lines : [];
  if (!raw.length) errors._lines = "Pilih stok yang statusnya akan diubah.";
  const itemIds = [...new Set(raw.flatMap((l) => (Number(l.item_id) ? [Number(l.item_id)] : [])))];
  const [tracked, items, trackings, statuses, places, buckets] = await Promise.all([
    lotTrackedItems(itemIds, db),
    db.mItem.findMany({ where: { id: { in: itemIds } }, select: { id: true, item_label: true } }),
    trackingsByNo(db, raw.map((l) => String(l.tracking_no ?? "").trim().toUpperCase())),
    db.sysStockStatus.findMany({ select: { id: true } }),
    warehouseId ? warehouseLocationOptions([warehouseId], db) : new Map(),
    warehouseId ? stockBuckets(warehouseId, db) : [],
  ]);
  const itemLabels = new Map(items.map((i) => [i.id, i.item_label]));
  const locations: { id: number }[] = warehouseId ? (places.get(warehouseId) ?? []) : [];
  const held = new Map(buckets.map((b) => [`${b.trackingId}|${b.locationId ?? 0}|${b.statusId}`, b.qty]));
  const isStatus = (id: number) => statuses.some((s) => s.id === id);
  const taken = new Map<string, number>();
  const targets = new Set<string>();
  const out: CheckedLine[] = [];
  for (const [i, l] of raw.entries()) {
    const itemId = Number(l.item_id) || 0;
    if (!tracked.has(itemId)) {
      errors[lineKey(i, "item_id")] = "Pilih Barang dengan Kelola Stok.";
      continue;
    }
    const no = String(l.tracking_no ?? "").trim().toUpperCase();
    const lot = trackings.get(no);
    if (!no || !lot || lot.itemId !== itemId) {
      errors[lineKey(i, "tracking_no")] = no ? `Lot ${no} bukan lot ${itemLabels.get(itemId) ?? "barang ini"}.` : "Isi nomor lot.";
      continue;
    }
    const locationId = Number(l.location_id) || null;
    if (locations.length ? !locations.some((x) => x.id === locationId) : locationId) {
      errors[lineKey(i, "location_id")] = locations.length ? "Pilih lokasi di gudang ini." : "Gudang ini tidak memakai lokasi.";
      continue;
    }
    const fromId = Number(l.from_stock_status_id) || 0;
    const toId = Number(l.to_stock_status_id) || 0;
    if (!isStatus(fromId)) {
      errors[lineKey(i, "tracking_no")] = "Status asal tidak dikenal.";
      continue;
    }
    if (!isStatus(toId)) {
      errors[lineKey(i, "to_stock_status_id")] = "Pilih Status Baru.";
      continue;
    }
    if (toId === fromId) {
      errors[lineKey(i, "to_stock_status_id")] = "Status Baru sama dengan status sekarang.";
      continue;
    }
    const key = `${lot.id}|${locationId ?? 0}|${fromId}`;
    if (targets.has(`${key}>${toId}`)) {
      errors[lineKey(i, "to_stock_status_id")] = `Lot ${no} ke status ini sudah ada di baris lain.`;
      continue;
    }
    targets.add(`${key}>${toId}`);
    const book = held.get(key) ?? 0;
    if (!book) {
      errors[lineKey(i, "base_qty")] = `Stok ${no} di tempat ini sudah habis. Keluarkan barisnya.`;
      continue;
    }
    if (micro(parse(l.book_qty)) !== micro(book)) {
      errors[lineKey(i, "base_qty")] = `Stok ${no} berubah dari ${formatQty(parse(l.book_qty) || 0)} menjadi ${formatQty(book)}. Keluarkan barisnya lalu pilih ulang.`;
      continue;
    }
    const qty = parse(l.base_qty);
    if (!Number.isFinite(qty) || qty <= 0) {
      errors[lineKey(i, "base_qty")] = "Isi Qty, lebih dari 0.";
      continue;
    }
    const before = taken.get(key) ?? 0;
    // Four decimals are typed (P359); only the line taking the bucket's rest may carry more.
    if (micro(before + qty) !== micro(book) && Math.abs(qty * 10_000 - Math.round(qty * 10_000)) > 1e-6) {
      errors[lineKey(i, "base_qty")] = "Paling banyak 4 angka desimal.";
      continue;
    }
    if (micro(before + qty) > micro(book)) {
      errors[lineKey(i, "base_qty")] = `Melebihi stok ${no}: ${formatQty(book)}${before ? `, ${formatQty(before)} sudah di baris lain` : ""}.`;
      continue;
    }
    taken.set(key, before + qty);
    out.push({ line_no: out.length + 1, item_id: itemId, tracking_id: lot.id, tracking_no: no, location_id: locationId, from_stock_status_id: fromId, to_stock_status_id: toId, book_qty: book, base_qty: qty, reason: text(l.reason) });
  }
  if (!errors._lines && Object.keys(errors).some((k) => k.startsWith("lines."))) errors._lines = "Ada baris yang perlu diperbaiki.";
  if (Object.keys(errors).length || !warehouse) return { ok: false, errors };
  return { ok: true, c: { data: { inspection_date: asDate(date), warehouse_id: warehouse.id, inspector: text(header.inspector), note: text(header.note) }, lines: out } };
}

// ------------------------------------------------------------------ writes

const nextNo = (db: Db, date: Date) =>
  nextDocumentNumber("QCI", date, async (series) => {
    const row = await db.logQcInspection.findFirst({ where: { inspection_no: { startsWith: series } }, orderBy: { inspection_no: "desc" }, select: { inspection_no: true } });
    return row?.inspection_no ?? null;
  });

export async function createQcInspection(header: QcInspectionHeaderInput, lines: QcInspectionLineInput[], actorId: number): Promise<QcInspectionResult> {
  return refusable(async () => {
    const made = await prisma.$transaction(async (tx) => {
      const r = await check(tx, header, lines);
      if (!r.ok) throw new Refused(r.errors);
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('log_qc_inspection_no'))`;
      const row = await tx.logQcInspection.create({ data: { ...r.c.data, inspection_no: await nextNo(tx, r.c.data.inspection_date), created_by: actorId, lines: { create: r.c.lines } } });
      await audit(tx, row.id, "TAMBAH", "create", actorId);
      return row;
    });
    return { ok: true as const, id: made.id, no: made.inspection_no };
  });
}

export async function updateQcInspection(id: number, header: QcInspectionHeaderInput, lines: QcInspectionLineInput[], actorId: number): Promise<QcInspectionResult> {
  const current = await prisma.logQcInspection.findUnique({ where: { id }, select: { status: true, inspection_no: true } });
  if (!current) return { ok: false, errors: { _form: "QC Inspection tidak ditemukan." } };
  if (!qcInspectionIsEditable(current.status as QcInspectionStatus)) return { ok: false, errors: { _form: "QC Inspection yang sudah diposting atau dibatalkan tidak dapat diubah." } };
  return refusable(async () => {
    await prisma.$transaction(async (tx) => {
      const r = await check(tx, header, lines);
      if (!r.ok) throw new Refused(r.errors);
      const done = await tx.logQcInspection.updateMany({ where: { id, status: "Draft" }, data: { ...r.c.data, updated_by: actorId } });
      if (done.count !== 1) throw new Refused({ _form: "QC Inspection berubah saat diproses. Muat ulang halaman." });
      // A Draft's lines are rewritten whole: nothing names them yet.
      await tx.logQcInspectionLine.deleteMany({ where: { qc_inspection_id: id } });
      await tx.logQcInspectionLine.createMany({ data: r.c.lines.map((l) => ({ ...l, qc_inspection_id: id })) });
      await audit(tx, id, "UPDATE", "update", actorId);
    });
    return { ok: true as const, id, no: current.inspection_no };
  });
}

const WITH_LINES = { warehouse: true, lines: { orderBy: { line_no: "asc" as const } } };
type Stored = Prisma.LogQcInspectionGetPayload<{ include: typeof WITH_LINES }>;

const asInput = (a: Stored): { header: QcInspectionHeaderInput; lines: QcInspectionLineInput[] } => ({
  header: { inspection_date: isoDay(a.inspection_date), warehouse_id: a.warehouse_id, inspector: a.inspector ?? "", note: a.note ?? "" },
  lines: a.lines.map((l) => ({
    item_id: l.item_id,
    tracking_no: l.tracking_no,
    location_id: l.location_id,
    from_stock_status_id: l.from_stock_status_id,
    to_stock_status_id: l.to_stock_status_id,
    book_qty: l.book_qty.toNumber(),
    base_qty: l.base_qty.toNumber(),
    reason: l.reason ?? "",
  })),
});

export async function transitionQcInspection(id: number, action: QcInspectionAction, actorId: number, reason?: string): Promise<{ ok: true } | { ok: false; errors: Record<string, string> }> {
  const a = await prisma.logQcInspection.findUnique({ where: { id }, include: WITH_LINES });
  if (!a) return { ok: false, errors: { _form: "QC Inspection tidak ditemukan." } };
  const t = QC_INSPECTION_TRANSITIONS[action];
  if (!t || !t.from.includes(a.status as QcInspectionStatus)) return { ok: false, errors: { _form: "Status dokumen sudah berubah. Muat ulang." } };
  const why = t.reason ? text(reason) : null;
  if (t.reason && !why) return { ok: false, errors: { reason: "Alasan wajib diisi." } };
  const claim = async (tx: Tx) => {
    const done = await tx.logQcInspection.updateMany({ where: { id, status: t.from[0] }, data: { status: t.to, updated_by: actorId, ...(why ? { status_reason: why } : {}) } });
    if (done.count !== 1) throw new Refused({ _form: "Status dokumen sudah berubah. Muat ulang." });
    await audit(tx, id, "UPDATE", action, actorId);
  };

  if (action === "cancel") {
    return refusable(async () => {
      await prisma.$transaction(claim);
      return { ok: true as const };
    });
  }

  const day = isoDay(a.inspection_date);
  const period = await checkTransactionDate(day);
  if (!period.ok) return { ok: false, errors: { _form: period.message } };
  const input = asInput(a);
  return refusable(async () => {
    await prisma.$transaction(async (tx) => {
      await holdPostingPeriod(tx, day);
      // Every movement of an item locks its pool first, so from here its buckets stand still.
      await lockItemPools(tx, a.lines.map((l) => l.item_id), actorId);
      const r = await check(tx, input.header, input.lines);
      if (!r.ok) throw new Refused({ _form: `Belum bisa diproses: ${Object.entries(r.errors).find(([k]) => k !== "_lines")?.[1] ?? r.errors._lines}` });
      await claim(tx);
      const typeId = (await tx.sysDocType.findFirst({ where: { doc_table: "log_qc_inspection" }, select: { id: true } }))?.id;
      if (!typeId) throw new Refused({ _form: "Tipe dokumen QC Inspection belum ada. Jalankan npm run db:seed." });
      const source = { docTypeId: typeId, docId: id, no: a.inspection_no };
      const date = r.c.data.inspection_date;
      const lots = await trackingsByNo(tx, r.c.lines.map((l) => l.tracking_no));
      for (const l of r.c.lines) {
        const place = { itemId: l.item_id, warehouseId: r.c.data.warehouse_id, locationId: l.location_id, date, source, actorId };
        const { cost } = await issueStock(tx, { ...place, lotId: l.tracking_id, statusId: l.from_stock_status_id, baseQty: l.base_qty });
        // Back in at exactly what left, so the pool ends as it began.
        await receiveStock(tx, { ...place, lotNo: l.tracking_no, expiry: lots.get(l.tracking_no)?.expiry ?? null, statusId: l.to_stock_status_id, baseQty: l.base_qty, value: cost });
        await tx.logQcInspectionLine.updateMany({ where: { qc_inspection_id: id, line_no: l.line_no }, data: { base_cost_amount: cost } });
      }
    });
    return { ok: true as const };
  });
}

// ------------------------------------------------------------------- reads

export type QcInspectionListRow = { id: number; no: string; date: string; status: QcInspectionStatus; warehouseLabel: string; warehouseName: string; inspector: string | null; lines: number };

/** `warehouses`: the actor's (OD-9), or null for all. */
export async function listQcInspections(warehouses: number[] | null = null): Promise<QcInspectionListRow[]> {
  const rows = await prisma.logQcInspection.findMany({
    where: warehouses ? { warehouse_id: { in: warehouses } } : undefined,
    orderBy: [{ inspection_date: "desc" }, { id: "desc" }],
    include: { warehouse: true, _count: { select: { lines: true } } },
  });
  return rows.map((r) => ({
    id: r.id,
    no: r.inspection_no,
    date: isoDay(r.inspection_date),
    status: r.status as QcInspectionStatus,
    warehouseLabel: r.warehouse.warehouse_label,
    warehouseName: r.warehouse.warehouse_name,
    inspector: r.inspector,
    lines: r._count.lines,
  }));
}

export type QcInspectionView = {
  id: number;
  no: string;
  status: QcInspectionStatus;
  header: QcInspectionHeaderInput;
  warehouse: { id: number; label: string; name: string };
  lines: (QcInspectionLineInput & { locationLabel: string | null })[];
  reason: string | null;
};

export async function getQcInspection(id: number): Promise<QcInspectionView | null> {
  const a = await prisma.logQcInspection.findUnique({ where: { id }, include: WITH_LINES });
  if (!a) return null;
  const labels = await locationLabelsByIds(a.lines.flatMap((l) => (l.location_id ? [l.location_id] : [])));
  const input = asInput(a);
  return {
    id: a.id,
    no: a.inspection_no,
    status: a.status as QcInspectionStatus,
    header: input.header,
    warehouse: { id: a.warehouse_id, label: a.warehouse.warehouse_label, name: a.warehouse.warehouse_name },
    lines: input.lines.map((l) => ({ ...l, locationLabel: l.location_id ? (labels.get(l.location_id) ?? null) : null })),
    reason: a.status_reason,
  };
}

export async function qcInspectionWarehouse(id: number): Promise<number | null> {
  return (await prisma.logQcInspection.findUnique({ where: { id }, select: { warehouse_id: true } }))?.warehouse_id ?? null;
}

export async function qcInspectionNumbersByIds(ids: number[]): Promise<Map<number, string>> {
  const rows = await prisma.logQcInspection.findMany({ where: { id: { in: ids } }, select: { id: true, inspection_no: true } });
  return new Map(rows.map((r) => [r.id, r.inspection_no]));
}

/** For the Lokasi Gudang master (P267): the Drafts open on a warehouse. */
export async function qcInspectionDrafts(warehouseId: number): Promise<number> {
  return prisma.logQcInspection.count({ where: { warehouse_id: warehouseId, status: "Draft" } });
}
