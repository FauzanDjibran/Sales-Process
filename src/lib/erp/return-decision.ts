import "server-only";

import { prisma } from "@/lib/prisma";
import type { Prisma } from "@/generated/prisma/client";
import { formatQty } from "@/lib/format";
import { nextDocumentNumber } from "./document-number";
import { lockCustomerOrder } from "./customer-order";
import { deliveryNoteNumbersByIds } from "./delivery-note";
import { creditableReturnReceipts, receiptNoteNumbersByIds, releaseHeldReturn, returnedLots } from "./receipt-note";
import { addressesOf } from "./sales-order";
import {
  RETURN_DECISION_HOLDS,
  RETURN_DECISION_TRANSITIONS,
  RETURN_OUTCOMES,
  RETURN_OUTCOME_TEXT,
  outcomeShips,
  returnDecisionIsEditable,
  returnDecisionTransitionAllowed,
  type ReturnDecisionAction,
  type ReturnDecisionStatus,
  type ReturnOutcome,
} from "./return-decision-workflow";

/**
 * The Keputusan Retur module (P413 SR38–SR40, P418 SR45, SR48,
 * `Sales-Return-Decision-Plan.md`): its tables are `sal_return_decision` and
 * `sal_return_decision_line`, and nothing else names them.
 *
 * Goods that came back after they were billed wait for a decision: money back,
 * other goods, or the same goods sent back. What a Receipt Note line received
 * is a balance, decided in as many documents as wanted and never beyond it. It
 * posts nothing: a Credit Note Penjualan and a Delivery Note carry it out.
 *
 * What Credit Notes already took of a line is Finance's to say, and Finance
 * reads this module (§3.1), so every caller hands it in as `credited`.
 */

type Db = Prisma.TransactionClient | typeof prisma;

/** What Credit Notes took of Receipt Note lines: live ones, and posted ones. */
export type CreditedOf = (db: Db, receiptNoteLineIds: number[]) => Promise<Map<number, { held: number; posted: number }>>;

export type ReturnDecisionHeaderInput = {
  receipt_note_id: number | null;
  decision_date: string;
  address_id: number | null;
  note: string;
};
export type ReturnDecisionLineInput = { receipt_note_line_id: number | null; outcome: ReturnOutcome | "" | null; qty: number | string };
export type ReturnDecisionResult = { ok: true; id: number; decisionNo: string } | { ok: false; errors: Record<string, string> };

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const asDate = (d: string) => new Date(`${d}T00:00:00Z`);
const isoDay = (d: Date) => d.toISOString().slice(0, 10);
const lineKey = (i: number, field: string) => `lines.${i}.${field}`;
const text = (v: string | null | undefined) => String(v ?? "").trim() || null;
const units = (n: number) => Math.round(n * 10_000);
const fromUnits = (u: number) => u / 10_000;

/** What decisions hold of each Receipt Note line; a Closed one only what was carried out (SR39). */
async function decidedByLines(db: Db, lineIds: number[], exceptId: number | null): Promise<Map<number, number>> {
  if (!lineIds.length) return new Map();
  const rows = await db.salReturnDecisionLine.findMany({
    where: { receipt_note_line_id: { in: lineIds }, decision: { status: { in: RETURN_DECISION_HOLDS }, ...(exceptId ? { id: { not: exceptId } } : {}) } },
    select: { receipt_note_line_id: true, base_qty: true, settled_qty: true, decision: { select: { status: true } } },
  });
  const held = new Map<number, number>();
  for (const r of rows) {
    const q = units((r.decision.status === "Closed" ? r.settled_qty : r.base_qty).toNumber());
    held.set(r.receipt_note_line_id, (held.get(r.receipt_note_line_id) ?? 0) + q);
  }
  return new Map([...held].map(([id, u]) => [id, fromUnits(u)]));
}

// ---------------------------------------------------------------- options

export type DecisionReceiptLine = {
  id: number;
  deliveryNoteNo: string;
  itemId: number;
  itemLabel: string;
  itemName: string;
  uomLabel: string;
  received: number;
  /** What other live decisions and Credit Notes hold of it. */
  held: number;
};
export type DecisionReceipt = {
  id: number;
  rnNo: string;
  rnDate: string;
  salesReturnId: number;
  returnNo: string;
  customerOrderId: number;
  customerOrderNo: string;
  customerId: number;
  customerLabel: string;
  customerName: string;
  addressId: number;
  addresses: { id: number; text: string }[];
  lines: DecisionReceiptLine[];
};

