import { notFound } from "next/navigation";
import { PurchaseOrderList } from "@/components/purchasing/purchase-order-list";
import { QueueTiles } from "@/components/ui/queue-tile";
import { requirePermission } from "@/lib/erp/auth";
import { listPurchaseOrders, orderLinesToReceive } from "@/lib/erp/purchase-order";
import { PURCHASE_ORDER_KINDS, purchaseOrderAbilities, type PurchaseOrderKind } from "@/lib/erp/purchase-order-workflow";
import { orderTiles, requestsToOrder } from "@/lib/erp/purchasing-overview";

export const dynamic = "force-dynamic";

/** The Purchase Order register of one kind — Barang or Jasa (P124) — with the requests waiting for it and the arrivals due. */
export default async function Page({ params }: { params: Promise<{ kind: string }> }) {
  const { kind } = await params;
  const k = PURCHASE_ORDER_KINDS[kind as PurchaseOrderKind];
  if (!k) notFound();
  const actor = await requirePermission("PURCHASE_ORDER_VIEW", k.path);
  const [rows, requests, arrivals] = await Promise.all([
    listPurchaseOrders(k.itemType),
    // The request module's queue; only shown to whoever may read requests.
    actor.permissions.has("PURCHASE_REQUEST_VIEW") ? requestsToOrder(kind as PurchaseOrderKind) : null,
    orderLinesToReceive(k.itemType),
  ]);
  const tiles = orderTiles(kind as PurchaseOrderKind, requests ?? [], arrivals);
  return (
    <PurchaseOrderList
      kind={kind as PurchaseOrderKind}
      rows={rows}
      can={purchaseOrderAbilities(actor.permissions)}
      banner={<QueueTiles tiles={requests ? tiles : tiles.slice(1)} />}
    />
  );
}
