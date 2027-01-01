/**
 * Empties the production documents and books, leaving every master and every
 * other document standing (P262, `production_app_plan.md` stage 5.1: the
 * production data of development is reset rather than converted to the new
 * shapes). A hand-run script, like `truncate-transactions`.
 *
 *   npm run db:reset-production              counts only
 *   npm run db:reset-production -- --apply   deletes, in one transaction
 *
 * WHAT IT DELETES
 *   prd_qc_check(_line), prd_assign(_line), prd_grading(_input, _output), prd_aux_use
 *   prd_tracking_link, connect_prd_posting(_move, _cost), prd_ledger, prd_balance,
 *   prd_job, prd_partai,                            the production books
 *   prd_tracking (Produksi's own rows)            and its No. Stok register (P341, P346)
 *   connect_ copies of the shipments and connect_prd_usage (P345, P350)
 *   Delivery Notes of goods production made, with what they delivered on the orders (P374)
 *   log_stock_issue, log_stock_receipt (_line, _tracking), prd_receipt, prd_issue (_line)
 *   the stock and valuation ledger rows, journals and audit rows those wrote,
 *   and the No. Stok production registered (outputs of a grading)
 *
 * WHAT IT REBUILDS
 *   log_stock_balance and log_stock_valuation_balance of the buckets and items
 *   it touched, from the rows that stay, and the running balances stored on
 *   those rows
 *
 * WHAT IT KEEPS
 *   Unit, Workstation, Line, Routing, Standard Cost, Karyawan, prd_user_unit,
 *   Tagihan Biaya and its payments, and everything outside production.
 */
import { prisma } from "../src/lib/prisma";

const apply = process.argv.includes("--apply");
const DOCS = ["log_stock_issue", "prd_grading", "prd_assign", "prd_qc_check", "prd_transfer", "prd_line_transfer", "prd_cleaning", "prd_job_order", "prd_mixing", "prd_packing", "log_stock_receipt", "prd_receipt", "prd_issue"];

