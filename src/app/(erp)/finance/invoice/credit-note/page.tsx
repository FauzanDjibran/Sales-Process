import { CreditNoteList } from "@/components/finance/credit-note-list";
import { requirePermission } from "@/lib/erp/auth";
import { listCreditNotes } from "@/lib/erp/ar-credit-note";
import { creditNoteAbilities } from "@/lib/erp/ar-credit-note-workflow";
import { QueueTiles } from "@/components/ui/queue-tile";
import { returnCreditTile, returnsToCredit } from "@/lib/erp/sales-overview";

export const dynamic = "force-dynamic";

/** The Credit Note Penjualan register (P292), with returned goods not yet credited (P402). */
export default async function Page() {
  const actor = await requirePermission("SALES_CREDIT_NOTE_VIEW", "/finance/invoice/credit-note");
  const [rows, waiting] = await Promise.all([listCreditNotes(), returnsToCredit()]);
  return <CreditNoteList rows={rows} can={creditNoteAbilities(actor.permissions)} banner={<QueueTiles tiles={[returnCreditTile(waiting, "Retur Diterima, Belum Dikredit")]} />} />;
}
