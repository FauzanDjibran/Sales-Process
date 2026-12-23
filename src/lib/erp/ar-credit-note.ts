import "server-only";

import { prisma } from "@/lib/prisma";
import type { Prisma } from "@/generated/prisma/client";
import { nextDocumentNumber, taxSeriesPrefix } from "./document-number";
import { formatMoney, formatQty } from "@/lib/format";
import { checkTransactionDate, holdPostingPeriod, PeriodShut } from "./fiscal";
import { PostingDryRun, describeJournalLines, journalNumbersByIds, postJournal, type JournalLineInput, type JournalPreviewResult } from "./journal";
import { lockCustomerOrder } from "./customer-order";
import { creditSourceInvoices, type CreditSourceInvoice } from "./ar-invoice";
import { carryOutDecision, decisionsToCarry, type CarriedDecision } from "./return-decision";
import { receiptNoteNumbersByIds } from "./receipt-note";
import { accountsForItems } from "./item-account";
import { BASE_CURRENCY_LABEL } from "./currency";
import { ArItemOverdrawn, arItemBalances, createArItem } from "./ar-item";
import { fallbackAccounts, postingAccounts } from "./system-settings";
import { taxScale } from "./sales-tax";
import {
  CREDIT_NOTE_HOLDS,
  CREDIT_NOTE_TRANSITIONS,
  creditLine,
  creditNoteIsEditable,
  creditNoteTransitionAllowed,
  type CreditNoteAction,
  type CreditNoteStatus,
} from "./ar-credit-note-workflow";

/**
 * The Credit Note Penjualan module (Claude-ERP.md P292, `Sales-Return-Plan.md`
 * §6): its tables are `fin_ar_credit_note` and `fin_ar_credit_note_line`, and
 * nothing else names them.
 *
 * One Credit Note carries out the Ganti Uang lines of one Open Keputusan Retur
 * that one posted Invoice Penjualan billed (SR41): each line taken whole, its
 * quantity decided there and never typed here, by at most one live note. It
 * reverses the Invoice's own figures by cumulative share, so revenue and PPN
 * Keluaran fall by exactly what the Invoice reported for those goods (P113,
 * `tax_concept.md` §5.3).
 *
 * Posting, under the PO Customer's lock, writes Dr Retur Penjualan · Dr PPN
 * Keluaran / Cr Piutang Usaha, moves what the goods wait with from Penampung
 * Retur Penjualan to HPP (SR37), tells the decision, and creates a **Retur** AR item (P287 SR2): born at the
 * credit's total, an open customer credit (SR11). Posting never lowers the
 * Invoice: only a document that applies the credit does (P330). The Invoice is
 * read through `creditSourceInvoices`.
 */

type Db = Prisma.TransactionClient | typeof prisma;

export type CreditNoteHeaderInput = {
  return_decision_id: number | null;
  invoice_id: number | null;
  credit_date: string;
  customer_return_no: string;
  note: string;
};
export type CreditNoteResult = { ok: true; id: number; creditNo: string } | { ok: false; errors: Record<string, string> };

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const asDate = (d: string) => new Date(`${d}T00:00:00Z`);
const isoDay = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : "");
const text = (v: string | null | undefined) => String(v ?? "").trim() || null;
const units = (n: number) => Math.round(n * 10_000);
const fromUnits = (u: number) => u / 10_000;
const cents = (n: number) => Math.round(n * 100);
const qtyText = formatQty;

async function docTypeId(db: Db, table: string): Promise<number> {
  const row = await db.sysDocType.findFirst({ where: { doc_table: table }, select: { id: true } });
  if (!row) throw new Error(`Jenis dokumen ${table} belum terdaftar. Jalankan db:seed.`);
  return row.id;
}

/** What Credit Notes credit of each Invoice line: live ones (room), or posted ones (the share's `before`). */
async function creditedByLines(db: Db, lineIds: number[], exceptId: number | null, postedOnly: boolean): Promise<Map<number, number>> {
  if (!lineIds.length) return new Map();
  const rows = await db.finArCreditNoteLine.groupBy({
    by: ["invoice_line_id"],
    where: {
      invoice_line_id: { in: lineIds },
      credit_note: { status: postedOnly ? "Posted" : { in: CREDIT_NOTE_HOLDS }, ...(exceptId ? { id: { not: exceptId } } : {}) },
    },
    _sum: { qty: true },
  });
  return new Map(rows.map((r) => [r.invoice_line_id, r._sum?.qty?.toNumber() ?? 0]));
}

