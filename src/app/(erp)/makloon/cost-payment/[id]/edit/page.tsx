import { notFound, redirect } from "next/navigation";
import { MakloonCostPaymentForm } from "@/components/makloon/makloon-cost-payment-form";
import { RecordHistoryCard } from "@/components/ui/record-history-card";
import { requirePermission } from "@/lib/erp/auth";
import { getMakloonCostPayment, makloonCostPaymentOptions } from "@/lib/erp/makloon-cost-payment";
import { MAKLOON_DOC, makloonDocAbilities, makloonDocIsEditable } from "@/lib/erp/makloon-doc-workflow";

export const dynamic = "force-dynamic";

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const actor = await requirePermission(MAKLOON_DOC["cost-payment"].permissions.edit, `/makloon/cost-payment/${id}/edit`);
  const doc = await getMakloonCostPayment(Number(id));
  if (!doc) notFound();
  if (!makloonDocIsEditable(doc.status)) redirect(`/makloon/cost-payment/${doc.id}`);
  return (
    <>
      <MakloonCostPaymentForm mode="edit" doc={doc} options={await makloonCostPaymentOptions({ cashBank: doc.header.cash_bank_id!, types: doc.lines.flatMap((l) => (l.cost_type_id ? [l.cost_type_id] : [])) })} can={makloonDocAbilities("cost-payment", actor.permissions)} />
      <RecordHistoryCard entityKey="mkl_cost_payment" rowId={doc.id} />
    </>
  );
}
