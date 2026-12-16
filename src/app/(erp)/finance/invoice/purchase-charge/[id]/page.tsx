import { notFound } from "next/navigation";
import { ChargeForm } from "@/components/finance/charge-form";
import { RecordHistoryCard } from "@/components/ui/record-history-card";
import { requirePermission } from "@/lib/erp/auth";
import { getApCharge, apChargeOptions } from "@/lib/erp/ap-charge";
import { chargeAbilities } from "@/lib/erp/charge-shape";
import { settlementsOfDocument } from "@/lib/erp/cash-bank-tx";

export const dynamic = "force-dynamic";

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const actor = await requirePermission("PURCHASE_CHARGE_VIEW", "/finance/invoice/purchase-charge");
  const charge = await getApCharge(Number(id));
  if (!charge) notFound();
  const [options, payments] = await Promise.all([apChargeOptions(), settlementsOfDocument("fin_ap_charge", charge.id)]);
  return (
    <>
      <ChargeForm
        side="purchase"
        mode="view"
        charge={charge}
        options={options}
        can={chargeAbilities("purchase", actor.permissions)}
        payments={payments.filter((p) => p.status === "Posted")}
      />
      <RecordHistoryCard entityKey="fin_ap_charge" rowId={charge.id} />
    </>
  );
}
