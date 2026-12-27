/**
 * Empties every transaction store, leaving master and system data standing.
 *
 * A hand-run script, deliberately outside install, migrate, reset and CI — the
 * same standing SIBA gave it.
 * It is what clears a database that has been used for trying things out, so the
 * people who own it can start entering real documents against a chart of
 * accounts, a partner list and a fiscal calendar they have already set up.
 *
 * This is **not** `db:reset`. Nothing is dropped, no migration is replayed, and
 * the seed is not re-run: the schema, the system tables and every master record
 * are untouched.
 *
 * WHAT IT DELETES
 *   tax_faktur(_line, _ref), tax_withholding_slip  Faktur Pajak and Bukti Potong
 *   fin_ar_ledger, fin_ar_item                     Buku Piutang and its AR items
 *   fin_cash_bank_tx(_line, _line_wht)             Penerimaan / Pengeluaran Kas & Bank
 *   fin_ar_invoice(_line, _advance_deduction)         Invoice Penjualan
 *   log_delivery_note(_line, _lot)                 Delivery Notes
 *   log_stock_ledger, log_stock_balance,          the stock books and their lots (P120);
 *   log_stock_valuation_ledger / _balance,         stock comes back with
 *   log_stock_tracking                             `db:stock-inject`
 *   acc_journal_line, acc_journal                  the books' journals
 *   cash_bank_period                               the month chain beside it
 *   cash_bank_ledger                               the Cash Bank Book
 *   fin_ar_advance                                    Uang Muka Penjualan bills
 *   sal_return_decision_line, sal_return_decision  Keputusan Retur
 *   pur_return_decision_line, pur_return_decision  Keputusan Retur Pembelian
 *   sal_return_line, sal_return                    Sales Returns
 *   sal_delivery_order_line, sal_delivery_order    Delivery Orders
 *   sal_order_line, sal_order                      Sales Orders
 *   sal_customer_order_line, sal_customer_order    PO Customer
 *   audit_log rows belonging to those documents
 *
 * WHAT IT KEEPS
 *   every sys_* table and every ref_* master (currency, satuan, termin, gudang,
 *   Jenis PPh), m_partner with its addresses and contacts, m_item, m_cash_bank,
 *   the whole chart of accounts, acc_fiscal_year / acc_fiscal_period, the
 *   settings (System Default, Account Mapping), and the master records' own
 *   audit history.
 *
 * WHY THE RECEIPTS GO FIRST
 *   A receipt names the journal it posted and, by the weak pair, the advance
 *   bills it settled; its lines and their PPh rows cascade with it.
 *
 * WHY THE SALES DOCUMENTS GO IN THIS ORDER
 *   The foreign keys decide it: an advance bill and a Sales Order name their
 *   PO Customer, a Sales Order line names a PO Customer line, and an
 *   order line names its order — so advances and Sales Orders go first, then
 *   the PO Customer' lines, then the PO Customer.
 *   With them gone, the customer addresses the orders named are free to be
 *   removed again (P53).
 *
 * WHY cash_bank_balance IS RESET RATHER THAN DELETED
 *   A Cash & Bank resource has a book from the moment it is registered, even at
 *   zero — `openCashBankBook` writes the balance row unconditionally and the
 *   rest of the application reads it without checking. Deleting those rows
 *   would leave a master record the reports cannot answer for, so every row is
 *   set back to zero instead, and any resource somehow missing one is given it.
 *
 * WHAT YOU DO NOT GET BACK
 *   Opening balances go with the book. Saldo Awal is a create-only field, so a
 *   resource cleared here cannot be given its opening figure again through the
 *   GUI — it would have to be deactivated and re-registered. That was chosen
 *   deliberately over keeping the Opening entries; it is stated here because it
 *   is the one consequence that is not reversible from inside the application.
 *
 * Document numbering restarts on its own: `nextDocumentNumber` reads the
 * highest row still in the table, so the series starts again at 0001. The
 * primary-key sequences are left alone — nothing in the application reads an
 * id as a number, and resetting them by hand buys only tidier integers.
 *
 * Everything happens in one transaction: either the database is clear or it is
 * exactly as it was.
 *
 * Run with:  npm run db:truncate-transactions -- --confirm
 * Without --confirm it only reports what it would delete, and deletes nothing.
 */
import "dotenv/config";
import { prisma } from "@/lib/prisma";

