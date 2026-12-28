import "server-only";

import { prisma } from "@/lib/prisma";
import type { Prisma } from "@/generated/prisma/client";
import type { Paged, RegisterQuery } from "./register-query";
import { BASE_CURRENCY_LABEL } from "./currency";
import { roundBase, shareBase } from "./fx";
import { nextDocumentNumber } from "./document-number";
import { checkTransactionDate, holdPostingPeriod, PeriodShut } from "./fiscal";
import { PostingDryRun, describeJournalLines, postJournal, type JournalLineInput, type JournalPreviewResult } from "./journal";
import { InsufficientFunds, recordCashBankEntry } from "./cash-bank";
import { ApItemOverdrawn, lockApItems, payAdvance, settleApItem } from "./ap-item";
import { lockPurchaseInvoices, purchaseInvoiceNumbersByIds, settlementPurchaseInvoices, unpaidPurchaseInvoiceIds } from "./ap-invoice";
import { apChargeNumbersByIds, lockApCharges, settlementApCharges, unpaidApChargeIds } from "./ap-charge";
import { cashBankTxPage, refundLineBase } from "./cash-bank-tx";
import { salesAdvanceNumbersByIds, settlementAdvances as settlementSalesAdvances } from "./ar-advance";
import { reservedAdvances } from "./ar-invoice";
import { permitAdvanceNumbersByIds, settlementPermitAdvances } from "./permit-advance";
import { reservedByDrafts } from "./permit-invoice";
import { checkAccountIsLeaf } from "./records";
import { lockPurchaseAdvances, purchaseAdvanceNumbersByIds, settlementAdvances, unpaidAdvanceIds } from "./ap-advance";
import { advanceRefund, settleBill, settledProblem, taxScale, type SettlementLine } from "./sales-tax";
import { postingAccounts } from "./system-settings";
import { CASH_BANK_PREFIX, PAID_DOC_TEXT, cashBankPurpose, isRefundedAdvance, paidKey, purposesFor, type CashBankPurpose, type PaidDocKind } from "./cash-bank-purposes";
import { lockPermitRealizations, permitCostDocs, permitRealizationNumbersByIds, recordPermitCostPaid } from "./permit-realization";
import { costBillNumbersByIds, lockCostBills, payableCostBills, recordCostBillPaid } from "./production-cost-bill";
import { creditNoteNumbersByIds, refundableCreditNotes } from "./ar-credit-note";
import { creditHeldByDraftApplications } from "./ar-credit-application";
import { ArItemOverdrawn, advanceItemsForInvoice, lockArItems, settleArItem } from "./ar-item";
import {
  CASH_PAYMENT_TRANSITIONS,
  cashBankTxIsEditable,
  type CashBankTxAction,
  type CashBankTxStatus,
} from "./cash-bank-tx-workflow";
import { formatMoney } from "@/lib/format";

/**
 * Pengeluaran Kas & Bank (P127, Purchasing-Concept.md B24–B27): the Out half of
 * the one cash & bank document (P66), in the same tables as the Penerimaan —
 * `fin_cash_bank_tx(_line, _line_wht)`, which this file and `cash-bank-tx.ts`
 * share as one module. The receipt mirrored: purpose, then supplier, decide
 * what one payment may settle; each line takes **the part of one document
 * paid** (Dilunasi), the PPh the company withholds always follows from it and
 * the cash is what is left (P302, `tax_concept.md` §4.5); the bank charge is
 * the company's (P68).
 *
 * Its first purpose is **Pembayaran ke Supplier**. An **advance-bill line**
 * posts Dr Uang Muka Pembelian (its DPP part, naming the supplier) · Dr PPN
 * Masukan / Cr Kas & Bank · Cr Hutang PPh per Jenis PPh, and creates an **AP
 * item Uang Muka** at the DPP paid (B26). An **Invoice line** posts Dr Hutang
 * Usaha / Cr Kas & Bank and records *Pembayaran* on the Invoice AP item; its
 * PPh was booked at the invoice, so the item's balance is what is paid (B27).
 *
 * **Pengembalian Dana Customer** (P295, P431) gives money back instead: a Credit
 * Note's open credit, or what an Uang Muka item still holds — Dr Uang Muka · Dr
 * PPN Keluaran / Cr Kas & Bank · Cr PPh Dibayar Dimuka — which lowers the item
 * (*Refunded*) and leaves the bill's paid amount and status alone (U-D2).
 *
 * Money leaving a resource it does not hold is refused: *Saldo Cash & Bank
 * tidak mencukupi* (P104).
 */

type Db = Prisma.TransactionClient | typeof prisma;

/** `settled`: the part of the document paid, PPh included (P302); the money is it less its PPh. */
export type CashPaymentLineInput = { doc_type: PaidDocKind; doc_id: number | null; settled: number };

export type CashPaymentInput = {
  purpose: string;
  tx_date: string;
  partner_id: number | null;
  cash_bank_id: number | null;
  bank_ref: string;
  note: string;
  bank_charge: number;
  lines: CashPaymentLineInput[];
};

export type CashPaymentResult = { ok: true; id: number; txNo: string } | { ok: false; errors: Record<string, string> };

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const asDate = (d: string) => new Date(`${d}T00:00:00Z`);
const isoDay = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : "");
const lineKey = (i: number, f: string) => `lines.${i}.${f}`;
const c100 = (n: number) => Math.round(n * 100);

async function docTypeId(db: Db, table: string): Promise<number> {
  const row = await db.sysDocType.findFirst({ where: { doc_table: table }, select: { id: true } });
  if (!row) throw new Error(`Jenis dokumen ${table} belum terdaftar. Jalankan db:seed.`);
  return row.id;
}

/** A supplier document open to pay, as the form offers it. */
export type OpenPayable = {
  kind: PaidDocKind;
  key: string;
  id: number;
  no: string;
  date: string;
  dueDate: string;
  status: string;
  /** Null for a document paid without a partner (Biaya Perizinan, P397 RZ13). */
  supplierId: number | null;
  orderId: number;
  orderNo: string;
  total: number;
  dpp: number;
  ppn: number;
  withholdings: { key: string; rate: number; dpp: number; amount: number }[];
  /** An Invoice's AP item (step 7). */
  apItemId: number | null;
  /** A Tagihan Biaya's payable, the account its payment debits. */
  payableAccountId?: number;
  /** The AR item a refund lowers: a Credit Note's Retur (P295), an advance bill's Uang Muka (P431). */
  arItemId?: number;
  paid: number;
  open: number;
  /** Its currency: only a Kas & Bank in it pays it (MC14). */
  currency: string;
};

/**
 * What may be given back of customers' advance bills (P431): each bill's one
 * Uang Muka item, less what Draft Invoices reserve of it, as a bill of its own
 * (`advanceRefund`). The bill's own status does not matter — a closed bill's
 * money is refunded too — only what the item still holds.
 */
async function refundableAdvances(db: Db, kind: "fin_ar_advance" | "fin_ar_permit_advance", ids?: number[]): Promise<OpenPayable[]> {
  const items = await advanceItemsForInvoice({ sources: { table: kind, ids } }, db);
  if (!items.length) return [];
  const itemIds = items.map((i) => i.id);
  const docIds = items.map((i) => i.sourceId);
  const [bills, held] = await Promise.all([
    kind === "fin_ar_advance"
      ? settlementSalesAdvances({ ids: docIds }, db)
      : settlementPermitAdvances({ ids: docIds }, db).then((l) => l.map((b) => ({ ...b, currency: BASE_CURRENCY_LABEL }))),
    kind === "fin_ar_advance" ? reservedAdvances(db, itemIds) : reservedByDrafts(db, itemIds),
  ]);
  const billOf = new Map(bills.map((b) => [b.id, b]));
  return items.map((i) => {
    const b = billOf.get(i.sourceId)!;
    const left = advanceRefund({
      bill: b,
      rates: b.rates,
      paid: b.paid,
      original: i.original,
      free: Math.max(0, c100(i.balance) - c100(held.get(i.id) ?? 0)) / 100,
      scale: taxScale(b.currency),
    });
    return {
      kind,
      key: paidKey(kind, b.id),
      id: b.id,
      no: b.advanceNo,
      // From the day its money first came in.
      date: i.date,
      dueDate: i.date,
      status: b.status,
      supplierId: b.customerId,
      orderId: b.orderId,
      orderNo: b.orderNo,
      ...left,
      apItemId: null,
      arItemId: i.id,
      paid: 0,
      open: left.total,
      currency: b.currency,
    };
  });
}

