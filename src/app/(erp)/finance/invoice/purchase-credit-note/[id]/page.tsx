import { notFound } from "next/navigation";
import { PurchaseCreditNoteForm } from "@/components/finance/purchase-credit-note-form";
import { RecordHistoryCard } from "@/components/ui/record-history-card";
import { requirePermission } from "@/lib/erp/auth";
import { getPurchaseCreditNote, purchaseCreditNoteOptions } from "@/lib/erp/ap-credit-note";
import { settlementsOfDocument } from "@/lib/erp/cash-bank-tx";
import { purchaseCreditNoteAbilities } from "@/lib/erp/ap-credit-note-workflow";

export const dynamic = "force-dynamic";

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const actor = await requirePermission("PURCHASE_CREDIT_NOTE_VIEW", "/finance/invoice/purchase-credit-note");
  const note = await getPurchaseCreditNote(Number(id));
  if (!note) notFound();
  const [{ decisions }, refunds] = await Promise.all([
    purchaseCreditNoteOptions({ id: note.id, decisionId: Number(note.header.return_decision_id) }),
    note.status === "Posted" ? settlementsOfDocument("fin_ap_credit_note", note.id) : Promise.resolve([]),
  ]);
  return (
    <>
      <PurchaseCreditNoteForm mode="view" note={note} decisions={decisions} can={purchaseCreditNoteAbilities(actor.permissions)} refunds={refunds} />
      <RecordHistoryCard entityKey="fin_ap_credit_note" rowId={note.id} />
    </>
  );
}
