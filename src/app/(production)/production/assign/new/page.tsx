import { AssignForm } from "@/components/production/assign-form";
import { requirePermission } from "@/lib/erp/auth";
import { narrowToUnits } from "@/lib/erp/production-access";
import { assignOptions } from "@/lib/erp/production-assign";
import { ASSIGN_PATH, ASSIGN_WORKFLOW } from "@/lib/erp/production-execution-workflow";

export const dynamic = "force-dynamic";

/** `?bucket=` lists the rows picked in the Workspace Unit; `?unit=` opens it empty on a Unit. */
export default async function Page({ searchParams }: { searchParams: Promise<{ bucket?: string; unit?: string; n?: string }> }) {
  const { bucket, unit, n } = await searchParams;
  const actor = await requirePermission("PRODUCTION_ASSIGN_CREATE", `${ASSIGN_PATH}/new`);
  const options = await narrowToUnits(actor, await assignOptions());
  const unitOf = (label?: string) => (label ? options.units.find((u) => u.label === label)?.id : undefined);
  const ids = (bucket ?? "").split(",").map(Number).filter((n) => n > 0);
  return <AssignForm key={n ?? "0"} mode="new" assign={null} options={options} can={ASSIGN_WORKFLOW.abilities(actor.permissions)} initialBucketIds={ids} initialUnitId={unitOf(unit)} />;
}
