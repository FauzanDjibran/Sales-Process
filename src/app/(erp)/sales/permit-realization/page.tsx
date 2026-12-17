import { PermitRealizationList } from "@/components/sales/permit-realization-list";
import { QueueTiles } from "@/components/ui/queue-tile";
import { requirePermission } from "@/lib/erp/auth";
import { listPermitRealizations, requestsAwaitingRealization } from "@/lib/erp/permit-realization";
import { permitRealizationAbilities } from "@/lib/erp/permit-realization-workflow";
import { realizationTile } from "@/lib/erp/sales-overview";

export const dynamic = "force-dynamic";

/** The Realisasi Perizinan register (P397), with the Pengajuan still to realise. */
export default async function Page() {
  const actor = await requirePermission("PERMIT_REALIZATION_VIEW", "/sales/permit-realization");
  const [rows, waiting] = await Promise.all([listPermitRealizations(), requestsAwaitingRealization()]);
  return (
    <PermitRealizationList
      rows={rows}
      can={permitRealizationAbilities(actor.permissions)}
      banner={<QueueTiles tiles={[realizationTile(waiting, "Pengajuan Open Belum Direalisasi")]} />}
    />
  );
}
