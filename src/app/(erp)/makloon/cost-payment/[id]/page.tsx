import { notFound } from "next/navigation";
import { MakloonCostPaymentForm } from "@/components/makloon/makloon-cost-payment-form";
import { RecordHistoryCard } from "@/components/ui/record-history-card";
import { requirePermission } from "@/lib/erp/auth";
import { getMakloonCostPayment, makloonCostPaymentOptions } from "@/lib/erp/makloon-cost-payment";
import { MAKLOON_DOC, makloonDocAbilities } from "@/lib/erp/makloon-doc-workflow";

export const dynamic = "force-dynamic";

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const actor = await requirePermission(MAKLOON_DOC["cost-payment"].permissions.view, `/makloon/cost-payment/${id}`);
  const doc = await getMakloonCostPayment(Number(id));
  if (!doc) notFound();
  return (
    <>
      <MakloonCostPaymentForm key={doc.status} mode="view" doc={doc} options={await makloonCostPaymentOptions({ cashBank: doc.header.cash_bank_id!, types: doc.lines.flatMap((l) => (l.cost_type_id ? [l.cost_type_id] : [])) })} can={makloonDocAbilities("cost-payment", actor.permissions)} />
      <RecordHistoryCard entityKey="mkl_cost_payment" rowId={doc.id} />
    </>
  );
}
