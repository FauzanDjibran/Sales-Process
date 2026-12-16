import { PurchaseCreditNoteList } from "@/components/finance/purchase-credit-note-list";
import { requirePermission } from "@/lib/erp/auth";
import { listPurchaseCreditNotes } from "@/lib/erp/ap-credit-note";
import { purchaseCreditNoteAbilities } from "@/lib/erp/ap-credit-note-workflow";

export const dynamic = "force-dynamic";

/** The Credit Note Pembelian register (P393). */
export default async function Page() {
  const actor = await requirePermission("PURCHASE_CREDIT_NOTE_VIEW", "/finance/invoice/purchase-credit-note");
  return <PurchaseCreditNoteList rows={await listPurchaseCreditNotes()} can={purchaseCreditNoteAbilities(actor.permissions)} />;
}
