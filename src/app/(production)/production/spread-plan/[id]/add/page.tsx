import { notFound, redirect } from "next/navigation";
import { SpreadPlanForm } from "@/components/production/spread-plan-form";
import { RecordHistoryCard } from "@/components/ui/record-history-card";
import { requirePermission } from "@/lib/erp/auth";
import { narrowToUnits, requireUnit } from "@/lib/erp/production-access";
import { getSpreadPlan, spreadPlanOptions } from "@/lib/erp/production-spread-plan";
import { SPREAD_PLAN_PATH, spreadPlanAbilities } from "@/lib/erp/production-spread-plan-shape";

export const dynamic = "force-dynamic";

/** More orders for a released Planning; the ones it has are shown locked. */
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const actor = await requirePermission("SPREAD_PLAN_RELEASE", SPREAD_PLAN_PATH);
  const plan = await getSpreadPlan(Number(id));
  if (!plan) notFound();
  await requireUnit(actor, plan.unitId);
  if (plan.status !== "Released") redirect(`${SPREAD_PLAN_PATH}/${plan.id}`);
  return (
    <>
      <SpreadPlanForm mode="add" plan={plan} options={await narrowToUnits(actor, await spreadPlanOptions(plan))} can={spreadPlanAbilities(actor.permissions)} />
      <RecordHistoryCard entityKey="prd_spread_plan" rowId={plan.id} />
    </>
  );
}