async function openPayables(
  db: Db,
  filter: { advanceIds?: number[]; invoiceIds?: number[]; costIds?: number[]; billIds?: number[]; creditIds?: number[]; chargeIds?: number[]; salesAdvanceIds?: number[]; permitAdvanceIds?: number[]; openOnly?: boolean }
): Promise<OpenPayable[]> {
  const [advances, invoices, costs, bills, credits, charges, salesAdvances, permitAdvances] = await Promise.all([
    filter.openOnly
      ? unpaidAdvanceIds(db).then((ids) => settlementAdvances({ ids }, db))
      : filter.advanceIds?.length
        ? settlementAdvances({ ids: filter.advanceIds }, db)
        : Promise.resolve([]),
    // Only Invoices not paid in full: a paid one is never offered.
    filter.openOnly
      ? unpaidPurchaseInvoiceIds(db).then((ids) => settlementPurchaseInvoices({ ids }, db))
      : filter.invoiceIds?.length
        ? settlementPurchaseInvoices({ ids: filter.invoiceIds }, db)
        : Promise.resolve([]),
    // An issued Realisasi's permit costs (P397 RZ13): its DPP, no tax, no partner.
    filter.openOnly
      ? permitCostDocs({ openOnly: true }, db)
      : filter.costIds?.length
        ? permitCostDocs({ ids: filter.costIds }, db)
        : Promise.resolve([]),
    // A payable Tagihan Biaya: its total, no tax.
    filter.openOnly ? payableCostBills({ openOnly: true }, db) : filter.billIds?.length ? payableCostBills({ ids: filter.billIds }, db) : Promise.resolve([]),
    // Customer credit left on a Credit Note (P295): paid back, no tax.
    filter.openOnly
      ? refundableCreditNotes({ openOnly: true }, db)
      : filter.creditIds?.length
        ? refundableCreditNotes({ ids: filter.creditIds }, db)
        : Promise.resolve([]),
    // Tagihan Lain-lain Pembelian: its PPh booked at the bill, paid in cash only (B27).
    filter.openOnly
      ? unpaidApChargeIds(db).then((ids) => settlementApCharges({ ids }, db))
      : filter.chargeIds?.length
        ? settlementApCharges({ ids: filter.chargeIds }, db)
        : Promise.resolve([]),
    filter.openOnly || filter.salesAdvanceIds?.length ? refundableAdvances(db, "fin_ar_advance", filter.openOnly ? undefined : filter.salesAdvanceIds) : Promise.resolve([]),
    filter.openOnly || filter.permitAdvanceIds?.length ? refundableAdvances(db, "fin_ar_permit_advance", filter.openOnly ? undefined : filter.permitAdvanceIds) : Promise.resolve([]),
  ]);
  const held = credits.length ? await creditHeldByDraftApplications(db) : new Map<number, number>();
  // A document's open amount is what it asks less what it records as paid
  // (P132, P133) — never read from other payments.
  const out: OpenPayable[] = [
    ...advances.map((b) => {
      const p = b.paid;
      return {
        kind: "fin_ap_advance" as const,
        key: paidKey("fin_ap_advance", b.id),
        id: b.id,
        no: b.advanceNo,
        date: b.advanceDate,
        dueDate: b.dueDate,
        status: b.status,
        supplierId: b.supplierId,
        orderId: b.orderId,
        orderNo: b.orderNo,
        total: b.total,
        dpp: b.dpp,
        ppn: b.ppn,
        withholdings: b.withholdings,
        apItemId: null,
        paid: p,
        open: b.total - p,
        currency: b.currency,
      };
    }),
    // An Invoice's PPh and PPN were booked at the invoice, so it is paid in cash only (B27).
    ...invoices.map((i) => {
      const open = i.owed - i.paid;
      return {
        kind: "fin_ap_invoice" as const,
        key: paidKey("fin_ap_invoice", i.id),
        id: i.id,
        no: i.invoiceNo,
        date: i.invoiceDate,
        dueDate: i.dueDate,
        status: i.status,
        supplierId: i.supplierId,
        orderId: i.orderId,
        orderNo: i.orderNo,
        total: i.owed,
        dpp: i.owed,
        ppn: 0,
        withholdings: [],
        apItemId: i.apItemId,
        paid: i.paid,
        open,
        currency: i.currency,
      };
    }),
    ...costs.map((d) => ({
      kind: "sal_permit_realization" as const,
      key: paidKey("sal_permit_realization", d.id),
      id: d.id,
      no: d.realizationNo,
      date: d.realizationDate,
      dueDate: d.realizationDate,
      status: d.status,
      supplierId: null,
      orderId: d.requestId,
      orderNo: d.requestNo,
      total: d.cost,
      dpp: d.cost,
      ppn: 0,
      withholdings: [],
      apItemId: null,
      paid: d.paid,
      open: d.cost - d.paid,
      // Biaya Perizinan and Tagihan Biaya stay rupiah (§6.1).
      currency: BASE_CURRENCY_LABEL,
    })),
    ...bills.map((b) => ({
      kind: "prd_cost_bill" as const,
      key: paidKey("prd_cost_bill", b.id),
      id: b.id,
      no: b.billNo,
      date: b.billDate,
      dueDate: b.dueDate,
      status: b.status,
      supplierId: b.supplierId,
      orderId: b.id,
      orderNo: b.description,
      total: b.total,
      dpp: b.total,
      ppn: 0,
      withholdings: [],
      apItemId: null,
      payableAccountId: b.payableAccountId,
      paid: b.paid,
      open: b.total - b.paid,
      currency: BASE_CURRENCY_LABEL,
    })),
    ...credits.map((n) => ({
      kind: "fin_ar_credit_note" as const,
      key: paidKey("fin_ar_credit_note", n.id),
      id: n.id,
      no: n.creditNo,
      date: n.creditDate,
      dueDate: n.creditDate,
      status: n.status,
      supplierId: n.customerId,
      orderId: n.id,
      orderNo: n.invoiceNo,
      total: n.total,
      dpp: n.total,
      ppn: 0,
      withholdings: [],
      apItemId: null,
      arItemId: n.arItemId,
      paid: n.paid,
      // What a Draft Penerapan Kredit holds is not paid out (P332).
      open: Math.max(0, c100(n.total) - c100(n.paid) - c100(held.get(n.id) ?? 0)) / 100,
      currency: n.currency,
    })),
    ...charges.map((c) => ({
      kind: "fin_ap_charge" as const,
      key: paidKey("fin_ap_charge", c.id),
      id: c.id,
      no: c.chargeNo,
      date: c.chargeDate,
      dueDate: c.dueDate,
      status: c.status,
      supplierId: c.supplierId,
      orderId: 0,
      orderNo: c.reference,
      total: c.owed,
      dpp: c.owed,
      ppn: 0,
      withholdings: [],
      apItemId: c.apItemId,
      paid: c.paid,
      open: c.owed - c.paid,
      // Rupiah only for now.
      currency: BASE_CURRENCY_LABEL,
    })),
    ...salesAdvances,
    ...permitAdvances,
  ];
  return out.sort((a, b) => (a.dueDate === b.dueDate ? a.id - b.id : a.dueDate < b.dueDate ? -1 : 1));
}

/** Every document still open to pay, for the register's overview tiles. A customer's Uang Muka waits for its Invoice, not for a payment. */
export async function openPayablesNow(): Promise<OpenPayable[]> {
  return (await openPayables(prisma, { openOnly: true })).filter((b) => b.open > 0 && !isRefundedAdvance(b.kind));
}

/** What Draft refunds take of each Credit Note, for the Penerapan Kredit (P332). */
export async function draftRefundsByCreditNotes(db: Db, ids: number[]): Promise<Map<number, number>> {
  if (!ids.length) return new Map();
  const rows = await db.finCashBankTxLine.groupBy({
    by: ["doc_id"],
    where: { doc_id: { in: ids }, doc_type: { doc_table: "fin_ar_credit_note" }, tx: { status: "Draft" } },
    _sum: { settled_amount: true },
  });
  return new Map(rows.map((r) => [r.doc_id, r._sum.settled_amount?.toNumber() ?? 0]));
}

