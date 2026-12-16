import { ChargeForm } from "@/components/finance/charge-form";
import { requirePermission } from "@/lib/erp/auth";
import { arChargeOptions } from "@/lib/erp/ar-charge";
import { chargeAbilities } from "@/lib/erp/charge-shape";

export const dynamic = "force-dynamic";

export default async function Page() {
  const actor = await requirePermission("SALES_CHARGE_CREATE", "/finance/invoice/sales-charge/new");
  return <ChargeForm side="sales" mode="new" charge={null} options={await arChargeOptions()} can={chargeAbilities("sales", actor.permissions)} />;
}
