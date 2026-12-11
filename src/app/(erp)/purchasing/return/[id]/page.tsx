import { notFound } from "next/navigation";
import { PurchaseReturnForm } from "@/components/purchasing/purchase-return-form";
import { RecordHistoryCard } from "@/components/ui/record-history-card";
import { requirePermission } from "@/lib/erp/auth";
import { receiptNoteBilling } from "@/lib/erp/ap-invoice";
import { getPurchaseReturn, purchaseReturnOptions } from "@/lib/erp/purchase-return";
import { purchaseReturnAbilities } from "@/lib/erp/purchase-return-workflow";

export const dynamic = "force-dynamic";

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const actor = await requirePermission("PURCHASE_RETURN_VIEW", "/purchasing/return");
  const ret = await getPurchaseReturn(Number(id));
  if (!ret) notFound();
  const options = await purchaseReturnOptions(Number(ret.header.purchase_order_id), ret.id);
  const billing = await receiptNoteBilling(ret.lines.map((l) => Number(l.receipt_note_line_id)));
  return (
    <>
      <PurchaseReturnForm mode="view" ret={ret} options={options} billing={billing} can={purchaseReturnAbilities(actor.permissions)} />
      <RecordHistoryCard entityKey="pur_return" rowId={ret.id} />
    </>
  );
}