// ---------------------------------------------------------------- options

export type CashPaymentOptions = {
  purposes: CashBankPurpose[];
  partners: { id: number; label: string; name: string; active: boolean; category: string }[];
  cashBanks: { id: number; label: string; name: string; active: boolean; type: string; balance: number; currency: string }[];
  bills: OpenPayable[];
  withholdingLabels: Record<string, string>;
};

export async function cashPaymentOptions(current: { id: number; docs: { kind: PaidDocKind; id: number }[] } | null = null): Promise<CashPaymentOptions> {
  const purposes = [...purposesFor("Out")];
  const [partners, cashBanks, taxes] = await Promise.all([
    prisma.mPartner.findMany({
      where: { category: { category_label: { in: [...new Set(purposes.flatMap((p) => (p.partnerCategory ? [p.partnerCategory] : [])))] } } },
      include: { category: true },
      orderBy: { partner_label: "asc" },
    }),
    prisma.mCashBank.findMany({ include: { book_balance: true, currency: true }, orderBy: { cash_bank_label: "asc" } }),
    prisma.refWithholdingTax.findMany({ select: { id: true, wht_label: true } }),
  ]);
  const open = await openPayables(prisma, { openOnly: true });
  const mine = new Set((current?.docs ?? []).map((d) => paidKey(d.kind, d.id)));
  const missing = (current?.docs ?? []).filter((d) => !open.some((b) => b.key === paidKey(d.kind, d.id)));
  const own = missing.length
    ? await openPayables(prisma, {
        advanceIds: missing.filter((d) => d.kind === "fin_ap_advance").map((d) => d.id),
        invoiceIds: missing.filter((d) => d.kind === "fin_ap_invoice").map((d) => d.id),
        costIds: missing.filter((d) => d.kind === "sal_permit_realization").map((d) => d.id),
        billIds: missing.filter((d) => d.kind === "prd_cost_bill").map((d) => d.id),
        creditIds: missing.filter((d) => d.kind === "fin_ar_credit_note").map((d) => d.id),
        chargeIds: missing.filter((d) => d.kind === "fin_ap_charge").map((d) => d.id),
        salesAdvanceIds: missing.filter((d) => d.kind === "fin_ar_advance").map((d) => d.id),
        permitAdvanceIds: missing.filter((d) => d.kind === "fin_ar_permit_advance").map((d) => d.id),
      })
    : [];
  return {
    purposes,
    partners: partners.map((p) => ({ id: p.id, label: p.partner_label, name: p.partner_name, active: p.status === "Active", category: p.category.category_label })),
    cashBanks: cashBanks.map((c) => ({
      id: c.id,
      label: c.cash_bank_label,
      name: c.cash_bank_name,
      active: c.status === "Active",
      type: c.cash_bank_type,
      balance: c.book_balance?.balance.toNumber() ?? 0,
      currency: c.currency.currency_label,
    })),
    bills: [...open.filter((b) => b.open > 0 || mine.has(b.key)), ...own],
    withholdingLabels: Object.fromEntries(taxes.map((t) => [String(t.id), t.wht_label])),
  };
}

// ------------------------------------------------------------- validation

export type PaymentTotals = { paid: number; bankCharge: number; cash: number; settled: number; pph: number };

type CheckedLine = SettlementLine & { kind: PaidDocKind; docId: number; withhold: boolean; bill: OpenPayable };

type Checked = {
  data: {
    direction: "Out";
    purpose: string;
    tx_date: Date;
    partner_id: number | null;
    cash_bank_id: number;
    currency_id: number;
    bank_ref: string | null;
    note: string | null;
    cash_amount: number;
    bank_charge: number;
    settled_amount: number;
    pph_amount: number;
  };
  lines: CheckedLine[];
  balance: PaymentTotals;
  cashBankAccountId: number;
};

