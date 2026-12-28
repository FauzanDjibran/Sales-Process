/**
 * The purposes (tujuan) of a cash and bank transaction — a catalogue in code
 * (Claude-ERP.md P66, closing C3's first half).
 *
 * A purpose is behaviour, not data: it decides the direction money moves, the
 * partner it moves with, which documents it may settle and how it posts. One
 * a user could create at runtime would be a row no code knows how to post, so
 * the list lives here, the way the settings catalogue does. The accounts a
 * purpose posts to come from Account Mapping (P61), and the PPh accounts from
 * each Jenis PPh (P44).
 *
 * **Purpose, then partner, decide what one transaction may settle** (P67):
 * only documents of the purpose's kind, owed by that one partner. A receipt
 * that settles several of them is one transfer on the bank statement.
 *
 * Client-safe on purpose — no `server-only`, no database import.
 */

export type CashBankDirection = "In" | "Out";

export type CashBankPurposeKey = "customer_receipt" | "supplier_payment" | "permit_cost" | "production_cost_payment" | "customer_refund" | "supplier_refund";

/** The kinds of document a purpose settles, by `sys_doc_type.doc_table`. */
export type SettledDocKind = "fin_ar_advance" | "fin_ar_invoice" | "fin_ar_permit_advance" | "fin_ar_permit_invoice" | "fin_ar_charge" | "fin_ap_advance" | "fin_ap_credit_note";

export const SETTLED_DOC_TEXT: Record<SettledDocKind, string> = {
  fin_ar_advance: "Uang Muka",
  fin_ar_invoice: "Invoice",
  fin_ar_permit_advance: "UM Perizinan",
  fin_ar_permit_invoice: "Inv. Perizinan",
  fin_ar_charge: "Tagihan Lain",
  // What a supplier gives back (P431).
  fin_ap_advance: "Uang Muka",
  fin_ap_credit_note: "Kredit Retur",
};

/** An invoice of any flow, a Tagihan Lain-lain included — paid against its Invoice AR item (P98, P137). */
export const isInvoiceKind = (k: SettledDocKind): k is "fin_ar_invoice" | "fin_ar_permit_invoice" | "fin_ar_charge" =>
  k === "fin_ar_invoice" || k === "fin_ar_permit_invoice" || k === "fin_ar_charge";

/** An advance bill of either flow — paid into an Uang Muka item (P133, P137). */
export const isAdvanceKind = (k: SettledDocKind): k is "fin_ar_advance" | "fin_ar_permit_advance" =>
  k === "fin_ar_advance" || k === "fin_ar_permit_advance";

/** The agreement a settled document is scoped to, for its AR item (P137, Z20); a Tagihan Lain-lain has none, nor what a supplier refunds. */
export const SCOPE_OF_KIND: Record<SettledDocKind, "sal_customer_order" | "sal_permit_request" | null> = {
  fin_ar_advance: "sal_customer_order",
  fin_ar_invoice: "sal_customer_order",
  fin_ar_permit_advance: "sal_permit_request",
  fin_ar_permit_invoice: "sal_permit_request",
  fin_ar_charge: null,
  fin_ap_advance: null,
  fin_ap_credit_note: null,
};

/** Where a settled document is read. */
export const SETTLED_DOC_ROUTE: Record<SettledDocKind, string> = {
  fin_ar_advance: "/finance/advance/sales",
  fin_ar_invoice: "/finance/invoice/sales",
  fin_ar_permit_advance: "/finance/advance/permit",
  fin_ar_permit_invoice: "/finance/invoice/permit",
  fin_ar_charge: "/finance/invoice/sales-charge",
  fin_ap_advance: "/finance/advance/purchase",
  fin_ap_credit_note: "/finance/invoice/purchase-credit-note",
};

/** The kinds of document a payment to a supplier settles (P127). */
export type PaidDocKind = "fin_ap_advance" | "fin_ap_invoice" | "sal_permit_realization" | "prd_cost_bill" | "fin_ar_credit_note" | "fin_ap_charge" | "fin_ar_advance" | "fin_ar_permit_advance";

