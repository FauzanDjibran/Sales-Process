"use client";

import { useState } from "react";
import Link from "next/link";
import { Icon } from "@/components/icon";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Field } from "@/components/ui/form";
import { useToast } from "@/components/ui/toast";
import { transitionReturnDecisionAction } from "@/app/actions/return-decision";
import { headerButtonClass, orderForHeader, type ActionTone } from "@/lib/erp/header-actions";
import {
  RETURN_DECISION_TRANSITIONS,
  availableReturnDecisionActions,
  returnDecisionIsEditable,
  type ReturnDecisionAbilities,
  type ReturnDecisionAction,
  type ReturnDecisionStatus,
} from "@/lib/erp/return-decision-workflow";
import { useInitialAction } from "@/components/ui/save-buttons";

/** Why a final or waiting decision offers no button, for the lock chip. */
const LOCK_TEXT: Partial<Record<ReturnDecisionStatus, string>> = {
  Closed: "Keputusan ditutup",
  Rejected: "Keputusan ditolak",
  Submitted: "Menunggu persetujuan",
  Cancelled: "Keputusan dibatalkan",
};

/**
 * A Keputusan Retur's lifecycle as buttons in the page header: Ubah (Draft
 * only), Ajukan, Setujui, Tolak, Batalkan and Tutup (P413). What is
 * offered comes from the transition table, so this can never offer a step the
 * Server Action would refuse. Ordered danger → neutral → primary in the markup.
 */
export function ReturnDecisionActions({
  id,
  subject,
  status,
  can,
}: {
  id: number;
  subject: string;
  status: ReturnDecisionStatus;
  can: ReturnDecisionAbilities;
}) {
  const toast = useToast();
  const [confirm, setConfirm] = useState<ReturnDecisionAction | null>(useInitialAction<ReturnDecisionAction>(availableReturnDecisionActions(status, can)));
  const [reason, setReason] = useState("");
  const [reasonError, setReasonError] = useState("");
  const [busy, setBusy] = useState(false);

  const run = async (action: ReturnDecisionAction) => {
    if (RETURN_DECISION_TRANSITIONS[action].reason && !reason.trim()) {
      setReasonError("Alasan wajib diisi.");
      return;
    }
    setBusy(true);
    const result = await transitionReturnDecisionAction(id, action, reason);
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

  const actions = availableReturnDecisionActions(status, can);
  const buttons = orderForHeader(
    [
      ...(returnDecisionIsEditable(status) && can.edit
        ? [
            {
              key: "edit",
              tone: "neutral" as ActionTone,
              node: (
                <Link key="edit" className="btn" href={`/sales/return-decision/${id}/edit`}>
                  <Icon name="pen" size={15} /> Ubah
                </Link>
              ),
            },
          ]
        : []),
      ...actions.map((a) => {
        const t = RETURN_DECISION_TRANSITIONS[a];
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

  const t = confirm ? RETURN_DECISION_TRANSITIONS[confirm] : null;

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
