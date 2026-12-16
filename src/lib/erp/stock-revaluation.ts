import "server-only";

import { prisma } from "@/lib/prisma";
import type { Prisma } from "@/generated/prisma/client";
import { BASE_CURRENCY_LABEL } from "./currency";
import { nextDocumentNumber } from "./document-number";
import { checkTransactionDate, holdPostingPeriod, PeriodShut } from "./fiscal";
import { formatNumber } from "@/lib/format";
import { InventoryRefusal, makloonGoods, itemPools, lockItemPools, lotTrackedItems, revaluePool } from "./inventory";
import { accountsForItems } from "./item-account";
import { PostingDryRun, describeJournalLines, journalNumbersByIds, postJournal, type JournalLineInput, type JournalPreviewResult } from "./journal";
import { fallbackAccounts } from "./system-settings";
import { STOCK_REVALUATION_TRANSITIONS, stockRevaluationIsEditable, type StockRevaluationAction, type StockRevaluationStatus } from "./stock-revaluation-workflow";

/**
 * The Stock Revaluation (P356): an item pool's value raised or lowered with no
 * unit moving, so its moving average moves. The quantity count is the Stock
 * Adjustment's, valued at the average (P318); this is the other half, kept apart
 * because a value correction is finance's and a count the warehouse's — as SAP's
 * MR22 beside physical inventory, Business Central's Revaluation Journal beside
 * the Item Journal. Its tables are `log_stock_revaluation(_line)`, and nothing
 * else names them. **A line is one item picked from the valuation balance while
 * it holds stock (Q > 0)**: its value then (Nilai Lama) and the new value typed
 * (Nilai Baru, P358); the difference is what Posting adds or takes. A pool whose
 * value moved since it was picked refuses its line at Simpan and Posting.
 *
 * **Posting**, one transaction: the items' pools are locked, each takes its value
 * with quantity 0 (`revaluePool`, which refuses an empty pool and a value below
 * nothing), and one journal per item, **Dr Persediaan / Cr Penyesuaian Nilai
 * Persediaan** for a rise and the reverse for a fall (Persediaan the Kategori
 * Item's, else Account Mapping's).
 */

type Db = Prisma.TransactionClient | typeof prisma;

export type StockRevaluationHeaderInput = { revaluation_date: string; note: string };
/** `book_value`: the pool's value when picked; `new_value`: whole rupiah typed, empty while not yet. */
export type StockRevaluationLineInput = { item_id: number | null; book_value: number | string; new_value: number | string; note: string };
export type StockRevaluationResult = { ok: true; id: number; no: string } | { ok: false; errors: Record<string, string> };

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const asDate = (d: string) => new Date(`${d}T00:00:00Z`);
const isoDay = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : "");
const text = (v: string | null | undefined) => String(v ?? "").trim() || null;
const lineKey = (i: number, field: string) => `lines.${i}.${field}`;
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
    if (e instanceof PostingDryRun) return { ok: true, journal: e.lines } as T;
    throw e;
  }
}

async function audit(db: Db, id: number, action: "TAMBAH" | "UPDATE", event: string, by: number) {
  await db.auditLog.create({ data: { entity_key: "log_stock_revaluation", row_id: id, action, event, by } });
}

// ---------------------------------------------------------------- options

export type StockRevaluationItem = { id: number; label: string; name: string; uomLabel: string; active: boolean; qty: number; value: number };

/** Every Barang kept in stock, with its pool as it stands now, for the form. */
export async function stockRevaluationOptions(): Promise<{ items: StockRevaluationItem[] }> {
  const items = await prisma.mItem.findMany({ where: { item_type: "Barang", track_stock: true, is_makloon_fg: false }, orderBy: { item_label: "asc" }, select: { id: true, item_label: true, item_name: true, status: true, base_uom: { select: { uom_label: true } } } });
  const pools = await itemPools(items.map((i) => i.id));
  return {
    items: items.map((i) => ({ id: i.id, label: i.item_label, name: i.item_name, uomLabel: i.base_uom.uom_label, active: i.status === "Active", qty: pools.get(i.id)?.qty ?? 0, value: pools.get(i.id)?.value ?? 0 })),
  };
}

// ------------------------------------------------------------- validation

type CheckedLine = { line_no: number; item_id: number; base_book_amount: number; base_new_amount: number; base_cost_amount: number; note: string | null };
type Checked = { data: { revaluation_date: Date; note: string; base_cost_amount: number }; lines: CheckedLine[]; itemLabels: Map<number, string> };

