import "server-only";

import { prisma } from "@/lib/prisma";
import type { Prisma } from "@/generated/prisma/client";
import { nextDocumentNumber } from "./document-number";
import { addressesOf } from "./sales-order";
import { CUSTOMER_CATEGORY } from "./entities";
import {
  REDELIVERY_TRANSITIONS,
  redeliveryIsEditable,
  redeliveryTransitionAllowed,
  type RedeliveryAction,
  type RedeliveryStatus,
} from "./sales-redelivery-workflow";

/**
 * The Pengajuan Pengiriman Kembali module (P402, SR27, SR28,
 * `Sales-Return-Plan.md` §14): its tables are `sal_return_redelivery` and
 * `sal_return_redelivery_line`, and nothing else names them.
 *
 * Goods sent to a customer again in place of returned ones, under an agreement
 * that the returned goods are reworked and sent back rather than refunded. It
 * has a life of its own: it names no Sales Return or Receipt Note — the return
 * is only mentioned, as text — and carries no price or tax. Approved like a
 * Sales Return, it posts nothing; a Delivery Note `return_redelivery` ships it.
 */

type Db = Prisma.TransactionClient | typeof prisma;

export type RedeliveryHeaderInput = {
  customer_id: number | null;
  redelivery_date: string;
  ship_date: string;
  address_id: number | null;
  return_ref: string;
  note: string;
};

export type RedeliveryLineInput = { item_id: number | null; qty: number | string; note: string };

export type RedeliveryResult = { ok: true; id: number; redeliveryNo: string } | { ok: false; errors: Record<string, string> };

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const asDate = (d: string) => new Date(`${d}T00:00:00Z`);
const isoDay = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : "");
const lineKey = (i: number, field: string) => `lines.${i}.${field}`;
const text = (v: string | null | undefined) => String(v ?? "").trim() || null;
const units = (n: number) => Math.round(n * 10_000);
const fromUnits = (u: number) => u / 10_000;

// ---------------------------------------------------------------- options

export type RedeliveryCustomer = { id: number; label: string; name: string; addresses: { id: number; text: string }[] };
export type RedeliveryItem = { id: number; label: string; name: string; uomId: number; uomLabel: string };
export type RedeliveryOptions = { customers: RedeliveryCustomer[]; items: RedeliveryItem[] };

/**
 * Active customers with their addresses, and the Barang with Kelola Stok that
 * may be sold — what a Delivery Note can send.
 * shortcut: reads every active customer's addresses at once; load one customer's on demand if the list grows large.
 */
export async function redeliveryOptions(db: Db = prisma): Promise<RedeliveryOptions> {
  const [partners, items] = await Promise.all([
    db.mPartner.findMany({
      where: { status: "Active", category: { category_label: CUSTOMER_CATEGORY } },
      orderBy: { partner_label: "asc" },
      select: { id: true, partner_label: true, partner_name: true },
    }),
    db.mItem.findMany({
      where: { status: "Active", item_type: "Barang", track_stock: true, can_sell: true },
      orderBy: { item_label: "asc" },
      include: { base_uom: true },
    }),
  ]);
  const addresses = await addressesOf(db, partners.map((p) => p.id));
  return {
    customers: partners.map((p) => ({ id: p.id, label: p.partner_label, name: p.partner_name, addresses: addresses.get(p.id) ?? [] })),
    items: items.map((i) => ({ id: i.id, label: i.item_label, name: i.item_name, uomId: i.base_uom_id, uomLabel: i.base_uom.uom_label })),
  };
}

// ------------------------------------------------------------- validation

type CheckedLine = { line_no: number; item_id: number; uom_id: number; base_qty: number; note: string | null };
type Checked = {
  data: {
    customer_id: number;
    redelivery_date: Date;
    ship_date: Date;
    address_id: number;
    return_ref: string | null;
    note: string | null;
  };
  lines: CheckedLine[];
};

