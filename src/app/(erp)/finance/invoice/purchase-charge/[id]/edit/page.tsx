import { notFound, redirect } from "next/navigation";
import { ChargeForm } from "@/components/finance/charge-form";
import { RecordHistoryCard } from "@/components/ui/record-history-card";
import { requirePermission } from "@/lib/erp/auth";
import { getApCharge, apChargeOptions } from "@/lib/erp/ap-charge";
import { invoiceIsEditable } from "@/lib/erp/ar-invoice-workflow";
import { chargeAbilities } from "@/lib/erp/charge-shape";

export const dynamic = "force-dynamic";

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const actor = await requirePermission("PURCHASE_CHARGE_EDIT", `/finance/invoice/purchase-charge/${id}/edit`);
  const charge = await getApCharge(Number(id));
  if (!charge) notFound();
  if (!invoiceIsEditable(charge.status)) redirect(`/finance/invoice/purchase-charge/${charge.id}`);
  return (
    <>
      <ChargeForm side="purchase" mode="edit" charge={charge} options={await apChargeOptions()} can={chargeAbilities("purchase", actor.permissions)} />
      <RecordHistoryCard entityKey="fin_ap_charge" rowId={charge.id} />
    </>
  );
}
