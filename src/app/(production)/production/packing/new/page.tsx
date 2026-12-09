import { redirect } from "next/navigation";
import { PackingForm } from "@/components/production/packing-form";
import { requirePermission } from "@/lib/erp/auth";
import { narrowToUnits } from "@/lib/erp/production-access";
import { packingDraftOfJob, packingOptions } from "@/lib/erp/production-packing";
import { PACKING_PATH, PACKING_WORKFLOW } from "@/lib/erp/production-execution-workflow";

export const dynamic = "force-dynamic";

/** `?unit=` opens it empty on a Unit; `?job=` or `?bucket=` is the row the Workspace opened it on; a Job already in a Draft opens that Draft. */
export default async function Page({ searchParams }: { searchParams: Promise<{ job?: string; bucket?: string; unit?: string; n?: string }> }) {
  const { job, bucket, unit, n } = await searchParams;
  const actor = await requirePermission("PRODUCTION_PACKING_CREATE", `${PACKING_PATH}/new`);
  const draft = Number(job) ? await packingDraftOfJob(Number(job)) : null;
  if (draft) redirect(`${PACKING_PATH}/${draft}/edit`);
  const options = await narrowToUnits(actor, await packingOptions());
  return (
    <PackingForm
      key={n ?? "0"}
      mode="new"
      packing={null}
      options={options}
      can={PACKING_WORKFLOW.abilities(actor.permissions)}
      initialJobId={Number(job) || undefined}
      initialBucketId={Number(bucket) || undefined}
      initialUnitId={unit ? options.units.find((u) => u.label === unit)?.id : undefined}
    />
  );
}