/** Every rule a payment must satisfy to be saved — and, run again with the bills locked, to be posted. */
export async function checkCashPayment(db: Db, input: CashPaymentInput): Promise<{ ok: true; c: Checked } | { ok: false; errors: Record<string, string> }> {
  const errors: Record<string, string> = {};
  const purpose = cashBankPurpose(String(input.purpose ?? ""));
  if (!purpose || purpose.direction !== "Out") errors.purpose = "Pilih tujuan pengeluaran.";
  const date = String(input.tx_date ?? "").trim();
  if (!DAY.test(date)) errors.tx_date = "Tanggal bayar wajib diisi.";

  // A purpose without a partner category names none (P397 RZ14).
  const partnerId = purpose && !purpose.partnerCategory ? null : Number(input.partner_id) || null;
  if (purpose && !purpose.partnerCategory) {
    // nothing to check
  } else if (!partnerId) errors.partner_id = "Pilih partner.";
  else if (purpose) {
    const p = await db.mPartner.findUnique({ where: { id: partnerId }, include: { category: true } });
    if (!p) errors.partner_id = "Partner tidak ditemukan.";
    else if (p.category.category_label !== purpose.partnerCategory) errors.partner_id = `Tujuan ini hanya untuk ${purpose.partnerCategory}.`;
    else if (p.status !== "Active") errors.partner_id = "Partner tersebut sudah nonaktif.";
  }

  const cashBankId = Number(input.cash_bank_id) || null;
  let cashBankAccountId = 0;
  // The payment is in its Kas & Bank's currency, and pays only bills in it (MC14).
  let currency = BASE_CURRENCY_LABEL;
  let currencyId = 0;
  if (!cashBankId) errors.cash_bank_id = "Pilih kas atau bank pembayar.";
  else {
    const cb = await db.mCashBank.findUnique({ where: { id: cashBankId }, include: { currency: true } });
    if (!cb) errors.cash_bank_id = "Kas & Bank tidak ditemukan.";
    else if (cb.status !== "Active") errors.cash_bank_id = "Kas & Bank tersebut sudah nonaktif.";
    else {
      cashBankAccountId = cb.account_id;
      currency = cb.currency.currency_label;
      currencyId = cb.currency_id;
    }
  }
  const scale = taxScale(currency);
  const money = (n: number) => formatMoney(n, currency);

  const charge = Number(input.bank_charge) || 0;
  if (!Number.isFinite(charge) || charge < 0 || Math.abs(charge * scale - Math.round(charge * scale)) > 1e-6) {
    errors.bank_charge = scale === 1 ? "Biaya bank harus rupiah penuh, nol atau lebih." : "Biaya bank paling banyak dua desimal, nol atau lebih.";
  }

  const raw = Array.isArray(input.lines) ? input.lines : [];
  const lines: CheckedLine[] = [];
  if (!raw.length) errors._lines = "Pilih minimal satu tagihan yang dibayar.";
  const kindOf = (l: CashPaymentLineInput): PaidDocKind =>
    Object.hasOwn(PAID_DOC_TEXT, l.doc_type) ? l.doc_type : "fin_ap_advance";
  const bills = new Map(
    (
      await openPayables(
        db,
        {
          advanceIds: raw.filter((l) => kindOf(l) === "fin_ap_advance").map((l) => Number(l.doc_id)).filter(Boolean),
          invoiceIds: raw.filter((l) => kindOf(l) === "fin_ap_invoice").map((l) => Number(l.doc_id)).filter(Boolean),
          costIds: raw.filter((l) => kindOf(l) === "sal_permit_realization").map((l) => Number(l.doc_id)).filter(Boolean),
          billIds: raw.filter((l) => kindOf(l) === "prd_cost_bill").map((l) => Number(l.doc_id)).filter(Boolean),
          creditIds: raw.filter((l) => kindOf(l) === "fin_ar_credit_note").map((l) => Number(l.doc_id)).filter(Boolean),
          chargeIds: raw.filter((l) => kindOf(l) === "fin_ap_charge").map((l) => Number(l.doc_id)).filter(Boolean),
          salesAdvanceIds: raw.filter((l) => kindOf(l) === "fin_ar_advance").map((l) => Number(l.doc_id)).filter(Boolean),
          permitAdvanceIds: raw.filter((l) => kindOf(l) === "fin_ar_permit_advance").map((l) => Number(l.doc_id)).filter(Boolean),
        }
      )
    ).map((b) => [b.key, b])
  );
  const seen = new Set<string>();
  for (const [i, l] of raw.entries()) {
    const kind = kindOf(l);
    const bill = bills.get(paidKey(kind, Number(l.doc_id)));
    if (!bill) {
      errors[lineKey(i, "doc_id")] = isRefundedAdvance(kind) ? "Uang muka ini belum menerima dana." : "Tagihan tidak ditemukan.";
      continue;
    }
    if (purpose && !purpose.settles.includes(kind)) {
      errors[lineKey(i, "doc_id")] = `${bill.no} tidak dapat dibayar dengan tujuan ini.`;
      continue;
    }
    if (seen.has(bill.key)) {
      errors[lineKey(i, "doc_id")] = `${bill.no} dipilih lebih dari sekali.`;
      continue;
    }
    seen.add(bill.key);
    if (partnerId && bill.supplierId !== partnerId) {
      errors[lineKey(i, "doc_id")] = `${bill.no} bukan tagihan partner ini.`;
      continue;
    }
    if (cashBankId && bill.currency !== currency) {
      errors[lineKey(i, "doc_id")] = `${bill.no} dalam ${bill.currency}: bayar dari Kas & Bank ${bill.currency}.`;
      continue;
    }
    if (kind === "fin_ap_advance" && bill.status !== "Issued") {
      errors[lineKey(i, "doc_id")] = `${bill.no} belum dicatat.`;
      continue;
    }
    if (kind === "sal_permit_realization" && bill.status !== "Issued") {
      errors[lineKey(i, "doc_id")] = `${bill.no} belum diterbitkan.`;
      continue;
    }
    if (kind === "prd_cost_bill" && bill.status !== "Posted") {
      errors[lineKey(i, "doc_id")] = `${bill.no} belum diposting.`;
      continue;
    }
    if (kind === "fin_ar_credit_note" && (bill.status !== "Posted" || !bill.arItemId)) {
      errors[lineKey(i, "doc_id")] = `${bill.no} belum diposting.`;
      continue;
    }
    if ((kind === "fin_ap_invoice" || kind === "fin_ap_charge") && (bill.status !== "Posted" || !bill.apItemId)) {
      errors[lineKey(i, "doc_id")] = `${bill.no} belum diposting.`;
      continue;
    }
    if (DAY.test(date) && date < bill.date) {
      errors[lineKey(i, "doc_id")] = `Tanggal bayar sebelum tanggal ${bill.no}.`;
      continue;
    }
    // PPh is always withheld where the purpose withholds (P302): no switch.
    const withhold = Boolean(purpose?.withholding);
    const problem = settledProblem(Number(l.settled), bill.open, scale);
    if (problem) {
      errors[lineKey(i, "settled")] = problem === "Melebihi sisa tagihan." ? `Melebihi sisa ${bill.no} (${money(bill.open)}).` : problem;
      continue;
    }
    const settled = settleBill({ bill, before: bill.paid, settled: Number(l.settled), withhold, scale });
    lines.push({ ...settled, kind, docId: bill.id, withhold, bill });
  }
  if (!errors._lines && Object.keys(errors).some((k) => k.startsWith("lines."))) errors._lines = "Ada tagihan yang perlu diperbaiki.";

  const sum = (f: (l: CheckedLine) => number) => lines.reduce((a, l) => a + c100(f(l)), 0) / 100;
  const paid = sum((l) => l.cash);
  // What leaves the bank is what the supplier gets plus the bank's charge (B25).
  const balance: PaymentTotals = {
    paid,
    bankCharge: charge,
    cash: (c100(paid) + c100(charge)) / 100,
    settled: sum((l) => l.settled),
    pph: sum((l) => l.pph),
  };
  if (Object.keys(errors).length || !purpose) return { ok: false, errors };
  return {
    ok: true,
    c: {
      data: {
        direction: "Out",
        purpose: purpose.key,
        tx_date: asDate(date),
        partner_id: partnerId,
        cash_bank_id: cashBankId!,
        currency_id: currencyId,
        bank_ref: String(input.bank_ref ?? "").trim() || null,
        note: String(input.note ?? "").trim() || null,
        cash_amount: balance.cash,
        bank_charge: charge,
        settled_amount: balance.settled,
        pph_amount: balance.pph,
      },
      lines,
      balance,
      cashBankAccountId,
    },
  };
}

// ------------------------------------------------------------------ writes

async function nextTxNo(db: Db, date: Date): Promise<string> {
  return nextDocumentNumber(CASH_BANK_PREFIX.Out, date, async (series) => {
    const row = await db.finCashBankTx.findFirst({ where: { tx_no: { startsWith: series } }, orderBy: { id: "desc" }, select: { tx_no: true } });
    return row?.tx_no ?? null;
  });
}

async function audit(db: Db, id: number, action: "TAMBAH" | "UPDATE", event: string, by: number) {
  await db.auditLog.create({ data: { entity_key: "fin_cash_bank_tx", row_id: id, action, event, by } });
}

async function lineRows(db: Db, lines: CheckedLine[], actorId: number, bases?: PaymentLineBase[]) {
  const typeIds: Partial<Record<PaidDocKind, number>> = {};
  for (const l of lines) typeIds[l.kind] ??= await docTypeId(db, l.kind);
  return lines.map((l, i) => ({
    line_no: i + 1,
    doc_type_id: typeIds[l.kind]!,
    doc_id: l.docId,
    settled_amount: l.settled,
    // A Draft carries no base: it is worked out when it posts.
    base_settled_amount: bases?.[i].settled ?? l.settled,
    base_transaction_amount: bases?.[i].tx ?? l.settled,
    fx_difference: bases ? (c100(bases[i].settled) - c100(bases[i].tx)) / 100 : 0,
    withhold: l.withhold,
    // Only an advance, paid or given back, books its DPP and PPN here; an Invoice's PPN was booked at the Invoice (P382).
    dpp_part: l.kind === "fin_ap_advance" || isRefundedAdvance(l.kind) ? l.dppPart : 0,
    ppn_part: l.kind === "fin_ap_advance" || isRefundedAdvance(l.kind) ? l.ppnPart : 0,
    pph_amount: l.pph,
    created_by: actorId,
    whts: { create: l.withholdings.map((w) => ({ withholding_tax_id: Number(w.key), rate: w.rate, dpp_amount: w.dpp, amount: w.amount })) },
  }));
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
    if (e instanceof ApItemOverdrawn || e instanceof ArItemOverdrawn || e instanceof InsufficientFunds) return { ok: false, errors: { _form: `Belum bisa diposting: ${e.message}` } };
    if (e instanceof PostingDryRun) return { ok: true, journal: e.lines } as T;
    throw e;
  }
}

export async function createCashPayment(input: CashPaymentInput, actorId: number): Promise<CashPaymentResult> {
  const r = await checkCashPayment(prisma, input);
  if (!r.ok) return r;
  const made = await prisma.$transaction(async (tx) => {
    const row = await tx.finCashBankTx.create({
      data: { ...r.c.data, tx_no: await nextTxNo(tx, r.c.data.tx_date), created_by: actorId, lines: { create: await lineRows(tx, r.c.lines, actorId) } },
    });
    await audit(tx, row.id, "TAMBAH", "create", actorId);
    return row;
  });
  return { ok: true, id: made.id, txNo: made.tx_no };
}

