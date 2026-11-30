"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Icon } from "@/components/icon";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { DateInput } from "@/components/ui/date-input";
import { Field, FormBody, FormRow, FormSection } from "@/components/ui/form";
import { useToast } from "@/components/ui/toast";
import { createProductionReceiptAction } from "@/app/actions/production-handover";
import { PRODUCTION_RECEIPT_PATH } from "@/lib/erp/production-handover-shape";

/**
 * Buat Production Receipt (P341 C-4): the Unit takes one waiting shipment, whole. Simpan
 * keeps a Draft; Simpan & Terima puts the goods in Persiapan at once.
 */
export function ProductionReceiptForm({ sourceId, shipmentNo, from, sentDate, today, unitLabel }: { sourceId: number; shipmentNo: string; from: string; sentDate: string; today: string; unitLabel: string }) {
  const router = useRouter();
  const toast = useToast();
  const [date, setDate] = useState(today < sentDate ? sentDate : today);
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);

  async function save(receive: boolean) {
    setBusy(true);
    const r = await createProductionReceiptAction({ source_id: sourceId, receipt_date: date, note }, receive);
    setBusy(false);
    setAsking(false);
    if (!r.ok) {
      setError(Object.values(r.errors)[0] ?? "Periksa kembali.");
      return toast("Tidak dapat disimpan", Object.values(r.errors)[0] ?? "Periksa kembali.", "err");
    }
    toast(receive ? "Barang diterima di Unit" : "Draft disimpan", r.no, "ok");
    router.push(receive ? `/production/workspace/${encodeURIComponent(unitLabel)}?tab=masuk` : `${PRODUCTION_RECEIPT_PATH}/${r.id}`);
  }

  return (
    <div className="card" style={{ marginTop: 14 }}>
      <div className="card-h">
        <span className="ci">
          <Icon name="down" size={15} />
        </span>
        <div className="ct">
          <h3>Production Receipt</h3>
          <p>Kiriman {shipmentNo} diterima utuh.</p>
        </div>
      </div>
      <FormBody>
        <FormSection>
          <FormRow>
            <Field label="Tanggal Terima" span={4} required error={error ?? undefined}>
              <DateInput value={date} invalid={Boolean(error)} onChange={setDate} />
            </Field>
            <Field label="Catatan" span={8}>
              <input className="inp" value={note} placeholder="Keterangan tambahan (opsional)…" onChange={(e) => setNote(e.target.value)} />
            </Field>
          </FormRow>
        </FormSection>
      </FormBody>
      <div className="cardfoot" style={{ gap: 8 }}>
        <button className="btn" disabled={busy} onClick={() => save(false)}>
          Simpan Draft
        </button>
        <button className="btn primary" disabled={busy} onClick={() => setAsking(true)}>
          <Icon name="check" size={15} /> Simpan & Terima
        </button>
      </div>
      <ConfirmDialog
        open={asking}
        icon="check"
        tone="ok"
        title="Terima Production Receipt"
        subject={shipmentNo}
        body={`Barang dari ${from} masuk ke Persiapan unit ini. Dokumen yang sudah diterima tidak dapat dibatalkan.`}
        confirmLabel="Ya, Terima"
        busy={busy}
        onConfirm={() => save(true)}
        onCancel={() => setAsking(false)}
      />
    </div>
  );
}
