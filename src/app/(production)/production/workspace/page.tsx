import { redirect } from "next/navigation";
import { Icon } from "@/components/icon";
import { UnitCards } from "@/components/production/unit-cards";
import { requirePermission } from "@/lib/erp/auth";
import { unitIdsOf } from "@/lib/erp/production-access";
import { unitCards } from "@/lib/erp/production-workspace";

export const dynamic = "force-dynamic";

/** One door to every Unit; adding a Unit adds a card, never a menu. */
export default async function Page() {
  const actor = await requirePermission("PRODUCTION_UNIT_VIEW", "/production/workspace");
  // Only the Units assigned on the User form, unless PRODUCTION_UNIT_ALL (P260).
  const own = await unitIdsOf(actor);
  const data = await unitCards(own);
  // A user with exactly one Unit goes straight to it (production_app_plan.md §3.3).
  if (own && data.units.length === 1) redirect(`/production/workspace/${encodeURIComponent(data.units[0].label)}`);

  return (
    <>
      <div className="ph">
        <div className="crumb">
          <span>Pengerjaan</span>
          <span>/</span>
          <span className="cur">Workspace Unit</span>
        </div>
        <div className="ph-row">
          <h1>
            <span className="ph-ico">
              <Icon name="layers" size={16} />
            </span>
            Workspace Unit
          </h1>
        </div>
        <p className="ph-sub">{own ? "Unit yang ditugaskan ke Anda." : "Pilih Unit untuk bekerja."}</p>
      </div>
      <UnitCards data={data} own={own !== null} />
    </>
  );
}
