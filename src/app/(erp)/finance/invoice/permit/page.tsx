import { PermitInvoiceList } from "@/components/finance/permit-invoice-list";
import { QueueTiles } from "@/components/ui/queue-tile";
import { requirePermission } from "@/lib/erp/auth";
import { listPermitInvoices, unbilledRealizations } from "@/lib/erp/permit-invoice";
import { permitInvoiceAbilities } from "@/lib/erp/ar-invoice-workflow";
import { permitBillingTile } from "@/lib/erp/sales-overview";

export const dynamic = "force-dynamic";

/** The Invoice Perizinan register (P137), opening on what waits to be billed (P397 step 5). */
export default async function Page() {
  const actor = await requirePermission("PERMIT_INVOICE_VIEW", "/finance/invoice/permit");
  const [rows, toBill] = await Promise.all([listPermitInvoices(), unbilledRealizations()]);
  return <PermitInvoiceList rows={rows} can={permitInvoiceAbilities(actor.permissions)} banner={<QueueTiles tiles={[permitBillingTile(toBill, "Realisasi Belum Ditagih")]} />} />;
}
