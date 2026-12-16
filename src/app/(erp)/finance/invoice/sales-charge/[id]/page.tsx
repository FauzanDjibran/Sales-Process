import { notFound } from "next/navigation";
import { ChargeForm } from "@/components/finance/charge-form";
import { RecordHistoryCard } from "@/components/ui/record-history-card";
import { requirePermission } from "@/lib/erp/auth";
import { getArCharge, arChargeOptions } from "@/lib/erp/ar-charge";
import { chargeAbilities } from "@/lib/erp/charge-shape";
import { settlementsOfDocument } from "@/lib/erp/cash-bank-tx";

export const dynamic = "force-dynamic";

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const actor = await requirePermission("SALES_CHARGE_VIEW", "/finance/invoice/sales-charge");
  const charge = await getArCharge(Number(id));
  if (!charge) notFound();
  const [options, payments] = await Promise.all([arChargeOptions(), settlementsOfDocument("fin_ar_charge", charge.id)]);
  return (
    <>
      <ChargeForm
        side="sales"
        mode="view"
        charge={charge}
        options={options}
        can={chargeAbilities("sales", actor.permissions)}
        payments={payments.filter((p) => p.status === "Posted")}
      />
      <RecordHistoryCard entityKey="fin_ar_charge" rowId={charge.id} />
    </>
  );
}
