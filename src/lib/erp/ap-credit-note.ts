import "server-only";

import { prisma } from "@/lib/prisma";
import type { Prisma } from "@/generated/prisma/client";
import { nextDocumentNumber, taxSeriesPrefix } from "./document-number";
import { formatMoney, formatQty } from "@/lib/format";
import { checkTransactionDate, holdPostingPeriod, PeriodShut } from "./fiscal";
import { PostingDryRun, describeJournalLines, journalNumbersByIds, postJournal, type JournalLineInput, type JournalPreviewResult } from "./journal";
import { lockPurchaseOrder } from "./purchase-order";
import { creditSourcePurchaseInvoices, type CreditSourcePurchaseInvoice } from "./ap-invoice";
import { ApItemOverdrawn, apItemBalances, createApItem } from "./ap-item";
import { postingAccounts } from "./system-settings";
import { taxScale } from "./sales-tax";
import { roundBase } from "./fx";
import { cumulativeShare } from "./receipt-note-workflow";
import { creditLine } from "./ar-credit-note-workflow";
import {
  CREDIT_NOTE_HOLDS,
  PURCHASE_CREDIT_NOTE_TRANSITIONS,
  creditNoteIsEditable,
  creditedPph,
  purchaseCreditNoteTransitionAllowed,
  type CreditNoteAction,
  type CreditNoteStatus,
} from "./ap-credit-note-workflow";

/**
 * The Credit Note Pembelian module (Claude-ERP.md P393, `Purchase-Return-Plan.md`
 * §6, PD1): its tables are `fin_ap_credit_note` and `fin_ap_credit_note_line`,
 * and nothing else names them. The Credit Note Penjualan (`ar-credit-note.ts`)
 * with the roles reversed.
 *
 * One Credit Note credits one posted Invoice Pembelian for goods sent back to
 * the supplier after they were billed: each line a quantity of an Invoice line,
 * never more than was sent back of it beyond what the Invoice was billed net of
 * (P392), less what other live Credit Notes credit. Its figures are cumulative
 * shares of the Invoice line's own (P112); its PPh the PPh on the net DPP
 * credited, telescoped per Jenis PPh so the credits add up to what was withheld.
 *
 * Posting, under the Purchase Order's lock, writes Dr Hutang Usaha · Dr Hutang
 * PPh / Cr Barang Diterima Belum Ditagih · Cr PPN Masukan and a **Retur** AP
 * item at the credit's total: an open supplier credit that never lowers the
 * Invoice by itself (P330).
 */

type Db = Prisma.TransactionClient | typeof prisma;

export type PurchaseCreditNoteHeaderInput = {
  invoice_id: number | null;
  credit_date: string;
  supplier_return_no: string;
  note: string;
};
export type PurchaseCreditNoteLineInput = { invoice_line_id: number | null; qty: number | string };
export type PurchaseCreditNoteResult = { ok: true; id: number; creditNo: string } | { ok: false; errors: Record<string, string> };

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const asDate = (d: string) => new Date(`${d}T00:00:00Z`);
const isoDay = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : "");
const lineKey = (i: number, f: string) => `lines.${i}.${f}`;
const text = (v: string | null | undefined) => String(v ?? "").trim() || null;
// Invoice Pembelian lines carry six decimals (a weighed receipt, P320); a typed credit four, its rest six (P359).
const units = (n: number) => Math.round(n * 1e6);
const fromUnits = (u: number) => u / 1e6;
const cents = (n: number) => Math.round(n * 100);
const qtyText = formatQty;

async function docTypeId(db: Db, table: string): Promise<number> {
  const row = await db.sysDocType.findFirst({ where: { doc_table: table }, select: { id: true } });
  if (!row) throw new Error(`Jenis dokumen ${table} belum terdaftar. Jalankan db:seed.`);
  return row.id;
}

