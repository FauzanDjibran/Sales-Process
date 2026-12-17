import "server-only";

import { prisma } from "@/lib/prisma";
import { recordCashBankEntry } from "./cash-bank";
import { BASE_CURRENCY_LABEL } from "./currency";
import { nextDocumentNumber } from "./document-number";
import { makloonClosedRefusal } from "./period-lock";
import { checkTransactionDate, holdPostingPeriod } from "./fiscal";
import { PostingDryRun, describeJournalLines, journalNumbersByIds, postJournal, type JournalLineInput, type JournalPreviewResult } from "./journal";
import { fallbackAccounts } from "./system-settings";
import { DAY, asDate, audit, baseCurrencyId, docTypeId, firstError, isoDay, lineKey, parse, refusable, Refused, text, type Db, type DocResult, type Errors } from "./makloon-doc";
import { MAKLOON_DOC, makloonDocIsEditable, type MakloonDocAction, type MakloonDocStatus } from "./makloon-doc-workflow";

/**
 * Pengeluaran Biaya (Makloon-Plan.md step 4): production costs paid straight
 * from a rupiah Kas & Bank, with **no Partner and no payable** (M14, M23) — the
 * payee is free text. Each line is a Jenis Biaya Makloon and a whole-rupiah
 * amount; the bank charge is the company's. **Posting**, the period held: one
 * Cash Bank Book entry Out for costs + charge (an overdraw refused, P221) and
 * one journal **Dr each line's expense account · Dr Beban Bank / Cr Kas &
 * Bank**. What is posted here is the period's BOP Makloon (step 5). Tables
 * `mkl_cost_payment(_line)`; it is not in the shared Pengeluaran menu.
 */

const TABLE = "mkl_cost_payment";
const NAME = MAKLOON_DOC["cost-payment"].name;

export type MakloonCostPaymentHeaderInput = { payment_date: string; cash_bank_id: number | null; payee_name: string; reference_no: string; note: string; fee_amount: number | string };
export type MakloonCostPaymentLineInput = { cost_type_id: number | null; description: string; amount: number | string };

// ---------------------------------------------------------------- options

export type MakloonCostPaymentOptions = {
  cashBanks: { id: number; label: string; name: string; active: boolean; balance: number; accountLabel: string; accountName: string }[];
  costTypes: { id: number; label: string; name: string; active: boolean; accountLabel: string; accountName: string }[];
};

/** Rupiah Kas & Bank with their balances, and the Jenis Biaya Makloon; `keep` names a stored payment's own. */
export async function makloonCostPaymentOptions(keep: { cashBank: number; types: number[] } | null = null, db: Db = prisma): Promise<MakloonCostPaymentOptions> {
  const [cashBanks, types] = await Promise.all([
    db.mCashBank.findMany({
      where: { currency: { currency_label: BASE_CURRENCY_LABEL }, OR: [{ status: "Active" }, ...(keep ? [{ id: keep.cashBank }] : [])] },
      include: { book_balance: true, account: { select: { account_label: true, account_name: true } } },
      orderBy: { cash_bank_label: "asc" },
    }),
    db.mklCostType.findMany({
      where: { OR: [{ status: "Active" }, ...(keep?.types.length ? [{ id: { in: keep.types } }] : [])] },
      include: { expense_account: { select: { account_label: true, account_name: true } } },
      orderBy: { cost_type_label: "asc" },
    }),
  ]);
  return {
    cashBanks: cashBanks.map((c) => ({
      id: c.id,
      label: c.cash_bank_label,
      name: c.cash_bank_name,
      active: c.status === "Active",
      balance: c.book_balance?.balance.toNumber() ?? 0,
      accountLabel: c.account.account_label,
      accountName: c.account.account_name,
    })),
    costTypes: types.map((t) => ({ id: t.id, label: t.cost_type_label, name: t.cost_type_name, active: t.status === "Active", accountLabel: t.expense_account.account_label, accountName: t.expense_account.account_name })),
  };
}

// ------------------------------------------------------------- validation

type CheckedLine = { line_no: number; cost_type_id: number; expense_account_id: number; label: string; description: string | null; amount: number };
type Checked = {
  data: { payment_date: Date; cash_bank_id: number; payee_name: string | null; reference_no: string | null; note: string | null; total_amount: number; fee_amount: number };
  lines: CheckedLine[];
  cashBank: { accountId: number; label: string; name: string };
};

const wholeRupiah = (v: number) => Number.isFinite(v) && Number.isInteger(v);

