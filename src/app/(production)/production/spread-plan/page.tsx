import { SpreadPlanList } from "@/components/production/spread-plan-list";
import { requirePermission } from "@/lib/erp/auth";
import { unitIdsOf } from "@/lib/erp/production-access";
import { listSpreadPlans } from "@/lib/erp/production-spread-plan";
import { SPREAD_PLAN_PATH } from "@/lib/erp/production-spread-plan-shape";

export const dynamic = "force-dynamic";

export default async function Page() {
  const actor = await requirePermission("SPREAD_PLAN_VIEW", SPREAD_PLAN_PATH);
  return <SpreadPlanList rows={await listSpreadPlans(await unitIdsOf(actor))} canCreate={actor.permissions.has("SPREAD_PLAN_CREATE")} />;
}
