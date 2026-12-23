import { notFound } from "next/navigation";
import { ReturnDecisionForm } from "@/components/sales/return-decision-form";
import { RecordHistoryCard } from "@/components/ui/record-history-card";
import { ReturnDecisionLinksCard, type DecisionLink } from "@/components/sales/return-decision-links";
import { creditedOnReceiptLines, decisionCreditNotes } from "@/lib/erp/ar-credit-note";
import { requirePermission } from "@/lib/erp/auth";
import { decisionDeliveryNotes } from "@/lib/erp/delivery-note";
import { getReturnDecision, returnDecisionOptions } from "@/lib/erp/return-decision";
import { returnDecisionAbilities } from "@/lib/erp/return-decision-workflow";

export const dynamic = "force-dynamic";

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const actor = await requirePermission("SALES_RETURN_DECISION_VIEW", "/sales/return-decision");
  const doc = await getReturnDecision(Number(id));
  if (!doc) notFound();
  const { receipts } = await returnDecisionOptions(creditedOnReceiptLines, doc);
  // What carries it out, listed by the modules that own it (§3.1).
  const runs = doc.status === "Open" || doc.status === "Closed";
  const [credits, notes] = await Promise.all([
    runs && actor.permissions.has("SALES_CREDIT_NOTE_VIEW") ? decisionCreditNotes(doc.id) : [],
    runs && actor.permissions.has("DELIVERY_NOTE_VIEW") ? decisionDeliveryNotes(doc.id) : [],
  ]);
  const links: DecisionLink[] = [
    ...credits.map((c) => ({ kind: "credit" as const, id: c.id, no: c.creditNo, date: c.creditDate, status: c.status })),
    ...notes.map((n) => ({ kind: "delivery" as const, id: n.id, no: n.dnNo, date: n.dnDate, status: n.status })),
  ];
  return (
    <>
      <ReturnDecisionForm
        mode="view"
        doc={doc}
        receipts={receipts}
        can={returnDecisionAbilities(actor.permissions)}
        extraTabs={runs ? [{ key: "links", label: "Dokumen Terkait", icon: "link", count: links.length, content: <ReturnDecisionLinksCard links={links} /> }] : []}
      />
      <RecordHistoryCard entityKey="sal_return_decision" rowId={doc.id} />
    </>
  );
}
