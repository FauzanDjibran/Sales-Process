import { notFound } from "next/navigation";
import { TransferForm } from "@/components/production/transfer-form";
import { requirePermission } from "@/lib/erp/auth";
import { requireUnit } from "@/lib/erp/production-access";
import { startOptions, transferOptions } from "@/lib/erp/production-transfer";
import { TRANSFER_PATH } from "@/lib/erp/production-transfer-shape";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

/** `?unit=UGH&bucket=1,2`: the Stand By rows picked in the Workspace; `&start=1`: Mulai Proses from Persiapan. */
export default async function Page({ searchParams }: { searchParams: Promise<{ unit?: string; bucket?: string; n?: string; start?: string }> }) {
  const { unit: label, bucket, n, start } = await searchParams;
  const actor = await requirePermission("PRODUCTION_TRANSFER_CREATE", `${TRANSFER_PATH}/new`);
  const unit = label ? await prisma.connectRefUnit.findFirst({ where: { unit_label: label }, select: { id: true } }) : null;
  if (!unit) notFound();
  await requireUnit(actor, unit.id);
  const options = start ? await startOptions(unit.id) : await transferOptions(unit.id);
  if (!options) notFound();
  return <TransferForm key={n ?? "0"} options={options} start={Boolean(start)} initialBucketIds={String(bucket ?? "").split(",").map(Number).filter(Boolean)} />;
}
