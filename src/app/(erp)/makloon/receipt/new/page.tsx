import { MakloonReceiptForm } from "@/components/makloon/makloon-receipt-form";
import { requirePermission } from "@/lib/erp/auth";
import { makloonReceiptOptions } from "@/lib/erp/makloon-receipt";
import { MAKLOON_DOC, makloonDocAbilities } from "@/lib/erp/makloon-doc-workflow";
import { warehouseIdsOf } from "@/lib/erp/warehouse-access";

export const dynamic = "force-dynamic";

export default async function Page() {
  const actor = await requirePermission(MAKLOON_DOC["receipt"].permissions.create, "/makloon/receipt/new");
  return <MakloonReceiptForm mode="new" doc={null} options={await makloonReceiptOptions(await warehouseIdsOf(actor))} can={makloonDocAbilities("receipt", actor.permissions)} />;
}
