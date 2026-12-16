import { SalesOrderList } from "@/components/sales/sales-order-list";
import { QueueTiles } from "@/components/ui/queue-tile";
import { requirePermission } from "@/lib/erp/auth";
import { listSalesOrders } from "@/lib/erp/sales-order";
import { salesOrderAbilities } from "@/lib/erp/sales-order-workflow";
import { linesToSchedule, salesOrderLinesOpen, salesOrderTiles, scheduleTile } from "@/lib/erp/sales-overview";

export const dynamic = "force-dynamic";

/** The Sales Order register (P79), with the PO Customer waiting and what is due or late. */
export default async function Page() {
  const actor = await requirePermission("SALES_ORDER_VIEW", "/sales/order");
  const [orders, schedule, open] = await Promise.all([listSalesOrders(), linesToSchedule(), salesOrderLinesOpen()]);
  return (
    <SalesOrderList
      orders={orders}
      can={salesOrderAbilities(actor.permissions)}
      banner={<QueueTiles tiles={[scheduleTile(schedule, "PO Customer Belum Dijadwalkan"), ...salesOrderTiles(open)]} />}
    />
  );
}
