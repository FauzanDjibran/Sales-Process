import { PurchaseInvoiceList } from "@/components/finance/purchase-invoice-list";
import { QueueTiles } from "@/components/ui/queue-tile";
import { listPurchaseInvoices } from "@/lib/erp/ap-invoice";
import { purchaseInvoiceAbilities } from "@/lib/erp/ap-invoice-workflow";
import { requirePermission } from "@/lib/erp/auth";
import { purchaseBillingTile, receiptLinesToBill } from "@/lib/erp/purchasing-overview";

export const dynamic = "force-dynamic";

/** The Invoice Pembelian register (P128), with the received goods still to bill. */
export default async function Page() {
  const actor = await requirePermission("PURCHASE_INVOICE_VIEW", "/finance/invoice/purchase");
  const [rows, toBill] = await Promise.all([listPurchaseInvoices(), receiptLinesToBill()]);
  return <PurchaseInvoiceList rows={rows} can={purchaseInvoiceAbilities(actor.permissions)} banner={<QueueTiles tiles={[purchaseBillingTile(toBill)]} />} />;
}
