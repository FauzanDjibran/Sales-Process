import "server-only";

import { prisma } from "@/lib/prisma";
import type { Prisma } from "@/generated/prisma/client";
import { nextDocumentNumber, taxSeriesPrefix } from "./document-number";
import { formatQty } from "@/lib/format";
import { lockPurchaseOrder, purchaseOrderNumbersByIds, receiptNoteSources } from "./purchase-order";
import type { PurchaseOrderStatus } from "./purchase-order-workflow";
import { returnableOrderIds, returnableReceiptLines, type ReturnableReceiptLine } from "./receipt-note";
import {
  PURCHASE_RETURN_HOLDS_QTY,
  PURCHASE_RETURN_REASONS,
  PURCHASE_RETURN_TRANSITIONS,
  purchaseReturnIsEditable,
  purchaseReturnTransitionAllowed,
  type PurchaseReturnAction,
  type PurchaseReturnStatus,
} from "./purchase-return-workflow";

/**
 * The Purchase Return module (Claude-ERP.md P383, `Purchase-Return-Plan.md` §4):
 * its tables are `pur_return` and `pur_return_line`, and nothing else names them.
 *
 * A Purchase Return is goods of one Purchase Order the company sends back to its
 * supplier. Its header names the Purchase Order; each line takes a quantity of
 * one **stock** line of that order's **posted** Receipt Notes, in the order
 * line's unit (P320) with its base quantity worked out beside it. It posts
 * nothing: the Delivery Note `purchase_return` sends the goods out and a Credit
 * Note Pembelian reverses what was billed.
 *
 * The Receipt Notes are read through `returnableReceiptLines` in their own
 * module, and the Purchase Order is locked through `lockPurchaseOrder`. The
 * returns on a Receipt Note line never add up to more than what came in on it:
 * checked at save and at Ajukan with the Purchase Order's row locked.
 */

type Db = Prisma.TransactionClient | typeof prisma;

// ------------------------------------------------------------------ input

export type PurchaseReturnHeaderInput = {
  purchase_order_id: number | null;
  return_date: string;
  reason: string;
  reason_note: string;
  supplier_return_no: string;
  note: string;
};

export type PurchaseReturnLineInput = {
  receipt_note_line_id: number | null;
  qty: number | string;
  note: string;
};

export type PurchaseReturnResult =
  | { ok: true; id: number; returnNo: string }
  | { ok: false; errors: Record<string, string> };

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const asDate = (d: string) => new Date(`${d}T00:00:00Z`);
const isoDay = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : "");
const lineKey = (i: number, field: string) => `lines.${i}.${field}`;

/** Quantities are `Decimal(18, 6)`, compared in millionths. */
const QTY_SCALE = 1_000_000;
const units = (n: number) => Math.round(n * QTY_SCALE);
const fromUnits = (u: number) => u / QTY_SCALE;
/** What a person may type is accurate to four decimals (P359). */
const typedOk = (n: number) => Math.abs(n * 10_000 - Math.round(n * 10_000)) < 1e-6;
const qtyText = formatQty;

/** Purchase Order goods may go back on: approved ones, still running or closed. */
const RETURNABLE_ORDER: PurchaseOrderStatus[] = ["Open", "Closed"];

// ------------------------------------------------------------- quantities

type Held = { qty: number; base: number };

/**
 * What the Purchase Returns already hold of each Receipt Note line — every return
 * but a cancelled or rejected one, and but `exceptId`, the one being saved. A
 * closed return holds only what was sent out of it.
 */
async function heldByLines(db: Db, lineIds: number[], exceptId: number | null): Promise<Map<number, Held>> {
  if (!lineIds.length) return new Map();
  const except = exceptId ? { id: { not: exceptId } } : {};
  const [running, closed] = await Promise.all([
    db.purReturnLine.groupBy({
      by: ["receipt_note_line_id"],
      where: {
        receipt_note_line_id: { in: lineIds },
        purchase_return: { status: { in: PURCHASE_RETURN_HOLDS_QTY.filter((st) => st !== "Closed") }, ...except },
      },
      _sum: { qty: true, base_qty: true },
    }),
    db.purReturnLine.groupBy({
      by: ["receipt_note_line_id"],
      where: { receipt_note_line_id: { in: lineIds }, purchase_return: { status: "Closed", ...except } },
      _sum: { shipped_qty: true, shipped_base_qty: true },
    }),
  ]);
  const out = new Map<number, Held>();
  const add = (id: number, qty: number, base: number) => {
    const h = out.get(id) ?? { qty: 0, base: 0 };
    out.set(id, { qty: h.qty + qty, base: h.base + base });
  };
  for (const r of running) add(r.receipt_note_line_id, r._sum?.qty?.toNumber() ?? 0, r._sum?.base_qty?.toNumber() ?? 0);
  for (const r of closed) add(r.receipt_note_line_id, r._sum?.shipped_qty?.toNumber() ?? 0, r._sum?.shipped_base_qty?.toNumber() ?? 0);
  return out;
}