/** Every rule a Pengajuan must satisfy to be saved, and — run again — to be submitted. */
export async function checkRedelivery(
  db: Db,
  header: RedeliveryHeaderInput,
  lines: RedeliveryLineInput[]
): Promise<{ ok: true; c: Checked } | { ok: false; errors: Record<string, string> }> {
  const errors: Record<string, string> = {};
  const options = await redeliveryOptions(db);
  const customerId = Number(header.customer_id) || null;
  const customer = options.customers.find((c) => c.id === customerId);
  if (!customerId) errors.customer_id = "Pilih customer.";
  else if (!customer) errors.customer_id = "Customer tidak ditemukan atau sudah nonaktif.";

  const date = String(header.redelivery_date ?? "").trim();
  if (!DAY.test(date)) errors.redelivery_date = "Tanggal wajib diisi.";
  const ship = String(header.ship_date ?? "").trim();
  if (!DAY.test(ship)) errors.ship_date = "Tanggal Kirim wajib diisi.";
  else if (DAY.test(date) && ship < date) errors.ship_date = "Tidak boleh sebelum tanggal pengajuan.";

  const addressId = Number(header.address_id) || null;
  if (!addressId) errors.address_id = "Pilih alamat.";
  else if (customer && !customer.addresses.some((a) => a.id === addressId)) errors.address_id = "Alamat bukan milik customer ini.";

  const raw = Array.isArray(lines) ? lines : [];
  if (!raw.length) errors._lines = "Tambahkan minimal satu barang.";
  const items = new Map(options.items.map((i) => [i.id, i]));
  const seen = new Set<number>();
  const out: CheckedLine[] = [];
  for (const [i, l] of raw.entries()) {
    const item = items.get(Number(l.item_id) || 0);
    if (!item) {
      errors[lineKey(i, "item_id")] = l.item_id ? "Barang tidak dapat dikirim: harus Barang aktif, dapat dijual dan Kelola Stok." : "Pilih barang.";
      continue;
    }
    if (seen.has(item.id)) {
      errors[lineKey(i, "item_id")] = `${item.label} dipilih lebih dari sekali.`;
      continue;
    }
    seen.add(item.id);
    const qty = Number(String(l.qty ?? "").replace(",", "."));
    if (!Number.isFinite(qty) || !(qty > 0)) errors[lineKey(i, "qty")] = "Isi jumlah lebih dari 0.";
    else if (Math.abs(qty * 10_000 - units(qty)) > 1e-6) errors[lineKey(i, "qty")] = "Paling banyak 4 angka desimal.";
    else out.push({ line_no: out.length + 1, item_id: item.id, uom_id: item.uomId, base_qty: fromUnits(units(qty)), note: text(l.note) });
  }
  if (!errors._lines && Object.keys(errors).some((k) => k.startsWith("lines."))) errors._lines = "Ada baris yang perlu diperbaiki.";
  if (Object.keys(errors).length) return { ok: false, errors };
  return {
    ok: true,
    c: {
      data: {
        customer_id: customerId!,
        redelivery_date: asDate(date),
        ship_date: asDate(ship),
        address_id: addressId!,
        return_ref: text(header.return_ref),
        note: text(header.note),
      },
      lines: out,
    },
  };
}

// ------------------------------------------------------------------ writes

async function nextRedeliveryNo(db: Db, date: Date): Promise<string> {
  return nextDocumentNumber("PPK", date, async (series) => {
    const row = await db.salRedelivery.findFirst({ where: { redelivery_no: { startsWith: series } }, orderBy: { id: "desc" }, select: { redelivery_no: true } });
    return row?.redelivery_no ?? null;
  });
}

async function audit(db: Db, id: number, action: "TAMBAH" | "UPDATE", event: string, by: number) {
  await db.auditLog.create({ data: { entity_key: "sal_return_redelivery", row_id: id, action, event, by } });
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
    throw e;
  }
}

export async function createRedelivery(header: RedeliveryHeaderInput, lines: RedeliveryLineInput[], actorId: number): Promise<RedeliveryResult> {
  return refusable(async () => {
    const made = await prisma.$transaction(async (tx) => {
      const r = await checkRedelivery(tx, header, lines);
      if (!r.ok) throw new Refused(r.errors);
      const row = await tx.salRedelivery.create({
        data: { ...r.c.data, redelivery_no: await nextRedeliveryNo(tx, r.c.data.redelivery_date), created_by: actorId, lines: { create: r.c.lines } },
      });
      await audit(tx, row.id, "TAMBAH", "create", actorId);
      return row;
    });
    return { ok: true as const, id: made.id, redeliveryNo: made.redelivery_no };
  });
}

export async function updateRedelivery(id: number, header: RedeliveryHeaderInput, lines: RedeliveryLineInput[], actorId: number): Promise<RedeliveryResult> {
  const current = await prisma.salRedelivery.findUnique({ where: { id }, select: { status: true, redelivery_no: true } });
  if (!current) return { ok: false, errors: { _form: "Pengajuan tidak ditemukan." } };
  if (!redeliveryIsEditable(current.status as RedeliveryStatus)) return { ok: false, errors: { _form: "Pengajuan yang sudah diajukan tidak dapat diubah." } };
  return refusable(async () => {
    await prisma.$transaction(async (tx) => {
      const r = await checkRedelivery(tx, header, lines);
      if (!r.ok) throw new Refused(r.errors);
      const done = await tx.salRedelivery.updateMany({ where: { id, status: "Draft" }, data: { ...r.c.data, updated_by: actorId } });
      if (done.count !== 1) throw new Refused({ _form: "Pengajuan berubah saat diproses. Muat ulang halaman." });
      // A Draft's lines are rewritten whole: nothing names them until it is Open.
      await tx.salRedeliveryLine.deleteMany({ where: { redelivery_id: id } });
      await tx.salRedeliveryLine.createMany({ data: r.c.lines.map((l) => ({ ...l, redelivery_id: id })) });
      await audit(tx, id, "UPDATE", "update", actorId);
    });
    return { ok: true as const, id, redeliveryNo: current.redelivery_no };
  });
}

