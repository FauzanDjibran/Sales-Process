import { notFound } from "next/navigation";
import { PurchaseRequestList } from "@/components/purchasing/purchase-request-list";
import { QueueTiles } from "@/components/ui/queue-tile";
import { requirePermission } from "@/lib/erp/auth";
import { listPurchaseRequests } from "@/lib/erp/purchase-request";
import { PURCHASE_REQUEST_KINDS, purchaseRequestAbilities, type PurchaseRequestKind } from "@/lib/erp/purchase-request-workflow";
import { requestProgress, requestTiles } from "@/lib/erp/purchasing-overview";

export const dynamic = "force-dynamic";

/** The Purchase Request register of one kind — Barang or Jasa (P123) — with what is still to be ordered and received. */
export default async function Page({ params }: { params: Promise<{ kind: string }> }) {
  const { kind } = await params;
  const k = PURCHASE_REQUEST_KINDS[kind as PurchaseRequestKind];
  if (!k) notFound();
  const actor = await requirePermission("PURCHASE_REQUEST_VIEW", k.path);
  const [rows, progress] = await Promise.all([listPurchaseRequests(k.itemType), requestProgress(kind as PurchaseRequestKind)]);
  return (
    <PurchaseRequestList
      kind={kind as PurchaseRequestKind}
      rows={rows}
      can={purchaseRequestAbilities(actor.permissions)}
      banner={<QueueTiles tiles={requestTiles(kind as PurchaseRequestKind, progress)} />}
    />
  );
}
