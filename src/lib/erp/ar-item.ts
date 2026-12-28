import "server-only";

import { prisma } from "@/lib/prisma";
import type { Prisma } from "@/generated/prisma/client";
import { nextDocumentNumber } from "./document-number";
import { relieve } from "./fx";
import { bookEventText, foldPartnerBook, type BookEntry, type BookKind, type PartnerBook } from "./partner-book";
import type { PeriodRange } from "./period";
import { ENTRY_PAGE_SIZE, afterBookCursor, type BookCursor } from "./register-query";

/**
 * AR items and Buku Piutang (Claude-ERP.md P71–P75).
 *
 * An **AR item** is the settlement unit of what a customer owes or has paid
 * ahead: an **Uang Muka** is born when an advance is received, an **Invoice**
 * when an Invoice Penjualan is posted. Documents stay the origin; the item is
 * what remains open, and it keeps its own balance.
 *
 * **Buku Piutang** is the history of every change to an item's balance, and it
 * is append-only: an entry is never edited or deleted. The item's
 * `current_balance` is the sum of its entries, written in the same transaction
 * as each one, so the two can never disagree — and `arItemsReconcile` proves
 * it from the entries alone, the way the Cash Bank Book is proved.
 *
 * Each item is named `ARI/YYYY/MM/NNNN` and is **about** one document — the
 * advance bill for an Uang Muka, the Invoice for an Invoice; what created it is
 * its Create entry's document (U1). **One document, one item** (P133): an
 * advance bill's one Uang Muka item is born by its first payment and raised by
 * each later one (`receiveAdvance`, event *Uang Muka Diterima*).
 *
 * There is no allocation step (P72): a payment moves an Invoice item directly,
 * and an Invoice uses its order's Uang Muka when it is posted. The entry names
 * the document that did it, and — for an advance used — the Invoice item that
 * took it.
 *
 * **It is a book**: it depends on nothing but the shared kernel. Documents call
 * it inside their posting transaction, as they call the journal and the Cash
 * Bank Book; it never reaches back to them.
 *
 * AP will have tables of its own (P71).
 */

type Db = Prisma.TransactionClient | typeof prisma;

export type ArItemType = "Advance" | "Invoice" | "Return";
export type ArEvent = "Create" | "Payment" | "AdvanceUsed" | "AdvanceApplied" | "AdvanceReceived" | "ReturnApplied" | "ReturnUsed" | "Refunded";

/**
 * Which way an item moves the customer's Piutang Usaha: an Invoice raises it,
 * an Uang Muka lowers it. Exposure = balance × this.
 */
export const AR_SIGN: Record<ArItemType, 1 | -1> = { Invoice: 1, Advance: -1, Return: -1 };

const asDate = (d: string) => new Date(`${d}T00:00:00Z`);
const isoDay = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : "");

/** An item's scope as its readers see it; `orderId` only for a PO Customer. */
function scopeOf(i: { scope_doc_id: number | null; scope_doc_type: { doc_table: string } | null }) {
  const scopeTable = i.scope_doc_type?.doc_table ?? null;
  const scopeId = i.scope_doc_id;
  return { scopeTable, scopeId, orderId: scopeTable === "sal_customer_order" ? scopeId : null };
}
const SCOPE_SELECT = { select: { doc_table: true } } as const;

// ------------------------------------------------------------------ writes

export type NewArItem = {
  type: ArItemType;
  partnerId: number;
  currencyId: number;
  /** `YYYY-MM-DD`. */
  date: string;
  dueDate?: string | null;
  /** What the item is about: the advance bill, the Invoice (U1). */
  source: { docTypeId: number; docId: number; no: string };
  /** The posting that creates it — named by the Create entry only. */
  createdBy: { docTypeId: number; docId: number; no: string };
  /**
   * The agreement it is settled within — a PO Customer or a Pengajuan
   * Perizinan (P73, P78, P137) — by its document type and id.
   */
  scope?: { docTypeId: number; docId: number } | null;
  /** What it is born at — also kept as its original amount (P116). */
  amount: number;
  /** The same in base currency, as its originating posting valued it (MC9, MC10). */
  base: number;
  /** What of the source document this posting settles — the item holds it (P214). */
  paid?: number;
  note?: string | null;
  actorId: number;
};