export async function updateCashPayment(id: number, input: CashPaymentInput, actorId: number): Promise<CashPaymentResult> {
  const current = await prisma.finCashBankTx.findUnique({ where: { id }, select: { status: true, tx_no: true, purpose: true, direction: true } });
  if (!current || current.direction !== "Out") return { ok: false, errors: { _form: "Pengeluaran tidak ditemukan." } };
  if (!cashBankTxIsEditable(current.status as CashBankTxStatus)) return { ok: false, errors: { _form: "Hanya pengeluaran berstatus Draft yang dapat diubah." } };
  if (input.purpose !== current.purpose) return { ok: false, errors: { purpose: "Tujuan tidak dapat diganti. Buat pengeluaran baru untuk tujuan lain." } };
  const r = await checkCashPayment(prisma, input);
  if (!r.ok) return r;
  return refusable(async () => {
    await prisma.$transaction(async (tx) => {
      const done = await tx.finCashBankTx.updateMany({ where: { id, status: "Draft" }, data: { ...r.c.data, updated_by: actorId } });
      if (done.count !== 1) throw new Refused({ _form: "Pengeluaran berubah saat diproses. Muat ulang halaman." });
      await tx.finCashBankTxLine.deleteMany({ where: { tx_id: id } });
      for (const line of await lineRows(tx, r.c.lines, actorId)) await tx.finCashBankTxLine.create({ data: { ...line, tx_id: id } });
      await audit(tx, id, "UPDATE", "update", actorId);
    });
    return { ok: true as const, id, txNo: current.tx_no };
  });
}

type StoredPayment = Prisma.FinCashBankTxGetPayload<{ include: { lines: { include: { doc_type: { select: { doc_table: true } } } } } }>;
const WITH_LINES = { lines: { include: { doc_type: { select: { doc_table: true } } } } } as const;

function asInput(t: StoredPayment): CashPaymentInput {
  return {
    purpose: t.purpose,
    tx_date: isoDay(t.tx_date),
    partner_id: t.partner_id,
    cash_bank_id: t.cash_bank_id,
    bank_ref: t.bank_ref ?? "",
    note: t.note ?? "",
    bank_charge: t.bank_charge.toNumber(),
    lines: [...t.lines]
      .sort((a, b) => a.line_no - b.line_no)
      .map((l) => ({ doc_type: l.doc_type.doc_table as PaidDocKind, doc_id: l.doc_id, settled: l.settled_amount.toNumber() })),
  };
}

// ----------------------------------------------------------------- posting

async function accountProblem(db: Db, id: number): Promise<string | null> {
  const a = await db.accAccount.findUnique({ where: { id }, select: { is_postable: true, is_active: true } });
  if (!a) return "tidak ditemukan";
  if (!a.is_postable) return "bukan account postable";
  if (!a.is_active) return "non-aktif";
  return checkAccountIsLeaf(id);
}

/** One line's base (MC12): what the money and its PPh took from the bank, and what the bill's balance released. */
type PaymentLineBase = { tx: number; settled: number; ppn: number; pph: number[] };
/** What the payment took in base: the bank at its average (P37), shared over the lines and the charge. */
type PaymentBases = { bank: number; charge: number; rate: number; lines: PaymentLineBase[] };

/**
 * The payment's base once the bank released it at its moving average (MC11):
 * that base spread over the lines' money and the charge to the cent, each PPh
 * and each advance's PPN at the same effective rate. An Invoice line's
 * `settled` is filled once its item is relieved.
 */
function paymentBases(c: Checked, bankBase: number): PaymentBases {
  const rate = c.data.cash_amount > 0 ? bankBase / c.data.cash_amount : 1;
  const shares = shareBase(bankBase, [...c.lines.map((l) => c100(l.cash)), c100(c.data.bank_charge)]);
  return {
    bank: bankBase,
    charge: shares[c.lines.length],
    rate,
    lines: c.lines.map((l, i) => {
      const pph = l.withholdings.map((w) => roundBase(w.amount * rate));
      const tx = (c100(shares[i]) + pph.reduce((a, x) => a + c100(x), 0)) / 100;
      return { tx, settled: tx, ppn: l.kind === "fin_ap_advance" ? roundBase(l.ppnPart * rate) : 0, pph };
    }),
  };
}

/**
 * The journal a checked payment writes (B26), each line in the payment's
 * currency at its base:
 *
 *   Dr Uang Muka Pembelian   per advance bill, its DPP part, naming the supplier
 *   Dr PPN Masukan           the advance bills' PPN parts
 *   Dr Hutang Usaha          per Invoice, at its own carrying rate (MC10)
 *   Dr Beban Bank            biaya bank
 *      Cr Kas & Bank            what left the bank, at its average
 *      Cr Hutang PPh            per Jenis PPh the company withheld
 *   ± Selisih Kurs           Hutang released less what the bank paid (MC12)
 *
 * A refund (P431) turns the customer's receipt round: Dr Uang Muka Penjualan /
 * Perizinan · Dr PPN Keluaran / Cr Kas & Bank · Cr PPh Dibayar Dimuka.
 */
