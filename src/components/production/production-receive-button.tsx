"use client";

import { useState } from "react";
import { Icon } from "@/components/icon";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { useToast } from "@/components/ui/toast";
import { cancelProductionReceiptAction, receiveProductionReceiptAction } from "@/app/actions/production-handover";

/** Terima: the Unit takes in what the warehouse sent, and it enters Persiapan (P317). */
export function ProductionReceiveButton({ id, subject, from, small = false }: { id: number; subject: string; from: string; small?: boolean }) {
  const toast = useToast();
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);

  async function run() {
    setBusy(true);
    const result = await receiveProductionReceiptAction(id);
    setBusy(false);
    setAsking(false);
    if (!result.ok) return toast("Tidak dapat diterima", result.errors._form ?? "Periksa kembali.", "err");
    toast(result.message, subject, "ok");
  }

  return (
    <>
      <button className={small ? "btn sm primary" : "btn primary"} onClick={() => setAsking(true)}>
        <Icon name="check" size={small ? 13 : 15} /> Terima
      </button>
      <ConfirmDialog
        open={asking}
        icon="check"
        tone="ok"
        title="Terima Production Receipt"
        subject={subject}
        body={`Barang dari ${from} masuk ke Persiapan unit ini. Dokumen yang sudah diterima tidak dapat dibatalkan.`}
        confirmLabel="Ya, Terima"
        busy={busy}
        onConfirm={run}
        onCancel={() => setAsking(false)}
      />
    </>
  );
}

/** Batalkan a Draft: the shipment waits again for a new Production Receipt (P341). */
export function ProductionReceiptCancelButton({ id, subject }: { id: number; subject: string }) {
  const toast = useToast();
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [reason, setReason] = useState("");

  async function run() {
    setBusy(true);
    const result = await cancelProductionReceiptAction(id, reason);
    setBusy(false);
    if (!result.ok) return toast("Tidak dapat dibatalkan", Object.values(result.errors)[0] ?? "Periksa kembali.", "err");
    setAsking(false);
    toast(result.message, subject, "ok");
  }

  return (
    <>
      <button className="btn danger" onClick={() => setAsking(true)}>
        <Icon name="block" size={15} /> Batalkan
      </button>
      <ConfirmDialog
        open={asking}
        icon="block"
        tone="danger"
        title="Batalkan Production Receipt"
        subject={subject}
        body="Draft ini dibatalkan dan kirimannya menunggu lagi di Penerimaan."
        confirmLabel="Ya, Batalkan"
        confirmTone="solid-danger"
        busy={busy}
        confirmDisabled={!reason.trim()}
        onConfirm={run}
        onCancel={() => setAsking(false)}
      >
        <input className="inp" value={reason} placeholder="Alasan pembatalan…" onChange={(e) => setReason(e.target.value)} />
      </ConfirmDialog>
    </>
  );
}
