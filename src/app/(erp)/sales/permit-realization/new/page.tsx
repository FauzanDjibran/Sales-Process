import { PermitRealizationForm } from "@/components/sales/permit-realization-form";
import { requirePermission } from "@/lib/erp/auth";
import { permitRealizationOptions } from "@/lib/erp/permit-realization";
import { permitRealizationAbilities } from "@/lib/erp/permit-realization-workflow";
import { permitRequestOptions } from "@/lib/erp/permit-request";

export const dynamic = "force-dynamic";

/** A new Realisasi; choosing its Pengajuan reloads the page on `?pz=` (RZ7). */
export default async function Page({ searchParams }: { searchParams: Promise<{ pz?: string }> }) {
  const { pz } = await searchParams;
  const actor = await requirePermission("PERMIT_REALIZATION_CREATE", "/sales/permit-realization/new");
  const [sources, options] = await Promise.all([permitRealizationOptions(), permitRequestOptions()]);
  const selectedId = sources.some((s) => s.id === Number(pz)) ? Number(pz) : null;
  return (
    <PermitRealizationForm
      key={selectedId ?? "none"}
      mode="new"
      realization={null}
      sources={sources}
      selectedId={selectedId}
      permitTypes={options.permitTypes}
      can={permitRealizationAbilities(actor.permissions)}
    />
  );
}