/** What live Credit Notes made without a Keputusan Retur credit of each return Receipt Note line (P402). */
async function creditedByReceiptLines(db: Db, lineIds: number[], postedOnly: boolean): Promise<Map<number, number>> {
  if (!lineIds.length) return new Map();
  const rows = await db.finArCreditNoteLine.groupBy({
    by: ["receipt_note_line_id"],
    where: { receipt_note_line_id: { in: lineIds }, credit_note: { return_decision_id: null, status: postedOnly ? "Posted" : { in: CREDIT_NOTE_HOLDS } } },
    _sum: { qty: true },
  });
  return new Map(rows.map((r) => [r.receipt_note_line_id ?? 0, r._sum?.qty?.toNumber() ?? 0]));
}

/**
 * What Credit Notes took of return Receipt Note lines without a decision, for the
 * Keputusan Retur (SR39): those goods no longer wait for one. What a note made
 * from a decision takes is the decision's own to say.
 */
export async function creditedOnReceiptLines(db: Db, lineIds: number[]): Promise<Map<number, { held: number; posted: number }>> {
  const [held, posted] = await Promise.all([creditedByReceiptLines(db, lineIds, false), creditedByReceiptLines(db, lineIds, true)]);
  return new Map([...held].map(([id, q]) => [id, { held: q, posted: posted.get(id) ?? 0 }]));
}

// ---------------------------------------------------------------- options

export type CnSourceLine = CreditSourceInvoice["lines"][number] & {
  /** What other live Credit Notes credit of the line. */
  held: number;
  /** What posted ones credited — where this one's share starts. */
  before: number;
  /** The Ganti Uang line credited on it, and its quantity; null on a note made without a decision. */
  credit: { decisionLineId: number; receiptNoteLineId: number; qty: number } | null;
};
export type CnSource = Omit<CreditSourceInvoice, "lines"> & { lines: CnSourceLine[] };

async function sourceOptions(db: Db, filter: { ids?: number[]; deliveryNoteLineIds?: number[] }, exceptId: number | null): Promise<CnSource[]> {
  const invoices = await creditSourceInvoices(filter, db);
  const ids = invoices.flatMap((i) => i.lines.map((l) => l.id));
  const [held, before] = await Promise.all([creditedByLines(db, ids, exceptId, false), creditedByLines(db, ids, exceptId, true)]);
  return invoices.map((i) => ({ ...i, lines: i.lines.map((l) => ({ ...l, held: held.get(l.id) ?? 0, before: before.get(l.id) ?? 0, credit: null })) }));
}

/** An Open Keputusan Retur as the Credit Note form offers it: each Invoice that billed its Ganti Uang goods, with only those lines. */
export type CnDecision = {
  id: number;
  decisionNo: string;
  decisionDate: string;
  receiptNoteId: number | null;
  rnNo: string;
  customerReturnNo: string | null;
  customerName: string;
  invoices: CnSource[];
};

/** The Ganti Uang lines another live Credit Note already takes: a line goes whole, once (SR41). */
async function takenLines(db: Db, lineIds: number[], exceptId: number | null): Promise<Set<number>> {
  if (!lineIds.length) return new Set();
  const rows = await db.finArCreditNoteLine.findMany({
    where: { return_decision_line_id: { in: lineIds }, credit_note: { status: { in: CREDIT_NOTE_HOLDS }, ...(exceptId ? { id: { not: exceptId } } : {}) } },
    select: { return_decision_line_id: true },
  });
  return new Set(rows.map((r) => r.return_decision_line_id!));
}

async function decisionOptions(db: Db, decisions: CarriedDecision[], exceptId: number | null): Promise<CnDecision[]> {
  const taken = await takenLines(db, decisions.flatMap((d) => d.lines.map((l) => l.id)), exceptId);
  const open = decisions.map((d) => ({ ...d, lines: d.lines.filter((l) => !taken.has(l.id)) }));
  const invoices = await sourceOptions(db, { deliveryNoteLineIds: [...new Set(open.flatMap((d) => d.lines.map((l) => l.deliveryNoteLineId)))] }, exceptId);
  return open.map((d) => {
    const byDn = new Map(d.lines.map((l) => [l.deliveryNoteLineId, l]));
    return {
      id: d.id,
      decisionNo: d.decisionNo,
      decisionDate: d.decisionDate,
      receiptNoteId: d.receiptNoteId,
      rnNo: d.rnNo,
      customerReturnNo: d.customerReturnNo,
      customerName: d.customerName,
      invoices: invoices
        .filter((i) => i.customerId === d.customerId && i.status === "Posted")
        .map((i) => ({
          ...i,
          lines: i.lines.flatMap((l) => {
            const c = byDn.get(l.deliveryNoteLineId);
            return c ? [{ ...l, credit: { decisionLineId: c.id, receiptNoteLineId: c.receiptNoteLineId, qty: c.qty } }] : [];
          }),
        }))
        .filter((i) => i.lines.length),
    };
  });
}