/** Every rule of a Pengeluaran Biaya, the same at Simpan and at Posting. */
async function check(db: Db, header: MakloonCostPaymentHeaderInput, lines: MakloonCostPaymentLineInput[]): Promise<{ ok: true; c: Checked } | { ok: false; errors: Errors }> {
  const errors: Errors = {};
  const cashBankId = Number(header.cash_bank_id) || null;
  const cashBank = cashBankId ? await db.mCashBank.findUnique({ where: { id: cashBankId }, include: { currency: true } }) : null;
  if (!cashBankId) errors.cash_bank_id = "Pilih Kas & Bank.";
  else if (!cashBank || cashBank.status !== "Active") errors.cash_bank_id = "Kas & Bank tidak ditemukan atau nonaktif.";
  else if (cashBank.currency.currency_label !== BASE_CURRENCY_LABEL) errors.cash_bank_id = "Pengeluaran Biaya hanya dari Kas & Bank rupiah.";
  const date = String(header.payment_date ?? "").trim();
  if (!DAY.test(date)) errors.payment_date = "Tanggal Bayar wajib diisi.";
  const feeText = String(header.fee_amount ?? "").trim();
  const fee = feeText ? parse(feeText) : 0;
  if (!wholeRupiah(fee) || fee < 0) errors.fee_amount = "Biaya bank rupiah utuh, tidak negatif.";

  const raw = Array.isArray(lines) ? lines : [];
  if (!raw.length) errors._lines = "Tambahkan biaya yang dibayar.";
  const types = await db.mklCostType.findMany({ where: { id: { in: raw.flatMap((l) => (Number(l.cost_type_id) ? [Number(l.cost_type_id)] : [])) } } });
  const typeById = new Map(types.map((t) => [t.id, t]));
  const out: CheckedLine[] = [];
  for (const [i, l] of raw.entries()) {
    const type = typeById.get(Number(l.cost_type_id) || 0);
    if (!type) {
      errors[lineKey(i, "cost_type_id")] = "Pilih Jenis Biaya.";
      continue;
    }
    if (type.status !== "Active") {
      errors[lineKey(i, "cost_type_id")] = `${type.cost_type_name} sudah nonaktif.`;
      continue;
    }
    const amount = parse(l.amount);
    if (!wholeRupiah(amount) || amount <= 0) {
      errors[lineKey(i, "amount")] = "Jumlah rupiah utuh, lebih dari 0.";
      continue;
    }
    out.push({ line_no: out.length + 1, cost_type_id: type.id, expense_account_id: type.expense_account_id, label: type.cost_type_name, description: text(l.description), amount });
  }
  if (!errors._lines && Object.keys(errors).some((k) => k.startsWith("lines."))) errors._lines = "Ada baris yang perlu diperbaiki.";
  if (Object.keys(errors).length || !cashBank) return { ok: false, errors };
  return {
    ok: true,
    c: {
      data: {
        payment_date: asDate(date),
        cash_bank_id: cashBank.id,
        payee_name: text(header.payee_name),
        reference_no: text(header.reference_no),
        note: text(header.note),
        total_amount: out.reduce((s, l) => s + l.amount, 0),
        fee_amount: fee,
      },
      lines: out,
      cashBank: { accountId: cashBank.account_id, label: cashBank.cash_bank_label, name: cashBank.cash_bank_name },
    },
  };
}

// ------------------------------------------------------------------ writes

const nextNo = (db: Db, date: Date) =>
  nextDocumentNumber("MKP", date, async (series) => {
    const row = await db.mklCostPayment.findFirst({ where: { payment_no: { startsWith: series } }, orderBy: { payment_no: "desc" }, select: { payment_no: true } });
    return row?.payment_no ?? null;
  });

/** A Draft keeps no account: it is copied from the Jenis Biaya at Posting. */
const draftLines = (lines: CheckedLine[]) => lines.map(({ line_no, cost_type_id, description, amount }) => ({ line_no, cost_type_id, description, amount }));