const cents = (n: number) => Math.round(n * 100);

/**
 * The ledger number and line an entry takes (P110): `BP/2026/10/0001`, one per
 * posting. A document posts once, so the entries naming the same document —
 * a receipt's items, an Invoice's item and the advances it used — belong to
 * one posting and share its number, a line each; the first takes the next
 * number in the series of its month, read from line-1 rows, whose id order is
 * their number order.
 */
async function ledgerPosition(db: Db, date: Date, docTypeId: number, docId: number): Promise<{ ledger_no: string; line_no: number }> {
  const last = await db.finArLedger.findFirst({
    where: { doc_type_id: docTypeId, doc_id: docId },
    orderBy: { line_no: "desc" },
    select: { ledger_no: true, line_no: true },
  });
  if (last) return { ledger_no: last.ledger_no, line_no: last.line_no + 1 };
  const ledger_no = await nextDocumentNumber("BP", date, async (series) => {
    const row = await db.finArLedger.findFirst({
      where: { ledger_no: { startsWith: series }, line_no: 1 },
      orderBy: { id: "desc" },
      select: { ledger_no: true },
    });
    return row?.ledger_no ?? null;
  });
  return { ledger_no, line_no: 1 };
}

/** Creates an item and its Create entry, inside the caller's transaction. */
export async function createArItem(db: Db, item: NewArItem): Promise<number> {
  // An advance paid only in its PPN share is born at nil DPP but paid (P214).
  if (!(item.amount > 0) && !(item.type === "Advance" && item.amount === 0 && (item.paid ?? 0) > 0)) {
    throw new Error(`Nilai AR item harus lebih besar dari nol (diterima ${item.amount}).`);
  }
  const date = asDate(item.date);
  const arItemNo = await nextDocumentNumber("ARI", date, async (series) => {
    const last = await db.finArItem.findFirst({
      where: { ar_item_no: { startsWith: series } },
      orderBy: { ar_item_no: "desc" },
      select: { ar_item_no: true },
    });
    return last?.ar_item_no ?? null;
  });
  const row = await db.finArItem.create({
    data: {
      ar_item_no: arItemNo,
      item_type: item.type,
      direction: AR_SIGN[item.type] > 0 ? "Increase" : "Decrease",
      partner_id: item.partnerId,
      currency_id: item.currencyId,
      item_date: date,
      due_date: item.dueDate ? asDate(item.dueDate) : null,
      source_doc_type_id: item.source.docTypeId,
      source_doc_id: item.source.docId,
      source_no: item.source.no,
      scope_doc_type_id: item.scope?.docTypeId ?? null,
      scope_doc_id: item.scope?.docId ?? null,
      current_balance: item.amount,
      original_amount: item.amount,
      base_current_balance: item.base,
      base_original_amount: item.base,
      paid_amount: item.paid ?? 0,
      created_by: item.actorId,
    },
    select: { id: true },
  });
  await db.finArLedger.create({
    data: {
      ...(await ledgerPosition(db, date, item.createdBy.docTypeId, item.createdBy.docId)),
      item_id: row.id,
      event: "Create",
      entry_date: date,
      movement: item.amount,
      base_movement: item.base,
      doc_type_id: item.createdBy.docTypeId,
      doc_id: item.createdBy.docId,
      doc_no: item.createdBy.no,
      note: item.note ?? null,
      created_by: item.actorId,
    },
  });
  return row.id;
}

/**
 * What one payment of an advance bill brings into the bill's **one** Uang Muka
 * item (P133): the first payment creates it, each later one raises it with an
 * `AdvanceReceived` entry and adds to its `original_amount` — the total
 * received. The item is found by its source (the bill) with its row locked; a
 * unique index on the source makes "one per bill" a database rule. It also
 * holds what the bill has been paid (`paid`, cash + PPh, P214), refused beyond
 * the bill's total.
 */
