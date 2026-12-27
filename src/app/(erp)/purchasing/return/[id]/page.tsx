import { notFound } from "next/navigation";
import { PurchaseReturnForm } from "@/components/purchasing/purchase-return-form";
import { RecordHistoryCard } from "@/components/ui/record-history-card";
import { requirePermission } from "@/lib/erp/auth";
import { receiptNoteBilling } from "@/lib/erp/ap-invoice";
import { getPurchaseReturn, purchaseReturnOptions } from "@/lib/erp/purchase-return";
import { SalesReturnPositionCard } from "@/components/sales/sales-return-position";
import { purchaseReturnPosition } from "@/lib/erp/purchase-return-decision";
import { purchaseReturnAbilities } from "@/lib/erp/purchase-return-workflow";

export const dynamic = "force-dynamic";

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const actor = await requirePermission("PURCHASE_RETURN_VIEW", "/purchasing/return");
  const ret = await getPurchaseReturn(Number(id));
  if (!ret) notFound();
  const options = await purchaseReturnOptions(Number(ret.header.purchase_order_id), ret.id);
  const billing = await receiptNoteBilling(ret.lines.map((l) => Number(l.receipt_note_line_id)));
  const showPosition = (ret.status === "Open" || ret.status === "Closed") && actor.permissions.has("PURCHASE_RETURN_DECISION_VIEW");
  const position = showPosition ? await purchaseReturnPosition(ret.id) : null;
  return (
    <>
      <PurchaseReturnForm
        mode="view"
        ret={ret}
        options={options}
        billing={billing}
        can={purchaseReturnAbilities(actor.permissions)}
        extraTabs={position ? [{ key: "position", label: "Posisi Retur", icon: "clip", content: <SalesReturnPositionCard side="purchase" position={position} /> }] : []}
      />
      <RecordHistoryCard entityKey="pur_return" rowId={ret.id} />
    </>
  );
}
