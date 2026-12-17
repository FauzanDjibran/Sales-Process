import { MakloonReceiptList } from "@/components/makloon/makloon-lists";
import { requirePermission } from "@/lib/erp/auth";
import { listMakloonReceipts } from "@/lib/erp/makloon-receipt";
import { MAKLOON_DOC, makloonDocAbilities } from "@/lib/erp/makloon-doc-workflow";
import { warehouseIdsOf } from "@/lib/erp/warehouse-access";

export const dynamic = "force-dynamic";

export default async function Page() {
  const actor = await requirePermission(MAKLOON_DOC["receipt"].permissions.view, "/makloon/receipt");
  return <MakloonReceiptList rows={await listMakloonReceipts(await warehouseIdsOf(actor))} can={makloonDocAbilities("receipt", actor.permissions)} />;
}
