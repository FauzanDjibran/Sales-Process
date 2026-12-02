import { AdvanceForm } from "@/components/finance/advance-form";
import { requirePermission } from "@/lib/erp/auth";
import { salesAdvanceOptions } from "@/lib/erp/ar-advance";
import { salesAdvanceAbilities } from "@/lib/erp/ar-advance-workflow";

export const dynamic = "force-dynamic";

/** A new advance bill, drawn from a confirmed PO Customer (P54); its form chooses Uang Muka or Proforma Invoice (P361). */
export default async function Page() {
  const actor = await requirePermission("SALES_ADVANCE_CREATE", "/finance/advance/sales/new");
  return (
    <AdvanceForm
      mode="new"
      advance={null}
      options={await salesAdvanceOptions()}
      can={salesAdvanceAbilities(actor.permissions)}
    />
  );
}