export async function receiveAdvance(
  db: Prisma.TransactionClient,
  item: Omit<NewArItem, "type" | "dueDate" | "paid"> & { paid: number; documentTotal: number }
): Promise<number> {
  if (!(item.paid > 0) || item.amount < 0) throw new Error(`Pembayaran uang muka harus lebih besar dari nol (diterima ${item.paid}).`);
  const found = await db.$queryRaw<{ id: number }[]>`
    SELECT id FROM fin_ar_item
    WHERE item_type = 'Advance' AND source_doc_type_id = ${item.source.docTypeId} AND source_doc_id = ${item.source.docId}
    FOR UPDATE`;
  if (!found.length) {
    if (cents(item.paid) > cents(item.documentTotal)) throw new Error(`Pembayaran melebihi sisa ${item.source.no}.`);
    return createArItem(db, { ...item, type: "Advance" });
  }
  const id = found[0].id;
  const row = await db.finArItem.findUniqueOrThrow({
    where: { id },
    select: { current_balance: true, original_amount: true, paid_amount: true, base_current_balance: true, base_original_amount: true },
  });
  const add = (n: Prisma.Decimal, by: number) => (cents(n.toNumber()) + cents(by)) / 100;
  const paid = cents(row.paid_amount.toNumber()) + cents(item.paid);
  if (paid > cents(item.documentTotal)) throw new Error(`Pembayaran melebihi sisa ${item.source.no}.`);
  await db.finArItem.update({
    where: { id },
    data: {
      current_balance: add(row.current_balance, item.amount),
      original_amount: add(row.original_amount, item.amount),
      base_current_balance: add(row.base_current_balance, item.base),
      base_original_amount: add(row.base_original_amount, item.base),
      paid_amount: paid / 100,
    },
  });
  if (!(item.amount > 0)) return id; // paid only in its PPN share: no balance moves
  await db.finArLedger.create({
    data: {
      ...(await ledgerPosition(db, asDate(item.date), item.createdBy.docTypeId, item.createdBy.docId)),
      item_id: id,
      event: "AdvanceReceived",
      entry_date: asDate(item.date),
      movement: item.amount,
      base_movement: item.base,
      doc_type_id: item.createdBy.docTypeId,
      doc_id: item.createdBy.docId,
      doc_no: item.createdBy.no,
      note: item.note ?? null,
      created_by: item.actorId,
    },
  });
  return id;
}

/** An item's balance would go below zero — the whole posting is refused. */
export class ArItemOverdrawn extends Error {
  constructor(readonly itemId: number, readonly balance: number, readonly requested: number) {
    super(`Sisa AR item tidak mencukupi: tersisa ${balance}, diminta ${requested}. Posting dibatalkan.`);
    this.name = "ArItemOverdrawn";
  }
}

/** What an item holds now, in both measures — its carrying rate is base ÷ foreign (MC10, MC13). */
export async function arItemHeld(db: Prisma.TransactionClient, itemId: number): Promise<{ foreign: number; base: number }> {
  const i = await db.finArItem.findUniqueOrThrow({ where: { id: itemId }, select: { current_balance: true, base_current_balance: true } });
  return { foreign: i.current_balance.toNumber(), base: i.base_current_balance.toNumber() };
}

/**
 * Lowers an item's balance by `amount` — a payment on an Invoice, an advance
 * used by an Invoice — with the row locked, and writes the entry. Thrown
 * rather than returned, like `InsufficientFunds`: the caller is inside its
 * posting transaction and must go down whole.
 */
export async function settleArItem(
  db: Prisma.TransactionClient,
  move: {
    itemId: number;
    event: Exclude<ArEvent, "Create" | "AdvanceReceived">;
    amount: number;
    date: string;
    doc: { docTypeId: number; docId: number; no: string };
    counterItemId?: number | null;
    note?: string | null;
    actorId: number;
  }
): Promise<number> {
  if (!(move.amount > 0)) throw new Error("Nilai penyelesaian AR item harus lebih besar dari nol.");
  await db.$queryRaw`SELECT id FROM fin_ar_item WHERE id = ${move.itemId} FOR UPDATE`;
  const item = await db.finArItem.findUniqueOrThrow({
    where: { id: move.itemId },
    select: { current_balance: true, paid_amount: true, base_current_balance: true },
  });
  const balance = item.current_balance.toNumber();
  if (cents(move.amount) > cents(balance)) throw new ArItemOverdrawn(move.itemId, balance, move.amount);
  const after = (cents(balance) - cents(move.amount)) / 100;
  // Relieved at the item's own carrying rate; the last relief takes what is left exactly (MC10).
  const relief = relieve(
    { foreign: balance, base: item.base_current_balance.toNumber() },
    cents(move.amount) === cents(balance) ? balance : move.amount
  );
  // A payment is what the source document has been paid (P214); an advance used, applied or refunded is not.
  const paid = move.event === "Payment" ? { paid_amount: (cents(item.paid_amount.toNumber()) + cents(move.amount)) / 100 } : {};
  await db.finArItem.update({
    where: { id: move.itemId },
    data: { current_balance: after, base_current_balance: relief.remaining.base, ...paid },
  });
  await db.finArLedger.create({
    data: {
      ...(await ledgerPosition(db, asDate(move.date), move.doc.docTypeId, move.doc.docId)),
      item_id: move.itemId,
      event: move.event,
      entry_date: asDate(move.date),
      movement: -move.amount,
      base_movement: -relief.base,
      doc_type_id: move.doc.docTypeId,
      doc_id: move.doc.docId,
      doc_no: move.doc.no,
      counter_item_id: move.counterItemId ?? null,
      note: move.note ?? null,
      created_by: move.actorId,
    },
  });
  return relief.base;
}

