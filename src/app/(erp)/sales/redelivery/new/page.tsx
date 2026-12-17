import { RedeliveryForm } from "@/components/sales/redelivery-form";
import { requirePermission } from "@/lib/erp/auth";
import { redeliveryOptions } from "@/lib/erp/sales-redelivery";
import { redeliveryAbilities } from "@/lib/erp/sales-redelivery-workflow";

export const dynamic = "force-dynamic";

export default async function Page() {
  const actor = await requirePermission("SALES_REDELIVERY_CREATE", "/sales/redelivery/new");
  return <RedeliveryForm mode="new" doc={null} options={await redeliveryOptions()} can={redeliveryAbilities(actor.permissions)} />;
}
