/**
 * Where a document named by its weak `(doc_type, doc_id)` pair is read.
 *
 * A journal points at the document that produced it through that pair rather
 * than a relation (CLAUDE.md §3), so the book never learns another module's
 * routes. The screen that shows the journal does, and asks here — keyed on the
 * document type's `doc_table`, which is stable, never on its label.
 *
 * Client-safe: a map of strings and nothing else.
 */
const ROUTES: Record<string, string> = {
  acc_fiscal_year: "/accounting/fiscal-year",
  acc_opening_balance: "/accounting/opening-balance",
  // Only Penerimaan exists yet; Pengeluaran will need the direction to route.
  fin_cash_bank_tx: "/finance/cash-bank/receipt",
  fin_cash_bank_transfer: "/finance/cash-bank/transfer",
  fin_ar_advance: "/finance/advance/sales",
  fin_ar_permit_advance: "/finance/advance/permit",
  fin_ap_advance: "/finance/advance/purchase",
  sal_customer_order: "/sales/customer-order",
  sal_permit_request: "/sales/permit",
  sal_permit_realization: "/sales/permit-realization",
  sal_order: "/sales/order",
  sal_delivery_order: "/sales/delivery-order",
  sal_return: "/sales/return",
  sal_return_decision: "/sales/return-decision",
  pur_return: "/purchasing/return",
  pur_return_decision: "/purchasing/return-decision",
  log_delivery_note: "/inventory/delivery-note",
  log_receipt_note: "/inventory/receipt-note",
  prd_cost_bill: "/costing/cost-bill",
  log_stock_issue: "/inventory/stock-issue",
  log_stock_receipt: "/inventory/stock-receipt",
  prd_receipt: "/production/receipt",
  prd_issue: "/production/issue",
  log_stock_adjustment: "/inventory/stock-adjustment",
  log_qc_inspection: "/inventory/qc-inspection",
  mkl_receipt: "/makloon/receipt",
  mkl_issue: "/makloon/issue",
  mkl_cost_payment: "/makloon/cost-payment",
  // A close is read on its period's page; this route finds it from the close's id.
  mkl_close: "/makloon/close/doc",
  log_stock_revaluation: "/inventory/stock-revaluation",
  log_stock_transfer: "/inventory/stock-transfer",
  log_stock_transfer_receipt: "/inventory/stock-transfer-receipt",
  prd_grading: "/production/grading",
  prd_assign: "/production/assign",
  prd_qc_check: "/production/qc-check",
  prd_transfer: "/production/transfer",
  prd_spread_plan: "/production/spread-plan",
  prd_line_transfer: "/production/line-transfer",
  prd_cleaning: "/production/work",
  prd_job_order: "/production/job-order",
  prd_mixing: "/production/mixing",
  prd_packing: "/production/packing",
  // One table, two menus: the Barang page reads any request by id (P123).
  pur_request: "/purchasing/request/goods",
  pur_order: "/purchasing/order/goods",
  fin_ar_invoice: "/finance/invoice/sales",
  fin_ar_credit_note: "/finance/invoice/credit-note",
  fin_ap_credit_note: "/finance/invoice/purchase-credit-note",
  fin_ar_credit_application: "/finance/invoice/credit-application",
  fin_ap_credit_application: "/finance/invoice/purchase-credit-application",
  fin_ar_permit_invoice: "/finance/invoice/permit",
  fin_ap_invoice: "/finance/invoice/purchase",
  fin_ar_charge: "/finance/invoice/sales-charge",
  fin_ap_charge: "/finance/invoice/purchase-charge",
  tax_faktur: "/tax/faktur",
  tax_withholding_slip: "/tax/withholding-slip",
};

/**
 * What a Cash Bank Book entry was, in a reader's words: its entry type and the
 * sign of the movement, which is the direction.
 */
const KIND: Record<string, [string, string]> = {
  Opening: ["Saldo Awal", "Saldo Awal"],
  Transaction: ["Penerimaan", "Pengeluaran"],
  Adjustment: ["Penyesuaian", "Penyesuaian"],
};

export function entryKindText(type: string, movement: number): string | null {
  const kind = KIND[type];
  return kind ? kind[movement > 0 ? 0 : 1] : null;
}

/** The page a source document is read on, or null when it has none. */
export function documentHref(table: string | null, id: number | null): string | null {
  if (!table || !id) return null;
  const base = ROUTES[table];
  return base ? `${base}/${id}` : null;
}
