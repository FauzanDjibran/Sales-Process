import { redirect } from "next/navigation";
import { LineTransferForm } from "@/components/production/line-transfer-form";
import { requirePermission } from "@/lib/erp/auth";
import { requireUnit } from "@/lib/erp/production-access";
import { lineTransferOfOrder, lineTransferOptions } from "@/lib/erp/production-line-transfer";
import { LINE_TRANSFER_PATH } from "@/lib/erp/production-transfer-shape";

export const dynamic = "force-dynamic";

/** `?order=12`: the PPIC order to fill (P437). Without one that still waits, it goes where that order is now. */
export default async function Page({ searchParams }: { searchParams: Promise<{ order?: string }> }) {
  const orderId = Number((await searchParams).order) || 0;
  const actor = await requirePermission("PRODUCTION_TRANSFER_CREATE", `${LINE_TRANSFER_PATH}/new`);
  const options = await lineTransferOptions(orderId);
  if (!options) {
    const sent = orderId ? await lineTransferOfOrder(orderId) : null;
    redirect(sent ? `${LINE_TRANSFER_PATH}/${sent}` : LINE_TRANSFER_PATH);
  }
  await requireUnit(actor, options.order.unit.id);
  return <LineTransferForm key={orderId} options={options} />;
}