/**
 * Open decisions with money still to give back, or the one a stored Credit Note
 * carries out. A note made before decisions existed names none: it is shown
 * with its Invoice alone, under a decision of id 0.
 */
export async function creditNoteOptions(
  current: { id: number; decisionId: number | null; receiptNoteId: number | null; invoiceId: number } | null = null
): Promise<{ decisions: CnDecision[] }> {
  if (current?.decisionId) return { decisions: await decisionOptions(prisma, await decisionsToCarry({ ids: [current.decisionId] }, ["Refund"]), current.id) };
  if (current) {
    const [invoices, rnNos] = await Promise.all([
      sourceOptions(prisma, { ids: [current.invoiceId] }, current.id),
      receiptNoteNumbersByIds(current.receiptNoteId ? [current.receiptNoteId] : []),
    ]);
    const rnNo = rnNos.get(current.receiptNoteId ?? 0) ?? "";
    return { decisions: [{ id: 0, decisionNo: "", decisionDate: "", receiptNoteId: current.receiptNoteId, rnNo, customerReturnNo: null, customerName: invoices[0]?.customerName ?? "", invoices }] };
  }
  return { decisions: (await decisionOptions(prisma, await decisionsToCarry({ openOnly: true }, ["Refund"]), null)).filter((d) => d.invoices.length) };
}

// ------------------------------------------------------------- validation

type CheckedLine = {
  line_no: number;
  invoice_line_id: number;
  receipt_note_line_id: number;
  return_decision_line_id: number;
  item_id: number;
  qty: number;
  gross_amount: number;
  discount_amount: number;
  dpp_amount: number;
  dpp_other_amount: number;
  ppn_amount: number;
  base_dpp_amount: number;
  base_ppn_amount: number;
};
type Checked = {
  source: CnSource;
  data: {
    receipt_note_id: number | null;
    return_decision_id: number;
    invoice_id: number;
    customer_order_id: number;
    customer_id: number;
    currency_id: number;
    exchange_rate: number;
    is_taxable: boolean;
    credit_date: Date;
    customer_return_no: string | null;
    note: string | null;
    gross_amount: number;
    discount_amount: number;
    dpp_amount: number;
    dpp_other_amount: number;
    ppn_amount: number;
    total_amount: number;
    base_dpp_amount: number;
    base_ppn_amount: number;
    base_total_amount: number;
  };
  lines: CheckedLine[];
};

/** Every rule a Credit Note must satisfy to be saved, and — run again under the lock — to be posted. Its lines follow from the decision and the Invoice. */
export async function checkCreditNote(
  db: Db,
  header: CreditNoteHeaderInput,
  selfId: number | null
): Promise<{ ok: true; c: Checked } | { ok: false; errors: Record<string, string> }> {
  const errors: Record<string, string> = {};
  const decisionId = Number(header.return_decision_id) || null;
  const [found] = decisionId ? await decisionsToCarry({ ids: [decisionId] }, ["Refund"], db) : [];
  if (!decisionId) errors.return_decision_id = "Pilih Keputusan Retur.";
  else if (!found) errors.return_decision_id = "Keputusan ini tidak punya barang yang diganti uang.";
  else if (found.status !== "Open") errors.return_decision_id = "Keputusan Retur harus berstatus Open.";
  const decision = found ? (await decisionOptions(db, [found], selfId))[0] : undefined;
  const invoiceId = Number(header.invoice_id) || null;
  const source = decision?.invoices.find((i) => i.id === invoiceId);
  if (!invoiceId) errors.invoice_id = "Pilih Invoice Penjualan.";
  else if (decision && !source) errors.invoice_id = "Tidak ada barang Ganti Uang dari keputusan ini di Invoice itu, atau sudah ada Credit Note-nya.";

  const date = String(header.credit_date ?? "").trim();
  if (!DAY.test(date)) errors.credit_date = "Tanggal wajib diisi.";
  else if (source && date < source.invoiceDate) errors.credit_date = "Tidak boleh sebelum tanggal Invoice.";
  else if (decision && date < decision.decisionDate) errors.credit_date = "Tidak boleh sebelum tanggal Keputusan Retur.";

  const scale = taxScale(source?.currency);
  const out: CheckedLine[] = [];
  for (const inv of source?.lines ?? []) {
    const c = inv.credit!;
    const room = fromUnits(units(inv.returnedAfter) - units(inv.held));
    if (units(c.qty) > units(room)) {
      errors._lines = `${inv.itemLabel}: hanya ${qtyText(room)} ${inv.uomLabel} yang kembali dan belum dikredit di Invoice ini.`;
      continue;
    }
    const f = creditLine(inv, inv.before, c.qty, scale);
    out.push({
      line_no: out.length + 1,
      invoice_line_id: inv.id,
      receipt_note_line_id: c.receiptNoteLineId,
      return_decision_line_id: c.decisionLineId,
      item_id: inv.itemId,
      qty: c.qty,
      gross_amount: f.gross,
      discount_amount: f.discount,
      dpp_amount: f.dpp,
      dpp_other_amount: f.dppOther,
      ppn_amount: f.ppn,
      base_dpp_amount: f.baseDpp,
      base_ppn_amount: f.basePpn,
    });
  }
  if (Object.keys(errors).length || !source || !decision) return { ok: false, errors };
  const sum = (k: keyof CheckedLine) => out.reduce((a, l) => a + cents(l[k] as number), 0) / 100;
  const dpp = sum("dpp_amount");
  const ppn = sum("ppn_amount");
  const baseDpp = sum("base_dpp_amount");
  const basePpn = sum("base_ppn_amount");
  return {
    ok: true,
    c: {
      source,
      data: {
        receipt_note_id: decision.receiptNoteId,
        return_decision_id: decision.id,
        invoice_id: source.id,
        customer_order_id: source.customerOrderId,
        customer_id: source.customerId,
        currency_id: source.currencyId,
        exchange_rate: source.exchangeRate,
        is_taxable: source.isTaxable,
        credit_date: asDate(date),
        customer_return_no: text(header.customer_return_no),
        note: text(header.note),
        gross_amount: sum("gross_amount"),
        discount_amount: sum("discount_amount"),
        dpp_amount: dpp,
        dpp_other_amount: sum("dpp_other_amount"),
        ppn_amount: ppn,
        total_amount: (cents(dpp) + cents(ppn)) / 100,
        base_dpp_amount: baseDpp,
        base_ppn_amount: basePpn,
        base_total_amount: (cents(baseDpp) + cents(basePpn)) / 100,
      },
      lines: out,
    },
  };
}

