import { notFound } from "next/navigation";
import { LineTransferForm } from "@/components/production/line-transfer-form";
import { requirePermission } from "@/lib/erp/auth";
import { narrowToUnits, requireUnit } from "@/lib/erp/production-access";
import { lineTransferOptions, lineTransferUnits } from "@/lib/erp/production-line-transfer";
import { LINE_TRANSFER_PATH } from "@/lib/erp/production-transfer-shape";

export const dynamic = "force-dynamic";

/** `?unit=UPY&bucket=1,2`: Stand By rows opened in the Workspace; without `unit` it asks for the Unit first (P368). */
export default async function Page({ searchParams }: { searchParams: Promise<{ unit?: string; bucket?: string; menu?: string; n?: string }> }) {
  const { unit: label, bucket, menu, n } = await searchParams;
  const actor = await requirePermission("PRODUCTION_TRANSFER_CREATE", `${LINE_TRANSFER_PATH}/new`);
  const all = await lineTransferUnits();
  const { units } = await narrowToUnits(actor, { units: all });
  if (!label) return <LineTransferForm key="pick" options={null} units={units} fromMenu initialBucketIds={[]} />;
  const unit = all.find((u) => u.label === label);
  if (!unit) notFound();
  await requireUnit(actor, unit.id);
  const options = await lineTransferOptions(unit.id);
  if (!options) notFound();
  return <LineTransferForm key={n ?? label} options={options} units={units} fromMenu={Boolean(menu)} initialBucketIds={String(bucket ?? "").split(",").map(Number).filter(Boolean)} />;
}
