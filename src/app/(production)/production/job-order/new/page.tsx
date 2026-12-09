import { notFound } from "next/navigation";
import { JobOrderForm } from "@/components/production/job-order-form";
import { requirePermission } from "@/lib/erp/auth";
import { narrowToUnits, requireUnit } from "@/lib/erp/production-access";
import { jobOrderOptions } from "@/lib/erp/production-job-order";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

/**
 * `?unit=UML&bucket=1,2`: the Persiapan Job Order rows picked in the Workspace.
 * Without `unit` (the register's *Buat*) it asks for the Unit first and reloads on it with `menu=1` (P368).
 */
export default async function Page({ searchParams }: { searchParams: Promise<{ unit?: string; bucket?: string; menu?: string; n?: string }> }) {
  const { unit: label, bucket, menu, n } = await searchParams;
  const actor = await requirePermission("PRODUCTION_JOB_ORDER_POST", "/production/job-order/new");
  const { units } = await narrowToUnits(actor, {
    units: (await prisma.connectRefUnit.findMany({ where: { status: "Active", steps: { some: { process: "JobOrder" } } }, select: { id: true, unit_label: true, unit_name: true }, orderBy: { unit_label: "asc" } })).map(
      (u) => ({ id: u.id, label: u.unit_label, name: u.unit_name }),
    ),
  });
  if (!label) return <JobOrderForm key="pick" options={null} units={units} fromMenu initialBucketIds={[]} />;
  const unit = await prisma.connectRefUnit.findFirst({ where: { unit_label: label }, select: { id: true } });
  if (!unit) notFound();
  await requireUnit(actor, unit.id);
  const options = await jobOrderOptions(unit.id);
  if (!options) notFound();
  return (
    <JobOrderForm
      key={n ?? label}
      options={options}
      units={units}
      fromMenu={Boolean(menu)}
      initialBucketIds={String(bucket ?? "")
        .split(",")
        .map(Number)
        .filter(Boolean)}
    />
  );
}