// ---------------------------------------------------------------- options

export type ReturnSourceLine = ReturnableReceiptLine & {
  /** What other Purchase Returns hold of this Receipt Note line, in the line's unit and in base units. */
  held: number;
  heldBase: number;
};

export type ReturnSource = {
  id: number;
  orderNo: string;
  orderDate: string;
  status: PurchaseOrderStatus;
  supplierId: number;
  supplierLabel: string;
  supplierName: string;
  supplierActive: boolean;
  isTaxable: boolean;
  /** Stock lines of the order's posted Receipt Notes — loaded only for the order chosen. */
  lines: ReturnSourceLine[];
};

/**
 * One Purchase Order with its posted stock receipt lines and what is left of
 * each to return. `exceptId` is the return being edited or shown, whose own
 * lines never count against the room.
 */
async function sourceOf(db: Db, orderId: number, exceptId: number | null): Promise<(ReturnSource & { itemType: string }) | undefined> {
  const [po] = await receiptNoteSources({ ids: [orderId] }, db);
  if (!po) return undefined;
  const noteLines = await returnableReceiptLines({ orderIds: [orderId] }, db);
  const held = await heldByLines(db, noteLines.map((l) => l.id), exceptId);
  return {
    id: po.id,
    orderNo: po.orderNo,
    orderDate: po.orderDate,
    status: po.status,
    itemType: po.itemType,
    supplierId: po.supplierId,
    supplierLabel: po.supplierLabel,
    supplierName: po.supplierName,
    supplierActive: po.supplierActive,
    isTaxable: po.isTaxable,
    lines: noteLines.map((l) => ({ ...l, held: held.get(l.id)?.qty ?? 0, heldBase: held.get(l.id)?.base ?? 0 })),
  };
}

export type ReturnOrderOption = { id: number; orderNo: string; supplierName: string };

export type PurchaseReturnOptions = {
  /** Purchase Orders with a posted stock receipt — the picker's list, headers only. */
  orders: ReturnOrderOption[];
  /** The order chosen, in full. */
  source: ReturnSource | null;
};

/**
 * What the form offers. A new return lists the orders it may start from and
 * loads only the one chosen (`?po=`), so the page never reads every receipt
 * ever posted; a saved return's order is locked and only that one is read.
 */
export async function purchaseReturnOptions(orderId: number | null, currentId: number | null = null): Promise<PurchaseReturnOptions> {
  const source = orderId ? ((await sourceOf(prisma, orderId, currentId)) ?? null) : null;
  if (currentId) return { orders: [], source };
  const ids = await returnableOrderIds();
  const pos = ids.length ? await receiptNoteSources({ ids }) : [];
  return {
    orders: pos
      .filter((p) => RETURNABLE_ORDER.includes(p.status) && p.itemType === "Barang")
      .map((p) => ({ id: p.id, orderNo: p.orderNo, supplierName: p.supplierName })),
    source,
  };
}

// ------------------------------------------------------------- validation

type CheckedLine = {
  line_no: number;
  receipt_note_id: number;
  receipt_note_line_id: number;
  purchase_order_line_id: number;
  item_id: number;
  uom_id: number;
  qty: number;
  base_qty: number;
  note: string | null;
};

type Checked = {
  data: {
    purchase_order_id: number;
    supplier_id: number;
    return_date: Date;
    reason: string;
    reason_note: string | null;
    supplier_return_no: string | null;
    note: string | null;
  };
  /** The Purchase Order's Kena PPN: the number series (P109). */
  taxable: boolean;
  lines: CheckedLine[];
};

