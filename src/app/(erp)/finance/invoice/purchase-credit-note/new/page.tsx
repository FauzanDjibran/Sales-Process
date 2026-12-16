import { PurchaseCreditNoteForm } from "@/components/finance/purchase-credit-note-form";
import { requirePermission } from "@/lib/erp/auth";
import { purchaseCreditNoteOptions } from "@/lib/erp/ap-credit-note";
import { purchaseCreditNoteAbilities } from "@/lib/erp/ap-credit-note-workflow";

export const dynamic = "force-dynamic";

/** A new Credit Note Pembelian: the posted Invoices with goods sent back still to credit. */
export default async function Page() {
  const actor = await requirePermission("PURCHASE_CREDIT_NOTE_CREATE", "/finance/invoice/purchase-credit-note/new");
  const { invoices } = await purchaseCreditNoteOptions();
  return <PurchaseCreditNoteForm mode="new" note={null} invoices={invoices} can={purchaseCreditNoteAbilities(actor.permissions)} />;
}
