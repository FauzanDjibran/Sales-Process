import { notFound } from "next/navigation";
import { PurchaseCreditNoteForm } from "@/components/finance/purchase-credit-note-form";
import { RecordHistoryCard } from "@/components/ui/record-history-card";
import { requirePermission } from "@/lib/erp/auth";
import { getPurchaseCreditNote, purchaseCreditNoteOptions } from "@/lib/erp/ap-credit-note";
import { applicationsOfPurchaseCreditNote } from "@/lib/erp/ap-credit-application";
import { purchaseInvoiceNumbersByIds } from "@/lib/erp/ap-invoice";
import type { CreditUsage } from "@/components/finance/credit-usage-card";
import { settlementsOfDocument } from "@/lib/erp/cash-bank-tx";
import { purchaseCreditNoteAbilities } from "@/lib/erp/ap-credit-note-workflow";

export const dynamic = "force-dynamic";

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const actor = await requirePermission("PURCHASE_CREDIT_NOTE_VIEW", "/finance/invoice/purchase-credit-note");
  const note = await getPurchaseCreditNote(Number(id));
  if (!note) notFound();
  // What used the credit, composed here from the modules that own it (§3.1).
  const [{ decisions }, applied, refunds] = await Promise.all([
    purchaseCreditNoteOptions({ id: note.id, decisionId: Number(note.header.return_decision_id) }),
    note.status === "Posted" ? applicationsOfPurchaseCreditNote(note.id) : Promise.resolve([]),
    note.status === "Posted" ? settlementsOfDocument("fin_ap_credit_note", note.id) : Promise.resolve([]),
  ]);
  const invoiceNos = await purchaseInvoiceNumbersByIds(applied.map((a) => a.invoiceId));
  const usage: CreditUsage[] = [
    ...applied.map((a) => ({
      key: `a${a.id}-${a.invoiceId}`,
      date: a.date,
      no: a.applicationNo,
      href: `/finance/invoice/purchase-credit-application/${a.id}`,
      kind: "Penerapan Kredit" as const,
      target: { no: invoiceNos.get(a.invoiceId) ?? "", href: `/finance/invoice/purchase/${a.invoiceId}` },
      status: a.status,
      amount: a.amount,
    })),
    ...refunds.map((r) => ({
      key: `r${r.id}`,
      date: r.date,
      no: r.txNo,
      href: `/finance/cash-bank/receipt/${r.id}`,
      kind: "Pengembalian Dana" as const,
      target: null,
      status: r.status,
      amount: r.settled,
    })),
  ].sort((x, y) => (x.date === y.date ? x.no.localeCompare(y.no) : y.date.localeCompare(x.date)));
  return (
    <>
      <PurchaseCreditNoteForm mode="view" note={note} decisions={decisions} can={purchaseCreditNoteAbilities(actor.permissions)} usage={usage} />
      <RecordHistoryCard entityKey="fin_ap_credit_note" rowId={note.id} />
    </>
  );
}