/** What Credit Notes credit of each Invoice line: live ones (room), or posted ones (the share's `before`, and their net DPP). */
async function creditedByLines(db: Db, lineIds: number[], exceptId: number | null, postedOnly: boolean): Promise<Map<number, { qty: number; net: number }>> {
  if (!lineIds.length) return new Map();
  const rows = await db.finApCreditNoteLine.groupBy({
    by: ["invoice_line_id"],
    where: {
      invoice_line_id: { in: lineIds },
      credit_note: { status: postedOnly ? "Posted" : { in: CREDIT_NOTE_HOLDS }, ...(exceptId ? { id: { not: exceptId } } : {}) },
    },
    _sum: { qty: true, net_dpp_amount: true },
  });
  return new Map(rows.map((r) => [r.invoice_line_id, { qty: r._sum?.qty?.toNumber() ?? 0, net: r._sum?.net_dpp_amount?.toNumber() ?? 0 }]));
}

// ---------------------------------------------------------------- options

export type PcnSourceLine = CreditSourcePurchaseInvoice["lines"][number] & {
  /** What other live Credit Notes credit of the line. */
  held: number;
  /** What posted ones credited — where this one's share starts — and their net DPP. */
  before: number;
  netBefore: number;
};
export type PcnSource = Omit<CreditSourcePurchaseInvoice, "lines"> & { lines: PcnSourceLine[] };

async function sourceOptions(db: Db, filter: { ids?: number[]; withReturns?: boolean }, exceptId: number | null): Promise<PcnSource[]> {
  const invoices = await creditSourcePurchaseInvoices(filter, db);
  const ids = invoices.flatMap((i) => i.lines.map((l) => l.id));
  const [held, before] = await Promise.all([creditedByLines(db, ids, exceptId, false), creditedByLines(db, ids, exceptId, true)]);
  return invoices.map((i) => ({
    ...i,
    lines: i.lines.map((l) => ({ ...l, held: held.get(l.id)?.qty ?? 0, before: before.get(l.id)?.qty ?? 0, netBefore: before.get(l.id)?.net ?? 0 })),
  }));
}

const roomOf = (l: PcnSourceLine) => fromUnits(Math.max(0, units(l.returnedAfter) - units(l.held)));

/** Posted Invoices with something left to credit, or the one a stored Credit Note names. */
export async function purchaseCreditNoteOptions(current: { id: number; invoiceId: number } | null = null): Promise<{ invoices: PcnSource[] }> {
  if (current) return { invoices: await sourceOptions(prisma, { ids: [current.invoiceId] }, current.id) };
  const all = await sourceOptions(prisma, { withReturns: true }, null);
  return { invoices: all.filter((i) => i.lines.some((l) => roomOf(l) > 0)) };
}

// ------------------------------------------------------------- validation

type CheckedLine = {
  line_no: number;
  invoice_line_id: number;
  item_id: number;
  qty: number;
  dpp_amount: number;
  net_dpp_amount: number;
  dpp_other_amount: number;
  ppn_amount: number;
  base_dpp_amount: number;
  base_ppn_amount: number;
};
type Checked = {
  source: PcnSource;
  data: {
    invoice_id: number;
    purchase_order_id: number;
    supplier_id: number;
    currency_id: number;
    exchange_rate: number;
    is_taxable: boolean;
    credit_date: Date;
    supplier_return_no: string | null;
    note: string | null;
    dpp_amount: number;
    dpp_other_amount: number;
    ppn_amount: number;
    pph_amount: number;
    total_amount: number;
    base_dpp_amount: number;
    base_ppn_amount: number;
    base_pph_amount: number;
    base_total_amount: number;
  };
  lines: CheckedLine[];
  /** The PPh given back per Jenis PPh (its id), with its base. */
  pph: { key: string; amount: number; base: number }[];
};

