import "server-only";

import { prisma } from "@/lib/prisma";
import type { Prisma } from "@/generated/prisma/client";
import { dateWithin, windowOf, type Paged, type RegisterQuery } from "./register-query";
import { BASE_CURRENCY_LABEL, isBaseCurrency } from "./currency";
import { roundBase, shareBase } from "./fx";
import { nextDocumentNumber } from "./document-number";
import { checkTransactionDate, holdPostingPeriod, PeriodShut } from "./fiscal";
import { PostingDryRun, describeJournalLines, postJournal, type JournalLineInput, type JournalPreviewResult } from "./journal";
import { recordCashBankEntry } from "./cash-bank";
import { ApItemOverdrawn, apAdvanceItems, lockApItems, settleApItem } from "./ap-item";
import { purchaseAdvanceNumbersByIds, settlementAdvances as settlementPurchaseAdvances } from "./ap-advance";
import { reservedAdvances as reservedPurchaseAdvances } from "./ap-invoice";
import { purchaseCreditNoteNumbersByIds, refundableSupplierCredits } from "./ap-credit-note";
import { creditHeldByDraftPurchaseApplications } from "./ap-credit-application";
import { ArItemOverdrawn, lockArItems, receiveAdvance, settleArItem } from "./ar-item";
import { checkAccountIsLeaf } from "./records";
import { lockSalesAdvances, salesAdvanceNumbersByIds, settlementAdvances, unpaidAdvanceIds } from "./ar-advance";
import { lockPermitAdvances, permitAdvanceNumbersByIds, settlementPermitAdvances, unpaidPermitAdvanceIds } from "./permit-advance";
import { lockPermitInvoices, permitInvoiceNumbersByIds, settlementPermitInvoices, unpaidPermitInvoiceIds } from "./permit-invoice";
import { arChargeNumbersByIds, lockArCharges, settlementArCharges, unpaidArChargeIds } from "./ar-charge";
import { invoiceNumbersByIds, lockSalesInvoices, settlementInvoices, unpaidSalesInvoiceIds } from "./ar-invoice";
import { postedCreditsByInvoices } from "./ar-credit-note";
import {
  advanceRefund,
  ppnChain,
  settleBill,
  settledProblem,
  type PpnRates,
  type SettlementLine,
} from "./sales-tax";
import { postingAccounts } from "./system-settings";
import {
  CASH_BANK_PREFIX,
  cashBankPurpose,
  purposesFor,
  type CashBankDirection,
  type CashBankPurpose,
  billKey,
  isAdvanceKind,
  isInvoiceKind,
  SCOPE_OF_KIND,
  SETTLED_DOC_TEXT,
  type SettledDocKind,
} from "./cash-bank-purposes";
import {
  CASH_RECEIPT_TRANSITIONS,
  cashBankTxIsEditable,
  cashReceiptTransitionAllowed,
  type CashBankTxAction,
  type CashBankTxStatus,
} from "./cash-bank-tx-workflow";
import { formatMoney } from "@/lib/format";
import { taxScale } from "./sales-tax";

/**
 * Penerimaan (and, later, Pengeluaran) Kas & Bank — the one document every
 * movement of money through a cash or bank resource is recorded on
 * (Claude-ERP.md P66–P70). Its tables are `fin_cash_bank_tx(_line, _line_wht)`
 * and nothing else names them.
 *
 * **Tujuan, then Partner, decide what one transaction may settle** (P67): the
 * purpose names the kind of document, the partner narrows it to what that one
 * partner owes. Every line is one such document, so a customer who pays three
 * bills with one transfer is one receipt matching one bank-statement line.
 *
 * Each line says what it clears of its bill — **Dilunasi** — and whether the
 * customer withheld PPh on it (P60). The PPN and PPh shares follow from
 * `sales-tax.ts`; the document balances when
 *
 *   Σ Dilunasi = dana diterima + biaya bank + Σ PPh.
 *
 * The bank charge is the company's (P68): it goes to Beban Bank and still
 * clears the bills. Leaving it out keeps the difference open on the bill.
 *
 * A Draft touches no book. Posting writes the journal and the Cash Bank Book
 * in one transaction, with every settled bill's row locked and its open amount
 * read again, so two receipts cannot both clear the last of one bill.
 *
 * One customer purpose settles advance bills and Invoices together (P83, §7.8):
 * an advance-bill line posts Cr Uang Muka Penjualan (its DPP part) and Cr PPN
 * Keluaran and creates an Uang Muka AR item; an Invoice line posts Cr Piutang
 * Usaha for all it settles and records *Pembayaran* on the Invoice's Invoice
 * AR item, whose balance is what the Invoice still asks for (U23).
 *
 * **Pengembalian Dana dari Supplier** (P431) is money the supplier gives back: a
 * Credit Note Pembelian's open credit clears Hutang Usaha, and what an Uang Muka
 * Pembelian item still holds comes back as Dr Kas & Bank · Dr Hutang PPh / Cr
 * Uang Muka Pembelian · Cr PPN Masukan. It makes no tax document.
 *
 * **A receipt never reads another receipt** (P132). What a bill has been paid
 * before is the bill's own record — an advance bill's `paid_amount`, an
 * Invoice's AR item balance — and posting adds to it. So each receipt stands
 * on its own document's state, not on the receipts before it.
 *
 * Dependencies point one way (§3.1): this module reads and writes the advance
 * through `ar-advance.ts` and the Invoice through `ar-invoice.ts` / `ar-item.ts`.
 */

type Db = Prisma.TransactionClient | typeof prisma;

// ------------------------------------------------------------------ input

export type CashReceiptLineInput = {
  /** What the line settles; an advance bill when left out (receipts saved before P83). */
  doc_type?: SettledDocKind;
  doc_id: number | null;
  /** The part of the bill this line settles, PPh included (P302); the money is it less its PPh. */
  settled: number;
};

export type CashReceiptInput = {
  purpose: string;
  tx_date: string;
  partner_id: number | null;
  cash_bank_id: number | null;
  bank_ref: string;
  note: string;
  /** The company's bank charge on the transfer (P68). */
  bank_charge: number;
  /** Kurs Terima of a foreign Kas & Bank (MC11); 1 for rupiah. */
  exchange_rate?: number | string;
  lines: CashReceiptLineInput[];
};

export type CashReceiptResult =
  | { ok: true; id: number; txNo: string }
  | { ok: false; errors: Record<string, string> };

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const asDate = (d: string) => new Date(`${d}T00:00:00Z`);
const isoDay = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : "");
const lineKey = (i: number, f: string) => `lines.${i}.${f}`;

// ------------------------------------------------------------ settlements

async function docTypeId(db: Db, table: string): Promise<number> {
  const row = await db.sysDocType.findFirst({ where: { doc_table: table }, select: { id: true } });
  if (!row) throw new Error(`Jenis dokumen ${table} belum terdaftar. Jalankan db:seed.`);
  return row.id;
}

/** The transactions that name a document, newest first — for its page. */
export async function settlementsOfDocument(
  table: string,
  id: number
): Promise<{ id: number; txNo: string; date: string; status: CashBankTxStatus; settled: number; direction: CashBankDirection }[]> {
  const typeId = await docTypeId(prisma, table);
  const rows = await prisma.finCashBankTxLine.findMany({
    where: { doc_type_id: typeId, doc_id: id },
    include: { tx: true },
    orderBy: { tx: { tx_date: "desc" } },
  });
  return rows.map((r) => ({
    id: r.tx.id,
    txNo: r.tx.tx_no,
    date: isoDay(r.tx.tx_date),
    status: r.tx.status as CashBankTxStatus,
    settled: r.settled_amount.toNumber(),
    direction: r.tx.direction as CashBankDirection,
  }));
}

/**
 * An open document as the form offers it — an advance bill or an Invoice — with
 * what is left of it. Both settle by the same rule (§7.3); they differ in what
 * is open and in how they post (§7.8).
 */
export type OpenBill = {
  kind: SettledDocKind;
  /** `kind:id`, unique across both kinds. */
  key: string;
  id: number;
  no: string;
  date: string;
  dueDate: string;
  /** The advance bill's or the Invoice's own status. */
  status: string;
  customerId: number;
  /** The agreement it belongs to — a PO Customer or a Pengajuan Perizinan (P137); none for a Tagihan Lain-lain. */
  scopeTable: "sal_customer_order" | "sal_permit_request" | null;
  orderId: number;
  orderNo: string;
  /** What it asks for, PPN included. */
  total: number;
  dpp: number;
  ppn: number;
  /** The advance bill's PPN snapshot, for its Faktur Pajak Uang Muka; null for an Invoice. */
  rates: PpnRates | null;
  withholdings: { key: string; rate: number; dpp: number; amount: number }[];
  /** An Invoice's Invoice AR item. */
  arItemId: number | null;
  /** The AP item a supplier's refund lowers: an Uang Muka or a Retur (P431). */
  apItemId?: number;
  /** Settled before this receipt. */
  paid: number;
  open: number;
  /** Its currency: only a Kas & Bank in it settles it (MC14). */
  currency: string;
};


/**
 * What a supplier may give back (P431): the free balance of each Uang Muka
 * Pembelian item (less what Draft Invoices reserve), as a bill of its own, and
 * each Credit Note Pembelian's open credit.
 */
