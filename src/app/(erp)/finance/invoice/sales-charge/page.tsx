import { ChargeList } from "@/components/finance/charge-list";
import { requirePermission } from "@/lib/erp/auth";
import { listArCharges } from "@/lib/erp/ar-charge";
import { chargeAbilities } from "@/lib/erp/charge-shape";

export const dynamic = "force-dynamic";

/** The Tagihan Lain-lain Penjualan register (Tagihan-Lain-lain-Plan.md). */
export default async function Page() {
  const actor = await requirePermission("SALES_CHARGE_VIEW", "/finance/invoice/sales-charge");
  return <ChargeList side="sales" rows={await listArCharges()} can={chargeAbilities("sales", actor.permissions)} />;
}
