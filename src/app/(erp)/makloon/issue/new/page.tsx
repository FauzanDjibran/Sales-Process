import { MakloonIssueForm } from "@/components/makloon/makloon-issue-form";
import { requirePermission } from "@/lib/erp/auth";
import { makloonIssueOptions } from "@/lib/erp/makloon-issue";
import { MAKLOON_DOC, makloonDocAbilities } from "@/lib/erp/makloon-doc-workflow";
import { warehouseIdsOf } from "@/lib/erp/warehouse-access";

export const dynamic = "force-dynamic";

export default async function Page() {
  const actor = await requirePermission(MAKLOON_DOC["issue"].permissions.create, "/makloon/issue/new");
  return <MakloonIssueForm mode="new" doc={null} options={await makloonIssueOptions(await warehouseIdsOf(actor))} can={makloonDocAbilities("issue", actor.permissions)} />;
}