/** Posted return Receipt Notes with goods billed before they came back, and what is taken of each line. */
async function decisionReceipts(db: Db, filter: { ids?: number[] }, exceptId: number | null, credited: CreditedOf): Promise<DecisionReceipt[]> {
  const receipts = (await creditableReturnReceipts(filter, db))
    .map((r) => ({ ...r, lines: r.lines.filter((l) => l.invoiced) }))
    .filter((r) => r.lines.length);
  const lines = receipts.flatMap((r) => r.lines);
  const lineIds = lines.map((l) => l.id);
  const [decided, credits, addresses, dnNos] = await Promise.all([
    decidedByLines(db, lineIds, exceptId),
    credited(db, lineIds),
    addressesOf(db, [...new Set(receipts.map((r) => r.customerId))]),
    deliveryNoteNumbersByIds([...new Set(lines.map((l) => l.deliveryNoteId))]),
  ]);
  return receipts.map((r) => ({
    id: r.id,
    rnNo: r.rnNo,
    rnDate: r.rnDate,
    salesReturnId: r.salesReturnId,
    returnNo: r.returnNo,
    customerOrderId: r.customerOrderId,
    customerOrderNo: r.customerOrderNo,
    customerId: r.customerId,
    customerLabel: r.customerLabel,
    customerName: r.customerName,
    addressId: r.addressId,
    addresses: addresses.get(r.customerId) ?? [],
    lines: r.lines.map((l) => ({
      id: l.id,
      deliveryNoteNo: dnNos.get(l.deliveryNoteId) ?? "",
      itemId: l.itemId,
      itemLabel: l.itemLabel,
      itemName: l.itemName,
      uomLabel: l.uomLabel,
      received: l.baseQty,
      held: fromUnits(units(decided.get(l.id) ?? 0) + units(credits.get(l.id)?.held ?? 0)),
    })),
  }));
}

/** Receipt Notes with something left to decide, or the one a stored decision names. */
export async function returnDecisionOptions(credited: CreditedOf, current: { id: number; receiptNoteId: number } | null = null): Promise<{ receipts: DecisionReceipt[] }> {
  if (current) return { receipts: await decisionReceipts(prisma, { ids: [current.receiptNoteId] }, current.id, credited) };
  const all = await decisionReceipts(prisma, {}, null, credited);
  return { receipts: all.filter((r) => r.lines.some((l) => units(l.received) > units(l.held))) };
}

// ------------------------------------------------------------- validation

type Checked = {
  data: { receipt_note_id: number; customer_order_id: number; customer_id: number; decision_date: Date; address_id: number | null; note: string | null };
  lines: { line_no: number; receipt_note_line_id: number; outcome: ReturnOutcome; item_id: number; base_qty: number }[];
};

