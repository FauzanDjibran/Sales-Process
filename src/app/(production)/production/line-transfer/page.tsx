import { LineTransferList } from "@/components/production/line-transfer-list";
import { requirePermission } from "@/lib/erp/auth";
import { unitIdsOf } from "@/lib/erp/production-access";
import { listLineTransfers, waitingOrders } from "@/lib/erp/production-line-transfer";
import { LINE_TRANSFER_PATH } from "@/lib/erp/production-transfer-shape";

export const dynamic = "force-dynamic";

/** `?unit=UPY`: opened from that Unit's Workspace, on its waiting orders. */
export default async function Page({ searchParams }: { searchParams: Promise<{ unit?: string }> }) {
  const actor = await requirePermission("PRODUCTION_TRANSFER_VIEW", LINE_TRANSFER_PATH);
  const units = await unitIdsOf(actor);
  const [{ unit }, rows, orders] = await Promise.all([searchParams, listLineTransfers(units), waitingOrders(units)]);
  return <LineTransferList rows={rows} orders={orders} canCreate={actor.permissions.has("PRODUCTION_TRANSFER_CREATE")} initialUnit={unit} />;
}