/**
 * Every rule a Purchase Return must satisfy to be saved — and, run again inside
 * the transaction with the Purchase Order locked, to be submitted.
 */
export async function checkPurchaseReturn(
  db: Db,
  header: PurchaseReturnHeaderInput,
  lines: PurchaseReturnLineInput[],
  selfId: number | null
): Promise<{ ok: true; c: Checked } | { ok: false; errors: Record<string, string> }> {
  const errors: Record<string, string> = {};

  const poId = Number(header.purchase_order_id) || null;
  const source = poId ? await sourceOf(db, poId, selfId) : undefined;
  if (!poId) errors.purchase_order_id = "Pilih Purchase Order.";
  else if (!source) errors.purchase_order_id = "Purchase Order tidak ditemukan.";
  else if (source.itemType !== "Barang") errors.purchase_order_id = "Hanya Purchase Order Barang yang dapat diretur.";
  else if (!RETURNABLE_ORDER.includes(source.status)) errors.purchase_order_id = "Purchase Order harus berstatus Open atau Ditutup.";
  else if (!source.supplierActive) errors.purchase_order_id = "Supplier pada Purchase Order ini sudah nonaktif.";
  else if (!source.lines.length) errors.purchase_order_id = "Purchase Order ini belum punya barang stok yang diterima dan diposting.";

  const returnDate = String(header.return_date ?? "").trim();
  if (!DAY.test(returnDate)) errors.return_date = "Tanggal retur wajib diisi.";
  else if (source && returnDate < source.orderDate) errors.return_date = "Tidak boleh sebelum tanggal Purchase Order.";

  const reason = String(header.reason ?? "").trim();
  const reasonNote = String(header.reason_note ?? "").trim();
  if (!PURCHASE_RETURN_REASONS.some((r) => r.key === reason)) errors.reason = "Pilih alasan retur.";
  else if (reason === "other" && !reasonNote) errors.reason_note = "Jelaskan alasannya.";

  const raw = Array.isArray(lines) ? lines : [];
  const out: CheckedLine[] = [];
  if (!raw.length) errors._lines = "Tambahkan minimal satu barang.";
  const byId = new Map((source?.lines ?? []).map((l) => [l.id, l]));
  const seen = new Set<number>();
  for (const [i, l] of raw.entries()) {
    const lineId = Number(l.receipt_note_line_id) || null;
    const rn = lineId ? byId.get(lineId) : undefined;
    if (!lineId) {
      errors[lineKey(i, "receipt_note_line_id")] = "Pilih barang.";
      continue;
    }
    if (!rn) {
      if (source) errors[lineKey(i, "receipt_note_line_id")] = "Barang bukan bagian Receipt Note posted dari Purchase Order ini.";
      continue;
    }
    if (seen.has(lineId)) {
      errors[lineKey(i, "receipt_note_line_id")] = `${rn.itemLabel} dari ${rn.rnNo} dipilih lebih dari sekali.`;
      continue;
    }
    seen.add(lineId);
    if (DAY.test(returnDate) && returnDate < rn.rnDate) {
      errors[lineKey(i, "receipt_note_line_id")] = `Tanggal retur sebelum ${rn.rnNo} diterima.`;
      continue;
    }
    const qty = Number(String(l.qty ?? "").replace(",", "."));
    const leftUnits = units(rn.qty) - units(rn.held);
    const leftBaseUnits = units(rn.baseQty) - units(rn.heldBase);
    const left = fromUnits(leftUnits);
    if (!Number.isFinite(qty) || !(qty > 0)) {
      errors[lineKey(i, "qty")] = "Isi jumlah lebih dari 0.";
      continue;
    }
    const takesRest = units(qty) === leftUnits;
    // What is typed has four decimals; only the rest of a line may carry the six a weighed line has.
    if (!takesRest && !typedOk(qty)) errors[lineKey(i, "qty")] = "Paling banyak 4 angka desimal.";
    else if (units(qty) > leftUnits) errors[lineKey(i, "qty")] = `Melebihi sisa ${rn.rnNo} (${qtyText(left)} ${rn.uomLabel}).`;
    else {
      // The base quantity follows the receipt's own ratio; the line's rest takes the rest of both.
      const base = takesRest ? leftBaseUnits : Math.round((units(qty) * units(rn.baseQty)) / units(rn.qty));
      if (base <= 0 || base > leftBaseUnits) {
        errors[lineKey(i, "qty")] = `Melebihi sisa ${rn.rnNo} (${qtyText(left)} ${rn.uomLabel}).`;
        continue;
      }
      out.push({
        line_no: out.length + 1,
        receipt_note_id: rn.receiptNoteId,
        receipt_note_line_id: lineId,
        purchase_order_line_id: rn.purchaseOrderLineId,
        item_id: rn.itemId,
        uom_id: rn.uomId,
        qty: fromUnits(units(qty)),
        base_qty: fromUnits(base),
        note: String(l.note ?? "").trim() || null,
      });
    }
  }
  if (!errors._lines && Object.keys(errors).some((k) => k.startsWith("lines."))) {
    errors._lines = "Ada baris yang perlu diperbaiki.";
  }

  if (Object.keys(errors).length || !source) return { ok: false, errors };
  return {
    ok: true,
    c: {
      data: {
        purchase_order_id: source.id,
        supplier_id: source.supplierId,
        return_date: asDate(returnDate),
        reason,
        reason_note: reasonNote || null,
        supplier_return_no: String(header.supplier_return_no ?? "").trim() || null,
        note: String(header.note ?? "").trim() || null,
      },
      taxable: source.isTaxable,
      lines: out,
    },
  };
}