export const PAID_DOC_TEXT: Record<PaidDocKind, string> = {
  fin_ap_advance: "Uang Muka",
  fin_ap_invoice: "Invoice",
  sal_permit_realization: "Biaya Perizinan",
  prd_cost_bill: "Biaya Produksi",
  fin_ar_credit_note: "Kredit Retur",
  fin_ap_charge: "Tagihan Lain",
  // What is given back to a customer (P431).
  fin_ar_advance: "Uang Muka",
  fin_ar_permit_advance: "UM Perizinan",
};

/** Where a paid document is read. */
export const PAID_DOC_ROUTE: Record<PaidDocKind, string> = {
  fin_ap_advance: "/finance/advance/purchase",
  fin_ap_invoice: "/finance/invoice/purchase",
  sal_permit_realization: "/sales/permit-realization",
  prd_cost_bill: "/costing/cost-bill",
  fin_ar_credit_note: "/finance/invoice/credit-note",
  fin_ap_charge: "/finance/invoice/purchase-charge",
  fin_ar_advance: "/finance/advance/sales",
  fin_ar_permit_advance: "/finance/advance/permit",
};

/** An advance bill whose money is given back to the customer (P431). */
export const isRefundedAdvance = (k: PaidDocKind): k is "fin_ar_advance" | "fin_ar_permit_advance" => k === "fin_ar_advance" || k === "fin_ar_permit_advance";

/** One paid document's key, unique across both kinds. */
export const paidKey = (kind: PaidDocKind, id: number) => `${kind}:${id}`;

/** One settled document's key, unique across both kinds. */
export const billKey = (kind: SettledDocKind, id: number) => `${kind}:${id}`;

export type CashBankPurpose = {
  key: CashBankPurposeKey;
  direction: CashBankDirection;
  /** The purpose, as the picker and the register read it. */
  name: string;
  /** Shorter, for a tag. */
  short: string;
  desc: string;
  /** The partner category the partner is drawn from (P30); null for a purpose that names none (P397 RZ14). */
  partnerCategory: "Customer" | "Supplier" | null;
  /** The `sys_doc_type.doc_table`s of what it settles. */
  settles: readonly (SettledDocKind | PaidDocKind)[];
  /** What one settled document is called on the form. */
  docNoun: string;
  /** Whether the settled documents carry PPh a partner may withhold. */
  withholding: boolean;
  /** Money given back rather than a bill paid (P431): the form's words, and never a tax document. */
  refund?: boolean;
};

