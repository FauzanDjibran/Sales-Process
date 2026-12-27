import { notFound } from "next/navigation";
import { ReturnDecisionForm } from "@/components/sales/return-decision-form";
import { ReturnDecisionLinksCard, type DecisionLink } from "@/components/sales/return-decision-links";
import { decisionNoteAsSource, purchaseDecisionAsView } from "@/components/sales/return-decision-side";
import { RecordHistoryCard } from "@/components/ui/record-history-card";
import { purchaseDecisionCreditNotes } from "@/lib/erp/ap-credit-note";
import { requirePermission } from "@/lib/erp/auth";
import { getPurchaseReturnDecision, purchaseReturnDecisionOptions } from "@/lib/erp/purchase-return-decision";
import { purchaseDecisionReceipts } from "@/lib/erp/receipt-note";
import { returnDecisionAbilities } from "@/lib/erp/return-decision-workflow";

export const dynamic = "force-dynamic";

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const actor = await requirePermission("PURCHASE_RETURN_DECISION_VIEW", "/purchasing/return-decision");
  const doc = await getPurchaseReturnDecision(Number(id));
  if (!doc) notFound();
  const { notes } = await purchaseReturnDecisionOptions(doc);
  // What carries it out, listed by the modules that own it (§3.1).
  const runs = doc.status === "Open" || doc.status === "Closed";
  const [credits, receipts] = await Promise.all([
    runs && actor.permissions.has("PURCHASE_CREDIT_NOTE_VIEW") ? purchaseDecisionCreditNotes(doc.id) : [],
    runs && actor.permissions.has("RECEIPT_NOTE_VIEW") ? purchaseDecisionReceipts(doc.id) : [],
  ]);
  const links: DecisionLink[] = [
    ...credits.map((c) => ({ kind: "purchase-credit" as const, id: c.id, no: c.creditNo, date: c.creditDate, status: c.status })),
    ...receipts.map((n) => ({ kind: "receipt" as const, id: n.id, no: n.rnNo, date: n.rnDate, status: n.status })),
  ];
  return (
    <>
      <ReturnDecisionForm
        side="purchase"
        mode="view"
        doc={purchaseDecisionAsView(doc)}
        receipts={notes.map(decisionNoteAsSource)}
        can={returnDecisionAbilities(actor.permissions, "PURCHASE")}
        extraTabs={runs ? [{ key: "links", label: "Dokumen Terkait", icon: "link", count: links.length, content: <ReturnDecisionLinksCard side="purchase" links={links} /> }] : []}
      />
      <RecordHistoryCard entityKey="pur_return_decision" rowId={doc.id} />
    </>
  );
}
