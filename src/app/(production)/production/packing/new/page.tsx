import { PackingForm } from "@/components/production/packing-form";
import { requirePermission } from "@/lib/erp/auth";
import { narrowToUnits } from "@/lib/erp/production-access";
import { packingOptions } from "@/lib/erp/production-packing";
import { PACKING_PATH, PACKING_WORKFLOW } from "@/lib/erp/production-execution-workflow";

export const dynamic = "force-dynamic";

/** `?unit=` opens it empty on a Unit; `?bucket=` is the row the Workspace opened it on. */
export default async function Page({ searchParams }: { searchParams: Promise<{ bucket?: string; unit?: string; n?: string }> }) {
  const { bucket, unit, n } = await searchParams;
  const actor = await requirePermission("PRODUCTION_PACKING_CREATE", `${PACKING_PATH}/new`);
  const options = await narrowToUnits(actor, await packingOptions());
  return (
    <PackingForm
      key={n ?? "0"}
      mode="new"
      packing={null}
      options={options}
      can={PACKING_WORKFLOW.abilities(actor.permissions)}
      initialBucketId={Number(bucket) || undefined}
      initialUnitId={unit ? options.units.find((u) => u.label === unit)?.id : undefined}
    />
  );
}