/** Every rule a Credit Note Pembelian must satisfy to be saved, and — run again under the lock — to be posted. */
export async function checkPurchaseCreditNote(
  db: Db,
  header: PurchaseCreditNoteHeaderInput,
  lines: PurchaseCreditNoteLineInput[],
  selfId: number | null
): Promise<{ ok: true; c: Checked } | { ok: false; errors: Record<string, string> }> {
  const errors: Record<string, string> = {};
  const invoiceId = Number(header.invoice_id) || null;
  const source = invoiceId ? (await sourceOptions(db, { ids: [invoiceId] }, selfId))[0] : undefined;
  if (!invoiceId) errors.invoice_id = "Pilih Invoice Pembelian.";
  else if (!source) errors.invoice_id = "Invoice Pembelian tidak ditemukan.";
  else if (source.status !== "Posted") errors.invoice_id = "Invoice Pembelian harus sudah diposting.";

  const date = String(header.credit_date ?? "").trim();
  if (!DAY.test(date)) errors.credit_date = "Tanggal wajib diisi.";
  else if (source && date < source.invoiceDate) errors.credit_date = "Tidak boleh sebelum tanggal Invoice.";

  const raw = Array.isArray(lines) ? lines : [];
  if (!raw.length) errors._lines = "Tambahkan minimal satu baris.";
  const byId = new Map((source?.lines ?? []).map((l) => [l.id, l]));
  const scale = taxScale(source?.currency);
  const seen = new Set<number>();
  const out: CheckedLine[] = [];
  for (const [i, l] of raw.entries()) {
    const inv = byId.get(Number(l.invoice_line_id) || 0);
    if (!inv) {
      if (source) errors[lineKey(i, "invoice_line_id")] = "Baris bukan bagian Invoice ini.";
      continue;
    }
    if (seen.has(inv.id)) {
      errors[lineKey(i, "invoice_line_id")] = `${inv.itemLabel} dipilih lebih dari sekali.`;
      continue;
    }
    seen.add(inv.id);
    const qty = Number(String(l.qty ?? "").replace(",", "."));
    const room = roomOf(inv);
    const takesRest = units(qty) === units(room);
    if (!Number.isFinite(qty) || !(qty > 0)) errors[lineKey(i, "qty")] = "Isi jumlah lebih dari 0.";
    else if (!takesRest && Math.abs(qty * 10_000 - Math.round(qty * 10_000)) > 1e-6) errors[lineKey(i, "qty")] = "Paling banyak 4 angka desimal.";
    else if (units(qty) > units(room)) errors[lineKey(i, "qty")] = `Melebihi barang yang dikirim balik dan belum dikredit (${qtyText(room)} ${inv.uomLabel}).`;
    else {
      const q = fromUnits(units(qty));
      // shortcut: GR/IR is relieved here by the Invoice line's share and at the return by the receipt's (P385); a weighed line whose base / PO-unit ratio is not exact may leave Rp1 — reconcile per line if it ever shows.
      const f = creditLine({ ...inv, gross: 0, discount: 0 }, inv.before, q, scale);
      out.push({
        line_no: out.length + 1,
        invoice_line_id: inv.id,
        item_id: inv.itemId,
        qty: q,
        dpp_amount: f.dpp,
        net_dpp_amount: cumulativeShare(inv.netDpp, inv.qty, inv.before, q, scale),
        dpp_other_amount: f.dppOther,
        ppn_amount: f.ppn,
        base_dpp_amount: f.baseDpp,
        base_ppn_amount: f.basePpn,
      });
    }
  }
  if (!errors._lines && Object.keys(errors).some((k) => k.startsWith("lines."))) errors._lines = "Ada baris yang perlu diperbaiki.";
  if (Object.keys(errors).length || !source) return { ok: false, errors };

  // PPh per Jenis PPh, telescoped over everything posted Credit Notes gave back of it.
  const groups = new Map<string, { rate: number; before: number; net: number }>();
  for (const l of out) {
    const inv = byId.get(l.invoice_line_id)!;
    if (!inv.withholdingKey || !inv.withholdingRate) continue;
    const g = groups.get(inv.withholdingKey) ?? { rate: inv.withholdingRate, before: 0, net: 0 };
    g.net += l.net_dpp_amount;
    groups.set(inv.withholdingKey, g);
  }
  for (const inv of source.lines) {
    const g = inv.withholdingKey ? groups.get(inv.withholdingKey) : undefined;
    if (g) g.before += inv.netBefore;
  }
  const pph = [...groups.entries()]
    .map(([key, g]) => {
      const amount = creditedPph(g.rate, g.before, g.net, scale);
      return { key, amount, base: roundBase(amount * source.exchangeRate) };
    })
    .filter((p) => p.amount > 0);

  const sum = (k: keyof CheckedLine) => out.reduce((a, l) => a + cents(l[k] as number), 0) / 100;
  const dpp = sum("dpp_amount");
  const ppn = sum("ppn_amount");
  const pphTotal = pph.reduce((a, p) => a + cents(p.amount), 0) / 100;
  const baseDpp = sum("base_dpp_amount");
  const basePpn = sum("base_ppn_amount");
  const basePph = pph.reduce((a, p) => a + cents(p.base), 0) / 100;
  return {
    ok: true,
    c: {
      source,
      data: {
        invoice_id: source.id,
        purchase_order_id: source.purchaseOrderId,
        supplier_id: source.supplierId,
        currency_id: source.currencyId,
        exchange_rate: source.exchangeRate,
        is_taxable: source.isTaxable,
        credit_date: asDate(date),
        supplier_return_no: text(header.supplier_return_no),
        note: text(header.note),
        dpp_amount: dpp,
        dpp_other_amount: sum("dpp_other_amount"),
        ppn_amount: ppn,
        pph_amount: pphTotal,
        total_amount: (cents(dpp) + cents(ppn) - cents(pphTotal)) / 100,
        base_dpp_amount: baseDpp,
        base_ppn_amount: basePpn,
        base_pph_amount: basePph,
        base_total_amount: (cents(baseDpp) + cents(basePpn) - cents(basePph)) / 100,
      },
      lines: out,
      pph,
    },
  };
}