// ------------------------------------------------------------------ writes

async function nextCreditNo(db: Db, date: Date, isTaxable: boolean): Promise<string> {
  return nextDocumentNumber(taxSeriesPrefix("CNS", isTaxable), date, async (series) => {
    const row = await db.finArCreditNote.findFirst({ where: { credit_no: { startsWith: series } }, orderBy: { id: "desc" }, select: { credit_no: true } });
    return row?.credit_no ?? null;
  });
}

async function audit(db: Db, id: number, action: "TAMBAH" | "UPDATE", event: string, by: number) {
  await db.auditLog.create({ data: { entity_key: "fin_ar_credit_note", row_id: id, action, event, by } });
}

/** A Draft made before Keputusan Retur existed can only be cancelled: its goods are decided there first. */
const NO_DECISION = "Credit Note ini dibuat sebelum ada Keputusan Retur. Batalkan, lalu putuskan barangnya di Penjualan › Keputusan Retur.";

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
    if (e instanceof ArItemOverdrawn) return { ok: false, errors: { _form: e.message } };
    if (e instanceof PostingDryRun) return { ok: true, journal: e.lines } as T;
    throw e;
  }
}

/** The PO Customer an Invoice was drawn on — the lock every document on it takes. */
async function lockOf(db: Db, invoiceId: number | null): Promise<number | null> {
  if (!invoiceId) return null;
  const [i] = await creditSourceInvoices({ ids: [invoiceId] }, db);
  return i?.customerOrderId ?? null;
}

export async function createCreditNote(header: CreditNoteHeaderInput, actorId: number): Promise<CreditNoteResult> {
  return refusable(async () => {
    const made = await prisma.$transaction(async (tx) => {
      const co = await lockOf(tx, Number(header.invoice_id) || null);
      if (co) await lockCustomerOrder(tx, co);
      const r = await checkCreditNote(tx, header, null);
      if (!r.ok) throw new Refused(r.errors);
      const row = await tx.finArCreditNote.create({
        data: {
          ...r.c.data,
          credit_no: await nextCreditNo(tx, r.c.data.credit_date, r.c.data.is_taxable),
          created_by: actorId,
          lines: { create: r.c.lines },
        },
      });
      await audit(tx, row.id, "TAMBAH", "create", actorId);
      return row;
    });
    return { ok: true as const, id: made.id, creditNo: made.credit_no };
  });
}