/**
 * Applies customer credit to an Invoice (P329): the Invoice item lowered
 * (`ReturnApplied`) and the Retur item with it (`ReturnUsed`), naming each
 * other, each at its own carrying rate. `fx` is what the Invoice gave up in base
 * beyond the credit: selisih kurs, nil in rupiah (MC13).
 */
export async function applyReturnCredit(
  db: Prisma.TransactionClient,
  move: {
    returnItemId: number;
    invoiceItemId: number;
    amount: number;
    date: string;
    doc: { docTypeId: number; docId: number; no: string };
    /** Printed on the Invoice's entry and on the Retur's. */
    notes: { invoice: string; ret: string };
    actorId: number;
  }
): Promise<{ invoiceBase: number; returnBase: number; fx: number }> {
  const { returnItemId, invoiceItemId, notes, ...shared } = move;
  const invoiceBase = await settleArItem(db, { ...shared, itemId: invoiceItemId, event: "ReturnApplied", counterItemId: returnItemId, note: notes.invoice });
  const returnBase = await settleArItem(db, { ...shared, itemId: returnItemId, event: "ReturnUsed", counterItemId: invoiceItemId, note: notes.ret });
  return { invoiceBase, returnBase, fx: (cents(invoiceBase) - cents(returnBase)) / 100 };
}

// ------------------------------------------------------------------- reads

/**
 * What each document has been paid, keyed by its id — read from its one item,
 * the holder of what was paid (P214). A bill no payment has reached yet has no
 * item, and has been paid nothing.
 */
export async function arPaidByDocument(db: Db, docTable: string, ids: number[]): Promise<Map<number, number>> {
  if (!ids.length) return new Map();
  const rows = await db.finArItem.findMany({
    where: { source_doc_type: { doc_table: docTable }, source_doc_id: { in: ids } },
    select: { source_doc_id: true, paid_amount: true },
  });
  return new Map(rows.map((r) => [r.source_doc_id, r.paid_amount.toNumber()]));
}

/**
 * What Credit Notes lowered each document's item by (`ReturnApplied`, P292),
 * keyed by the document's id: a document's open amount is its total less what it
 * was paid and less this.
 */
export async function arReturnAppliedByDocument(db: Db, docTable: string, ids: number[]): Promise<Map<number, number>> {
  if (!ids.length) return new Map();
  const items = await db.finArItem.findMany({
    where: { source_doc_type: { doc_table: docTable }, source_doc_id: { in: ids } },
    select: { id: true, source_doc_id: true },
  });
  if (!items.length) return new Map();
  const sums = await db.finArLedger.groupBy({
    by: ["item_id"],
    where: { item_id: { in: items.map((i) => i.id) }, event: "ReturnApplied" },
    _sum: { movement: true },
  });
  const byItem = new Map(sums.map((r) => [r.item_id, Math.abs(r._sum.movement?.toNumber() ?? 0)]));
  return new Map(items.map((i) => [i.source_doc_id, byItem.get(i.id) ?? 0]));
}

/** The balance and paid amount of the items named, by id (P295). */
export async function arItemBalances(db: Db, ids: number[]): Promise<Map<number, { balance: number; paid: number }>> {
  if (!ids.length) return new Map();
  const rows = await db.finArItem.findMany({ where: { id: { in: ids } }, select: { id: true, current_balance: true, paid_amount: true } });
  return new Map(rows.map((r) => [r.id, { balance: r.current_balance.toNumber(), paid: r.paid_amount.toNumber() }]));
}

