import "server-only";

import { prisma } from "@/lib/prisma";
import type { Prisma } from "@/generated/prisma/client";
import { formatQty } from "@/lib/format";
import { nextDocumentNumber } from "./document-number";
import { lockPurchaseOrder } from "./purchase-order";
import { deliveryNoteNumbersByIds, postedPurchaseReturnNotes, releaseHeldPurchaseReturn, type PostedPurchaseReturnNote } from "./delivery-note";
import { foldPosition, type ReturnPosition } from "./return-decision";
import {
  RETURN_DECISION_HOLDS,
  PURCHASE_RETURN_DECISION_TRANSITIONS,
  RETURN_OUTCOMES,
  RETURN_OUTCOME_TEXT,
  returnDecisionIsEditable,
  returnDecisionTransitionAllowed,
  type ReturnDecisionAction,
  type ReturnDecisionStatus,
  type ReturnOutcome,
} from "./return-decision-workflow";

/**
 * The Keputusan Retur Pembelian module (P423, `Purchase-Return-Decision-Plan.md`):
 * its tables are `pur_return_decision` and `pur_return_decision_line`, and
 * nothing else names them. The Keputusan Retur (`return-decision.ts`) with the
 * roles reversed.
 *
 * Goods sent back to a supplier after they were billed wait for what the
 * supplier settles: money back, other goods, or the same goods returned to us.
 * What a Delivery Note line sent is a balance, decided in as many documents as
 * wanted and never beyond it. It posts nothing: a Credit Note Pembelian and a
 * Receipt Note carry it out.
 */

type Db = Prisma.TransactionClient | typeof prisma;

export type PurchaseReturnDecisionHeaderInput = {
  delivery_note_id: number | null;
  decision_date: string;
  note: string;
};
export type PurchaseReturnDecisionLineInput = { delivery_note_line_id: number | null; outcome: ReturnOutcome | "" | null; qty: number | string };
export type PurchaseReturnDecisionResult = { ok: true; id: number; decisionNo: string } | { ok: false; errors: Record<string, string> };

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const asDate = (d: string) => new Date(`${d}T00:00:00Z`);
const isoDay = (d: Date) => d.toISOString().slice(0, 10);
const lineKey = (i: number, field: string) => `lines.${i}.${field}`;
const text = (v: string | null | undefined) => String(v ?? "").trim() || null;
const units = (n: number) => Math.round(n * 10_000);
const fromUnits = (u: number) => u / 10_000;

/** What decisions hold of each Delivery Note line; a Closed one only what was carried out (SR39). */
async function decidedByLines(db: Db, lineIds: number[], exceptId: number | null): Promise<Map<number, number>> {
  if (!lineIds.length) return new Map();
  const rows = await db.purReturnDecisionLine.findMany({
    where: { delivery_note_line_id: { in: lineIds }, decision: { status: { in: RETURN_DECISION_HOLDS }, ...(exceptId ? { id: { not: exceptId } } : {}) } },
    select: { delivery_note_line_id: true, base_qty: true, settled_qty: true, decision: { select: { status: true } } },
  });
  const held = new Map<number, number>();
  for (const r of rows) {
    const q = units((r.decision.status === "Closed" ? r.settled_qty : r.base_qty).toNumber());
    held.set(r.delivery_note_line_id, (held.get(r.delivery_note_line_id) ?? 0) + q);
  }
  return new Map([...held].map(([id, u]) => [id, fromUnits(u)]));
}

// ---------------------------------------------------------------- options

export type DecisionNoteLine = {
  id: number;
  itemId: number;
  itemLabel: string;
  itemName: string;
  uomLabel: string;
  sent: number;
  /** What other live decisions hold of it. */
  held: number;
};
export type DecisionNote = Omit<PostedPurchaseReturnNote, "lines"> & { lines: DecisionNoteLine[] };

