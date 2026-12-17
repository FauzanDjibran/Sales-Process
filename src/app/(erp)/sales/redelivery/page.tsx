import { RedeliveryList } from "@/components/sales/redelivery-list";
import { requirePermission } from "@/lib/erp/auth";
import { listRedeliveries } from "@/lib/erp/sales-redelivery";
import { redeliveryAbilities } from "@/lib/erp/sales-redelivery-workflow";

export const dynamic = "force-dynamic";

/** The Pengajuan Pengiriman Kembali register (P402). */
export default async function Page() {
  const actor = await requirePermission("SALES_REDELIVERY_VIEW", "/sales/redelivery");
  return <RedeliveryList rows={await listRedeliveries()} can={redeliveryAbilities(actor.permissions)} />;
}