async function supplierRefundables(db: Db, ids: { advanceIds?: number[]; creditIds?: number[] } | null): Promise<OpenBill[]> {
  const [items, credits] = await Promise.all([
    ids && !ids.advanceIds?.length ? Promise.resolve([]) : apAdvanceItems({ sources: { ids: ids?.advanceIds } }, db),
    ids && !ids.creditIds?.length ? Promise.resolve([]) : refundableSupplierCredits({ ids: ids?.creditIds, openOnly: !ids }, db),
  ]);
  if (!items.length && !credits.length) return [];
  const [bills, held, applied] = await Promise.all([
    settlementPurchaseAdvances({ ids: items.map((i) => i.sourceId) }, db),
    reservedPurchaseAdvances(db, items.map((i) => i.id)),
    credits.length ? creditHeldByDraftPurchaseApplications(db) : Promise.resolve(new Map<number, number>()),
  ]);
  const billOf = new Map(bills.map((b) => [b.id, b]));
  const side = { scopeTable: null, rates: null, arItemId: null };
  return [
    ...items.map((i): OpenBill => {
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
        ...side,
        kind: "fin_ap_advance",
        key: billKey("fin_ap_advance", b.id),
        id: b.id,
        no: b.advanceNo,
        // From the day its money first went out.
        date: i.date,
        dueDate: i.date,
        status: b.status,
        customerId: b.supplierId,
        orderId: b.orderId,
        orderNo: b.orderNo,
        ...left,
        apItemId: i.id,
        paid: 0,
        open: left.total,
        currency: b.currency,
      };
    }),
    ...credits.map((n): OpenBill => ({
      ...side,
      kind: "fin_ap_credit_note",
      key: billKey("fin_ap_credit_note", n.id),
      id: n.id,
      no: n.creditNo,
      date: n.creditDate,
      dueDate: n.creditDate,
      status: n.status,
      customerId: n.supplierId,
      orderId: n.id,
      orderNo: n.invoiceNo,
      total: n.total,
      dpp: n.total,
      ppn: 0,
      withholdings: [],
      apItemId: n.apItemId,
      paid: n.paid,
      // What a Draft Penerapan Kredit Pembelian holds is not given back (P432).
      open: Math.max(0, c100(n.total) - c100(n.paid) - c100(applied.get(n.id) ?? 0)) / 100,
      currency: n.currency,
    })),
  ];
}

async function openBills(
  db: Db,
  filter: { advanceIds?: number[]; invoiceIds?: number[]; permitAdvanceIds?: number[]; permitInvoiceIds?: number[]; chargeIds?: number[]; purchaseAdvanceIds?: number[]; supplierCreditIds?: number[]; openOnly?: boolean }
): Promise<OpenBill[]> {
  const wantAdvances = filter.openOnly || (filter.advanceIds?.length ?? 0) > 0;
  const wantInvoices = filter.openOnly || (filter.invoiceIds?.length ?? 0) > 0;
  const wantPermitAdvances = filter.openOnly || (filter.permitAdvanceIds?.length ?? 0) > 0;
  const wantPermitInvoices = filter.openOnly || (filter.permitInvoiceIds?.length ?? 0) > 0;
  const wantCharges = filter.openOnly || (filter.chargeIds?.length ?? 0) > 0;
  // An Invoice is settled net of its posted Credit Notes (P293): the two
  // modules meet here, not in each other.
  const invoicesOf = async (ids: number[] | undefined) =>
    settlementInvoices({ ids }, db, await postedCreditsByInvoices(db, ids ?? []));
  const [advances, invoices, permitAdvances, permitInvoices, charges, refundables] = await Promise.all([
    // Only bills not yet paid in full, found from totals and the receipt lines before any is read whole.
    wantAdvances
      ? filter.openOnly
        ? unpaidAdvanceIds(db).then((ids) => settlementAdvances({ ids }, db))
        : settlementAdvances({ ids: filter.advanceIds }, db)
      : Promise.resolve([]),
    // Only Invoices not paid in full: a paid one is never offered, so it is never read.
    wantInvoices
      ? filter.openOnly
        ? unpaidSalesInvoiceIds(db).then(invoicesOf)
        : invoicesOf(filter.invoiceIds)
      : Promise.resolve([]),
    // Uang Muka Perizinan (P137): the advance bill of the Perizinan flow, settled alike.
    wantPermitAdvances
      ? filter.openOnly
        ? unpaidPermitAdvanceIds(db).then((ids) => settlementPermitAdvances({ ids }, db))
        : settlementPermitAdvances({ ids: filter.permitAdvanceIds }, db)
      : Promise.resolve([]),
    // Invoice Perizinan (P137): settled like a goods Invoice, against its AR item.
    wantPermitInvoices
      ? filter.openOnly
        ? unpaidPermitInvoiceIds(db).then((ids) => settlementPermitInvoices({ ids }, db))
        : settlementPermitInvoices({ ids: filter.permitInvoiceIds }, db)
      : Promise.resolve([]),
    // Tagihan Lain-lain Penjualan: settled like an Invoice, against its AR item.
    wantCharges
      ? filter.openOnly
        ? unpaidArChargeIds(db).then((ids) => settlementArCharges({ ids }, db))
        : settlementArCharges({ ids: filter.chargeIds }, db)
      : Promise.resolve([]),
    supplierRefundables(db, filter.openOnly ? null : { advanceIds: filter.purchaseAdvanceIds, creditIds: filter.supplierCreditIds }),
  ]);
  // A document's open amount is its total less what it records as paid
  // (P132, P133) — never read from other receipts.
  const out: OpenBill[] = [
    ...advances.map((b) => {
      const p = b.paid;
      return {
        kind: "fin_ar_advance" as const,
        key: billKey("fin_ar_advance", b.id),
        id: b.id,
        no: b.advanceNo,
        date: b.advanceDate,
        dueDate: b.dueDate,
        status: b.status,
        customerId: b.customerId,
        scopeTable: "sal_customer_order" as const,
        orderId: b.orderId,
        orderNo: b.orderNo,
        total: b.total,
        dpp: b.dpp,
        ppn: b.ppn,
        rates: b.rates,
        withholdings: b.withholdings,
        arItemId: null,
        paid: p,
        open: b.total - p,
        currency: b.currency,
      };
    }),
    ...invoices.map((i) => {
      const open = i.total - i.paid;
      return {
        kind: "fin_ar_invoice" as const,
        key: billKey("fin_ar_invoice", i.id),
        id: i.id,
        no: i.invoiceNo,
        date: i.invoiceDate,
        dueDate: i.dueDate,
        status: i.status,
        customerId: i.customerId,
        scopeTable: "sal_customer_order" as const,
        orderId: i.orderId,
        orderNo: i.orderNo,
        total: i.total,
        dpp: i.dpp,
        ppn: i.ppn,
        rates: null,
        withholdings: i.withholdings,
        arItemId: i.arItemId,
        paid: i.paid,
        open,
        currency: i.currency,
      };
    }),
    ...permitAdvances.map((b) => ({
      kind: "fin_ar_permit_advance" as const,
      key: billKey("fin_ar_permit_advance", b.id),
      id: b.id,
      no: b.advanceNo,
      date: b.advanceDate,
      dueDate: b.dueDate,
      status: b.status,
      customerId: b.customerId,
      scopeTable: "sal_permit_request" as const,
      orderId: b.orderId,
      orderNo: b.orderNo,
      total: b.total,
      dpp: b.dpp,
      ppn: b.ppn,
      rates: b.rates,
      withholdings: b.withholdings,
      arItemId: null,
      paid: b.paid,
      open: b.total - b.paid,
      // Perizinan stays rupiah (MC, §6.1).
      currency: BASE_CURRENCY_LABEL,
    })),
    ...permitInvoices.map((i) => ({
      kind: "fin_ar_permit_invoice" as const,
      key: billKey("fin_ar_permit_invoice", i.id),
      id: i.id,
      no: i.invoiceNo,
      date: i.invoiceDate,
      dueDate: i.dueDate,
      status: i.status,
      customerId: i.customerId,
      scopeTable: "sal_permit_request" as const,
      orderId: i.orderId,
      orderNo: i.orderNo,
      total: i.total,
      dpp: i.dpp,
      ppn: i.ppn,
      rates: null,
      withholdings: i.withholdings,
      arItemId: i.arItemId,
      paid: i.paid,
      open: i.total - i.paid,
      currency: BASE_CURRENCY_LABEL,
    })),
    ...charges.map((c) => ({
      kind: "fin_ar_charge" as const,
      key: billKey("fin_ar_charge", c.id),
      id: c.id,
      no: c.chargeNo,
      date: c.chargeDate,
      dueDate: c.dueDate,
      status: c.status,
      customerId: c.customerId,
      scopeTable: null,
      orderId: 0,
      orderNo: c.types,
      total: c.total,
      dpp: c.dpp,
      ppn: c.ppn,
      rates: null,
      withholdings: c.withholdings,
      arItemId: c.arItemId,
      paid: c.paid,
      open: c.total - c.paid,
      // Rupiah only for now.
      currency: BASE_CURRENCY_LABEL,
    })),
    ...refundables,
  ];
  // Oldest due first: the order the picker lists them and Bagikan Dana spends in.
  return out.sort((a, b) => (a.dueDate === b.dueDate ? (a.date === b.date ? a.id - b.id : a.date < b.date ? -1 : 1) : a.dueDate < b.dueDate ? -1 : 1));
}

