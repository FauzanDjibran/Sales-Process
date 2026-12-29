import {
  createCreditApplicationAction,
  previewCreditApplicationPostingAction,
  transitionCreditApplicationAction,
  updateCreditApplicationAction,
} from "@/app/actions/ar-credit-application";
import {
  createPurchaseCreditApplicationAction,
  previewPurchaseCreditApplicationPostingAction,
  transitionPurchaseCreditApplicationAction,
  updatePurchaseCreditApplicationAction,
} from "@/app/actions/ap-credit-application";
import { CREDIT_APPLICATION_TRANSITIONS, PURCHASE_CREDIT_APPLICATION_TRANSITIONS } from "@/lib/erp/ar-credit-application-workflow";

/**
 * The two Penerapan Kredit share one set of screens (P432): customer credit
 * taken off Invoices Penjualan, supplier credit off Invoices Pembelian. Only
 * their words, links and actions differ, and those are here.
 */
export type CreditApplicationSide = "sales" | "purchase";

export const CREDIT_APPLICATION_SIDE = {
  sales: {
    title: "Penerapan Kredit",
    path: "/finance/invoice/credit-application",
    creditPath: "/finance/invoice/credit-note",
    invoicePath: "/finance/invoice/sales",
    partner: "Customer",
    invoice: "Invoice Penjualan",
    sub: "Kredit customer dari Credit Note yang dipotongkan ke Invoice terbuka.",
    empty: "Penerapan Kredit memotongkan kredit customer dari Credit Note ke Invoice yang masih terbuka.",
    transitions: CREDIT_APPLICATION_TRANSITIONS,
    create: createCreditApplicationAction,
    update: updateCreditApplicationAction,
    transition: transitionCreditApplicationAction,
    preview: previewCreditApplicationPostingAction,
  },
  purchase: {
    title: "Penerapan Kredit Pembelian",
    path: "/finance/invoice/purchase-credit-application",
    creditPath: "/finance/invoice/purchase-credit-note",
    invoicePath: "/finance/invoice/purchase",
    partner: "Supplier",
    invoice: "Invoice Pembelian",
    sub: "Kredit supplier dari Credit Note Pembelian yang dipotongkan ke Invoice terbuka.",
    empty: "Penerapan Kredit Pembelian memotongkan kredit supplier dari Credit Note Pembelian ke Invoice yang masih terbuka.",
    transitions: PURCHASE_CREDIT_APPLICATION_TRANSITIONS,
    create: createPurchaseCreditApplicationAction,
    update: updatePurchaseCreditApplicationAction,
    transition: transitionPurchaseCreditApplicationAction,
    preview: previewPurchaseCreditApplicationPostingAction,
  },
} as const;