// ------------------------------------------------------------------ writes

async function nextReturnNo(db: Db, date: Date, isTaxable: boolean): Promise<string> {
  return nextDocumentNumber(taxSeriesPrefix("RTB", isTaxable), date, async (series) => {
    const row = await db.purReturn.findFirst({
      where: { return_no: { startsWith: series } },
      orderBy: { id: "desc" },
      select: { return_no: true },
    });
    return row?.return_no ?? null;
  });
}

async function audit(db: Db, id: number, action: "TAMBAH" | "UPDATE", event: string, by: number) {
  await db.auditLog.create({ data: { entity_key: "pur_return", row_id: id, action, event, by } });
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
    throw e;
  }
}

export async function createPurchaseReturn(
  header: PurchaseReturnHeaderInput,
  lines: PurchaseReturnLineInput[],
  actorId: number
): Promise<PurchaseReturnResult> {
  return refusable(async () => {
    const made = await prisma.$transaction(async (tx) => {
      const poId = Number(header.purchase_order_id) || null;
      if (poId) await lockPurchaseOrder(tx, poId);
      const r = await checkPurchaseReturn(tx, header, lines, null);
      if (!r.ok) throw new Refused(r.errors);
      const row = await tx.purReturn.create({
        data: {
          ...r.c.data,
          return_no: await nextReturnNo(tx, r.c.data.return_date, r.c.taxable),
          created_by: actorId,
          lines: { create: r.c.lines },
        },
      });
      await audit(tx, row.id, "TAMBAH", "create", actorId);
      return row;
    });
    return { ok: true as const, id: made.id, returnNo: made.return_no };
  });
}

export async function updatePurchaseReturn(
  id: number,
  header: PurchaseReturnHeaderInput,
  lines: PurchaseReturnLineInput[],
  actorId: number
): Promise<PurchaseReturnResult> {
  const current = await prisma.purReturn.findUnique({
    where: { id },
    select: { status: true, return_no: true, purchase_order_id: true },
  });
  if (!current) return { ok: false, errors: { _form: "Purchase Return tidak ditemukan." } };
  if (!purchaseReturnIsEditable(current.status as PurchaseReturnStatus)) {
    return { ok: false, errors: { _form: "Purchase Return yang sudah diajukan tidak dapat diubah." } };
  }
  if (Number(header.purchase_order_id) !== current.purchase_order_id) {
    return {
      ok: false,
      errors: { purchase_order_id: "Purchase Order tidak dapat diganti. Buat Purchase Return baru untuk Purchase Order lain." },
    };
  }

  return refusable(async () => {
    await prisma.$transaction(async (tx) => {
      await lockPurchaseOrder(tx, current.purchase_order_id);
      const r = await checkPurchaseReturn(tx, header, lines, id);
      if (!r.ok) throw new Refused(r.errors);
      const done = await tx.purReturn.updateMany({
        where: { id, status: "Draft" },
        data: { ...r.c.data, updated_by: actorId },
      });
      if (done.count !== 1) throw new Refused({ _form: "Purchase Return berubah saat diproses. Muat ulang halaman." });
      // A Draft's lines are rewritten whole: nothing names a Purchase Return line yet.
      await tx.purReturnLine.deleteMany({ where: { return_id: id } });
      await tx.purReturnLine.createMany({ data: r.c.lines.map((l) => ({ ...l, return_id: id })) });
      await audit(tx, id, "UPDATE", "update", actorId);
    });
    return { ok: true as const, id, returnNo: current.return_no };
  });
}

