import { SalesOrderForm } from "@/components/sales/sales-order-form";
import { advanceStandingByOrders } from "@/lib/erp/ar-advance";
import { requirePermission } from "@/lib/erp/auth";
import { salesOrderOptions } from "@/lib/erp/sales-order";
import { salesOrderAbilities } from "@/lib/erp/sales-order-workflow";

export const dynamic = "force-dynamic";

/** A new Sales Order — with `?co=<id>`, started from that PO Customer's page. */
export default async function Page({ searchParams }: { searchParams: Promise<{ co?: string }> }) {
  const actor = await requirePermission("SALES_ORDER_CREATE", "/sales/order/new");
  const { co } = await searchParams;
  const options = await salesOrderOptions();
  // The Uang Muka is Finance's (§3.1): the page asks it, the Sales Order module never does.
  const advanceStanding = await advanceStandingByOrders(options.orders.map((o) => o.id));
  return (
    <SalesOrderForm
      mode="new"
      order={null}
      options={options}
      can={salesOrderAbilities(actor.permissions)}
      presetCustomerOrderId={Number(co) || null}
      advanceStanding={advanceStanding}
    />
  );
}
