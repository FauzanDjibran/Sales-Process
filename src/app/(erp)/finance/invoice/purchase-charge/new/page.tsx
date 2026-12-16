import { ChargeForm } from "@/components/finance/charge-form";
import { requirePermission } from "@/lib/erp/auth";
import { apChargeOptions } from "@/lib/erp/ap-charge";
import { chargeAbilities } from "@/lib/erp/charge-shape";

export const dynamic = "force-dynamic";

export default async function Page() {
  const actor = await requirePermission("PURCHASE_CHARGE_CREATE", "/finance/invoice/purchase-charge/new");
  return <ChargeForm side="purchase" mode="new" charge={null} options={await apChargeOptions()} can={chargeAbilities("purchase", actor.permissions)} />;
}
