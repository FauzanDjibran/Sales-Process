import { PurchaseReturnForm } from "@/components/purchasing/purchase-return-form";
import { requirePermission } from "@/lib/erp/auth";
import { receiptNoteBilling } from "@/lib/erp/ap-invoice";
import { purchaseReturnOptions } from "@/lib/erp/purchase-return";
import { purchaseReturnAbilities } from "@/lib/erp/purchase-return-workflow";

export const dynamic = "force-dynamic";

/** A new Purchase Return — `?po=<id>` loads that Purchase Order's posted receipts. */
export default async function Page({ searchParams }: { searchParams: Promise<{ po?: string }> }) {
  const actor = await requirePermission("PURCHASE_RETURN_CREATE", "/purchasing/return/new");
  const po = Number((await searchParams).po) || null;
  const options = await purchaseReturnOptions(po);
  // Which Invoice Pembelian billed each line is the invoice module's; this page composes it.
  const billing = await receiptNoteBilling(options.source?.lines.map((l) => l.id) ?? []);
  return (
    <PurchaseReturnForm
      key={po ?? 0}
      mode="new"
      ret={null}
      options={options}
      billing={billing}
      can={purchaseReturnAbilities(actor.permissions)}
    />
  );
}