// ------------------------------------------------------------------ writes

async function nextCreditNo(db: Db, date: Date, isTaxable: boolean): Promise<string> {
  return nextDocumentNumber(taxSeriesPrefix("CNP", isTaxable), date, async (series) => {
    const row = await db.finApCreditNote.findFirst({ where: { credit_no: { startsWith: series } }, orderBy: { id: "desc" }, select: { credit_no: true } });
    return row?.credit_no ?? null;
  });
}

async function audit(db: Db, id: number, action: "TAMBAH" | "UPDATE", event: string, by: number) {
  await db.auditLog.create({ data: { entity_key: "fin_ap_credit_note", row_id: id, action, event, by } });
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
    if (e instanceof ApItemOverdrawn) return { ok: false, errors: { _form: e.message } };
    if (e instanceof PostingDryRun) return { ok: true, journal: e.lines } as T;
    throw e;
  }
}

/** The Purchase Order an Invoice bills — the lock every document on it takes. */
async function lockOf(db: Db, invoiceId: number | null): Promise<number | null> {
  if (!invoiceId) return null;
  const [i] = await creditSourcePurchaseInvoices({ ids: [invoiceId] }, db);
  return i?.purchaseOrderId ?? null;
}

export async function createPurchaseCreditNote(header: PurchaseCreditNoteHeaderInput, lines: PurchaseCreditNoteLineInput[], actorId: number): Promise<PurchaseCreditNoteResult> {
  return refusable(async () => {
    const made = await prisma.$transaction(async (tx) => {
      const po = await lockOf(tx, Number(header.invoice_id) || null);
      if (po) await lockPurchaseOrder(tx, po);
      const r = await checkPurchaseCreditNote(tx, header, lines, null);
      if (!r.ok) throw new Refused(r.errors);
      const row = await tx.finApCreditNote.create({
        data: { ...r.c.data, credit_no: await nextCreditNo(tx, r.c.data.credit_date, r.c.data.is_taxable), created_by: actorId, lines: { create: r.c.lines } },
      });
      await audit(tx, row.id, "TAMBAH", "create", actorId);
      return row;
    });
    return { ok: true as const, id: made.id, creditNo: made.credit_no };
  });
}