export async function updateCreditNote(id: number, header: CreditNoteHeaderInput, actorId: number): Promise<CreditNoteResult> {
  const current = await prisma.finArCreditNote.findUnique({ where: { id }, select: { status: true, credit_no: true, return_decision_id: true, invoice_id: true, customer_order_id: true } });
  if (!current) return { ok: false, errors: { _form: "Credit Note tidak ditemukan." } };
  if (!creditNoteIsEditable(current.status as CreditNoteStatus)) return { ok: false, errors: { _form: "Credit Note yang sudah diposting atau dibatalkan tidak dapat diubah." } };
  if (!current.return_decision_id) return { ok: false, errors: { _form: NO_DECISION } };
  if (Number(header.invoice_id) !== current.invoice_id || Number(header.return_decision_id) !== current.return_decision_id) {
    return { ok: false, errors: { invoice_id: "Keputusan Retur dan Invoice tidak dapat diganti. Buat Credit Note baru." } };
  }
  return refusable(async () => {
    await prisma.$transaction(async (tx) => {
      await lockCustomerOrder(tx, current.customer_order_id);
      const r = await checkCreditNote(tx, header, id);
      if (!r.ok) throw new Refused(r.errors);
      const done = await tx.finArCreditNote.updateMany({ where: { id, status: "Draft" }, data: { ...r.c.data, updated_by: actorId } });
      if (done.count !== 1) throw new Refused({ _form: "Credit Note berubah saat diproses. Muat ulang halaman." });
      await tx.finArCreditNoteLine.deleteMany({ where: { credit_note_id: id } });
      await tx.finArCreditNoteLine.createMany({ data: r.c.lines.map((l) => ({ ...l, credit_note_id: id })) });
      await audit(tx, id, "UPDATE", "update", actorId);
    });
    return { ok: true as const, id, creditNo: current.credit_no };
  });
}

type Stored = Prisma.FinArCreditNoteGetPayload<{ include: { lines: true } }>;

function headerOf(n: Stored): CreditNoteHeaderInput {
  return {
    return_decision_id: n.return_decision_id,
    invoice_id: n.invoice_id,
    credit_date: isoDay(n.credit_date),
    customer_return_no: n.customer_return_no ?? "",
    note: n.note ?? "",
  };
}

// --------------------------------------------------------------- lifecycle

export type CreditNoteTransitionResult = { ok: true; journal?: JournalLineInput[] } | { ok: false; errors: Record<string, string> };

/** The journal Posting would write now — Posting run as a dry run and rolled back (P103). */
export async function creditNotePreview(id: number, actorId: number): Promise<JournalPreviewResult> {
  const r = await transitionCreditNote(id, "post", actorId, undefined, { dryRun: true });
  if (!r.ok) return r;
  return { ok: true, lines: await describeJournalLines(r.journal ?? []) };
}

/**
 * Runs one lifecycle step. **Posting**, under the PO Customer's lock: checks
 * the stored note again — its figures worked out anew after what other posted
 * Credit Notes took (P112) — creates the Retur item at its total and base, left
 * open whole, then posts the journal at the same base.
 */
export async function transitionCreditNote(
  id: number,
  action: CreditNoteAction,
  actorId: number,
  reason?: string,
  options: { dryRun?: boolean } = {}
): Promise<CreditNoteTransitionResult> {
  const n = await prisma.finArCreditNote.findUnique({ where: { id }, include: { lines: true } });
  if (!n) return { ok: false, errors: { _form: "Credit Note tidak ditemukan." } };
  const t = CREDIT_NOTE_TRANSITIONS[action];
  if (!creditNoteTransitionAllowed(action, n.status as CreditNoteStatus)) {
    return { ok: false, errors: { _form: `Credit Note berstatus ini tidak dapat di-${t.label.toLowerCase()}.` } };
  }
  const moved = "Credit Note berubah saat diproses. Muat ulang halaman.";
  if (action === "cancel") {
    const why = String(reason ?? "").trim();
    if (!why) return { ok: false, errors: { reason: "Alasan wajib diisi." } };
    await prisma.$transaction(async (tx) => {
      const done = await tx.finArCreditNote.updateMany({ where: { id, status: "Draft" }, data: { status: "Cancelled", cancel_reason: why, updated_by: actorId } });
      if (done.count !== 1) throw new Error(moved);
      await audit(tx, id, "UPDATE", "cancel", actorId);
    });
    return { ok: true };
  }

  const period = await checkTransactionDate(isoDay(n.credit_date));
  if (!period.ok) return { ok: false, errors: { _form: period.message } };
  return refusable(async () => {
    await prisma.$transaction(async (tx) => {
      await holdPostingPeriod(tx, isoDay(n.credit_date));
      const journalLines = await postStoredCreditNote(tx, n, actorId);
      if (options.dryRun) throw new PostingDryRun(journalLines);
    });
    return { ok: true as const };
  });
}

