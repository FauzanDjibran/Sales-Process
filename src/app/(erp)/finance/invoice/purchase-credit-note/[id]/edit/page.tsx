import { notFound, redirect } from "next/navigation";
import { PurchaseCreditNoteForm } from "@/components/finance/purchase-credit-note-form";
import { RecordHistoryCard } from "@/components/ui/record-history-card";
import { requirePermission } from "@/lib/erp/auth";
import { getPurchaseCreditNote, purchaseCreditNoteOptions } from "@/lib/erp/ap-credit-note";
import { creditNoteIsEditable, purchaseCreditNoteAbilities } from "@/lib/erp/ap-credit-note-workflow";

export const dynamic = "force-dynamic";

/** Only a Draft is edited; anything else goes back to its detail. */
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const actor = await requirePermission("PURCHASE_CREDIT_NOTE_EDIT", `/finance/invoice/purchase-credit-note/${id}/edit`);
  const note = await getPurchaseCreditNote(Number(id));
  if (!note) notFound();
  if (!creditNoteIsEditable(note.status)) redirect(`/finance/invoice/purchase-credit-note/${note.id}`);
  const { invoices } = await purchaseCreditNoteOptions({ id: note.id, invoiceId: Number(note.header.invoice_id) });
  return (
    <>
      <PurchaseCreditNoteForm mode="edit" note={note} invoices={invoices} can={purchaseCreditNoteAbilities(actor.permissions)} />
      <RecordHistoryCard entityKey="fin_ap_credit_note" rowId={note.id} />
    </>
  );
}
