import { CreditNoteForm } from "@/components/finance/credit-note-form";
import { requirePermission } from "@/lib/erp/auth";
import { creditNoteOptions } from "@/lib/erp/ar-credit-note";
import { creditNoteAbilities } from "@/lib/erp/ar-credit-note-workflow";

export const dynamic = "force-dynamic";

/** A new Credit Note: the posted return Receipt Notes with goods still to credit (P402). */
export default async function Page() {
  const actor = await requirePermission("SALES_CREDIT_NOTE_CREATE", "/finance/invoice/credit-note/new");
  const { receipts } = await creditNoteOptions();
  return <CreditNoteForm mode="new" note={null} receipts={receipts} can={creditNoteAbilities(actor.permissions)} />;
}
