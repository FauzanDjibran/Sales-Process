import { notFound, redirect } from "next/navigation";
import { ChargeForm } from "@/components/finance/charge-form";
import { RecordHistoryCard } from "@/components/ui/record-history-card";
import { requirePermission } from "@/lib/erp/auth";
import { getArCharge, arChargeOptions } from "@/lib/erp/ar-charge";
import { invoiceIsEditable } from "@/lib/erp/ar-invoice-workflow";
import { chargeAbilities } from "@/lib/erp/charge-shape";

export const dynamic = "force-dynamic";

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const actor = await requirePermission("SALES_CHARGE_EDIT", `/finance/invoice/sales-charge/${id}/edit`);
  const charge = await getArCharge(Number(id));
  if (!charge) notFound();
  if (!invoiceIsEditable(charge.status)) redirect(`/finance/invoice/sales-charge/${charge.id}`);
  return (
    <>
      <ChargeForm side="sales" mode="edit" charge={charge} options={await arChargeOptions()} can={chargeAbilities("sales", actor.permissions)} />
      <RecordHistoryCard entityKey="fin_ar_charge" rowId={charge.id} />
    </>
  );
}