export async function createMakloonCostPayment(header: MakloonCostPaymentHeaderInput, lines: MakloonCostPaymentLineInput[], actorId: number): Promise<DocResult> {
  return refusable(async () => {
    const made = await prisma.$transaction(async (tx) => {
      const r = await check(tx, header, lines);
      if (!r.ok) throw new Refused(r.errors);
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('mkl_cost_payment_no'))`;
      const row = await tx.mklCostPayment.create({ data: { ...r.c.data, payment_no: await nextNo(tx, r.c.data.payment_date), created_by: actorId, lines: { create: draftLines(r.c.lines) } } });
      await audit(tx, TABLE, row.id, "TAMBAH", "create", actorId);
      return row;
    });
    return { ok: true as const, id: made.id, no: made.payment_no };
  });
}

export async function updateMakloonCostPayment(id: number, header: MakloonCostPaymentHeaderInput, lines: MakloonCostPaymentLineInput[], actorId: number): Promise<DocResult> {
  const current = await prisma.mklCostPayment.findUnique({ where: { id }, select: { status: true, payment_no: true } });
  if (!current) return { ok: false, errors: { _form: `${NAME} tidak ditemukan.` } };
  if (!makloonDocIsEditable(current.status)) return { ok: false, errors: { _form: `${NAME} yang sudah diposting atau dibatalkan tidak dapat diubah.` } };
  return refusable(async () => {
    await prisma.$transaction(async (tx) => {
      const r = await check(tx, header, lines);
      if (!r.ok) throw new Refused(r.errors);
      const done = await tx.mklCostPayment.updateMany({ where: { id, status: "Draft" }, data: { ...r.c.data, updated_by: actorId } });
      if (done.count !== 1) throw new Refused({ _form: `${NAME} berubah saat diproses. Muat ulang halaman.` });
      await tx.mklCostPaymentLine.deleteMany({ where: { cost_payment_id: id } });
      await tx.mklCostPaymentLine.createMany({ data: draftLines(r.c.lines).map((l) => ({ ...l, cost_payment_id: id })) });
      await audit(tx, TABLE, id, "UPDATE", "update", actorId);
    });
    return { ok: true as const, id, no: current.payment_no };
  });
}

const WITH_LINES = {
  cash_bank: true,
  lines: { orderBy: { line_no: "asc" as const }, include: { cost_type: true, expense_account: { select: { account_label: true, account_name: true } } } },
};

async function load(id: number) {
  const a = await prisma.mklCostPayment.findUnique({ where: { id }, include: WITH_LINES });
  if (!a) return null;
  const header: MakloonCostPaymentHeaderInput = {
    payment_date: isoDay(a.payment_date),
    cash_bank_id: a.cash_bank_id,
    payee_name: a.payee_name ?? "",
    reference_no: a.reference_no ?? "",
    note: a.note ?? "",
    fee_amount: a.fee_amount.toNumber(),
  };
  const lines: MakloonCostPaymentLineInput[] = a.lines.map((l) => ({ cost_type_id: l.cost_type_id, description: l.description ?? "", amount: l.amount.toNumber() }));
  return { a, header, lines };
}

export async function makloonCostPaymentPreview(id: number, actorId: number): Promise<JournalPreviewResult> {
  const r = await transitionMakloonCostPayment(id, "step", actorId, undefined, { dryRun: true });
  return r.ok ? { ok: true, lines: await describeJournalLines(r.journal ?? []) } : r;
}

export async function transitionMakloonCostPayment(
  id: number,
  action: MakloonDocAction,
  actorId: number,
  reason?: string,
  options: { dryRun?: boolean } = {}
): Promise<{ ok: true; journal?: JournalLineInput[] } | { ok: false; errors: Errors }> {
  const loaded = await load(id);
  if (!loaded) return { ok: false, errors: { _form: `${NAME} tidak ditemukan.` } };
  const { a, header, lines } = loaded;
  const t = MAKLOON_DOC["cost-payment"].transitions[action];
  if (!t || !t.from.includes(a.status)) return { ok: false, errors: { _form: "Status dokumen sudah berubah. Muat ulang." } };
  const why = t.reason ? text(reason) : null;
  if (t.reason && !why) return { ok: false, errors: { reason: "Alasan wajib diisi." } };

  if (action === "cancel") {
    return refusable(async () => {
      await prisma.$transaction(async (tx) => {
        const done = await tx.mklCostPayment.updateMany({ where: { id, status: "Draft" }, data: { status: "Cancelled", status_reason: why, updated_by: actorId } });
        if (done.count !== 1) throw new Refused({ _form: "Status dokumen sudah berubah. Muat ulang." });
        await audit(tx, TABLE, id, "UPDATE", "cancel", actorId);
      });
      return { ok: true as const };
    });
  }

  const period = await checkTransactionDate(header.payment_date);
  if (!period.ok) return { ok: false, errors: { _form: period.message } };
  return refusable(async () => {
    await prisma.$transaction(async (tx) => {
      await holdPostingPeriod(tx, header.payment_date);
      const shut = await makloonClosedRefusal(header.payment_date, tx);
      if (shut) throw new Refused({ _form: shut });
      const r = await check(tx, header, lines);
      if (!r.ok) throw new Refused({ _form: firstError(r.errors) });
      const { data, cashBank } = r.c;
      const fallback = data.fee_amount > 0 ? await fallbackAccounts(["bank_charge_account"] as const) : null;
      if (fallback && !fallback.bank_charge_account) throw new Refused({ _form: "Lengkapi Account Mapping dulu: Account Beban Bank." });
      const done = await tx.mklCostPayment.updateMany({ where: { id, status: "Draft" }, data: { status: "Posted", updated_by: actorId } });
      if (done.count !== 1) throw new Refused({ _form: "Status dokumen sudah berubah. Muat ulang." });
      await audit(tx, TABLE, id, "UPDATE", "step", actorId);

      const typeId = await docTypeId(tx, TABLE, NAME);
      const out = data.total_amount + data.fee_amount;
      const description = `${a.payment_no} · Pengeluaran Biaya Makloon${data.payee_name ? ` · ${data.payee_name}` : ""}`;
      await recordCashBankEntry(tx, { cashBankId: data.cash_bank_id, date: header.payment_date, type: "Transaction", direction: "Out", amount: out, sourceDocTypeId: typeId, sourceDocId: id, note: description, actorId });
      for (const l of r.c.lines) await tx.mklCostPaymentLine.updateMany({ where: { cost_payment_id: id, line_no: l.line_no }, data: { expense_account_id: l.expense_account_id } });

      const currencyId = await baseCurrencyId(tx);
      const journalLines: JournalLineInput[] = [
        ...r.c.lines.map((l) => ({ accountId: l.expense_account_id, currencyId, rate: 1, debit: l.amount, credit: 0, description: `${a.payment_no} · ${l.description ?? l.label}` })),
        ...(fallback?.bank_charge_account ? [{ accountId: fallback.bank_charge_account, currencyId, rate: 1, debit: data.fee_amount, credit: 0, description: `${a.payment_no} · Biaya bank` }] : []),
        { accountId: cashBank.accountId, currencyId, rate: 1, debit: 0, credit: out, description: `${a.payment_no} · keluar ${cashBank.label}` },
      ];
      const journal = await postJournal(tx, { description, sourceDocTypeId: typeId, sourceDocId: id, postingDate: data.payment_date, actorId, lines: journalLines });
      await tx.mklCostPayment.update({ where: { id }, data: { journal_id: journal.id } });
      if (options.dryRun) throw new PostingDryRun(journalLines);
    });
    return { ok: true as const };
  });
}

// ------------------------------------------------------------------- reads

export type MakloonCostPaymentListRow = { id: number; no: string; date: string; status: MakloonDocStatus; cashBankLabel: string; cashBankName: string; payee: string | null; reference: string | null; lines: number; value: number };

export async function listMakloonCostPayments(): Promise<MakloonCostPaymentListRow[]> {
  const rows = await prisma.mklCostPayment.findMany({ orderBy: [{ payment_date: "desc" }, { id: "desc" }], include: { cash_bank: true, _count: { select: { lines: true } } } });
  return rows.map((r) => ({
    id: r.id,
    no: r.payment_no,
    date: isoDay(r.payment_date),
    status: r.status,
    cashBankLabel: r.cash_bank.cash_bank_label,
    cashBankName: r.cash_bank.cash_bank_name,
    payee: r.payee_name,
    reference: r.reference_no,
    lines: r._count.lines,
    value: r.total_amount.toNumber() + r.fee_amount.toNumber(),
  }));
}

export type MakloonCostPaymentView = {
  id: number;
  no: string;
  status: MakloonDocStatus;
  header: MakloonCostPaymentHeaderInput;
  lines: (MakloonCostPaymentLineInput & { accountLabel: string | null; accountName: string | null })[];
  journalId: number | null;
  journalNo: string | null;
  reason: string | null;
};

export async function getMakloonCostPayment(id: number): Promise<MakloonCostPaymentView | null> {
  const loaded = await load(id);
  if (!loaded) return null;
  const { a, header, lines } = loaded;
  const journals = a.journal_id ? await journalNumbersByIds([a.journal_id]) : new Map<number, string>();
  return {
    id: a.id,
    no: a.payment_no,
    status: a.status,
    header,
    // A posted line shows the account it booked to; a Draft has none yet (the form reads its Jenis Biaya).
    lines: lines.map((l, i) => {
      const s = a.lines[i];
      const acc = s.expense_account ?? null;
      return { ...l, accountLabel: acc?.account_label ?? null, accountName: acc?.account_name ?? null };
    }),
    journalId: a.journal_id,
    journalNo: a.journal_id ? (journals.get(a.journal_id) ?? null) : null,
    reason: a.status_reason,
  };
}

export async function makloonCostPaymentNumbersByIds(ids: number[]): Promise<Map<number, string>> {
  const rows = await prisma.mklCostPayment.findMany({ where: { id: { in: ids } }, select: { id: true, payment_no: true } });
  return new Map(rows.map((r) => [r.id, r.payment_no]));
}