function asInput(o: Prisma.PurReturnGetPayload<{ include: { lines: true } }>): {
  header: PurchaseReturnHeaderInput;
  lines: PurchaseReturnLineInput[];
} {
  return {
    header: {
      purchase_order_id: o.purchase_order_id,
      return_date: isoDay(o.return_date),
      reason: o.reason,
      reason_note: o.reason_note ?? "",
      supplier_return_no: o.supplier_return_no ?? "",
      note: o.note ?? "",
    },
    lines: [...o.lines]
      .sort((a, b) => a.line_no - b.line_no)
      .map((l) => ({ receipt_note_line_id: l.receipt_note_line_id, qty: l.qty.toNumber(), note: l.note ?? "" })),
  };
}

// --------------------------------------------------------------- lifecycle

export type PurchaseReturnTransitionResult = { ok: true } | { ok: false; errors: Record<string, string> };

/**
 * Runs one lifecycle step (P383). **Ajukan** checks the stored return again
 * with the Purchase Order locked, because another return may have taken some
 * of the same Receipt Note line since this Draft was saved. Batalkan, Tolak
 * and Tutup ask for a reason, stored in `status_reason`. Every step is
 * conditional on the status just read, so two people acting at once cannot
 * both succeed.
 */
export async function transitionPurchaseReturn(
  id: number,
  action: PurchaseReturnAction,
  actorId: number,
  reason?: string,
  /**
   * Run inside the step's transaction, with the Purchase Order locked, before
   * the return moves; a message refuses the step. Tutup will be handed the
   * Delivery Note module's check by the caller (step 2).
   */
  guard?: (tx: Prisma.TransactionClient, id: number) => Promise<string | null>
): Promise<PurchaseReturnTransitionResult> {
  const ret = await prisma.purReturn.findUnique({ where: { id }, include: { lines: true } });
  if (!ret) return { ok: false, errors: { _form: "Purchase Return tidak ditemukan." } };
  const t = PURCHASE_RETURN_TRANSITIONS[action];
  if (!purchaseReturnTransitionAllowed(action, ret.status as PurchaseReturnStatus)) {
    return { ok: false, errors: { _form: `Purchase Return berstatus ini tidak dapat di-${t.label.toLowerCase()}.` } };
  }
  const from = ret.status;

  let why: string | null = null;
  if (t.reason) {
    why = String(reason ?? "").trim();
    if (!why) return { ok: false, errors: { reason: "Alasan wajib diisi." } };
  }

  return refusable(async () => {
    await prisma.$transaction(async (tx) => {
      await lockPurchaseOrder(tx, ret.purchase_order_id);
      if (action === "submit") {
        const input = asInput(ret);
        const r = await checkPurchaseReturn(tx, input.header, input.lines, id);
        if (!r.ok) {
          const first = Object.entries(r.errors).find(([k]) => k !== "_lines")?.[1] ?? r.errors._lines;
          throw new Refused({ _form: `Belum bisa diajukan: ${first}` });
        }
      }
      if (guard) {
        const refused = await guard(tx, id);
        if (refused) throw new Refused({ _form: refused });
      }
      const done = await tx.purReturn.updateMany({
        where: { id, status: from },
        data: { status: t.to, ...(why ? { status_reason: why } : {}), updated_by: actorId },
      });
      if (done.count !== 1) throw new Refused({ _form: "Purchase Return berubah saat diproses. Muat ulang halaman." });
      await audit(tx, id, "UPDATE", action, actorId);
    });
    return { ok: true as const };
  });
}

// ------------------------------------------------------------------- reads

