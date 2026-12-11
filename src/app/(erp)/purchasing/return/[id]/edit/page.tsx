import { notFound, redirect } from "next/navigation";
import { PurchaseReturnForm } from "@/components/purchasing/purchase-return-form";
import { RecordHistoryCard } from "@/components/ui/record-history-card";
import { requirePermission } from "@/lib/erp/auth";
import { receiptNoteBilling } from "@/lib/erp/ap-invoice";
import { getPurchaseReturn, purchaseReturnOptions } from "@/lib/erp/purchase-return";
import { purchaseReturnAbilities, purchaseReturnIsEditable } from "@/lib/erp/purchase-return-workflow";

export const dynamic = "force-dynamic";

/** Only a Draft is edited; anything else goes back to its detail. */
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const actor = await requirePermission("PURCHASE_RETURN_EDIT", `/purchasing/return/${id}/edit`);
  const ret = await getPurchaseReturn(Number(id));
  if (!ret) notFound();
  if (!purchaseReturnIsEditable(ret.status)) redirect(`/purchasing/return/${ret.id}`);
  const options = await purchaseReturnOptions(Number(ret.header.purchase_order_id), ret.id);
  const billing = await receiptNoteBilling(options.source?.lines.map((l) => l.id) ?? []);
  return (
    <>
      <PurchaseReturnForm mode="edit" ret={ret} options={options} billing={billing} can={purchaseReturnAbilities(actor.permissions)} />
      <RecordHistoryCard entityKey="pur_return" rowId={ret.id} />
    </>
  );
}
