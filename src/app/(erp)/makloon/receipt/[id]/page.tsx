import { notFound } from "next/navigation";
import { MakloonReceiptForm } from "@/components/makloon/makloon-receipt-form";
import { RecordHistoryCard } from "@/components/ui/record-history-card";
import { requirePermission } from "@/lib/erp/auth";
import { getMakloonReceipt, makloonReceiptOptions } from "@/lib/erp/makloon-receipt";
import { MAKLOON_DOC, makloonDocAbilities } from "@/lib/erp/makloon-doc-workflow";
import { requireWarehouse, warehouseIdsOf } from "@/lib/erp/warehouse-access";

export const dynamic = "force-dynamic";

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const actor = await requirePermission(MAKLOON_DOC["receipt"].permissions.view, `/makloon/receipt/${id}`);
  const doc = await getMakloonReceipt(Number(id));
  if (!doc) notFound();
  await requireWarehouse(actor, doc.warehouse.id);
  return (
    <>
      <MakloonReceiptForm key={doc.status} mode="view" doc={doc} options={await makloonReceiptOptions(await warehouseIdsOf(actor), doc.warehouse.id)} can={makloonDocAbilities("receipt", actor.permissions)} />
      <RecordHistoryCard entityKey="mkl_receipt" rowId={doc.id} />
    </>
  );
}
