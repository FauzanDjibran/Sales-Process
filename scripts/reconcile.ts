/**
 * `npm run db:reconcile` — proves the books and the documents agree, on the
 * data that actually exists (knowledge base `accounting/books-and-posting` §6).
 *
 * **Read-only by construction**: every check runs inside one `READ ONLY`
 * transaction, so the database refuses a write. Safe against local or deployed
 * data (`npm run db:neon-reconcile`).
 *
 * **Each check selects only the rows that disagree**; an empty result is a
 * pass. The command prints every check, lists the first disagreeing rows of
 * any that fail, and exits 1 if one did.
 *
 * What it proves, along the order-to-cash flow (`Sales-Process-Concept.md`):
 *   journal    every posted journal balances; every posted document has its
 *              journal and only posted ones do; each journal carries its
 *              document's figure
 *   cash       one Cash Bank Book entry per posted receipt at its cash; the
 *              balance rows equal their entries; each resource equals its GL
 *              account
 *   ar         every item's balance and running balance equal its entries;
 *              Uang Muka and Invoice items equal their GL accounts per customer;
 *              each posted receipt, invoice and deduction wrote its entry
 *   goods      delivered quantity on every order line equals what posted notes
 *              took, level by level; no level holds more than its parent; a
 *              fully delivered order is closed; a note's cost equals its lines,
 *              picks and what the stock books released for it
 *   stock      each bucket and pool equals its ledger, none negative; the two
 *              stock books move together; lots belong to stock items (P120)
 *   billing    a note line is billed once; an invoice equals its lines and
 *              deductions; a fully billed order line is billed exactly
 *   tax        each posted taxable event made its faktur, each PPh row its slip,
 *              at the same figures; PPN Keluaran and PPh Dibayar Dimuka in the
 *              GL equal the tax records
 *   advance    a bill's paid amount equals its posted lines, within its total;
 *              a cancelled bill has no payment
 *   ap         AP items equal their entries and Hutang Usaha / Uang Muka
 *              Pembelian per supplier; GR/IR equals receipts less invoices; PO
 *              received quantity equals posted receipts; a receipt line billed once
 *
 * **Left out on purpose:** a Cash & Bank resource's Saldo Awal written at
 * registration is in the Cash Bank Book and the Opening Balance, not a posted
 * journal, so the resource-vs-GL check counts only entries a journal stands
 * behind (`entry_type <> 'Opening'`) against journal lines. Manual journals on
 * PPN Keluaran or PPh Dibayar Dimuka would show as a difference in the tax
 * checks — which is the point: they move a tax account with no tax record.
 */
import { prisma } from "../src/lib/prisma";
import type { Prisma } from "../src/generated/prisma/client";
import { BASE_CURRENCY_LABEL } from "../src/lib/erp/currency";

type Check = { area: string; name: string; sql: string };

// Every money figure with a base twin (Multi-Currency-Plan §4.2), and the header
// whose currency it is in.
const SELF = (table: string, rate = false) => ({ table, key: "id", rate });
const BASE_TWINS: { table: string; head: { table: string; key: string; rate: boolean }; cols: string[] }[] = [
  { table: "sal_customer_order", head: SELF("sal_customer_order", true), cols: ["gross_amount", "discount_amount", "dpp_amount", "dpp_other_amount", "ppn_amount", "total_amount"] },
  { table: "sal_customer_order_line", head: { table: "sal_customer_order", key: "order_id", rate: false }, cols: ["discount_amount", "amount", "dpp_amount", "dpp_other_amount", "ppn_amount"] },
  { table: "pur_order", head: SELF("pur_order", true), cols: ["gross_amount", "discount_amount", "dpp_amount", "dpp_other_amount", "ppn_amount", "total_amount"] },
  { table: "pur_order_line", head: { table: "pur_order", key: "order_id", rate: false }, cols: ["discount_amount", "amount", "dpp_amount", "dpp_other_amount", "ppn_amount"] },
  { table: "fin_ar_invoice", head: SELF("fin_ar_invoice"), cols: ["gross_amount", "discount_amount", "amount", "dpp_amount", "advance_dpp_amount", "advance_ppn_amount", "net_dpp_amount", "dpp_other_amount", "ppn_amount", "total_amount"] },
  { table: "fin_ar_invoice_line", head: { table: "fin_ar_invoice", key: "invoice_id", rate: false }, cols: ["gross_amount", "discount_amount", "amount", "dpp_amount", "advance_dpp_amount", "net_dpp_amount", "dpp_other_amount", "ppn_amount"] },
  { table: "fin_ar_invoice_advance_deduction", head: { table: "fin_ar_invoice", key: "invoice_id", rate: false }, cols: ["dpp_used", "ppn_used"] },
  { table: "fin_ap_invoice", head: SELF("fin_ap_invoice"), cols: ["dpp_amount", "advance_dpp_amount", "advance_ppn_amount", "net_dpp_amount", "dpp_other_amount", "ppn_amount", "total_amount", "pph_amount", "supplier_total", "difference_amount", "payable_amount"] },
  { table: "fin_ap_invoice_line", head: { table: "fin_ap_invoice", key: "invoice_id", rate: false }, cols: ["dpp_amount", "advance_dpp_amount", "net_dpp_amount", "dpp_other_amount", "ppn_amount"] },
  { table: "fin_ap_invoice_advance_deduction", head: { table: "fin_ap_invoice", key: "invoice_id", rate: false }, cols: ["dpp_used", "ppn_used"] },
  { table: "fin_ar_item", head: SELF("fin_ar_item"), cols: ["original_amount", "current_balance"] },
  { table: "fin_ap_item", head: SELF("fin_ap_item"), cols: ["original_amount", "current_balance"] },
  { table: "fin_cash_bank_tx", head: SELF("fin_cash_bank_tx", true), cols: [] },
  { table: "fin_cash_bank_tx_line", head: { table: "fin_cash_bank_tx", key: "tx_id", rate: false }, cols: ["settled_amount"] },
];

/** Accounts from Account Mapping, by key; `-1` matches nothing when unset. */
/** The Uang Muka applied to an invoice's item (P117); 0 for one posted before P117. */
// What Credit Notes lowered an Invoice item by (P292).
const returned = (v: string) => `COALESCE((SELECT SUM(ABS(a.movement)) FROM fin_ar_ledger a WHERE a.item_id = ${v}.ar_item_id AND a.event = 'ReturnApplied'), 0)`;
const applied = (v: string) => `COALESCE((SELECT SUM(ABS(a.movement)) FROM fin_ar_ledger a WHERE a.item_id = ${v}.ar_item_id AND a.event = 'AdvanceApplied'), 0)`;

const acc = (key: string) =>
  `COALESCE((SELECT NULLIF(setting_value, '')::int FROM sys_setting WHERE setting_key = '${key}'), -1)`;
const docType = (table: string) => `(SELECT id FROM sys_doc_type WHERE doc_table = '${table}')`;
/** The advance-bill document types: Uang Muka Penjualan and Uang Muka Perizinan (P137). */
const advanceTypes = `(SELECT id FROM sys_doc_type WHERE doc_table IN ('fin_ar_advance', 'fin_ar_permit_advance'))`;
/** Σ debit − kredit on one account, per partner, from posted journals. */
const glByPartner = (account: string) => `
  SELECT l.partner_id, SUM(l.debit_amount - l.kredit_amount) AS bal
  FROM acc_journal_line l JOIN acc_journal j ON j.id = l.journal_id AND j.status = 'Posted'
  WHERE l.account_id = ${account} GROUP BY l.partner_id`;