async function check(db: Db, header: StockRevaluationHeaderInput, lines: StockRevaluationLineInput[]): Promise<{ ok: true; c: Checked } | { ok: false; errors: Record<string, string> }> {
  const errors: Record<string, string> = {};
  const date = String(header.revaluation_date ?? "").trim();
  if (!DAY.test(date)) errors.revaluation_date = "Tanggal wajib diisi.";
  const note = text(header.note);
  if (!note) errors.note = "Alasan penyesuaian wajib diisi.";
  const raw = Array.isArray(lines) ? lines : [];
  if (!raw.length) errors._lines = "Tambahkan barang yang nilainya disesuaikan.";
  const itemIds = [...new Set(raw.flatMap((l) => (Number(l.item_id) ? [Number(l.item_id)] : [])))];
  const [tracked, items, pools, makloon] = await Promise.all([lotTrackedItems(itemIds, db), db.mItem.findMany({ where: { id: { in: itemIds } }, select: { id: true, item_label: true } }), itemPools(itemIds, db), makloonGoods(itemIds, db)]);
  const labelOf = new Map(items.map((i) => [i.id, i.item_label]));
  const seen = new Set<number>();
  const out: CheckedLine[] = [];
  for (const [i, l] of raw.entries()) {
    const itemId = Number(l.item_id) || 0;
    if (!tracked.has(itemId)) {
      errors[lineKey(i, "item_id")] = "Pilih Barang dengan Kelola Stok.";
      continue;
    }
    if (makloon.has(itemId)) {
      errors[lineKey(i, "item_id")] = "Nilai Barang Jadi Makloon hanya dibentuk oleh Penutupan HPP Makloon.";
      continue;
    }
    if (seen.has(itemId)) {
      errors[lineKey(i, "item_id")] = "Barang ini sudah ada di baris lain.";
      continue;
    }
    seen.add(itemId);
    const pool = pools.get(itemId);
    if (!pool || pool.qty <= 0) {
      errors[lineKey(i, "new_value")] = `Stok ${labelOf.get(itemId) ?? "barang ini"} sudah habis. Keluarkan barisnya.`;
      continue;
    }
    const book = parse(l.book_value);
    if (book !== pool.value) {
      errors[lineKey(i, "new_value")] = `Nilai ${labelOf.get(itemId)} berubah dari ${formatNumber(book || 0)} menjadi ${formatNumber(pool.value)}. Keluarkan barisnya lalu pilih ulang.`;
      continue;
    }
    const typed = String(l.new_value ?? "").trim();
    const value = parse(typed);
    if (!typed || !Number.isInteger(value) || value < 0) {
      errors[lineKey(i, "new_value")] = "Isi Nilai Baru dalam rupiah utuh, minimal 0.";
      continue;
    }
    if (value === pool.value) {
      errors[lineKey(i, "new_value")] = "Nilai Baru sama dengan Nilai Lama.";
      continue;
    }
    out.push({ line_no: out.length + 1, item_id: itemId, base_book_amount: pool.value, base_new_amount: value, base_cost_amount: value - pool.value, note: text(l.note) });
  }
  if (!errors._lines && Object.keys(errors).some((k) => k.startsWith("lines."))) errors._lines = "Ada baris yang perlu diperbaiki.";
  if (Object.keys(errors).length) return { ok: false, errors };
  return {
    ok: true,
    c: { data: { revaluation_date: asDate(date), note: note!, base_cost_amount: out.reduce((s, l) => s + l.base_cost_amount, 0) }, lines: out, itemLabels: new Map(items.map((i) => [i.id, i.item_label])) },
  };
}

// ------------------------------------------------------------------ writes

const nextNo = (db: Db, date: Date) =>
  nextDocumentNumber("SRV", date, async (series) => {
    const row = await db.logStockRevaluation.findFirst({ where: { revaluation_no: { startsWith: series } }, orderBy: { revaluation_no: "desc" }, select: { revaluation_no: true } });
    return row?.revaluation_no ?? null;
  });

