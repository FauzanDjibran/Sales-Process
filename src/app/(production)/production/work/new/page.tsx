import { notFound } from "next/navigation";
import { WorkForm } from "@/components/production/work-form";
import { requirePermission } from "@/lib/erp/auth";
import { narrowToUnits, requireUnit } from "@/lib/erp/production-access";
import { workOptions } from "@/lib/erp/production-work";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

/**
 * `?unit=UCL&bucket=1,2&type=Team`: the rows of the Cabut process picked in the Workspace (P371).
 * Without `unit` (the register's *Buat*) it asks for the Unit first and reloads on it with `menu=1` (P368).
 */
export default async function Page({ searchParams }: { searchParams: Promise<{ unit?: string; bucket?: string; type?: string; menu?: string; n?: string }> }) {
  const { unit: label, bucket, type, menu, n } = await searchParams;
  const actor = await requirePermission("PRODUCTION_WORK_START", "/production/work/new");
  const { units } = await narrowToUnits(actor, {
    units: (await prisma.connectRefUnit.findMany({ where: { status: "Active", steps: { some: { process: "Work" } } }, select: { id: true, unit_label: true, unit_name: true }, orderBy: { unit_label: "asc" } })).map(
      (u) => ({ id: u.id, label: u.unit_label, name: u.unit_name }),
    ),
  });
  if (!label) return <WorkForm key="pick" options={null} units={units} fromMenu initialBucketIds={[]} />;
  const unit = await prisma.connectRefUnit.findFirst({ where: { unit_label: label }, select: { id: true } });
  if (!unit) notFound();
  await requireUnit(actor, unit.id);
  const options = await workOptions(unit.id);
  if (!options) notFound();
  return (
    <WorkForm
      key={n ?? label}
      options={options}
      units={units}
      fromMenu={Boolean(menu)}
      initialType={type === "Team" ? "Team" : "Single"}
      initialBucketIds={String(bucket ?? "")
        .split(",")
        .map(Number)
        .filter(Boolean)}
    />
  );
}