export type ArItemRow = {
  id: number;
  arItemNo: string;
  type: ArItemType;
  partnerId: number;
  partnerLabel: string;
  partnerName: string;
  date: string;
  dueDate: string | null;
  /** What the item is about: the advance bill, the Invoice. */
  sourceNo: string;
  sourceTable: string;
  sourceId: number;
  /** The posting that created it — its Create entry's document. */
  createdByNo: string;
  createdByTable: string;
  createdById: number;
  /** By id: the order belongs to another module, whose page names it. */
  orderId: number | null;
  /** The agreement it is settled within: `sal_customer_order` or `sal_permit_request`. */
  scopeTable: string | null;
  scopeId: number | null;
  /** What the item was born at (P116). */
  original: number;
  /** What left the item up to the date asked about. */
  settled: number;
  /** Open at that date. */
  open: number;
};

/**
 * Every item of a type with a balance at the end of `asOf`, read from Buku
 * Piutang rather than `current_balance`, so a report for a past date is right
 * however much has moved since.
 */
export async function openArItemsAsOf(
  type: ArItemType,
  asOf: string,
  partnerId: number | null = null
): Promise<ArItemRow[]> {
  const items = await prisma.finArItem.findMany({
    where: { item_type: type, item_date: { lte: asDate(asOf) }, ...(partnerId ? { partner_id: partnerId } : {}) },
    include: {
      partner: { select: { partner_label: true, partner_name: true } },
      source_doc_type: { select: { doc_table: true } },
      scope_doc_type: SCOPE_SELECT,
      entries: {
        where: { entry_date: { lte: asDate(asOf) } },
        select: { event: true, movement: true, doc_id: true, doc_no: true, doc_type: { select: { doc_table: true } } },
        orderBy: { id: "asc" },
      },
    },
    orderBy: [{ item_date: "asc" }, { id: "asc" }],
  });
  return items
    .map((i) => {
      const created = i.entries.find((e) => e.event === "Create");
      // As of the date: an Uang Muka item grows with each payment (P133).
      const original = i.entries
        .filter((e) => e.event === "Create" || e.event === "AdvanceReceived")
        .reduce((a, e) => a + e.movement.toNumber(), 0);
      const open = i.entries.reduce((a, e) => a + e.movement.toNumber(), 0);
      return {
        id: i.id,
        arItemNo: i.ar_item_no,
        type: i.item_type as ArItemType,
        partnerId: i.partner_id,
        partnerLabel: i.partner.partner_label,
        partnerName: i.partner.partner_name,
        date: isoDay(i.item_date),
        dueDate: i.due_date ? isoDay(i.due_date) : null,
        sourceNo: i.source_no,
        sourceTable: i.source_doc_type.doc_table,
        sourceId: i.source_doc_id,
        createdByNo: created?.doc_no ?? "",
        createdByTable: created?.doc_type.doc_table ?? "",
        createdById: created?.doc_id ?? 0,
        ...scopeOf(i),
        original,
        settled: original - open,
        open,
      };
    })
    .filter((r) => Math.round(r.open * 100) !== 0);
}

/**
 * The items a book reads: Piutang Usaha holds the Retur items too (P293), which
 * lower it, so their movements are turned round: an item's own sign is how its
 * balance moves, not how Piutang Usaha does.
 */
const bookTypes = (book: BookKind): ArItemType[] => (book === "Invoice" ? ["Invoice", "Return"] : [book]);
const bookSign = (type: string) => (type === "Return" ? -1 : 1);

/**
 * Piutang Usaha or Uang Muka Customer over a period, one block per customer
 * (P233): the rollup Buku Piutang states and the items Saldo Piutang lists.
 * Read from the entries, so a past period reads as it stood. No entry reaches
 * the browser until its block is opened (`arBookEntriesPage`).
 */