/** Posted purchase return Delivery Notes with goods billed before they left, and what is taken of each line. */
async function decisionNotes(db: Db, filter: { ids?: number[] }, exceptId: number | null): Promise<DecisionNote[]> {
  const notes = (await postedPurchaseReturnNotes(filter, db)).map((n) => ({ ...n, lines: n.lines.filter((l) => l.invoiced) })).filter((n) => n.lines.length);
  const decided = await decidedByLines(db, notes.flatMap((n) => n.lines.map((l) => l.id)), exceptId);
  return notes.map((n) => ({
    ...n,
    lines: n.lines.map((l) => ({ id: l.id, itemId: l.itemId, itemLabel: l.itemLabel, itemName: l.itemName, uomLabel: l.uomLabel, sent: l.baseQty, held: decided.get(l.id) ?? 0 })),
  }));
}

/** Delivery Notes with something left to decide, or the one a stored decision names. */
export async function purchaseReturnDecisionOptions(current: { id: number; deliveryNoteId: number } | null = null): Promise<{ notes: DecisionNote[] }> {
  if (current) return { notes: await decisionNotes(prisma, { ids: [current.deliveryNoteId] }, current.id) };
  const all = await decisionNotes(prisma, {}, null);
  return { notes: all.filter((n) => n.lines.some((l) => units(l.sent) > units(l.held))) };
}

// ------------------------------------------------------------- validation

type Checked = {
  data: { delivery_note_id: number; purchase_order_id: number; supplier_id: number; decision_date: Date; note: string | null };
  lines: { line_no: number; delivery_note_line_id: number; outcome: ReturnOutcome; item_id: number; base_qty: number }[];
};

/** Every rule a decision must satisfy to be saved, and — run again under the lock — to be submitted. */
export async function checkPurchaseReturnDecision(
  db: Db,
  header: PurchaseReturnDecisionHeaderInput,
  lines: PurchaseReturnDecisionLineInput[],
  selfId: number | null
): Promise<{ ok: true; c: Checked } | { ok: false; errors: Record<string, string> }> {
  const errors: Record<string, string> = {};
  const dnId = Number(header.delivery_note_id) || null;
  const note = dnId ? (await decisionNotes(db, { ids: [dnId] }, selfId))[0] : undefined;
  if (!dnId) errors.delivery_note_id = "Pilih Delivery Note retur.";
  else if (!note) errors.delivery_note_id = "Delivery Note ini tidak punya barang retur yang sudah ditagih.";

  const date = String(header.decision_date ?? "").trim();
  if (!DAY.test(date)) errors.decision_date = "Tanggal wajib diisi.";
  else if (note && date < note.dnDate) errors.decision_date = "Tidak boleh sebelum barang dikirim.";

  const raw = Array.isArray(lines) ? lines : [];
  if (!raw.length) errors._lines = "Tambahkan minimal satu barang.";
  const byId = new Map((note?.lines ?? []).map((l) => [l.id, l]));
  const taken = new Map<number, number>();
  const seen = new Set<string>();
  const out: Checked["lines"] = [];
  for (const [i, l] of raw.entries()) {
    const src = byId.get(Number(l.delivery_note_line_id) || 0);
    if (!src) {
      errors[lineKey(i, "delivery_note_line_id")] = "Barang ini bukan barang retur yang sudah ditagih dari Delivery Note itu.";
      continue;
    }
    const outcome = RETURN_OUTCOMES.find((o) => o === l.outcome);
    if (!outcome) errors[lineKey(i, "outcome")] = "Pilih hasil.";
    else if (seen.has(`${src.id}:${outcome}`)) errors[lineKey(i, "outcome")] = `${RETURN_OUTCOME_TEXT[outcome]} untuk ${src.itemLabel} sudah ada di baris lain.`;
    else seen.add(`${src.id}:${outcome}`);

    const qty = Number(String(l.qty ?? "").replace(",", "."));
    if (!Number.isFinite(qty) || !(units(qty) > 0)) {
      errors[lineKey(i, "qty")] = "Isi jumlah lebih dari 0.";
      continue;
    }
    if (Math.abs(qty * 10_000 - units(qty)) > 1e-6) {
      errors[lineKey(i, "qty")] = "Paling banyak 4 angka desimal.";
      continue;
    }
    const rest = units(src.sent) - units(src.held);
    const sum = (taken.get(src.id) ?? 0) + units(qty);
    taken.set(src.id, sum);
    if (sum > rest) errors[lineKey(i, "qty")] = `Melebihi sisa: ${formatQty(fromUnits(Math.max(0, rest)))} ${src.uomLabel} menunggu keputusan.`;
    else if (outcome) out.push({ line_no: i + 1, delivery_note_line_id: src.id, outcome, item_id: src.itemId, base_qty: fromUnits(units(qty)) });
  }

  if (!errors._lines && Object.keys(errors).some((k) => k.startsWith("lines."))) errors._lines = "Ada baris yang perlu diperbaiki.";
  if (Object.keys(errors).length || !note) return { ok: false, errors };
  return {
    ok: true,
    c: {
      data: {
        delivery_note_id: note.id,
        purchase_order_id: note.purchaseOrderId,
        supplier_id: note.supplierId,
        decision_date: asDate(date),
        note: text(header.note),
      },
      lines: out,
    },
  };
}