/**
 * Posts a stored Draft inside the caller's transaction, the period already
 * held: the figures worked out anew under the PO Customer's lock, the Retur
 * item, the journal. Returns the journal's lines.
 */
async function postStoredCreditNote(tx: Prisma.TransactionClient, n: Stored, actorId: number): Promise<JournalLineInput[]> {
  const id = n.id;
  const moved = "Credit Note berubah saat diproses. Muat ulang halaman.";
  await lockCustomerOrder(tx, n.customer_order_id);
  if (!n.return_decision_id) throw new Refused({ _form: NO_DECISION });
  const r = await checkCreditNote(tx, headerOf(n), id);
  if (!r.ok) {
    const first = Object.entries(r.errors).find(([k]) => !k.startsWith("_"))?.[1] ?? Object.values(r.errors)[0];
    throw new Refused({ _form: `Belum bisa diposting: ${first}` });
  }
  const f = r.c.data;
  const keys = ["receivable_account", "sales_return_account", ...(f.ppn_amount > 0 ? (["output_vat_account"] as const) : [])] as const;
  const mapped = await postingAccounts(keys);
  if (!mapped.ok) throw new Refused({ _form: `Lengkapi Account Mapping dulu: ${mapped.missing.join(", ")}.` });
  const ids = mapped.ids as Record<string, number>;

  const done = await tx.finArCreditNote.updateMany({ where: { id, status: "Draft" }, data: { ...f, status: "Posted", updated_by: actorId } });
  if (done.count !== 1) throw new Refused({ _form: moved });
  await tx.finArCreditNoteLine.deleteMany({ where: { credit_note_id: id } });
  await tx.finArCreditNoteLine.createMany({ data: r.c.lines.map((l) => ({ ...l, credit_note_id: id })) });

  // The Retur item at the credit's total: open customer credit (SR11).
  const typeId = await docTypeId(tx, "fin_ar_credit_note");
  const doc = { docTypeId: typeId, docId: id, no: n.credit_no };
  const date = isoDay(f.credit_date);
  const returnItem = await createArItem(tx, {
    type: "Return",
    partnerId: f.customer_id,
    currencyId: f.currency_id,
    date,
    source: doc,
    createdBy: doc,
    scope: { docTypeId: await docTypeId(tx, "sal_customer_order"), docId: f.customer_order_id },
    amount: f.total_amount,
    base: f.base_total_amount,
    note: `Credit Note ${n.credit_no} atas ${r.c.source.invoiceNo}`,
    actorId,
  });
  // The goods stop waiting: what they wait with becomes the HPP the refund reverses (SR37).
  const { released } = await carryOutDecision(tx, n.return_decision_id, new Map(r.c.lines.map((l) => [l.return_decision_line_id, l.qty])), actorId);
  const cur = r.c.source.currency;
  const fmtQty = r.c.lines.map((l) => {
    const s = r.c.source.lines.find((x) => x.id === l.invoice_line_id)!;
    return `${s.itemLabel} ${qtyText(l.qty)} ${s.uomLabel}`;
  });
  const line = (accountId: number, debit: number, credit: number, base: number, description: string, partnerId: number | null = null): JournalLineInput => ({
    accountId,
    partnerId,
    currencyId: f.currency_id,
    rate: f.exchange_rate,
    debit,
    credit,
    baseAmount: base,
    description,
  });
  const journalLines: JournalLineInput[] = [
    line(ids.sales_return_account, f.dpp_amount, 0, f.base_dpp_amount, `Retur penjualan ${fmtQty.join(", ")} (${r.c.source.invoiceNo})`),
    ...(f.ppn_amount > 0 ? [line(ids.output_vat_account, f.ppn_amount, 0, f.base_ppn_amount, `PPN atas retur — ${n.credit_no}`)] : []),
    line(ids.receivable_account, 0, f.total_amount, f.base_total_amount, `Piutang turun — ${n.credit_no} atas ${r.c.source.invoiceNo}`, f.customer_id),
    ...(await costReversed(tx, r.c, released)),
  ];
  const journal = await postJournal(tx, {
    description: `${n.credit_no} · Credit Note ${r.c.source.invoiceNo} — ${r.c.source.customerName} (${formatMoney(f.total_amount, cur)})`,
    sourceDocTypeId: typeId,
    sourceDocId: id,
    postingDate: f.credit_date,
    actorId,
    lines: journalLines,
  });
  await tx.finArCreditNote.update({ where: { id }, data: { journal_id: journal.id, ar_item_id: returnItem } });
  await audit(tx, id, "UPDATE", "post", actorId);
  return journalLines;
}