type Stored = Prisma.SalRedeliveryGetPayload<{ include: { lines: true } }>;

function asInput(o: Stored): { header: RedeliveryHeaderInput; lines: RedeliveryLineInput[] } {
  return {
    header: {
      customer_id: o.customer_id,
      redelivery_date: isoDay(o.redelivery_date),
      ship_date: isoDay(o.ship_date),
      address_id: o.address_id,
      return_ref: o.return_ref ?? "",
      note: o.note ?? "",
    },
    lines: [...o.lines].sort((a, b) => a.line_no - b.line_no).map((l) => ({ item_id: l.item_id, qty: l.base_qty.toNumber(), note: l.note ?? "" })),
  };
}

// --------------------------------------------------------------- lifecycle

export type RedeliveryTransitionResult = { ok: true } | { ok: false; errors: Record<string, string> };

/**
 * Runs one lifecycle step. **Ajukan** checks the stored Draft again (a customer
 * or item may have been deactivated since). Batalkan, Tolak and Tutup ask for a
 * reason. Every step is conditional on the status just read. `guard` runs inside
 * the transaction before the move; the caller hands Tutup the Delivery Note
 * module's check.
 */
export async function transitionRedelivery(
  id: number,
  action: RedeliveryAction,
  actorId: number,
  reason?: string,
  guard?: (tx: Prisma.TransactionClient, id: number) => Promise<string | null>
): Promise<RedeliveryTransitionResult> {
  const row = await prisma.salRedelivery.findUnique({ where: { id }, include: { lines: true } });
  if (!row) return { ok: false, errors: { _form: "Pengajuan tidak ditemukan." } };
  const t = REDELIVERY_TRANSITIONS[action];
  if (!redeliveryTransitionAllowed(action, row.status as RedeliveryStatus)) {
    return { ok: false, errors: { _form: `Pengajuan berstatus ini tidak dapat di-${t.label.toLowerCase()}.` } };
  }
  let why: string | null = null;
  if (t.reason) {
    why = String(reason ?? "").trim();
    if (!why) return { ok: false, errors: { reason: "Alasan wajib diisi." } };
  }
  return refusable(async () => {
    await prisma.$transaction(async (tx) => {
      if (action === "submit") {
        const input = asInput(row);
        const r = await checkRedelivery(tx, input.header, input.lines);
        if (!r.ok) {
          const first = Object.entries(r.errors).find(([k]) => k !== "_lines")?.[1] ?? r.errors._lines;
          throw new Refused({ _form: `Belum bisa diajukan: ${first}` });
        }
      }
      if (guard) {
        const refused = await guard(tx, id);
        if (refused) throw new Refused({ _form: refused });
      }
      const done = await tx.salRedelivery.updateMany({
        where: { id, status: row.status },
        data: { status: t.to, ...(why ? { status_reason: why } : {}), updated_by: actorId },
      });
      if (done.count !== 1) throw new Refused({ _form: "Pengajuan berubah saat diproses. Muat ulang halaman." });
      await audit(tx, id, "UPDATE", action, actorId);
    });
    return { ok: true as const };
  });
}

// ------------------------------------------------------------------- reads

export type RedeliveryListRow = {
  id: number;
  redeliveryNo: string;
  redeliveryDate: string;
  shipDate: string;
  status: RedeliveryStatus;
  customerLabel: string;
  customerName: string;
  returnRef: string | null;
  lines: number;
};

export async function listRedeliveries(): Promise<RedeliveryListRow[]> {
  const rows = await prisma.salRedelivery.findMany({
    orderBy: [{ redelivery_date: "desc" }, { id: "desc" }],
    include: { customer: true, _count: { select: { lines: true } } },
  });
  return rows.map((r) => ({
    id: r.id,
    redeliveryNo: r.redelivery_no,
    redeliveryDate: isoDay(r.redelivery_date),
    shipDate: isoDay(r.ship_date),
    status: r.status as RedeliveryStatus,
    customerLabel: r.customer.partner_label,
    customerName: r.customer.partner_name,
    returnRef: r.return_ref,
    lines: r._count.lines,
  }));
}

export type RedeliveryView = {
  id: number;
  redeliveryNo: string;
  status: RedeliveryStatus;
  header: RedeliveryHeaderInput;
  lines: (RedeliveryLineInput & { delivered: number })[];
  statusReason: string | null;
};