/** What Draft refunds take of each Credit Note Pembelian, for the Penerapan Kredit Pembelian (P432). */
export async function draftRefundsByPurchaseCreditNotes(db: Db, ids: number[]): Promise<Map<number, number>> {
  if (!ids.length) return new Map();
  const rows = await db.finCashBankTxLine.groupBy({
    by: ["doc_id"],
    where: { doc_id: { in: ids }, doc_type: { doc_table: "fin_ap_credit_note" }, tx: { status: "Draft" } },
    _sum: { settled_amount: true },
  });
  return new Map(rows.map((r) => [r.doc_id, r._sum.settled_amount?.toNumber() ?? 0]));
}

/** Every document still open to receive, for the register's overview tiles. An Uang Muka Pembelian waits for its Invoice, not for a refund. */
export async function openReceivables(): Promise<OpenBill[]> {
  return (await openBills(prisma, { openOnly: true })).filter((b) => b.open > 0 && b.kind !== "fin_ap_advance");
}

// ---------------------------------------------------------------- options

export type ReceiptPartnerOption = { id: number; label: string; name: string; active: boolean; category: string };
export type ReceiptCashBankOption = { id: number; label: string; name: string; active: boolean; type: string; balance: number; currency: string };

export type CashReceiptOptions = {
  purposes: CashBankPurpose[];
  partners: ReceiptPartnerOption[];
  cashBanks: ReceiptCashBankOption[];
  /** Every issued bill still open — the form narrows them to the partner. */
  bills: OpenBill[];
  /** Jenis PPh labels by id, for the withholding columns. */
  withholdingLabels: Record<string, string>;
};

/**
 * What the form offers. `current` is the transaction being edited: its own
 * bills are always included, open or not, so the form still shows what it
 * holds, and its own lines never count against the bills.
 */
export async function cashReceiptOptions(
  current: { id: number; docs: { kind: SettledDocKind; id: number }[] } | null = null
): Promise<CashReceiptOptions> {
  const purposes = [...purposesFor("In")];
  const [partners, cashBanks, taxes] = await Promise.all([
    prisma.mPartner.findMany({
      where: { category: { category_label: { in: [...new Set(purposes.flatMap((p) => (p.partnerCategory ? [p.partnerCategory] : [])))] } } },
      include: { category: true },
      orderBy: { partner_label: "asc" },
    }),
    prisma.mCashBank.findMany({
      include: { book_balance: true, currency: true },
      orderBy: { cash_bank_label: "asc" },
    }),
    prisma.refWithholdingTax.findMany({ select: { id: true, wht_label: true } }),
  ]);
  const issued = await openBills(prisma, { openOnly: true });
  const mine = new Set((current?.docs ?? []).map((d) => billKey(d.kind, d.id)));
  const missing = (current?.docs ?? []).filter((d) => !issued.some((b) => b.key === billKey(d.kind, d.id)));
  const own = missing.length
    ? await openBills(
        prisma,
        {
          advanceIds: missing.filter((d) => d.kind === "fin_ar_advance").map((d) => d.id),
          invoiceIds: missing.filter((d) => d.kind === "fin_ar_invoice").map((d) => d.id),
          permitAdvanceIds: missing.filter((d) => d.kind === "fin_ar_permit_advance").map((d) => d.id),
          permitInvoiceIds: missing.filter((d) => d.kind === "fin_ar_permit_invoice").map((d) => d.id),
          chargeIds: missing.filter((d) => d.kind === "fin_ar_charge").map((d) => d.id),
          purchaseAdvanceIds: missing.filter((d) => d.kind === "fin_ap_advance").map((d) => d.id),
          supplierCreditIds: missing.filter((d) => d.kind === "fin_ap_credit_note").map((d) => d.id),
        }
      )
    : [];
  return {
    purposes,
    partners: partners.map((p) => ({
      id: p.id,
      label: p.partner_label,
      name: p.partner_name,
      active: p.status === "Active",
      category: p.category.category_label,
    })),
    cashBanks: cashBanks.map((c) => ({
      id: c.id,
      label: c.cash_bank_label,
      name: c.cash_bank_name,
      active: c.status === "Active",
      type: c.cash_bank_type,
      balance: c.book_balance?.balance.toNumber() ?? 0,
      currency: c.currency.currency_label,
    })),
    bills: [...issued.filter((b) => b.open > 0 || mine.has(b.key)), ...own],
    withholdingLabels: Object.fromEntries(taxes.map((t) => [String(t.id), t.wht_label])),
  };
}

// ------------------------------------------------------------- validation

/**
 * The document's figures, all following from its lines (P76): what the lines
 * received, less the bank charge, is what reached the bank; what they cleared
 * is that money plus the charge plus the PPh withheld.
 */
export type ReceiptTotals = { received: number; bankCharge: number; cash: number; settled: number; pph: number };

type CheckedLine = SettlementLine & { kind: SettledDocKind; docId: number; withhold: boolean; bill: OpenBill };

type Checked = {
  data: {
    direction: CashBankDirection;
    purpose: string;
    tx_date: Date;
    partner_id: number;
    cash_bank_id: number;
    currency_id: number;
    exchange_rate: number;
    bank_ref: string | null;
    note: string | null;
    cash_amount: number;
    bank_charge: number;
    settled_amount: number;
    pph_amount: number;
  };
  lines: CheckedLine[];
  balance: ReceiptTotals;
  cashBankAccountId: number;
};

/**
 * Every rule a receipt must satisfy to be saved — and, run again inside the
 * posting transaction with the bills locked, to be posted.
 */
