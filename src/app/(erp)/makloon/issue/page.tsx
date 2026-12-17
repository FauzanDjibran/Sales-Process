import { MakloonIssueList } from "@/components/makloon/makloon-lists";
import { requirePermission } from "@/lib/erp/auth";
import { listMakloonIssues } from "@/lib/erp/makloon-issue";
import { MAKLOON_DOC, makloonDocAbilities } from "@/lib/erp/makloon-doc-workflow";
import { warehouseIdsOf } from "@/lib/erp/warehouse-access";

export const dynamic = "force-dynamic";

export default async function Page() {
  const actor = await requirePermission(MAKLOON_DOC["issue"].permissions.view, "/makloon/issue");
  return <MakloonIssueList rows={await listMakloonIssues(await warehouseIdsOf(actor))} can={makloonDocAbilities("issue", actor.permissions)} />;
}