export async function updatePurchaseCreditNote(id: number, header: PurchaseCreditNoteHeaderInput, lines: PurchaseCreditNoteLineInput[], actorId: number): Promise<PurchaseCreditNoteResult> {
  const current = await prisma.finApCreditNote.findUnique({ where: { id }, select: { status: true, credit_no: true, invoice_id: true, purchase_order_id: true } });
  if (!current) return { ok: false, errors: { _form: "Credit Note tidak ditemukan." } };
  if (!creditNoteIsEditable(current.status as CreditNoteStatus)) return { ok: false, errors: { _form: "Credit Note yang sudah diposting atau dibatalkan tidak dapat diubah." } };
  if (Number(header.invoice_id) !== current.invoice_id) {
    return { ok: false, errors: { invoice_id: "Invoice tidak dapat diganti. Buat Credit Note baru untuk Invoice lain." } };
  }
  return refusable(async () => {
    await prisma.$transaction(async (tx) => {
      await lockPurchaseOrder(tx, current.purchase_order_id);
      const r = await checkPurchaseCreditNote(tx, header, lines, id);
      if (!r.ok) throw new Refused(r.errors);
      const done = await tx.finApCreditNote.updateMany({ where: { id, status: "Draft" }, data: { ...r.c.data, updated_by: actorId } });
      if (done.count !== 1) throw new Refused({ _form: "Credit Note berubah saat diproses. Muat ulang halaman." });
      await tx.finApCreditNoteLine.deleteMany({ where: { credit_note_id: id } });
      await tx.finApCreditNoteLine.createMany({ data: r.c.lines.map((l) => ({ ...l, credit_note_id: id })) });
      await audit(tx, id, "UPDATE", "update", actorId);
    });
    return { ok: true as const, id, creditNo: current.credit_no };
  });
}

type Stored = Prisma.FinApCreditNoteGetPayload<{ include: { lines: true } }>;

function asInput(n: Stored): { header: PurchaseCreditNoteHeaderInput; lines: PurchaseCreditNoteLineInput[] } {
  return {
    header: { invoice_id: n.invoice_id, credit_date: isoDay(n.credit_date), supplier_return_no: n.supplier_return_no ?? "", note: n.note ?? "" },
    lines: [...n.lines].sort((a, b) => a.line_no - b.line_no).map((l) => ({ invoice_line_id: l.invoice_line_id, qty: l.qty.toNumber() })),
  };
}

// --------------------------------------------------------------- lifecycle

export type PurchaseCreditNoteTransitionResult = { ok: true; journal?: JournalLineInput[] } | { ok: false; errors: Record<string, string> };

/** The journal Posting would write now — Posting run as a dry run and rolled back (P103). */
export async function purchaseCreditNotePreview(id: number, actorId: number): Promise<JournalPreviewResult> {
  const r = await transitionPurchaseCreditNote(id, "post", actorId, undefined, { dryRun: true });
  if (!r.ok) return r;
  return { ok: true, lines: await describeJournalLines(r.journal ?? []) };
}

