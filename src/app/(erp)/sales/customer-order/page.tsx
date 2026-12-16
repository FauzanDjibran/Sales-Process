import { CustomerOrderList } from "@/components/sales/customer-order-list";
import { QueueTiles } from "@/components/ui/queue-tile";
import { requirePermission } from "@/lib/erp/auth";
import { listCustomerOrders } from "@/lib/erp/customer-order";
import { customerOrderAbilities } from "@/lib/erp/customer-order-workflow";
import { linesToSchedule, noteLinesToBill, salesBillingTile, scheduleTile } from "@/lib/erp/sales-overview";

export const dynamic = "force-dynamic";

/** The PO Customer register (P49), with what is still to schedule and to bill. */
export default async function Page() {
  const actor = await requirePermission("CUSTOMER_ORDER_VIEW", "/sales/customer-order");
  const [orders, schedule, bill] = await Promise.all([listCustomerOrders(), linesToSchedule(), noteLinesToBill()]);
  return (
    <CustomerOrderList
      orders={orders}
      can={customerOrderAbilities(actor.permissions)}
      banner={<QueueTiles tiles={[scheduleTile(schedule, "Belum Dijadwalkan"), salesBillingTile(bill, "Siap Ditagih")]} />}
    />
  );
}
