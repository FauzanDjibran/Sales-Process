import { ProdDocList } from "@/components/production/production-doc-list";
import { requirePermission } from "@/lib/erp/auth";
import { unitIdsOf } from "@/lib/erp/production-access";
import { listMixings } from "@/lib/erp/production-mixing";
import { MIXING_PATH, MIXING_WORKFLOW } from "@/lib/erp/production-execution-workflow";

export const dynamic = "force-dynamic";

export default async function Page() {
  const actor = await requirePermission("PRODUCTION_MIXING_VIEW", MIXING_PATH);
  const own = await unitIdsOf(actor);
  const rows = await listMixings(own);
  return (
    <ProdDocList
      crumb="Dokumen"
      title="Mixing"
      icon="layers"
      sub={own ? "Dokumen dari Unit yang ditugaskan ke Anda. Dibuat di sini atau dari Workspace Unit." : "Dibuat di sini atau dari Workspace Unit."}
      path={MIXING_PATH}
      rows={rows.map((r) => ({ id: r.id, no: r.no, date: r.date, status: r.status, places: [{ label: r.unitLabel, name: r.unitName }], partai: r.partaiNo, lines: r.lines, grams: r.grams, value: null }))}
      placeColumns={["Unit"]}
      canCreate={MIXING_WORKFLOW.abilities(actor.permissions).create}
      emptyText="Mixing mencampur barang satu partai di proses Mixing menjadi No. Stok baru yang menunggu Job Order."
    />
  );
}
