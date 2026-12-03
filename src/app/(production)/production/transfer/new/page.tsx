import { notFound } from "next/navigation";
import { TransferForm } from "@/components/production/transfer-form";
import { requirePermission } from "@/lib/erp/auth";
import { narrowToUnits, requireUnit } from "@/lib/erp/production-access";
import { startOptions, transferOptions } from "@/lib/erp/production-transfer";
import { TRANSFER_PATH } from "@/lib/erp/production-transfer-shape";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

/**
 * `?unit=UGH&bucket=1,2`: the Stand By rows picked in the Workspace; `&start=1`: Mulai Proses from Persiapan.
 * Without `unit` (the register's *Buat*) it asks for the Unit first and reloads on it with `menu=1` (P368).
 */
export default async function Page({ searchParams }: { searchParams: Promise<{ unit?: string; bucket?: string; n?: string; start?: string; menu?: string }> }) {
  const { unit: label, bucket, n, start, menu } = await searchParams;
  const actor = await requirePermission("PRODUCTION_TRANSFER_CREATE", `${TRANSFER_PATH}/new`);
  const { units } = await narrowToUnits(actor, {
    units: (await prisma.connectRefUnit.findMany({ where: { status: "Active" }, select: { id: true, unit_label: true, unit_name: true }, orderBy: { unit_label: "asc" } })).map((u) => ({ id: u.id, label: u.unit_label, name: u.unit_name })),
  });
  const fromMenu = !label || Boolean(menu);
  if (!label) return <TransferForm key="pick" options={null} units={units} fromMenu initialBucketIds={[]} />;
  const unit = await prisma.connectRefUnit.findFirst({ where: { unit_label: label }, select: { id: true } });
  if (!unit) notFound();
  await requireUnit(actor, unit.id);
  const options = start ? await startOptions(unit.id) : await transferOptions(unit.id);
  if (!options) notFound();
  return <TransferForm key={n ?? label} options={options} units={units} fromMenu={fromMenu} start={Boolean(start)} initialBucketIds={String(bucket ?? "").split(",").map(Number).filter(Boolean)} />;
}