/** Every rule a decision must satisfy to be saved, and — run again under the lock — to be submitted. */
export async function checkReturnDecision(
  db: Db,
  header: ReturnDecisionHeaderInput,
  lines: ReturnDecisionLineInput[],
  selfId: number | null,
  credited: CreditedOf
): Promise<{ ok: true; c: Checked } | { ok: false; errors: Record<string, string> }> {
  const errors: Record<string, string> = {};
  const rnId = Number(header.receipt_note_id) || null;
  const receipt = rnId ? (await decisionReceipts(db, { ids: [rnId] }, selfId, credited))[0] : undefined;
  if (!rnId) errors.receipt_note_id = "Pilih Receipt Note retur.";
  else if (!receipt) errors.receipt_note_id = "Receipt Note ini tidak punya barang retur yang sudah ditagih.";

  const date = String(header.decision_date ?? "").trim();
  if (!DAY.test(date)) errors.decision_date = "Tanggal wajib diisi.";
  else if (receipt && date < receipt.rnDate) errors.decision_date = "Tidak boleh sebelum barang diterima.";

  const raw = Array.isArray(lines) ? lines : [];
  if (!raw.length) errors._lines = "Tambahkan minimal satu barang.";
  const byId = new Map((receipt?.lines ?? []).map((l) => [l.id, l]));
  const taken = new Map<number, number>();
  const seen = new Set<string>();
  const out: Checked["lines"] = [];
  for (const [i, l] of raw.entries()) {
    const src = byId.get(Number(l.receipt_note_line_id) || 0);
    if (!src) {
      errors[lineKey(i, "receipt_note_line_id")] = "Barang ini bukan barang retur yang sudah ditagih dari Receipt Note itu.";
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
    const rest = units(src.received) - units(src.held);
    const sum = (taken.get(src.id) ?? 0) + units(qty);
    taken.set(src.id, sum);
    if (sum > rest) errors[lineKey(i, "qty")] = `Melebihi sisa: ${formatQty(fromUnits(Math.max(0, rest)))} ${src.uomLabel} menunggu keputusan.`;
    else if (outcome) out.push({ line_no: i + 1, receipt_note_line_id: src.id, outcome, item_id: src.itemId, base_qty: fromUnits(units(qty)) });
  }

  // An address only means something when goods leave.
  const ships = raw.some((l) => outcomeShips(l.outcome || null));
  const addressId = ships ? Number(header.address_id) || null : null;
  if (ships && !addressId) errors.address_id = "Pilih alamat kirim.";
  else if (addressId && receipt && !receipt.addresses.some((a) => a.id === addressId)) errors.address_id = "Alamat bukan milik customer ini.";

  if (!errors._lines && Object.keys(errors).some((k) => k.startsWith("lines."))) errors._lines = "Ada baris yang perlu diperbaiki.";
  if (Object.keys(errors).length || !receipt) return { ok: false, errors };
  return {
    ok: true,
    c: {
      data: {
        receipt_note_id: receipt.id,
        customer_order_id: receipt.customerOrderId,
        customer_id: receipt.customerId,
        decision_date: asDate(date),
        address_id: addressId,
        note: text(header.note),
      },
      lines: out,
    },
  };
}

// ------------------------------------------------------------------ writes

async function nextDecisionNo(db: Db, date: Date): Promise<string> {
  return nextDocumentNumber("KRT", date, async (series) => {
    const row = await db.salReturnDecision.findFirst({ where: { decision_no: { startsWith: series } }, orderBy: { id: "desc" }, select: { decision_no: true } });
    return row?.decision_no ?? null;
  });
}

async function audit(db: Db, id: number, action: "TAMBAH" | "UPDATE", event: string, by: number) {
  await db.auditLog.create({ data: { entity_key: "sal_return_decision", row_id: id, action, event, by } });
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

/** The PO Customer's lock, which every document on these goods takes, so two decisions never take one balance. */
async function lockReceipt(tx: Prisma.TransactionClient, receiptNoteId: number) {
  const r = (await creditableReturnReceipts({ ids: [receiptNoteId] }, tx))[0];
  if (r?.customerOrderId) await lockCustomerOrder(tx, r.customerOrderId);
}

export async function createReturnDecision(header: ReturnDecisionHeaderInput, lines: ReturnDecisionLineInput[], actorId: number, credited: CreditedOf): Promise<ReturnDecisionResult> {
  return refusable(async () => {
    const made = await prisma.$transaction(async (tx) => {
      await lockReceipt(tx, Number(header.receipt_note_id) || 0);
      const r = await checkReturnDecision(tx, header, lines, null, credited);
      if (!r.ok) throw new Refused(r.errors);
      const row = await tx.salReturnDecision.create({
        data: { ...r.c.data, decision_no: await nextDecisionNo(tx, r.c.data.decision_date), created_by: actorId, lines: { create: r.c.lines } },
      });
      await audit(tx, row.id, "TAMBAH", "create", actorId);
      return row;
    });
    return { ok: true as const, id: made.id, decisionNo: made.decision_no };
  });
}

export async function updateReturnDecision(
  id: number,
  header: ReturnDecisionHeaderInput,
  lines: ReturnDecisionLineInput[],
  actorId: number,
  credited: CreditedOf
): Promise<ReturnDecisionResult> {
  const current = await prisma.salReturnDecision.findUnique({ where: { id }, select: { status: true, decision_no: true, receipt_note_id: true, customer_order_id: true } });
  if (!current) return { ok: false, errors: { _form: "Keputusan tidak ditemukan." } };
  if (!returnDecisionIsEditable(current.status as ReturnDecisionStatus)) return { ok: false, errors: { _form: "Keputusan yang sudah diajukan tidak dapat diubah." } };
  if (Number(header.receipt_note_id) !== current.receipt_note_id) {
    return { ok: false, errors: { receipt_note_id: "Receipt Note tidak dapat diganti. Buat keputusan baru untuk Receipt Note lain." } };
  }
  return refusable(async () => {
    await prisma.$transaction(async (tx) => {
      await lockCustomerOrder(tx, current.customer_order_id);
      const r = await checkReturnDecision(tx, header, lines, id, credited);
      if (!r.ok) throw new Refused(r.errors);
      const done = await tx.salReturnDecision.updateMany({ where: { id, status: "Draft" }, data: { ...r.c.data, updated_by: actorId } });
      if (done.count !== 1) throw new Refused({ _form: "Keputusan berubah saat diproses. Muat ulang halaman." });
      // A Draft's lines are rewritten whole: nothing names them until it is Open.
      await tx.salReturnDecisionLine.deleteMany({ where: { decision_id: id } });
      await tx.salReturnDecisionLine.createMany({ data: r.c.lines.map((l) => ({ ...l, decision_id: id })) });
      await audit(tx, id, "UPDATE", "update", actorId);
    });
    return { ok: true as const, id, decisionNo: current.decision_no };
  });
}

type Stored = Prisma.SalReturnDecisionGetPayload<{ include: { lines: true } }>;

function asInput(o: Stored): { header: ReturnDecisionHeaderInput; lines: (ReturnDecisionLineInput & { settled: number })[] } {
  return {
    header: { receipt_note_id: o.receipt_note_id, decision_date: isoDay(o.decision_date), address_id: o.address_id, note: o.note ?? "" },
    lines: [...o.lines]
      .sort((a, b) => a.line_no - b.line_no)
      .map((l) => ({ receipt_note_line_id: l.receipt_note_line_id, outcome: l.outcome, qty: l.base_qty.toNumber(), settled: l.settled_qty.toNumber() })),
  };
}

// --------------------------------------------------------------- lifecycle

export type ReturnDecisionTransitionResult = { ok: true } | { ok: false; errors: Record<string, string> };

/**
 * Runs one lifecycle step under the PO Customer's lock. **Ajukan** checks the
 * stored Draft again, since a Credit Note may have taken some of the balance
 * meanwhile. Batalkan, Tolak and Tutup ask for a reason. Every step is
 * conditional on the status just read.
 */
export async function transitionReturnDecision(
  id: number,
  action: ReturnDecisionAction,
  actorId: number,
  credited: CreditedOf,
  reason?: string,
  /** Why it may not be closed yet, or null: the action composes it from the documents that carry decisions out. */
  guard?: (tx: Prisma.TransactionClient, id: number) => Promise<string | null>
): Promise<ReturnDecisionTransitionResult> {
  const row = await prisma.salReturnDecision.findUnique({ where: { id }, include: { lines: true } });
  if (!row) return { ok: false, errors: { _form: "Keputusan tidak ditemukan." } };
  const t = RETURN_DECISION_TRANSITIONS[action];
  if (!returnDecisionTransitionAllowed(action, row.status as ReturnDecisionStatus)) {
    return { ok: false, errors: { _form: `Keputusan berstatus ini tidak dapat di-${t.label.toLowerCase()}.` } };
  }
  const why = t.reason ? String(reason ?? "").trim() : "";
  if (t.reason && !why) return { ok: false, errors: { reason: "Alasan wajib diisi." } };
  return refusable(async () => {
    await prisma.$transaction(async (tx) => {
      await lockCustomerOrder(tx, row.customer_order_id);
      if (action === "submit") {
        const input = asInput(row);
        const r = await checkReturnDecision(tx, input.header, input.lines, id, credited);
        if (!r.ok) {
          const first = Object.entries(r.errors).find(([k]) => k !== "_lines")?.[1] ?? r.errors._lines;
          throw new Refused({ _form: `Belum bisa diajukan: ${first}` });
        }
      }
      const refused = await guard?.(tx, id);
      if (refused) throw new Refused({ _form: refused });
      const done = await tx.salReturnDecision.updateMany({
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

export type ReturnDecisionListRow = {
  id: number;
  decisionNo: string;
  decisionDate: string;
  status: ReturnDecisionStatus;
  receiptNoteId: number;
  rnNo: string;
  customerLabel: string;
  customerName: string;
  outcomes: ReturnOutcome[];
  lines: number;
};

export async function listReturnDecisions(): Promise<ReturnDecisionListRow[]> {
  const rows = await prisma.salReturnDecision.findMany({
    orderBy: [{ decision_date: "desc" }, { id: "desc" }],
    include: { customer: true, lines: { select: { outcome: true } } },
  });
  const rnNos = await receiptNoteNumbersByIds([...new Set(rows.map((r) => r.receipt_note_id))]);
  return rows.map((r) => ({
    id: r.id,
    decisionNo: r.decision_no,
    decisionDate: isoDay(r.decision_date),
    status: r.status as ReturnDecisionStatus,
    receiptNoteId: r.receipt_note_id,
    rnNo: rnNos.get(r.receipt_note_id) ?? "",
    customerLabel: r.customer.partner_label,
    customerName: r.customer.partner_name,
    outcomes: RETURN_OUTCOMES.filter((o) => r.lines.some((l) => l.outcome === o)),
    lines: r.lines.length,
  }));
}

export type ReturnDecisionView = {
  id: number;
  decisionNo: string;
  status: ReturnDecisionStatus;
  receiptNoteId: number;
  header: ReturnDecisionHeaderInput;
  lines: (ReturnDecisionLineInput & { settled: number })[];
  statusReason: string | null;
};

export async function getReturnDecision(id: number): Promise<ReturnDecisionView | null> {
  const o = await prisma.salReturnDecision.findUnique({ where: { id }, include: { lines: true } });
  if (!o) return null;
  return { id: o.id, decisionNo: o.decision_no, status: o.status as ReturnDecisionStatus, receiptNoteId: o.receipt_note_id, ...asInput(o), statusReason: o.status_reason };
}

/** Numbers by id, for the audit trail and links. */
export async function returnDecisionNumbersByIds(ids: number[]): Promise<Map<number, string>> {
  const rows = await prisma.salReturnDecision.findMany({ where: { id: { in: ids } }, select: { id: true, decision_no: true } });
  return new Map(rows.map((r) => [r.id, r.decision_no]));
}

// ---------------------------------------- carrying it out (SR41, SR42, SR47)

/** A decision as the document carrying it out reads it: a Credit Note its `Refund` lines, a Delivery Note the others. */
export type CarriedDecision = {
  id: number;
  decisionNo: string;
  decisionDate: string;
  status: ReturnDecisionStatus;
  receiptNoteId: number;
  rnNo: string;
  rnDate: string;
  returnNo: string;
  salesReturnId: number;
  customerReturnNo: string | null;
  customerOrderId: number;
  customerOrderNo: string;
  customerId: number;
  customerLabel: string;
  customerName: string;
  addressId: number | null;
  addressText: string;
  lines: {
    id: number;
    outcome: ReturnOutcome;
    receiptNoteLineId: number;
    deliveryNoteLineId: number;
    itemId: number;
    itemLabel: string;
    itemName: string;
    uomLabel: string;
    qty: number;
    settled: number;
    /** Where the goods came back to, and the lots they came back as. */
    warehouseId: number;
    trackingIds: number[];
  }[];
};

/** Open decisions, or the ones named whatever their status, with their lines of these outcomes; one without any is left out. */
export async function decisionsToCarry(filter: { ids?: number[]; openOnly?: boolean }, outcomes: ReturnOutcome[], db: Db = prisma): Promise<CarriedDecision[]> {
  const rows = await db.salReturnDecision.findMany({
    where: { ...(filter.ids ? { id: { in: filter.ids } } : {}), ...(filter.openOnly ? { status: "Open" } : {}), lines: { some: { outcome: { in: outcomes } } } },
    orderBy: [{ decision_date: "asc" }, { id: "asc" }],
    include: { lines: { where: { outcome: { in: outcomes } }, orderBy: { line_no: "asc" } } },
  });
  if (!rows.length) return [];
  const [receipts, lots, addresses] = await Promise.all([
    creditableReturnReceipts({ ids: [...new Set(rows.map((r) => r.receipt_note_id))] }, db),
    returnedLots(rows.flatMap((r) => r.lines.map((l) => l.receipt_note_line_id)), db),
    addressesOf(db, [...new Set(rows.map((r) => r.customer_id))]),
  ]);
  const receiptOf = new Map(receipts.map((r) => [r.id, r]));
  return rows.flatMap((r) => {
    const rn = receiptOf.get(r.receipt_note_id);
    if (!rn) return [];
    const from = new Map(rn.lines.map((l) => [l.id, l]));
    return [
      {
        id: r.id,
        decisionNo: r.decision_no,
        decisionDate: isoDay(r.decision_date),
        status: r.status as ReturnDecisionStatus,
        receiptNoteId: rn.id,
        rnNo: rn.rnNo,
        rnDate: rn.rnDate,
        returnNo: rn.returnNo,
        salesReturnId: rn.salesReturnId,
        customerReturnNo: rn.customerReturnNo,
        customerOrderId: r.customer_order_id,
        customerOrderNo: rn.customerOrderNo,
        customerId: r.customer_id,
        customerLabel: rn.customerLabel,
        customerName: rn.customerName,
        addressId: r.address_id,
        addressText: addresses.get(r.customer_id)?.find((a) => a.id === r.address_id)?.text ?? "",
        lines: r.lines.flatMap((l) => {
          const s = from.get(l.receipt_note_line_id);
          if (!s) return [];
          const at = lots.get(l.receipt_note_line_id);
          return [
            {
              id: l.id,
              outcome: l.outcome,
              receiptNoteLineId: l.receipt_note_line_id,
              deliveryNoteLineId: s.deliveryNoteLineId,
              itemId: l.item_id,
              itemLabel: s.itemLabel,
              itemName: s.itemName,
              uomLabel: s.uomLabel,
              qty: l.base_qty.toNumber(),
              settled: l.settled_qty.toNumber(),
              warehouseId: at?.warehouseId ?? 0,
              trackingIds: at?.trackingIds ?? [],
            },
          ];
        }),
      },
    ];
  });
}

/** The lock every document on a decision's goods takes: its PO Customer's. */
export async function lockReturnDecision(tx: Prisma.TransactionClient, id: number): Promise<void> {
  const row = await tx.salReturnDecision.findUnique({ where: { id }, select: { customer_order_id: true } });
  if (row) await lockCustomerOrder(tx, row.customer_order_id);
}

/**
 * What a posting Credit Note or Delivery Note carried out of these lines, inside
 * its posting with `lockReturnDecision` held: the lines take the quantity, and
 * what waited on Penampung Retur Penjualan for it is released — null for goods
 * that never waited there. A decision carried out whole closes itself.
 */
export async function carryOutDecision(
  tx: Prisma.TransactionClient,
  id: number,
  done: Map<number, number>,
  actorId: number
): Promise<{ released: Map<number, number | null>; closed: string[] }> {
  const released = new Map<number, number | null>();
  for (const [lineId, qty] of done) {
    const line = await tx.salReturnDecisionLine.findUniqueOrThrow({ where: { id: lineId } });
    // Every decision's part of the Receipt Note line, this one's other outcomes included.
    const before = await tx.salReturnDecisionLine.aggregate({ where: { receipt_note_line_id: line.receipt_note_line_id }, _sum: { settled_qty: true } });
    released.set(lineId, await releaseHeldReturn(tx, line.receipt_note_line_id, qty, before._sum.settled_qty?.toNumber() ?? 0));
    await tx.salReturnDecisionLine.update({ where: { id: lineId }, data: { settled_qty: { increment: qty } } });
  }
  const now = await tx.salReturnDecision.findUniqueOrThrow({ where: { id }, include: { lines: true } });
  if (!now.lines.every((l) => l.settled_qty.gte(l.base_qty))) return { released, closed: [] };
  const shut = await tx.salReturnDecision.updateMany({ where: { id, status: "Open" }, data: { status: "Closed", updated_by: actorId } });
  if (shut.count === 1) await audit(tx, id, "UPDATE", "fulfil", actorId);
  return { released, closed: shut.count === 1 ? [now.decision_no] : [] };
}

// ------------------------------------------------- Posisi Retur (SR48)

export type ReturnPositionRow = {
  itemId: number;
  itemLabel: string;
  itemName: string;
  uomLabel: string;
  received: number;
  /** Came back before billing: nothing to decide (SR36). */
  unbilled: number;
  /** No approved decision yet, a Draft or submitted one included. */
  waiting: number;
  outcomes: Record<ReturnOutcome, { decided: number; done: number }>;
};
export type ReturnPosition = { rows: ReturnPositionRow[]; decisions: { id: number; no: string; date: string; status: ReturnDecisionStatus }[] };

/**
 * Where a Sales Return's goods stand, one row per item: what was received, and
 * of the billed part what was decided and carried out. Only an approved
 * decision counts as decided; a Closed one by what it carried out. What an
 * older Credit Note credited without a decision is money back.
 */
export async function returnPosition(salesReturnId: number, credited: CreditedOf): Promise<ReturnPosition> {
  const lines = (await creditableReturnReceipts({ salesReturnId })).flatMap((r) => r.lines.map((l) => ({ ...l, rnId: r.id })));
  if (!lines.length) return { rows: [], decisions: [] };
  const [decisions, credits] = await Promise.all([
    prisma.salReturnDecision.findMany({ where: { receipt_note_id: { in: [...new Set(lines.map((l) => l.rnId))] } }, include: { lines: true }, orderBy: { id: "asc" } }),
    credited(prisma, lines.map((l) => l.id)),
  ]);
  return foldPosition(
    lines,
    decisions.map((d) => ({
      id: d.id,
      no: d.decision_no,
      date: isoDay(d.decision_date),
      status: d.status as ReturnDecisionStatus,
      lines: d.lines.map((l) => ({ lineId: l.receipt_note_line_id, outcome: l.outcome, qty: l.base_qty.toNumber(), done: l.settled_qty.toNumber() })),
    })),
    credits
  );
}

/** Folds returned lines and their decisions into one row per item — for a Sales Return and, mirrored, a Purchase Return (P423). */
export function foldPosition(
  lines: { id: number; itemId: number; itemLabel: string; itemName: string; uomLabel: string; baseQty: number; invoiced: boolean }[],
  decisions: { id: number; no: string; date: string; status: ReturnDecisionStatus; lines: { lineId: number; outcome: ReturnOutcome; qty: number; done: number }[] }[],
  credits: Map<number, { held: number; posted: number }> = new Map()
): ReturnPosition {
  const rows = new Map<number, ReturnPositionRow>();
  for (const l of lines) {
    const row = rows.get(l.itemId) ?? {
      itemId: l.itemId,
      itemLabel: l.itemLabel,
      itemName: l.itemName,
      uomLabel: l.uomLabel,
      received: 0,
      unbilled: 0,
      waiting: 0,
      outcomes: { Refund: { decided: 0, done: 0 }, Replacement: { decided: 0, done: 0 }, SentBack: { decided: 0, done: 0 } },
    };
    rows.set(l.itemId, row);
    row.received += units(l.baseQty);
    if (!l.invoiced) {
      row.unbilled += units(l.baseQty);
      continue;
    }
    const add = (o: ReturnOutcome, decided: number, done: number) => {
      row.outcomes[o].decided += units(decided);
      row.outcomes[o].done += units(done);
    };
    const c = credits.get(l.id);
    if (c) add("Refund", c.held, c.posted);
    for (const d of decisions) {
      if (d.status !== "Open" && d.status !== "Closed") continue;
      for (const dl of d.lines) if (dl.lineId === l.id) add(dl.outcome, d.status === "Closed" ? dl.done : dl.qty, dl.done);
    }
  }
  return {
    rows: [...rows.values()].map((r) => {
      const decided = RETURN_OUTCOMES.reduce((t, o) => t + r.outcomes[o].decided, 0);
      const out = (o: ReturnOutcome) => ({ decided: fromUnits(r.outcomes[o].decided), done: fromUnits(r.outcomes[o].done) });
      return {
        ...r,
        received: fromUnits(r.received),
        unbilled: fromUnits(r.unbilled),
        waiting: fromUnits(r.received - r.unbilled - decided),
        outcomes: { Refund: out("Refund"), Replacement: out("Replacement"), SentBack: out("SentBack") },
      };
    }),
    decisions: decisions.map(({ id, no, date, status }) => ({ id, no, date, status })),
  };
}
