import { notFound, redirect } from "next/navigation";
import { requirePermission } from "@/lib/erp/auth";
import { makloonClosePeriodOf } from "@/lib/erp/makloon-close";

export const dynamic = "force-dynamic";

/** A journal names its close by the close's id; the close is read on its period's page. */
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  await requirePermission("MAKLOON_CLOSE_VIEW", `/makloon/close/doc/${id}`);
  const periodId = await makloonClosePeriodOf(Number(id));
  if (!periodId) notFound();
  redirect(`/makloon/close/${periodId}`);
}
