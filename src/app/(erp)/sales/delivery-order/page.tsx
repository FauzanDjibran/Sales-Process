import { DeliveryOrderList } from "@/components/sales/delivery-order-list";
import { QueueTiles } from "@/components/ui/queue-tile";
import { requirePermission } from "@/lib/erp/auth";
import { listDeliveryOrders } from "@/lib/erp/delivery-order";
import { deliveryOrderAbilities } from "@/lib/erp/delivery-order-workflow";
import { deliveryLinesToSend, deliveryWaitingTile, salesOrderLinesOpen, salesOrderQueueTile } from "@/lib/erp/sales-overview";

export const dynamic = "force-dynamic";

/** The Delivery Order register (P93), with the Sales Orders waiting and what is due or late. */
export default async function Page() {
  const actor = await requirePermission("DELIVERY_ORDER_VIEW", "/sales/delivery-order");
  const [orders, open, toSend] = await Promise.all([listDeliveryOrders(), salesOrderLinesOpen(), deliveryLinesToSend()]);
  return (
    <DeliveryOrderList
      orders={orders}
      can={deliveryOrderAbilities(actor.permissions)}
      banner={<QueueTiles tiles={[salesOrderQueueTile(open), deliveryWaitingTile(toSend)]} />}
    />
  );
}
