import { ProdDocList } from "@/components/production/production-doc-list";
import { requirePermission } from "@/lib/erp/auth";
import { unitIdsOf } from "@/lib/erp/production-access";
import { listPackings } from "@/lib/erp/production-packing";
import { PACKING_PATH, PACKING_WORKFLOW } from "@/lib/erp/production-execution-workflow";

export const dynamic = "force-dynamic";

export default async function Page() {
  const actor = await requirePermission("PRODUCTION_PACKING_VIEW", PACKING_PATH);
  const own = await unitIdsOf(actor);
  const rows = await listPackings(own);
  return (
    <ProdDocList
      crumb="Dokumen"
      title="Packing"
      icon="box"
      sub={own ? "Dokumen dari Unit yang ditugaskan ke Anda. Dibuat di sini atau dari Workspace Unit." : "Dibuat di sini atau dari Workspace Unit."}
      path={PACKING_PATH}
      rows={rows.map((r) => ({ id: r.id, no: r.no, date: r.date, status: r.status, places: [{ label: r.unitLabel, name: r.unitName }], lines: r.lines, grams: r.grams, value: null }))}
      placeColumns={["Unit"]}
      canCreate={PACKING_WORKFLOW.abilities(actor.permissions).create}
      emptyText="Packing membuat barang jadi dari barang di proses Packing; tiap baris satu No. Stok barang jadi."
    />
  );
}