export async function createStockRevaluation(header: StockRevaluationHeaderInput, lines: StockRevaluationLineInput[], actorId: number): Promise<StockRevaluationResult> {
  return refusable(async () => {
    const made = await prisma.$transaction(async (tx) => {
      const r = await check(tx, header, lines);
      if (!r.ok) throw new Refused(r.errors);
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('log_stock_revaluation_no'))`;
      const row = await tx.logStockRevaluation.create({ data: { ...r.c.data, revaluation_no: await nextNo(tx, r.c.data.revaluation_date), created_by: actorId, lines: { create: r.c.lines } } });
      await audit(tx, row.id, "TAMBAH", "create", actorId);
      return row;
    });
    return { ok: true as const, id: made.id, no: made.revaluation_no };
  });
}

export async function updateStockRevaluation(id: number, header: StockRevaluationHeaderInput, lines: StockRevaluationLineInput[], actorId: number): Promise<StockRevaluationResult> {
  const current = await prisma.logStockRevaluation.findUnique({ where: { id }, select: { status: true, revaluation_no: true } });
  if (!current) return { ok: false, errors: { _form: "Stock Revaluation tidak ditemukan." } };
  if (!stockRevaluationIsEditable(current.status as StockRevaluationStatus)) return { ok: false, errors: { _form: "Stock Revaluation yang sudah diposting atau dibatalkan tidak dapat diubah." } };
  return refusable(async () => {
    await prisma.$transaction(async (tx) => {
      const r = await check(tx, header, lines);
      if (!r.ok) throw new Refused(r.errors);
      const done = await tx.logStockRevaluation.updateMany({ where: { id, status: "Draft" }, data: { ...r.c.data, updated_by: actorId } });
      if (done.count !== 1) throw new Refused({ _form: "Stock Revaluation berubah saat diproses. Muat ulang halaman." });
      // A Draft's lines are rewritten whole: nothing names them yet.
      await tx.logStockRevaluationLine.deleteMany({ where: { stock_revaluation_id: id } });
      await tx.logStockRevaluationLine.createMany({ data: r.c.lines.map((l) => ({ ...l, stock_revaluation_id: id })) });
      await audit(tx, id, "UPDATE", "update", actorId);
    });
    return { ok: true as const, id, no: current.revaluation_no };
  });
}

const WITH_LINES = { lines: { orderBy: { line_no: "asc" as const } } };
type Stored = Prisma.LogStockRevaluationGetPayload<{ include: typeof WITH_LINES }>;

const asInput = (r: Stored): { header: StockRevaluationHeaderInput; lines: StockRevaluationLineInput[] } => ({
  header: { revaluation_date: isoDay(r.revaluation_date), note: r.note },
  lines: r.lines.map((l) => ({ item_id: l.item_id, book_value: l.base_book_amount.toNumber(), new_value: l.base_new_amount.toNumber(), note: l.note ?? "" })),
});

/** The journal Posting would write: the posting itself, rolled back (P103). */
export async function stockRevaluationPreview(id: number, actorId: number): Promise<JournalPreviewResult> {
  const r = await transitionStockRevaluation(id, "post", actorId, undefined, { dryRun: true });
  return r.ok ? { ok: true, lines: await describeJournalLines(r.journal ?? []) } : r;
}

export async function transitionStockRevaluation(
  id: number,
  action: StockRevaluationAction,
  actorId: number,
  reason?: string,
  options: { dryRun?: boolean } = {}
): Promise<{ ok: true; journal?: JournalLineInput[] } | { ok: false; errors: Record<string, string> }> {
  const doc = await prisma.logStockRevaluation.findUnique({ where: { id }, include: WITH_LINES });
  if (!doc) return { ok: false, errors: { _form: "Stock Revaluation tidak ditemukan." } };
  const t = STOCK_REVALUATION_TRANSITIONS[action];
  if (!t || !t.from.includes(doc.status as StockRevaluationStatus)) return { ok: false, errors: { _form: "Status dokumen sudah berubah. Muat ulang." } };
  const why = t.reason ? text(reason) : null;
  if (t.reason && !why) return { ok: false, errors: { reason: "Alasan wajib diisi." } };
  const claim = async (tx: Prisma.TransactionClient) => {
    const done = await tx.logStockRevaluation.updateMany({ where: { id, status: "Draft" }, data: { status: t.to, updated_by: actorId, ...(why ? { status_reason: why } : {}) } });
    if (done.count !== 1) throw new Refused({ _form: "Status dokumen sudah berubah. Muat ulang." });
    await audit(tx, id, "UPDATE", action, actorId);
  };

  if (action === "cancel") {
    return refusable(async () => {
      await prisma.$transaction(claim);
      return { ok: true as const };
    });
  }

  const day = isoDay(doc.revaluation_date);
  const period = await checkTransactionDate(day);
  if (!period.ok) return { ok: false, errors: { _form: period.message } };
  const input = asInput(doc);
  return refusable(async () => {
    await prisma.$transaction(async (tx) => {
      await holdPostingPeriod(tx, day);
      await lockItemPools(tx, doc.lines.map((l) => l.item_id), actorId);
      const r = await check(tx, input.header, input.lines);
      if (!r.ok) throw new Refused({ _form: `Belum bisa diproses: ${Object.entries(r.errors).find(([k]) => k !== "_lines")?.[1] ?? r.errors._lines}` });
      const c = r.c;
      await claim(tx);
      const typeId = (await tx.sysDocType.findFirst({ where: { doc_table: "log_stock_revaluation" }, select: { id: true } }))?.id;
      if (!typeId) throw new Refused({ _form: "Tipe dokumen Stock Revaluation belum ada. Jalankan npm run db:seed." });
      const source = { docTypeId: typeId, docId: id, no: doc.revaluation_no };
      for (const l of c.lines) await revaluePool(tx, { itemId: l.item_id, value: l.base_cost_amount, date: c.data.revaluation_date, source, actorId });

      const fallback = await fallbackAccounts(["inventory_account", "stock_revaluation_account"] as const);
      if (!fallback.stock_revaluation_account) throw new Refused({ _form: "Lengkapi Account Mapping dulu: Account Penyesuaian Nilai Persediaan." });
      const byCategory = await accountsForItems(c.lines.map((l) => l.item_id), tx);
      const base = await tx.refCurrency.findFirst({ where: { currency_label: BASE_CURRENCY_LABEL }, select: { id: true } });
      if (!base) throw new Refused({ _form: "Mata uang dasar tidak ditemukan." });
      const journalLines: JournalLineInput[] = [];
      for (const l of c.lines) {
        const label = c.itemLabels.get(l.item_id) ?? "";
        const inventory = byCategory.get(l.item_id)?.inventory ?? fallback.inventory_account;
        if (!inventory) throw new Refused({ _form: `Lengkapi Account Kategori Item dulu: Account Persediaan untuk ${label}.` });
        const up = l.base_cost_amount > 0;
        const amount = Math.abs(l.base_cost_amount);
        const description = `${up ? "Nilai naik" : "Nilai turun"} ${label}`;
        const [debit, credit] = up ? [inventory, fallback.stock_revaluation_account] : [fallback.stock_revaluation_account, inventory];
        journalLines.push({ accountId: debit, currencyId: base.id, rate: 1, debit: amount, credit: 0, description }, { accountId: credit, currencyId: base.id, rate: 1, debit: 0, credit: amount, description });
      }
      const journal = await postJournal(tx, { description: `${doc.revaluation_no} · Stock Revaluation`, sourceDocTypeId: typeId, sourceDocId: id, postingDate: c.data.revaluation_date, actorId, lines: journalLines });
      await tx.logStockRevaluation.update({ where: { id }, data: { journal_id: journal.id } });
      if (options.dryRun) throw new PostingDryRun(journalLines);
    });
    return { ok: true as const };
  });
}

// ------------------------------------------------------------------- reads

export type StockRevaluationListRow = { id: number; no: string; date: string; status: StockRevaluationStatus; note: string; lines: number; net: number };

export async function listStockRevaluations(): Promise<StockRevaluationListRow[]> {
  const rows = await prisma.logStockRevaluation.findMany({ orderBy: [{ revaluation_date: "desc" }, { id: "desc" }], include: { _count: { select: { lines: true } } } });
  return rows.map((r) => ({ id: r.id, no: r.revaluation_no, date: isoDay(r.revaluation_date), status: r.status as StockRevaluationStatus, note: r.note, lines: r._count.lines, net: r.base_cost_amount.toNumber() }));
}

export type StockRevaluationView = {
  id: number;
  no: string;
  status: StockRevaluationStatus;
  header: StockRevaluationHeaderInput;
  lines: StockRevaluationLineInput[];
  net: number;
  journalId: number | null;
  journalNo: string | null;
  reason: string | null;
};

export async function getStockRevaluation(id: number): Promise<StockRevaluationView | null> {
  const doc = await prisma.logStockRevaluation.findUnique({ where: { id }, include: WITH_LINES });
  if (!doc) return null;
  const journals = doc.journal_id ? await journalNumbersByIds([doc.journal_id]) : new Map<number, string>();
  const input = asInput(doc);
  return {
    id: doc.id,
    no: doc.revaluation_no,
    status: doc.status as StockRevaluationStatus,
    header: input.header,
    lines: input.lines,
    net: doc.base_cost_amount.toNumber(),
    journalId: doc.journal_id,
    journalNo: doc.journal_id ? (journals.get(doc.journal_id) ?? null) : null,
    reason: doc.status_reason,
  };
}

export async function stockRevaluationNumbersByIds(ids: number[]): Promise<Map<number, string>> {
  const rows = await prisma.logStockRevaluation.findMany({ where: { id: { in: ids } }, select: { id: true, revaluation_no: true } });
  return new Map(rows.map((r) => [r.id, r.revaluation_no]));
}