export const CHECKS: Check[] = [
  // ------------------------------------------------------------- journal
  {
    area: "journal",
    name: "every posted journal balances",
    sql: `SELECT j.journal_no, SUM(l.debit_amount) AS debit, SUM(l.kredit_amount) AS kredit
          FROM acc_journal j JOIN acc_journal_line l ON l.journal_id = j.id
          WHERE j.status = 'Posted' GROUP BY j.id, j.journal_no HAVING SUM(l.debit_amount) <> SUM(l.kredit_amount)`,
  },
  {
    area: "journal",
    name: "every posted receipt, note and invoice has a posted journal naming it; no other has one",
    sql: `SELECT 'receipt' AS kind, t.tx_no AS doc, t.status::text, t.journal_id FROM fin_cash_bank_tx t
            LEFT JOIN acc_journal j ON j.id = t.journal_id
          WHERE (t.status = 'Posted' AND (j.id IS NULL OR j.status <> 'Posted' OR j.source_doc_type_id <> ${docType("fin_cash_bank_tx")} OR j.source_doc_id <> t.id))
             OR (t.status <> 'Posted' AND t.journal_id IS NOT NULL)
          UNION ALL
          SELECT 'delivery note', n.dn_no, n.status::text, n.journal_id FROM log_delivery_note n
            LEFT JOIN acc_journal j ON j.id = n.journal_id
          WHERE (n.status = 'Posted' AND n.base_cost_amount > 0 AND (j.id IS NULL OR j.status <> 'Posted' OR j.source_doc_type_id <> ${docType("log_delivery_note")} OR j.source_doc_id <> n.id))
             OR (n.status <> 'Posted' AND n.journal_id IS NOT NULL)
          UNION ALL
          -- Under P117 the journal credits the full PPN and the Uang Muka applied against
          -- Piutang; an invoice posted before credits its net PPN and nothing applied.
          SELECT 'invoice', v.invoice_no, v.status::text, v.journal_id FROM fin_ar_invoice v
            LEFT JOIN acc_journal j ON j.id = v.journal_id
          WHERE (v.status = 'Posted' AND (j.id IS NULL OR j.status <> 'Posted' OR j.source_doc_type_id <> ${docType("fin_ar_invoice")} OR j.source_doc_id <> v.id))
             OR (v.status <> 'Posted' AND v.journal_id IS NOT NULL)`,
  },
  {
    area: "journal",
    name: "each journal carries its document's figure",
    sql: `SELECT 'receipt' AS kind, t.tx_no AS doc, t.settled_amount + CASE t.direction WHEN 'Out' THEN t.bank_charge ELSE 0 END AS expected, SUM(l.debit_amount) AS journal_debit
          FROM fin_cash_bank_tx t JOIN acc_journal_line l ON l.journal_id = t.journal_id
          WHERE t.status = 'Posted' GROUP BY t.id HAVING SUM(l.debit_amount) <> t.settled_amount + CASE t.direction WHEN 'Out' THEN t.bank_charge ELSE 0 END
          UNION ALL
          SELECT 'delivery note', n.dn_no, n.base_cost_amount, SUM(l.debit_amount)
          FROM log_delivery_note n JOIN acc_journal_line l ON l.journal_id = n.journal_id
          WHERE n.status = 'Posted' GROUP BY n.id
          -- A return to a supplier or on a Keputusan Retur also books a difference, on either side.
          HAVING CASE WHEN n.purpose = 'sales_delivery' THEN SUM(l.debit_amount) <> n.base_cost_amount ELSE SUM(l.debit_amount) < n.base_cost_amount END
          UNION ALL
          -- Its HPP side (P413) is the goods' figure, checked under billing.
          SELECT 'invoice', v.invoice_no, v.dpp_amount + v.ppn_amount + CASE WHEN ${applied("v")} <> 0 THEN v.advance_ppn_amount + ${applied("v")} ELSE 0 END, SUM(l.kredit_amount)
          FROM fin_ar_invoice v JOIN acc_journal_line l ON l.journal_id = v.journal_id AND l.account_id <> ${acc("goods_delivered_account")}
          WHERE v.status = 'Posted' GROUP BY v.id
          HAVING SUM(l.kredit_amount) <> v.dpp_amount + v.ppn_amount + CASE WHEN ${applied("v")} <> 0 THEN v.advance_ppn_amount + ${applied("v")} ELSE 0 END`,
  },
  // ---------------------------------------------------------------- cash
  {
    area: "cash",
    name: "one Cash Bank Book entry per posted receipt, at its cash, into its resource",
    sql: `SELECT t.tx_no, t.cash_amount, COUNT(e.id) AS entries, SUM(ABS(e.movement)) AS booked
          FROM fin_cash_bank_tx t
          LEFT JOIN cash_bank_ledger e ON e.source_doc_type_id = ${docType("fin_cash_bank_tx")} AND e.source_doc_id = t.id
            AND e.cash_bank_id = t.cash_bank_id AND SIGN(e.movement) = CASE t.direction WHEN 'In' THEN 1 ELSE -1 END
          WHERE t.status = 'Posted' GROUP BY t.id HAVING COUNT(e.id) <> 1 OR SUM(ABS(e.movement)) <> t.cash_amount`,
  },
  {
    area: "cash",
    name: "each Cash Bank balance row equals its entries",
    sql: `SELECT b.cash_bank_id, b.balance, b.base_balance, COALESCE(SUM(e.movement), 0) AS entries, COALESCE(SUM(e.base_movement), 0) AS base_entries
          FROM cash_bank_balance b LEFT JOIN cash_bank_ledger e ON e.cash_bank_id = b.cash_bank_id
          GROUP BY b.cash_bank_id, b.balance, b.base_balance
          HAVING b.balance <> COALESCE(SUM(e.movement), 0) OR b.base_balance <> COALESCE(SUM(e.base_movement), 0)`,
  },
  {
    area: "cash",
    name: "each resource's chain of months equals its entries, its lowest point included",
    sql: `WITH e AS (
            SELECT cash_bank_id, date_trunc('month', entry_date)::date AS period, movement, base_movement,
                   SUM(movement) OVER (PARTITION BY cash_bank_id ORDER BY entry_date, id) AS run
            FROM cash_bank_ledger
          ), m AS (
            SELECT cash_bank_id, period,
                   COALESCE(SUM(movement) FILTER (WHERE movement > 0), 0) AS total_in,
                   COALESCE(-SUM(movement) FILTER (WHERE movement <= 0), 0) AS total_out,
                   COALESCE(SUM(base_movement), 0) AS base_net, MIN(run) AS min_run
            FROM e GROUP BY cash_bank_id, period
          ), months AS (
            SELECT b.cash_bank_id, gs::date AS period
            FROM (SELECT cash_bank_id, MIN(period) AS lo, MAX(period) AS hi FROM m GROUP BY cash_bank_id) b,
                 generate_series(b.lo, b.hi, interval '1 month') gs
          ), f AS (
            SELECT mo.cash_bank_id, mo.period, COALESCE(m.total_in, 0) AS total_in, COALESCE(m.total_out, 0) AS total_out,
                   COALESCE(m.base_net, 0) AS base_net, m.min_run,
                   COALESCE(SUM(COALESCE(m.total_in, 0) - COALESCE(m.total_out, 0)) OVER w, 0) AS opening
            FROM months mo LEFT JOIN m USING (cash_bank_id, period)
            WINDOW w AS (PARTITION BY mo.cash_bank_id ORDER BY mo.period ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING)
          )
          SELECT c.cash_bank_label, COALESCE(f.period, p.period) AS period, p.opening, f.opening AS want_opening,
                 p.closing, f.opening + f.total_in - f.total_out AS want_closing, p.min_balance, LEAST(f.opening, COALESCE(f.min_run, f.opening)) AS want_min
          FROM f
          FULL JOIN cash_bank_period p ON p.cash_bank_id = f.cash_bank_id AND p.period = f.period
          JOIN m_cash_bank c ON c.id = COALESCE(f.cash_bank_id, p.cash_bank_id)
          WHERE p.cash_bank_id IS NULL
             OR (f.cash_bank_id IS NULL AND (p.total_in <> 0 OR p.total_out <> 0))
             OR (f.cash_bank_id IS NOT NULL AND (p.opening <> f.opening OR p.total_in <> f.total_in OR p.total_out <> f.total_out
                 OR p.closing <> f.opening + f.total_in - f.total_out OR p.min_balance <> LEAST(f.opening, COALESCE(f.min_run, f.opening))
                 OR p.base_total_in - p.base_total_out <> f.base_net))
             OR p.min_balance < 0`,
  },
  {
    area: "cash",
    name: "each resource's journalled entries equal its GL account",
    sql: `SELECT c.cash_bank_label, book.base AS book, COALESCE(gl.bal, 0) AS gl
          FROM m_cash_bank c
          JOIN (SELECT cash_bank_id, SUM(base_movement) AS base FROM cash_bank_ledger WHERE entry_type <> 'Opening' GROUP BY cash_bank_id) book ON book.cash_bank_id = c.id
          LEFT JOIN (SELECT l.account_id, SUM(l.debit_amount - l.kredit_amount) AS bal FROM acc_journal_line l
                     JOIN acc_journal j ON j.id = l.journal_id AND j.status = 'Posted' AND j.is_manual = false
                     GROUP BY l.account_id) gl ON gl.account_id = c.account_id
          WHERE book.base <> COALESCE(gl.bal, 0)`,
  },
  // ------------------------------------------------------------------ ar
  {
    area: "ar",
    name: "every AR item's balance equals its entries",
    sql: `SELECT i.ar_item_no, i.current_balance, SUM(e.movement) AS entries FROM fin_ar_item i
            JOIN fin_ar_ledger e ON e.item_id = i.id GROUP BY i.id HAVING i.current_balance <> SUM(e.movement)`,
  },
  {
    area: "ar",
    name: "Uang Muka items equal the Uang Muka Penjualan account, per customer",
    sql: `SELECT p.partner_label, COALESCE(items.bal, 0) AS items, COALESCE(-gl.bal, 0) AS gl FROM m_partner p
          LEFT JOIN (SELECT partner_id, SUM(base_current_balance) AS bal FROM fin_ar_item
                     WHERE item_type = 'Advance' AND source_doc_type_id = ${docType("fin_ar_advance")} GROUP BY partner_id) items ON items.partner_id = p.id
          LEFT JOIN (${glByPartner(acc("sales_advance_account"))}) gl ON gl.partner_id = p.id
          WHERE COALESCE(items.bal, 0) <> COALESCE(-gl.bal, 0)`,
  },
  {
    area: "ar",
    name: "Uang Muka Perizinan items equal the Uang Muka Perizinan account, per customer (P137)",
    sql: `SELECT p.partner_label, COALESCE(items.bal, 0) AS items, COALESCE(-gl.bal, 0) AS gl FROM m_partner p
          LEFT JOIN (SELECT partner_id, SUM(base_current_balance) AS bal FROM fin_ar_item
                     WHERE item_type = 'Advance' AND source_doc_type_id = ${docType("fin_ar_permit_advance")} GROUP BY partner_id) items ON items.partner_id = p.id
          LEFT JOIN (${glByPartner(acc("permit_advance_account"))}) gl ON gl.partner_id = p.id
          WHERE COALESCE(items.bal, 0) <> COALESCE(-gl.bal, 0)`,
  },
  {
    area: "ar",
    name: "Invoice items less Retur items equal the Piutang Usaha account, per customer (P292)",
    sql: `SELECT p.partner_label, COALESCE(items.bal, 0) AS items, COALESCE(gl.bal, 0) AS gl FROM m_partner p
          LEFT JOIN (SELECT partner_id, SUM(CASE item_type WHEN 'Return' THEN -base_current_balance ELSE base_current_balance END) AS bal FROM fin_ar_item WHERE item_type IN ('Invoice', 'Return') GROUP BY partner_id) items ON items.partner_id = p.id
          LEFT JOIN (${glByPartner(acc("receivable_account"))}) gl ON gl.partner_id = p.id
          WHERE COALESCE(items.bal, 0) <> COALESCE(gl.bal, 0)`,
  },
  {
    area: "ar",
    name: "each posted receipt's advance line wrote one entry at its DPP part on the bill's one Uang Muka item (P133)",
    sql: `SELECT t.tx_no, l.doc_id AS bill_id, l.dpp_part, COUNT(e.id) AS entries, SUM(ABS(e.movement)) AS amount
          FROM fin_cash_bank_tx t JOIN fin_cash_bank_tx_line l ON l.tx_id = t.id AND l.doc_type_id IN ${advanceTypes}
          LEFT JOIN fin_ar_item i ON i.item_type = 'Advance' AND i.source_doc_type_id = l.doc_type_id AND i.source_doc_id = l.doc_id
          LEFT JOIN fin_ar_ledger e ON e.item_id = i.id AND e.event IN ('Create', 'AdvanceReceived')
            AND e.doc_type_id = ${docType("fin_cash_bank_tx")} AND e.doc_id = t.id
          WHERE t.status = 'Posted' AND t.direction = 'In' AND l.dpp_part > 0
          GROUP BY t.id, l.id HAVING COUNT(e.id) <> 1 OR SUM(ABS(e.movement)) <> l.dpp_part`,
  },
  {
    area: "ar",
    name: "one Uang Muka item per bill, its original amount the DPP its posted receipts brought in (P133)",
    sql: `SELECT i.ar_item_no, i.original_amount, COALESCE(p.dpp, 0) AS received,
                 (SELECT COUNT(*) FROM fin_ar_item o WHERE o.item_type = 'Advance' AND o.source_doc_type_id = i.source_doc_type_id AND o.source_doc_id = i.source_doc_id) AS items
          FROM fin_ar_item i
          LEFT JOIN (SELECT l.doc_type_id, l.doc_id, SUM(l.dpp_part) AS dpp FROM fin_cash_bank_tx_line l
                     JOIN fin_cash_bank_tx t ON t.id = l.tx_id AND t.status = 'Posted' AND t.direction = 'In'
                     WHERE l.doc_type_id IN ${advanceTypes} GROUP BY l.doc_type_id, l.doc_id) p
            ON p.doc_type_id = i.source_doc_type_id AND p.doc_id = i.source_doc_id
          WHERE i.item_type = 'Advance'
            AND (i.original_amount <> COALESCE(p.dpp, 0)
                 OR (SELECT COUNT(*) FROM fin_ar_item o WHERE o.item_type = 'Advance' AND o.source_doc_type_id = i.source_doc_type_id AND o.source_doc_id = i.source_doc_id) <> 1)`,
  },
  {
    area: "ar",
    name: "only an advance line splits what it settled into DPP and PPN; every other cash & bank line keeps 0 (P382)",
    sql: `SELECT t.tx_no, l.line_no, l.dpp_part, l.ppn_part
          FROM fin_cash_bank_tx_line l JOIN fin_cash_bank_tx t ON t.id = l.tx_id
          WHERE l.doc_type_id NOT IN (SELECT id FROM sys_doc_type WHERE doc_table IN ('fin_ar_advance', 'fin_ar_permit_advance', 'fin_ap_advance'))
            AND (l.dpp_part <> 0 OR l.ppn_part <> 0)`,
  },
  {
    area: "ar",
    name: "each Invoice's paid amount, held by its item, equals its posted receipt lines, and its total less it and its Credit Notes equals the item's balance (P214, P292)",
    sql: `SELECT v.invoice_no, v.total_amount, COALESCE(i.paid_amount, 0), COALESCE(p.paid, 0) AS lines, i.current_balance
          FROM fin_ar_invoice v
          LEFT JOIN fin_ar_item i ON i.id = v.ar_item_id
          LEFT JOIN (SELECT l.doc_id, SUM(l.settled_amount) AS paid FROM fin_cash_bank_tx_line l
                     JOIN fin_cash_bank_tx t ON t.id = l.tx_id AND t.status = 'Posted'
                     WHERE l.doc_type_id = ${docType("fin_ar_invoice")} GROUP BY l.doc_id) p ON p.doc_id = v.id
          WHERE COALESCE(i.paid_amount, 0) <> COALESCE(p.paid, 0)
             OR (v.status = 'Posted' AND v.ar_item_id IS NOT NULL AND v.total_amount - COALESCE(i.paid_amount, 0) - ${returned("v")} <> i.current_balance)
             OR (v.status <> 'Posted' AND COALESCE(i.paid_amount, 0) <> 0)`,
  },
  {
    area: "ar",
    name: "each posted receipt's invoice line wrote one Pembayaran on the invoice's item",
    sql: `SELECT t.tx_no, v.invoice_no, l.settled_amount, COUNT(e.id) AS entries, SUM(ABS(e.movement)) AS paid
          FROM fin_cash_bank_tx t JOIN fin_cash_bank_tx_line l ON l.tx_id = t.id AND l.doc_type_id = ${docType("fin_ar_invoice")}
          JOIN fin_ar_invoice v ON v.id = l.doc_id
          LEFT JOIN fin_ar_ledger e ON e.item_id = v.ar_item_id AND e.event = 'Payment' AND e.doc_type_id = ${docType("fin_cash_bank_tx")} AND e.doc_id = t.id
          WHERE t.status = 'Posted' GROUP BY t.id, l.id, v.invoice_no HAVING COUNT(e.id) <> 1 OR SUM(ABS(e.movement)) <> l.settled_amount`,
  },
  {
    area: "ar",
    name: "each posted invoice's Invoice item: born at its face, less the Uang Muka applied, leaving its net Piutang (P117)",
    // An invoice posted before P117 was born at net with nothing applied, and had
    // no item when its Uang Muka covered it whole; the identity holds for both.
    sql: `SELECT v.invoice_no, v.total_amount, i.ar_item_no, i.original_amount, ABS(e.movement) AS created, ${applied("v")} AS applied
          FROM fin_ar_invoice v
          LEFT JOIN fin_ar_item i ON i.id = v.ar_item_id
          LEFT JOIN fin_ar_ledger e ON e.item_id = i.id AND e.event = 'Create'
          WHERE v.status = 'Posted' AND (
            (v.ar_item_id IS NULL AND v.total_amount <> 0)
            OR (v.ar_item_id IS NOT NULL AND (i.item_type <> 'Invoice' OR i.source_doc_type_id <> ${docType("fin_ar_invoice")} OR i.source_doc_id <> v.id
                OR ABS(e.movement) <> i.original_amount OR ABS(e.movement) - ${applied("v")} <> v.total_amount
                OR (${applied("v")} <> 0 AND (ABS(e.movement) <> v.dpp_amount + v.ppn_amount + v.advance_ppn_amount
                                              OR ${applied("v")} <> v.advance_dpp_amount + v.advance_ppn_amount)))))`,
  },
  {
    area: "ar",
    name: "each posted invoice's deduction wrote one Dipakai Invoice on its Uang Muka item",
    sql: `SELECT v.invoice_no, d.ar_item_no, d.dpp_used, COUNT(e.id) AS entries, SUM(ABS(e.movement)) AS used
          FROM fin_ar_invoice v JOIN fin_ar_invoice_advance_deduction d ON d.invoice_id = v.id
          LEFT JOIN fin_ar_ledger e ON e.item_id = d.ar_item_id AND e.event = 'AdvanceUsed' AND e.doc_type_id = ${docType("fin_ar_invoice")} AND e.doc_id = v.id
            AND e.counter_item_id IS NOT DISTINCT FROM v.ar_item_id
          WHERE v.status = 'Posted' GROUP BY v.id, d.id HAVING COUNT(e.id) <> 1 OR SUM(ABS(e.movement)) <> d.dpp_used`,
  },
  {
    area: "ar",
    name: "under P117 each deduction also lowered the Invoice item by its DPP and PPN, naming the Uang Muka item",
    sql: `SELECT v.invoice_no, d.ar_item_no, d.dpp_used + d.ppn_used AS expected, COUNT(e.id) AS entries, SUM(ABS(e.movement)) AS applied
          FROM fin_ar_invoice v JOIN fin_ar_invoice_advance_deduction d ON d.invoice_id = v.id
          LEFT JOIN fin_ar_ledger e ON e.item_id = v.ar_item_id AND e.event = 'AdvanceApplied' AND e.counter_item_id = d.ar_item_id
          WHERE v.status = 'Posted' AND ${applied("v")} <> 0
          GROUP BY v.id, d.id HAVING COUNT(e.id) <> 1 OR SUM(ABS(e.movement)) <> d.dpp_used + d.ppn_used`,
  },
  {
    area: "ar",
    name: "no AR entry comes from a receipt or invoice that is not posted",
    sql: `SELECT e.id, e.doc_no, e.event::text FROM fin_ar_ledger e
          LEFT JOIN fin_cash_bank_tx t ON e.doc_type_id = ${docType("fin_cash_bank_tx")} AND t.id = e.doc_id
          LEFT JOIN fin_ar_invoice v ON e.doc_type_id = ${docType("fin_ar_invoice")} AND v.id = e.doc_id
          WHERE (t.id IS NOT NULL AND t.status <> 'Posted') OR (v.id IS NOT NULL AND v.status <> 'Posted')`,
  },
  // --------------------------------------------------------------- goods
  {
    area: "goods",
    name: "delivered quantity on every order line equals what posted notes took, level by level",
    sql: `SELECT 'delivery order line' AS level, dol.id, dol.delivered_qty AS stored, COALESCE(SUM(nl.qty) FILTER (WHERE n.status = 'Posted'), 0) AS from_children
          FROM sal_delivery_order_line dol LEFT JOIN (log_delivery_note_line nl JOIN log_delivery_note n ON n.id = nl.delivery_note_id AND n.purpose = 'sales_delivery')
            ON nl.source_doc_line_id = dol.id
          GROUP BY dol.id HAVING dol.delivered_qty <> COALESCE(SUM(nl.qty) FILTER (WHERE n.status = 'Posted'), 0)
          UNION ALL
          SELECT 'sales order line', sol.id, sol.delivered_qty, COALESCE(SUM(dol.delivered_qty), 0)
          FROM sal_order_line sol LEFT JOIN sal_delivery_order_line dol ON dol.sales_order_line_id = sol.id
          GROUP BY sol.id HAVING sol.delivered_qty <> COALESCE(SUM(dol.delivered_qty), 0)
          UNION ALL
          SELECT 'customer order line', col.id, col.delivered_qty, COALESCE(SUM(sol.delivered_qty), 0)
          FROM sal_customer_order_line col LEFT JOIN sal_order_line sol ON sol.customer_order_line_id = col.id
          GROUP BY col.id HAVING col.delivered_qty <> COALESCE(SUM(sol.delivered_qty), 0)`,
  },
  {
    area: "goods",
    name: "no level holds more than its parent line (a closed child counts what it delivered)",
    sql: `SELECT 'sales orders on customer order line' AS level, col.id, col.qty AS parent, SUM(CASE WHEN so.status = 'Closed' THEN sol.delivered_qty ELSE sol.qty END) AS held
          FROM sal_customer_order_line col JOIN sal_order_line sol ON sol.customer_order_line_id = col.id
          JOIN sal_order so ON so.id = sol.order_id AND so.status NOT IN ('Cancelled', 'Rejected')
          GROUP BY col.id HAVING SUM(CASE WHEN so.status = 'Closed' THEN sol.delivered_qty ELSE sol.qty END) > col.qty
          UNION ALL
          SELECT 'delivery orders on sales order line', sol.id, sol.qty, SUM(CASE WHEN d.status = 'Closed' THEN dol.delivered_qty ELSE dol.qty END)
          FROM sal_order_line sol JOIN sal_delivery_order_line dol ON dol.sales_order_line_id = sol.id
          JOIN sal_delivery_order d ON d.id = dol.delivery_order_id AND d.status <> 'Cancelled'
          GROUP BY sol.id HAVING SUM(CASE WHEN d.status = 'Closed' THEN dol.delivered_qty ELSE dol.qty END) > sol.qty
          UNION ALL
          SELECT 'delivery notes on delivery order line', dol.id, dol.qty, SUM(nl.qty)
          FROM sal_delivery_order_line dol JOIN log_delivery_note_line nl ON nl.source_doc_line_id = dol.id
          JOIN log_delivery_note n ON n.id = nl.delivery_note_id AND n.purpose = 'sales_delivery' AND n.status <> 'Cancelled'
          GROUP BY dol.id HAVING SUM(nl.qty) > dol.qty`,
  },
  {
    area: "goods",
    name: "returned quantity equals posted return receipts, on the Sales Return and the Delivery Note (P288)",
    sql: `WITH back AS (
            SELECT rl.source_doc_line_id AS sr_line, SUM(rl.qty) AS qty
            FROM log_receipt_note_line rl JOIN log_receipt_note r ON r.id = rl.receipt_note_id AND r.purpose = 'sales_return' AND r.status = 'Posted'
            GROUP BY rl.source_doc_line_id)
          SELECT 'sales return line' AS level, l.id, l.received_qty AS stored, COALESCE(b.qty, 0) AS from_receipts
          FROM sal_return_line l LEFT JOIN back b ON b.sr_line = l.id
          WHERE l.received_qty <> COALESCE(b.qty, 0)
          UNION ALL
          SELECT 'delivery note line', nl.id, nl.returned_qty, COALESCE(SUM(b.qty), 0)
          FROM log_delivery_note_line nl LEFT JOIN sal_return_line l ON l.delivery_note_line_id = nl.id LEFT JOIN back b ON b.sr_line = l.id
          GROUP BY nl.id HAVING nl.returned_qty <> COALESCE(SUM(b.qty), 0)`,
  },
  {
    area: "goods",
    name: "no returned lot comes back beyond what left on it, nor above the value it left at (P114)",
    sql: `SELECT t.id AS delivery_tracking, t.base_qty AS sent, t.base_cost_amount AS sent_value, SUM(rt.base_qty) AS back, SUM(rt.base_cost_amount) AS back_value
          FROM log_delivery_note_tracking t
          JOIN log_receipt_note_tracking rt ON rt.source_tracking_id = t.id
          JOIN log_receipt_note_line rl ON rl.id = rt.receipt_note_line_id
          JOIN log_receipt_note r ON r.id = rl.receipt_note_id AND r.purpose = 'sales_return' AND r.status = 'Posted'
          GROUP BY t.id HAVING SUM(rt.base_qty) > t.base_qty OR SUM(rt.base_cost_amount) > t.base_cost_amount`,
  },
  {
    area: "goods",
    name: "live Sales Returns never take more of a Delivery Note line than left on it; a closed one holds only what came back (P288)",
    sql: `SELECT nl.id AS delivery_note_line, nl.base_qty AS sent,
                 SUM(CASE WHEN r.status = 'Closed' THEN l.received_qty ELSE l.base_qty END) AS held
          FROM sal_return_line l
          JOIN sal_return r ON r.id = l.return_id AND r.status IN ('Draft', 'Submitted', 'Open', 'Closed')
          JOIN log_delivery_note_line nl ON nl.id = l.delivery_note_line_id
          GROUP BY nl.id, nl.base_qty
          HAVING SUM(CASE WHEN r.status = 'Closed' THEN l.received_qty ELSE l.base_qty END) > nl.base_qty`,
  },
  {
    area: "goods",
    name: "an Open Sales Return with everything back is closed (P289)",
    sql: `SELECT r.return_no FROM sal_return r
          WHERE r.status = 'Open' AND NOT EXISTS (SELECT 1 FROM sal_return_line l WHERE l.return_id = r.id AND l.received_qty < l.base_qty)`,
  },
  {
    area: "goods",
    name: "live Keputusan Retur, with Credit Notes made without one, never take more of a billed return Receipt Note line than it received; a closed one holds only what was carried out (P413)",
    sql: `SELECT rl.id AS receipt_line, r.rn_no, rl.is_invoiced, rl.base_qty AS received, d.q AS decided, COALESCE(c.q, 0) AS credited
          FROM (SELECT l.receipt_note_line_id, SUM(CASE WHEN k.status = 'Closed' THEN l.settled_qty ELSE l.base_qty END) AS q
                FROM sal_return_decision_line l JOIN sal_return_decision k ON k.id = l.decision_id AND k.status IN ('Draft', 'Submitted', 'Open', 'Closed')
                GROUP BY l.receipt_note_line_id) d
          LEFT JOIN log_receipt_note_line rl ON rl.id = d.receipt_note_line_id
          LEFT JOIN log_receipt_note r ON r.id = rl.receipt_note_id AND r.purpose = 'sales_return' AND r.status = 'Posted'
          LEFT JOIN (SELECT cl.receipt_note_line_id, SUM(cl.qty) AS q FROM fin_ar_credit_note_line cl
                     JOIN fin_ar_credit_note n ON n.id = cl.credit_note_id AND n.status IN ('Draft', 'Posted') AND n.return_decision_id IS NULL
                     GROUP BY cl.receipt_note_line_id) c ON c.receipt_note_line_id = rl.id
          WHERE r.id IS NULL OR rl.is_invoiced IS NOT TRUE OR d.q + COALESCE(c.q, 0) > rl.base_qty`,
  },
  {
    area: "goods",
    name: "a Keputusan Retur line carried out = its posted Credit Note or Delivery Notes, money by the first and goods by the second; an Open one carried out whole is closed (P413)",
    sql: `SELECT k.decision_no, l.line_no, l.outcome::text, l.settled_qty, COALESCE(c.q, 0) AS credited, COALESCE(s.q, 0) AS sent, k.status::text
          FROM sal_return_decision_line l JOIN sal_return_decision k ON k.id = l.decision_id
          LEFT JOIN (SELECT cl.return_decision_line_id AS id, SUM(cl.qty) AS q FROM fin_ar_credit_note_line cl
                     JOIN fin_ar_credit_note n ON n.id = cl.credit_note_id AND n.status = 'Posted' GROUP BY cl.return_decision_line_id) c ON c.id = l.id
          LEFT JOIN (SELECT nl.source_doc_line_id AS id, SUM(nl.base_qty) AS q FROM log_delivery_note_line nl
                     JOIN log_delivery_note n ON n.id = nl.delivery_note_id AND n.purpose = 'return_redelivery' AND n.status = 'Posted'
                     GROUP BY nl.source_doc_line_id) s ON s.id = l.id
          WHERE l.settled_qty <> COALESCE(CASE WHEN l.outcome = 'Refund' THEN c.q ELSE s.q END, 0)
             OR (l.outcome = 'Refund' AND s.q IS NOT NULL) OR (l.outcome <> 'Refund' AND c.q IS NOT NULL)
             OR (k.status = 'Open' AND NOT EXISTS (SELECT 1 FROM sal_return_decision_line x WHERE x.decision_id = k.id AND x.settled_qty < x.base_qty))`,
  },
  {
    area: "goods",
    name: "a Ganti Uang line is taken by at most one live Credit Note, and Dikembalikan leaves only in the lots that came back (P413)",
    sql: `SELECT 'credit note' AS kind, cl.return_decision_line_id AS line, COUNT(*)::text AS what FROM fin_ar_credit_note_line cl
          JOIN fin_ar_credit_note n ON n.id = cl.credit_note_id AND n.status IN ('Draft', 'Posted')
          WHERE cl.return_decision_line_id IS NOT NULL GROUP BY cl.return_decision_line_id HAVING COUNT(*) > 1
          UNION ALL
          SELECT 'lot', l.id, t.tracking_no FROM log_delivery_note n
          JOIN log_delivery_note_line nl ON nl.delivery_note_id = n.id JOIN log_delivery_note_tracking t ON t.delivery_note_line_id = nl.id
          JOIN sal_return_decision_line l ON l.id = nl.source_doc_line_id AND l.outcome = 'SentBack'
          WHERE n.purpose = 'return_redelivery' AND n.status = 'Posted'
            AND NOT EXISTS (SELECT 1 FROM log_receipt_note_tracking rt WHERE rt.receipt_note_line_id = l.receipt_note_line_id AND rt.tracking_id = t.tracking_id)`,
  },
  {
    area: "goods",
    name: "each posted return receipt is worth its lots, its journal carries exactly that, and each line says whether it was billed (P289, P413)",
    sql: `SELECT r.rn_no, r.base_cost_amount, lots.v AS lots, COALESCE(j.dr, 0) AS debit, COALESCE(j.cr, 0) AS credit
          FROM log_receipt_note r
          LEFT JOIN (SELECT rl.receipt_note_id, SUM(rt.base_cost_amount) AS v FROM log_receipt_note_line rl
                     JOIN log_receipt_note_tracking rt ON rt.receipt_note_line_id = rl.id GROUP BY rl.receipt_note_id) lots ON lots.receipt_note_id = r.id
          LEFT JOIN (SELECT journal_id, SUM(debit_amount) AS dr, SUM(kredit_amount) AS cr FROM acc_journal_line GROUP BY journal_id) j ON j.journal_id = r.journal_id
          WHERE r.purpose = 'sales_return' AND r.status = 'Posted'
            AND (r.base_cost_amount <> COALESCE(lots.v, 0)
                 OR (r.base_cost_amount <> 0 AND (r.journal_id IS NULL OR COALESCE(j.dr, 0) <> r.base_cost_amount OR COALESCE(j.cr, 0) <> r.base_cost_amount))
                 OR EXISTS (SELECT 1 FROM log_receipt_note_line x WHERE x.receipt_note_id = r.id AND x.is_invoiced IS NULL))`,
  },
  {
    area: "goods",
    name: "a fully delivered order is closed",
    sql: `SELECT 'delivery order' AS kind, d.do_no AS doc, d.status::text FROM sal_delivery_order d
          WHERE d.status = 'Issued' AND NOT EXISTS (SELECT 1 FROM sal_delivery_order_line l WHERE l.delivery_order_id = d.id AND l.delivered_qty < l.qty)
          UNION ALL
          SELECT 'sales order', s.order_no, s.status::text FROM sal_order s
          WHERE s.status IN ('PreSO', 'Open') AND NOT EXISTS (SELECT 1 FROM sal_order_line l WHERE l.order_id = s.id AND l.delivered_qty < l.qty)
          UNION ALL
          SELECT 'customer order', c.order_no, c.status::text FROM sal_customer_order c
          WHERE c.status = 'Open' AND NOT EXISTS (SELECT 1 FROM sal_customer_order_line l WHERE l.order_id = c.id AND l.delivered_qty < l.qty)`,
  },
  {
    area: "goods",
    name: "a posted note's cost equals its lines, each line Σ its tracking rows (value and base quantity, P268), and, since P120, what the stock books released for it",
    sql: `SELECT n.dn_no, n.base_cost_amount, (SELECT SUM(base_cost_amount) FROM log_delivery_note_line WHERE delivery_note_id = n.id) AS lines,
                 (SELECT -SUM(value_change) FROM log_stock_valuation_ledger WHERE source_doc_type_id = ${docType("log_delivery_note")} AND source_doc_id = n.id) AS issued
          FROM log_delivery_note n WHERE n.status = 'Posted' AND (
            n.base_cost_amount <> COALESCE((SELECT SUM(base_cost_amount) FROM log_delivery_note_line WHERE delivery_note_id = n.id), 0)
            OR (EXISTS (SELECT 1 FROM log_stock_valuation_ledger WHERE source_doc_type_id = ${docType("log_delivery_note")} AND source_doc_id = n.id)
                AND n.base_cost_amount <> (SELECT -SUM(value_change) FROM log_stock_valuation_ledger WHERE source_doc_type_id = ${docType("log_delivery_note")} AND source_doc_id = n.id)))
          UNION ALL
          SELECT n.dn_no, l.base_cost_amount, SUM(p.base_cost_amount), SUM(p.base_qty) - l.base_qty
          FROM log_delivery_note n JOIN log_delivery_note_line l ON l.delivery_note_id = n.id JOIN log_delivery_note_tracking p ON p.delivery_note_line_id = l.id
          WHERE n.status = 'Posted' GROUP BY n.dn_no, l.id HAVING l.base_cost_amount <> SUM(p.base_cost_amount) OR SUM(p.base_qty) <> l.base_qty`,
  },
  {
    area: "goods",
    name: "a posted note's lot-controlled lines left by lot",
    sql: `SELECT n.dn_no, l.id AS line, m.item_label FROM log_delivery_note n
          JOIN log_delivery_note_line l ON l.delivery_note_id = n.id
          JOIN m_item m ON m.id = l.item_id AND m.item_type = 'Barang' AND m.track_stock = true
          WHERE n.status = 'Posted' AND NOT EXISTS (SELECT 1 FROM log_delivery_note_tracking p WHERE p.delivery_note_line_id = l.id)`,
  },
  // ------------------------------------------------------------- billing
  {
    area: "billing",
    name: "a note line is billed by at most one live invoice, of its own order, once the note is posted",
    sql: `SELECT nl.id AS note_line, COUNT(*) AS invoices, MIN(v.invoice_no) AS first FROM fin_ar_invoice_line il
          JOIN fin_ar_invoice v ON v.id = il.invoice_id AND v.status <> 'Cancelled'
          JOIN log_delivery_note_line nl ON nl.id = il.delivery_note_line_id
          GROUP BY nl.id HAVING COUNT(*) > 1
          UNION ALL
          SELECT nl.id, 0, v.invoice_no FROM fin_ar_invoice_line il
          JOIN fin_ar_invoice v ON v.id = il.invoice_id AND v.status <> 'Cancelled'
          JOIN log_delivery_note_line nl ON nl.id = il.delivery_note_line_id
          JOIN log_delivery_note n ON n.id = nl.delivery_note_id
          LEFT JOIN sal_delivery_order d ON d.id = n.source_doc_id AND n.purpose = 'sales_delivery'
          WHERE n.status <> 'Posted' OR d.customer_order_id IS DISTINCT FROM v.customer_order_id
            -- What was left after returns when it was billed: a later return lowers the floor (P287).
            OR il.qty > nl.qty OR il.qty < nl.qty - nl.returned_qty`,
  },
  {
    area: "billing",
    name: "Barang Terkirim Belum Ditagih equals what posted sales Delivery Notes still wait to bill, per customer (P413)",
    sql: `SELECT p.partner_label, COALESCE(w.v, 0) AS waiting, COALESCE(gl.bal, 0) AS gl FROM m_partner p
          LEFT JOIN (SELECT n.partner_id, SUM(l.base_unbilled_amount) AS v FROM log_delivery_note_line l
                     JOIN log_delivery_note n ON n.id = l.delivery_note_id GROUP BY n.partner_id) w ON w.partner_id = p.id
          LEFT JOIN (${glByPartner(acc("goods_delivered_account"))}) gl ON gl.partner_id = p.id
          WHERE COALESCE(w.v, 0) <> COALESCE(gl.bal, 0)`,
  },
  {
    area: "billing",
    name: "Penampung Retur Penjualan equals what billed returns still wait with, per customer; nothing waits once all of it is carried out (P413)",
    sql: `SELECT p.partner_label, COALESCE(w.v, 0) AS waiting, COALESCE(-gl.bal, 0) AS gl FROM m_partner p
          LEFT JOIN (SELECT r.partner_id, SUM(l.base_held_amount) AS v FROM log_receipt_note_line l
                     JOIN log_receipt_note r ON r.id = l.receipt_note_id GROUP BY r.partner_id) w ON w.partner_id = p.id
          LEFT JOIN (${glByPartner(acc("return_holding_account"))}) gl ON gl.partner_id = p.id
          WHERE COALESCE(w.v, 0) <> COALESCE(-gl.bal, 0)
          UNION ALL
          SELECT r.rn_no, l.base_held_amount, 0 FROM log_receipt_note_line l JOIN log_receipt_note r ON r.id = l.receipt_note_id
          WHERE l.base_held_amount > 0
            AND l.base_qty <= (SELECT COALESCE(SUM(d.settled_qty), 0) FROM sal_return_decision_line d WHERE d.receipt_note_line_id = l.id)`,
  },
  {
    area: "billing",
    name: "a note line's billed quantity is its posted invoice's; what it still waits with is its cost less what came back, and nothing once billed (P413)",
    sql: `SELECT n.dn_no, l.id AS line, l.billed_qty, COALESCE(b.q, 0) AS invoiced, l.base_cost_amount AS cost, COALESCE(r.v, 0) AS returned, l.base_unbilled_amount AS waiting
          FROM log_delivery_note_line l JOIN log_delivery_note n ON n.id = l.delivery_note_id
          LEFT JOIN (SELECT il.delivery_note_line_id AS id, SUM(il.qty) AS q FROM fin_ar_invoice_line il
                     JOIN fin_ar_invoice v ON v.id = il.invoice_id AND v.status = 'Posted' GROUP BY il.delivery_note_line_id) b ON b.id = l.id
          LEFT JOIN (SELECT sl.delivery_note_line_id AS id, SUM(rl.base_cost_amount) AS v FROM log_receipt_note_line rl
                     JOIN log_receipt_note rn ON rn.id = rl.receipt_note_id AND rn.purpose = 'sales_return' AND rn.status = 'Posted'
                     JOIN sal_return_line sl ON sl.id = rl.source_doc_line_id GROUP BY sl.delivery_note_line_id) r ON r.id = l.id
          WHERE l.billed_qty <> COALESCE(b.q, 0)
             OR (l.base_unbilled_amount <> 0 AND (l.billed_qty > 0 OR n.status <> 'Posted' OR n.purpose <> 'sales_delivery'
                 OR l.base_unbilled_amount <> l.base_cost_amount - COALESCE(r.v, 0)))`,
  },
  {
    area: "billing",
    name: "an invoice equals its lines and its deductions",
    sql: `SELECT v.invoice_no, v.dpp_amount, SUM(l.dpp_amount) AS lines_dpp, v.ppn_amount, SUM(l.ppn_amount) AS lines_ppn, v.total_amount
          FROM fin_ar_invoice v JOIN fin_ar_invoice_line l ON l.invoice_id = v.id
          WHERE v.status <> 'Cancelled'
          GROUP BY v.id HAVING v.dpp_amount <> SUM(l.dpp_amount) OR v.ppn_amount <> SUM(l.ppn_amount) - v.advance_ppn_amount
            OR v.advance_dpp_amount <> SUM(l.advance_dpp_amount) OR v.net_dpp_amount <> SUM(l.net_dpp_amount)
            OR v.dpp_other_amount <> SUM(l.dpp_other_amount) OR v.total_amount <> v.net_dpp_amount + v.ppn_amount
            OR v.gross_amount <> SUM(l.gross_amount) OR v.discount_amount <> SUM(l.discount_amount)
            OR v.amount <> v.gross_amount - v.discount_amount OR SUM(l.amount) <> SUM(l.gross_amount) - SUM(l.discount_amount)
            OR v.advance_dpp_amount <> COALESCE((SELECT SUM(dpp_used) FROM fin_ar_invoice_advance_deduction d WHERE d.invoice_id = v.id), 0)
            OR v.advance_ppn_amount <> COALESCE((SELECT SUM(ppn_used) FROM fin_ar_invoice_advance_deduction d WHERE d.invoice_id = v.id), 0)`,
  },
  {
    area: "billing",
    name: "an invoice uses only its own order's Uang Muka",
    sql: `SELECT v.invoice_no, d.ar_item_no, i.scope_doc_id AS item_order, v.customer_order_id AS invoice_order
          FROM fin_ar_invoice v JOIN fin_ar_invoice_advance_deduction d ON d.invoice_id = v.id
          JOIN fin_ar_item i ON i.id = d.ar_item_id
          LEFT JOIN sys_doc_type st ON st.id = i.scope_doc_type_id
          WHERE v.status <> 'Cancelled' AND (i.item_type <> 'Advance' OR st.doc_table IS DISTINCT FROM 'sal_customer_order'
                 OR i.scope_doc_id IS DISTINCT FROM v.customer_order_id OR i.partner_id <> v.customer_id)`,
  },
  {
    area: "billing",
    name: "a fully billed order line is billed at exactly its amount, gross and discount (P112)",
    sql: `SELECT col.id AS order_line, col.amount, SUM(il.amount) AS billed, col.discount_amount, SUM(il.discount_amount) AS billed_discount
          FROM sal_customer_order_line col
          JOIN fin_ar_invoice_line il ON il.customer_order_line_id = col.id
          JOIN fin_ar_invoice v ON v.id = il.invoice_id AND v.status = 'Posted'
          GROUP BY col.id HAVING SUM(il.qty) = col.qty AND (SUM(il.amount) <> col.amount
            OR SUM(il.discount_amount) <> col.discount_amount OR SUM(il.gross_amount) <> col.amount + col.discount_amount)`,
  },
  // ----------------------------------------------------------------- tax
  {
    area: "tax",
    name: "each posted advance line with PPN made one Faktur Uang Muka at its DPP and PPN",
    sql: `SELECT t.tx_no, l.doc_id AS bill_id, l.dpp_part, l.ppn_part, COUNT(f.id) AS fakturs, MIN(f.dpp) AS dpp, MIN(f.ppn) AS ppn
          FROM fin_cash_bank_tx t JOIN fin_cash_bank_tx_line l ON l.tx_id = t.id AND l.doc_type_id IN ${advanceTypes}
          LEFT JOIN tax_faktur f ON f.kind = 'Advance' AND f.source_doc_type_id = ${docType("fin_cash_bank_tx")} AND f.source_doc_id = t.id
            AND f.ref_doc_type_id = l.doc_type_id AND f.ref_doc_id = l.doc_id
          WHERE t.status = 'Posted' AND t.purpose = 'customer_receipt' AND l.ppn_part > 0
          GROUP BY t.id, l.id HAVING COUNT(f.id) <> 1 OR MIN(f.dpp) <> l.dpp_part OR MIN(f.ppn) <> l.ppn_part`,
  },
  {
    area: "tax",
    name: "each posted taxable invoice made one faktur at its net DPP and PPN, deducting its advances' fakturs",
    sql: `SELECT v.invoice_no, v.net_dpp_amount, v.ppn_amount, COUNT(f.id) AS fakturs, MIN(f.kind::text) AS kind, MIN(f.dpp) AS dpp, MIN(f.ppn) AS ppn,
                 (SELECT SUM(r.dpp_deducted) FROM tax_faktur_ref r JOIN tax_faktur ff ON ff.id = r.faktur_id
                  WHERE ff.source_doc_type_id = ${docType("fin_ar_invoice")} AND ff.source_doc_id = v.id) AS deducted
          FROM fin_ar_invoice v
          LEFT JOIN tax_faktur f ON f.source_doc_type_id = ${docType("fin_ar_invoice")} AND f.source_doc_id = v.id
          WHERE v.status = 'Posted' AND v.is_taxable AND v.net_dpp_amount > 0
          GROUP BY v.id
          HAVING COUNT(f.id) <> 1 OR MIN(f.dpp) <> v.net_dpp_amount OR MIN(f.ppn) <> v.ppn_amount
             OR MIN(f.kind::text) <> CASE WHEN v.advance_dpp_amount > 0 THEN 'Settlement' ELSE 'Normal' END
             OR COALESCE((SELECT SUM(r.dpp_deducted) FROM tax_faktur_ref r JOIN tax_faktur ff ON ff.id = r.faktur_id
                          WHERE ff.source_doc_type_id = ${docType("fin_ar_invoice")} AND ff.source_doc_id = v.id), 0) <> v.advance_dpp_amount
             OR MIN(f.advance_ppn) <> v.advance_ppn_amount
             OR COALESCE((SELECT SUM(r.ppn_deducted) FROM tax_faktur_ref r JOIN tax_faktur ff ON ff.id = r.faktur_id
                          WHERE ff.source_doc_type_id = ${docType("fin_ar_invoice")} AND ff.source_doc_id = v.id), 0) <> v.advance_ppn_amount`,
  },
  {
    area: "tax",
    name: "each PPh row of a posted receipt made one Bukti Potong at the same figures",
    sql: `SELECT t.tx_no, w.id AS pph_row, w.amount, s.slip_no, s.amount AS slip_amount
          FROM fin_cash_bank_tx t JOIN fin_cash_bank_tx_line l ON l.tx_id = t.id JOIN fin_cash_bank_tx_line_wht w ON w.line_id = l.id
          LEFT JOIN tax_withholding_slip s ON s.receipt_line_wht_id = w.id
          WHERE t.status = 'Posted' AND t.purpose = 'customer_receipt' AND (s.id IS NULL OR s.amount <> w.amount OR s.dpp_amount <> w.dpp_amount OR s.withholding_tax_id <> w.withholding_tax_id OR s.receipt_id <> t.id)`,
  },
  {
    area: "tax",
    // A posted Credit Note lowers PPN Keluaran with no tax document of its own
    // until the Pajak module models the Nota Retur (P292), so it is added back;
    // so is the PPN of an Uang Muka given back (P431).
    name: "PPN Keluaran in the General Ledger, plus posted Credit Notes and refunded Uang Muka, equals the fakturs",
    sql: `SELECT gl.bal AS gl, cn.ppn AS credit_notes, rf.ppn AS refunds, f.ppn AS fakturs FROM
            (SELECT COALESCE(SUM(l.kredit_amount - l.debit_amount), 0) AS bal FROM acc_journal_line l
             JOIN acc_journal j ON j.id = l.journal_id AND j.status = 'Posted' WHERE l.account_id = ${acc("output_vat_account")}) gl,
            (SELECT COALESCE(SUM(ppn_amount), 0) AS ppn FROM fin_ar_credit_note WHERE status = 'Posted' AND is_taxable) cn,
            (SELECT COALESCE(SUM(l.ppn_part), 0) AS ppn FROM fin_cash_bank_tx_line l JOIN fin_cash_bank_tx t ON t.id = l.tx_id
             WHERE t.status = 'Posted' AND t.purpose = 'customer_refund') rf,
            (SELECT COALESCE(SUM(ppn), 0) AS ppn FROM tax_faktur) f
          WHERE gl.bal + cn.ppn + rf.ppn <> f.ppn`,
  },
  {
    area: "tax",
    // Per account, not per Jenis PPh: several Jenis PPh may share one PPh
    // Dibayar Dimuka account (PPH23 and PPH23-15 often do).
    name: "PPh Dibayar Dimuka in the General Ledger, plus that of refunded Uang Muka, equals the Bukti Potong, per account",
    sql: `SELECT a.account_label, COALESCE(gl.bal, 0) AS gl, COALESCE(rf.amount, 0) AS refunds, COALESCE(s.amount, 0) AS slips
          FROM (SELECT DISTINCT account_id AS account_id FROM ref_withholding_tax WHERE account_id IS NOT NULL AND usage = 'Sales') x
          JOIN acc_account a ON a.id = x.account_id
          LEFT JOIN (SELECT l.account_id, SUM(l.debit_amount - l.kredit_amount) AS bal FROM acc_journal_line l
                     JOIN acc_journal j ON j.id = l.journal_id AND j.status = 'Posted' GROUP BY l.account_id) gl ON gl.account_id = x.account_id
          LEFT JOIN (SELECT w.account_id AS account_id, SUM(s.amount) AS amount FROM tax_withholding_slip s
                     JOIN ref_withholding_tax w ON w.id = s.withholding_tax_id GROUP BY w.account_id) s ON s.account_id = x.account_id
          LEFT JOIN (SELECT w.account_id, SUM(r.amount) AS amount FROM fin_cash_bank_tx_line_wht r JOIN ref_withholding_tax w ON w.id = r.withholding_tax_id
                     JOIN fin_cash_bank_tx_line l ON l.id = r.line_id JOIN fin_cash_bank_tx t ON t.id = l.tx_id
                     WHERE t.status = 'Posted' AND t.purpose = 'customer_refund' GROUP BY w.account_id) rf ON rf.account_id = x.account_id
          WHERE COALESCE(gl.bal, 0) + COALESCE(rf.amount, 0) <> COALESCE(s.amount, 0)`,
  },
  // ------------------------------------------------------------- advance
  {
    area: "advance",
    name: "each bill's paid amount, held by its item, equals its posted receipt lines, within its total; a cancelled or unissued bill has no payment; a closed one may (P214, P361)",
    sql: `SELECT a.advance_no, a.status::text, a.total_amount, COALESCE(pi.paid_amount, 0), COALESCE(p.paid, 0) AS lines
          FROM fin_ar_advance a
          LEFT JOIN fin_ar_item pi ON pi.source_doc_type_id = ${docType("fin_ar_advance")} AND pi.source_doc_id = a.id
          LEFT JOIN (SELECT l.doc_id, SUM(l.settled_amount) AS paid
                     FROM fin_cash_bank_tx_line l JOIN fin_cash_bank_tx t ON t.id = l.tx_id AND t.status = 'Posted' AND t.direction = 'In'
                     WHERE l.doc_type_id = ${docType("fin_ar_advance")} GROUP BY l.doc_id) p ON p.doc_id = a.id
          WHERE COALESCE(pi.paid_amount, 0) <> COALESCE(p.paid, 0) OR COALESCE(pi.paid_amount, 0) > a.total_amount
             OR (COALESCE(pi.paid_amount, 0) > 0 AND a.status NOT IN ('Issued', 'Closed'))`,
  },
  {
    area: "advance",
    name: "each Uang Muka Perizinan's paid amount equals its posted receipt lines, within its total (P137)",
    sql: `SELECT a.advance_no, a.status::text, a.total_amount, COALESCE(pi.paid_amount, 0), COALESCE(p.paid, 0) AS lines
          FROM fin_ar_permit_advance a
          LEFT JOIN fin_ar_item pi ON pi.source_doc_type_id = ${docType("fin_ar_permit_advance")} AND pi.source_doc_id = a.id
          LEFT JOIN (SELECT l.doc_id, SUM(l.settled_amount) AS paid
                     FROM fin_cash_bank_tx_line l JOIN fin_cash_bank_tx t ON t.id = l.tx_id AND t.status = 'Posted' AND t.direction = 'In'
                     WHERE l.doc_type_id = ${docType("fin_ar_permit_advance")} GROUP BY l.doc_id) p ON p.doc_id = a.id
          WHERE COALESCE(pi.paid_amount, 0) <> COALESCE(p.paid, 0) OR COALESCE(pi.paid_amount, 0) > a.total_amount
             OR (COALESCE(pi.paid_amount, 0) > 0 AND a.status <> 'Issued')`,
  },
  {
    area: "ar",
    name: "each posted Credit Note: its Retur item born at its total, and a journal (P292)",
    sql: `SELECT c.credit_no, c.total_amount, i.original_amount, c.journal_id
          FROM fin_ar_credit_note c
          LEFT JOIN fin_ar_item i ON i.id = c.ar_item_id
          WHERE c.status = 'Posted' AND (c.ar_item_id IS NULL OR c.journal_id IS NULL OR i.item_type <> 'Return'
                OR i.source_doc_type_id <> ${docType("fin_ar_credit_note")} OR i.source_doc_id <> c.id
                OR i.original_amount <> c.total_amount
                OR c.total_amount <> c.dpp_amount + c.ppn_amount)`,
  },
  {
    area: "ar",
    name: "each posted Penerapan Kredit line moved its Retur item and its Invoice item by its amount and bases, and only those (P332)",
    sql: `WITH l AS (SELECT l.* FROM fin_ar_credit_application_line l JOIN fin_ar_credit_application a ON a.id = l.application_id AND a.status = 'Posted'),
          want AS (SELECT application_id, return_item_id AS item_id, invoice_item_id AS counter, 'ReturnUsed' AS event, amount, base_return_amount AS base FROM l
                   UNION ALL SELECT application_id, invoice_item_id, return_item_id, 'ReturnApplied', amount, base_invoice_amount FROM l),
          got AS (SELECT doc_id, item_id, counter_item_id AS counter, event::text AS event, -movement AS amount, -base_movement AS base
                  FROM fin_ar_ledger WHERE doc_type_id = ${docType("fin_ar_credit_application")})
          SELECT w.application_id, w.event, w.amount, g.amount AS booked FROM want w FULL JOIN got g
            ON g.doc_id = w.application_id AND g.item_id = w.item_id AND g.counter = w.counter AND g.event = w.event
          WHERE w.amount IS DISTINCT FROM g.amount OR w.base IS DISTINCT FROM g.base`,
  },
  {
    area: "ar",
    name: "each Retur item: its original less used and refunded is its balance (P332)",
    sql: `SELECT i.ar_item_no, i.original_amount, i.paid_amount, COALESCE(u.used, 0) AS used, i.current_balance
          FROM fin_ar_item i
          LEFT JOIN (SELECT item_id, -SUM(movement) AS used FROM fin_ar_ledger WHERE event = 'ReturnUsed' GROUP BY item_id) u ON u.item_id = i.id
          WHERE i.item_type = 'Return' AND i.original_amount - COALESCE(u.used, 0) - i.paid_amount <> i.current_balance`,
  },
  {
    area: "ar",
    name: "each Retur item's paid amount equals the posted refunds of its Credit Note (P295)",
    sql: `SELECT c.credit_no, i.paid_amount, COALESCE(p.paid, 0) AS refunds
          FROM fin_ar_credit_note c JOIN fin_ar_item i ON i.id = c.ar_item_id
          LEFT JOIN (SELECT l.doc_id, SUM(l.settled_amount) AS paid FROM fin_cash_bank_tx_line l
                     JOIN fin_cash_bank_tx t ON t.id = l.tx_id AND t.status = 'Posted'
                     WHERE l.doc_type_id = ${docType("fin_ar_credit_note")} GROUP BY l.doc_id) p ON p.doc_id = c.id
          WHERE i.paid_amount <> COALESCE(p.paid, 0)`,
  },
  {
    area: "ar",
    name: "each posted refund line lowered its item once: an Uang Muka by its DPP (Refunded), a Retur by all of it (Pembayaran) (P431)",
    sql: `SELECT t.tx_no, l.line_no, x.want, COUNT(e.id) AS entries, -SUM(e.movement) AS booked
          FROM fin_cash_bank_tx t JOIN fin_cash_bank_tx_line l ON l.tx_id = t.id JOIN sys_doc_type d ON d.id = l.doc_type_id
          CROSS JOIN LATERAL (SELECT CASE WHEN d.doc_table LIKE '%advance' THEN l.dpp_part ELSE l.settled_amount END AS want,
                                     CASE WHEN d.doc_table LIKE '%advance' THEN 'Refunded' ELSE 'Payment' END AS event) x
          LEFT JOIN (SELECT e.id, e.doc_id, e.event::text AS event, e.movement, i.source_doc_type_id, i.source_doc_id FROM fin_ar_ledger e JOIN fin_ar_item i ON i.id = e.item_id
                      WHERE e.doc_type_id = ${docType("fin_cash_bank_tx")}
                     UNION ALL
                     SELECT e.id, e.doc_id, e.event::text, e.movement, i.source_doc_type_id, i.source_doc_id FROM fin_ap_ledger e JOIN fin_ap_item i ON i.id = e.item_id
                      WHERE e.doc_type_id = ${docType("fin_cash_bank_tx")}) e
            ON e.doc_id = t.id AND e.source_doc_type_id = l.doc_type_id AND e.source_doc_id = l.doc_id AND e.event = x.event
          WHERE t.status = 'Posted' AND t.purpose IN ('customer_refund', 'supplier_refund')
          GROUP BY t.id, l.id, x.want HAVING COUNT(e.id) <> 1 OR -SUM(e.movement) <> x.want`,
  },
  {
    area: "ap",
    name: "each supplier Retur item's paid amount equals the posted refunds of its Credit Note, and its original less it and what was used is its balance (P431, P432)",
    sql: `SELECT c.credit_no, i.original_amount, i.paid_amount, i.current_balance, COALESCE(p.paid, 0) AS refunds
          FROM fin_ap_credit_note c JOIN fin_ap_item i ON i.id = c.ap_item_id
          LEFT JOIN (SELECT l.doc_id, SUM(l.settled_amount) AS paid FROM fin_cash_bank_tx_line l
                     JOIN fin_cash_bank_tx t ON t.id = l.tx_id AND t.status = 'Posted'
                     WHERE l.doc_type_id = ${docType("fin_ap_credit_note")} GROUP BY l.doc_id) p ON p.doc_id = c.id
          WHERE i.paid_amount <> COALESCE(p.paid, 0)
             OR i.original_amount - i.paid_amount
                - COALESCE((SELECT -SUM(e.movement) FROM fin_ap_ledger e WHERE e.item_id = i.id AND e.event = 'ReturnUsed'), 0) <> i.current_balance`,
  },
  {
    area: "ap",
    name: "each posted Penerapan Kredit Pembelian line moved its Retur item and its Invoice item by its amount and bases, and only those (P432)",
    sql: `WITH l AS (SELECT l.* FROM fin_ap_credit_application_line l JOIN fin_ap_credit_application a ON a.id = l.application_id AND a.status = 'Posted'),
          want AS (SELECT application_id, return_item_id AS item_id, invoice_item_id AS counter, 'ReturnUsed' AS event, amount, base_return_amount AS base FROM l
                   UNION ALL SELECT application_id, invoice_item_id, return_item_id, 'ReturnApplied', amount, base_invoice_amount FROM l),
          got AS (SELECT doc_id, item_id, counter_item_id AS counter, event::text AS event, -movement AS amount, -base_movement AS base
                  FROM fin_ap_ledger WHERE doc_type_id = ${docType("fin_ap_credit_application")})
          SELECT w.application_id, w.event, w.amount, g.amount AS booked FROM want w FULL JOIN got g
            ON g.doc_id = w.application_id AND g.item_id = w.item_id AND g.counter = w.counter AND g.event = w.event
          WHERE w.amount IS DISTINCT FROM g.amount OR w.base IS DISTINCT FROM g.base`,
  },
  {
    area: "ar",
    name: "live Credit Notes credit only what came back after billing (P292)",
    // What came back beyond what the Invoice was billed net of (P291): returned − (sent − billed).
    sql: `SELECT il.id AS invoice_line, nl.qty AS sent, il.qty AS billed, nl.returned_qty / nl.uom_factor AS returned, SUM(cl.qty) AS credited
          FROM fin_ar_credit_note_line cl
          JOIN fin_ar_credit_note c ON c.id = cl.credit_note_id AND c.status IN ('Draft', 'Posted')
          JOIN fin_ar_invoice_line il ON il.id = cl.invoice_line_id
          JOIN log_delivery_note_line nl ON nl.id = il.delivery_note_line_id
          GROUP BY il.id, il.qty, nl.qty, nl.returned_qty, nl.uom_factor
          HAVING SUM(cl.qty) > GREATEST(0, nl.returned_qty / nl.uom_factor - (nl.qty - il.qty))`,
  },
  {
    area: "ar",
    name: "live Credit Notes credit no more of a return Receipt Note line than it received, and name its Receipt Note (P402)",
    sql: `SELECT rl.id AS receipt_line, rl.base_qty AS received, SUM(cl.qty) AS credited,
                 BOOL_AND(c.receipt_note_id = rl.receipt_note_id) AS same_note
          FROM fin_ar_credit_note_line cl
          JOIN fin_ar_credit_note c ON c.id = cl.credit_note_id AND c.status IN ('Draft', 'Posted')
          JOIN log_receipt_note_line rl ON rl.id = cl.receipt_note_line_id
          GROUP BY rl.id, rl.base_qty
          HAVING SUM(cl.qty) > rl.base_qty OR NOT BOOL_AND(c.receipt_note_id = rl.receipt_note_id)`,
  },
  {
    area: "ar",
    name: "a Credit Note's figures are the sum of its lines (P292)",
    sql: `SELECT c.credit_no, c.dpp_amount, SUM(l.dpp_amount) AS lines_dpp, c.ppn_amount, SUM(l.ppn_amount) AS lines_ppn
          FROM fin_ar_credit_note c JOIN fin_ar_credit_note_line l ON l.credit_note_id = c.id
          GROUP BY c.id
          HAVING c.gross_amount <> SUM(l.gross_amount) OR c.discount_amount <> SUM(l.discount_amount)
              OR c.dpp_amount <> SUM(l.dpp_amount) OR c.dpp_other_amount <> SUM(l.dpp_other_amount) OR c.ppn_amount <> SUM(l.ppn_amount)
              OR c.base_dpp_amount <> SUM(l.base_dpp_amount) OR c.base_ppn_amount <> SUM(l.base_ppn_amount)
              OR c.base_total_amount <> c.base_dpp_amount + c.base_ppn_amount`,
  },
  {
    area: "ar",
    name: "live Credit Notes never credit more of an Invoice line than it billed (P292)",
    sql: `SELECT il.id, il.qty, SUM(cl.qty) AS credited FROM fin_ar_credit_note_line cl
          JOIN fin_ar_credit_note c ON c.id = cl.credit_note_id AND c.status IN ('Draft', 'Posted')
          JOIN fin_ar_invoice_line il ON il.id = cl.invoice_line_id
          GROUP BY il.id, il.qty HAVING SUM(cl.qty) > il.qty`,
  },
  {
    area: "permit",
    name: "each Invoice Perizinan's paid amount equals its posted receipt lines, and its total less it equals its item's balance (P137)",
    sql: `SELECT v.invoice_no, v.total_amount, COALESCE(i.paid_amount, 0), COALESCE(p.paid, 0) AS lines, i.current_balance
          FROM fin_ar_permit_invoice v
          LEFT JOIN fin_ar_item i ON i.id = v.ar_item_id
          LEFT JOIN (SELECT l.doc_id, SUM(l.settled_amount) AS paid FROM fin_cash_bank_tx_line l
                     JOIN fin_cash_bank_tx t ON t.id = l.tx_id AND t.status = 'Posted'
                     WHERE l.doc_type_id = ${docType("fin_ar_permit_invoice")} GROUP BY l.doc_id) p ON p.doc_id = v.id
          WHERE COALESCE(i.paid_amount, 0) <> COALESCE(p.paid, 0)
             OR (v.status = 'Posted' AND (v.ar_item_id IS NULL OR v.total_amount - COALESCE(i.paid_amount, 0) <> i.current_balance))`,
  },
  {
    area: "charge",
    name: "each Tagihan Lain-lain Penjualan's paid amount equals its posted receipt lines, and its total less it equals its item's balance",
    sql: `SELECT v.charge_no, v.total_amount, COALESCE(i.paid_amount, 0), COALESCE(p.paid, 0) AS lines, i.current_balance
          FROM fin_ar_charge v
          LEFT JOIN fin_ar_item i ON i.id = v.ar_item_id
          LEFT JOIN (SELECT l.doc_id, SUM(l.settled_amount) AS paid FROM fin_cash_bank_tx_line l
                     JOIN fin_cash_bank_tx t ON t.id = l.tx_id AND t.status = 'Posted'
                     WHERE l.doc_type_id = ${docType("fin_ar_charge")} GROUP BY l.doc_id) p ON p.doc_id = v.id
          WHERE COALESCE(i.paid_amount, 0) <> COALESCE(p.paid, 0)
             OR (v.status = 'Posted' AND (v.ar_item_id IS NULL OR v.journal_id IS NULL OR v.total_amount - COALESCE(i.paid_amount, 0) <> i.current_balance))`,
  },
  {
    area: "charge",
    name: "each Tagihan Lain-lain Pembelian's paid amount equals its posted payment lines, and Hutang less it equals its item's balance",
    sql: `SELECT v.charge_no, v.payable_amount, COALESCE(i.paid_amount, 0), COALESCE(p.paid, 0) AS lines, i.current_balance
          FROM fin_ap_charge v
          LEFT JOIN fin_ap_item i ON i.id = v.ap_item_id
          LEFT JOIN (SELECT l.doc_id, SUM(l.settled_amount) AS paid FROM fin_cash_bank_tx_line l
                     JOIN fin_cash_bank_tx t ON t.id = l.tx_id AND t.status = 'Posted'
                     WHERE l.doc_type_id = ${docType("fin_ap_charge")} GROUP BY l.doc_id) p ON p.doc_id = v.id
          WHERE COALESCE(i.paid_amount, 0) <> COALESCE(p.paid, 0)
             OR (v.status = 'Posted' AND (v.ap_item_id IS NULL OR v.journal_id IS NULL OR v.payable_amount - COALESCE(i.paid_amount, 0) <> i.current_balance))`,
  },
  {
    area: "charge",
    name: "a Tagihan Lain-lain's figures are its lines': amount and DPP add up, total = DPP + PPN, Hutang = total − PPh",
    sql: `SELECT 'TLJ' AS side, v.charge_no FROM fin_ar_charge v JOIN fin_ar_charge_line l ON l.charge_id = v.id
          GROUP BY v.id HAVING SUM(l.amount) <> v.amount OR SUM(l.dpp_amount) <> v.dpp_amount OR v.total_amount <> v.dpp_amount + v.ppn_amount
          UNION ALL
          SELECT 'TLB', v.charge_no FROM fin_ap_charge v JOIN fin_ap_charge_line l ON l.charge_id = v.id
          GROUP BY v.id HAVING SUM(l.amount) <> v.amount OR SUM(l.dpp_amount) <> v.dpp_amount OR v.total_amount <> v.dpp_amount + v.ppn_amount
             OR v.payable_amount <> v.total_amount - v.pph_amount`,
  },
  {
    area: "charge",
    name: "a supplier's number is held by at most one live Tagihan Lain-lain Pembelian",
    sql: `SELECT supplier_id, LOWER(supplier_invoice_no), COUNT(*) FROM fin_ap_charge WHERE status <> 'Cancelled'
          GROUP BY supplier_id, LOWER(supplier_invoice_no) HAVING COUNT(*) > 1`,
  },
  {
    area: "permit",
    name: "each Realisasi's cost paid equals its posted Biaya Perizinan lines, and only an issued one is paid (P397 RZ11)",
    sql: `SELECT r.realization_no, r.status::text, r.cost_paid_amount, COALESCE(p.paid, 0) AS lines
          FROM sal_permit_realization r
          LEFT JOIN (SELECT l.doc_id, SUM(l.settled_amount) AS paid FROM fin_cash_bank_tx_line l
                     JOIN fin_cash_bank_tx t ON t.id = l.tx_id AND t.status = 'Posted'
                     WHERE l.doc_type_id = ${docType("sal_permit_realization")} GROUP BY l.doc_id) p ON p.doc_id = r.id
          WHERE r.cost_paid_amount <> COALESCE(p.paid, 0) OR (r.cost_paid_amount > 0 AND r.status <> 'Issued')`,
  },
  {
    area: "permit",
    name: "a Biaya Perizinan names no partner, and only it may (P397 RZ14)",
    sql: `SELECT tx_no, purpose, partner_id FROM fin_cash_bank_tx
          WHERE (purpose = 'permit_cost' AND partner_id IS NOT NULL) OR (purpose <> 'permit_cost' AND partner_id IS NULL)`,
  },
  {
    area: "permit",
    name: "a Realisasi is billed by at most one live Invoice Perizinan, of its own Pengajuan, and only while issued (P397 RZ15)",
    sql: `SELECT r.realization_no, COUNT(*) AS live, BOOL_OR(v.permit_request_id <> r.permit_request_id) AS other_request, r.status::text
          FROM fin_ar_permit_invoice_realization x
          JOIN fin_ar_permit_invoice v ON v.id = x.invoice_id AND v.status IN ('Draft', 'Posted')
          JOIN sal_permit_realization r ON r.id = x.realization_id
          GROUP BY r.id HAVING COUNT(*) > 1 OR BOOL_OR(v.permit_request_id <> r.permit_request_id) OR r.status <> 'Issued'`,
  },
  {
    area: "permit",
    name: "a Pengajuan line is realised by at most one live Realisasi, of its own Pengajuan and Jenis Perizinan (P397 RZ8)",
    sql: `SELECT ql.id, COUNT(*) AS live FROM sal_permit_realization_line l
          JOIN sal_permit_realization r ON r.id = l.realization_id AND r.status IN ('Draft', 'Issued')
          JOIN sal_permit_request_line ql ON ql.id = l.request_line_id
          GROUP BY ql.id HAVING COUNT(*) > 1
                             OR BOOL_OR(ql.request_id <> r.permit_request_id) OR BOOL_OR(ql.permit_type_id <> l.permit_type_id)`,
  },
  {
    area: "permit",
    name: "a Jenis Perizinan appears once per Pengajuan, estimate and live Tambahan together — no retest (P397 QRZ3)",
    sql: `SELECT request_id, permit_type_id, COUNT(*) FROM (
            SELECT request_id, permit_type_id FROM sal_permit_request_line
            UNION ALL
            SELECT r.permit_request_id, l.permit_type_id FROM sal_permit_realization_line l
            JOIN sal_permit_realization r ON r.id = l.realization_id AND r.status IN ('Draft', 'Issued')
            WHERE l.request_line_id IS NULL
          ) t GROUP BY request_id, permit_type_id HAVING COUNT(*) > 1`,
  },
  {
    area: "permit",
    name: "a Realisasi's amount is the sum of its lines and its total is DPP + PPN (P397 RZ9)",
    sql: `SELECT r.realization_no, r.amount, COALESCE(SUM(l.realized_price), 0) AS lines, r.dpp_amount, r.ppn_amount, r.total_amount
          FROM sal_permit_realization r LEFT JOIN sal_permit_realization_line l ON l.realization_id = r.id
          GROUP BY r.id HAVING r.amount <> COALESCE(SUM(l.realized_price), 0) OR r.total_amount <> r.dpp_amount + r.ppn_amount`,
  },
  {
    area: "permit",
    name: "a Pengajuan closes by itself exactly when every line is realised and every issued Realisasi billed by a posted invoice (P397 RZ4)",
    // Closed with no reason is the self-close; Tutup by hand always gives one.
    sql: `SELECT q.request_no, q.status::text, q.status_reason FROM sal_permit_request q
          CROSS JOIN LATERAL (
            SELECT NOT EXISTS (
                     SELECT 1 FROM sal_permit_request_line ql WHERE ql.request_id = q.id
                       AND NOT EXISTS (SELECT 1 FROM sal_permit_realization_line l
                                       JOIN sal_permit_realization r ON r.id = l.realization_id AND r.status = 'Issued'
                                       WHERE l.request_line_id = ql.id))
                   AND NOT EXISTS (
                     SELECT 1 FROM sal_permit_realization r WHERE r.permit_request_id = q.id AND r.status = 'Issued'
                       AND NOT EXISTS (SELECT 1 FROM fin_ar_permit_invoice_realization x
                                       JOIN fin_ar_permit_invoice v ON v.id = x.invoice_id AND v.status = 'Posted'
                                       WHERE x.realization_id = r.id)) AS done
          ) c
          WHERE (q.status = 'Closed' AND q.status_reason IS NULL AND NOT c.done) OR (q.status = 'Open' AND c.done)`,
  },
  {
    area: "permit",
    name: "a posted Invoice Perizinan's DPP is the sum of the Realisasi DPP it bills (P397 RZ16)",
    sql: `SELECT v.invoice_no, v.dpp_amount, COALESCE(SUM(x.dpp_amount), 0) AS billed
          FROM fin_ar_permit_invoice v LEFT JOIN fin_ar_permit_invoice_realization x ON x.invoice_id = v.id
          WHERE v.status = 'Posted' GROUP BY v.id HAVING v.dpp_amount <> COALESCE(SUM(x.dpp_amount), 0)`,
  },
  {
    area: "tax",
    name: "no Faktur Uang Muka is deducted beyond its DPP, and the deductions are taken oldest first (P133)",
    // Oldest first: a faktur is drawn on only once every older faktur of the
    // same item has been used up.
    sql: `SELECT f.faktur_no, f.dpp, SUM(r.dpp_deducted) AS deducted FROM tax_faktur f JOIN tax_faktur_ref r ON r.ref_faktur_id = f.id
          WHERE f.kind = 'Advance' GROUP BY f.id HAVING SUM(r.dpp_deducted) > f.dpp
          UNION ALL
          SELECT f.faktur_no, f.dpp, NULL FROM tax_faktur f
          WHERE f.kind = 'Advance' AND EXISTS (SELECT 1 FROM tax_faktur_ref r WHERE r.ref_faktur_id = f.id)
            AND EXISTS (SELECT 1 FROM tax_faktur o WHERE o.kind = 'Advance' AND o.ar_item_id = f.ar_item_id
                          AND (o.tax_date, o.id) < (f.tax_date, f.id)
                          AND o.dpp > COALESCE((SELECT SUM(r2.dpp_deducted) FROM tax_faktur_ref r2 WHERE r2.ref_faktur_id = o.id), 0))`,
  },
  {
    area: "tax",
    name: "a fully used Uang Muka's PPN deducted by Invoices is the PPN chain on its whole DPP (P118)",
    // Only items every use of which deducted PPN under P113/P118 (invoices posted
    // before P113 deducted none). Half up, as the tax module rounds.
    sql: `SELECT i.ar_item_no, i.original_amount, SUM(d.ppn_used) AS deducted,
                 ROUND(ROUND(i.original_amount * MIN(v.ppn_dpp_other_numerator) / MIN(v.ppn_dpp_other_denominator), 0) * MIN(v.ppn_rate) / 100, 0) AS chain
          FROM fin_ar_item i JOIN fin_ar_invoice_advance_deduction d ON d.ar_item_id = i.id
          JOIN fin_ar_invoice v ON v.id = d.invoice_id AND v.status = 'Posted' AND v.is_taxable
          WHERE i.item_type = 'Advance' AND i.current_balance = 0
          GROUP BY i.id HAVING MIN(d.ppn_used) > 0
             AND SUM(d.ppn_used) <> ROUND(ROUND(i.original_amount * MIN(v.ppn_dpp_other_numerator) / MIN(v.ppn_dpp_other_denominator), 0) * MIN(v.ppn_rate) / 100, 0)`,
  },
  // ----------------------------------------------------------- purchasing
  {
    area: "ap",
    name: "every AP item's balance equals its Buku Hutang entries (P127)",
    sql: `SELECT i.ap_item_no, i.current_balance, SUM(e.movement) AS entries FROM fin_ap_item i
            JOIN fin_ap_ledger e ON e.item_id = i.id GROUP BY i.id HAVING i.current_balance <> SUM(e.movement)`,
  },
  {
    area: "ap",
    name: "Invoice AP items less Retur items equal the Hutang Usaha account, per supplier (P128, P393)",
    sql: `SELECT p.partner_label, COALESCE(items.bal, 0) AS items, COALESCE(-gl.bal, 0) AS gl FROM m_partner p
          LEFT JOIN (SELECT partner_id, SUM(CASE item_type WHEN 'Return' THEN -base_current_balance ELSE base_current_balance END) AS bal FROM fin_ap_item WHERE item_type IN ('Invoice', 'Return') GROUP BY partner_id) items ON items.partner_id = p.id
          LEFT JOIN (${glByPartner(acc("payable_account"))}) gl ON gl.partner_id = p.id
          WHERE COALESCE(items.bal, 0) <> COALESCE(-gl.bal, 0)`,
  },
  {
    area: "ap",
    name: "Uang Muka AP items equal the Uang Muka Pembelian account, per supplier (P127)",
    sql: `SELECT p.partner_label, COALESCE(items.bal, 0) AS items, COALESCE(gl.bal, 0) AS gl FROM m_partner p
          LEFT JOIN (SELECT partner_id, SUM(base_current_balance) AS bal FROM fin_ap_item WHERE item_type = 'Advance' GROUP BY partner_id) items ON items.partner_id = p.id
          LEFT JOIN (${glByPartner(acc("purchase_advance_account"))}) gl ON gl.partner_id = p.id
          WHERE COALESCE(items.bal, 0) <> COALESCE(gl.bal, 0)`,
  },
  {
    area: "ap",
    name: "Barang Diterima Belum Ditagih equals posted receipts less posted invoices and returns sent before billing, per supplier (B22, P392, P423)",
    // A return before billing takes off the received value's share of what left of its Receipt Note
    // line (P385); one after it waits on Penampung Retur Pembelian instead.
    sql: `SELECT p.partner_label, COALESCE(r.v, 0) - COALESCE(b.v, 0) - COALESCE(rt.v, 0) AS open_receipts, COALESCE(-gl.bal, 0) AS gl FROM m_partner p
          LEFT JOIN (SELECT n.partner_id, SUM(n.base_cost_amount) AS v FROM log_receipt_note n WHERE n.status = 'Posted' AND n.purpose = 'purchase_receipt' GROUP BY n.partner_id) r ON r.partner_id = p.id
          LEFT JOIN (SELECT v.supplier_id, SUM(v.base_dpp_amount) AS v FROM fin_ap_invoice v WHERE v.status = 'Posted' GROUP BY v.supplier_id) b ON b.supplier_id = p.id
          LEFT JOIN (SELECT n.partner_id, SUM(ROUND(rl.base_cost_amount * LEAST(s.q, rl.base_qty) / rl.base_qty)) AS v
                     FROM (SELECT x.receipt_note_line_id, SUM(l.base_qty) AS q FROM log_delivery_note_line l
                           JOIN log_delivery_note d ON d.id = l.delivery_note_id AND d.purpose = 'purchase_return' AND d.status = 'Posted'
                           JOIN pur_return_line x ON x.id = l.source_doc_line_id WHERE l.is_invoiced IS FALSE GROUP BY x.receipt_note_line_id) s
                     JOIN log_receipt_note_line rl ON rl.id = s.receipt_note_line_id JOIN log_receipt_note n ON n.id = rl.receipt_note_id
                     WHERE rl.base_qty > 0 GROUP BY n.partner_id) rt ON rt.partner_id = p.id
          LEFT JOIN (${glByPartner(acc("goods_received_account"))}) gl ON gl.partner_id = p.id
          WHERE COALESCE(r.v, 0) - COALESCE(b.v, 0) - COALESCE(rt.v, 0) <> COALESCE(-gl.bal, 0)`,
  },
  {
    area: "ap",
    name: "Penampung Retur Pembelian equals what billed purchase returns still wait with, per supplier; nothing waits once all of it is carried out (P423)",
    sql: `SELECT p.partner_label, COALESCE(w.v, 0) AS waiting, COALESCE(gl.bal, 0) AS gl FROM m_partner p
          LEFT JOIN (SELECT n.partner_id, SUM(l.base_held_amount) AS v FROM log_delivery_note_line l
                     JOIN log_delivery_note n ON n.id = l.delivery_note_id GROUP BY n.partner_id) w ON w.partner_id = p.id
          LEFT JOIN (${glByPartner(acc("purchase_return_holding_account"))}) gl ON gl.partner_id = p.id
          WHERE COALESCE(w.v, 0) <> COALESCE(gl.bal, 0)
          UNION ALL
          SELECT n.dn_no, l.base_held_amount, 0 FROM log_delivery_note_line l JOIN log_delivery_note n ON n.id = l.delivery_note_id
          WHERE l.base_held_amount > 0
            AND l.base_qty <= (SELECT COALESCE(SUM(d.settled_qty), 0) FROM pur_return_decision_line d WHERE d.delivery_note_line_id = l.id)`,
  },
  {
    area: "ap",
    name: "a Receipt Note line's billed quantity is its posted Invoice Pembelian's, and every posted purchase return line says whether it was billed (P423)",
    sql: `SELECT n.rn_no AS doc, l.id AS line, l.billed_qty, COALESCE(b.q, 0) AS invoiced FROM log_receipt_note_line l JOIN log_receipt_note n ON n.id = l.receipt_note_id
          LEFT JOIN (SELECT il.receipt_note_line_id AS id, SUM(il.qty) AS q FROM fin_ap_invoice_line il
                     JOIN fin_ap_invoice v ON v.id = il.invoice_id AND v.status = 'Posted' GROUP BY il.receipt_note_line_id) b ON b.id = l.id
          WHERE l.billed_qty <> COALESCE(b.q, 0)
          UNION ALL
          SELECT n.dn_no, l.id, NULL, NULL FROM log_delivery_note_line l JOIN log_delivery_note n ON n.id = l.delivery_note_id
          WHERE n.purpose = 'purchase_return' AND n.status = 'Posted' AND l.is_invoiced IS NULL`,
  },
  {
    area: "ap",
    name: "live Keputusan Retur Pembelian never take more of a billed purchase return Delivery Note line than it sent; a closed one holds only what was carried out (P423)",
    sql: `SELECT nl.id AS note_line, n.dn_no, nl.is_invoiced, nl.base_qty AS sent, d.q AS decided
          FROM (SELECT l.delivery_note_line_id, SUM(CASE WHEN k.status = 'Closed' THEN l.settled_qty ELSE l.base_qty END) AS q
                FROM pur_return_decision_line l JOIN pur_return_decision k ON k.id = l.decision_id AND k.status IN ('Draft', 'Submitted', 'Open', 'Closed')
                GROUP BY l.delivery_note_line_id) d
          LEFT JOIN log_delivery_note_line nl ON nl.id = d.delivery_note_line_id
          LEFT JOIN log_delivery_note n ON n.id = nl.delivery_note_id AND n.purpose = 'purchase_return' AND n.status = 'Posted'
          WHERE n.id IS NULL OR nl.is_invoiced IS NOT TRUE OR d.q > nl.base_qty`,
  },
  {
    area: "ap",
    name: "a Keputusan Retur Pembelian line carried out = its posted Receipt Notes, or for Ganti Uang its one Credit Note; an Open one carried out whole is closed (P423)",
    // A Credit Note counts in the order's unit, so it is matched by being there, not by quantity.
    sql: `SELECT k.decision_no, l.line_no, l.outcome::text, l.base_qty, l.settled_qty, COALESCE(c.n, 0) AS credit_notes, COALESCE(s.q, 0) AS received, k.status::text
          FROM pur_return_decision_line l JOIN pur_return_decision k ON k.id = l.decision_id
          LEFT JOIN (SELECT cl.return_decision_line_id AS id, COUNT(*) AS live, COUNT(*) FILTER (WHERE n.status = 'Posted') AS n FROM fin_ap_credit_note_line cl
                     JOIN fin_ap_credit_note n ON n.id = cl.credit_note_id AND n.status IN ('Draft', 'Posted') GROUP BY cl.return_decision_line_id) c ON c.id = l.id
          LEFT JOIN (SELECT rl.source_doc_line_id AS id, SUM(rl.base_qty) AS q FROM log_receipt_note_line rl
                     JOIN log_receipt_note n ON n.id = rl.receipt_note_id AND n.purpose = 'return_redelivery' AND n.status = 'Posted'
                     GROUP BY rl.source_doc_line_id) s ON s.id = l.id
          WHERE l.settled_qty <> CASE WHEN l.outcome = 'Refund' THEN l.base_qty * COALESCE(c.n, 0) ELSE COALESCE(s.q, 0) END
             OR COALESCE(c.live, 0) > 1 OR (l.outcome = 'Refund' AND s.q IS NOT NULL) OR (l.outcome <> 'Refund' AND c.live IS NOT NULL)
             OR (k.status = 'Open' AND NOT EXISTS (SELECT 1 FROM pur_return_decision_line x WHERE x.decision_id = k.id AND x.settled_qty < x.base_qty))`,
  },
  {
    area: "ap",
    name: "each posted Receipt Note from a supplier's decision is worth its lots and its journal, and Dikembalikan comes back only as the lots that left (P423)",
    sql: `SELECT r.rn_no, r.base_cost_amount, lots.v AS lots, COALESCE(j.dr, 0) AS debit
          FROM log_receipt_note r
          LEFT JOIN (SELECT rl.receipt_note_id, SUM(rt.base_cost_amount) AS v FROM log_receipt_note_line rl
                     JOIN log_receipt_note_tracking rt ON rt.receipt_note_line_id = rl.id GROUP BY rl.receipt_note_id) lots ON lots.receipt_note_id = r.id
          LEFT JOIN (SELECT journal_id, SUM(debit_amount) AS dr FROM acc_journal_line GROUP BY journal_id) j ON j.journal_id = r.journal_id
          WHERE r.purpose = 'return_redelivery' AND r.status = 'Posted'
            AND (r.base_cost_amount <> COALESCE(lots.v, 0) OR (r.base_cost_amount <> 0 AND COALESCE(j.dr, 0) <> r.base_cost_amount)
                 OR EXISTS (SELECT 1 FROM log_receipt_note_line rl JOIN pur_return_decision_line l ON l.id = rl.source_doc_line_id AND l.outcome = 'SentBack'
                            JOIN log_receipt_note_tracking rt ON rt.receipt_note_line_id = rl.id
                            WHERE rl.receipt_note_id = r.id AND NOT EXISTS (
                              SELECT 1 FROM log_delivery_note_tracking dt WHERE dt.delivery_note_line_id = l.delivery_note_line_id AND dt.tracking_id = rt.tracking_id)))`,
  },
  {
    area: "ap",
    name: "each posted Credit Note Pembelian: its Retur item born at its total, and a journal; total = DPP + PPN − PPh (P393)",
    sql: `SELECT c.credit_no, c.total_amount, i.original_amount, c.journal_id
          FROM fin_ap_credit_note c
          LEFT JOIN fin_ap_item i ON i.id = c.ap_item_id
          WHERE c.status = 'Posted' AND (c.ap_item_id IS NULL OR c.journal_id IS NULL OR i.item_type <> 'Return'
                OR i.source_doc_type_id <> ${docType("fin_ap_credit_note")} OR i.source_doc_id <> c.id
                OR i.original_amount <> c.total_amount OR i.base_original_amount <> c.base_total_amount
                OR c.base_total_amount <> c.base_dpp_amount + c.base_ppn_amount - c.base_pph_amount)`,
  },
  {
    area: "ap",
    name: "live Credit Notes Pembelian credit only what was sent back after billing, and their figures are the sum of their lines (P393)",
    sql: `SELECT il.id AS invoice_line, rl.qty AS received, il.qty AS billed, COALESCE(s.q, 0) AS returned, SUM(cl.qty) AS credited
          FROM fin_ap_credit_note_line cl
          JOIN fin_ap_credit_note c ON c.id = cl.credit_note_id AND c.status IN ('Draft', 'Posted')
          JOIN fin_ap_invoice_line il ON il.id = cl.invoice_line_id
          JOIN log_receipt_note_line rl ON rl.id = il.receipt_note_line_id
          LEFT JOIN (SELECT receipt_note_line_id, SUM(shipped_qty) AS q FROM pur_return_line GROUP BY receipt_note_line_id) s ON s.receipt_note_line_id = rl.id
          GROUP BY il.id, il.qty, rl.qty, s.q
          HAVING SUM(cl.qty) > GREATEST(0, COALESCE(s.q, 0) - (rl.qty - il.qty)) + 0.000001
          UNION ALL
          SELECT c.id, c.dpp_amount, SUM(l.dpp_amount), c.ppn_amount, SUM(l.ppn_amount)
          FROM fin_ap_credit_note c JOIN fin_ap_credit_note_line l ON l.credit_note_id = c.id
          GROUP BY c.id HAVING c.dpp_amount <> SUM(l.dpp_amount) OR c.ppn_amount <> SUM(l.ppn_amount) OR c.base_dpp_amount <> SUM(l.base_dpp_amount)`,
  },
  {
    area: "ap",
    name: "an Invoice Pembelian line bills between its Receipt Note line less what was sent back and the whole line (P392)",
    sql: `SELECT v.invoice_no, il.id AS invoice_line, rl.qty AS received, il.qty AS billed, COALESCE(s.q, 0) AS returned FROM fin_ap_invoice_line il
          JOIN fin_ap_invoice v ON v.id = il.invoice_id JOIN log_receipt_note_line rl ON rl.id = il.receipt_note_line_id
          LEFT JOIN (SELECT receipt_note_line_id, SUM(shipped_qty) AS q FROM pur_return_line GROUP BY receipt_note_line_id) s ON s.receipt_note_line_id = rl.id
          WHERE v.status = 'Posted' AND (il.qty > rl.qty OR il.qty < rl.qty - COALESCE(s.q, 0) - 0.000001)`,
  },
  {
    area: "ap",
    name: "received quantity on every PO line equals what posted Receipt Notes took, never more than ordered (P125)",
    sql: `SELECT o.order_no, l.line_no, l.qty, l.received_qty, l.base_qty, l.received_base_qty, COALESCE(r.q, 0) AS receipts, COALESCE(r.b, 0) AS base_receipts FROM pur_order_line l JOIN pur_order o ON o.id = l.order_id
          LEFT JOIN (SELECT rl.source_doc_line_id, SUM(rl.qty) AS q, SUM(rl.base_qty) AS b FROM log_receipt_note_line rl JOIN log_receipt_note n ON n.id = rl.receipt_note_id
                     WHERE n.status = 'Posted' AND n.purpose = 'purchase_receipt' GROUP BY rl.source_doc_line_id) r ON r.source_doc_line_id = l.id
          WHERE l.received_qty <> COALESCE(r.q, 0) OR l.received_qty > l.qty
             OR l.received_base_qty <> COALESCE(r.b, 0) OR l.received_base_qty > l.base_qty`,
  },
  {
    area: "ap",
    name: "a Purchase Order line's requests hold no more than its base quantity, which is its quantity at its factor (P320)",
    sql: `SELECT o.order_no, l.line_no, l.qty, l.uom_factor, l.base_qty, SUM(q.base_qty) AS requests FROM pur_order_line l JOIN pur_order o ON o.id = l.order_id
          LEFT JOIN pur_order_line_request q ON q.order_line_id = l.id
          GROUP BY o.order_no, l.id HAVING l.base_qty <> ROUND(l.qty * l.uom_factor, 4) OR SUM(q.base_qty) > l.base_qty`,
  },
  {
    area: "goods",
    name: "a weighed Receipt Note line received what its weighing says, and its bonus came in by at most one Stock Receipt at 0 with no journal (P321, P339)",
    sql: `SELECT n.rn_no, 'line' AS what, l.qty, w.qty_received AS expected FROM log_receipt_note_weighting w
            JOIN log_receipt_note_line l ON l.id = w.receipt_note_line_id JOIN log_receipt_note n ON n.id = l.receipt_note_id
           WHERE l.qty <> w.qty_received OR (w.weighting_result <> 'Below' AND w.qty_received <> w.qty_sj)
              OR (w.weighting_result <> 'Above' AND w.qty_bonus <> 0)
          UNION ALL
          SELECT n.rn_no, 'bonus', COALESCE(b.q, 0), COALESCE(w.q, 0) FROM log_receipt_note n
            LEFT JOIN (SELECT l.receipt_note_id AS id, SUM(x.qty_bonus) AS q FROM log_receipt_note_weighting x JOIN log_receipt_note_line l ON l.id = x.receipt_note_line_id GROUP BY 1) w ON w.id = n.id
            LEFT JOIN (SELECT r.source_doc_id AS id, SUM(s.qty_change) AS q, SUM(s.value_change) AS v, COUNT(r.journal_id) AS j FROM log_stock_receipt r
                         JOIN log_stock_ledger s ON s.source_doc_type_id = ${docType("log_stock_receipt")} AND s.source_doc_id = r.id
                        WHERE r.purpose = 'purchase_bonus' AND r.status = 'Received' GROUP BY 1) b ON b.id = n.id
           WHERE n.purpose = 'purchase_receipt'
             AND (COALESCE(b.q, 0) NOT IN (0, CASE WHEN n.status = 'Posted' THEN COALESCE(w.q, 0) ELSE 0 END) OR COALESCE(b.v, 0) <> 0 OR COALESCE(b.j, 0) <> 0)`,
  },
  {
    area: "goods",
    name: "a posted Receipt Note's stock line is exactly its lots, in its unit and in base units (P320, P338)",
    sql: `SELECT n.rn_no, l.line_no, l.qty, COALESCE(SUM(t.qty), 0) AS lot_qty, l.base_qty, COALESCE(SUM(t.base_qty), 0) AS lot_base FROM log_receipt_note_line l
          JOIN log_receipt_note n ON n.id = l.receipt_note_id LEFT JOIN log_receipt_note_tracking t ON t.receipt_note_line_id = l.id
          WHERE n.status = 'Posted' AND l.is_stock GROUP BY n.rn_no, l.id HAVING l.qty <> COALESCE(SUM(t.qty), 0) OR l.base_qty <> COALESCE(SUM(t.base_qty), 0)`,
  },
  {
    area: "ap",
    name: "a receipt line is billed by at most one live Invoice Pembelian (P128)",
    sql: `SELECT l.receipt_note_line_id, COUNT(*) AS invoices FROM fin_ap_invoice_line l JOIN fin_ap_invoice v ON v.id = l.invoice_id AND v.status IN ('Draft', 'Posted')
          GROUP BY l.receipt_note_line_id HAVING COUNT(*) > 1`,
  },
  {
    area: "ap",
    name: "one Uang Muka AP item per bill, its original amount the DPP its posted payments paid (P133)",
    sql: `SELECT i.ap_item_no, i.original_amount, COALESCE(p.dpp, 0) AS paid
          FROM fin_ap_item i
          LEFT JOIN (SELECT l.doc_id, SUM(l.dpp_part) AS dpp FROM fin_cash_bank_tx_line l
                     JOIN fin_cash_bank_tx t ON t.id = l.tx_id AND t.status = 'Posted' AND t.direction = 'Out'
                     WHERE l.doc_type_id = ${docType("fin_ap_advance")} GROUP BY l.doc_id) p ON p.doc_id = i.source_doc_id
          WHERE i.item_type = 'Advance'
            AND (i.original_amount <> COALESCE(p.dpp, 0)
                 OR (SELECT COUNT(*) FROM fin_ap_item o WHERE o.item_type = 'Advance' AND o.source_doc_type_id = i.source_doc_type_id AND o.source_doc_id = i.source_doc_id) <> 1)`,
  },
  {
    area: "ap",
    name: "each Invoice Pembelian's paid amount, held by its item, equals its posted payment lines, and what it owes less it and the supplier credit applied equals the item's balance (P214, P432)",
    sql: `SELECT v.invoice_no, COALESCE(i.paid_amount, 0), COALESCE(p.paid, 0) AS lines, i.current_balance
          FROM fin_ap_invoice v
          LEFT JOIN fin_ap_item i ON i.id = v.ap_item_id
          LEFT JOIN (SELECT l.doc_id, SUM(l.settled_amount) AS paid FROM fin_cash_bank_tx_line l
                     JOIN fin_cash_bank_tx t ON t.id = l.tx_id AND t.status = 'Posted'
                     WHERE l.doc_type_id = ${docType("fin_ap_invoice")} GROUP BY l.doc_id) p ON p.doc_id = v.id
          WHERE COALESCE(i.paid_amount, 0) <> COALESCE(p.paid, 0)
             OR (v.status = 'Posted' AND v.ap_item_id IS NOT NULL
                 AND v.payable_amount - v.advance_dpp_amount - v.advance_ppn_amount - COALESCE(i.paid_amount, 0)
                     - COALESCE((SELECT -SUM(e.movement) FROM fin_ap_ledger e WHERE e.item_id = i.id AND e.event = 'ReturnApplied'), 0) <> i.current_balance)
             OR (v.status <> 'Posted' AND COALESCE(i.paid_amount, 0) <> 0)`,
  },
  {
    area: "ap",
    name: "each AP advance bill's paid amount, held by its item, equals its posted payment lines, within its total; a cancelled or unrecorded bill has no payment (P127, P214)",
    sql: `SELECT a.advance_no, a.status::text, a.total_amount, COALESCE(pi.paid_amount, 0), COALESCE(p.paid, 0) AS lines
          FROM fin_ap_advance a
          LEFT JOIN fin_ap_item pi ON pi.source_doc_type_id = ${docType("fin_ap_advance")} AND pi.source_doc_id = a.id
          LEFT JOIN (SELECT l.doc_id, SUM(l.settled_amount) AS paid
                     FROM fin_cash_bank_tx_line l JOIN fin_cash_bank_tx t ON t.id = l.tx_id AND t.status = 'Posted' AND t.direction = 'Out'
                     WHERE l.doc_type_id = ${docType("fin_ap_advance")} GROUP BY l.doc_id) p ON p.doc_id = a.id
          WHERE COALESCE(pi.paid_amount, 0) <> COALESCE(p.paid, 0) OR COALESCE(pi.paid_amount, 0) > a.total_amount
             OR (COALESCE(pi.paid_amount, 0) > 0 AND a.status <> 'Issued')`,
  },
  {
    area: "ap",
    name: "a Purchase Order's advance plan is made into bills only once it is approved, each row into a bill of that order (P388)",
    sql: `SELECT o.order_no, o.status::text, p.seq, p.advance_id, a.purchase_order_id
          FROM pur_order_advance_plan p JOIN pur_order o ON o.id = p.order_id
          LEFT JOIN fin_ap_advance a ON a.id = p.advance_id
          WHERE (p.advance_id IS NOT NULL AND (a.id IS NULL OR a.purchase_order_id <> p.order_id))
             OR (p.advance_id IS NOT NULL AND o.status NOT IN ('Open', 'Closed'))
             OR (p.advance_id IS NULL AND o.status IN ('Open', 'Closed'))`,
  },
  // --------------------------------------------------------------- books
  {
    area: "books",
    name: "each posting has one ledger number per book, numbering its entries 1..n, and each number one posting (P110)",
    sql: `SELECT 'buku piutang' AS book, MIN(ledger_no) AS ledger_no, COUNT(DISTINCT ledger_no) AS numbers, COUNT(*) AS entries, MAX(line_no) AS last_line
          FROM fin_ar_ledger GROUP BY doc_type_id, doc_id
          HAVING COUNT(DISTINCT ledger_no) <> 1 OR MAX(line_no) <> COUNT(*) OR MIN(line_no) <> 1
          UNION ALL
          SELECT 'cash bank book', MIN(ledger_no), COUNT(DISTINCT ledger_no), COUNT(*), MAX(line_no)
          FROM cash_bank_ledger WHERE source_doc_id IS NOT NULL GROUP BY source_doc_type_id, source_doc_id
          HAVING COUNT(DISTINCT ledger_no) <> 1 OR MAX(line_no) <> COUNT(*) OR MIN(line_no) <> 1
          UNION ALL
          SELECT 'stock ledger', MIN(ledger_no), COUNT(DISTINCT ledger_no), COUNT(*), MAX(line_no)
          FROM log_stock_ledger GROUP BY source_doc_type_id, source_doc_id
          HAVING COUNT(DISTINCT ledger_no) <> 1 OR MAX(line_no) <> COUNT(*) OR MIN(line_no) <> 1
          UNION ALL
          SELECT 'stock valuation ledger', MIN(ledger_no), COUNT(DISTINCT ledger_no), COUNT(*), MAX(line_no)
          FROM log_stock_valuation_ledger GROUP BY source_doc_type_id, source_doc_id
          HAVING COUNT(DISTINCT ledger_no) <> 1 OR MAX(line_no) <> COUNT(*) OR MIN(line_no) <> 1
          UNION ALL
          SELECT 'buku piutang', ledger_no, COUNT(DISTINCT (doc_type_id, doc_id)), COUNT(*), MAX(line_no)
          FROM fin_ar_ledger GROUP BY ledger_no HAVING COUNT(DISTINCT (doc_type_id, doc_id)) > 1
          UNION ALL
          SELECT 'cash bank book', ledger_no, COUNT(DISTINCT (source_doc_type_id, source_doc_id)), COUNT(*), MAX(line_no)
          FROM cash_bank_ledger GROUP BY ledger_no HAVING COUNT(DISTINCT (source_doc_type_id, source_doc_id)) > 1
          UNION ALL
          SELECT 'stock ledger', ledger_no, COUNT(DISTINCT (source_doc_type_id, source_doc_id)), COUNT(*), MAX(line_no)
          FROM log_stock_ledger GROUP BY ledger_no HAVING COUNT(DISTINCT (source_doc_type_id, source_doc_id)) > 1
          UNION ALL
          SELECT 'stock valuation ledger', ledger_no, COUNT(DISTINCT (source_doc_type_id, source_doc_id)), COUNT(*), MAX(line_no)
          FROM log_stock_valuation_ledger GROUP BY ledger_no HAVING COUNT(DISTINCT (source_doc_type_id, source_doc_id)) > 1`,
  },
  // --------------------------------------------------------------- stock
  {
    area: "stock",
    name: "each stock bucket's quantity is the sum of its stock ledger rows, and is not negative (P120)",
    // A bucket is warehouse, location, lot and status; the location is null in a warehouse without locations.
    sql: `SELECT b.id, b.warehouse_id, b.location_id, b.tracking_id, b.stock_status_id, b.qty_balance,
                 COALESCE((SELECT SUM(l.qty_change) FROM log_stock_ledger l
                   WHERE l.warehouse_id = b.warehouse_id AND l.location_id IS NOT DISTINCT FROM b.location_id
                     AND l.tracking_id = b.tracking_id AND l.stock_status_id = b.stock_status_id), 0) AS ledger
          FROM log_stock_balance b
          WHERE b.qty_balance < 0 OR b.qty_balance <> COALESCE((SELECT SUM(l.qty_change) FROM log_stock_ledger l
                   WHERE l.warehouse_id = b.warehouse_id AND l.location_id IS NOT DISTINCT FROM b.location_id
                     AND l.tracking_id = b.tracking_id AND l.stock_status_id = b.stock_status_id), 0)
          UNION ALL
          SELECT NULL, l.warehouse_id, l.location_id, l.tracking_id, l.stock_status_id, NULL, SUM(l.qty_change)
          FROM log_stock_ledger l
          WHERE NOT EXISTS (SELECT 1 FROM log_stock_balance b WHERE b.warehouse_id = l.warehouse_id AND b.location_id IS NOT DISTINCT FROM l.location_id
                              AND b.tracking_id = l.tracking_id AND b.stock_status_id = l.stock_status_id)
          GROUP BY l.warehouse_id, l.location_id, l.tracking_id, l.stock_status_id`,
  },
  {
    area: "stock",
    name: "each item's pool is the sum of its valuation rows, not negative, empty in value when empty in quantity (P114)",
    sql: `SELECT b.item_id, b.qty_balance, b.value_balance, l.q, l.v
          FROM log_stock_valuation_balance b
          LEFT JOIN (SELECT item_id, SUM(qty_change) AS q, SUM(value_change) AS v FROM log_stock_valuation_ledger GROUP BY item_id) l ON l.item_id = b.item_id
          WHERE b.qty_balance <> COALESCE(l.q, 0) OR b.value_balance <> COALESCE(l.v, 0)
             OR b.qty_balance < 0 OR b.value_balance < 0
             OR (b.qty_balance = 0 AND b.value_balance <> 0)`,
  },
  {
    area: "stock",
    name: "the two stock books move together: per posting and item, the same quantity and value (a Stock Revaluation and Penutupan HPP Makloon move value only, P356, P403); and each item's pool holds every bucket",
    sql: `SELECT 'per posting' AS kind, COALESCE(s.source_doc_type_id, v.source_doc_type_id) AS doc_type, COALESCE(s.source_doc_id, v.source_doc_id) AS doc,
                 COALESCE(s.item_id, v.item_id) AS item_id, s.q AS stock_qty, v.q AS valuation_qty, s.v AS stock_value, v.v AS valuation_value
          FROM (SELECT source_doc_type_id, source_doc_id, item_id, SUM(qty_change) q, SUM(value_change) v, COUNT(*) n FROM log_stock_ledger GROUP BY 1, 2, 3) s
          FULL JOIN (SELECT source_doc_type_id, source_doc_id, item_id, SUM(qty_change) q, SUM(value_change) v, COUNT(*) n FROM log_stock_valuation_ledger WHERE source_doc_type_id IS DISTINCT FROM ${docType("log_stock_revaluation")} AND source_doc_type_id IS DISTINCT FROM ${docType("mkl_close")} GROUP BY 1, 2, 3) v
            ON v.source_doc_type_id = s.source_doc_type_id AND v.source_doc_id = s.source_doc_id AND v.item_id = s.item_id
          WHERE s.q IS DISTINCT FROM v.q OR s.v IS DISTINCT FROM v.v OR s.n IS DISTINCT FROM v.n
          UNION ALL
          SELECT 'per item', NULL, NULL, p.item_id, b.q, p.qty_balance, NULL, NULL
          FROM log_stock_valuation_balance p
          LEFT JOIN (SELECT item_id, SUM(qty_balance) q FROM log_stock_balance GROUP BY item_id) b ON b.item_id = p.item_id
          WHERE p.qty_balance <> COALESCE(b.q, 0)`,
  },
  {
    area: "stock",
    name: "every lot belongs to an item kept in stock, and an item with Memiliki Kadaluarsa has its expiry",
    sql: `SELECT t.id, t.tracking_no, m.item_label, m.track_stock, m.has_expiry, t.expiry_date
          FROM log_stock_tracking t JOIN m_item m ON m.id = t.item_id
          WHERE m.item_type <> 'Barang' OR NOT m.track_stock OR (m.has_expiry AND t.expiry_date IS NULL)`,
  },
  {
    area: "stock",
    name: "stock held in a warehouse that has locations names one of its own, and stock elsewhere names none",
    // Held stock only: a warehouse takes its first location once empty (P267), so its past rows may have none.
    sql: `SELECT b.id, w.warehouse_label, b.location_id, loc.warehouse_id AS location_warehouse, b.qty_balance
          FROM log_stock_balance b
          JOIN ref_warehouse w ON w.id = b.warehouse_id
          LEFT JOIN ref_warehouse_location loc ON loc.id = b.location_id
          WHERE b.qty_balance <> 0
            AND ((EXISTS (SELECT 1 FROM ref_warehouse_location o WHERE o.warehouse_id = w.id) AND b.location_id IS NULL)
              OR (b.location_id IS NOT NULL AND loc.warehouse_id <> b.warehouse_id))`,
  },
  // ------------------------------------------------------------ production
  {
    area: "production",
    name: "every posted Tagihan Biaya has a posted journal naming it, at its total; no other has one (R9)",
    sql: `SELECT b.bill_no, b.status::text, b.total_amount, SUM(l.debit_amount) AS journal_debit
          FROM prd_cost_bill b
          LEFT JOIN acc_journal j ON j.id = b.journal_id
          LEFT JOIN acc_journal_line l ON l.journal_id = j.id
          GROUP BY b.id, j.id
          HAVING (b.status = 'Posted' AND (j.id IS NULL OR j.status <> 'Posted' OR j.source_doc_type_id <> ${docType("prd_cost_bill")} OR j.source_doc_id <> b.id
                                          OR COALESCE(SUM(l.debit_amount), 0) <> b.total_amount))
              OR (b.status <> 'Posted' AND b.journal_id IS NOT NULL)`,
  },
  {
    area: "production",
    name: "each posted Tagihan Biaya debits its lines per expense account and credits its payable for its total (R9)",
    sql: `WITH bl AS (SELECT b.id AS bill_id, t.expense_account_id AS account_id, SUM(x.amount) AS amount
                     FROM prd_cost_bill b JOIN prd_cost_bill_line x ON x.bill_id = b.id JOIN acc_cost_type t ON t.id = x.cost_type_id
                     WHERE b.status = 'Posted' GROUP BY b.id, t.expense_account_id),
               jl AS (SELECT b.id AS bill_id, l.account_id, SUM(l.debit_amount) AS amount
                      FROM prd_cost_bill b JOIN acc_journal_line l ON l.journal_id = b.journal_id
                      WHERE b.status = 'Posted' AND l.debit_amount > 0 GROUP BY b.id, l.account_id)
          SELECT COALESCE(bl.bill_id, jl.bill_id) AS bill_id, COALESCE(bl.account_id, jl.account_id) AS account_id, bl.amount AS bill, jl.amount AS journal
          FROM bl FULL JOIN jl ON jl.bill_id = bl.bill_id AND jl.account_id = bl.account_id
          WHERE bl.amount IS DISTINCT FROM jl.amount
          UNION ALL
          SELECT b.id, b.payable_account_id, b.total_amount, SUM(l.kredit_amount)
          FROM prd_cost_bill b LEFT JOIN acc_journal_line l ON l.journal_id = b.journal_id AND l.account_id = b.payable_account_id
          WHERE b.status = 'Posted'
          GROUP BY b.id HAVING b.payable_account_id IS NULL OR COALESCE(SUM(l.kredit_amount), 0) <> b.total_amount`,
  },
  {
    area: "production",
    name: "a Tagihan Biaya's paid amount equals its posted payment lines (R9, P132)",
    sql: `SELECT b.bill_no, b.total_amount, b.paid_amount, COALESCE(p.paid, 0) AS lines
          FROM prd_cost_bill b
          LEFT JOIN (SELECT l.doc_id, SUM(l.settled_amount) AS paid FROM fin_cash_bank_tx_line l
                     JOIN fin_cash_bank_tx t ON t.id = l.tx_id AND t.status = 'Posted'
                     WHERE l.doc_type_id = ${docType("prd_cost_bill")} GROUP BY l.doc_id) p ON p.doc_id = b.id
          WHERE b.paid_amount <> COALESCE(p.paid, 0) OR b.paid_amount > b.total_amount`,
  },
  {
    area: "production",
    name: "production's value is what came in from stock and the Unit rates, less what went back to stock and the beban production posted (P305)",
    sql: `SELECT held, issued, cost, released, scrap FROM (
            SELECT (SELECT COALESCE(SUM(value_balance), 0) FROM prd_balance) AS held,
                   (SELECT COALESCE(SUM(value_change), 0) FROM prd_ledger WHERE movement = 'Issued') AS issued,
                   (SELECT COALESCE(SUM(base_process_amount), 0) FROM connect_prd_posting_cost) AS cost,
                   (SELECT COALESCE(-SUM(value_change), 0) FROM prd_ledger WHERE movement = 'Released') AS released,
                   -- Every beban a production posting told the ERP, whatever document wrote it (Cabut included).
                   (SELECT COALESCE(SUM(base_scrap_amount), 0) FROM connect_prd_posting) AS scrap) x
          WHERE held <> issued + cost - released - scrap`,
  },
  {
    area: "production",
    name: "a move between Units or stages keeps quantity and value: each document's transfer rows net to nothing (P305)",
    sql: `SELECT source_no, SUM(qty_change) AS qty, SUM(value_change) AS value FROM prd_ledger
          WHERE movement IN ('TransferOut', 'TransferIn')
          GROUP BY source_doc_type_id, source_doc_id, source_no
          HAVING SUM(qty_change) <> 0 OR SUM(value_change) <> 0`,
  },
  {
    area: "production",
    name: "each production bucket equals its ledger rows, quantity and value (R3)",
    sql: `SELECT b.id, b.qty_balance, b.value_balance, COALESCE(SUM(l.qty_change), 0) AS qty, COALESCE(SUM(l.value_change), 0) AS value
          FROM prd_balance b LEFT JOIN prd_ledger l ON l.bucket_id = b.id
          GROUP BY b.id HAVING b.qty_balance <> COALESCE(SUM(l.qty_change), 0) OR b.value_balance <> COALESCE(SUM(l.value_change), 0)`,
  },
  {
    area: "production",
    name: "each production ledger row carries its bucket's balance after it (R3)",
    sql: `SELECT l.ledger_no, l.line_no, l.bucket_id, l.qty_balance, l.value_balance
          FROM (SELECT l.*, SUM(l.qty_change) OVER w AS run_qty, SUM(l.value_change) OVER w AS run_value
                FROM prd_ledger l WINDOW w AS (PARTITION BY l.bucket_id ORDER BY l.id)) l
          WHERE l.qty_balance <> l.run_qty OR l.value_balance <> l.run_value`,
  },
  {
    area: "production",
    name: "every lot in production is a lot of its item; a lot an execution made names it as its source (R3, R17)",
    sql: `SELECT 'item' AS what, b.id AS ref FROM prd_balance b JOIN prd_tracking t ON t.id = b.tracking_id WHERE t.item_id <> b.item_id
          UNION ALL
          SELECT 'source', k.to_tracking_id FROM prd_tracking_link k JOIN prd_tracking t ON t.id = k.to_tracking_id
           WHERE t.source_no <> k.source_no`,
  },
  {
    area: "stock",
    name: "a posted Stock Adjustment = its lines = the stock books = its journal, in quantity and value; one not posted moved nothing (P318)",
    sql: `WITH a AS (SELECT a.id, a.adjustment_no, a.status, a.base_short_amount, a.base_over_amount, a.journal_id,
                        COALESCE((SELECT SUM(l.base_cost_amount) FROM log_stock_adjustment_line l WHERE l.stock_adjustment_id = a.id), 0) AS lines,
                        COALESCE((SELECT SUM(l.counted_qty - l.book_qty) FROM log_stock_adjustment_line l WHERE l.stock_adjustment_id = a.id), 0) AS diff,
                        COALESCE((SELECT SUM(v.value_change) FROM log_stock_valuation_ledger v WHERE v.source_doc_type_id = ${docType("log_stock_adjustment")} AND v.source_doc_id = a.id), 0) AS moved,
                        COALESCE((SELECT SUM(x.qty_change) FROM log_stock_ledger x WHERE x.source_doc_type_id = ${docType("log_stock_adjustment")} AND x.source_doc_id = a.id), 0) AS qty,
                        COALESCE((SELECT SUM(j.debit_amount) FROM acc_journal_line j WHERE j.journal_id = a.journal_id), 0) AS journal
                 FROM log_stock_adjustment a)
          SELECT * FROM a
          WHERE (status = 'Posted' AND (lines <> base_over_amount - base_short_amount OR moved <> lines OR qty <> diff OR journal <> base_over_amount + base_short_amount))
             OR (status <> 'Posted' AND (moved <> 0 OR qty <> 0 OR journal_id IS NOT NULL))`,
  },
  {
    area: "stock",
    name: "a posted QC Inspection moved each line's quantity out of its old status and into its new one, nets to nothing in quantity and value, and has no journal; one not posted moved nothing (P391)",
    sql: `WITH q AS (SELECT q.id, q.inspection_no, q.status,
                        COALESCE((SELECT SUM(l.base_qty) FROM log_qc_inspection_line l WHERE l.qc_inspection_id = q.id), 0) AS lines,
                        COALESCE((SELECT SUM(l.base_cost_amount) FROM log_qc_inspection_line l WHERE l.qc_inspection_id = q.id), 0) AS cost,
                        COALESCE((SELECT SUM(x.qty_change) FILTER (WHERE x.qty_change < 0) FROM log_stock_ledger x WHERE x.source_doc_type_id = ${docType("log_qc_inspection")} AND x.source_doc_id = q.id), 0) AS qty_out,
                        COALESCE((SELECT SUM(x.qty_change) FROM log_stock_ledger x WHERE x.source_doc_type_id = ${docType("log_qc_inspection")} AND x.source_doc_id = q.id), 0) AS qty_net,
                        COALESCE((SELECT SUM(v.value_change) FILTER (WHERE v.value_change < 0) FROM log_stock_valuation_ledger v WHERE v.source_doc_type_id = ${docType("log_qc_inspection")} AND v.source_doc_id = q.id), 0) AS value_out,
                        COALESCE((SELECT SUM(v.value_change) FROM log_stock_valuation_ledger v WHERE v.source_doc_type_id = ${docType("log_qc_inspection")} AND v.source_doc_id = q.id), 0) AS value_net,
                        (SELECT COUNT(*) FROM acc_journal j WHERE j.source_doc_type_id = ${docType("log_qc_inspection")} AND j.source_doc_id = q.id) AS journals,
                        (SELECT COUNT(*) FROM log_stock_ledger x WHERE x.source_doc_type_id = ${docType("log_qc_inspection")} AND x.source_doc_id = q.id) AS rows
                 FROM log_qc_inspection q)
          SELECT * FROM q
          WHERE journals > 0 OR qty_net <> 0 OR value_net <> 0
             OR (status = 'Posted' AND (-qty_out <> lines OR -value_out <> cost))
             OR (status <> 'Posted' AND rows > 0)`,
  },
  // Makloon (Makloon-Plan.md step 7): each document and the close agree with
  // the stock books, the Kas & Bank and the journal.
  {
    area: "makloon",
    name: "a posted Pemakaian Bahan = its lines = its picks = what stock released = its journal's debit on the group's WIP; one not posted moved nothing (step 3)",
    sql: `WITH d AS (SELECT i.id, i.issue_no, i.status, i.base_cost_amount AS cost, i.journal_id,
                        COALESCE((SELECT SUM(l.base_cost_amount) FROM mkl_issue_line l WHERE l.issue_id = i.id), 0) AS lines,
                        COALESCE((SELECT SUM(t.base_cost_amount) FROM mkl_issue_tracking t JOIN mkl_issue_line l ON l.id = t.issue_line_id WHERE l.issue_id = i.id), 0) AS picks,
                        COALESCE((SELECT SUM(t.base_qty) FROM mkl_issue_tracking t JOIN mkl_issue_line l ON l.id = t.issue_line_id WHERE l.issue_id = i.id), 0) AS pick_qty,
                        COALESCE((SELECT -SUM(x.qty_change) FROM log_stock_ledger x WHERE x.source_doc_type_id = ${docType("mkl_issue")} AND x.source_doc_id = i.id), 0) AS stock_qty,
                        COALESCE((SELECT -SUM(v.value_change) FROM log_stock_valuation_ledger v WHERE v.source_doc_type_id = ${docType("mkl_issue")} AND v.source_doc_id = i.id), 0) AS stock_value,
                        (SELECT COUNT(*) FROM log_stock_ledger x WHERE x.source_doc_type_id = ${docType("mkl_issue")} AND x.source_doc_id = i.id) AS rows,
                        (SELECT COUNT(*) FROM acc_journal j WHERE j.source_doc_type_id = ${docType("mkl_issue")} AND j.source_doc_id = i.id) AS journals,
                        COALESCE((SELECT SUM(j.debit_amount) FROM acc_journal_line j WHERE j.journal_id = i.journal_id AND j.account_id = g.wip_account_id), 0) AS wip_debit,
                        COALESCE((SELECT SUM(j.debit_amount) FROM acc_journal_line j WHERE j.journal_id = i.journal_id), 0) AS debit
                 FROM mkl_issue i JOIN mkl_hpp_group g ON g.id = i.hpp_group_id)
          SELECT * FROM d
          WHERE (status = 'Posted' AND (lines <> cost OR picks <> cost OR pick_qty <> stock_qty OR stock_value <> cost OR wip_debit <> cost OR debit <> cost))
             OR (status <> 'Posted' AND (rows > 0 OR journals > 0))`,
  },
  {
    area: "makloon",
    name: "a received Penerimaan Barang Jadi brought its quantity into stock at value 0 with no journal; one not received moved nothing (step 2, M18)",
    sql: `WITH d AS (SELECT r.id, r.receipt_no, r.status,
                        COALESCE((SELECT SUM(l.base_qty) FROM mkl_receipt_line l WHERE l.receipt_id = r.id), 0) AS lines,
                        COALESCE((SELECT SUM(x.qty_change) FROM log_stock_ledger x WHERE x.source_doc_type_id = ${docType("mkl_receipt")} AND x.source_doc_id = r.id), 0) AS stock_qty,
                        COALESCE((SELECT SUM(ABS(v.value_change)) FROM log_stock_valuation_ledger v WHERE v.source_doc_type_id = ${docType("mkl_receipt")} AND v.source_doc_id = r.id), 0) AS value,
                        (SELECT COUNT(*) FROM log_stock_ledger x WHERE x.source_doc_type_id = ${docType("mkl_receipt")} AND x.source_doc_id = r.id) AS rows,
                        (SELECT COUNT(*) FROM acc_journal j WHERE j.source_doc_type_id = ${docType("mkl_receipt")} AND j.source_doc_id = r.id) AS journals
                 FROM mkl_receipt r)
          SELECT * FROM d
          WHERE value <> 0 OR journals > 0 OR (status = 'Received' AND lines <> stock_qty) OR (status <> 'Received' AND rows > 0)`,
  },
  {
    area: "makloon",
    name: "a Barang Jadi Makloon leaves on a Delivery Note at value 0 (M18)",
    sql: `SELECT t.id, n.dn_no, i.item_label, t.base_cost_amount
          FROM log_delivery_note_tracking t
          JOIN log_delivery_note_line l ON l.id = t.delivery_note_line_id
          JOIN log_delivery_note n ON n.id = l.delivery_note_id
          JOIN m_item i ON i.id = l.item_id
          WHERE i.is_makloon_fg AND t.base_cost_amount <> 0`,
  },
  {
    area: "makloon",
    name: "a Barang Jadi Makloon's value moves only by Penutupan HPP Makloon (P390, M16, M18)",
    sql: `SELECT v.id, i.item_label, v.source_no, v.qty_change, v.value_change
          FROM log_stock_valuation_ledger v JOIN m_item i ON i.id = v.item_id
          WHERE i.is_makloon_fg AND v.value_change <> 0 AND v.source_doc_type_id <> ${docType("mkl_close")}`,
  },
  {
    area: "makloon",
    name: "a posted Pengeluaran Biaya = its lines; its journal debits lines + bank charge; its Kas & Bank Out = total + charge; one not posted moved nothing (step 4)",
    sql: `WITH d AS (SELECT c.id, c.payment_no, c.status, c.total_amount AS total, c.fee_amount AS fee,
                        COALESCE((SELECT SUM(l.amount) FROM mkl_cost_payment_line l WHERE l.cost_payment_id = c.id), 0) AS lines,
                        COALESCE((SELECT SUM(j.debit_amount) FROM acc_journal_line j WHERE j.journal_id = c.journal_id), 0) AS debit,
                        COALESCE((SELECT -SUM(b.movement) FROM cash_bank_ledger b WHERE b.source_doc_type_id = ${docType("mkl_cost_payment")} AND b.source_doc_id = c.id), 0) AS cash_out,
                        (SELECT COUNT(*) FROM cash_bank_ledger b WHERE b.source_doc_type_id = ${docType("mkl_cost_payment")} AND b.source_doc_id = c.id) AS cash_rows,
                        (SELECT COUNT(*) FROM acc_journal j WHERE j.source_doc_type_id = ${docType("mkl_cost_payment")} AND j.source_doc_id = c.id) AS journals
                 FROM mkl_cost_payment c)
          SELECT * FROM d
          WHERE (status = 'Posted' AND (lines <> total OR debit <> total + fee OR cash_out <> total + fee))
             OR (status <> 'Posted' AND (cash_rows > 0 OR journals > 0))`,
  },
  {
    area: "makloon",
    name: "a Penutupan HPP Makloon line used = WIP awal + issued − WIP akhir and its cost = used + BOP; its items add up to it, each awal + hasil − terjual = akhir (step 5)",
    sql: `SELECT c.close_no, l.hpp_group_id, l.base_material_amount, l.base_cost_amount, l.base_hpp_amount, x.cost, x.hpp, x.prod, x.sold, x.bad_items
          FROM mkl_close c JOIN mkl_close_line l ON l.close_id = c.id
          LEFT JOIN LATERAL (SELECT COALESCE(SUM(i.base_cost_amount), 0) AS cost, COALESCE(SUM(i.base_hpp_amount), 0) AS hpp,
                                    COALESCE(SUM(i.produced_qty), 0) AS prod, COALESCE(SUM(i.sold_qty), 0) AS sold,
                                    COUNT(*) FILTER (WHERE i.opening_qty + i.produced_qty - i.sold_qty <> i.end_qty
                                                        OR i.base_opening_amount + i.base_cost_amount - i.base_hpp_amount <> i.base_end_amount) AS bad_items
                             FROM mkl_close_item i WHERE i.close_id = c.id AND i.hpp_group_id = l.hpp_group_id) x ON true
          WHERE l.base_material_amount <> l.base_wip_open_amount + l.base_issued_amount - l.base_wip_end_amount
             OR l.base_cost_amount <> l.base_material_amount + l.base_bop_amount
             OR x.cost <> l.base_cost_amount OR x.hpp <> l.base_hpp_amount OR x.prod <> l.produced_qty OR x.sold <> l.sold_qty OR x.bad_items > 0`,
  },
  {
    area: "makloon",
    name: "a Penutupan HPP Makloon's BOP = its lines' = its costs per Jenis Biaya = the posted Pengeluaran Biaya of its period; its value rows = cost − HPP; its journal: Persediaan +cost, WIP −used, BOP Dibebankan −BOP, HPP +HPP (step 5)",
    sql: `WITH c AS (SELECT c.id, c.close_no, c.bop_amount AS bop, c.journal_id, p.start_date, p.end_date,
                        (SELECT SUM(l.base_bop_amount) FROM mkl_close_line l WHERE l.close_id = c.id) AS line_bop,
                        (SELECT SUM(l.base_cost_amount) FROM mkl_close_line l WHERE l.close_id = c.id) AS cost,
                        (SELECT SUM(l.base_hpp_amount) FROM mkl_close_line l WHERE l.close_id = c.id) AS hpp,
                        (SELECT SUM(l.base_material_amount) FROM mkl_close_line l WHERE l.close_id = c.id) AS used,
                        COALESCE((SELECT SUM(k.base_amount) FROM mkl_close_cost k WHERE k.close_id = c.id), 0) AS costs,
                        COALESCE((SELECT SUM(pl.amount) FROM mkl_cost_payment_line pl JOIN mkl_cost_payment pp ON pp.id = pl.cost_payment_id
                                  WHERE pp.status = 'Posted' AND pp.payment_date BETWEEN p.start_date AND p.end_date), 0) AS paid,
                        COALESCE((SELECT SUM(v.value_change) FROM log_stock_valuation_ledger v WHERE v.source_doc_type_id = ${docType("mkl_close")} AND v.source_doc_id = c.id), 0) AS valued,
                        COALESCE((SELECT SUM(j.debit_amount - j.kredit_amount) FROM acc_journal_line j
                                  WHERE j.journal_id = c.journal_id AND j.account_id IN (SELECT g.wip_account_id FROM mkl_close_line l JOIN mkl_hpp_group g ON g.id = l.hpp_group_id WHERE l.close_id = c.id)), 0) AS wip,
                        COALESCE((SELECT SUM(j.debit_amount - j.kredit_amount) FROM acc_journal_line j
                                  WHERE j.journal_id = c.journal_id AND j.account_id IN (SELECT g.hpp_account_id FROM mkl_close_line l JOIN mkl_hpp_group g ON g.id = l.hpp_group_id WHERE l.close_id = c.id)), 0) AS hpp_gl,
                        COALESCE((SELECT SUM(j.debit_amount - j.kredit_amount) FROM acc_journal_line j WHERE j.journal_id = c.journal_id AND j.account_id = ${acc("makloon_bop_applied_account")}), 0) AS bop_gl
                 FROM mkl_close c JOIN acc_fiscal_period p ON p.id = c.fiscal_period_id)
          SELECT * FROM c
          WHERE line_bop <> bop OR costs <> bop OR paid <> bop OR valued <> cost - hpp
             OR wip <> -used OR hpp_gl <> hpp OR bop_gl <> -bop`,
  },
  {
    area: "makloon",
    name: "WIP Akhir of a Penutupan HPP Makloon = the GL balance of its groups' WIP accounts at the period's end (step 5)",
    sql: `SELECT c.close_no, g.wip_account_id, SUM(l.base_wip_end_amount) AS wip_end,
                 COALESCE((SELECT SUM(j.debit_amount - j.kredit_amount) FROM acc_journal_line j JOIN acc_journal h ON h.id = j.journal_id AND h.status = 'Posted'
                           WHERE j.account_id = g.wip_account_id AND h.posting_date <= c.close_date), 0) AS gl
          FROM mkl_close c JOIN mkl_close_line l ON l.close_id = c.id JOIN mkl_hpp_group g ON g.id = l.hpp_group_id
          GROUP BY c.id, c.close_no, c.close_date, g.wip_account_id
          HAVING SUM(l.base_wip_end_amount) <> COALESCE((SELECT SUM(j.debit_amount - j.kredit_amount) FROM acc_journal_line j JOIN acc_journal h ON h.id = j.journal_id AND h.status = 'Posted'
                                                         WHERE j.account_id = g.wip_account_id AND h.posting_date <= c.close_date), 0)`,
  },
  {
    area: "makloon",
    name: "no Makloon document was posted in a fiscal period after its Penutupan HPP Makloon (step 5)",
    sql: `SELECT 'mkl_issue' AS doc, i.issue_no AS no, p.period_name FROM mkl_issue i
            JOIN acc_fiscal_period p ON i.issue_date BETWEEN p.start_date AND p.end_date AND p.makloon_closed_at IS NOT NULL
            WHERE i.status = 'Posted' AND EXISTS (SELECT 1 FROM log_stock_ledger x WHERE x.source_doc_type_id = ${docType("mkl_issue")} AND x.source_doc_id = i.id AND x.created_at > p.makloon_closed_at)
          UNION ALL
          SELECT 'mkl_receipt', r.receipt_no, p.period_name FROM mkl_receipt r
            JOIN acc_fiscal_period p ON r.receipt_date BETWEEN p.start_date AND p.end_date AND p.makloon_closed_at IS NOT NULL
            WHERE r.status = 'Received' AND r.received_at > p.makloon_closed_at
          UNION ALL
          SELECT 'mkl_cost_payment', c.payment_no, p.period_name FROM mkl_cost_payment c
            JOIN acc_fiscal_period p ON c.payment_date BETWEEN p.start_date AND p.end_date AND p.makloon_closed_at IS NOT NULL
            JOIN acc_journal j ON j.id = c.journal_id
            WHERE c.status = 'Posted' AND j.created_at > p.makloon_closed_at`,
  },
  {
    area: "stock",
    name: "a Stock Revaluation line = Nilai Baru − Nilai Lama (P358); a posted one = its lines = the value-only rows of the valuation book = its journal, and moves no unit; one not posted moved nothing (P356)",
    sql: `WITH r AS (SELECT r.id, r.revaluation_no, r.status, r.base_cost_amount, r.journal_id,
                        COALESCE((SELECT SUM(l.base_cost_amount) FROM log_stock_revaluation_line l WHERE l.stock_revaluation_id = r.id), 0) AS lines,
                        COALESCE((SELECT SUM(ABS(l.base_cost_amount)) FROM log_stock_revaluation_line l WHERE l.stock_revaluation_id = r.id), 0) AS gross,
                        COALESCE((SELECT SUM(v.value_change) FROM log_stock_valuation_ledger v WHERE v.source_doc_type_id = ${docType("log_stock_revaluation")} AND v.source_doc_id = r.id), 0) AS moved,
                        COALESCE((SELECT SUM(ABS(v.qty_change)) FROM log_stock_valuation_ledger v WHERE v.source_doc_type_id = ${docType("log_stock_revaluation")} AND v.source_doc_id = r.id), 0) AS qty,
                        (SELECT COUNT(*) FROM log_stock_ledger x WHERE x.source_doc_type_id = ${docType("log_stock_revaluation")} AND x.source_doc_id = r.id) AS stock_rows,
                        COALESCE((SELECT SUM(j.debit_amount) FROM acc_journal_line j WHERE j.journal_id = r.journal_id), 0) AS journal
                 FROM log_stock_revaluation r)
          SELECT * FROM r
          WHERE qty <> 0 OR stock_rows <> 0 OR lines <> base_cost_amount
             OR EXISTS (SELECT 1 FROM log_stock_revaluation_line l WHERE l.stock_revaluation_id = r.id AND l.base_new_amount - l.base_book_amount <> l.base_cost_amount)
             OR (status = 'Posted' AND (moved <> lines OR journal <> gross))
             OR (status <> 'Posted' AND (moved <> 0 OR journal_id IS NOT NULL))`,
  },
  {
    area: "production",
    name: "a Stock Issue that left = what the stock books released = its journal's debit = its shipment in Produksi, Diterima exactly when a Production Receipt took it; none without a Unit; one not sent moved nothing (P317, P324, P341)",
    sql: `WITH s AS (SELECT s.id, s.issue_no, s.status, s.base_cost_amount, s.journal_id,
                        COALESCE((SELECT -SUM(v.value_change) FROM log_stock_valuation_ledger v WHERE v.source_doc_type_id = ${docType("log_stock_issue")} AND v.source_doc_id = s.id), 0) AS stock_out,
                        COALESCE((SELECT SUM(j.debit_amount) FROM acc_journal_line j WHERE j.journal_id = s.journal_id), 0) AS journal,
                        (SELECT SUM(l.base_cost_amount) FROM connect_log_stock_issue c JOIN connect_log_stock_issue_line l ON l.log_stock_issue_id = c.id WHERE c.issue_no = s.issue_no) AS other_side,
                        EXISTS (SELECT 1 FROM connect_prd_receipt a WHERE a.issue_no = s.issue_no) AS acknowledged,
                        EXISTS (SELECT 1 FROM prd_receipt r JOIN connect_log_stock_issue c ON c.id = r.connect_log_stock_issue_id WHERE c.issue_no = s.issue_no AND r.status = 'Received') AS taken
                 FROM log_stock_issue s)
          SELECT * FROM s
          WHERE (status IN ('InTransit', 'Received') AND (base_cost_amount <> stock_out OR base_cost_amount <> journal OR other_side IS DISTINCT FROM base_cost_amount
                 OR acknowledged <> (status = 'Received') OR taken <> (status = 'Received')))
             OR (status = 'Posted' AND (base_cost_amount <> stock_out OR base_cost_amount <> journal OR other_side IS NOT NULL))
             OR (status IN ('Draft', 'Cancelled') AND (journal_id IS NOT NULL OR stock_out <> 0 OR other_side IS NOT NULL))`,
  },
  {
    area: "production",
    name: "a Production Receipt takes one shipment; one received entered production at exactly the shipment's value, a line per shipment line; a Draft entered nothing (P317, P341)",
    sql: `WITH r AS (SELECT r.id, r.receipt_no, r.status,
                        (SELECT COALESCE(SUM(l.base_cost_amount), 0) FROM connect_log_stock_issue_line l WHERE l.log_stock_issue_id = r.connect_log_stock_issue_id) AS value,
                        (SELECT COUNT(*) FROM connect_log_stock_issue_line l WHERE l.log_stock_issue_id = r.connect_log_stock_issue_id) AS shipped,
                        (SELECT COUNT(*) FROM prd_receipt_line l WHERE l.receipt_id = r.id) AS lines,
                        COALESCE((SELECT SUM(x.value_change) FROM prd_ledger x WHERE x.source_doc_type_id = ${docType("prd_receipt")} AND x.source_doc_id = r.id), 0) AS entered
                 FROM prd_receipt r)
          SELECT * FROM r WHERE entered <> CASE WHEN status = 'Received' THEN value ELSE 0 END OR lines <> CASE WHEN status = 'Received' THEN shipped ELSE 0 END`,
  },
  {
    area: "production",
    name: "each Production Issue waiting in the ERP = its Production Issue, and is Diterima on both sides exactly when a Stock Receipt took it (P317, P339, P341)",
    sql: `WITH x AS (SELECT x.id, x.issue_no,
                        COALESCE((SELECT SUM(l.base_cost_amount) FROM connect_prd_issue_line l WHERE l.prd_issue_id = x.id), 0) AS lines,
                        COALESCE((SELECT SUM(l.base_cost_amount) FROM prd_issue i JOIN prd_issue_line l ON l.issue_id = i.id WHERE i.issue_no = x.issue_no), 0) AS other_side,
                        (SELECT i.status::text FROM prd_issue i WHERE i.issue_no = x.issue_no) AS other_status,
                        (SELECT i.value_mode FROM prd_issue i WHERE i.issue_no = x.issue_no) AS other_mode, x.value_mode,
                        EXISTS (SELECT 1 FROM log_stock_receipt r WHERE r.connect_prd_issue_id = x.id AND r.status = 'Received') AS taken,
                        EXISTS (SELECT 1 FROM connect_log_stock_receipt a WHERE a.issue_no = x.issue_no) AS acknowledged
                 FROM connect_prd_issue x)
          SELECT * FROM x WHERE lines <> other_side OR other_mode IS DISTINCT FROM value_mode OR acknowledged <> taken
             OR other_status IS DISTINCT FROM CASE WHEN taken THEN 'Received' ELSE 'InTransit' END`,
  },
  {
    area: "production",
    name: "every No. Stok a Stock Receipt takes from production names a line of its own shipment, with that line's No. Stok (P354)",
    sql: `SELECT t.id, t.tracking_no FROM log_stock_receipt_tracking t
            JOIN log_stock_receipt_line l ON l.id = t.stock_receipt_line_id
            JOIN log_stock_receipt r ON r.id = l.stock_receipt_id
            LEFT JOIN connect_prd_issue_line c ON c.id = t.connect_prd_issue_line_id
           WHERE (r.connect_prd_issue_id IS NULL) <> (t.connect_prd_issue_line_id IS NULL)
              OR c.prd_issue_id IS DISTINCT FROM r.connect_prd_issue_id
              OR (c.id IS NOT NULL AND c.tracking_no <> t.tracking_no)`,
  },
  {
    area: "production",
    name: "a received Stock Receipt from production = its Σ lines = its No. Stok = its shipment; it came into stock at it less what Tanpa nilai wrote off, journalled whole; a Draft moved nothing (P317, P339)",
    sql: `WITH r AS (SELECT r.id, r.receipt_no, r.status, r.base_cost_amount, r.base_written_off_amount, (SELECT c.value_mode FROM connect_prd_issue c WHERE c.id = r.connect_prd_issue_id) AS value_mode, r.journal_id,
                        COALESCE((SELECT SUM(x.base_cost_amount) FROM log_stock_receipt_line x WHERE x.stock_receipt_id = r.id), 0) AS lines,
                        COALESCE((SELECT SUM(t.base_cost_amount) FROM log_stock_receipt_tracking t JOIN log_stock_receipt_line x ON x.id = t.stock_receipt_line_id WHERE x.stock_receipt_id = r.id), 0) AS lots,
                        (SELECT COUNT(*) FROM log_stock_receipt_line x WHERE x.stock_receipt_id = r.id AND x.base_qty <> (SELECT SUM(t.base_qty) FROM log_stock_receipt_tracking t WHERE t.stock_receipt_line_id = x.id)) AS short,
                        COALESCE((SELECT SUM(v.value_change) FROM log_stock_valuation_ledger v WHERE v.source_doc_type_id = ${docType("log_stock_receipt")} AND v.source_doc_id = r.id), 0) AS stock_in,
                        COALESCE((SELECT SUM(j.debit_amount) FROM acc_journal_line j WHERE j.journal_id = r.journal_id), 0) AS journal,
                        COALESCE((SELECT SUM(l.base_cost_amount) FROM connect_prd_issue_line l WHERE l.prd_issue_id = r.connect_prd_issue_id), -1) AS other_side
                 FROM log_stock_receipt r WHERE r.purpose IN ('finish_goods', 'return'))
          SELECT * FROM r
          WHERE base_cost_amount <> lines OR base_cost_amount <> lots OR short > 0 OR base_cost_amount <> other_side
             OR (status = 'Received' AND (base_cost_amount - base_written_off_amount <> stock_in OR base_cost_amount <> journal OR base_written_off_amount <> CASE WHEN value_mode = 'none' THEN base_cost_amount ELSE 0 END))
             OR (status IN ('Draft', 'Cancelled') AND (journal_id IS NOT NULL OR stock_in <> 0))`,
  },
  {
    area: "goods",
    name: "a posted Penerimaan Lain-lain came into stock at its typed value, journalled whole; a Draft moved nothing (P339)",
    sql: `WITH r AS (SELECT r.id, r.receipt_no, r.status, r.base_cost_amount, r.journal_id,
                        COALESCE((SELECT SUM(t.base_cost_amount) FROM log_stock_receipt_tracking t JOIN log_stock_receipt_line x ON x.id = t.stock_receipt_line_id WHERE x.stock_receipt_id = r.id), 0) AS lots,
                        COALESCE((SELECT SUM(v.value_change) FROM log_stock_valuation_ledger v WHERE v.source_doc_type_id = ${docType("log_stock_receipt")} AND v.source_doc_id = r.id), 0) AS stock_in,
                        COALESCE((SELECT SUM(j.debit_amount) FROM acc_journal_line j WHERE j.journal_id = r.journal_id), 0) AS journal
                 FROM log_stock_receipt r WHERE r.purpose = 'other_receipt')
          SELECT * FROM r WHERE base_cost_amount <> lots
             OR (status = 'Posted' AND (stock_in <> base_cost_amount OR journal <> base_cost_amount))
             OR (status <> 'Posted' AND (journal_id IS NOT NULL OR stock_in <> 0))`,
  },
  {
    area: "production",
    name: "a Production Issue on its way holds its goods Dalam Perjalanan at their frozen value; one taken in released exactly it (P317)",
    sql: `WITH i AS (SELECT i.id, i.issue_no, i.status, (SELECT COALESCE(SUM(l.base_cost_amount), 0) FROM prd_issue_line l WHERE l.issue_id = i.id) AS value,
                        COALESCE((SELECT SUM(b.value_balance) FROM prd_balance b WHERE b.transit_doc_type_id = ${docType("prd_issue")} AND b.transit_doc_id = i.id), 0) AS held,
                        COALESCE((SELECT -SUM(x.value_change) FROM prd_ledger x WHERE x.source_doc_type_id = ${docType("prd_issue")} AND x.source_doc_id = i.id AND x.movement = 'Released'), 0) AS released
                 FROM prd_issue i)
          SELECT * FROM i WHERE held <> CASE WHEN status = 'InTransit' THEN value ELSE 0 END OR released <> CASE WHEN status = 'Received' THEN value ELSE 0 END`,
  },
  {
    area: "production",
    name: "each WIP account equals the value held in production by the items it is the WIP of, plus what Stock Issues have on the way to it (R16, P317)",
    sql: `WITH held AS (SELECT a.wip_account_id AS account_id, SUM(b.v) AS v
                       FROM (SELECT item_id, value_balance AS v FROM prd_balance WHERE value_balance <> 0
                             UNION ALL
                             SELECT l.item_id, l.base_cost_amount FROM connect_log_stock_issue_line l
                              WHERE NOT EXISTS (SELECT 1 FROM prd_receipt r WHERE r.connect_log_stock_issue_id = l.log_stock_issue_id AND r.status = 'Received')) b
                       JOIN m_item i ON i.id = b.item_id
                       LEFT JOIN acc_item_category_account a ON a.category_id = i.category_id
                       GROUP BY a.wip_account_id),
               gl AS (SELECT l.account_id, SUM(l.debit_amount - l.kredit_amount) AS bal
                      FROM acc_journal_line l JOIN acc_journal j ON j.id = l.journal_id AND j.status = 'Posted'
                      WHERE l.account_id IN (SELECT wip_account_id FROM acc_item_category_account WHERE wip_account_id IS NOT NULL)
                      GROUP BY l.account_id)
          SELECT COALESCE(held.account_id, gl.account_id) AS account_id, COALESCE(held.v, 0) AS production, COALESCE(gl.bal, 0) AS gl
          FROM held FULL JOIN gl ON gl.account_id = held.account_id
          WHERE COALESCE(held.v, 0) <> COALESCE(gl.bal, 0)`,
  },
  {
    area: "production",
    name: "a posted grading gives out what went in: input + unit cost + bahan penolong = outputs + beban (V3, W32)",
    sql: `SELECT g.grading_no, g.base_input_amount + g.base_process_amount + g.base_aux_amount AS masuk, COALESCE(o.v, 0) + g.base_scrap_amount AS keluar
          FROM prd_grading g LEFT JOIN (SELECT grading_id, SUM(base_cost_amount) AS v FROM prd_grading_output GROUP BY grading_id) o ON o.grading_id = g.id
          WHERE g.status = 'Posted' AND g.base_input_amount + g.base_process_amount + g.base_aux_amount <> COALESCE(o.v, 0) + g.base_scrap_amount`,
  },
  {
    area: "production",
    name: "a posted Assign gives out what went in, qty unchanged (V2)",
    sql: `SELECT w.assign_no, SUM(l.base_input_amount) + w.base_process_amount + w.base_aux_amount AS masuk, SUM(l.base_cost_amount) + w.base_scrap_amount AS keluar
          FROM prd_assign w JOIN prd_assign_line l ON l.assign_id = w.id
          WHERE w.status = 'Posted' GROUP BY w.id
          HAVING SUM(l.base_input_amount) + w.base_process_amount + w.base_aux_amount <> SUM(l.base_cost_amount) + w.base_scrap_amount`,
  },
  {
    area: "production",
    name: "a posted Mixing gives out what went in: inputs + unit cost + bahan penolong = outputs + beban, qty out within qty in (P374, P377)",
    sql: `SELECT m.mixing_no FROM prd_mixing m
          LEFT JOIN (SELECT mixing_id, SUM(base_cost_amount) AS v, SUM(base_process_amount) AS c, SUM(base_qty) AS g FROM prd_mixing_input GROUP BY 1) i ON i.mixing_id = m.id
          LEFT JOIN (SELECT mixing_id, SUM(base_cost_amount) AS v, SUM(base_qty) AS g FROM prd_mixing_output GROUP BY 1) o ON o.mixing_id = m.id
          WHERE m.status = 'Posted' AND (m.base_input_amount <> COALESCE(i.v, 0) OR m.base_process_amount <> COALESCE(i.c, 0)
             OR m.base_input_amount + m.base_process_amount + m.base_aux_amount <> COALESCE(o.v, 0) + m.base_scrap_amount OR COALESCE(o.g, 0) > COALESCE(i.g, 0))`,
  },
  {
    area: "production",
    name: "the unit cost of each execution equals its cost entries (V1)",
    sql: `WITH d AS (SELECT ${docType("prd_grading")} AS t, id, grading_no AS no, base_process_amount FROM prd_grading WHERE status = 'Posted'
                     UNION ALL SELECT ${docType("prd_assign")}, id, assign_no, base_process_amount FROM prd_assign WHERE status = 'Posted'
                     UNION ALL SELECT ${docType("prd_mixing")}, id, mixing_no, base_process_amount FROM prd_mixing WHERE status = 'Posted'
                     UNION ALL SELECT ${docType("prd_packing")}, id, packing_no, base_process_amount FROM prd_packing WHERE status = 'Posted')
          SELECT d.no, d.base_process_amount, COALESCE(SUM(e.base_process_amount), 0) AS entries
          FROM d LEFT JOIN (SELECT c.*, p.source_doc_type_id, p.source_doc_id FROM connect_prd_posting_cost c JOIN connect_prd_posting p ON p.id = c.prd_posting_id) e ON e.source_doc_type_id = d.t AND e.source_doc_id = d.id
          GROUP BY d.no, d.base_process_amount HAVING d.base_process_amount <> COALESCE(SUM(e.base_process_amount), 0)`,
  },
  {
    area: "production",
    name: "a Balik QC row sits in Persiapan, or in the process it was started into again, and names a posted QC Check (W66)",
    sql: `SELECT b.id FROM prd_balance b LEFT JOIN prd_qc_check q ON q.id = b.qc_check_id AND q.status = 'Posted'
          WHERE b.qc_check_id IS NOT NULL AND (b.stage NOT IN ('Preparation', 'Working') OR q.id IS NULL)`,
  },
  {
    area: "production",
    name: "a posted Packing is each line's inputs, the Unit rate and its bahan penolong (P375)",
    sql: `SELECT p.packing_no FROM prd_packing p
          LEFT JOIN (SELECT packing_id, SUM(base_cost_amount) AS v, SUM(base_process_amount) AS c FROM prd_packing_input GROUP BY 1) i ON i.packing_id = p.id
          LEFT JOIN (SELECT packing_id, SUM(base_cost_amount) AS v FROM prd_packing_line GROUP BY 1) o ON o.packing_id = p.id
          LEFT JOIN (SELECT packing_id, SUM(base_cost_amount) AS v FROM prd_aux_use WHERE packing_id IS NOT NULL GROUP BY 1) a ON a.packing_id = p.id
          WHERE p.status = 'Posted' AND (p.base_input_amount <> COALESCE(i.v, 0) OR p.base_process_amount <> COALESCE(i.c, 0) OR p.base_aux_amount <> COALESCE(a.v, 0)
             OR p.base_input_amount + p.base_process_amount + p.base_aux_amount <> COALESCE(o.v, 0) + p.base_scrap_amount)`,
  },
  {
    area: "production",
    name: "a Packing line's finished good is linked to its own inputs only (P375 PK3)",
    sql: `SELECT l.id FROM prd_packing_line l JOIN prd_packing p ON p.id = l.packing_id AND p.status = 'Posted'
          WHERE l.tracking_id IS NULL
             OR EXISTS (SELECT 1 FROM prd_tracking_link k WHERE k.to_tracking_id = l.tracking_id AND k.source_no = p.packing_no
                          AND k.from_bucket_id NOT IN (SELECT x.bucket_id FROM prd_packing_input x WHERE x.packing_id = l.packing_id AND x.line_no = l.line_no))
             OR NOT EXISTS (SELECT 1 FROM prd_tracking_link k WHERE k.to_tracking_id = l.tracking_id AND k.source_no = p.packing_no)`,
  },
  {
    area: "production",
    name: "a Job Order line holds exactly what its inputs gave, in qty and value (P283)",
    sql: `SELECT l.id FROM prd_job_order_line l
          LEFT JOIN (SELECT job_order_line_id, SUM(base_qty) AS g, SUM(base_cost_amount) AS v FROM prd_job_order_input GROUP BY 1) i ON i.job_order_line_id = l.id
          WHERE l.base_qty <> COALESCE(i.g, 0) OR l.base_cost_amount <> COALESCE(i.v, 0)`,
  },
  {
    area: "production",
    name: "an open Cabut line holds goods in its Unit's Cabut process, a bucket's whole quantity (P282, P371)",
    sql: `SELECT k.cleaning_bucket_id FROM (SELECT cleaning_bucket_id, SUM(base_qty) AS qty FROM prd_cleaning_line WHERE finished_at IS NULL AND cancelled_at IS NULL GROUP BY 1) k
          JOIN prd_balance b ON b.id = k.cleaning_bucket_id LEFT JOIN ref_unit_step s ON s.id = b.unit_step_id
          WHERE b.stage <> 'Working' OR s.process IS DISTINCT FROM 'Work' OR b.qty_balance <> k.qty`,
  },
  {
    area: "production",
    name: "goods name a process exactly when they are in one, and then a process of their own Unit (Workspace-Alur-Proses-Plan)",
    sql: `SELECT b.id FROM prd_balance b LEFT JOIN ref_unit_step s ON s.id = b.unit_step_id
          WHERE (b.stage = 'Working') <> (b.unit_step_id IS NOT NULL) OR (b.unit_step_id IS NOT NULL AND s.unit_id <> b.unit_id)`,
  },
  {
    area: "production",
    name: "each production ledger row names its bucket's identity: No. Stok, Unit, Line, stage, Partai, Job (P227, P433)",
    sql: `SELECT l.ledger_no, l.line_no FROM prd_ledger l JOIN prd_balance b ON b.id = l.bucket_id
          WHERE l.tracking_id <> b.tracking_id OR l.unit_id <> b.unit_id OR l.stage <> b.stage OR l.line_id IS DISTINCT FROM b.line_id
             OR l.partai_id IS DISTINCT FROM b.partai_id OR l.job_id IS DISTINCT FROM b.job_id`,
  },
  {
    area: "production",
    name: "a partai follows a routing of its own line (P227)",
    sql: `SELECT p.partai_no FROM prd_partai p JOIN prd_routing r ON r.id = p.routing_id WHERE r.line_id IS DISTINCT FROM p.line_id`,
  },
  {
    area: "production",
    name: "a standard cost entry is round(qty × rate), its rate that of its version (V1)",
    sql: `SELECT e.id, e.base_process_amount FROM connect_prd_posting_cost e
          LEFT JOIN prd_rate_version_line v ON v.rate_version_id = e.rate_version_id AND v.unit_id = e.unit_id
          WHERE e.rate <> COALESCE(v.rate, 0) OR e.base_process_amount <> ROUND(e.base_qty * e.rate)`,
  },
  {
    area: "production",
    name: "a Unit's rate is the version in force on the posting's date (Line-Rate-Plan §3.3)",
    sql: `SELECT e.id, p.source_no, p.posting_date FROM connect_prd_posting_cost e JOIN connect_prd_posting p ON p.id = e.prd_posting_id
          WHERE e.rate_version_id IS DISTINCT FROM (SELECT v.id FROM prd_rate_version v WHERE v.effective_from <= p.posting_date ORDER BY v.effective_from DESC LIMIT 1)`,
  },
  {
    area: "production",
    name: "goods and their partai are in the partai's Line (P433)",
    sql: `SELECT b.id, p.partai_no FROM prd_balance b JOIN prd_partai p ON p.id = b.partai_id WHERE b.line_id IS DISTINCT FROM p.line_id`,
  },
  {
    area: "production",
    name: "a No. Job is one wadah: what is held of it stands in one Unit, stage and partai, that of the Job (P433)",
    sql: `SELECT j.job_no FROM prd_balance b JOIN prd_job j ON j.id = b.job_id WHERE b.qty_balance > 0
          GROUP BY j.id, j.job_no, j.partai_id
          HAVING COUNT(DISTINCT (b.unit_id, b.stage, b.unit_step_id)) > 1 OR bool_or(b.partai_id IS DISTINCT FROM j.partai_id)`,
  },
  {
    area: "production",
    name: "what a process document added to production's value in the ledger is the unit cost it told the ERP, less its beban (P436)",
    sql: `SELECT p.source_no, SUM(c.v) AS cost, SUM(p.base_scrap_amount) AS scrap, l.v AS ledger
          FROM connect_prd_posting p
          LEFT JOIN LATERAL (SELECT COALESCE(SUM(base_process_amount), 0) AS v FROM connect_prd_posting_cost WHERE prd_posting_id = p.id) c ON true
          LEFT JOIN LATERAL (SELECT COALESCE(SUM(value_change), 0) AS v FROM prd_ledger WHERE source_doc_type_id = p.source_doc_type_id AND source_doc_id = p.source_doc_id) l ON true
          GROUP BY p.source_doc_type_id, p.source_doc_id, p.source_no, l.v HAVING SUM(c.v) - SUM(p.base_scrap_amount) <> l.v`,
  },
  {
    area: "production",
    name: "BJL holds no No. Job, is worth nothing and waits in Stand By or on its way to the warehouse (P433, P436)",
    sql: `SELECT b.id, i.item_label FROM prd_balance b JOIN connect_m_item i ON i.id = b.item_id
          WHERE i.is_bjl AND NOT b.auxiliary AND b.qty_balance > 0
            AND (b.job_id IS NOT NULL OR b.value_balance <> 0 OR b.stage NOT IN ('StandBy', 'InTransit'))`,
  },
  {
    area: "production",
    name: "a Transfer Line gives each row exactly what it took, of one jenis, as one Job of the document's partai (P433)",
    sql: `SELECT t.transfer_no, l.line_no FROM prd_line_transfer t JOIN prd_line_transfer_line l ON l.line_transfer_id = t.id
          JOIN prd_job j ON j.id = l.job_id JOIN prd_partai p ON p.id = t.partai_id JOIN prd_line ln ON ln.id = t.from_line_id JOIN prd_line lt ON lt.id = t.to_line_id
          LEFT JOIN (SELECT x.line_transfer_line_id, SUM(x.base_qty) AS q, SUM(x.base_cost_amount) AS v, COUNT(DISTINCT k.item_id) AS items, MIN(k.item_id) AS item_id
                       FROM prd_line_transfer_input x JOIN prd_tracking k ON k.id = x.tracking_id GROUP BY 1) s ON s.line_transfer_line_id = l.id
          WHERE l.base_qty <> COALESCE(s.q, 0) OR l.base_cost_amount <> COALESCE(s.v, 0) OR s.items <> 1 OR s.item_id <> l.item_id
             OR j.partai_id IS DISTINCT FROM t.partai_id OR p.line_id <> t.to_line_id OR ln.line_type <> 'Start' OR lt.line_type <> 'Main'`,
  },
  {
    area: "production",
    name: "a Transfer Line fills PPIC's order exactly: its Unit, its Line, and every kotak once with its item and quantity (P437)",
    sql: `SELECT t.transfer_no, o.id AS spread_order_id, x.box_no FROM prd_line_transfer t
            JOIN prd_spread_order o ON o.id = t.spread_order_id JOIN prd_spread_plan p ON p.id = o.spread_plan_id
            LEFT JOIN LATERAL (
              SELECT b.box_no, l.id AS line_id, (b.item_id = l.item_id AND b.base_qty = l.base_qty) AS same
                FROM (SELECT * FROM prd_spread_box WHERE spread_order_id = o.id) b
                FULL JOIN (SELECT * FROM prd_line_transfer_line WHERE line_transfer_id = t.id) l ON l.spread_box_id = b.id) x ON true
           WHERE p.status <> 'Released' OR o.closed_at IS NOT NULL OR p.from_unit_id <> t.from_unit_id OR o.to_line_id <> t.to_line_id OR x.same IS NOT TRUE
          UNION ALL
          SELECT t.transfer_no, NULL, l.line_no FROM prd_line_transfer t LEFT JOIN prd_line_transfer_line l ON l.line_transfer_id = t.id AND l.spread_box_id IS NOT NULL
           WHERE t.spread_order_id IS NULL AND (l.id IS NOT NULL OR t.id > (SELECT MIN(id) FROM prd_line_transfer WHERE spread_order_id IS NOT NULL))`,
  },
  {
    area: "production",
    name: "every order of a Planning Penyebaran is within its period, for a Lanjutan line, with a kotak; only a released one has closed orders (P437)",
    sql: `SELECT p.plan_no, o.seq FROM prd_spread_plan p JOIN prd_spread_order o ON o.spread_plan_id = p.id JOIN connect_prd_line l ON l.id = o.to_line_id
           WHERE o.order_date NOT BETWEEN p.date_from AND p.date_to OR l.line_type <> 'Main' OR (o.closed_at IS NOT NULL AND p.status <> 'Released')
              OR NOT EXISTS (SELECT 1 FROM prd_spread_box b WHERE b.spread_order_id = o.id)`,
  },
  {
    area: "production",
    name: "a costed period takes nothing after its close: no production row but the warehouse taking in what was sent, no journal row on a locked account (R15, P426)",
    sql: `SELECT 'production' AS book, l.id, l.source_no, l.posting_date FROM prd_ledger l
            JOIN acc_fiscal_period fp ON l.posting_date BETWEEN fp.start_date AND fp.end_date
           WHERE l.created_at > fp.production_costed_at AND l.movement <> 'Released'
          UNION ALL
          SELECT 'journal', l.id, j.journal_no, j.posting_date FROM acc_journal_line l JOIN acc_journal j ON j.id = l.journal_id AND j.status = 'Posted'
            JOIN acc_fiscal_period fp ON j.posting_date BETWEEN fp.start_date AND fp.end_date
            JOIN acc_fiscal_period_lock k ON k.period_id = fp.id AND k.account_id = l.account_id
           WHERE l.created_at > fp.production_costed_at`,
  },
  // ------------------------------------------------------------------ fx (MC18)
  {
    area: "fx",
    name: "a document in the base currency carries rate 1 and base figures equal to its own (MC2, MC17)",
    sql: BASE_TWINS.map(({ table, head, cols }) => {
      const cur = `(SELECT currency_id FROM ${head.table} h WHERE h.id = t.${head.key})`;
      const off = [...cols.map((c) => `t.base_${c} IS DISTINCT FROM t.${c}`), ...(head.rate ? ["t.exchange_rate <> 1"] : [])].join(" OR ");
      return `SELECT '${table}' AS tbl, t.id FROM ${table} t
               WHERE ${cur} = (SELECT id FROM ref_currency WHERE currency_label = '${BASE_CURRENCY_LABEL}') AND (${off})`;
    }).join("\nUNION ALL\n"),
  },
  ...(["ar", "ap"] as const).flatMap((s) => [
    {
      area: "fx",
      name: `every ${s.toUpperCase()} item's base balance equals its entries' base movements (MC10)`,
      sql: `SELECT i.${s}_item_no, i.base_current_balance, SUM(e.base_movement) AS entries FROM fin_${s}_item i
              JOIN fin_${s}_ledger e ON e.item_id = i.id GROUP BY i.id HAVING i.base_current_balance <> SUM(e.base_movement)`,
    },
    {
      area: "fx",
      name: `an ${s.toUpperCase()} item holding nothing holds no base either (concept §9.2)`,
      sql: `SELECT ${s}_item_no, base_current_balance FROM fin_${s}_item WHERE current_balance = 0 AND base_current_balance <> 0`,
    },
  ]),
  {
    area: "fx",
    name: "a posted Transfer moved its source by the bases its lines released (P299)",
    sql: `SELECT x.transfer_no, x.base_from_amount, o.base AS book_out, SUM(l.base_out_amount) AS lines_out
            FROM fin_cash_bank_transfer x
            JOIN fin_cash_bank_transfer_line l ON l.transfer_id = x.id
            LEFT JOIN (SELECT source_doc_id, cash_bank_id, -SUM(base_movement) AS base FROM cash_bank_ledger
                        WHERE source_doc_type_id = ${docType("fin_cash_bank_transfer")} AND base_movement < 0 GROUP BY 1, 2) o
                   ON o.source_doc_id = x.id AND o.cash_bank_id = x.from_cash_bank_id
           WHERE x.status = 'Posted'
           GROUP BY x.id, o.base
          HAVING o.base IS DISTINCT FROM x.base_from_amount OR SUM(l.base_out_amount) IS DISTINCT FROM x.base_from_amount`,
  },
  {
    area: "fx",
    name: "a posted Transfer line moved its destination by its base, and its selisih kurs is in − out, nil but on a Pencairan (P299, concept §5.8)",
    sql: `SELECT x.transfer_no, l.line_no, l.base_out_amount, l.base_in_amount, l.fx_difference, i.base AS book_in
            FROM fin_cash_bank_transfer x
            JOIN fin_cash_bank_transfer_line l ON l.transfer_id = x.id
            LEFT JOIN (SELECT source_doc_id, cash_bank_id, SUM(base_movement) AS base FROM cash_bank_ledger
                        WHERE source_doc_type_id = ${docType("fin_cash_bank_transfer")} AND base_movement > 0 GROUP BY 1, 2) i
                   ON i.source_doc_id = x.id AND i.cash_bank_id = l.to_cash_bank_id
           WHERE x.status = 'Posted'
             AND (i.base IS DISTINCT FROM l.base_in_amount OR l.fx_difference <> l.base_in_amount - l.base_out_amount
                  OR (x.purpose <> 'Pencairan' AND l.fx_difference <> 0))`,
  },
  {
    area: "fx",
    name: "a Transfer's header is the sum of its lines (P299)",
    sql: `SELECT x.transfer_no FROM fin_cash_bank_transfer x JOIN fin_cash_bank_transfer_line l ON l.transfer_id = x.id
           GROUP BY x.id
          HAVING x.transfer_amount <> SUM(l.amount) OR x.from_amount <> SUM(l.out_amount) OR x.fx_difference <> SUM(l.fx_difference)`,
  },
  {
    area: "fx",
    name: "a payment line's selisih kurs is its settlement base less its transaction base (MC12)",
    sql: `SELECT t.tx_no, l.line_no, l.base_settled_amount, l.base_transaction_amount, l.fx_difference
            FROM fin_cash_bank_tx_line l JOIN fin_cash_bank_tx t ON t.id = l.tx_id
           WHERE l.fx_difference <> l.base_settled_amount - l.base_transaction_amount`,
  },
  {
    area: "fx",
    name: "an Invoice Pembelian line bills its Receipt Note line: the PO's DPP in its currency, the receipt's value in base (MC7)",
    sql: `SELECT i.invoice_no, l.line_no, l.dpp_amount, l.base_dpp_amount, r.cost_amount, r.base_cost_amount
            FROM fin_ap_invoice_line l JOIN fin_ap_invoice i ON i.id = l.invoice_id
            JOIN log_receipt_note_line r ON r.id = l.receipt_note_line_id
           WHERE i.status = 'Posted' AND (l.base_dpp_amount <> r.base_cost_amount OR l.dpp_amount <> r.cost_amount)`,
  },
  {
    area: "fx",
    name: "a rupiah Receipt Note line's PO DPP is its value (MC2)",
    sql: `SELECT n.rn_no, r.line_no, r.cost_amount, r.base_cost_amount
            FROM log_receipt_note_line r JOIN log_receipt_note n ON n.id = r.receipt_note_id
            JOIN pur_order o ON o.id = n.source_doc_id JOIN ref_currency c ON c.id = o.currency_id
           WHERE n.status = 'Posted' AND n.purpose = 'purchase_receipt' AND c.currency_label = 'IDR' AND r.cost_amount <> r.base_cost_amount`,
  },
  {
    area: "fx",
    name: "an Uang Muka applied in rupiah gives no selisih kurs (MC2)",
    sql: `SELECT i.invoice_no, d.fx_difference FROM fin_ar_invoice_advance_deduction d JOIN fin_ar_invoice i ON i.id = d.invoice_id
            JOIN ref_currency c ON c.id = i.currency_id WHERE c.currency_label = 'IDR' AND d.fx_difference <> 0
          UNION ALL
          SELECT i.invoice_no, d.fx_difference FROM fin_ap_invoice_advance_deduction d JOIN fin_ap_invoice i ON i.id = d.invoice_id
            JOIN ref_currency c ON c.id = i.currency_id WHERE c.currency_label = 'IDR' AND d.fx_difference <> 0`,
  },
  {
    area: "connect",
    name: "the No. Stok register is the same in the ERP and in Produksi, id for id; the ERP numbers below 1.000.000.000 are the ERP's own (P341 step 2b)",
    sql: `(SELECT 'erp only' AS side, id, tracking_no FROM (SELECT id, tracking_no, item_id, expiry_date FROM log_stock_tracking EXCEPT SELECT id, tracking_no, item_id, expiry_date FROM prd_tracking) d)
          UNION ALL (SELECT 'produksi only', id, tracking_no FROM (SELECT id, tracking_no, item_id, expiry_date FROM prd_tracking EXCEPT SELECT id, tracking_no, item_id, expiry_date FROM log_stock_tracking) d)`,
  },
  {
    area: "connect",
    name: "each production posting balances: what WIP gained = the Unit costs charged less the value no output received (P318, P341 step 5)",
    sql: `SELECT p.id, p.source_no, m.v AS moves, c.v AS costs, p.base_scrap_amount
          FROM connect_prd_posting p
          LEFT JOIN (SELECT prd_posting_id, SUM(base_cost_amount) AS v FROM connect_prd_posting_move GROUP BY 1) m ON m.prd_posting_id = p.id
          LEFT JOIN (SELECT prd_posting_id, SUM(base_process_amount) AS v FROM connect_prd_posting_cost GROUP BY 1) c ON c.prd_posting_id = p.id
          WHERE EXISTS (SELECT 1 FROM connect_prd_posting_move x WHERE x.prd_posting_id = p.id)
            AND COALESCE(m.v, 0) <> COALESCE(c.v, 0) - p.base_scrap_amount`,
  },
  {
    area: "connect",
    name: "each production posting and finished-goods line sent names its Line, and the posting the bahan penolong its document used (P425)",
    sql: `SELECT p.source_no, p.line_id, p.base_aux_amount AS told, COALESCE(a.v, 0) AS used
          FROM connect_prd_posting p
          LEFT JOIN (SELECT d.id AS t, COALESCE(u.grading_id, u.assign_id, u.mixing_id, u.packing_id) AS doc, SUM(u.base_cost_amount) AS v
                     FROM prd_aux_use u JOIN sys_doc_type d ON d.doc_table = CASE WHEN u.grading_id IS NOT NULL THEN 'prd_grading' WHEN u.assign_id IS NOT NULL THEN 'prd_assign' WHEN u.mixing_id IS NOT NULL THEN 'prd_mixing' ELSE 'prd_packing' END
                     GROUP BY 1, 2) a ON a.t = p.source_doc_type_id AND a.doc = p.source_doc_id
          WHERE p.line_id IS NULL OR p.base_aux_amount <> COALESCE(a.v, 0)
          UNION ALL
          SELECT i.issue_no, l.line_id, 0, 0 FROM connect_prd_issue_line l JOIN connect_prd_issue i ON i.id = l.prd_issue_id
          WHERE i.purpose = 'finish_goods' AND l.line_id IS NULL`,
  },
  {
    area: "connect",
    name: "no expense account serves both a Jenis Biaya and a Jenis Biaya Makloon: each close reads its own cost (CP11, P425)",
    sql: `SELECT a.account_label, c.cost_type_label AS produksi, m.cost_type_label AS makloon
          FROM acc_cost_type c JOIN mkl_cost_type m ON m.expense_account_id = c.expense_account_id JOIN acc_account a ON a.id = c.expense_account_id`,
  },
  {
    area: "connect",
    name: "Produksi's copy of the fiscal periods equals the ERP's, the year's state included (P341 step 6)",
    sql: `(SELECT p.id FROM acc_fiscal_period p JOIN acc_fiscal_year y ON y.id = p.fiscal_year_id
           LEFT JOIN connect_acc_fiscal_period c ON c.id = p.id
           WHERE c.id IS NULL OR c.status <> p.status OR c.start_date <> p.start_date OR c.end_date <> p.end_date
              OR c.year_open <> (y.status = 'Open') OR c.production_costed_at IS DISTINCT FROM p.production_costed_at)
          UNION ALL (SELECT c.id FROM connect_acc_fiscal_period c WHERE NOT EXISTS (SELECT 1 FROM acc_fiscal_period p WHERE p.id = c.id))`,
  },
  {
    area: "connect",
    name: "everything production has used is in connect_prd_usage: items, Unit processes, fiscal periods and routings (P341 step 6)",
    sql: `SELECT 'm_item' AS what, t.item_id AS id FROM prd_ledger l JOIN prd_tracking t ON t.id = l.tracking_id
            WHERE NOT EXISTS (SELECT 1 FROM connect_prd_usage u WHERE u.source_table = 'm_item' AND u.source_id = t.item_id)
          UNION SELECT 'ref_unit_step', l.unit_step_id FROM prd_ledger l
            WHERE l.unit_step_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM connect_prd_usage u WHERE u.source_table = 'ref_unit_step' AND u.source_id = l.unit_step_id)
          UNION SELECT 'acc_fiscal_period', p.id FROM prd_ledger l JOIN acc_fiscal_period p ON l.posting_date BETWEEN p.start_date AND p.end_date
            WHERE NOT EXISTS (SELECT 1 FROM connect_prd_usage u WHERE u.source_table = 'acc_fiscal_period' AND u.source_id = p.id)
          UNION SELECT 'prd_routing', x.routing_id FROM prd_partai x
            WHERE NOT EXISTS (SELECT 1 FROM connect_prd_usage u WHERE u.source_table = 'prd_routing' AND u.source_id = x.routing_id)`,
  },
  {
    area: "connect",
    name: "every connect_ copy equals its ERP master, row for row (P341)",
    sql: `(SELECT 'ref_uom' AS master, id FROM ((SELECT "id", "uom_code", "uom_label", "uom_name", "status" FROM ref_uom EXCEPT SELECT "id", "uom_code", "uom_label", "uom_name", "status" FROM connect_ref_uom)
                 UNION ALL (SELECT "id", "uom_code", "uom_label", "uom_name", "status" FROM connect_ref_uom EXCEPT SELECT "id", "uom_code", "uom_label", "uom_name", "status" FROM ref_uom)) d)
          UNION ALL (SELECT 'm_item' AS master, id FROM ((SELECT "id", "item_code", "item_label", "item_name", "item_type", "base_uom_id", "track_stock", "has_expiry", "is_bjl", "status" FROM m_item EXCEPT SELECT "id", "item_code", "item_label", "item_name", "item_type", "base_uom_id", "track_stock", "has_expiry", "is_bjl", "status" FROM connect_m_item)
                 UNION ALL (SELECT "id", "item_code", "item_label", "item_name", "item_type", "base_uom_id", "track_stock", "has_expiry", "is_bjl", "status" FROM connect_m_item EXCEPT SELECT "id", "item_code", "item_label", "item_name", "item_type", "base_uom_id", "track_stock", "has_expiry", "is_bjl", "status" FROM m_item)) d)
          UNION ALL (SELECT 'ref_warehouse' AS master, id FROM ((SELECT "id", "warehouse_code", "warehouse_label", "warehouse_name", "status" FROM ref_warehouse EXCEPT SELECT "id", "warehouse_code", "warehouse_label", "warehouse_name", "status" FROM connect_ref_warehouse)
                 UNION ALL (SELECT "id", "warehouse_code", "warehouse_label", "warehouse_name", "status" FROM connect_ref_warehouse EXCEPT SELECT "id", "warehouse_code", "warehouse_label", "warehouse_name", "status" FROM ref_warehouse)) d)
          UNION ALL (SELECT 'ref_workstation' AS master, id FROM ((SELECT "id", "workstation_code", "workstation_label", "workstation_name", "status" FROM ref_workstation EXCEPT SELECT "id", "workstation_code", "workstation_label", "workstation_name", "status" FROM connect_ref_workstation)
                 UNION ALL (SELECT "id", "workstation_code", "workstation_label", "workstation_name", "status" FROM connect_ref_workstation EXCEPT SELECT "id", "workstation_code", "workstation_label", "workstation_name", "status" FROM ref_workstation)) d)
          UNION ALL (SELECT 'ref_unit' AS master, id FROM ((SELECT "id", "unit_code", "unit_label", "unit_name", "workstation_id", "allow_rework", "has_qc", "status" FROM ref_unit EXCEPT SELECT "id", "unit_code", "unit_label", "unit_name", "workstation_id", "allow_rework", "has_qc", "status" FROM connect_ref_unit)
                 UNION ALL (SELECT "id", "unit_code", "unit_label", "unit_name", "workstation_id", "allow_rework", "has_qc", "status" FROM connect_ref_unit EXCEPT SELECT "id", "unit_code", "unit_label", "unit_name", "workstation_id", "allow_rework", "has_qc", "status" FROM ref_unit)) d)
          UNION ALL (SELECT 'ref_unit_step' AS master, id FROM ((SELECT "id", "unit_id", "seq", "process" FROM ref_unit_step EXCEPT SELECT "id", "unit_id", "seq", "process" FROM connect_ref_unit_step)
                 UNION ALL (SELECT "id", "unit_id", "seq", "process" FROM connect_ref_unit_step EXCEPT SELECT "id", "unit_id", "seq", "process" FROM ref_unit_step)) d)
          UNION ALL (SELECT 'prd_line' AS master, id FROM ((SELECT "id", "line_code", "line_label", "line_name", "line_type", "status" FROM prd_line EXCEPT SELECT "id", "line_code", "line_label", "line_name", "line_type", "status" FROM connect_prd_line)
                 UNION ALL (SELECT "id", "line_code", "line_label", "line_name", "line_type", "status" FROM connect_prd_line EXCEPT SELECT "id", "line_code", "line_label", "line_name", "line_type", "status" FROM prd_line)) d)
          UNION ALL (SELECT 'prd_routing' AS master, id FROM ((SELECT "id", "routing_code", "routing_label", "routing_name", "line_id", "status" FROM prd_routing EXCEPT SELECT "id", "routing_code", "routing_label", "routing_name", "line_id", "status" FROM connect_prd_routing)
                 UNION ALL (SELECT "id", "routing_code", "routing_label", "routing_name", "line_id", "status" FROM connect_prd_routing EXCEPT SELECT "id", "routing_code", "routing_label", "routing_name", "line_id", "status" FROM prd_routing)) d)
          UNION ALL (SELECT 'prd_routing_step' AS master, id FROM ((SELECT "id", "routing_id", "seq", "unit_id", "is_checkpoint", "is_skippable" FROM prd_routing_step EXCEPT SELECT "id", "routing_id", "seq", "unit_id", "is_checkpoint", "is_skippable" FROM connect_prd_routing_step)
                 UNION ALL (SELECT "id", "routing_id", "seq", "unit_id", "is_checkpoint", "is_skippable" FROM connect_prd_routing_step EXCEPT SELECT "id", "routing_id", "seq", "unit_id", "is_checkpoint", "is_skippable" FROM prd_routing_step)) d)
          UNION ALL (SELECT 'prd_rate_version' AS master, id FROM ((SELECT "id", "rate_code", "rate_label", "rate_name", "status", "effective_from" FROM prd_rate_version EXCEPT SELECT "id", "rate_code", "rate_label", "rate_name", "status", "effective_from" FROM connect_prd_rate_version)
                 UNION ALL (SELECT "id", "rate_code", "rate_label", "rate_name", "status", "effective_from" FROM connect_prd_rate_version EXCEPT SELECT "id", "rate_code", "rate_label", "rate_name", "status", "effective_from" FROM prd_rate_version)) d)
          UNION ALL (SELECT 'prd_rate_version_line' AS master, id FROM ((SELECT "id", "rate_version_id", "unit_id", "rate" FROM prd_rate_version_line EXCEPT SELECT "id", "rate_version_id", "unit_id", "rate" FROM connect_prd_rate_version_line)
                 UNION ALL (SELECT "id", "rate_version_id", "unit_id", "rate" FROM connect_prd_rate_version_line EXCEPT SELECT "id", "rate_version_id", "unit_id", "rate" FROM prd_rate_version_line)) d)`,
  },
];

