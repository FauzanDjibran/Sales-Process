import { SpreadPlanForm } from "@/components/production/spread-plan-form";
import { requirePermission } from "@/lib/erp/auth";
import { narrowToUnits } from "@/lib/erp/production-access";
import { spreadPlanOptions } from "@/lib/erp/production-spread-plan";
import { SPREAD_PLAN_PATH, spreadPlanAbilities } from "@/lib/erp/production-spread-plan-shape";

export const dynamic = "force-dynamic";

export default async function Page() {
  const actor = await requirePermission("SPREAD_PLAN_CREATE", `${SPREAD_PLAN_PATH}/new`);
  return <SpreadPlanForm mode="new" plan={null} options={await narrowToUnits(actor, await spreadPlanOptions())} can={spreadPlanAbilities(actor.permissions)} />;
}
