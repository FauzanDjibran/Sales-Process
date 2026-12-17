import "server-only";

import { prisma } from "@/lib/prisma";
import { nextDocumentNumber } from "./document-number";
import { makloonClosedRefusal } from "./period-lock";
import { checkTransactionDate, holdPostingPeriod } from "./fiscal";
import { AVAILABLE_STATUS, assertNewTrackingNo, receiveStock, trackingsByNo, warehouseLocationOptions } from "./inventory";
import { isTransitWarehouse, notTransitWarehouse, TRANSIT_WAREHOUSE_REFUSED } from "./system-settings";
import { DAY, asDate, audit, docTypeId, firstError, fourDecimals, isoDay, lineKey, parse, refusable, Refused, text, type Db, type DocResult, type Errors } from "./makloon-doc";
import { MAKLOON_DOC, makloonDocIsEditable, type MakloonDocAction, type MakloonDocStatus } from "./makloon-doc-workflow";

/**
 * Penerimaan Barang Jadi (Makloon-Plan.md step 2): Barang Jadi Makloon brought
 * into a warehouse with quantity only. Each line is a new No. Stok (W10),
 * typed or `<receipt_no>-<line_no>` at Terima, and copies the Item's Kelompok
 * HPP. **Terima**, the period held, receives every line at value 0 (M18) and
 * writes no journal: the value is formed by Penutupan HPP Makloon (step 5).
 * Tables `mkl_receipt(_line)`, named only by the Makloon module.
 */

const TABLE = "mkl_receipt";
const NAME = MAKLOON_DOC.receipt.name;

export type MakloonReceiptHeaderInput = { receipt_date: string; warehouse_id: number | null; note: string };
export type MakloonReceiptLineInput = {
  item_id: number | null;
  base_qty: number | string;
  tracking_no: string;
  expiry_date: string;
  location_id: number | null;
  stock_status_id: number | null;
};

// ---------------------------------------------------------------- options

export type MakloonReceiptOptions = {
  warehouses: { id: number; label: string; name: string; active: boolean }[];
  locations: Record<number, { id: number; label: string; name: string; active: boolean }[]>;
  items: { id: number; label: string; name: string; uomLabel: string; hasExpiry: boolean; groupLabel: string; groupName: string; active: boolean }[];
  statuses: { id: number; label: string; name: string }[];
  available: number | null;
};

/** `mine`: the user's warehouses (OD-9), or null for all; `keep`: a stored receipt's own. */
export async function makloonReceiptOptions(mine: number[] | null, keep: number | null = null, db: Db = prisma): Promise<MakloonReceiptOptions> {
  const [warehouses, items, statuses] = await Promise.all([
    db.refWarehouse.findMany({
      where: { AND: [await notTransitWarehouse(), { OR: [{ status: "Active", ...(mine ? { id: { in: mine } } : {}) }, ...(keep ? [{ id: keep }] : [])] }] },
      orderBy: { warehouse_label: "asc" },
    }),
    db.mItem.findMany({
      where: { is_makloon_fg: true },
      orderBy: { item_label: "asc" },
      select: { id: true, item_label: true, item_name: true, has_expiry: true, status: true, base_uom: { select: { uom_label: true } }, mkl_hpp_group: { select: { hpp_group_label: true, hpp_group_name: true } } },
    }),
    db.sysStockStatus.findMany({ orderBy: { sort_order: "asc" } }),
  ]);
  const places = await warehouseLocationOptions(warehouses.map((w) => w.id), db);
  return {
    warehouses: warehouses.map((w) => ({ id: w.id, label: w.warehouse_label, name: w.warehouse_name, active: w.status === "Active" })),
    locations: Object.fromEntries([...places].map(([id, ls]) => [id, ls])),
    items: items.map((i) => ({
      id: i.id,
      label: i.item_label,
      name: i.item_name,
      uomLabel: i.base_uom.uom_label,
      hasExpiry: i.has_expiry,
      groupLabel: i.mkl_hpp_group?.hpp_group_label ?? "",
      groupName: i.mkl_hpp_group?.hpp_group_name ?? "",
      active: i.status === "Active",
    })),
    statuses: statuses.map((s) => ({ id: s.id, label: s.status_label, name: s.status_name })),
    available: statuses.find((s) => s.status_label === AVAILABLE_STATUS)?.id ?? null,
  };
}

// ------------------------------------------------------------- validation

type CheckedLine = {
  line_no: number;
  item_id: number;
  hpp_group_id: number;
  uom_id: number;
  base_qty: number;
  tracking_no: string | null;
  expiry_date: Date | null;
  location_id: number | null;
  stock_status_id: number;
};
type Checked = { data: { receipt_date: Date; warehouse_id: number; note: string | null }; lines: CheckedLine[] };