/** Dr Penampung Retur Penjualan / Cr HPP per line, in rupiah: nothing for goods that never waited there. */
async function costReversed(tx: Prisma.TransactionClient, c: Checked, released: Map<number, number | null>): Promise<JournalLineInput[]> {
  const waiting = c.lines.map((l) => ({ l, value: released.get(l.return_decision_line_id) ?? 0 })).filter((x) => x.value > 0);
  if (!waiting.length) return [];
  const fallback = await fallbackAccounts(["cogs_account", "return_holding_account"] as const);
  const byItem = await accountsForItems([...new Set(waiting.map((x) => x.l.item_id))]);
  const cogsOf = (itemId: number) => byItem.get(itemId)?.cogs ?? fallback.cogs_account;
  const missing = [!fallback.return_holding_account && "Account Penampung Retur Penjualan", waiting.some((x) => !cogsOf(x.l.item_id)) && "Account HPP"].filter(Boolean);
  if (missing.length) throw new Refused({ _form: `Lengkapi Account Mapping atau Account Kategori Item dulu: ${missing.join(", ")}.` });
  const base = await tx.refCurrency.findFirstOrThrow({ where: { currency_label: BASE_CURRENCY_LABEL }, select: { id: true } });
  return waiting.flatMap(({ l, value }) => {
    const s = c.source.lines.find((x) => x.id === l.invoice_line_id)!;
    const what = `${s.itemLabel} · ${qtyText(l.qty)} ${s.uomLabel}`;
    return [
      { accountId: fallback.return_holding_account!, partnerId: c.data.customer_id, currencyId: base.id, rate: 1, debit: value, credit: 0, description: `Diganti uang ${what}` },
      { accountId: cogsOf(l.item_id)!, currencyId: base.id, rate: 1, debit: 0, credit: value, description: `HPP dibalik ${what}` },
    ];
  });
}

/** Why a Keputusan Retur may not be closed yet, or null: a Credit Note on it is still Draft. Handed to its Tutup by the action. */
export async function liveDecisionCreditRefusal(tx: Prisma.TransactionClient, decisionId: number): Promise<string | null> {
  const live = await tx.finArCreditNote.findMany({ where: { return_decision_id: decisionId, status: "Draft" }, orderBy: { id: "asc" }, select: { credit_no: true } });
  return live.length ? `Masih ada Credit Note Draft: ${live.map((n) => n.credit_no).join(", ")}. Posting atau batalkan dulu.` : null;
}

// ------------------------------------------------------------------- reads

/** The Credit Notes made from a Keputusan Retur, for its own page. */
export async function decisionCreditNotes(decisionId: number): Promise<{ id: number; creditNo: string; creditDate: string; status: CreditNoteStatus }[]> {
  const rows = await prisma.finArCreditNote.findMany({ where: { return_decision_id: decisionId }, orderBy: [{ credit_date: "asc" }, { id: "asc" }] });
  return rows.map((r) => ({ id: r.id, creditNo: r.credit_no, creditDate: isoDay(r.credit_date), status: r.status as CreditNoteStatus }));
}


export type CreditNoteListRow = {
  id: number;
  creditNo: string;
  creditDate: string;
  status: CreditNoteStatus;
  invoiceId: number;
  invoiceNo: string;
  customerLabel: string;
  customerName: string;
  currency: string;
  total: number;
  lines: number;
};

export async function listCreditNotes(): Promise<CreditNoteListRow[]> {
  const rows = await prisma.finArCreditNote.findMany({
    orderBy: [{ credit_date: "desc" }, { id: "desc" }],
    include: { customer: true, currency: true, invoice: { select: { invoice_no: true } }, _count: { select: { lines: true } } },
  });
  return rows.map((r) => ({
    id: r.id,
    creditNo: r.credit_no,
    creditDate: isoDay(r.credit_date),
    status: r.status as CreditNoteStatus,
    invoiceId: r.invoice_id,
    invoiceNo: r.invoice.invoice_no,
    customerLabel: r.customer.partner_label,
    customerName: r.customer.partner_name,
    currency: r.currency.currency_label,
    total: r.total_amount.toNumber(),
    lines: r._count.lines,
  }));
}

export type CreditNoteView = {
  id: number;
  creditNo: string;
  status: CreditNoteStatus;
  header: CreditNoteHeaderInput;
  receiptNoteId: number | null;
  /** As stored — final once posted. */
  lines: { invoiceLineId: number; qty: number; dpp: number; ppn: number }[];
  dpp: number;
  ppn: number;
  total: number;
  /** What is left of its Retur item: customer credit not yet used or refunded. */
  openCredit: number;
  journalId: number | null;
  journalNo: string | null;
  cancelReason: string | null;
};