export const CASH_BANK_PURPOSES = [
  // One customer purpose settles every kind of open customer document (P83):
  // advance bills and Invoices together, each line posting by its kind.
  {
    key: "customer_receipt",
    direction: "In",
    name: "Penerimaan dari Customer",
    short: "Dari Customer",
    desc:
      "Dana dari customer atas tagihan uang muka yang diterbitkan dan invoice penjualan yang " +
      "diposting. Uang muka mencatat kewajiban dan PPN Keluaran; invoice melunasi piutang.",
    partnerCategory: "Customer",
    settles: ["fin_ar_advance", "fin_ar_invoice", "fin_ar_permit_advance", "fin_ar_permit_invoice", "fin_ar_charge"],
    docNoun: "Tagihan",
    withholding: true,
  },
  // The supplier side mirrored (P127, B24): one purpose pays advance bills and
  // Invoices Pembelian together; the PPh is what the company withholds.
  {
    key: "supplier_payment",
    direction: "Out",
    name: "Pembayaran ke Supplier",
    short: "Ke Supplier",
    desc:
      "Pembayaran ke supplier atas tagihan uang muka yang dicatat dan invoice pembelian yang " +
      "diposting. Uang muka mencatat Uang Muka Pembelian dan PPN Masukan; invoice melunasi hutang.",
    partnerCategory: "Supplier",
    settles: ["fin_ap_advance", "fin_ap_invoice", "fin_ap_charge"],
    docNoun: "Tagihan",
    withholding: true,
  },
  // The permit costs of an issued Realisasi Perizinan (P397 RZ13), paid in one
  // or more parts and expensed without tax. It names no partner: the customer
  // is not the payee, and the real payee goes in the reference.
  {
    key: "permit_cost",
    direction: "Out",
    name: "Biaya Perizinan",
    short: "Biaya Perizinan",
    desc:
      "Biaya pengurusan perizinan sebesar DPP Realisasi Perizinan, boleh bertahap, tanpa " +
      "partner. Dibebankan langsung ke Biaya Perizinan, tanpa pajak.",
    partnerCategory: null,
    settles: ["sal_permit_realization"],
    docNoun: "Realisasi",
    withholding: false,
  },
  // A posted Tagihan Biaya on Hutang Biaya Produksi: the
  // cost was recorded by the bill, so paying it only clears the payable and
  // writes no cost row. No tax: the bill carries none.
  {
    key: "production_cost_payment",
    direction: "Out",
    name: "Pembayaran Biaya Produksi",
    short: "Biaya Produksi",
    desc:
      "Pembayaran Tagihan Biaya yang terutang ke supplier — listrik, jasa, upah borongan. " +
      "Biayanya sudah dicatat oleh tagihan; pembayaran ini hanya melunasi Hutang Biaya Produksi.",
    partnerCategory: "Supplier",
    settles: ["prd_cost_bill"],
    docNoun: "Tagihan",
    withholding: false,
  },
  // What the company still holds of a customer's money, paid back (P295, P431):
  // the open balance of an Uang Muka item, with its PPN and PPh reversed, or
  // credit left on a Credit Note's Retur item, without tax — the Credit Note
  // reversed it. The bill's own status never moves (U-D2).
  {
    key: "customer_refund",
    direction: "Out",
    name: "Pengembalian Dana Customer",
    short: "Refund Customer",
    desc:
      "Mengembalikan uang muka yang tidak terpakai (DPP + PPN − PPh) dan sisa kredit Credit Note " +
      "Penjualan. Status tagihan uang muka tidak berubah.",
    partnerCategory: "Customer",
    settles: ["fin_ar_advance", "fin_ar_permit_advance", "fin_ar_credit_note"],
    docNoun: "Uang Muka / Kredit Retur",
    withholding: true,
    refund: true,
  },
  // The supplier side mirrored (P431): an Uang Muka Pembelian not used, or the
  // credit of a Credit Note Pembelian, comes back as money.
  {
    key: "supplier_refund",
    direction: "In",
    name: "Pengembalian Dana dari Supplier",
    short: "Refund Supplier",
    desc:
      "Menerima kembali uang muka pembelian yang tidak terpakai (DPP + PPN − PPh) dan sisa kredit " +
      "Credit Note Pembelian. Status tagihan uang muka tidak berubah.",
    partnerCategory: "Supplier",
    settles: ["fin_ap_advance", "fin_ap_credit_note"],
    docNoun: "Uang Muka / Kredit Retur",
    withholding: true,
    refund: true,
  },
] as const satisfies readonly CashBankPurpose[];

export function isCashBankPurposeKey(key: string): key is CashBankPurposeKey {
  return CASH_BANK_PURPOSES.some((p) => p.key === key);
}

export function cashBankPurpose(key: string): CashBankPurpose | null {
  return CASH_BANK_PURPOSES.find((p) => p.key === key) ?? null;
}

export function purposesFor(direction: CashBankDirection): readonly CashBankPurpose[] {
  return CASH_BANK_PURPOSES.filter((p) => p.direction === direction);
}

/** The number series each direction is counted in (P70). */
export const CASH_BANK_PREFIX: Record<CashBankDirection, string> = { In: "BKM", Out: "BKK" };