/** Runs one lifecycle step; Posting, under the Purchase Order's lock, as `postStored` says. */
export async function transitionPurchaseCreditNote(
  id: number,
  action: CreditNoteAction,
  actorId: number,
  reason?: string,
  options: { dryRun?: boolean } = {}
): Promise<PurchaseCreditNoteTransitionResult> {
  const n = await prisma.finApCreditNote.findUnique({ where: { id }, include: { lines: true } });
  if (!n) return { ok: false, errors: { _form: "Credit Note tidak ditemukan." } };
  const t = PURCHASE_CREDIT_NOTE_TRANSITIONS[action];
  if (!purchaseCreditNoteTransitionAllowed(action, n.status as CreditNoteStatus)) {
    return { ok: false, errors: { _form: `Credit Note berstatus ini tidak dapat di-${t.label.toLowerCase()}.` } };
  }
  if (action === "cancel") {
    const why = String(reason ?? "").trim();
    if (!why) return { ok: false, errors: { reason: "Alasan wajib diisi." } };
    await prisma.$transaction(async (tx) => {
      const done = await tx.finApCreditNote.updateMany({ where: { id, status: "Draft" }, data: { status: "Cancelled", status_reason: why, updated_by: actorId } });
      if (done.count !== 1) throw new Error("Credit Note berubah saat diproses. Muat ulang halaman.");
      await audit(tx, id, "UPDATE", "cancel", actorId);
    });
    return { ok: true };
  }

  const period = await checkTransactionDate(isoDay(n.credit_date));
  if (!period.ok) return { ok: false, errors: { _form: period.message } };
  return refusable(async () => {
    await prisma.$transaction(async (tx) => {
      await holdPostingPeriod(tx, isoDay(n.credit_date));
      const journalLines = await postStored(tx, n, actorId);
      if (options.dryRun) throw new PostingDryRun(journalLines);
    });
    return { ok: true as const };
  });
}

/**
 * Posts a stored Draft inside the caller's transaction, the period already
 * held: the figures worked out anew under the Purchase Order's lock, the Retur
 * item, the journal. Returns the journal's lines.
 */
async function postStored(tx: Prisma.TransactionClient, n: Stored, actorId: number): Promise<JournalLineInput[]> {
  const id = n.id;
  await lockPurchaseOrder(tx, n.purchase_order_id);
  const input = asInput(n);
  const r = await checkPurchaseCreditNote(tx, input.header, input.lines, id);
  if (!r.ok) {
    const first = Object.entries(r.errors).find(([k]) => !k.startsWith("_"))?.[1] ?? Object.values(r.errors)[0];
    throw new Refused({ _form: `Belum bisa diposting: ${first}` });
  }
  const f = r.c.data;
  type Key = "payable_account" | "goods_received_account" | "input_vat_account";
  const keys: Key[] = ["payable_account", "goods_received_account", ...(f.ppn_amount > 0 ? (["input_vat_account"] as const) : [])];
  const mapped = await postingAccounts<Key>(keys);
  const missing: string[] = mapped.ok ? [] : [...mapped.missing];
  const taxes = new Map((await tx.refWithholdingTax.findMany({ where: { id: { in: r.c.pph.map((p) => Number(p.key)) } } })).map((t) => [String(t.id), t]));
  for (const p of r.c.pph) if (!taxes.get(p.key)?.account_id) missing.push(`Account Hutang PPh pada Jenis PPh ${taxes.get(p.key)?.wht_label ?? p.key}`);
  if (missing.length || !mapped.ok) throw new Refused({ _form: `Lengkapi Account Mapping dulu: ${missing.join(", ")}.` });
  const ids = mapped.ids as Partial<Record<Key, number>>;

  const done = await tx.finApCreditNote.updateMany({ where: { id, status: "Draft" }, data: { ...f, status: "Posted", updated_by: actorId } });
  if (done.count !== 1) throw new Refused({ _form: "Credit Note berubah saat diproses. Muat ulang halaman." });
  await tx.finApCreditNoteLine.deleteMany({ where: { credit_note_id: id } });
  await tx.finApCreditNoteLine.createMany({ data: r.c.lines.map((l) => ({ ...l, credit_note_id: id })) });

  // The Retur item at what Hutang Usaha falls by: open supplier credit (P330).
  const typeId = await docTypeId(tx, "fin_ap_credit_note");
  const doc = { docTypeId: typeId, docId: id, no: n.credit_no };
  const returnItem = await createApItem(tx, {
    type: "Return",
    partnerId: f.supplier_id,
    currencyId: f.currency_id,
    date: isoDay(f.credit_date),
    source: doc,
    createdBy: doc,
    orderId: f.purchase_order_id,
    amount: f.total_amount,
    base: f.base_total_amount,
    note: `Credit Note ${n.credit_no} atas ${r.c.source.invoiceNo}`,
    actorId,
  });
  const what = r.c.lines
    .map((l) => {
      const s = r.c.source.lines.find((x) => x.id === l.invoice_line_id)!;
      return `${s.itemLabel} ${qtyText(l.qty)} ${s.uomLabel}`;
    })
    .join(", ");
  const supplier = f.supplier_id;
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
    line(ids.payable_account!, f.total_amount, 0, f.base_total_amount, `Hutang turun — ${n.credit_no} atas ${r.c.source.invoiceNo}`, supplier),
    ...r.c.pph.map((p) => line(taxes.get(p.key)!.account_id!, p.amount, 0, p.base, `${taxes.get(p.key)!.wht_label} atas retur — ${n.credit_no}`, supplier)),
    line(ids.goods_received_account!, 0, f.dpp_amount, f.base_dpp_amount, `Retur pembelian ${what} (${r.c.source.invoiceNo})`, supplier),
    ...(f.ppn_amount > 0 ? [line(ids.input_vat_account!, 0, f.ppn_amount, f.base_ppn_amount, `PPN Masukan atas retur — ${n.credit_no}`)] : []),
  ];
  const journal = await postJournal(tx, {
    description: `${n.credit_no} · Credit Note ${r.c.source.invoiceNo} — ${r.c.source.supplierName} (${formatMoney(f.total_amount, r.c.source.currency)})`,
    sourceDocTypeId: typeId,
    sourceDocId: id,
    postingDate: f.credit_date,
    actorId,
    lines: journalLines,
  });
  await tx.finApCreditNote.update({ where: { id }, data: { journal_id: journal.id, ap_item_id: returnItem } });
  await audit(tx, id, "UPDATE", "post", actorId);
  return journalLines;
}

