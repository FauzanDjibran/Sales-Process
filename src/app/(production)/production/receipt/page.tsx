import { HandoverList } from "@/components/production/handover-list";
import { requirePermission } from "@/lib/erp/auth";
import { unitIdsOf } from "@/lib/erp/production-access";
import { listProductionReceipts } from "@/lib/erp/production-receipt";
import { PRODUCTION_RECEIPT_PATH, PRODUCTION_RECEIPT_PURPOSES, PRODUCTION_RECEIPT_STATUS_BADGE, PRODUCTION_RECEIPT_STATUS_TEXT } from "@/lib/erp/production-handover-shape";

export const dynamic = "force-dynamic";

/** The Production Receipt register (P317, P341), narrowed to the user's Units (P260). */
export default async function Page() {
  const actor = await requirePermission("PRODUCTION_RECEIPT_VIEW", PRODUCTION_RECEIPT_PATH);
  const rows = await listProductionReceipts(await unitIdsOf(actor));
  return (
    <HandoverList
      title="Production Receipt"
      sub="Barang yang dikirim gudang ke Unit, diterima dari Stock Issue yang masih dalam perjalanan."
      icon="down"
      base={PRODUCTION_RECEIPT_PATH}
      statusText={PRODUCTION_RECEIPT_STATUS_TEXT}
      badge={PRODUCTION_RECEIPT_STATUS_BADGE}
      warehouseHead="Dari Gudang"
      create={actor.permissions.has("PRODUCTION_RECEIPT_RECEIVE") ? { href: `${PRODUCTION_RECEIPT_PATH}/new`, label: "Buat Production Receipt" } : undefined}
      rows={rows.map((r) => ({ ...r, purpose: PRODUCTION_RECEIPT_PURPOSES[r.purpose] }))}
    />
  );
}
