import { CreditNoteList } from "@/components/finance/credit-note-list";
import { requirePermission } from "@/lib/erp/auth";
import { QueueTiles } from "@/components/ui/queue-tile";
import { creditNoteOptions, listCreditNotes } from "@/lib/erp/ar-credit-note";
import { decisionCreditTile } from "@/lib/erp/sales-overview";
import { creditNoteAbilities } from "@/lib/erp/ar-credit-note-workflow";

export const dynamic = "force-dynamic";

/** The Credit Note Penjualan register (P292), with the decisions waiting for one (SR41). */
export default async function Page() {
  const actor = await requirePermission("SALES_CREDIT_NOTE_VIEW", "/finance/invoice/credit-note");
  const [rows, { decisions }] = await Promise.all([listCreditNotes(), creditNoteOptions()]);
  return (
    <CreditNoteList rows={rows} can={creditNoteAbilities(actor.permissions)} banner={<QueueTiles tiles={[decisionCreditTile(decisions, "Ganti Uang, Belum Dibuat Credit Note")]} />} />
  );
}
