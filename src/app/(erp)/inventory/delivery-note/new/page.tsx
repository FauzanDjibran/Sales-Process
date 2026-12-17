import { DeliveryNoteForm } from "@/components/inventory/delivery-note-form";
import { requirePermission } from "@/lib/erp/auth";
import { ReturnNoteForm } from "@/components/inventory/return-note-form";
import { RedeliveryNoteForm } from "@/components/inventory/redelivery-note-form";
import { deliveryNoteOptions, redeliveryNoteOptions, returnNoteOptions } from "@/lib/erp/delivery-note";
import { deliveryNoteAbilities } from "@/lib/erp/delivery-note-workflow";

export const dynamic = "force-dynamic";

/** A new Delivery Note — with `?do=<id>`, started from that Delivery Order's page. */
export default async function Page({ searchParams }: { searchParams: Promise<{ do?: string; purpose?: string; source?: string }> }) {
  const actor = await requirePermission("DELIVERY_NOTE_CREATE", "/inventory/delivery-note/new");
  const { do: doId, purpose, source } = await searchParams;
  if (purpose === "return_redelivery") {
    return <RedeliveryNoteForm mode="new" note={null} options={await redeliveryNoteOptions()} can={deliveryNoteAbilities(actor.permissions)} presetSourceId={Number(source) || null} />;
  }
  if (purpose === "purchase_return") {
    return <ReturnNoteForm mode="new" note={null} options={await returnNoteOptions()} can={deliveryNoteAbilities(actor.permissions)} presetReturnId={Number(source) || null} />;
  }
  return (
    <DeliveryNoteForm
      mode="new"
      note={null}
      options={await deliveryNoteOptions()}
      can={deliveryNoteAbilities(actor.permissions)}
      presetDeliveryOrderId={Number(doId) || null}
    />
  );
}
