import { WorkList } from "@/components/production/work-list";
import { requirePermission } from "@/lib/erp/auth";
import { unitIdsOf } from "@/lib/erp/production-access";
import { listWorks } from "@/lib/erp/production-work";

export const dynamic = "force-dynamic";

export default async function Page() {
  const actor = await requirePermission("PRODUCTION_WORK_VIEW", "/production/work");
  return <WorkList rows={await listWorks(await unitIdsOf(actor))} canCreate={actor.permissions.has("PRODUCTION_WORK_START")} />;
}