async function buildPosting(
  db: Db,
  c: Checked,
  partnerName: string,
  b: PaymentBases
): Promise<{ ok: true; description: string; lines: JournalLineInput[] } | { ok: false; message: string }> {
  const advances = c.lines.filter((l) => l.kind === "fin_ap_advance");
  // A Tagihan Lain-lain clears Hutang Usaha like an Invoice.
  const invoices = c.lines.filter((l) => l.kind === "fin_ap_invoice" || l.kind === "fin_ap_charge");
  const costs = c.lines.filter((l) => l.kind === "sal_permit_realization");
  const productionBills = c.lines.filter((l) => l.kind === "prd_cost_bill");
  const refunds = c.lines.filter((l) => l.kind === "fin_ar_credit_note");
  const givenBack = c.lines.filter((l) => isRefundedAdvance(l.kind));
  const isRefund = Boolean(cashBankPurpose(c.data.purpose)?.refund);
  const baseOf = new Map(c.lines.map((l, i) => [l, b.lines[i]]));
  const fx = b.lines.reduce((a, l) => a + c100(l.settled) - c100(l.tx), 0) / 100;
  type Key = "purchase_advance_account" | "input_vat_account" | "bank_charge_account" | "payable_account" | "permit_cost_account" | "receivable_account" | "sales_advance_account" | "permit_advance_account" | "output_vat_account" | "fx_account";
  const keys: Key[] = [
    ...(refunds.length ? (["receivable_account"] as const) : []),
    ...(givenBack.some((l) => l.kind === "fin_ar_advance") ? (["sales_advance_account"] as const) : []),
    ...(givenBack.some((l) => l.kind === "fin_ar_permit_advance") ? (["permit_advance_account"] as const) : []),
    ...(givenBack.some((l) => l.ppnPart > 0) ? (["output_vat_account"] as const) : []),
    ...(costs.length ? (["permit_cost_account"] as const) : []),
    ...(advances.length ? (["purchase_advance_account", "input_vat_account"] as const) : []),
    ...(invoices.length ? (["payable_account"] as const) : []),
    ...(c.data.bank_charge > 0 ? (["bank_charge_account"] as const) : []),
    ...(fx !== 0 ? (["fx_account"] as const) : []),
  ];
  const mapped = await postingAccounts<Key>(keys);
  const missing: string[] = mapped.ok ? [] : [...mapped.missing];
  const whtIds = [...new Set(c.lines.flatMap((l) => l.withholdings.map((w) => Number(w.key))))];
  const taxes = new Map((await db.refWithholdingTax.findMany({ where: { id: { in: whtIds } } })).map((t) => [t.id, t]));
  for (const id of whtIds) {
    const t = taxes.get(id);
    if (!t?.account_id || (await accountProblem(db, t.account_id))) missing.push(`Account ${isRefund ? "PPh Dibayar Dimuka" : "Hutang PPh"} pada Jenis PPh ${t?.wht_label ?? id}`);
  }
  if (await accountProblem(db, c.cashBankAccountId)) missing.push("Account pada Kas & Bank yang dipilih");
  // A production bill is paid on the payable it was posted on, not today's mapping.
  const billPayables = [...new Set(productionBills.map((l) => l.bill.payableAccountId!))];
  for (const id of billPayables) if (await accountProblem(db, id)) missing.push("Account Hutang Biaya Produksi pada Tagihan Biaya");
  if (missing.length || !mapped.ok) {
    return { ok: false, message: `Belum bisa diposting — account belum diatur atau tidak dapat dipakai: ${missing.join("; ")}. Atur di Accounting › Pengaturan › Account Mapping atau pada master terkait.` };
  }
  const ids = mapped.ids as Partial<Record<Key, number>>;
  const accounts = new Map(
    (
      await db.accAccount.findMany({
        where: { id: { in: [c.cashBankAccountId, ids.purchase_advance_account, ids.input_vat_account, ids.bank_charge_account, ids.payable_account, ids.permit_cost_account, ids.receivable_account, ids.sales_advance_account, ids.permit_advance_account, ids.output_vat_account, ...billPayables, ...[...taxes.values()].map((t) => t.account_id)].filter((x): x is number => Boolean(x)) } },
        select: { id: true, require_partner: true },
      })
    ).map((a) => [a.id, a])
  );
  const base = await db.refCurrency.findFirst({ where: { currency_label: BASE_CURRENCY_LABEL }, select: { id: true } });
  // The rate a journal line states is the bank's effective one; its base is given exactly.
  const rate = Math.round(b.rate * 1e6) / 1e6 || 1;
  const line = (accountId: number, debit: number, credit: number, baseAmount: number, description: string, partnerId: number | null = null): JournalLineInput => ({
    accountId,
    partnerId: accounts.get(accountId)?.require_partner ? partnerId : null,
    currencyId: c.data.currency_id,
    rate,
    debit,
    credit,
    baseAmount,
    description,
  });
  const out: JournalLineInput[] = [];
  for (const l of advances) {
    const x = baseOf.get(l)!;
    if (l.dppPart > 0) out.push(line(ids.purchase_advance_account!, l.dppPart, 0, (c100(x.tx) - c100(x.ppn)) / 100, `Uang muka ${l.bill.no} (${l.bill.orderNo})`, c.data.partner_id));
  }
  const ppn = advances.reduce((a, l) => a + c100(l.ppnPart), 0) / 100;
  const ppnBase = advances.reduce((a, l) => a + c100(baseOf.get(l)!.ppn), 0) / 100;
  if (ppn > 0) out.push(line(ids.input_vat_account!, ppn, 0, ppnBase, `PPN Masukan uang muka — ${advances.filter((l) => l.ppnPart > 0).map((l) => l.bill.no).join(", ")}`));
  for (const l of invoices) {
    out.push(line(ids.payable_account!, l.settled, 0, baseOf.get(l)!.settled, `Pelunasan ${l.bill.no}${l.settled < l.bill.open ? " (sebagian)" : ""} (${l.bill.orderNo})`, c.data.partner_id));
  }
  // Biaya Perizinan: the Realisasi's cost, expensed without tax (Z13, P397 RZ13).
  for (const l of costs) {
    out.push(line(ids.permit_cost_account!, l.settled, 0, baseOf.get(l)!.tx, `Biaya perizinan ${l.bill.no} (${l.bill.orderNo})${l.settled < l.bill.open ? " — sebagian" : ""}`));
  }
  // Tagihan Biaya: the cost is already recorded; only the payable clears.
  for (const l of productionBills) {
    out.push(line(l.bill.payableAccountId!, l.settled, 0, baseOf.get(l)!.tx, `Pembayaran ${l.bill.no} — ${l.bill.orderNo}${l.settled < l.bill.open ? " (sebagian)" : ""}`, c.data.partner_id));
  }
  // A refund takes back customer credit held on Piutang Usaha, at the Retur item's own rate.
  for (const l of refunds) {
    out.push(line(ids.receivable_account!, l.settled, 0, baseOf.get(l)!.settled, `Pengembalian kredit retur ${l.bill.no} (${l.bill.orderNo})`, c.data.partner_id));
  }
  // An advance given back leaves its liability at the item's own rate, its PPN with it.
  for (const l of givenBack) {
    const x = baseOf.get(l)!;
    const acc = l.kind === "fin_ar_permit_advance" ? ids.permit_advance_account! : ids.sales_advance_account!;
    out.push(line(acc, l.dppPart, 0, (c100(x.settled) - c100(x.ppn)) / 100, `Pengembalian uang muka ${l.bill.no}${l.settled < l.bill.open ? " (sebagian)" : ""} (${l.bill.orderNo})`, c.data.partner_id));
    if (l.ppnPart > 0) out.push(line(ids.output_vat_account!, l.ppnPart, 0, x.ppn, `PPN Keluaran uang muka ${l.bill.no} dikembalikan`));
  }
  if (c.data.bank_charge > 0) out.push(line(ids.bank_charge_account!, c.data.bank_charge, 0, b.charge, "Biaya transfer bank"));
  const ref = c.data.bank_ref ? ` · ref ${c.data.bank_ref}` : "";
  out.push(line(c.cashBankAccountId, 0, c.data.cash_amount, b.bank, c.data.partner_id ? `Dana ${isRefund ? "dikembalikan" : "dibayar"} ke ${partnerName}${ref}` : `Dana dibayar${ref}`));
  const pphByType = new Map<number, { amount: number; base: number }>();
  for (const l of c.lines) {
    for (const [j, w] of l.withholdings.entries()) {
      const g = pphByType.get(Number(w.key)) ?? { amount: 0, base: 0 };
      g.amount = (c100(g.amount) + c100(w.amount)) / 100;
      g.base = (c100(g.base) + c100(baseOf.get(l)!.pph[j])) / 100;
      pphByType.set(Number(w.key), g);
    }
  }
  for (const [k, g] of pphByType) {
    const t = taxes.get(k)!;
    if (g.amount > 0) out.push(line(t.account_id!, 0, g.amount, g.base, isRefund ? `${t.wht_label} atas uang muka yang dikembalikan ke ${partnerName}` : `${t.wht_label} dipotong atas ${partnerName}`, c.data.partner_id));
  }
  // Hutang released at its own rate, the bank at its average: the rest is
  // selisih kurs (MC12) — a gain when more Hutang left than the bank paid.
  if (fx !== 0) {
    out.push({
      accountId: ids.fx_account!,
      partnerId: null,
      currencyId: base!.id,
      rate: 1,
      debit: Math.max(0, -fx),
      credit: Math.max(0, fx),
      description: `Selisih kurs ${isRefund ? "pengembalian dana" : "pelunasan"} — ${(isRefund ? c.lines : invoices).map((l) => l.bill.no).join(", ")}`,
    });
  }
  return { ok: true, description: `${isRefund ? "Pengembalian dana" : "Pembayaran"} ${c.lines.map((l) => l.bill.no).join(", ")} — ${partnerName}`, lines: out };
}

export async function previewCashPaymentPosting(id: number, actorId: number): Promise<JournalPreviewResult> {
  try {
    const r = await transitionCashPayment(id, "post", actorId, undefined, { dryRun: true });
    if (!r.ok) return r;
    return { ok: true, lines: await describeJournalLines(r.journal ?? []) };
  } catch (e) {
    if (e instanceof Error) return { ok: false, errors: { _form: e.message } };
    throw e;
  }
}

export type CashPaymentTransitionResult = { ok: true; journal?: JournalLineInput[] } | { ok: false; errors: Record<string, string> };

/**
 * **Posting** re-checks the stored payment with every bill locked, writes the
 * journal and the Cash Bank Book (refusing an overdraw), restates the lines as
 * posted and creates an AP item Uang Muka per advance bill paid, at its DPP
 * part — in one transaction. **Batalkan** (Draft) asks for a reason.
 */
