"use client";

import { useState } from "react";
import { Icon } from "@/components/icon";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { useToast } from "@/components/ui/toast";
import { finishJobOrderAction } from "@/app/actions/production-job-order";
import { todayIso } from "@/lib/format";

/** Selesai of one Job Order line (P374): its output moves on, gram and value unchanged. */
export function JobOrderFinish({ bucketId, jobNo }: { bucketId: number; jobNo: string }) {
  const toast = useToast();
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  async function run() {
    setBusy(true);
    const r = await finishJobOrderAction([bucketId], todayIso());
    setBusy(false);
    setAsking(false);
    if (!r.ok) return toast("Belum bisa", Object.values(r.errors)[0] ?? "Periksa kembali.", "err");
    toast("Job selesai", r.message, "ok");
  }
  return (
    <>
      <button className="btn sm" onClick={() => setAsking(true)}>
        <Icon name="check" size={14} /> Selesai
      </button>
      <ConfirmDialog open={asking} icon="check" tone="brand" title="Selesaikan Job ini?" subject={jobNo} body="Job masuk tahap berikutnya; gram dan nilai tetap." confirmLabel="Ya, Selesai" busy={busy} onConfirm={run} onCancel={() => setAsking(false)} />
    </>
  );
}
