import { ChargeList } from "@/components/finance/charge-list";
import { requirePermission } from "@/lib/erp/auth";
import { listApCharges } from "@/lib/erp/ap-charge";
import { chargeAbilities } from "@/lib/erp/charge-shape";

export const dynamic = "force-dynamic";

/** The Tagihan Lain-lain Pembelian register (Tagihan-Lain-lain-Plan.md). */
export default async function Page() {
  const actor = await requirePermission("PURCHASE_CHARGE_VIEW", "/finance/invoice/purchase-charge");
  return <ChargeList side="purchase" rows={await listApCharges()} can={chargeAbilities("purchase", actor.permissions)} />;
}