/** Every rule of a receipt, the same at Simpan and at Terima. */
async function check(db: Db, header: MakloonReceiptHeaderInput, lines: MakloonReceiptLineInput[]): Promise<{ ok: true; c: Checked } | { ok: false; errors: Errors }> {
  const errors: Errors = {};
  const warehouseId = Number(header.warehouse_id) || null;
  const warehouse = warehouseId ? await db.refWarehouse.findUnique({ where: { id: warehouseId } }) : null;
  if (!warehouseId) errors.warehouse_id = "Pilih gudang.";
  else if (await isTransitWarehouse(warehouseId, db)) errors.warehouse_id = TRANSIT_WAREHOUSE_REFUSED;
  else if (!warehouse || warehouse.status !== "Active") errors.warehouse_id = "Gudang tidak ditemukan atau nonaktif.";
  const date = String(header.receipt_date ?? "").trim();
  if (!DAY.test(date)) errors.receipt_date = "Tanggal Terima wajib diisi.";

  const raw = Array.isArray(lines) ? lines : [];
  if (!raw.length) errors._lines = "Tambahkan barang jadi yang diterima.";
  const itemIds = [...new Set(raw.flatMap((l) => (Number(l.item_id) ? [Number(l.item_id)] : [])))];
  const nos = raw.map((l) => String(l.tracking_no ?? "").trim().toUpperCase()).filter(Boolean);
  const [items, statuses, places, taken] = await Promise.all([
    db.mItem.findMany({ where: { id: { in: itemIds } }, include: { mkl_hpp_group: true } }),
    db.sysStockStatus.findMany({ select: { id: true } }),
    warehouseId ? warehouseLocationOptions([warehouseId], db) : new Map(),
    trackingsByNo(db, nos),
  ]);
  const itemById = new Map(items.map((i) => [i.id, i]));
  const locations: { id: number; active: boolean }[] = warehouseId ? (places.get(warehouseId) ?? []) : [];
  const existing = new Set(taken.keys());
  const seen = new Set<string>();
  const out: CheckedLine[] = [];
  for (const [i, l] of raw.entries()) {
    const item = itemById.get(Number(l.item_id) || 0);
    if (!item || !item.is_makloon_fg || !item.mkl_hpp_group) {
      errors[lineKey(i, "item_id")] = "Pilih Item bertanda Barang Jadi Makloon.";
      continue;
    }
    if (item.status !== "Active") {
      errors[lineKey(i, "item_id")] = `${item.item_label} sudah nonaktif.`;
      continue;
    }
    if (item.base_uom_id !== item.mkl_hpp_group.uom_id) {
      errors[lineKey(i, "item_id")] = `Satuan ${item.item_label} tidak sama dengan satuan kelompoknya.`;
      continue;
    }
    const qty = parse(l.base_qty);
    if (!Number.isFinite(qty) || qty <= 0) {
      errors[lineKey(i, "base_qty")] = "Isi Qty, lebih dari 0.";
      continue;
    }
    if (!fourDecimals(qty)) {
      errors[lineKey(i, "base_qty")] = "Paling banyak 4 angka desimal.";
      continue;
    }
    const no = String(l.tracking_no ?? "").trim().toUpperCase() || null;
    if (no && (existing.has(no) || seen.has(no))) {
      errors[lineKey(i, "tracking_no")] = `No. Stok ${no} sudah ada. Setiap penerimaan memakai nomor baru.`;
      continue;
    }
    if (no) seen.add(no);
    const expiry = String(l.expiry_date ?? "").trim();
    if (expiry && !DAY.test(expiry)) {
      errors[lineKey(i, "expiry_date")] = "Tanggal kadaluarsa tidak valid.";
      continue;
    }
    if (item.has_expiry && !expiry) {
      errors[lineKey(i, "expiry_date")] = `${item.item_label} memiliki kadaluarsa: isi tanggalnya.`;
      continue;
    }
    const locationId = Number(l.location_id) || null;
    if (locations.length ? !locations.some((x) => x.id === locationId && x.active) : locationId) {
      errors[lineKey(i, "location_id")] = locations.length ? "Pilih lokasi aktif di gudang ini." : "Gudang ini tidak memakai lokasi.";
      continue;
    }
    const statusId = Number(l.stock_status_id) || 0;
    if (!statuses.some((s) => s.id === statusId)) {
      errors[lineKey(i, "stock_status_id")] = "Pilih Status Stok.";
      continue;
    }
    out.push({
      line_no: out.length + 1,
      item_id: item.id,
      hpp_group_id: item.mkl_hpp_group.id,
      uom_id: item.base_uom_id,
      base_qty: qty,
      tracking_no: no,
      expiry_date: expiry ? asDate(expiry) : null,
      location_id: locationId,
      stock_status_id: statusId,
    });
  }
  if (!errors._lines && Object.keys(errors).some((k) => k.startsWith("lines."))) errors._lines = "Ada baris yang perlu diperbaiki.";
  if (Object.keys(errors).length || !warehouse) return { ok: false, errors };
  return { ok: true, c: { data: { receipt_date: asDate(date), warehouse_id: warehouse.id, note: text(header.note) }, lines: out } };
}