export type PurchaseReturnListRow = {
  id: number;
  returnNo: string;
  returnDate: string;
  status: PurchaseReturnStatus;
  purchaseOrderId: number;
  purchaseOrderNo: string;
  supplierLabel: string;
  supplierName: string;
  reason: string;
  lines: number;
};

export async function listPurchaseReturns(): Promise<PurchaseReturnListRow[]> {
  const rows = await prisma.purReturn.findMany({
    orderBy: [{ return_date: "desc" }, { id: "desc" }],
    include: { supplier: true, _count: { select: { lines: true } } },
  });
  const orderNos = await purchaseOrderNumbersByIds([...new Set(rows.map((r) => r.purchase_order_id))]);
  return rows.map((r) => ({
    id: r.id,
    returnNo: r.return_no,
    returnDate: isoDay(r.return_date),
    status: r.status as PurchaseReturnStatus,
    purchaseOrderId: r.purchase_order_id,
    purchaseOrderNo: orderNos.get(r.purchase_order_id) ?? "",
    supplierLabel: r.supplier.partner_label,
    supplierName: r.supplier.partner_name,
    reason: r.reason,
    lines: r._count.lines,
  }));
}

export type PurchaseReturnView = {
  id: number;
  returnNo: string;
  status: PurchaseReturnStatus;
  header: PurchaseReturnHeaderInput;
  lines: (PurchaseReturnLineInput & { shipped: number })[];
  statusReason: string | null;
};

export async function getPurchaseReturn(id: number): Promise<PurchaseReturnView | null> {
  const o = await prisma.purReturn.findUnique({ where: { id }, include: { lines: true } });
  if (!o) return null;
  const input = asInput(o);
  const shipped = new Map(o.lines.map((l) => [l.receipt_note_line_id, l.shipped_qty.toNumber()]));
  return {
    id: o.id,
    returnNo: o.return_no,
    status: o.status as PurchaseReturnStatus,
    header: input.header,
    lines: input.lines.map((l) => ({ ...l, shipped: shipped.get(Number(l.receipt_note_line_id)) ?? 0 })),
    statusReason: o.status_reason,
  };
}

/** Purchase Return numbers by id, for the audit panel. */
export async function purchaseReturnNumbersByIds(ids: number[]): Promise<Map<number, string>> {
  const rows = await prisma.purReturn.findMany({ where: { id: { in: ids } }, select: { id: true, return_no: true } });
  return new Map(rows.map((r) => [r.id, r.return_no]));
}

// ------------------------------------------------ for the Delivery Note (P383)

/** An Open Purchase Return as the Delivery Note `purchase_return` reads it. */
export type ShippableReturn = {
  id: number;
  returnNo: string;
  returnDate: string;
  supplierReturnNo: string | null;
  status: PurchaseReturnStatus;
  orderId: number;
  orderNo: string;
  isTaxable: boolean;
  supplierId: number;
  supplierLabel: string;
  supplierName: string;
  lines: {
    id: number;
    receiptNoteLineId: number;
    itemId: number;
    itemLabel: string;
    itemName: string;
    baseUomLabel: string;
    baseQty: number;
    shippedBaseQty: number;
    /** What every return has already sent out of the same Receipt Note line (base units): the base of the cumulative value share. */
    sentOfReceiptLine: number;
  }[];
};

/**
 * What posted Delivery Notes `purchase_return` sent back of each Receipt Note
 * line, in its unit and in base units — the Invoice Pembelian bills the rest (P392).
 */
export async function returnedByReceiptLines(lineIds: number[], db: Db = prisma): Promise<Map<number, { qty: number; baseQty: number }>> {
  if (!lineIds.length) return new Map();
  const rows = await db.purReturnLine.groupBy({
    by: ["receipt_note_line_id"],
    where: { receipt_note_line_id: { in: lineIds }, shipped_base_qty: { gt: 0 } },
    _sum: { shipped_qty: true, shipped_base_qty: true },
  });
  return new Map(rows.map((r) => [r.receipt_note_line_id, { qty: r._sum?.shipped_qty?.toNumber() ?? 0, baseQty: r._sum?.shipped_base_qty?.toNumber() ?? 0 }]));
}

