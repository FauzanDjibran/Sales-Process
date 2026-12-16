import { InvoiceList } from "@/components/finance/invoice-list";
import { QueueTiles } from "@/components/ui/queue-tile";
import { listInvoices } from "@/lib/erp/ar-invoice";
import { invoiceAbilities } from "@/lib/erp/ar-invoice-workflow";
import { requirePermission } from "@/lib/erp/auth";
import { noteLinesToBill, salesBillingTile } from "@/lib/erp/sales-overview";

export const dynamic = "force-dynamic";

/** The Invoice Penjualan register (§9), with the delivered goods still to bill. */
export default async function Page() {
  const actor = await requirePermission("SALES_INVOICE_VIEW", "/finance/invoice/sales");
  const [rows, toBill] = await Promise.all([listInvoices(), noteLinesToBill()]);
  return <InvoiceList rows={rows} can={invoiceAbilities(actor.permissions)} banner={<QueueTiles tiles={[salesBillingTile(toBill, "Delivery Note Belum Ditagih")]} />} />;
}
