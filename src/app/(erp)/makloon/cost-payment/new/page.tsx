import { MakloonCostPaymentForm } from "@/components/makloon/makloon-cost-payment-form";
import { requirePermission } from "@/lib/erp/auth";
import { makloonCostPaymentOptions } from "@/lib/erp/makloon-cost-payment";
import { MAKLOON_DOC, makloonDocAbilities } from "@/lib/erp/makloon-doc-workflow";

export const dynamic = "force-dynamic";

export default async function Page() {
  const actor = await requirePermission(MAKLOON_DOC["cost-payment"].permissions.create, "/makloon/cost-payment/new");
  return <MakloonCostPaymentForm mode="new" doc={null} options={await makloonCostPaymentOptions()} can={makloonDocAbilities("cost-payment", actor.permissions)} />;
}