export async function shippableReturns(filter: { ids?: number[]; openOnly?: boolean }, db: Db = prisma): Promise<ShippableReturn[]> {
  const rows = await db.purReturn.findMany({
    where: { ...(filter.ids ? { id: { in: filter.ids } } : {}), ...(filter.openOnly ? { status: "Open" } : {}) },
    orderBy: [{ return_date: "asc" }, { id: "asc" }],
    include: { lines: { orderBy: { line_no: "asc" }, include: { item: { include: { base_uom: true } } } }, supplier: true },
  });
  if (!rows.length) return [];
  const pos = await receiptNoteSources({ ids: [...new Set(rows.map((r) => r.purchase_order_id))] }, db);
  const poBy = new Map(pos.map((p) => [p.id, p]));
  const sent = await db.purReturnLine.groupBy({
    by: ["receipt_note_line_id"],
    where: { receipt_note_line_id: { in: rows.flatMap((r) => r.lines.map((l) => l.receipt_note_line_id)) } },
    _sum: { shipped_base_qty: true },
  });
  const sentBy = new Map(sent.map((s) => [s.receipt_note_line_id, s._sum?.shipped_base_qty?.toNumber() ?? 0]));
  return rows.map((r) => ({
    id: r.id,
    returnNo: r.return_no,
    returnDate: isoDay(r.return_date),
    supplierReturnNo: r.supplier_return_no,
    status: r.status as PurchaseReturnStatus,
    orderId: r.purchase_order_id,
    orderNo: poBy.get(r.purchase_order_id)?.orderNo ?? "",
    isTaxable: poBy.get(r.purchase_order_id)?.isTaxable ?? false,
    supplierId: r.supplier_id,
    supplierLabel: r.supplier.partner_label,
    supplierName: r.supplier.partner_name,
    lines: r.lines.map((l) => ({
      id: l.id,
      receiptNoteLineId: l.receipt_note_line_id,
      itemId: l.item_id,
      itemLabel: l.item.item_label,
      itemName: l.item.item_name,
      baseUomLabel: l.item.base_uom.uom_label,
      baseQty: l.base_qty.toNumber(),
      shippedBaseQty: l.shipped_base_qty.toNumber(),
      sentOfReceiptLine: sentBy.get(l.receipt_note_line_id) ?? 0,
    })),
  }));
}

/** The lock every document on a return's order takes. */
export async function lockReturnOrder(tx: Prisma.TransactionClient, returnId: number): Promise<void> {
  const r = await tx.purReturn.findUniqueOrThrow({ where: { id: returnId }, select: { purchase_order_id: true } });
  await lockPurchaseOrder(tx, r.purchase_order_id);
}

/**
 * Records what a posted Delivery Note sent out of these return lines, inside its
 * posting transaction; a return whose every line is out closes itself
 * (*Ditutup — seluruhnya dikirim*). Returns the numbers it closed.
 */
export async function recordPurchaseReturnShipped(tx: Prisma.TransactionClient, sent: Map<number, number>, actorId: number): Promise<string[]> {
  const ids = new Set<number>();
  for (const [lineId, base] of sent) {
    const l = await tx.purReturnLine.findUniqueOrThrow({ where: { id: lineId }, select: { return_id: true, qty: true, base_qty: true } });
    // The line's own unit follows its base share; the base is the truth (P320).
    const share = l.base_qty.toNumber() > 0 ? (l.qty.toNumber() * base) / l.base_qty.toNumber() : base;
    await tx.purReturnLine.update({ where: { id: lineId }, data: { shipped_base_qty: { increment: base }, shipped_qty: { increment: share } } });
    ids.add(l.return_id);
  }
  const closed: string[] = [];
  for (const id of ids) {
    const r = await tx.purReturn.findUniqueOrThrow({ where: { id }, include: { lines: true } });
    // A line's rest below one ten-thousandth cannot be typed (P359), so it counts as sent.
    if (r.status !== "Open" || !r.lines.every((l) => l.shipped_base_qty.toNumber() >= l.base_qty.toNumber() - 0.0001)) continue;
    const done = await tx.purReturn.updateMany({ where: { id, status: "Open" }, data: { status: "Closed", status_reason: null, updated_by: actorId } });
    if (done.count === 1) {
      await audit(tx, id, "UPDATE", "fulfil", actorId);
      closed.push(r.return_no);
    }
  }
  return closed;
}
