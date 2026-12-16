import { SalesReturnList } from "@/components/sales/sales-return-list";
import { QueueTiles } from "@/components/ui/queue-tile";
import { requirePermission } from "@/lib/erp/auth";
import { listSalesReturns } from "@/lib/erp/sales-return";
import { salesReturnAbilities } from "@/lib/erp/sales-return-workflow";
import { salesReturnTile, salesReturnsToReceive } from "@/lib/erp/sales-overview";

export const dynamic = "force-dynamic";

/** The Sales Return register (P287), with the goods still to come back. */
export default async function Page() {
  const actor = await requirePermission("SALES_RETURN_VIEW", "/sales/return");
  const [rows, waiting] = await Promise.all([listSalesReturns(), salesReturnsToReceive()]);
  return <SalesReturnList rows={rows} can={salesReturnAbilities(actor.permissions)} banner={<QueueTiles tiles={[salesReturnTile(waiting, "Menunggu Barang Kembali")]} />} />;
}
