import { notFound, redirect } from "next/navigation";
import { CreditNoteForm } from "@/components/finance/credit-note-form";
import { RecordHistoryCard } from "@/components/ui/record-history-card";
import { requirePermission } from "@/lib/erp/auth";
import { creditNoteOptions, getCreditNote } from "@/lib/erp/ar-credit-note";
import { creditNoteAbilities, creditNoteIsEditable } from "@/lib/erp/ar-credit-note-workflow";

export const dynamic = "force-dynamic";

/** Only a Draft is edited; anything else goes back to its detail. */
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const actor = await requirePermission("SALES_CREDIT_NOTE_EDIT", `/finance/invoice/credit-note/${id}/edit`);
  const note = await getCreditNote(Number(id));
  if (!note) notFound();
  // A Draft made before Keputusan Retur existed can only be cancelled (SR41).
  if (!creditNoteIsEditable(note.status) || !note.header.return_decision_id) redirect(`/finance/invoice/credit-note/${note.id}`);
  const { decisions } = await creditNoteOptions({ id: note.id, decisionId: note.header.return_decision_id, receiptNoteId: note.receiptNoteId, invoiceId: Number(note.header.invoice_id) });
  return (
    <>
      <CreditNoteForm mode="edit" note={note} decisions={decisions} can={creditNoteAbilities(actor.permissions)} />
      <RecordHistoryCard entityKey="fin_ar_credit_note" rowId={note.id} />
    </>
  );
}
