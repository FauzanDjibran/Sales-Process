import { PurchaseCreditNoteList } from "@/components/finance/purchase-credit-note-list";
import { requirePermission } from "@/lib/erp/auth";
import { QueueTiles } from "@/components/ui/queue-tile";
import { purchaseDecisionCreditTile } from "@/lib/erp/purchasing-overview";
import { listPurchaseCreditNotes, purchaseCreditNoteOptions } from "@/lib/erp/ap-credit-note";
import { purchaseCreditNoteAbilities } from "@/lib/erp/ap-credit-note-workflow";

export const dynamic = "force-dynamic";

/** The Credit Note Pembelian register (P393), with the decisions waiting for one (P423). */
export default async function Page() {
  const actor = await requirePermission("PURCHASE_CREDIT_NOTE_VIEW", "/finance/invoice/purchase-credit-note");
  const [rows, { decisions }] = await Promise.all([listPurchaseCreditNotes(), purchaseCreditNoteOptions()]);
  return (
    <PurchaseCreditNoteList
      rows={rows}
      can={purchaseCreditNoteAbilities(actor.permissions)}
      banner={<QueueTiles tiles={[purchaseDecisionCreditTile(decisions, "Ganti Uang, Belum Dibuat Credit Note")]} />}
    />
  );
}