export async function arBook(book: BookKind, range: PeriodRange, partnerIds: number[] = []): Promise<PartnerBook> {
  const items = await prisma.finArItem.findMany({
    where: { item_type: { in: bookTypes(book) }, item_date: { lte: asDate(range.to) }, ...(partnerIds.length ? { partner_id: { in: partnerIds } } : {}) },
    select: {
      id: true,
      item_type: true,
      partner_id: true,
      item_date: true,
      source_no: true,
      source_doc_id: true,
      scope_doc_id: true,
      partner: { select: { partner_label: true, partner_name: true } },
      source_doc_type: { select: { doc_table: true } },
      scope_doc_type: SCOPE_SELECT,
      entries: {
        where: { entry_date: { lte: asDate(range.to) } },
        select: { event: true, movement: true, entry_date: true },
        orderBy: { id: "asc" },
      },
    },
    orderBy: [{ item_date: "asc" }, { id: "asc" }],
  });
  return foldPartnerBook(
    items.map((i) => ({
      id: i.id,
      partnerId: i.partner_id,
      partnerLabel: i.partner.partner_label,
      partnerName: i.partner.partner_name,
      date: isoDay(i.item_date),
      sourceNo: i.source_no,
      sourceTable: i.source_doc_type.doc_table,
      sourceId: i.source_doc_id,
      scopeTable: i.scope_doc_type?.doc_table ?? null,
      scopeId: i.scope_doc_id,
      entries: i.entries.map((e) => ({ event: e.event, date: isoDay(e.entry_date), movement: bookSign(i.item_type) * e.movement.toNumber() })),
    })),
    "ar",
    book,
    range
  );
}

/** One page of one customer's entries in a book, oldest first. */
export async function arBookEntriesPage(
  book: BookKind,
  partnerId: number,
  range: PeriodRange,
  cursor: BookCursor | null
): Promise<{ entries: BookEntry[]; next: BookCursor | null }> {
  const rows = await prisma.finArLedger.findMany({
    where: {
      item: { partner_id: partnerId, item_type: { in: bookTypes(book) } },
      entry_date: { gte: asDate(range.from), lte: asDate(range.to) },
      ...afterBookCursor(cursor),
    },
    include: {
      item: { select: { item_type: true, source_no: true, source_doc_id: true, source_doc_type: { select: { doc_table: true } }, scope_doc_id: true, scope_doc_type: SCOPE_SELECT } },
      doc_type: { select: { doc_table: true } },
    },
    orderBy: [{ entry_date: "asc" }, { id: "asc" }],
    take: ENTRY_PAGE_SIZE + 1,
  });
  const page = rows.slice(0, ENTRY_PAGE_SIZE);
  const last = page[page.length - 1];
  return {
    entries: page.map((r) => ({
      id: r.id,
      date: isoDay(r.entry_date),
      ledgerNo: r.ledger_no,
      docNo: r.doc_no,
      docTable: r.doc_type.doc_table,
      docId: r.doc_id,
      sourceNo: r.item.source_no,
      sourceTable: r.item.source_doc_type.doc_table,
      sourceId: r.item.source_doc_id,
      scopeTable: r.item.scope_doc_type?.doc_table ?? null,
      scopeId: r.item.scope_doc_id,
      eventText: bookEventText("ar", r.item.item_type === "Return" ? "Return" : book, r.event),
      note: r.note,
      movement: bookSign(r.item.item_type) * r.movement.toNumber(),
    })),
    next: rows.length > ENTRY_PAGE_SIZE ? { date: isoDay(last.entry_date), id: last.id } : null,
  };
}

/** The customers that have ever had an AR item — the report's picker. */
export async function arPartnerOptions(): Promise<{ id: number; label: string; name: string; active: boolean }[]> {
  const rows = await prisma.mPartner.findMany({
    where: { ar_items: { some: {} } },
    orderBy: { partner_label: "asc" },
    select: { id: true, partner_label: true, partner_name: true },
  });
  return rows.map((r) => ({ id: r.id, label: r.partner_label, name: r.partner_name, active: true }));
}

/**
 * Whether every item's stored balance equals the sum of its entries. The
 * stored figure is a convenience; the entries are the record (P72).
 */
export async function arItemsReconcile(partnerId: number | null = null): Promise<boolean> {
  const items = await prisma.finArItem.findMany({
    where: partnerId ? { partner_id: partnerId } : {},
    select: { current_balance: true, entries: { select: { movement: true } } },
  });
  return items.every(
    (i) =>
      Math.round(i.current_balance.toNumber() * 100) ===
      Math.round(i.entries.reduce((a, e) => a + e.movement.toNumber(), 0) * 100)
  );
}

