import { notFound } from "next/navigation";
import { PermitRequestForm } from "@/components/sales/permit-request-form";
import { PermitRequestLinksCard, type PermitLink } from "@/components/sales/permit-request-links";
import { RecordHistoryCard } from "@/components/ui/record-history-card";
import { requirePermission } from "@/lib/erp/auth";
import { getPermitRequest, permitRequestOptions } from "@/lib/erp/permit-request";
import { permitRequestAbilities } from "@/lib/erp/permit-request-workflow";
import { permitAdvancesOfRequest } from "@/lib/erp/permit-advance";
import { permitCostPayments } from "@/lib/erp/cash-payment";
import { permitInvoiceOfRequest } from "@/lib/erp/permit-invoice";
import { realizationsOfRequest } from "@/lib/erp/permit-realization";

export const dynamic = "force-dynamic";

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const actor = await requirePermission("PERMIT_REQUEST_VIEW", "/sales/permit");
  const [request, options] = await Promise.all([getPermitRequest(Number(id)), permitRequestOptions()]);
  if (!request) notFound();
  // The flow's other documents belong to other modules; this page composes them.
  const [advances, realizations, invoice] = await Promise.all([
    permitAdvancesOfRequest(request.id),
    realizationsOfRequest(request.id),
    permitInvoiceOfRequest(request.id),
  ]);
  // Biaya Perizinan pays its Realisasi (P397 RZ13), so the payments are read through them.
  const costs = await permitCostPayments(realizations.map((r) => r.id));
  const links: PermitLink[] = [
    ...advances.map((a) => ({ kind: "advance" as const, id: a.id, no: a.advanceNo, status: a.status, amount: a.total, paid: a.paid })),
    ...realizations.map((r) => ({ kind: "realization" as const, id: r.id, no: r.realizationNo, date: r.date, status: r.status, amount: r.total })),
    ...costs.map((p) => ({ kind: "cost" as const, id: p.id, no: p.txNo, date: p.date, status: p.status, amount: p.settled })),
    ...(invoice ? [{ kind: "invoice" as const, id: invoice.id, no: invoice.invoiceNo, date: invoice.date, status: invoice.status, amount: invoice.total, paid: invoice.paid }] : []),
  ];
  return (
    <>
      <PermitRequestForm
        mode="view"
        request={request}
        options={options}
        can={permitRequestAbilities(actor.permissions)}
        // What issued Realisasi did of each line, and their Tambahan (RZ5); composed here from the realisation module.
        realized={realizations.filter((r) => r.status === "Issued").flatMap((r) => r.lines.map((l) => ({ ...l, realizationNo: r.realizationNo, realizationId: r.id })))}
        extraTabs={
          request.status !== "Draft" && request.status !== "Submitted"
            ? [{ key: "links", label: "Dokumen Terkait", icon: "link", count: links.length, content: <PermitRequestLinksCard links={links} /> }]
            : []
        }
      />
      <RecordHistoryCard entityKey="sal_permit_request" rowId={request.id} />
    </>
  );
}