// ------------------------------------------------------------------ writes

async function nextDecisionNo(db: Db, date: Date): Promise<string> {
  return nextDocumentNumber("KRB", date, async (series) => {
    const row = await db.purReturnDecision.findFirst({ where: { decision_no: { startsWith: series } }, orderBy: { id: "desc" }, select: { decision_no: true } });
    return row?.decision_no ?? null;
  });
}

async function audit(db: Db, id: number, action: "TAMBAH" | "UPDATE", event: string, by: number) {
  await db.auditLog.create({ data: { entity_key: "pur_return_decision", row_id: id, action, event, by } });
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

/** The Purchase Order's lock, which every document on these goods takes, so two decisions never take one balance. */
async function lockNote(tx: Prisma.TransactionClient, deliveryNoteId: number) {
  const n = (await postedPurchaseReturnNotes({ ids: [deliveryNoteId] }, tx))[0];
  if (n?.purchaseOrderId) await lockPurchaseOrder(tx, n.purchaseOrderId);
}

export async function createPurchaseReturnDecision(header: PurchaseReturnDecisionHeaderInput, lines: PurchaseReturnDecisionLineInput[], actorId: number): Promise<PurchaseReturnDecisionResult> {
  return refusable(async () => {
    const made = await prisma.$transaction(async (tx) => {
      await lockNote(tx, Number(header.delivery_note_id) || 0);
      const r = await checkPurchaseReturnDecision(tx, header, lines, null);
      if (!r.ok) throw new Refused(r.errors);
      const row = await tx.purReturnDecision.create({
        data: { ...r.c.data, decision_no: await nextDecisionNo(tx, r.c.data.decision_date), created_by: actorId, lines: { create: r.c.lines } },
      });
      await audit(tx, row.id, "TAMBAH", "create", actorId);
      return row;
    });
    return { ok: true as const, id: made.id, decisionNo: made.decision_no };
  });
}

export async function updatePurchaseReturnDecision(
  id: number,
  header: PurchaseReturnDecisionHeaderInput,
  lines: PurchaseReturnDecisionLineInput[],
  actorId: number
): Promise<PurchaseReturnDecisionResult> {
  const current = await prisma.purReturnDecision.findUnique({ where: { id }, select: { status: true, decision_no: true, delivery_note_id: true, purchase_order_id: true } });
  if (!current) return { ok: false, errors: { _form: "Keputusan tidak ditemukan." } };
  if (!returnDecisionIsEditable(current.status as ReturnDecisionStatus)) return { ok: false, errors: { _form: "Keputusan yang sudah diajukan tidak dapat diubah." } };
  if (Number(header.delivery_note_id) !== current.delivery_note_id) {
    return { ok: false, errors: { delivery_note_id: "Delivery Note tidak dapat diganti. Buat keputusan baru untuk Delivery Note lain." } };
  }
  return refusable(async () => {
    await prisma.$transaction(async (tx) => {
      await lockPurchaseOrder(tx, current.purchase_order_id);
      const r = await checkPurchaseReturnDecision(tx, header, lines, id);
      if (!r.ok) throw new Refused(r.errors);
      const done = await tx.purReturnDecision.updateMany({ where: { id, status: "Draft" }, data: { ...r.c.data, updated_by: actorId } });
      if (done.count !== 1) throw new Refused({ _form: "Keputusan berubah saat diproses. Muat ulang halaman." });
      // A Draft's lines are rewritten whole: nothing names them until it is Open.
      await tx.purReturnDecisionLine.deleteMany({ where: { decision_id: id } });
      await tx.purReturnDecisionLine.createMany({ data: r.c.lines.map((l) => ({ ...l, decision_id: id })) });
      await audit(tx, id, "UPDATE", "update", actorId);
    });
    return { ok: true as const, id, decisionNo: current.decision_no };
  });
}

type Stored = Prisma.PurReturnDecisionGetPayload<{ include: { lines: true } }>;

function asInput(o: Stored): { header: PurchaseReturnDecisionHeaderInput; lines: (PurchaseReturnDecisionLineInput & { settled: number })[] } {
  return {
    header: { delivery_note_id: o.delivery_note_id, decision_date: isoDay(o.decision_date), note: o.note ?? "" },
    lines: [...o.lines]
      .sort((a, b) => a.line_no - b.line_no)
      .map((l) => ({ delivery_note_line_id: l.delivery_note_line_id, outcome: l.outcome, qty: l.base_qty.toNumber(), settled: l.settled_qty.toNumber() })),
  };
}

// --------------------------------------------------------------- lifecycle

export type PurchaseReturnDecisionTransitionResult = { ok: true } | { ok: false; errors: Record<string, string> };

/**
 * Runs one lifecycle step under the Purchase Order's lock. **Ajukan** checks the
 * stored Draft again. Batalkan, Tolak and Tutup ask for a reason. Every step is
 * conditional on the status just read.
 */
export async function transitionPurchaseReturnDecision(
  id: number,
  action: ReturnDecisionAction,
  actorId: number,
  reason?: string,
  /** Why it may not be closed yet, or null: the action composes it from the documents that carry decisions out. */
  guard?: (tx: Prisma.TransactionClient, id: number) => Promise<string | null>
): Promise<PurchaseReturnDecisionTransitionResult> {
  const row = await prisma.purReturnDecision.findUnique({ where: { id }, include: { lines: true } });
  if (!row) return { ok: false, errors: { _form: "Keputusan tidak ditemukan." } };
  const t = PURCHASE_RETURN_DECISION_TRANSITIONS[action];
  if (!returnDecisionTransitionAllowed(action, row.status as ReturnDecisionStatus)) {
    return { ok: false, errors: { _form: `Keputusan berstatus ini tidak dapat di-${t.label.toLowerCase()}.` } };
  }
  const why = t.reason ? String(reason ?? "").trim() : "";
  if (t.reason && !why) return { ok: false, errors: { reason: "Alasan wajib diisi." } };
  return refusable(async () => {
    await prisma.$transaction(async (tx) => {
      await lockPurchaseOrder(tx, row.purchase_order_id);
      if (action === "submit") {
        const input = asInput(row);
        const r = await checkPurchaseReturnDecision(tx, input.header, input.lines, id);
        if (!r.ok) {
          const first = Object.entries(r.errors).find(([k]) => k !== "_lines")?.[1] ?? r.errors._lines;
          throw new Refused({ _form: `Belum bisa diajukan: ${first}` });
        }
      }
      const refused = await guard?.(tx, id);
      if (refused) throw new Refused({ _form: refused });
      const done = await tx.purReturnDecision.updateMany({
        where: { id, status: row.status },
        data: { status: t.to, ...(why ? { status_reason: why } : {}), updated_by: actorId },
      });
      if (done.count !== 1) throw new Refused({ _form: "Keputusan berubah saat diproses. Muat ulang halaman." });
      await audit(tx, id, "UPDATE", action, actorId);
    });
    return { ok: true as const };
  });
}

// ------------------------------------------------------------------- reads

export type PurchaseReturnDecisionListRow = {
  id: number;
  decisionNo: string;
  decisionDate: string;
  status: ReturnDecisionStatus;
  deliveryNoteId: number;
  dnNo: string;
  supplierLabel: string;
  supplierName: string;
  outcomes: ReturnOutcome[];
  lines: number;
};

export async function listPurchaseReturnDecisions(): Promise<PurchaseReturnDecisionListRow[]> {
  const rows = await prisma.purReturnDecision.findMany({
    orderBy: [{ decision_date: "desc" }, { id: "desc" }],
    include: { supplier: true, lines: { select: { outcome: true } } },
  });
  const dnNos = await deliveryNoteNumbersByIds([...new Set(rows.map((r) => r.delivery_note_id))]);
  return rows.map((r) => ({
    id: r.id,
    decisionNo: r.decision_no,
    decisionDate: isoDay(r.decision_date),
    status: r.status as ReturnDecisionStatus,
    deliveryNoteId: r.delivery_note_id,
    dnNo: dnNos.get(r.delivery_note_id) ?? "",
    supplierLabel: r.supplier.partner_label,
    supplierName: r.supplier.partner_name,
    outcomes: RETURN_OUTCOMES.filter((o) => r.lines.some((l) => l.outcome === o)),
    lines: r.lines.length,
  }));
}

export type PurchaseReturnDecisionView = {
  id: number;
  decisionNo: string;
  status: ReturnDecisionStatus;
  deliveryNoteId: number;
  header: PurchaseReturnDecisionHeaderInput;
  lines: (PurchaseReturnDecisionLineInput & { settled: number })[];
  statusReason: string | null;
};

export async function getPurchaseReturnDecision(id: number): Promise<PurchaseReturnDecisionView | null> {
  const o = await prisma.purReturnDecision.findUnique({ where: { id }, include: { lines: true } });
  if (!o) return null;
  return { id: o.id, decisionNo: o.decision_no, status: o.status as ReturnDecisionStatus, deliveryNoteId: o.delivery_note_id, ...asInput(o), statusReason: o.status_reason };
}

/** Numbers by id, for the audit trail and links. */
export async function purchaseReturnDecisionNumbersByIds(ids: number[]): Promise<Map<number, string>> {
  const rows = await prisma.purReturnDecision.findMany({ where: { id: { in: ids } }, select: { id: true, decision_no: true } });
  return new Map(rows.map((r) => [r.id, r.decision_no]));
}

// ------------------------------------------------------- carrying it out

/** A decision as the document carrying it out reads it: a Credit Note its `Refund` lines, a Receipt Note the others. */
export type CarriedPurchaseDecision = {
  id: number;
  decisionNo: string;
  decisionDate: string;
  status: ReturnDecisionStatus;
  note: Omit<PostedPurchaseReturnNote, "lines">;
  lines: {
    id: number;
    outcome: ReturnOutcome;
    qty: number;
    settled: number;
    /** What of the whole Delivery Note line no decision has carried out yet, and what still waits for it. */
    waiting: { qty: number; value: number };
    from: PostedPurchaseReturnNote["lines"][number];
  }[];
};

/** Open decisions, or the ones named whatever their status, with their lines of these outcomes; one without any is left out. */
export async function purchaseDecisionsToCarry(filter: { ids?: number[]; openOnly?: boolean }, outcomes: ReturnOutcome[], db: Db = prisma): Promise<CarriedPurchaseDecision[]> {
  const rows = await db.purReturnDecision.findMany({
    where: { ...(filter.ids ? { id: { in: filter.ids } } : {}), ...(filter.openOnly ? { status: "Open" } : {}), lines: { some: { outcome: { in: outcomes } } } },
    orderBy: [{ decision_date: "asc" }, { id: "asc" }],
    include: { lines: { where: { outcome: { in: outcomes } }, orderBy: { line_no: "asc" } } },
  });
  if (!rows.length) return [];
  const [notes, settled] = await Promise.all([
    postedPurchaseReturnNotes({ ids: [...new Set(rows.map((r) => r.delivery_note_id))] }, db),
    settledByLines(db, rows.flatMap((r) => r.lines.map((l) => l.delivery_note_line_id))),
  ]);
  return rows.flatMap((r) => {
    const found = notes.find((n) => n.id === r.delivery_note_id);
    if (!found) return [];
    const { lines: from, ...note } = found;
    return [
      {
        id: r.id,
        decisionNo: r.decision_no,
        decisionDate: isoDay(r.decision_date),
        status: r.status as ReturnDecisionStatus,
        note,
        lines: r.lines.flatMap((l) => {
          const f = from.find((x) => x.id === l.delivery_note_line_id);
          if (!f) return [];
          const left = fromUnits(units(f.baseQty) - units(settled.get(f.id) ?? 0));
          return [{ id: l.id, outcome: l.outcome, qty: l.base_qty.toNumber(), settled: l.settled_qty.toNumber(), waiting: { qty: left, value: f.held }, from: f }];
        }),
      },
    ];
  });
}

/** What every decision carried out of these Delivery Note lines. */
async function settledByLines(db: Db, lineIds: number[]): Promise<Map<number, number>> {
  const rows = await db.purReturnDecisionLine.groupBy({ by: ["delivery_note_line_id"], where: { delivery_note_line_id: { in: lineIds } }, _sum: { settled_qty: true } });
  return new Map(rows.map((r) => [r.delivery_note_line_id, r._sum?.settled_qty?.toNumber() ?? 0]));
}

/** The lock every document on a decision's goods takes: its Purchase Order's. */
export async function lockPurchaseReturnDecision(tx: Prisma.TransactionClient, id: number): Promise<void> {
  const row = await tx.purReturnDecision.findUnique({ where: { id }, select: { purchase_order_id: true } });
  if (row) await lockPurchaseOrder(tx, row.purchase_order_id);
}

/**
 * What a posting Credit Note or Receipt Note carried out of these lines, inside
 * its posting with `lockPurchaseReturnDecision` held: the lines take the
 * quantity, and what waited on Penampung Retur Pembelian for it is released. A
 * decision carried out whole closes itself.
 */
export async function carryOutPurchaseDecision(
  tx: Prisma.TransactionClient,
  id: number,
  done: Map<number, number>,
  actorId: number
): Promise<{ released: Map<number, number>; closed: string[] }> {
  const released = new Map<number, number>();
  for (const [lineId, qty] of done) {
    const line = await tx.purReturnDecisionLine.findUniqueOrThrow({ where: { id: lineId } });
    // Every decision's part of the Delivery Note line, this one's other outcomes included.
    const before = (await settledByLines(tx, [line.delivery_note_line_id])).get(line.delivery_note_line_id) ?? 0;
    released.set(lineId, await releaseHeldPurchaseReturn(tx, line.delivery_note_line_id, qty, before));
    await tx.purReturnDecisionLine.update({ where: { id: lineId }, data: { settled_qty: { increment: qty } } });
  }
  const now = await tx.purReturnDecision.findUniqueOrThrow({ where: { id }, include: { lines: true } });
  if (!now.lines.every((l) => l.settled_qty.gte(l.base_qty))) return { released, closed: [] };
  const shut = await tx.purReturnDecision.updateMany({ where: { id, status: "Open" }, data: { status: "Closed", updated_by: actorId } });
  if (shut.count === 1) await audit(tx, id, "UPDATE", "fulfil", actorId);
  return { released, closed: shut.count === 1 ? [now.decision_no] : [] };
}

// ---------------------------------------------------------- Posisi Retur

/** Where a Purchase Return's goods stand, as `returnPosition` says it for a Sales Return (SR48): `received` reads as what was sent back. */
export async function purchaseReturnPosition(purchaseReturnId: number): Promise<ReturnPosition> {
  const notes = await postedPurchaseReturnNotes({ purchaseReturnId });
  if (!notes.length) return { rows: [], decisions: [] };
  const decisions = await prisma.purReturnDecision.findMany({ where: { delivery_note_id: { in: notes.map((n) => n.id) } }, include: { lines: true }, orderBy: { id: "asc" } });
  return foldPosition(
    notes.flatMap((n) => n.lines),
    decisions.map((d) => ({
      id: d.id,
      no: d.decision_no,
      date: isoDay(d.decision_date),
      status: d.status as ReturnDecisionStatus,
      lines: d.lines.map((l) => ({ lineId: l.delivery_note_line_id, outcome: l.outcome, qty: l.base_qty.toNumber(), done: l.settled_qty.toNumber() })),
    }))
  );
}