export async function getRedelivery(id: number): Promise<RedeliveryView | null> {
  const o = await prisma.salRedelivery.findUnique({ where: { id }, include: { lines: true } });
  if (!o) return null;
  const input = asInput(o);
  const delivered = new Map(o.lines.map((l) => [l.item_id, l.delivered_qty.toNumber()]));
  return {
    id: o.id,
    redeliveryNo: o.redelivery_no,
    status: o.status as RedeliveryStatus,
    header: input.header,
    lines: input.lines.map((l) => ({ ...l, delivered: delivered.get(Number(l.item_id)) ?? 0 })),
    statusReason: o.status_reason,
  };
}

/** Numbers by id, for the audit trail and links. */
export async function redeliveryNumbersByIds(ids: number[]): Promise<Map<number, string>> {
  const rows = await prisma.salRedelivery.findMany({ where: { id: { in: ids } }, select: { id: true, redelivery_no: true } });
  return new Map(rows.map((r) => [r.id, r.redelivery_no]));
}

// ------------------------------------------------- the Delivery Note (P402 step 14)

export type ShippableRedelivery = {
  id: number;
  redeliveryNo: string;
  redeliveryDate: string;
  shipDate: string;
  status: RedeliveryStatus;
  returnRef: string | null;
  customerId: number;
  customerLabel: string;
  customerName: string;
  addressId: number;
  addressText: string;
  lines: { id: number; itemId: number; itemLabel: string; itemName: string; baseUomLabel: string; baseQty: number; delivered: number }[];
};

/**
 * Pengajuan a Delivery Note `return_redelivery` may draw on: Open ones, or the
 * named ones whatever their status (a saved note reads its own source).
 * shortcut: `openOnly` reads every Open Pengajuan; page it if they pile up.
 */
export async function shippableRedeliveries(filter: { ids?: number[]; openOnly?: boolean }, db: Db = prisma): Promise<ShippableRedelivery[]> {
  const rows = await db.salRedelivery.findMany({
    where: { ...(filter.ids ? { id: { in: filter.ids } } : {}), ...(filter.openOnly ? { status: "Open" } : {}) },
    orderBy: [{ ship_date: "asc" }, { id: "asc" }],
    include: { customer: true, lines: { orderBy: { line_no: "asc" }, include: { item: true, uom: true } } },
  });
  const addresses = await addressesOf(db, [...new Set(rows.map((r) => r.customer_id))]);
  return rows.map((r) => ({
    id: r.id,
    redeliveryNo: r.redelivery_no,
    redeliveryDate: isoDay(r.redelivery_date),
    shipDate: isoDay(r.ship_date),
    status: r.status as RedeliveryStatus,
    returnRef: r.return_ref,
    customerId: r.customer_id,
    customerLabel: r.customer.partner_label,
    customerName: r.customer.partner_name,
    addressId: r.address_id,
    addressText: addresses.get(r.customer_id)?.find((a) => a.id === r.address_id)?.text ?? "",
    lines: r.lines.map((l) => ({
      id: l.id,
      itemId: l.item_id,
      itemLabel: l.item.item_label,
      itemName: l.item.item_name,
      baseUomLabel: l.uom.uom_label,
      baseQty: l.base_qty.toNumber(),
      delivered: l.delivered_qty.toNumber(),
    })),
  }));
}

/** The lock every Delivery Note on a Pengajuan takes, so two notes never send its rest twice. */
export async function lockRedelivery(tx: Prisma.TransactionClient, id: number): Promise<void> {
  await tx.$queryRaw`SELECT id FROM sal_return_redelivery WHERE id = ${id} FOR UPDATE`;
}

/**
 * What a posted Delivery Note sent of these lines, inside its posting. A
 * Pengajuan whose every line has left closes itself; returns the numbers closed.
 */
export async function recordRedeliveryDelivered(tx: Prisma.TransactionClient, sent: Map<number, number>, actorId: number): Promise<string[]> {
  const ids = new Set<number>();
  for (const [lineId, qty] of sent) {
    const l = await tx.salRedeliveryLine.update({ where: { id: lineId }, data: { delivered_qty: { increment: qty } }, select: { redelivery_id: true } });
    ids.add(l.redelivery_id);
  }
  const closed: string[] = [];
  for (const id of ids) {
    const r = await tx.salRedelivery.findUniqueOrThrow({ where: { id }, include: { lines: true } });
    if (r.status !== "Open" || !r.lines.every((l) => units(l.delivered_qty.toNumber()) >= units(l.base_qty.toNumber()))) continue;
    const done = await tx.salRedelivery.updateMany({ where: { id, status: "Open" }, data: { status: "Closed", status_reason: null, updated_by: actorId } });
    if (done.count === 1) {
      await audit(tx, id, "UPDATE", "fulfil", actorId);
      closed.push(r.redelivery_no);
    }
  }
  return closed;
}