export type CheckResult = { area: string; name: string; rows: Record<string, unknown>[] };

/** Runs every check inside one read-only transaction. */
export async function reconcile(): Promise<CheckResult[]> {
  return prisma.$transaction(async (tx: Prisma.TransactionClient) => {
    await tx.$executeRawUnsafe("SET TRANSACTION READ ONLY");
    const out: CheckResult[] = [];
    for (const c of CHECKS) {
      out.push({ ...c, rows: (await tx.$queryRawUnsafe(c.sql)) as Record<string, unknown>[] });
    }
    return out;
  }, { timeout: 120_000 });
}

const plain = (v: unknown) => (typeof v === "bigint" ? Number(v) : v && typeof v === "object" && "toNumber" in v ? (v as { toNumber(): number }).toNumber() : v);

async function main() {
  const results = await reconcile();
  let failed = 0;
  for (const r of results) {
    const ok = r.rows.length === 0;
    if (!ok) failed++;
    console.log(`${ok ? "  ok  " : " FAIL "} [${r.area}] ${r.name}${ok ? "" : ` — ${r.rows.length} row(s)`}`);
    for (const row of r.rows.slice(0, 5)) {
      console.log("         ", JSON.stringify(Object.fromEntries(Object.entries(row).map(([k, v]) => [k, plain(v)]))));
    }
  }
  console.log(failed ? `\n${failed} of ${results.length} checks disagree.` : `\nAll ${results.length} checks agree.`);
  process.exitCode = failed ? 1 : 0;
}

if (process.argv[1]?.replace(/\\/g, "/").endsWith("scripts/reconcile.ts")) {
  main()
    .catch((e) => {
      console.error(e);
      process.exitCode = 1;
    })
    .finally(() => prisma.$disconnect());
}