async function main() {
  const types = await prisma.sysDocType.findMany({ where: { doc_table: { in: DOCS } }, select: { id: true } });
  const typeIds = types.map((t) => t.id);
  const bySource = { source_doc_type_id: { in: typeIds } };

  const counts = {
    "Stock Issue": await prisma.logStockIssue.count(),
    "Stock Receipt": await prisma.logStockReceipt.count(),
    "Production Receipt": await prisma.prdReceipt.count(),
    "Production Issue": await prisma.prdIssue.count(),
    "No. Grading": await prisma.prdGrading.count(),
    "Assign": await prisma.prdAssign.count(),
    "QC Check": await prisma.prdQcCheck.count(),
    "Push dan BSTB": await prisma.prdTransfer.count(),
    "Transfer Line": await prisma.prdLineTransfer.count(),
    "Planning Penyebaran": await prisma.prdSpreadPlan.count(),
    "Pengerjaan": await prisma.prdCleaning.count(),
    "Job Order": await prisma.prdJobOrder.count(),
    "Mixing": await prisma.prdMixing.count(),
    "Packing": await prisma.prdPacking.count(),
    "prd_ledger": await prisma.prdLedger.count(),
    "prd_balance": await prisma.prdBalance.count(),
    "Partai": await prisma.prdPartai.count(),
    "Job": await prisma.prdJob.count(),
    "stock ledger rows": await prisma.logStockLedger.count({ where: bySource }),
    "valuation ledger rows": await prisma.logStockValuationLedger.count({ where: bySource }),
    "journals": await prisma.accJournal.count({ where: bySource }),
    "No. Stok made in production": await prisma.logStockTracking.count({ where: bySource }),
    "prd_tracking": await prisma.prdTracking.count(),
  };
  console.table(counts);
  if (!apply) {
    console.log("Counts only. Run with --apply to delete.");
    return;
  }

  await prisma.$transaction(
    async (tx) => {
      // Goods production made and a warehouse then sent to a customer: their Delivery Note goes too,
      // or the stock would read below nothing (P374 step 0, the user's choice 08/12/2026).
      const dnType = await tx.sysDocType.findFirstOrThrow({ where: { doc_table: "log_delivery_note" }, select: { id: true } });
      const fromProduction = (await tx.logStockLedger.findMany({ where: { ...bySource, qty_change: { gt: 0 } }, select: { tracking_id: true }, distinct: ["tracking_id"] })).map((r) => r.tracking_id);
      const notes = await tx.logDeliveryNote.findMany({ where: { lines: { some: { trackings: { some: { tracking_id: { in: fromProduction } } } } } }, include: { lines: true } });
      const noteLineIds = notes.flatMap((n) => n.lines.map((l) => l.id));
      if (noteLineIds.length && ((await tx.finArInvoiceLine.count({ where: { delivery_note_line_id: { in: noteLineIds } } })) || (await tx.salReturnLine.count({ where: { delivery_note_line_id: { in: noteLineIds } } })))) {
        throw new Error(`${notes.map((n) => n.dn_no).join(", ")} sudah ditagih atau diretur: hapus dokumen itu dulu.`);
      }
      const byNote = { source_doc_type_id: dnType.id, source_doc_id: { in: notes.map((n) => n.id) } };
      const bucketsOf = (where: object) => tx.logStockLedger.findMany({ where, select: { warehouse_id: true, location_id: true, tracking_id: true, stock_status_id: true }, distinct: ["warehouse_id", "location_id", "tracking_id", "stock_status_id"] });
      const buckets = [...(await bucketsOf(bySource)), ...(await bucketsOf(byNote))];
      const items = [...new Set((await tx.logStockValuationLedger.findMany({ where: { OR: [bySource, byNote] }, select: { item_id: true }, distinct: ["item_id"] })).map((r) => r.item_id))];
      const journals = (await tx.accJournal.findMany({ where: { OR: [bySource, byNote] }, select: { id: true } })).map((j) => j.id);
      for (const n of notes) {
        console.log(`Delivery Note ${n.dn_no} dihapus, terkirim di ${n.source_no} dikembalikan.`);
        // What the note recorded as delivered, taken back down the order chain (Delivery Order → Sales Order → PO Customer).
        for (const l of n.lines) {
          const doLine = await tx.salDeliveryOrderLine.update({ where: { id: l.source_doc_line_id }, data: { delivered_qty: { decrement: l.qty } }, select: { sales_order_line_id: true } });
          const soLine = await tx.salOrderLine.update({ where: { id: doLine.sales_order_line_id }, data: { delivered_qty: { decrement: l.qty } }, select: { customer_order_line_id: true } });
          await tx.salCustomerOrderLine.update({ where: { id: soLine.customer_order_line_id }, data: { delivered_qty: { decrement: l.qty } } });
        }
        // An order that closed itself on this delivery opens again; one closed by hand keeps its reason.
        await tx.salDeliveryOrder.updateMany({ where: { id: n.source_doc_id, status: "Closed", status_reason: null }, data: { status: "Issued" } });
        const so = await tx.salOrderLine.findMany({ where: { delivery_order_lines: { some: { id: { in: n.lines.map((l) => l.source_doc_line_id) } } } }, select: { order_id: true, customer_order_line: { select: { order_id: true } } } });
        await tx.salOrder.updateMany({ where: { id: { in: so.map((s) => s.order_id) }, status: "Closed", status_reason: null }, data: { status: "Open" } });
        await tx.salCustomerOrder.updateMany({ where: { id: { in: so.map((s) => s.customer_order_line.order_id) }, status: "Closed", status_reason: null }, data: { status: "Open" } });
      }
      await tx.logStockLedger.deleteMany({ where: byNote });
      await tx.logStockValuationLedger.deleteMany({ where: byNote });
      await tx.logDeliveryNoteTracking.deleteMany({ where: { delivery_note_line_id: { in: noteLineIds } } });
      await tx.logDeliveryNoteLine.deleteMany({ where: { id: { in: noteLineIds } } });
      await tx.logDeliveryNote.deleteMany({ where: { id: { in: notes.map((n) => n.id) } } });
      await tx.auditLog.deleteMany({ where: { entity_key: "log_delivery_note", row_id: { in: notes.map((n) => n.id) } } });
      const docIds = {
        issue: (await tx.logStockIssue.findMany({ select: { id: true } })).map((r) => r.id),
        grading: (await tx.prdGrading.findMany({ select: { id: true } })).map((r) => r.id),
        assign: (await tx.prdAssign.findMany({ select: { id: true } })).map((r) => r.id),
        qc: (await tx.prdQcCheck.findMany({ select: { id: true } })).map((r) => r.id),
        transfer: (await tx.prdTransfer.findMany({ select: { id: true } })).map((r) => r.id),
        lineTransfer: (await tx.prdLineTransfer.findMany({ select: { id: true } })).map((r) => r.id),
        work: (await tx.prdCleaning.findMany({ select: { id: true } })).map((r) => r.id),
        jobOrder: (await tx.prdJobOrder.findMany({ select: { id: true } })).map((r) => r.id),
        mixing: (await tx.prdMixing.findMany({ select: { id: true } })).map((r) => r.id),
        packing: (await tx.prdPacking.findMany({ select: { id: true } })).map((r) => r.id),
      };

      // Documents first, then the books they wrote, then what names a No. Stok.
      await tx.prdAuxUse.deleteMany({ where: { OR: [{ mixing_id: { not: null } }, { packing_id: { not: null } }] } });
      await tx.prdPacking.deleteMany({});
      await tx.prdMixing.deleteMany({});
      await tx.prdJobOrderInput.deleteMany({});
      await tx.prdJobOrderLine.deleteMany({});
      await tx.prdJobOrder.deleteMany({});
      await tx.prdCleaningLine.deleteMany({});
      await tx.prdCleaning.deleteMany({});
      await tx.prdTransferLine.deleteMany({});
      await tx.prdTransfer.deleteMany({});
      await tx.prdLineTransfer.deleteMany({});
      await tx.prdSpreadPlan.deleteMany({});
      await tx.prdQcCheckLine.deleteMany({});
      await tx.prdQcCheck.deleteMany({});
      await tx.prdAuxUse.deleteMany({});
      await tx.prdAssignLine.deleteMany({});
      await tx.prdAssign.deleteMany({});
      await tx.prdGradingEmployee.deleteMany({});
      await tx.prdGradingOutput.deleteMany({});
      await tx.prdGrading.deleteMany({});
      await tx.prdTrackingLink.deleteMany({});
      await tx.connectPrdPostingMove.deleteMany({});
      await tx.connectPrdPostingCost.deleteMany({});
      await tx.connectPrdPosting.deleteMany({});
      await tx.prdLedger.deleteMany({});
      await tx.prdBalance.deleteMany({});
      await tx.prdJob.deleteMany({});
      // Produksi's own No. Stok only: its copies of the ERP's stay, as the ERP keeps them (P346).
      await tx.prdTracking.deleteMany({ where: { id: { gte: 1_000_000_000 } } });
      await tx.prdPartai.deleteMany({});
      await tx.prdReceiptLine.deleteMany({});
      await tx.prdReceipt.deleteMany({});
      await tx.prdIssueLine.deleteMany({});
      await tx.prdIssue.deleteMany({});
      await tx.logStockReceiptTracking.deleteMany({});
      await tx.logStockReceiptLine.deleteMany({});
      await tx.logStockReceipt.deleteMany({});
      await tx.logStockIssueTracking.deleteMany({});
      await tx.logStockIssueLine.deleteMany({});
      await tx.logStockIssue.deleteMany({});
      // What crossed between the two applications, and what Produksi has used (P345, P350).
      await tx.connectPrdReceipt.deleteMany({});
      await tx.connectLogStockReceipt.deleteMany({});
      await tx.connectPrdIssueLine.deleteMany({});
      await tx.connectPrdIssue.deleteMany({});
      await tx.connectLogStockIssueLine.deleteMany({});
      await tx.connectLogStockIssue.deleteMany({});
      await tx.connectPrdUsage.deleteMany({});
      await tx.logStockLedger.deleteMany({ where: bySource });
      await tx.logStockValuationLedger.deleteMany({ where: bySource });
      await tx.accJournalLine.deleteMany({ where: { journal_id: { in: journals } } });
      await tx.accJournal.deleteMany({ where: { id: { in: journals } } });
      // Made in production and since received into a warehouse: its empty bucket goes with it.
      const made = (await tx.logStockTracking.findMany({ where: bySource, select: { id: true } })).map((t) => t.id);
      await tx.logStockBalance.deleteMany({ where: { tracking_id: { in: made } } });
      await tx.logStockTracking.deleteMany({ where: bySource });
      // The ERP's copies of Produksi's No. Stok (P346) that no stock row names any more.
      const copies = (await tx.logStockTracking.findMany({ where: { id: { gte: 1_000_000_000 }, ledger: { none: {} } }, select: { id: true } })).map((t) => t.id);
      await tx.logStockBalance.deleteMany({ where: { tracking_id: { in: copies } } });
      await tx.logStockTracking.deleteMany({ where: { id: { in: copies } } });
      await tx.auditLog.deleteMany({
        where: {
          OR: [
            { entity_key: "log_stock_issue", row_id: { in: docIds.issue } },
            { entity_key: "prd_grading", row_id: { in: docIds.grading } },
            { entity_key: "prd_assign", row_id: { in: docIds.assign } },
            { entity_key: "prd_qc_check", row_id: { in: docIds.qc } },
            { entity_key: "prd_transfer", row_id: { in: docIds.transfer } },
            { entity_key: "prd_line_transfer", row_id: { in: docIds.lineTransfer } },
            { entity_key: "prd_cleaning", row_id: { in: docIds.work } },
            { entity_key: "prd_job_order", row_id: { in: docIds.jobOrder } },
            { entity_key: "prd_mixing", row_id: { in: docIds.mixing } },
            { entity_key: "prd_packing", row_id: { in: docIds.packing } },
            { entity_key: { in: ["log_stock_receipt", "prd_receipt", "prd_issue", "prd_spread_plan"] } },
          ],
        },
      });

      // Every bucket one of them moved: its balance is what its remaining rows add up to.
      for (const b of buckets) {
        const rows = await tx.logStockLedger.findMany({ where: b, orderBy: { id: "asc" }, select: { id: true, qty_change: true } });
        let q = 0;
        for (const r of rows) {
          q += Number(r.qty_change);
          await tx.logStockLedger.update({ where: { id: r.id }, data: { qty_balance: q } });
        }
        await tx.logStockBalance.updateMany({ where: b, data: { qty_balance: q } });
      }
      // Every pool it moved, the same way, with its value.
      for (const item_id of items) {
        const rows = await tx.logStockValuationLedger.findMany({ where: { item_id }, orderBy: { id: "asc" }, select: { id: true, qty_change: true, value_change: true } });
        let q = 0;
        let v = 0;
        for (const r of rows) {
          q += Number(r.qty_change);
          v += Number(r.value_change);
          await tx.logStockValuationLedger.update({ where: { id: r.id }, data: { qty_balance: q, value_balance: v } });
        }
        await tx.logStockValuationBalance.updateMany({ where: { item_id }, data: { qty_balance: q, value_balance: v } });
      }
    },
    { timeout: Number(process.env.PRISMA_TX_TIMEOUT_MS ?? 120_000) }
  );
  console.log("Production data reset. Run db:reconcile next.");
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
