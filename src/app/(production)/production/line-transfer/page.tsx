import { LineTransferList } from "@/components/production/line-transfer-list";
import { requirePermission } from "@/lib/erp/auth";
import { unitIdsOf } from "@/lib/erp/production-access";
import { listLineTransfers } from "@/lib/erp/production-line-transfer";
import { LINE_TRANSFER_PATH } from "@/lib/erp/production-transfer-shape";

export const dynamic = "force-dynamic";

export default async function Page() {
  const actor = await requirePermission("PRODUCTION_TRANSFER_VIEW", LINE_TRANSFER_PATH);
  return <LineTransferList rows={await listLineTransfers(await unitIdsOf(actor))} canCreate={actor.permissions.has("PRODUCTION_TRANSFER_CREATE")} />;
}
