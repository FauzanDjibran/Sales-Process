import { PurchaseCreditNoteForm } from "@/components/finance/purchase-credit-note-form";
import { requirePermission } from "@/lib/erp/auth";
import { purchaseCreditNoteOptions } from "@/lib/erp/ap-credit-note";
import { purchaseCreditNoteAbilities } from "@/lib/erp/ap-credit-note-workflow";

export const dynamic = "force-dynamic";

/** A new Credit Note Pembelian: the Open Keputusan Retur Pembelian with money still to get back. */
export default async function Page() {
  const actor = await requirePermission("PURCHASE_CREDIT_NOTE_CREATE", "/finance/invoice/purchase-credit-note/new");
  const { decisions } = await purchaseCreditNoteOptions();
  return <PurchaseCreditNoteForm mode="new" note={null} decisions={decisions} can={purchaseCreditNoteAbilities(actor.permissions)} />;
}
