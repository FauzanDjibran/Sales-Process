import { ReceiptNoteForm } from "@/components/inventory/receipt-note-form";
import { requirePermission } from "@/lib/erp/auth";
import { receiptNoteOptions, redeliveryReceiptOptions, returnReceiptOptions } from "@/lib/erp/receipt-note";
import { RETURN_REDELIVERY, SALES_RETURN, receiptNoteAbilities } from "@/lib/erp/receipt-note-workflow";

export const dynamic = "force-dynamic";

/** A new Receipt Note — `?purpose=sales_return` for goods coming back (P288), `return_redelivery` for what a supplier settles a return with (P423), `&source=<id>` (or the older `&sr=`) to start on one. */
export default async function Page({ searchParams }: { searchParams: Promise<{ purpose?: string; source?: string; sr?: string }> }) {
  const actor = await requirePermission("RECEIPT_NOTE_CREATE", "/inventory/receipt-note/new");
  const { purpose, source, sr } = await searchParams;
  const can = receiptNoteAbilities(actor.permissions);
  const preset = Number(source ?? sr) || null;
  if (purpose === SALES_RETURN) {
    // A key per purpose and source: changing them only changes the URL, so the form must start afresh.
    return <ReceiptNoteForm key={`${SALES_RETURN}-${preset}`} purpose={SALES_RETURN} mode="new" note={null} options={await returnReceiptOptions()} can={can} presetSourceId={preset} />;
  }
  if (purpose === RETURN_REDELIVERY) {
    return <ReceiptNoteForm key={`${RETURN_REDELIVERY}-${preset}`} purpose={RETURN_REDELIVERY} mode="new" note={null} options={await redeliveryReceiptOptions()} can={can} presetSourceId={preset} />;
  }
  return <ReceiptNoteForm key={`purchase_receipt-${preset}`} purpose="purchase_receipt" mode="new" note={null} options={await receiptNoteOptions()} can={can} presetSourceId={preset} />;
}
