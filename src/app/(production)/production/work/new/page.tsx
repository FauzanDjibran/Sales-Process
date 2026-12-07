import { notFound } from "next/navigation";
import { WorkForm } from "@/components/production/work-form";
import { requirePermission } from "@/lib/erp/auth";
import { requireUnit } from "@/lib/erp/production-access";
import { workOptions } from "@/lib/erp/production-work";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

/** `?unit=UCL&bucket=1,2&type=Team`: the rows of the Cabut process picked in the Workspace (P371). */
export default async function Page({ searchParams }: { searchParams: Promise<{ unit?: string; bucket?: string; type?: string }> }) {
  const { unit: label, bucket, type } = await searchParams;
  const actor = await requirePermission("PRODUCTION_WORK_START", "/production/work/new");
  const unit = label ? await prisma.refUnit.findFirst({ where: { unit_label: label }, select: { id: true } }) : null;
  if (!unit) notFound();
  await requireUnit(actor, unit.id);
  const options = await workOptions(unit.id);
  if (!options) notFound();
  return <WorkForm options={options} initialType={type === "Team" ? "Team" : "Single"} initialBucketIds={String(bucket ?? "").split(",").map(Number).filter(Boolean)} />;
}