// ------------------------------------------------------------------ writes

const nextNo = (db: Db, date: Date) =>
  nextDocumentNumber("MKR", date, async (series) => {
    const row = await db.mklReceipt.findFirst({ where: { receipt_no: { startsWith: series } }, orderBy: { receipt_no: "desc" }, select: { receipt_no: true } });
    return row?.receipt_no ?? null;
  });

export async function createMakloonReceipt(header: MakloonReceiptHeaderInput, lines: MakloonReceiptLineInput[], actorId: number): Promise<DocResult> {
  return refusable(async () => {
    const made = await prisma.$transaction(async (tx) => {
      const r = await check(tx, header, lines);
      if (!r.ok) throw new Refused(r.errors);
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('mkl_receipt_no'))`;
      const row = await tx.mklReceipt.create({ data: { ...r.c.data, receipt_no: await nextNo(tx, r.c.data.receipt_date), created_by: actorId, lines: { create: r.c.lines } } });
      await audit(tx, TABLE, row.id, "TAMBAH", "create", actorId);
      return row;
    });
    return { ok: true as const, id: made.id, no: made.receipt_no };
  });
}

export async function updateMakloonReceipt(id: number, header: MakloonReceiptHeaderInput, lines: MakloonReceiptLineInput[], actorId: number): Promise<DocResult> {
  const current = await prisma.mklReceipt.findUnique({ where: { id }, select: { status: true, receipt_no: true } });
  if (!current) return { ok: false, errors: { _form: `${NAME} tidak ditemukan.` } };
  if (!makloonDocIsEditable(current.status)) return { ok: false, errors: { _form: `${NAME} yang sudah diterima atau dibatalkan tidak dapat diubah.` } };
  return refusable(async () => {
    await prisma.$transaction(async (tx) => {
      const r = await check(tx, header, lines);
      if (!r.ok) throw new Refused(r.errors);
      const done = await tx.mklReceipt.updateMany({ where: { id, status: "Draft" }, data: { ...r.c.data, updated_by: actorId } });
      if (done.count !== 1) throw new Refused({ _form: `${NAME} berubah saat diproses. Muat ulang halaman.` });
      // A Draft's lines are rewritten whole: nothing names them yet.
      await tx.mklReceiptLine.deleteMany({ where: { receipt_id: id } });
      await tx.mklReceiptLine.createMany({ data: r.c.lines.map((l) => ({ ...l, receipt_id: id })) });
      await audit(tx, TABLE, id, "UPDATE", "update", actorId);
    });
    return { ok: true as const, id, no: current.receipt_no };
  });
}

const WITH_LINES = { warehouse: true, lines: { orderBy: { line_no: "asc" as const }, include: { tracking: { select: { tracking_no: true } } } } };

async function loadInput(id: number) {
  const a = await prisma.mklReceipt.findUnique({ where: { id }, include: WITH_LINES });
  if (!a) return null;
  const header: MakloonReceiptHeaderInput = { receipt_date: isoDay(a.receipt_date), warehouse_id: a.warehouse_id, note: a.note ?? "" };
  const lines: (MakloonReceiptLineInput & { received_no: string | null })[] = a.lines.map((l) => ({
    item_id: l.item_id,
    base_qty: l.base_qty.toNumber(),
    tracking_no: l.tracking_no ?? "",
    expiry_date: isoDay(l.expiry_date),
    location_id: l.location_id,
    stock_status_id: l.stock_status_id,
    received_no: l.tracking?.tracking_no ?? null,
  }));
  return { a, header, lines };
}

export async function transitionMakloonReceipt(id: number, action: MakloonDocAction, actorId: number, reason?: string): Promise<{ ok: true } | { ok: false; errors: Errors }> {
  const loaded = await loadInput(id);
  if (!loaded) return { ok: false, errors: { _form: `${NAME} tidak ditemukan.` } };
  const { a, header, lines } = loaded;
  const t = MAKLOON_DOC.receipt.transitions[action];
  if (!t || !t.from.includes(a.status)) return { ok: false, errors: { _form: "Status dokumen sudah berubah. Muat ulang." } };
  const why = t.reason ? text(reason) : null;
  if (t.reason && !why) return { ok: false, errors: { reason: "Alasan wajib diisi." } };

  if (action === "cancel") {
    return refusable(async () => {
      await prisma.$transaction(async (tx) => {
        const done = await tx.mklReceipt.updateMany({ where: { id, status: "Draft" }, data: { status: "Cancelled", status_reason: why, updated_by: actorId } });
        if (done.count !== 1) throw new Refused({ _form: "Status dokumen sudah berubah. Muat ulang." });
        await audit(tx, TABLE, id, "UPDATE", "cancel", actorId);
      });
      return { ok: true as const };
    });
  }

  const period = await checkTransactionDate(header.receipt_date);
  if (!period.ok) return { ok: false, errors: { _form: period.message } };
  return refusable(async () => {
    await prisma.$transaction(async (tx) => {
      await holdPostingPeriod(tx, header.receipt_date);
      const shut = await makloonClosedRefusal(header.receipt_date, tx);
      if (shut) throw new Refused({ _form: shut });
      const r = await check(tx, header, lines);
      if (!r.ok) throw new Refused({ _form: firstError(r.errors) });
      const done = await tx.mklReceipt.updateMany({ where: { id, status: "Draft" }, data: { status: "Received", received_at: new Date(), received_by: actorId, updated_by: actorId } });
      if (done.count !== 1) throw new Refused({ _form: "Status dokumen sudah berubah. Muat ulang." });
      await audit(tx, TABLE, id, "UPDATE", "step", actorId);
      const source = { docTypeId: await docTypeId(tx, TABLE, NAME), docId: id, no: a.receipt_no };
      for (const l of r.c.lines) {
        const lotNo = l.tracking_no ?? `${a.receipt_no}-${l.line_no}`;
        await assertNewTrackingNo(tx, lotNo);
        // Value 0: a Barang Jadi Makloon's value is formed only by the close (M18).
        const { trackingId } = await receiveStock(tx, {
          itemId: l.item_id,
          warehouseId: r.c.data.warehouse_id,
          locationId: l.location_id,
          lotNo,
          expiry: l.expiry_date,
          baseQty: l.base_qty,
          value: 0,
          statusId: l.stock_status_id,
          date: r.c.data.receipt_date,
          source,
          actorId,
        });
        await tx.mklReceiptLine.updateMany({ where: { receipt_id: id, line_no: l.line_no }, data: { tracking_id: trackingId } });
      }
    });
    return { ok: true as const };
  });
}

// ------------------------------------------------------------------- reads

export type MakloonReceiptListRow = { id: number; no: string; date: string; status: MakloonDocStatus; warehouseLabel: string; warehouseName: string; groups: string[]; search: string; lines: number };

export async function listMakloonReceipts(warehouses: number[] | null = null): Promise<MakloonReceiptListRow[]> {
  const rows = await prisma.mklReceipt.findMany({
    where: warehouses ? { warehouse_id: { in: warehouses } } : undefined,
    orderBy: [{ receipt_date: "desc" }, { id: "desc" }],
    include: { warehouse: true, lines: { select: { tracking_no: true, item: { select: { item_label: true, item_name: true } }, hpp_group: { select: { hpp_group_label: true } } } } },
  });
  return rows.map((r) => ({
    id: r.id,
    no: r.receipt_no,
    date: isoDay(r.receipt_date),
    status: r.status,
    warehouseLabel: r.warehouse.warehouse_label,
    warehouseName: r.warehouse.warehouse_name,
    groups: [...new Set(r.lines.map((l) => l.hpp_group.hpp_group_label))],
    search: r.lines.map((l) => `${l.item.item_label} ${l.item.item_name} ${l.tracking_no ?? ""}`).join(" "),
    lines: r.lines.length,
  }));
}

export type MakloonReceiptView = {
  id: number;
  no: string;
  status: MakloonDocStatus;
  header: MakloonReceiptHeaderInput;
  warehouse: { id: number; label: string; name: string };
  lines: (MakloonReceiptLineInput & { received_no: string | null })[];
  reason: string | null;
};

export async function getMakloonReceipt(id: number): Promise<MakloonReceiptView | null> {
  const loaded = await loadInput(id);
  if (!loaded) return null;
  const { a, header, lines } = loaded;
  return { id: a.id, no: a.receipt_no, status: a.status, header, warehouse: { id: a.warehouse_id, label: a.warehouse.warehouse_label, name: a.warehouse.warehouse_name }, lines, reason: a.status_reason };
}

export async function makloonReceiptWarehouse(id: number): Promise<number | null> {
  return (await prisma.mklReceipt.findUnique({ where: { id }, select: { warehouse_id: true } }))?.warehouse_id ?? null;
}

export async function makloonReceiptNumbersByIds(ids: number[]): Promise<Map<number, string>> {
  const rows = await prisma.mklReceipt.findMany({ where: { id: { in: ids } }, select: { id: true, receipt_no: true } });
  return new Map(rows.map((r) => [r.id, r.receipt_no]));
}