export async function transitionCashPayment(
  id: number,
  action: CashBankTxAction,
  actorId: number,
  reason?: string,
  options: { dryRun?: boolean } = {}
): Promise<CashPaymentTransitionResult> {
  const t = await prisma.finCashBankTx.findUnique({ where: { id }, include: { ...WITH_LINES, partner: true } });
  if (!t || t.direction !== "Out") return { ok: false, errors: { _form: "Pengeluaran tidak ditemukan." } };
  const step = CASH_PAYMENT_TRANSITIONS[action];
  if (!step.from.includes(t.status as CashBankTxStatus)) return { ok: false, errors: { _form: `Pengeluaran berstatus ini tidak dapat di-${step.label.toLowerCase()}.` } };

  if (action === "cancel") {
    const why = String(reason ?? "").trim();
    if (!why) return { ok: false, errors: { reason: "Alasan pembatalan wajib diisi." } };
    await prisma.$transaction(async (tx) => {
      const done = await tx.finCashBankTx.updateMany({ where: { id, status: "Draft" }, data: { status: "Cancelled", cancel_reason: why, updated_by: actorId } });
      if (done.count !== 1) throw new Error("Pengeluaran berubah saat diproses. Muat ulang halaman.");
      await audit(tx, id, "UPDATE", "cancel", actorId);
    });
    return { ok: true };
  }

  const period = await checkTransactionDate(isoDay(t.tx_date));
  if (!period.ok) return { ok: false, errors: { _form: period.message } };
  const currency = await prisma.refCurrency.findFirst({ where: { currency_label: BASE_CURRENCY_LABEL }, select: { id: true } });
  if (!currency) return { ok: false, errors: { _form: "Mata uang dasar tidak ditemukan." } };

  return refusable(async () => {
    await prisma.$transaction(async (tx) => {
      await holdPostingPeriod(tx, isoDay(t.tx_date));
      const stored = asInput(t);
      await lockPurchaseAdvances(tx, stored.lines.filter((l) => l.doc_type === "fin_ap_advance").map((l) => Number(l.doc_id)));
      const invoiceIds = stored.lines.filter((l) => l.doc_type === "fin_ap_invoice").map((l) => Number(l.doc_id));
      if (invoiceIds.length) await lockPurchaseInvoices(tx, invoiceIds);
      const chargeIds = stored.lines.filter((l) => l.doc_type === "fin_ap_charge").map((l) => Number(l.doc_id));
      if (chargeIds.length) await lockApCharges(tx, chargeIds);
      await lockPermitRealizations(tx, stored.lines.filter((l) => l.doc_type === "sal_permit_realization").map((l) => Number(l.doc_id)));
      await lockCostBills(tx, stored.lines.filter((l) => l.doc_type === "prd_cost_bill").map((l) => Number(l.doc_id)));
      const creditIds = stored.lines.filter((l) => l.doc_type === "fin_ar_credit_note").map((l) => Number(l.doc_id));
      // An advance given back: its item, locked against an Invoice using it meanwhile.
      for (const table of ["fin_ar_advance", "fin_ar_permit_advance"] as const) {
        const ids = stored.lines.filter((l) => l.doc_type === table).map((l) => Number(l.doc_id));
        if (ids.length) await lockArItems(tx, (await advanceItemsForInvoice({ sources: { table, ids } }, tx)).map((i) => i.id));
      }
      if (creditIds.length) await lockArItems(tx, (await refundableCreditNotes({ ids: creditIds }, tx)).map((n) => n.arItemId));
      if (invoiceIds.length) await lockApItems(tx, (await settlementPurchaseInvoices({ ids: invoiceIds }, tx)).flatMap((i) => (i.apItemId ? [i.apItemId] : [])));
      if (chargeIds.length) await lockApItems(tx, (await settlementApCharges({ ids: chargeIds }, tx)).flatMap((i) => (i.apItemId ? [i.apItemId] : [])));
      const r = await checkCashPayment(tx, stored);
      if (!r.ok) throw new Refused({ _form: `Belum bisa diposting: ${Object.values(r.errors)[0]}` });
      const done = await tx.finCashBankTx.updateMany({
        where: { id, status: "Draft" },
        data: { status: "Posted", cash_amount: r.c.data.cash_amount, settled_amount: r.c.balance.settled, pph_amount: r.c.balance.pph, updated_by: actorId },
      });
      if (done.count !== 1) throw new Refused({ _form: "Pengeluaran berubah saat diproses. Muat ulang halaman." });

      const typeId = await docTypeId(tx, "fin_cash_bank_tx");
      const date = isoDay(t.tx_date);
      const note = `${t.tx_no} · ${cashBankPurpose(t.purpose)?.refund ? "Pengembalian dana" : "Pembayaran"} ${r.c.lines.map((l) => l.bill.no).join(", ")} — ${t.partner?.partner_name ?? "Tanpa partner"}`;
      const fmt = (v: number) => formatMoney(v, r.c.lines[0]?.bill.currency ?? BASE_CURRENCY_LABEL);
      // The money leaves first, at the bank's moving average (P37, MC11): what
      // it released in base is what every line and the charge are worth.
      const out = await recordCashBankEntry(tx, {
        cashBankId: t.cash_bank_id,
        date,
        type: "Transaction",
        direction: "Out",
        amount: r.c.data.cash_amount,
        sourceDocTypeId: typeId,
        sourceDocId: id,
        note,
        actorId,
      });
      const bases = paymentBases(r.c, -out.base_movement.toNumber());
      // The Biaya Perizinan and the Tagihan Biaya still record what they were
      // paid on themselves (P132); an advance bill and an Invoice have it held
      // by their AP item, below (P214).
      for (const l of r.c.lines) {
        if (l.kind === "sal_permit_realization") await recordPermitCostPaid(tx, l.docId, l.settled);
        else if (l.kind === "prd_cost_bill") await recordCostBillPaid(tx, l.docId, l.settled);
      }
      // Each advance bill paid is an Uang Muka the company now holds with the
      // supplier, in the bill's one AP item (P133), at its DPP part — in base,
      // what the money took less its PPN (MC9); the item also holds what the
      // bill has been paid (P214).
      const advanceType = r.c.lines.some((l) => l.kind === "fin_ap_advance") ? await docTypeId(tx, "fin_ap_advance") : 0;
      for (const [i, l] of r.c.lines.entries()) {
        if (l.kind !== "fin_ap_advance") continue;
        await payAdvance(tx, {
          paid: l.settled,
          documentTotal: l.bill.total,
          partnerId: t.partner_id!, // an advance bill always has its supplier: only Biaya Perizinan names none (CHECK, P397)
          currencyId: r.c.data.currency_id,
          date,
          source: { docTypeId: advanceType, docId: l.docId, no: l.bill.no },
          createdBy: { docTypeId: typeId, docId: id, no: t.tx_no },
          orderId: l.bill.orderId,
          amount: l.dppPart,
          base: (c100(bases.lines[i].tx) - c100(bases.lines[i].ppn)) / 100,
          note: `Uang muka ${l.bill.no} dibayar`,
          actorId,
        });
      }
      // Each Invoice paid lowers its AP item by all it settles (B27), at its own carrying rate (MC10).
      for (const [i, l] of r.c.lines.entries()) {
        if ((l.kind !== "fin_ap_invoice" && l.kind !== "fin_ap_charge") || !l.bill.apItemId) continue;
        bases.lines[i].settled = await settleApItem(tx, {
          itemId: l.bill.apItemId,
          event: "Payment",
          amount: l.settled,
          date,
          doc: { docTypeId: typeId, docId: id, no: t.tx_no },
          note: `Dibayar ${fmt(l.cash)}`,
          actorId,
        });
      }

      // Each refund lowers its Retur item, holding what it paid back (P214), at the item's own rate.
      for (const [i, l] of r.c.lines.entries()) {
        if (l.kind !== "fin_ar_credit_note" || !l.bill.arItemId) continue;
        bases.lines[i].settled = await settleArItem(tx, {
          itemId: l.bill.arItemId,
          event: "Payment",
          amount: l.settled,
          date,
          doc: { docTypeId: typeId, docId: id, no: t.tx_no },
          note: `Dikembalikan ${fmt(l.cash)}`,
          actorId,
        });
      }

      // An advance given back lowers its item by the DPP (*Refunded*), its PPN and PPh following at the same rate (P431).
      for (const [i, l] of r.c.lines.entries()) {
        if (!isRefundedAdvance(l.kind) || !l.bill.arItemId) continue;
        const released = await settleArItem(tx, {
          itemId: l.bill.arItemId,
          event: "Refunded",
          amount: l.dppPart,
          date,
          doc: { docTypeId: typeId, docId: id, no: t.tx_no },
          note: `Dikembalikan ${fmt(l.cash)}`,
          actorId,
        });
        bases.lines[i] = refundLineBase(l, bases.lines[i], released);
      }

      const posting = await buildPosting(tx, r.c, t.partner?.partner_name ?? "Tanpa partner", bases);
      if (!posting.ok) throw new Refused({ _form: posting.message });
      const journalLines = posting.lines;
      const journal = await postJournal(tx, {
        description: `${t.tx_no} · ${posting.description}`,
        sourceDocTypeId: typeId,
        sourceDocId: id,
        postingDate: t.tx_date,
        actorId,
        lines: journalLines,
      });
      await tx.finCashBankTx.update({
        where: { id },
        data: { journal_id: journal.id, currency_id: r.c.data.currency_id, exchange_rate: Math.round(bases.rate * 1e6) / 1e6 || 1 },
      });
      await tx.finCashBankTxLine.deleteMany({ where: { tx_id: id } });
      for (const line of await lineRows(tx, r.c.lines, actorId, bases.lines)) await tx.finCashBankTxLine.create({ data: { ...line, tx_id: id } });
      await audit(tx, id, "UPDATE", "post", actorId);
      if (options.dryRun) throw new PostingDryRun(journalLines);
    });
    return { ok: true as const };
  });
}