// ------------------------------------------------------ for the Invoice

/**
 * An Uang Muka item as an Invoice reads it (U7, U8): the item, what it is about,
 * the receipt that created it, its original DPP and its balance. Balances only
 * (P116): the PPN of the part used is recalculated from the DPP (P118), and the
 * faktur pajak's NSFP is the tax module's, composed by the page.
 */
export type AdvanceItemForInvoice = {
  id: number;
  arItemNo: string;
  date: string;
  partnerId: number;
  orderId: number | null;
  scopeTable: string | null;
  scopeId: number | null;
  /** The advance bill. */
  sourceNo: string;
  sourceTable: string;
  sourceId: number;
  /** The receipt, from the Create entry. */
  createdByNo: string;
  balance: number;
  /** The balance in base: an Uang Muka used is relieved at its carrying rate (MC13). */
  baseBalance: number;
  /** The DPP it was born at; what posted Invoices used of it is original − balance. */
  original: number;
};

/**
 * Uang Muka items of the orders named with a balance left, or the items named —
 * whatever their balance. `sources` asks by the advance bill, for a refund
 * (P431): the bills named, or every one with a balance left.
 */
export async function advanceItemsForInvoice(
  filter: { orderIds?: number[]; ids?: number[]; scope?: { table: string; ids: number[] }; sources?: { table: string; ids?: number[] } },
  db: Db = prisma
): Promise<AdvanceItemForInvoice[]> {
  const rows = await db.finArItem.findMany({
    where: {
      item_type: "Advance",
      ...(filter.ids
        ? { id: { in: filter.ids } }
        : filter.sources
          ? { source_doc_type: { doc_table: filter.sources.table }, ...(filter.sources.ids ? { source_doc_id: { in: filter.sources.ids } } : { current_balance: { gt: 0 } }) }
          : {
            scope_doc_type: { doc_table: filter.scope?.table ?? "sal_customer_order" },
            scope_doc_id: { in: filter.scope?.ids ?? filter.orderIds ?? [] },
            current_balance: { gt: 0 },
          }),
    },
    include: {
      source_doc_type: { select: { doc_table: true } },
      scope_doc_type: SCOPE_SELECT,
      entries: { where: { event: "Create" }, select: { doc_no: true } },
    },
    orderBy: [{ item_date: "asc" }, { id: "asc" }],
  });
  return rows.map((i) => ({
    id: i.id,
    arItemNo: i.ar_item_no,
    date: isoDay(i.item_date),
    partnerId: i.partner_id,
    ...scopeOf(i),
    sourceNo: i.source_no,
    sourceTable: i.source_doc_type.doc_table,
    sourceId: i.source_doc_id,
    createdByNo: i.entries[0]?.doc_no ?? "",
    balance: i.current_balance.toNumber(),
    baseBalance: i.base_current_balance.toNumber(),
    original: i.original_amount.toNumber(),
  }));
}

// ------------------------------------------------------- for the receipt

/**
 * Locks items' rows for the rest of the transaction, so a posting that reads
 * their balances and then moves them cannot be passed by another (U28).
 */
export async function lockArItems(tx: Prisma.TransactionClient, ids: number[]): Promise<void> {
  for (const id of [...new Set(ids)].sort((a, b) => a - b)) {
    await tx.$queryRaw`SELECT id FROM fin_ar_item WHERE id = ${id} FOR UPDATE`;
  }
}

// ------------------------------------------------------- for the tax module

/** The Uang Muka items a posting created or raised (P133), with the bill each is about. */
export async function advanceItemsReceivedBy(
  db: Db,
  receivedBy: { docTypeId: number; docId: number }
): Promise<{ id: number; arItemNo: string; sourceDocId: number }[]> {
  const rows = await db.finArItem.findMany({
    where: {
      item_type: "Advance",
      entries: { some: { event: { in: ["Create", "AdvanceReceived"] }, doc_type_id: receivedBy.docTypeId, doc_id: receivedBy.docId } },
    },
    select: { id: true, ar_item_no: true, source_doc_id: true },
  });
  return rows.map((r) => ({ id: r.id, arItemNo: r.ar_item_no, sourceDocId: r.source_doc_id }));
}