/**
 * The Credit Note a purchase return raises by itself (PD2, P381 mirrored): for
 * each posted Invoice that billed goods of these Receipt Note lines, a Credit
 * Note of everything sent back after billing and no live Credit Note holds yet,
 * created and posted in the Delivery Note's own transaction. Dated the Delivery
 * Note, or the Invoice when that is later, with the supplier's return number.
 */
export async function creditPurchaseReturnedGoods(
  tx: Prisma.TransactionClient,
  input: { receiptNoteLineIds: number[]; date: string; supplierReturnNo: string | null; note: string; actorId: number }
): Promise<{ journal: JournalLineInput[]; creditNos: string[] }> {
  const journal: JournalLineInput[] = [];
  const creditNos: string[] = [];
  if (!input.receiptNoteLineIds.length) return { journal, creditNos };
  const invoices = await creditSourcePurchaseInvoices({ receiptNoteLineIds: input.receiptNoteLineIds }, tx);
  for (const inv of await sourceOptions(tx, { ids: invoices.map((i) => i.id) }, null)) {
    if (inv.status !== "Posted") continue;
    const lines = inv.lines.filter((l) => roomOf(l) > 0).map((l) => ({ invoice_line_id: l.id, qty: roomOf(l) }));
    if (!lines.length) continue;
    const header: PurchaseCreditNoteHeaderInput = {
      invoice_id: inv.id,
      credit_date: input.date > inv.invoiceDate ? input.date : inv.invoiceDate,
      supplier_return_no: input.supplierReturnNo ?? "",
      note: input.note,
    };
    const r = await checkPurchaseCreditNote(tx, header, lines, null);
    if (!r.ok) {
      const first = Object.entries(r.errors).find(([k]) => !k.startsWith("_"))?.[1] ?? Object.values(r.errors)[0];
      throw new Error(`Credit Note atas ${inv.invoiceNo} tidak dapat dibuat: ${first}`);
    }
    const row = await tx.finApCreditNote.create({
      data: { ...r.c.data, credit_no: await nextCreditNo(tx, r.c.data.credit_date, r.c.data.is_taxable), created_by: input.actorId, lines: { create: r.c.lines } },
      include: { lines: true },
    });
    await audit(tx, row.id, "TAMBAH", "create", input.actorId);
    try {
      journal.push(...(await postStored(tx, row, input.actorId)));
    } catch (e) {
      // The Delivery Note reports the refusal as its own message.
      if (e instanceof Refused) throw new Error(`Credit Note atas ${inv.invoiceNo}: ${Object.values(e.errors)[0]}`);
      throw e;
    }
    creditNos.push(row.credit_no);
  }
  return { journal, creditNos };
}