// ------------------------------------------------------------------- reads

export type CashPaymentListRow = {
  id: number;
  /** The document's currency, every figure on the row is in (MC3). */
  currency: string;
  txNo: string;
  date: string;
  status: CashBankTxStatus;
  purpose: string;
  partnerLabel: string;
  partnerName: string;
  cashBankLabel: string;
  bankRef: string | null;
  cash: number;
  settled: number;
  pph: number;
  lines: number;
  docs: string[];
};

export async function listCashPayments(query: RegisterQuery): Promise<Paged<CashPaymentListRow>> {
  const { rows, ...page } = await cashBankTxPage("Out", query);
  const idsOf = (kind: PaidDocKind) => [...new Set(rows.flatMap((r) => r.lines.filter((l) => l.doc_type.doc_table === kind).map((l) => l.doc_id)))];
  const [advanceNos, invoiceNos, costNos, billNos, creditNos, chargeNos, salesAdvanceNos, permitAdvanceNos] = await Promise.all([
    purchaseAdvanceNumbersByIds(idsOf("fin_ap_advance")),
    purchaseInvoiceNumbersByIds(idsOf("fin_ap_invoice")),
    permitRealizationNumbersByIds(idsOf("sal_permit_realization")),
    costBillNumbersByIds(idsOf("prd_cost_bill")),
    creditNoteNumbersByIds(idsOf("fin_ar_credit_note")),
    apChargeNumbersByIds(idsOf("fin_ap_charge")),
    salesAdvanceNumbersByIds(idsOf("fin_ar_advance")),
    permitAdvanceNumbersByIds(idsOf("fin_ar_permit_advance")),
  ]);
  const numbersOf: Record<PaidDocKind, Map<number, string>> = {
    fin_ap_advance: advanceNos,
    fin_ap_invoice: invoiceNos,
    sal_permit_realization: costNos,
    prd_cost_bill: billNos,
    fin_ar_credit_note: creditNos,
    fin_ap_charge: chargeNos,
    fin_ar_advance: salesAdvanceNos,
    fin_ar_permit_advance: permitAdvanceNos,
  };
  return {
    ...page,
    rows: rows.map((r) => ({
      id: r.id,
      currency: r.currency.currency_label,
      txNo: r.tx_no,
      date: isoDay(r.tx_date),
      status: r.status as CashBankTxStatus,
      purpose: r.purpose,
      partnerLabel: r.partner?.partner_label ?? "—",
      partnerName: r.partner?.partner_name ?? "Tanpa partner",
      cashBankLabel: r.cash_bank.cash_bank_label,
      bankRef: r.bank_ref,
      cash: r.cash_amount.toNumber(),
      settled: r.settled_amount.toNumber(),
      pph: r.pph_amount.toNumber(),
      lines: r.lines.length,
      docs: r.lines.map((l) => (numbersOf[l.doc_type.doc_table as PaidDocKind] ?? invoiceNos).get(l.doc_id) ?? "?"),
    })),
  };
}

export type CashPaymentView = {
  id: number;
  txNo: string;
  status: CashBankTxStatus;
  input: CashPaymentInput;
  partnerLabel: string;
  partnerName: string;
  cashBankLabel: string;
  cashBankName: string;
  cancelReason: string | null;
  journal: { id: number; journalNo: string } | null;
  lines: { kind: PaidDocKind; docId: number; settled: number; withhold: boolean; dppPart: number; ppnPart: number; pph: number; withholdings: { key: string; rate: number; dpp: number; amount: number }[] }[];
};

export async function getCashPayment(id: number): Promise<CashPaymentView | null> {
  const t = await prisma.finCashBankTx.findUnique({
    where: { id },
    include: {
      partner: true,
      cash_bank: true,
      journal: { select: { id: true, journal_no: true } },
      lines: { include: { whts: true, doc_type: { select: { doc_table: true } } }, orderBy: { line_no: "asc" } },
    },
  });
  if (!t || t.direction !== "Out") return null;
  return {
    id: t.id,
    txNo: t.tx_no,
    status: t.status as CashBankTxStatus,
    input: asInput(t),
    partnerLabel: t.partner?.partner_label ?? "—",
    partnerName: t.partner?.partner_name ?? "Tanpa partner",
    cashBankLabel: t.cash_bank.cash_bank_label,
    cashBankName: t.cash_bank.cash_bank_name,
    cancelReason: t.cancel_reason,
    journal: t.journal ? { id: t.journal.id, journalNo: t.journal.journal_no } : null,
    lines: t.lines.map((l) => ({
      kind: l.doc_type.doc_table as PaidDocKind,
      docId: l.doc_id,
      settled: l.settled_amount.toNumber(),
      withhold: l.withhold,
      dppPart: l.dpp_part.toNumber(),
      ppnPart: l.ppn_part.toNumber(),
      pph: l.pph_amount.toNumber(),
      withholdings: l.whts.map((w) => ({ key: String(w.withholding_tax_id), rate: w.rate.toNumber(), dpp: w.dpp_amount.toNumber(), amount: w.amount.toNumber() })),
    })),
  };
}

// --------------------------------------------------------- for the Pengajuan

/**
 * The live Biaya Perizinan payments (Draft or Posted) naming any of these
 * Realisasi. The Realisasi's action and the Pengajuan's page ask here rather
 * than reading this module's tables.
 */
export async function permitCostPayments(
  realizationIds: number[],
  db: Db = prisma
): Promise<{ id: number; txNo: string; date: string; status: string; settled: number; realizationId: number }[]> {
  if (!realizationIds.length) return [];
  const typeId = await docTypeId(db, "sal_permit_realization");
  const rows = await db.finCashBankTxLine.findMany({
    where: { doc_type_id: typeId, doc_id: { in: realizationIds }, tx: { status: { not: "Cancelled" } } },
    include: { tx: true },
    orderBy: { tx: { tx_date: "asc" } },
  });
  return rows.map((r) => ({ id: r.tx.id, txNo: r.tx.tx_no, date: isoDay(r.tx.tx_date), status: r.tx.status, settled: r.settled_amount.toNumber(), realizationId: r.doc_id }));
}

/** Why an issued Realisasi may not be cancelled once a posted Biaya Perizinan paid it (P397 RZ10), or null. */
export async function paidPermitCostRefusal(tx: Prisma.TransactionClient, realizationId: number): Promise<string | null> {
  const paid = (await permitCostPayments([realizationId], tx)).filter((p) => p.status === "Posted");
  return paid.length ? `Biaya perizinannya sudah dibayar (${paid.map((p) => p.txNo).join(", ")}).` : null;
}

// ------------------------------------------- for the Tagihan Biaya

/**
 * The live payments (Draft or Posted) naming a Tagihan Biaya, for its
 * page's *Pembayaran* card: the bill is the document a Pembayaran Biaya
 * Produksi references, so the bill shows who paid it, linked, never embedded.
 */
export async function costBillPayments(
  billId: number,
  db: Db = prisma
): Promise<{ id: number; txNo: string; date: string; status: string; settled: number }[]> {
  const typeId = await docTypeId(db, "prd_cost_bill");
  const rows = await db.finCashBankTxLine.findMany({
    where: { doc_type_id: typeId, doc_id: billId, tx: { status: { not: "Cancelled" } } },
    include: { tx: true },
    orderBy: { tx: { tx_date: "asc" } },
  });
  return rows.map((r) => ({ id: r.tx.id, txNo: r.tx.tx_no, date: isoDay(r.tx.tx_date), status: r.tx.status, settled: r.settled_amount.toNumber() }));
}