/** Audit rows follow the documents they describe; master history stays. */
const DOCUMENT_ENTITY_KEYS = [
  "acc_journal",
  "sal_customer_order",
  "sal_order",
  "sal_delivery_order",
  "sal_return",
  "sal_return_decision",
  "pur_return_decision",
  "log_delivery_note",
  "fin_ar_invoice",
  "fin_ar_credit_note",
  "fin_ar_credit_application",
  "fin_ar_advance",
  "fin_cash_bank_tx",
  "tax_faktur",
  "tax_withholding_slip",
];

async function main() {
  const confirmed = process.argv.includes("--confirm");

  const counts = {
    tax_faktur_ref: await prisma.taxFakturRef.count(),
    tax_faktur_line: await prisma.taxFakturLine.count(),
    tax_faktur: await prisma.taxFaktur.count(),
    tax_withholding_slip: await prisma.taxWithholdingSlip.count(),
    fin_ar_ledger: await prisma.finArLedger.count(),
    fin_ar_item: await prisma.finArItem.count(),
    fin_cash_bank_tx_line_wht: await prisma.finCashBankTxLineWht.count(),
    fin_cash_bank_tx_line: await prisma.finCashBankTxLine.count(),
    fin_cash_bank_tx: await prisma.finCashBankTx.count(),
    fin_ar_invoice_advance_deduction: await prisma.finArInvoiceAdvanceDeduction.count(),
    fin_ar_credit_application_line: await prisma.finArCreditApplicationLine.count(),
    fin_ar_credit_application: await prisma.finArCreditApplication.count(),
    fin_ar_credit_note_line: await prisma.finArCreditNoteLine.count(),
    fin_ar_credit_note: await prisma.finArCreditNote.count(),
    fin_ar_invoice_line: await prisma.finArInvoiceLine.count(),
    fin_ar_invoice: await prisma.finArInvoice.count(),
    log_delivery_note_tracking: await prisma.logDeliveryNoteTracking.count(),
    log_delivery_note_line: await prisma.logDeliveryNoteLine.count(),
    log_delivery_note: await prisma.logDeliveryNote.count(),
    log_stock_ledger: await prisma.logStockLedger.count(),
    log_stock_balance: await prisma.logStockBalance.count(),
    log_stock_valuation_ledger: await prisma.logStockValuationLedger.count(),
    log_stock_valuation_balance: await prisma.logStockValuationBalance.count(),
    log_stock_tracking: await prisma.logStockTracking.count(),
    acc_journal_line: await prisma.accJournalLine.count(),
    acc_journal: await prisma.accJournal.count(),
    cash_bank_ledger: await prisma.cashBankLedger.count(),
    cash_bank_period: await prisma.cashBankPeriod.count(),
    fin_ar_advance: await prisma.finArAdvance.count(),
    sal_return_decision_line: await prisma.salReturnDecisionLine.count(),
    sal_return_decision: await prisma.salReturnDecision.count(),
    pur_return_decision_line: await prisma.purReturnDecisionLine.count(),
    pur_return_decision: await prisma.purReturnDecision.count(),
    sal_return_line: await prisma.salReturnLine.count(),
    sal_return: await prisma.salReturn.count(),
    sal_delivery_order_line: await prisma.salDeliveryOrderLine.count(),
    sal_delivery_order: await prisma.salDeliveryOrder.count(),
    sal_order_line: await prisma.salOrderLine.count(),
    sal_order: await prisma.salOrder.count(),
    sal_customer_order_line: await prisma.salCustomerOrderLine.count(),
    sal_customer_order: await prisma.salCustomerOrder.count(),
    audit_log: await prisma.auditLog.count({
      where: { entity_key: { in: DOCUMENT_ENTITY_KEYS } },
    }),
  };

  const resources = await prisma.mCashBank.count();
  const total = Object.values(counts).reduce((t, n) => t + n, 0);

  console.log("\nData transaksi yang akan dihapus:\n");
  for (const [table, n] of Object.entries(counts)) {
    console.log(`  ${table.padEnd(32)} ${String(n).padStart(7)}`);
  }
  console.log(`\n  ${"cash_bank_balance".padEnd(32)} ${String(resources).padStart(7)}  (direset ke nol, tidak dihapus)`);

  if (!total) {
    console.log("\nTidak ada data transaksi. Tidak ada yang dihapus.");
    return;
  }

  if (!confirmed) {
    console.log(
      `\n${total} baris akan dihapus, dan saldo ${resources} Cash & Bank direset ke nol.` +
        "\nMaster data (Partner, Item, Cash & Bank, Bagan Akun, Tahun Buku, pengaturan) tidak tersentuh." +
        "\nSaldo awal Cash & Bank ikut terhapus dan tidak dapat diisi ulang dari GUI." +
        "\n\nJalankan ulang dengan --confirm untuk benar-benar menghapus:" +
        "\n  npm run db:truncate-transactions -- --confirm\n"
    );
    return;
  }

  await prisma.$transaction(async (tx) => {
    // The tax documents first: they only describe the postings below.
    await tx.taxFakturRef.deleteMany();
    await tx.taxFakturLine.deleteMany();
    await tx.taxFaktur.deleteMany();
    await tx.taxWithholdingSlip.deleteMany();

    // Buku Piutang and its AR items next: they record what the receipts and
    // invoices below created.
    await tx.finArLedger.deleteMany();
    await tx.finArItem.deleteMany();

    // Receipts next: each names the journal it posted. Their lines and PPh
    // rows cascade.
    await tx.finCashBankTx.deleteMany();

    // Invoices and Delivery Notes name their journals, so they go before them;
    // the stock books go with the notes and injections that wrote them.
    await tx.finArInvoiceAdvanceDeduction.deleteMany();
    await tx.finArCreditApplicationLine.deleteMany();
    await tx.finArCreditApplication.deleteMany();
    await tx.finArCreditNoteLine.deleteMany();
    await tx.finArCreditNote.deleteMany();
    await tx.finArInvoiceLine.deleteMany();
    await tx.finArInvoice.deleteMany();
    await tx.logDeliveryNoteTracking.deleteMany();
    await tx.logDeliveryNoteLine.deleteMany();
    await tx.logDeliveryNote.deleteMany();
    await tx.logStockLedger.deleteMany();
    await tx.logStockBalance.deleteMany();
    await tx.logStockValuationLedger.deleteMany();
    await tx.logStockValuationBalance.deleteMany();
    await tx.logStockTracking.deleteMany();

    // Order follows the foreign keys: lines before their documents.
    await tx.accJournalLine.deleteMany();
    await tx.accJournal.deleteMany();

    await tx.cashBankLedger.deleteMany();
    await tx.cashBankPeriod.deleteMany();

    // Sales documents, children before what they name: an advance bill and a
    // Sales Order name their PO Customer, a line its order.
    await tx.finArAdvance.deleteMany();
    await tx.salReturnDecisionLine.deleteMany();
    await tx.salReturnDecision.deleteMany();
    await tx.purReturnDecisionLine.deleteMany();
    await tx.purReturnDecision.deleteMany();
    await tx.salReturnLine.deleteMany();
    await tx.salReturn.deleteMany();
    await tx.salDeliveryOrderLine.deleteMany();
    await tx.salDeliveryOrder.deleteMany();
    await tx.salOrderLine.deleteMany();
    await tx.salOrder.deleteMany();
    await tx.salCustomerOrderLine.deleteMany();
    await tx.salCustomerOrder.deleteMany();

    // Reset rather than delete — see the note at the top of this file.
    await tx.cashBankBalance.updateMany({
      data: {
        balance: 0,
        base_balance: 0,
        entry_count: 0,
        last_entry_date: null,
      },
    });

    // A resource registered before this script existed always has one; this is
    // for the case where something went wrong earlier and left one without.
    const withBooks = new Set(
      (await tx.cashBankBalance.findMany({ select: { cash_bank_id: true } })).map(
        (b) => b.cash_bank_id
      )
    );
    const missing = (await tx.mCashBank.findMany({ select: { id: true } }))
      .map((r) => r.id)
      .filter((id) => !withBooks.has(id));
    if (missing.length) {
      await tx.cashBankBalance.createMany({
        data: missing.map((cash_bank_id) => ({ cash_bank_id })),
      });
    }

    await tx.auditLog.deleteMany({
      where: { entity_key: { in: DOCUMENT_ENTITY_KEYS } },
    });
  });

  console.log(
    `\n${total} baris dihapus. Saldo ${resources} Cash & Bank direset ke nol.` +
      "\nMaster data dan data sistem tidak tersentuh. Penomoran dokumen dimulai " +
      "kembali dari 0001.\n"
  );
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