// ------------------------------------------------------------------- reads

export type PurchaseCreditNoteListRow = {
  id: number;
  creditNo: string;
  creditDate: string;
  status: CreditNoteStatus;
  invoiceId: number;
  invoiceNo: string;
  supplierLabel: string;
  supplierName: string;
  currency: string;
  total: number;
  lines: number;
};

export async function listPurchaseCreditNotes(): Promise<PurchaseCreditNoteListRow[]> {
  const rows = await prisma.finApCreditNote.findMany({
    orderBy: [{ credit_date: "desc" }, { id: "desc" }],
    include: { supplier: true, currency: true, invoice: { select: { invoice_no: true } }, _count: { select: { lines: true } } },
  });
  return rows.map((r) => ({
    id: r.id,
    creditNo: r.credit_no,
    creditDate: isoDay(r.credit_date),
    status: r.status as CreditNoteStatus,
    invoiceId: r.invoice_id,
    invoiceNo: r.invoice.invoice_no,
    supplierLabel: r.supplier.partner_label,
    supplierName: r.supplier.partner_name,
    currency: r.currency.currency_label,
    total: r.total_amount.toNumber(),
    lines: r._count.lines,
  }));
}

export type PurchaseCreditNoteView = {
  id: number;
  creditNo: string;
  status: CreditNoteStatus;
  header: PurchaseCreditNoteHeaderInput;
  lines: PurchaseCreditNoteLineInput[];
  /** Stored figures — final once posted; per line in the order of `lines`. */
  lineAmounts: { dpp: number; ppn: number }[];
  dpp: number;
  ppn: number;
  pph: number;
  total: number;
  /** What is left of its Retur item: supplier credit not yet used or refunded. */
  openCredit: number;
  journalId: number | null;
  journalNo: string | null;
  cancelReason: string | null;
};

export async function getPurchaseCreditNote(id: number): Promise<PurchaseCreditNoteView | null> {
  const n = await prisma.finApCreditNote.findUnique({ where: { id }, include: { lines: true } });
  if (!n) return null;
  const input = asInput(n);
  return {
    id: n.id,
    creditNo: n.credit_no,
    status: n.status as CreditNoteStatus,
    header: input.header,
    lines: input.lines,
    lineAmounts: [...n.lines].sort((a, b) => a.line_no - b.line_no).map((l) => ({ dpp: l.dpp_amount.toNumber(), ppn: l.ppn_amount.toNumber() })),
    dpp: n.dpp_amount.toNumber(),
    ppn: n.ppn_amount.toNumber(),
    pph: n.pph_amount.toNumber(),
    total: n.total_amount.toNumber(),
    openCredit: n.ap_item_id ? ((await apItemBalances(prisma, [n.ap_item_id])).get(n.ap_item_id)?.balance ?? 0) : 0,
    journalId: n.journal_id,
    journalNo: n.journal_id ? ((await journalNumbersByIds([n.journal_id])).get(n.journal_id) ?? null) : null,
    cancelReason: n.status_reason,
  };
}

/** Credit Note Pembelian numbers by id, for the audit panel. */
export async function purchaseCreditNoteNumbersByIds(ids: number[]): Promise<Map<number, string>> {
  const rows = await prisma.finApCreditNote.findMany({ where: { id: { in: ids } }, select: { id: true, credit_no: true } });
  return new Map(rows.map((r) => [r.id, r.credit_no]));
}
