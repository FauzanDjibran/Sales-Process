import { redirect } from "next/navigation";
import { MixingForm } from "@/components/production/mixing-form";
import { requirePermission } from "@/lib/erp/auth";
import { narrowToUnits } from "@/lib/erp/production-access";
import { mixingDraftOfJob, mixingOptions } from "@/lib/erp/production-mixing";
import { MIXING_PATH, MIXING_WORKFLOW } from "@/lib/erp/production-execution-workflow";

export const dynamic = "force-dynamic";

/** `?unit=` opens it empty on a Unit; `?job=` or `?bucket=` is the row the Workspace opened it on; a Job already in a Draft opens that Draft. */
export default async function Page({ searchParams }: { searchParams: Promise<{ job?: string; bucket?: string; unit?: string; n?: string }> }) {
  const { job, bucket, unit, n } = await searchParams;
  const actor = await requirePermission("PRODUCTION_MIXING_CREATE", `${MIXING_PATH}/new`);
  const draft = Number(job) ? await mixingDraftOfJob(Number(job)) : null;
  if (draft) redirect(`${MIXING_PATH}/${draft}/edit`);
  const options = await narrowToUnits(actor, await mixingOptions());
  return (
    <MixingForm
      key={n ?? "0"}
      mode="new"
      mixing={null}
      options={options}
      can={MIXING_WORKFLOW.abilities(actor.permissions)}
      initialJobId={Number(job) || undefined}
      initialBucketId={Number(bucket) || undefined}
      initialUnitId={unit ? options.units.find((u) => u.label === unit)?.id : undefined}
    />
  );
}
