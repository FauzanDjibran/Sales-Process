import { CreditNoteForm } from "@/components/finance/credit-note-form";
import { requirePermission } from "@/lib/erp/auth";
import { creditNoteOptions } from "@/lib/erp/ar-credit-note";
import { creditNoteAbilities } from "@/lib/erp/ar-credit-note-workflow";

export const dynamic = "force-dynamic";

/** A new Credit Note: the Open Keputusan Retur with money still to give back (SR41). */
export default async function Page() {
  const actor = await requirePermission("SALES_CREDIT_NOTE_CREATE", "/finance/invoice/credit-note/new");
  const { decisions } = await creditNoteOptions();
  return <CreditNoteForm mode="new" note={null} decisions={decisions} can={creditNoteAbilities(actor.permissions)} />;
}
