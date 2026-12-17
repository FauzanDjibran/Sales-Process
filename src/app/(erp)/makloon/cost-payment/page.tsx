import { MakloonCostPaymentList } from "@/components/makloon/makloon-lists";
import { requirePermission } from "@/lib/erp/auth";
import { cashBookSummary } from "@/lib/erp/cash-bank";
import { listMakloonCostPayments } from "@/lib/erp/makloon-cost-payment";
import { MAKLOON_DOC, makloonDocAbilities } from "@/lib/erp/makloon-doc-workflow";

export const dynamic = "force-dynamic";

export default async function Page() {
  const actor = await requirePermission(MAKLOON_DOC["cost-payment"].permissions.view, "/makloon/cost-payment");
  const [rows, cash] = await Promise.all([listMakloonCostPayments(), cashBookSummary()]);
  return <MakloonCostPaymentList rows={rows} cash={cash} can={makloonDocAbilities("cost-payment", actor.permissions)} />;
}