export async function getCreditNote(id: number): Promise<CreditNoteView | null> {
  const n = await prisma.finArCreditNote.findUnique({ where: { id }, include: { lines: true } });
  if (!n) return null;
  return {
    id: n.id,
    creditNo: n.credit_no,
    status: n.status as CreditNoteStatus,
    header: headerOf(n),
    receiptNoteId: n.receipt_note_id,
    lines: [...n.lines].sort((a, b) => a.line_no - b.line_no).map((l) => ({ invoiceLineId: l.invoice_line_id, qty: l.qty.toNumber(), dpp: l.dpp_amount.toNumber(), ppn: l.ppn_amount.toNumber() })),
    dpp: n.dpp_amount.toNumber(),
    ppn: n.ppn_amount.toNumber(),
    total: n.total_amount.toNumber(),
    openCredit: n.ar_item_id ? ((await arItemBalances(prisma, [n.ar_item_id])).get(n.ar_item_id)?.balance ?? 0) : 0,
    journalId: n.journal_id,
    journalNo: n.journal_id ? ((await journalNumbersByIds([n.journal_id])).get(n.journal_id) ?? null) : null,
    cancelReason: n.cancel_reason,
  };
}

/**
 * What posted Credit Notes credited of each Invoice — DPP, PPN and DPP per
 * Invoice line — for the receipt, which settles the Invoice net of them (P293).
 */
export async function postedCreditsByInvoices(db: Db, invoiceIds: number[]): Promise<Map<number, { dpp: number; ppn: number; lineDpp: Map<number, number> }>> {
  const out = new Map<number, { dpp: number; ppn: number; lineDpp: Map<number, number> }>();
  if (!invoiceIds.length) return out;
  const notes = await db.finArCreditNote.findMany({ where: { invoice_id: { in: invoiceIds }, status: "Posted" }, include: { lines: true } });
  for (const n of notes) {
    const c = out.get(n.invoice_id) ?? { dpp: 0, ppn: 0, lineDpp: new Map<number, number>() };
    c.dpp += n.dpp_amount.toNumber();
    c.ppn += n.ppn_amount.toNumber();
    for (const l of n.lines) c.lineDpp.set(l.invoice_line_id, (c.lineDpp.get(l.invoice_line_id) ?? 0) + l.dpp_amount.toNumber());
    out.set(n.invoice_id, c);
  }
  return out;
}

/**
 * A posted Credit Note as the refund reads it (P295, SR10): what is left of its
 * Retur item is customer credit the company may pay back. `total` is what the
 * credit came to after Invoices used it (paid + balance), so a refund's share
 * reads like any bill's; the paid amount is held by the item (P214).
 */
export type RefundableCreditNote = {
  id: number;
  creditNo: string;
  creditDate: string;
  status: CreditNoteStatus;
  customerId: number;
  invoiceNo: string;
  customerLabel: string;
  customerName: string;
  currencyId: number;
  arItemId: number;
  total: number;
  paid: number;
  currency: string;
};

/** Posted Credit Notes with credit left (`openOnly`), or the ones named. */
export async function refundableCreditNotes(filter: { ids?: number[]; openOnly?: boolean }, db: Db = prisma): Promise<RefundableCreditNote[]> {
  const notes = await db.finArCreditNote.findMany({
    where: { status: "Posted", ar_item_id: { not: null }, ...(filter.ids ? { id: { in: filter.ids } } : {}) },
    include: { currency: true, customer: true, invoice: { select: { invoice_no: true } } },
    orderBy: [{ credit_date: "asc" }, { id: "asc" }],
  });
  const items = await arItemBalances(db, notes.map((n) => n.ar_item_id!));
  return notes
    .map((n) => {
      const i = items.get(n.ar_item_id!)!;
      const paid = i.paid;
      return {
        id: n.id,
        creditNo: n.credit_no,
        creditDate: isoDay(n.credit_date),
        status: n.status as CreditNoteStatus,
        customerId: n.customer_id,
        invoiceNo: n.invoice.invoice_no,
        customerLabel: n.customer.partner_label,
        customerName: n.customer.partner_name,
        currencyId: n.currency_id,
        arItemId: n.ar_item_id!,
        total: (cents(paid) + cents(i.balance)) / 100,
        paid,
        currency: n.currency.currency_label,
      };
    })
    .filter((n) => !filter.openOnly || n.total > n.paid);
}

/** Credit Note numbers by id, for the audit panel. */
export async function creditNoteNumbersByIds(ids: number[]): Promise<Map<number, string>> {
  const rows = await prisma.finArCreditNote.findMany({ where: { id: { in: ids } }, select: { id: true, credit_no: true } });
  return new Map(rows.map((r) => [r.id, r.credit_no]));
}