export async function checkCashReceipt(
  db: Db,
  input: CashReceiptInput
): Promise<{ ok: true; c: Checked } | { ok: false; errors: Record<string, string> }> {
  const errors: Record<string, string> = {};

  const purpose = cashBankPurpose(String(input.purpose ?? ""));
  if (!purpose || purpose.direction !== "In") errors.purpose = "Pilih tujuan penerimaan.";

  const date = String(input.tx_date ?? "").trim();
  if (!DAY.test(date)) errors.tx_date = "Tanggal terima wajib diisi.";

  const partnerId = Number(input.partner_id) || null;
  if (!partnerId) errors.partner_id = "Pilih partner.";
  else if (purpose) {
    const p = await db.mPartner.findUnique({ where: { id: partnerId }, include: { category: true } });
    if (!p) errors.partner_id = "Partner tidak ditemukan.";
    else if (p.category.category_label !== purpose.partnerCategory) {
      errors.partner_id = `Tujuan ini hanya untuk ${purpose.partnerCategory}.`;
    } else if (p.status !== "Active") errors.partner_id = "Partner tersebut sudah nonaktif.";
  }

  const cashBankId = Number(input.cash_bank_id) || null;
  let cashBankAccountId = 0;
  // The receipt is in its Kas & Bank's currency, and settles only bills in it (MC14).
  let currency = BASE_CURRENCY_LABEL;
  let currencyId = 0;
  if (!cashBankId) errors.cash_bank_id = "Pilih kas atau bank penerima.";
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
  // Money arriving in a foreign Kas & Bank states the rate it came at (MC11).
  let rate = 1;
  if (!isBaseCurrency(currency)) {
    rate = Number(String(input.exchange_rate ?? "").replace(",", "."));
    if (!Number.isFinite(rate) || !(rate > 0)) errors.exchange_rate = `Isi Kurs Terima ${currency} ke ${BASE_CURRENCY_LABEL}.`;
  }

  const charge = Number(input.bank_charge) || 0;
  if (!Number.isFinite(charge) || charge < 0 || Math.abs(charge * scale - Math.round(charge * scale)) > 1e-6) {
    errors.bank_charge = scale === 1 ? "Biaya bank harus rupiah penuh, nol atau lebih." : "Biaya bank paling banyak dua desimal, nol atau lebih.";
  }

  // ---- lines: documents of the purpose's kind, owed by the partner (P67)
  const raw = Array.isArray(input.lines) ? input.lines : [];
  const lines: CheckedLine[] = [];
  if (!raw.length) errors._lines = "Pilih minimal satu tagihan yang dibayar.";
  const kindOf = (l: CashReceiptLineInput): SettledDocKind =>
    l.doc_type && Object.hasOwn(SETTLED_DOC_TEXT, l.doc_type) ? l.doc_type : "fin_ar_advance";
  const idsOf = (kind: SettledDocKind) => raw.filter((l) => kindOf(l) === kind).map((l) => Number(l.doc_id)).filter(Boolean);
  const bills = new Map(
    (
      await openBills(db, {
        advanceIds: idsOf("fin_ar_advance"),
        invoiceIds: idsOf("fin_ar_invoice"),
        permitAdvanceIds: idsOf("fin_ar_permit_advance"),
        permitInvoiceIds: idsOf("fin_ar_permit_invoice"),
        chargeIds: idsOf("fin_ar_charge"),
        purchaseAdvanceIds: idsOf("fin_ap_advance"),
        supplierCreditIds: idsOf("fin_ap_credit_note"),
      })
    ).map((b) => [b.key, b])
  );
  const seen = new Set<string>();
  for (const [i, l] of raw.entries()) {
    const kind = kindOf(l);
    const id = Number(l.doc_id);
    const bill = bills.get(billKey(kind, id));
    if (!bill) {
      errors[lineKey(i, "doc_id")] = kind === "fin_ap_advance" ? "Uang muka ini belum dibayar." : kind === "fin_ap_credit_note" ? "Credit Note belum diposting." : "Tagihan tidak ditemukan.";
      continue;
    }
    if (purpose && !purpose.settles.includes(kind)) {
      errors[lineKey(i, "doc_id")] = `${bill.no} tidak dapat dilunasi dengan tujuan ini.`;
      continue;
    }
    if (seen.has(bill.key)) {
      errors[lineKey(i, "doc_id")] = `${bill.no} dipilih lebih dari sekali.`;
      continue;
    }
    seen.add(bill.key);
    if (partnerId && bill.customerId !== partnerId) {
      errors[lineKey(i, "doc_id")] = `${bill.no} bukan tagihan partner ini.`;
      continue;
    }
    if (cashBankId && bill.currency !== currency) {
      errors[lineKey(i, "doc_id")] = `${bill.no} dalam ${bill.currency}: lunasi dari Kas & Bank ${bill.currency}.`;
      continue;
    }
    if (isAdvanceKind(kind) && bill.status !== "Issued") {
      errors[lineKey(i, "doc_id")] = `${bill.no} tidak berstatus Diterbitkan.`;
      continue;
    }
    if (isInvoiceKind(kind) && (bill.status !== "Posted" || !bill.arItemId)) {
      errors[lineKey(i, "doc_id")] = `${bill.no} belum diposting atau tidak menyisakan piutang.`;
      continue;
    }
    if (DAY.test(date) && date < bill.date) {
      errors[lineKey(i, "doc_id")] = `Tanggal terima sebelum tanggal ${bill.no}.`;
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
    lines.push({ ...settled, kind, docId: id, withhold, bill });
  }
  if (!errors._lines && Object.keys(errors).some((k) => k.startsWith("lines."))) {
    errors._lines = "Ada tagihan yang perlu diperbaiki.";
  }

  const c100 = (n: number) => Math.round(n * 100);
  const sum = (f: (l: CheckedLine) => number) => lines.reduce((a, l) => a + c100(f(l)), 0) / 100;
  const received = sum((l) => l.cash);
  const balance: ReceiptTotals = {
    received,
    bankCharge: charge,
    cash: (c100(received) - c100(charge)) / 100,
    settled: sum((l) => l.settled),
    pph: sum((l) => l.pph),
  };
  if (!errors.bank_charge && !errors._lines && lines.length && charge >= received) {
    errors.bank_charge = "Biaya bank harus lebih kecil dari total diterima.";
  }

  if (Object.keys(errors).length || !purpose) return { ok: false, errors };
  return {
    ok: true,
    c: {
      data: {
        direction: purpose.direction,
        purpose: purpose.key,
        tx_date: asDate(date),
        partner_id: partnerId!,
        cash_bank_id: cashBankId!,
        currency_id: currencyId,
        exchange_rate: rate,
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

async function nextTxNo(db: Db, direction: CashBankDirection, date: Date): Promise<string> {
  return nextDocumentNumber(CASH_BANK_PREFIX[direction], date, async (series) => {
    const row = await db.finCashBankTx.findFirst({
      where: { tx_no: { startsWith: series } },
      orderBy: { id: "desc" },
      select: { tx_no: true },
    });
    return row?.tx_no ?? null;
  });
}

async function audit(db: Db, id: number, action: "TAMBAH" | "UPDATE", event: string, by: number) {
  await db.auditLog.create({ data: { entity_key: "fin_cash_bank_tx", row_id: id, action, event, by } });
}

/** The doc type ids lines are stored with, by kind. */
async function kindTypeIds(db: Db): Promise<Record<SettledDocKind, number>> {
  return {
    fin_ar_advance: await docTypeId(db, "fin_ar_advance"),
    fin_ar_invoice: await docTypeId(db, "fin_ar_invoice"),
    fin_ar_permit_advance: await docTypeId(db, "fin_ar_permit_advance"),
    fin_ar_permit_invoice: await docTypeId(db, "fin_ar_permit_invoice"),
    fin_ar_charge: await docTypeId(db, "fin_ar_charge"),
    fin_ap_advance: await docTypeId(db, "fin_ap_advance"),
    fin_ap_credit_note: await docTypeId(db, "fin_ap_credit_note"),
  };
}

/** One line's base (MC12): what the money and its PPh brought, and what the bill's balance released. */
export type LineBase = { tx: number; settled: number; ppn: number; pph: number[] };

/** A line that books its own DPP and PPN: an advance received, or one a supplier gives back. */
const splitsPpn = (k: SettledDocKind) => isAdvanceKind(k) || k === "fin_ap_advance";

/**
 * A refunded advance's base once its item released `released` for the DPP
 * (P431): the PPN and PPh booked with it are reversed at the same carrying rate,
 * so only the money itself can leave a selisih kurs.
 */
export function refundLineBase(l: SettlementLine, was: LineBase, released: number): LineBase {
  const rate = released / l.dppPart;
  const total = (xs: number[]) => xs.reduce((a, x) => a + c100(x), 0);
  const ppn = roundBase(l.ppnPart * rate);
  const pph = l.withholdings.map((w) => roundBase(w.amount * rate));
  return { tx: (c100(was.tx) - total(was.pph) + total(pph)) / 100, settled: (c100(released) + c100(ppn)) / 100, ppn, pph };
}

function lineRows(typeIds: Record<SettledDocKind, number>, lines: CheckedLine[], actorId: number, bases?: LineBase[]) {
  return lines.map((l, i) => ({
    line_no: i + 1,
    doc_type_id: typeIds[l.kind],
    doc_id: l.docId,
    settled_amount: l.settled,
    // A Draft carries no base: it is worked out when it posts.
    base_settled_amount: bases?.[i].settled ?? l.settled,
    base_transaction_amount: bases?.[i].tx ?? l.settled,
    fx_difference: bases ? (Math.round(bases[i].settled * 100) - Math.round(bases[i].tx * 100)) / 100 : 0,
    withhold: l.withhold,
    // Only an advance, received or given back, books its DPP and PPN here; an Invoice's PPN was booked at the Invoice (P382).
    dpp_part: splitsPpn(l.kind) ? l.dppPart : 0,
    ppn_part: splitsPpn(l.kind) ? l.ppnPart : 0,
    pph_amount: l.pph,
    created_by: actorId,
    whts: {
      create: l.withholdings.map((w) => ({
        withholding_tax_id: Number(w.key),
        rate: w.rate,
        dpp_amount: w.dpp,
        amount: w.amount,
      })),
    },
  }));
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
    if (e instanceof PeriodShut) return { ok: false, errors: { _form: e.message } };
    if (e instanceof ArItemOverdrawn || e instanceof ApItemOverdrawn) return { ok: false, errors: { _form: `Belum bisa diposting: ${e.message}` } };
    // A dry run reached the end of the posting: its journal, with every write rolled back (P103).
    if (e instanceof PostingDryRun) return { ok: true, journal: e.lines } as T;
    throw e;
  }
}

export async function createCashReceipt(input: CashReceiptInput, actorId: number): Promise<CashReceiptResult> {
  const r = await checkCashReceipt(prisma, input);
  if (!r.ok) return r;
  const made = await prisma.$transaction(async (tx) => {
    const typeIds = await kindTypeIds(tx);
    const row = await tx.finCashBankTx.create({
      data: {
        ...r.c.data,
        tx_no: await nextTxNo(tx, r.c.data.direction, r.c.data.tx_date),
        created_by: actorId,
        lines: { create: lineRows(typeIds, r.c.lines, actorId) },
      },
    });
    await audit(tx, row.id, "TAMBAH", "create", actorId);
    return row;
  });
  return { ok: true, id: made.id, txNo: made.tx_no };
}

export async function updateCashReceipt(id: number, input: CashReceiptInput, actorId: number): Promise<CashReceiptResult> {
  const current = await prisma.finCashBankTx.findUnique({ where: { id }, select: { status: true, tx_no: true, purpose: true } });
  if (!current) return { ok: false, errors: { _form: "Penerimaan tidak ditemukan." } };
  if (!cashBankTxIsEditable(current.status as CashBankTxStatus)) {
    return { ok: false, errors: { _form: "Hanya penerimaan berstatus Draft yang dapat diubah." } };
  }
  if (input.purpose !== current.purpose) {
    return { ok: false, errors: { purpose: "Tujuan tidak dapat diganti. Buat penerimaan baru untuk tujuan lain." } };
  }
  const r = await checkCashReceipt(prisma, input);
  if (!r.ok) return r;
  return refusable(async () => {
    await prisma.$transaction(async (tx) => {
      const typeIds = await kindTypeIds(tx);
      const done = await tx.finCashBankTx.updateMany({
        where: { id, status: "Draft" },
        data: { ...r.c.data, updated_by: actorId },
      });
      if (done.count !== 1) throw new Refused({ _form: "Penerimaan berubah saat diproses. Muat ulang halaman." });
      // A Draft's lines are nobody's reference yet, so they are replaced whole.
      await tx.finCashBankTxLine.deleteMany({ where: { tx_id: id } });
      for (const line of lineRows(typeIds, r.c.lines, actorId)) {
        await tx.finCashBankTxLine.create({ data: { ...line, tx_id: id } });
      }
      await audit(tx, id, "UPDATE", "update", actorId);
    });
    return { ok: true as const, id, txNo: current.tx_no };
  });
}

/** A stored receipt, back in the shape `checkCashReceipt` reads. */
type StoredReceipt = Prisma.FinCashBankTxGetPayload<{ include: { lines: { include: { doc_type: { select: { doc_table: true } } } } } }>;
const WITH_LINES = { lines: { include: { doc_type: { select: { doc_table: true } } } } } as const;

function asInput(t: StoredReceipt): CashReceiptInput {
  return {
    purpose: t.purpose,
    tx_date: isoDay(t.tx_date),
    partner_id: t.partner_id,
    cash_bank_id: t.cash_bank_id,
    bank_ref: t.bank_ref ?? "",
    note: t.note ?? "",
    bank_charge: t.bank_charge.toNumber(),
    exchange_rate: t.exchange_rate.toNumber(),
    lines: [...t.lines]
      .sort((a, b) => a.line_no - b.line_no)
      .map((l) => ({
        doc_type: l.doc_type.doc_table as SettledDocKind,
        doc_id: l.doc_id,
        settled: l.settled_amount.toNumber(),
      })),
  };
}

// ----------------------------------------------------------------- posting

/** A journal line as the posting dialog shows it and the posting writes it. */
export type PostingLine = {
  accountId: number;
  accountNo: string;
  accountName: string;
  partnerId: number | null;
  debit: number;
  credit: number;
  /** Its base in rupiah (MC12); selisih kurs is base only. */
  base?: number;
  inBase?: boolean;
  description: string;
};

/** What the receipt brings in base (MC11, MC12): each line's money and PPh at Kurs Terima, what each bill released. */
type ReceiptBases = { bank: number; charge: number; lines: LineBase[] };

const c100 = (n: number) => Math.round(n * 100);

/**
 * The transaction's base at Kurs Terima: the money received and the charge at
 * the rate, the received base spread over the lines by their money to the cent,
 * each PPh at the rate, an advance's PPN at the rate. An Invoice line's
 * `settled` is filled once its item is relieved.
 */
function receiptBases(c: Checked): ReceiptBases {
  const rate = c.data.exchange_rate;
  const received = roundBase(c.balance.received * rate);
  const charge = roundBase(c.balance.bankCharge * rate);
  const cash = shareBase(received, c.lines.map((l) => c100(l.cash)));
  return {
    bank: (c100(received) - c100(charge)) / 100,
    charge,
    lines: c.lines.map((l, i) => {
      const pph = l.withholdings.map((w) => roundBase(w.amount * rate));
      const tx = (c100(cash[i]) + pph.reduce((a, x) => a + c100(x), 0)) / 100;
      return { tx, settled: tx, ppn: isAdvanceKind(l.kind) ? roundBase(l.ppnPart * rate) : 0, pph };
    }),
  };
}

type Posting = { ok: true; description: string; lines: PostingLine[] } | { ok: false; message: string };

/**
 * The journal a checked receipt writes (P66, `tax_concept.md` §9, §7.8):
 *
 *   Dr Kas & Bank           dana diterima
 *   Dr Beban Bank           biaya bank
 *   Dr PPh Dibayar Dimuka   per Jenis PPh
 *      Cr Uang Muka Penjualan   per advance bill, its DPP part, naming the customer
 *      Cr PPN Keluaran          the advance bills' PPN parts
 *      Cr Piutang Usaha         per Invoice, all it settles, naming the customer
 *
 * A supplier's refund (P431) credits Uang Muka Pembelian and PPN Masukan per
 * advance given back, Hutang Usaha per Credit Note, and debits Hutang PPh.
 *
 * Every account is resolved against the master; a missing or unusable one
 * refuses the posting by name, never falls back.
 */
async function buildPosting(db: Db, c: Checked, partnerName: string, b: ReceiptBases): Promise<Posting> {
  const fx = b.lines.reduce((a, l) => a + c100(l.settled) - c100(l.tx), 0) / 100;
  const needCharge = c.data.bank_charge > 0;
  const advances = c.lines.filter((l) => isAdvanceKind(l.kind));
  const invoices = c.lines.filter((l) => isInvoiceKind(l.kind));
  const givenBack = c.lines.filter((l) => l.kind === "fin_ap_advance");
  const supplierCredits = c.lines.filter((l) => l.kind === "fin_ap_credit_note");
  const isRefund = Boolean(cashBankPurpose(c.data.purpose)?.refund);
  // An account is asked for only where it is used: a setting blocks only there.
  // Each advance bill sits in its own liability: goods on Uang Muka Penjualan,
  // Perizinan on Uang Muka Perizinan (P137).
  type Key = "sales_advance_account" | "permit_advance_account" | "output_vat_account" | "bank_charge_account" | "receivable_account" | "purchase_advance_account" | "input_vat_account" | "payable_account" | "fx_account";
  const keys: Key[] = [
    ...(advances.some((l) => l.kind === "fin_ar_advance") ? (["sales_advance_account"] as const) : []),
    ...(advances.some((l) => l.kind === "fin_ar_permit_advance") ? (["permit_advance_account"] as const) : []),
    ...(advances.length ? (["output_vat_account"] as const) : []),
    ...(invoices.length ? (["receivable_account"] as const) : []),
    ...(givenBack.length ? (["purchase_advance_account"] as const) : []),
    ...(givenBack.some((l) => l.ppnPart > 0) ? (["input_vat_account"] as const) : []),
    ...(supplierCredits.length ? (["payable_account"] as const) : []),
    ...(needCharge ? (["bank_charge_account"] as const) : []),
    ...(fx !== 0 ? (["fx_account"] as const) : []),
  ];
  const mapped = await postingAccounts<Key>(keys);
  const missing: string[] = mapped.ok ? [] : [...mapped.missing];

  // PPh accounts sit on each Jenis PPh (P44).
  const whtIds = [...new Set(c.lines.flatMap((l) => l.withholdings.map((w) => Number(w.key))))];
  const taxes = new Map(
    (await db.refWithholdingTax.findMany({ where: { id: { in: whtIds } } })).map((t) => [t.id, t])
  );
  for (const id of whtIds) {
    const t = taxes.get(id);
    const acc = t?.account_id;
    if (!acc || (await accountProblem(db, acc))) missing.push(`Account ${isRefund ? "Hutang PPh" : "PPh Dibayar Dimuka"} pada Jenis PPh ${t?.wht_label ?? id}`);
  }
  if (await accountProblem(db, c.cashBankAccountId)) missing.push("Account pada Kas & Bank yang dipilih");
  if (missing.length || !mapped.ok) {
    return {
      ok: false,
      message: `Belum bisa diposting — account belum diatur atau tidak dapat dipakai: ${missing.join("; ")}. Atur di Accounting › Pengaturan › Account Mapping atau pada master terkait.`,
    };
  }
  const ids = mapped.ids as Partial<Record<Key, number>>;
  const advanceAcc = ids.sales_advance_account ?? 0;
  const permitAdvanceAcc = ids.permit_advance_account ?? 0;
  const advanceAccOf = (kind: SettledDocKind) => (kind === "fin_ar_permit_advance" ? permitAdvanceAcc : advanceAcc);
  const vatAcc = ids.output_vat_account ?? 0;
  const arAcc = ids.receivable_account ?? 0;

  const accounts = new Map(
    (
      await db.accAccount.findMany({
        where: {
          id: {
            in: [c.cashBankAccountId, advanceAcc, permitAdvanceAcc, vatAcc, arAcc, ids.purchase_advance_account, ids.input_vat_account, ids.payable_account, ids.bank_charge_account, ids.fx_account, ...[...taxes.values()].map((t) => t.account_id)].filter(
              (x): x is number => Boolean(x)
            ),
          },
        },
        select: { id: true, account_label: true, account_name: true, require_partner: true, partner_category: { select: { category_label: true } } },
      })
    ).map((a) => [a.id, a])
  );
  const partnerSide = isRefund ? "Supplier" : "Customer";
  for (const accId of [advanceAcc, permitAdvanceAcc, arAcc, ids.purchase_advance_account ?? 0, ids.payable_account ?? 0]) {
    const a = accounts.get(accId);
    if (a?.partner_category && a.partner_category.category_label !== partnerSide) {
      return { ok: false, message: `Account ${a.account_label} mewajibkan partner ${a.partner_category.category_label}, bukan ${partnerSide}.` };
    }
  }
  const line = (accountId: number, debit: number, credit: number, description: string, partnerId: number | null = null, base?: number): PostingLine => {
    const a = accounts.get(accountId)!;
    return {
      accountId,
      accountNo: a.account_label,
      accountName: a.account_name,
      // A line names the partner where its account keeps positions per partner.
      partnerId: a.require_partner ? partnerId : null,
      debit,
      credit,
      base,
      description,
    };
  };

  const ref = c.data.bank_ref ? ` · ref ${c.data.bank_ref}` : "";
  const baseOf = new Map(c.lines.map((l, i) => [l, b.lines[i]]));
  const out: PostingLine[] = [line(c.cashBankAccountId, c.data.cash_amount, 0, `Dana diterima dari ${partnerName}${ref}`, null, b.bank)];
  if (needCharge) {
    out.push(line(ids.bank_charge_account!, c.data.bank_charge, 0, "Biaya transfer dipotong bank", null, b.charge));
  }
  const pphByType = new Map<number, { amount: number; base: number }>();
  for (const l of c.lines) {
    for (const [j, w] of l.withholdings.entries()) {
      const k = Number(w.key);
      const g = pphByType.get(k) ?? { amount: 0, base: 0 };
      g.amount = (c100(g.amount) + c100(w.amount)) / 100;
      g.base = (c100(g.base) + c100(baseOf.get(l)!.pph[j])) / 100;
      pphByType.set(k, g);
    }
  }
  for (const [k, g] of pphByType) {
    const t = taxes.get(k)!;
    out.push(line(t.account_id!, g.amount, 0, isRefund ? `${t.wht_label} atas uang muka yang dikembalikan ${partnerName}` : `${t.wht_label} dipotong ${partnerName} — bukti potong menunggu`, c.data.partner_id, g.base));
  }
  // An advance's DPP part is what the line brought less its PPN at Kurs Terima: no selisih kurs (MC9).
  for (const l of advances) {
    const x = baseOf.get(l)!;
    if (l.dppPart > 0) out.push(line(advanceAccOf(l.kind), 0, l.dppPart, `Uang muka ${l.bill.no} (${l.bill.orderNo})`, c.data.partner_id, (c100(x.tx) - c100(x.ppn)) / 100));
  }
  const ppn = advances.reduce((a, l) => a + c100(l.ppnPart), 0) / 100;
  const ppnBase = advances.reduce((a, l) => a + c100(baseOf.get(l)!.ppn), 0) / 100;
  if (ppn > 0) out.push(line(vatAcc, 0, ppn, `PPN uang muka terutang saat diterima — ${advances.filter((l) => l.ppnPart > 0).map((l) => l.bill.no).join(", ")}`, null, ppnBase));
  // An Invoice's PPN was booked at the Invoice: all it settles clears Piutang (U25), at its own carrying rate (MC10).
  for (const l of invoices) {
    out.push(line(arAcc, 0, l.settled, `Pelunasan ${l.bill.no}${l.settled < l.bill.open ? " (sebagian)" : ""} (${l.bill.orderNo})`, c.data.partner_id, baseOf.get(l)!.settled));
  }
  // A supplier's advance given back leaves at the item's own rate, its PPN with it (P431).
  for (const l of givenBack) {
    const x = baseOf.get(l)!;
    out.push(line(ids.purchase_advance_account!, 0, l.dppPart, `Pengembalian uang muka ${l.bill.no}${l.settled < l.bill.open ? " (sebagian)" : ""} (${l.bill.orderNo})`, c.data.partner_id, (c100(x.settled) - c100(x.ppn)) / 100));
    if (l.ppnPart > 0) out.push(line(ids.input_vat_account!, 0, l.ppnPart, `PPN Masukan uang muka ${l.bill.no} dikembalikan`, null, x.ppn));
  }
  // The Credit Note lowered Hutang Usaha; the money received closes that credit.
  for (const l of supplierCredits) {
    out.push(line(ids.payable_account!, 0, l.settled, `Pengembalian kredit retur ${l.bill.no} (${l.bill.orderNo})`, c.data.partner_id, baseOf.get(l)!.settled));
  }
  // Piutang released at its own rate, the money at Kurs Terima: the rest is
  // selisih kurs (MC12) — a loss when more Piutang left than the money brought.
  if (fx !== 0) out.push({ ...line(ids.fx_account!, Math.max(0, fx), Math.max(0, -fx), `Selisih kurs ${isRefund ? "pengembalian dana" : "pelunasan"} — ${(isRefund ? c.lines : invoices).map((l) => l.bill.no).join(", ")}`), inBase: true });

  return {
    ok: true,
    description: `${isRefund ? "Pengembalian dana" : "Penerimaan"} ${c.lines.map((l) => l.bill.no).join(", ")} — ${partnerName}`,
    lines: out,
  };
}

/** Why an account may not be posted to, or null. */
async function accountProblem(db: Db, id: number): Promise<string | null> {
  const a = await db.accAccount.findUnique({ where: { id }, select: { is_postable: true, is_active: true } });
  if (!a) return "tidak ditemukan";
  if (!a.is_postable) return "bukan account postable";
  if (!a.is_active) return "non-aktif";
  return checkAccountIsLeaf(id);
}

/**
 * The journal Posting would write now, for the Posting dialog (P103):
 * `transitionCashReceipt` run as a **dry run** — the same locks, rechecks,
 * Cash Bank Book entry, AR items and journal, and the same `afterPost` hook the
 * action passes — then rolled back. What the dialog shows is the journal, and
 * a receipt that cannot post says why in Posting's own words.
 */
export async function previewCashReceiptPosting(
  id: number,
  actorId: number,
  afterPost?: (tx: Prisma.TransactionClient) => Promise<void>
): Promise<JournalPreviewResult> {
  try {
    const r = await transitionCashReceipt(id, "post", actorId, undefined, afterPost, { dryRun: true });
    if (!r.ok) return r;
    return { ok: true, lines: await describeJournalLines(r.journal ?? []) };
  } catch (e) {
    // Whatever would make Posting fail is the dialog's reason not to offer it.
    if (e instanceof Error) return { ok: false, errors: { _form: e.message } };
    throw e;
  }
}

export type CashReceiptTransitionResult =
  | { ok: true; /** Only on a dry run: the journal Posting would write. */ journal?: JournalLineInput[] }
  | { ok: false; errors: Record<string, string> };

/**
 * Runs one lifecycle step. **Posting** re-checks the stored receipt with every
 * bill locked — still issued, still open by at least what this receipt
 * settles, the date still in an open period — then writes the journal, the
 * Cash Bank Book entry and the settled figures in one transaction. Nothing is
 * written unless all of it is.
 */
export async function transitionCashReceipt(
  id: number,
  action: CashBankTxAction,
  actorId: number,
  reason?: string,
  /**
   * Run inside the posting transaction, last — how the action layer has the
   * tax module make the receipt's faktur pajak and bukti potong (P100) without
   * this module depending on it (§3.1).
   */
  afterPost?: (tx: Prisma.TransactionClient) => Promise<void>,
  /** Run the whole posting, then roll it back and return its journal (P103). */
  options: { dryRun?: boolean } = {}
): Promise<CashReceiptTransitionResult> {
  const t = await prisma.finCashBankTx.findUnique({ where: { id }, include: { ...WITH_LINES, partner: true } });
  if (!t || t.direction !== "In") return { ok: false, errors: { _form: "Penerimaan tidak ditemukan." } };
  const step = CASH_RECEIPT_TRANSITIONS[action];
  if (!cashReceiptTransitionAllowed(action, t.status as CashBankTxStatus)) {
    return { ok: false, errors: { _form: `Penerimaan berstatus ini tidak dapat di-${step.label.toLowerCase()}.` } };
  }

  if (action === "cancel") {
    const why = String(reason ?? "").trim();
    if (!why) return { ok: false, errors: { reason: "Alasan pembatalan wajib diisi." } };
    await prisma.$transaction(async (tx) => {
      const done = await tx.finCashBankTx.updateMany({
        where: { id, status: "Draft" },
        data: { status: "Cancelled", cancel_reason: why, updated_by: actorId },
      });
      if (done.count !== 1) throw new Error("Penerimaan berubah saat diproses. Muat ulang halaman.");
      await audit(tx, id, "UPDATE", "cancel", actorId);
    });
    return { ok: true };
  }

  const period = await checkTransactionDate(isoDay(t.tx_date));
  if (!period.ok) return { ok: false, errors: { _form: period.message } };
  const baseCurrency = await prisma.refCurrency.findFirst({ where: { currency_label: BASE_CURRENCY_LABEL }, select: { id: true } });
  if (!baseCurrency) return { ok: false, errors: { _form: "Mata uang dasar tidak ditemukan." } };

  return refusable(async () => {
    await prisma.$transaction(async (tx) => {
      await holdPostingPeriod(tx, isoDay(t.tx_date));
      // Every document the receipt settles is locked before it is read again —
      // the advance bills and the Invoices, then the Invoices' items (U28, P133).
      const stored = asInput(t);
      await lockSalesAdvances(tx, stored.lines.filter((l) => !l.doc_type || l.doc_type === "fin_ar_advance").map((l) => Number(l.doc_id)));
      await lockPermitAdvances(tx, stored.lines.filter((l) => l.doc_type === "fin_ar_permit_advance").map((l) => Number(l.doc_id)));
      const permitInvoiceIds = stored.lines.filter((l) => l.doc_type === "fin_ar_permit_invoice").map((l) => Number(l.doc_id));
      if (permitInvoiceIds.length) {
        await lockPermitInvoices(tx, permitInvoiceIds);
        await lockArItems(tx, (await settlementPermitInvoices({ ids: permitInvoiceIds }, tx)).flatMap((i) => (i.arItemId ? [i.arItemId] : [])));
      }
      const chargeIds = stored.lines.filter((l) => l.doc_type === "fin_ar_charge").map((l) => Number(l.doc_id));
      if (chargeIds.length) {
        await lockArCharges(tx, chargeIds);
        await lockArItems(tx, (await settlementArCharges({ ids: chargeIds }, tx)).flatMap((c) => (c.arItemId ? [c.arItemId] : [])));
      }
      const invoiceIds = stored.lines.filter((l) => l.doc_type === "fin_ar_invoice").map((l) => Number(l.doc_id));
      if (invoiceIds.length) {
        await lockSalesInvoices(tx, invoiceIds);
        await lockArItems(tx, (await settlementInvoices({ ids: invoiceIds }, tx)).flatMap((i) => (i.arItemId ? [i.arItemId] : [])));
      }
      // What a supplier gives back: the AP items, locked against an Invoice using an advance meanwhile.
      const refundable = stored.lines.filter((l) => l.doc_type === "fin_ap_advance" || l.doc_type === "fin_ap_credit_note");
      if (refundable.length) {
        const of = (kind: SettledDocKind) => refundable.filter((l) => l.doc_type === kind).map((l) => Number(l.doc_id));
        const bills = await supplierRefundables(tx, { advanceIds: of("fin_ap_advance"), creditIds: of("fin_ap_credit_note") });
        await lockApItems(tx, bills.map((b) => b.apItemId!));
      }
      const r = await checkCashReceipt(tx, stored);
      if (!r.ok) throw new Refused({ _form: `Belum bisa diposting: ${Object.values(r.errors)[0]}` });
      const done = await tx.finCashBankTx.updateMany({
        where: { id, status: "Draft" },
        data: {
          status: "Posted",
          cash_amount: r.c.data.cash_amount,
          settled_amount: r.c.balance.settled,
          pph_amount: r.c.balance.pph,
          updated_by: actorId,
        },
      });
      if (done.count !== 1) throw new Refused({ _form: "Penerimaan berubah saat diproses. Muat ulang halaman." });

      const typeId = await docTypeId(tx, "fin_cash_bank_tx");
      const typeIds = await kindTypeIds(tx);
      const date = isoDay(t.tx_date);
      const fmt = (v: number) => formatMoney(v, r.c.lines[0]?.bill.currency ?? BASE_CURRENCY_LABEL);
      const bases = receiptBases(r.c);
      // The books move first, so the journal carries what they actually hold.
      // Each bill paid is an Uang Muka the customer now holds, in the bill's
      // one AR item (P133): the first payment creates it, a later one raises
      // it, at the DPP part the Uang Muka account was credited with — in base,
      // what the money brought less its PPN (MC9) — so the items reconcile
      // with that account. The item also holds what the bill has been paid (P214).
      for (const [i, l] of r.c.lines.entries()) {
        if (!isAdvanceKind(l.kind)) continue;
        await receiveAdvance(tx, {
          paid: l.settled,
          documentTotal: l.bill.total,
          partnerId: t.partner_id!, // a receipt always names its partner: only Biaya Perizinan may not (CHECK, P397)
          currencyId: r.c.data.currency_id,
          date,
          source: { docTypeId: typeIds[l.kind], docId: l.docId, no: l.bill.no },
          createdBy: { docTypeId: typeId, docId: id, no: t.tx_no },
          scope: { docTypeId: await docTypeId(tx, SCOPE_OF_KIND[l.kind]!), docId: l.bill.orderId },
          amount: l.dppPart,
          base: (c100(bases.lines[i].tx) - c100(bases.lines[i].ppn)) / 100,
          note: `Uang muka ${l.bill.no} diterima`,
          actorId,
        });
      }
      // Each Invoice paid lowers its Invoice item by all it settles (P72), at its own carrying rate (MC10).
      for (const [i, l] of r.c.lines.entries()) {
        if (!isInvoiceKind(l.kind) || !l.bill.arItemId) continue;
        bases.lines[i].settled = await settleArItem(tx, {
          itemId: l.bill.arItemId,
          event: "Payment",
          amount: l.settled,
          date,
          doc: { docTypeId: typeId, docId: id, no: t.tx_no },
          note: l.pph ? `Diterima ${fmt(l.cash)} + PPh ${fmt(l.pph)}` : `Diterima ${fmt(l.cash)}`,
          actorId,
        });
      }

      // A supplier's refund lowers its AP item: an Uang Muka by the DPP (*Refunded*,
      // the bill's paid amount untouched), a Retur by all it pays back (P431).
      for (const [i, l] of r.c.lines.entries()) {
        if (!l.bill.apItemId) continue;
        const advance = l.kind === "fin_ap_advance";
        const released = await settleApItem(tx, {
          itemId: l.bill.apItemId,
          event: advance ? "Refunded" : "Payment",
          amount: advance ? l.dppPart : l.settled,
          date,
          doc: { docTypeId: typeId, docId: id, no: t.tx_no },
          note: `Dikembalikan ${fmt(l.cash)}`,
          actorId,
        });
        if (advance) bases.lines[i] = refundLineBase(l, bases.lines[i], released);
        else bases.lines[i].settled = released;
      }
      const posting = await buildPosting(tx, r.c, t.partner!.partner_name, bases);
      if (!posting.ok) throw new Refused({ _form: posting.message });
      const journalLines = posting.lines.map(
        (l): JournalLineInput => ({
          accountId: l.accountId,
          partnerId: l.partnerId,
          currencyId: l.inBase ? baseCurrency.id : r.c.data.currency_id,
          rate: l.inBase ? 1 : r.c.data.exchange_rate,
          debit: l.debit,
          credit: l.credit,
          baseAmount: l.inBase ? undefined : l.base,
          description: l.description,
        })
      );
      const journal = await postJournal(tx, {
        description: `${t.tx_no} · ${posting.description}`,
        sourceDocTypeId: typeId,
        sourceDocId: id,
        postingDate: t.tx_date,
        actorId,
        lines: journalLines,
      });
      // The money joins the Kas & Bank at Kurs Terima (MC11).
      await recordCashBankEntry(tx, {
        cashBankId: t.cash_bank_id,
        date,
        type: "Transaction",
        direction: "In",
        rate: r.c.data.exchange_rate,
        amount: r.c.data.cash_amount,
        base: bases.bank,
        sourceDocTypeId: typeId,
        sourceDocId: id,
        note: `${t.tx_no} · ${posting.description}`,
        actorId,
      });
      await tx.finCashBankTx.update({ where: { id }, data: { journal_id: journal.id, currency_id: r.c.data.currency_id, exchange_rate: r.c.data.exchange_rate } });

      // The settled figures are restated as posted: another receipt may have
      // settled part of a bill since this Draft was saved.
      await tx.finCashBankTxLine.deleteMany({ where: { tx_id: id } });
      for (const line of lineRows(typeIds, r.c.lines, actorId, bases.lines)) {
        await tx.finCashBankTxLine.create({ data: { ...line, tx_id: id } });
      }
      await audit(tx, id, "UPDATE", "post", actorId);
      // No faktur pajak or bukti potong for a foreign receipt while the tax module waits (MC15, OD-16).
      // Nor for a supplier's refund: its PPN Masukan and PPh are the supplier's and our own documents (P431).
      if (afterPost && t.purpose === "customer_receipt" && r.c.data.exchange_rate === 1 && isBaseCurrency(r.c.lines[0]?.bill.currency)) await afterPost(tx);
      if (options.dryRun) throw new PostingDryRun(journalLines);
    });
    return { ok: true as const };
  });
}

// ------------------------------------------------------------------- reads

export type CashReceiptListRow = {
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

/**
 * One page of a direction's register, Drafts first, then newest first. It
 * searches what the row itself holds: a line names its document by id, so the
 * document's number is found from that document, not from here.
 */
export async function cashBankTxPage(direction: "In" | "Out", query: RegisterQuery) {
  const contains = { contains: query.q, mode: "insensitive" as const };
  const scope = { direction };
  const where: Prisma.FinCashBankTxWhereInput = {
    ...scope,
    ...(query.range ? { tx_date: dateWithin(query.range) } : {}),
    ...(query.status ? { status: query.status as CashBankTxStatus } : {}),
    ...(query.q
      ? {
          OR: [
            { tx_no: contains },
            { bank_ref: contains },
            { partner: { partner_label: contains } },
            { partner: { partner_name: contains } },
          ],
        }
      : {}),
  };
  const [total, all] = await Promise.all([prisma.finCashBankTx.count({ where }), prisma.finCashBankTx.count({ where: scope })]);
  const win = windowOf(total, query);
  const rows = await prisma.finCashBankTx.findMany({
    where,
    orderBy: [{ status: "asc" }, { tx_date: "desc" }, { id: "desc" }],
    skip: win.skip,
    take: win.take,
    include: { partner: true, cash_bank: true, currency: true, lines: { select: { doc_id: true, doc_type: { select: { doc_table: true } } } } },
  });
  return { rows, total, all, page: win.page, pages: win.pages, size: query.size };
}

export async function listCashReceipts(query: RegisterQuery): Promise<Paged<CashReceiptListRow>> {
  const { rows, ...page } = await cashBankTxPage("In", query);
  const idsOf = (kind: SettledDocKind) => [
    ...new Set(rows.flatMap((r) => r.lines.filter((l) => l.doc_type.doc_table === kind).map((l) => l.doc_id))),
  ];
  // Numbers only: the list shows which documents a receipt settled, not their standing.
  const [advanceNos, invoiceNos, permitAdvanceNos, permitInvoiceNos, chargeNos, purchaseAdvanceNos, supplierCreditNos] = await Promise.all([
    salesAdvanceNumbersByIds(idsOf("fin_ar_advance")),
    invoiceNumbersByIds(idsOf("fin_ar_invoice")),
    permitAdvanceNumbersByIds(idsOf("fin_ar_permit_advance")),
    permitInvoiceNumbersByIds(idsOf("fin_ar_permit_invoice")),
    arChargeNumbersByIds(idsOf("fin_ar_charge")),
    purchaseAdvanceNumbersByIds(idsOf("fin_ap_advance")),
    purchaseCreditNoteNumbersByIds(idsOf("fin_ap_credit_note")),
  ]);
  const bills = new Map([
    ...[...advanceNos].map(([id, no]) => [billKey("fin_ar_advance", id), no] as const),
    ...[...invoiceNos].map(([id, no]) => [billKey("fin_ar_invoice", id), no] as const),
    ...[...permitAdvanceNos].map(([id, no]) => [billKey("fin_ar_permit_advance", id), no] as const),
    ...[...permitInvoiceNos].map(([id, no]) => [billKey("fin_ar_permit_invoice", id), no] as const),
    ...[...chargeNos].map(([id, no]) => [billKey("fin_ar_charge", id), no] as const),
    ...[...purchaseAdvanceNos].map(([id, no]) => [billKey("fin_ap_advance", id), no] as const),
    ...[...supplierCreditNos].map(([id, no]) => [billKey("fin_ap_credit_note", id), no] as const),
  ]);
  return {
    ...page,
    rows: rows.map((r) => ({
      id: r.id,
      currency: r.currency.currency_label,
      txNo: r.tx_no,
      date: isoDay(r.tx_date),
      status: r.status as CashBankTxStatus,
      purpose: r.purpose,
      partnerLabel: r.partner!.partner_label,
      partnerName: r.partner!.partner_name,
      cashBankLabel: r.cash_bank.cash_bank_label,
      bankRef: r.bank_ref,
      cash: r.cash_amount.toNumber(),
      settled: r.settled_amount.toNumber(),
      pph: r.pph_amount.toNumber(),
      lines: r.lines.length,
      docs: r.lines.map((l) => bills.get(billKey(l.doc_type.doc_table as SettledDocKind, l.doc_id)) ?? "?"),
    })),
  };
}

export type CashReceiptLineView = {
  kind: SettledDocKind;
  docId: number;
  settled: number;
  withhold: boolean;
  dppPart: number;
  ppnPart: number;
  pph: number;
  withholdings: { key: string; rate: number; dpp: number; amount: number }[];
};

export type CashReceiptView = {
  id: number;
  txNo: string;
  status: CashBankTxStatus;
  input: CashReceiptInput;
  partnerLabel: string;
  partnerName: string;
  cashBankLabel: string;
  cashBankName: string;
  cancelReason: string | null;
  journal: { id: number; journalNo: string } | null;
  /** As stored — what the receipt was saved or posted with. */
  lines: CashReceiptLineView[];
};

export async function getCashReceipt(id: number): Promise<CashReceiptView | null> {
  const t = await prisma.finCashBankTx.findUnique({
    where: { id },
    include: {
      partner: true,
      cash_bank: true,
      journal: { select: { id: true, journal_no: true } },
      lines: { include: { whts: true, doc_type: { select: { doc_table: true } } }, orderBy: { line_no: "asc" } },
    },
  });
  if (!t || t.direction !== "In") return null;
  return {
    id: t.id,
    txNo: t.tx_no,
    status: t.status as CashBankTxStatus,
    input: asInput(t),
    partnerLabel: t.partner!.partner_label,
    partnerName: t.partner!.partner_name,
    cashBankLabel: t.cash_bank.cash_bank_label,
    cashBankName: t.cash_bank.cash_bank_name,
    cancelReason: t.cancel_reason,
    journal: t.journal ? { id: t.journal.id, journalNo: t.journal.journal_no } : null,
    lines: t.lines.map((l) => ({
      kind: l.doc_type.doc_table as SettledDocKind,
      docId: l.doc_id,
      settled: l.settled_amount.toNumber(),
      withhold: l.withhold,
      dppPart: l.dpp_part.toNumber(),
      ppnPart: l.ppn_part.toNumber(),
      pph: l.pph_amount.toNumber(),
      withholdings: l.whts.map((w) => ({
        key: String(w.withholding_tax_id),
        rate: w.rate.toNumber(),
        dpp: w.dpp_amount.toNumber(),
        amount: w.amount.toNumber(),
      })),
    })),
  };
}

/** Transaction numbers by id, for the audit panel. */
export async function cashBankTxNumbersByIds(ids: number[]): Promise<Map<number, string>> {
  const rows = await prisma.finCashBankTx.findMany({ where: { id: { in: ids } }, select: { id: true, tx_no: true } });
  return new Map(rows.map((r) => [r.id, r.tx_no]));
}

// ------------------------------------------------------- for the tax module

/**
 * A posted receipt as the tax module reads it (P100): per line, the document it
 * settled, the DPP / PPN parts it booked and the PPh rows withheld — the
 * figures a Faktur Pajak Uang Muka and each Bukti Potong are made from. The tax
 * module takes this rather than reading `fin_cash_bank_tx` itself.
 */
export type ReceiptTaxBasis = {
  id: number;
  txNo: string;
  date: string;
  status: CashBankTxStatus;
  partnerId: number;
  lines: {
    kind: SettledDocKind;
    docId: number;
    docNo: string;
    docTypeId: number;
    /** The agreement: a PO Customer or a Pengajuan Perizinan (P137); none for a Tagihan Lain-lain. */
    scopeTable: "sal_customer_order" | "sal_permit_request" | null;
    orderId: number;
    dppPart: number;
    ppnPart: number;
    /** The advance bill's Uraian and PPN snapshot (advance only). */
    description: string;
    rates: PpnRates | null;
    whts: { id: number; withholdingTaxId: number; rate: number; dpp: number; amount: number }[];
  }[];
};

/** Every posted Penerimaan dari Customer, oldest first — for the tax backfill (P100). */
export async function postedReceiptIds(): Promise<number[]> {
  const rows = await prisma.finCashBankTx.findMany({ where: { status: "Posted", purpose: "customer_receipt" }, select: { id: true }, orderBy: { id: "asc" } });
  return rows.map((r) => r.id);
}

export async function receiptTaxBasis(db: Db, id: number): Promise<ReceiptTaxBasis | null> {
  const t = await db.finCashBankTx.findUnique({
    where: { id },
    include: { lines: { include: { whts: true, doc_type: { select: { doc_table: true } } }, orderBy: { line_no: "asc" } } },
  });
  if (!t) return null;
  const idsOf = (kind: SettledDocKind) => t.lines.filter((l) => l.doc_type.doc_table === kind).map((l) => l.doc_id);
  const [advances, permitAdvances, bills] = await Promise.all([
    settlementAdvances({ ids: idsOf("fin_ar_advance") }, db),
    settlementPermitAdvances({ ids: idsOf("fin_ar_permit_advance") }, db),
    openBills(db, {
      advanceIds: idsOf("fin_ar_advance"),
      invoiceIds: idsOf("fin_ar_invoice"),
      permitAdvanceIds: idsOf("fin_ar_permit_advance"),
      permitInvoiceIds: idsOf("fin_ar_permit_invoice"),
      chargeIds: idsOf("fin_ar_charge"),
    }),
  ]);
  const advanceByKey = new Map([
    ...advances.map((a) => [billKey("fin_ar_advance", a.id), a] as const),
    ...permitAdvances.map((a) => [billKey("fin_ar_permit_advance", a.id), a] as const),
  ]);
  const billByKey = new Map(bills.map((b) => [b.key, b]));
  return {
    id: t.id,
    txNo: t.tx_no,
    date: isoDay(t.tx_date),
    status: t.status as CashBankTxStatus,
    partnerId: t.partner_id!,
    lines: t.lines.map((l) => {
      const kind = l.doc_type.doc_table as SettledDocKind;
      const bill = billByKey.get(billKey(kind, l.doc_id));
      const adv = advanceByKey.get(billKey(kind, l.doc_id));
      return {
        kind,
        docId: l.doc_id,
        docNo: bill?.no ?? "",
        docTypeId: l.doc_type_id,
        scopeTable: SCOPE_OF_KIND[kind],
        orderId: bill?.orderId ?? 0,
        dppPart: l.dpp_part.toNumber(),
        ppnPart: l.ppn_part.toNumber(),
        description: adv?.description ?? "",
        rates: adv?.rates ?? null,
        whts: l.whts.map((w) => ({
          id: w.id,
          withholdingTaxId: w.withholding_tax_id,
          rate: w.rate.toNumber(),
          dpp: w.dpp_amount.toNumber(),
          amount: w.amount.toNumber(),
        })),
      };
    }),
  };
}
