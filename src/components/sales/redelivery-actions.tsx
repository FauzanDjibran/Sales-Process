"use client";

import { useState } from "react";
import Link from "next/link";
import { Icon } from "@/components/icon";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Field } from "@/components/ui/form";
import { useToast } from "@/components/ui/toast";
import { transitionRedeliveryAction } from "@/app/actions/sales-redelivery";
import { headerButtonClass, orderForHeader, type ActionTone } from "@/lib/erp/header-actions";
import {
  REDELIVERY_TRANSITIONS,
  availableRedeliveryActions,
  redeliveryIsEditable,
  type RedeliveryAbilities,
  type RedeliveryAction,
  type RedeliveryStatus,
} from "@/lib/erp/sales-redelivery-workflow";
import { useInitialAction } from "@/components/ui/save-buttons";

/** Why a final or waiting order offers no button, for the lock chip. */
const LOCK_TEXT: Partial<Record<RedeliveryStatus, string>> = {
  Closed: "Pengajuan ditutup",
  Rejected: "Pengajuan ditolak",
  Submitted: "Menunggu persetujuan",
  Cancelled: "Pengajuan dibatalkan",
};

/**
 * A Pengajuan Pengiriman Kembali's lifecycle as buttons in the page header: Ubah (Draft
 * only), Ajukan, Setujui, Tolak, Batalkan and Tutup (P402). What is
 * offered comes from the transition table, so this can never offer a step the
 * Server Action would refuse. Ordered danger → neutral → primary in the markup.
 */
export function RedeliveryActions({
  id,
  subject,
  status,
  can,
}: {
  id: number;
  subject: string;
  status: RedeliveryStatus;
  can: RedeliveryAbilities;
}) {
  const toast = useToast();
  const [confirm, setConfirm] = useState<RedeliveryAction | null>(useInitialAction<RedeliveryAction>(availableRedeliveryActions(status, can)));
  const [reason, setReason] = useState("");
  const [reasonError, setReasonError] = useState("");
  const [busy, setBusy] = useState(false);

  const run = async (action: RedeliveryAction) => {
    if (REDELIVERY_TRANSITIONS[action].reason && !reason.trim()) {
      setReasonError("Alasan wajib diisi.");
      return;
    }
    setBusy(true);
    const result = await transitionRedeliveryAction(id, action, reason);
    setBusy(false);
    if (!result.ok) {
      if (result.errors.reason) {
        setReasonError(result.errors.reason);
        return;
      }
      setConfirm(null);
      toast("Tidak dapat diproses", result.errors._form, "err");
      return;
    }
    setConfirm(null);
    setReason("");
    toast(result.message, subject, "ok");
  };

  const actions = availableRedeliveryActions(status, can);
  const buttons = orderForHeader(
    [
      ...(redeliveryIsEditable(status) && can.edit
        ? [
            {
              key: "edit",
              tone: "neutral" as ActionTone,
              node: (
                <Link key="edit" className="btn" href={`/sales/redelivery/${id}/edit`}>
                  <Icon name="pen" size={15} /> Ubah
                </Link>
              ),
            },
          ]
        : []),
      ...actions.map((a) => {
        const t = REDELIVERY_TRANSITIONS[a];
        return {
          key: a,
          tone: t.tone,
          node: (
            <button
              key={a}
              className={headerButtonClass(t.tone)}
              disabled={busy}
              onClick={() => {
                setReason("");
                setReasonError("");
                setConfirm(a);
              }}
            >
              <Icon name={t.icon} size={15} /> {t.label}
            </button>
          ),
        };
      }),
    ],
    (i) => i.tone
  );

  const t = confirm ? REDELIVERY_TRANSITIONS[confirm] : null;

  return (
    <>
      {buttons.length ? (
        buttons.map((b) => b.node)
      ) : (
        <span className="lockchip">
          <Icon name="lock" size={13} /> {LOCK_TEXT[status] ?? "Terkunci"}
        </span>
      )}

      {confirm && t && (
        <ConfirmDialog
          open
          icon={t.icon}
          tone={t.tone === "danger" ? "danger" : "ok"}
          title={t.title}
          subject={subject}
          body={t.body}
          confirmLabel={t.confirmLabel}
          confirmTone={t.tone === "danger" ? "solid-danger" : "primary"}
          busy={busy}
          onConfirm={() => run(confirm)}
          onCancel={() => setConfirm(null)}
        >
          {t.reason && (
            <div className="mbody">
              <Field label="Alasan" span={12} required error={reasonError}>
                <textarea
                  className={`ta${reasonError ? " bad" : ""}`}
                  rows={2}
                  value={reason}
                  autoFocus
                  placeholder={t.reason}
                  onChange={(e) => {
                    setReason(e.target.value);
                    setReasonError("");
                  }}
                />
              </Field>
            </div>
          )}
        </ConfirmDialog>
      )}
    </>
  );
}
