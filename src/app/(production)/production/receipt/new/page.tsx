import { notFound } from "next/navigation";
import { HandoverView } from "@/components/production/handover-view";
import { ProductionReceiptForm } from "@/components/production/production-receipt-form";
import { requirePermission } from "@/lib/erp/auth";
import { requireUnit } from "@/lib/erp/production-access";
import { getShipment } from "@/lib/erp/production-receipt";
import { PRODUCTION_RECEIPT_PATH, PRODUCTION_RECEIPT_PURPOSES } from "@/lib/erp/production-handover-shape";
import { isoDay } from "@/lib/erp/production-doc";

export const dynamic = "force-dynamic";

/** Buat Production Receipt (P341 C-4): one waiting shipment, chosen in the Workspace's Penerimaan, taken whole. */
export default async function Page({ searchParams }: { searchParams: Promise<{ source?: string }> }) {
  const actor = await requirePermission("PRODUCTION_RECEIPT_RECEIVE", PRODUCTION_RECEIPT_PATH);
  const shipment = await getShipment(Number((await searchParams).source) || 0);
  if (!shipment) notFound();
  await requireUnit(actor, shipment.unitId);
  return (
    <>
      <HandoverView
        doc={{ no: shipment.no, status: "Waiting", unitLabel: shipment.unitLabel, warehouseName: shipment.warehouseName, date: shipment.date, receivedAt: null, note: shipment.note, items: shipment.lines }}
        title="Production Receipt"
        icon="down"
        base={PRODUCTION_RECEIPT_PATH}
        purpose={PRODUCTION_RECEIPT_PURPOSES[shipment.purpose]}
        statusText={{ Waiting: "Menunggu Diterima" }}
        badge={{ Waiting: "s-info" }}
        warehouseLabel="Dari Gudang"
      />
      <ProductionReceiptForm sourceId={shipment.id} shipmentNo={shipment.no} from={shipment.warehouseName} sentDate={shipment.date} today={isoDay(new Date())} unitLabel={shipment.unitLabel} />
    </>
  );
}
