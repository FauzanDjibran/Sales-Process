"use client";

import { useState } from "react";
import Link from "next/link";
import { Icon } from "@/components/icon";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Field } from "@/components/ui/form";
import { JournalPreview } from "@/components/ui/journal-preview";
import { useToast } from "@/components/ui/toast";
import { previewPurchaseCreditNotePostingAction, transitionPurchaseCreditNoteAction } from "@/app/actions/ap-credit-note";
import { headerButtonClass, orderForHeader, type ActionTone } from "@/lib/erp/header-actions";
import {
  PURCHASE_CREDIT_NOTE_TRANSITIONS,
  availablePurchaseCreditNoteActions,
  creditNoteIsEditable,
  type PurchaseCreditNoteAbilities,
  type CreditNoteAction,
  type CreditNoteStatus,
} from "@/lib/erp/ap-credit-note-workflow";
import { useInitialAction } from "@/components/ui/save-buttons";

const LOCK_TEXT: Partial<Record<CreditNoteStatus, string>> = { Posted: "Credit Note diposting", Cancelled: "Credit Note dibatalkan" };

/**
 * A Credit Note's lifecycle as header buttons: Ubah and Batalkan on a Draft,
 * Posting with its journal by dry run (P103). Ordered danger → neutral → primary.
 */
export function PurchaseCreditNoteActions({ id, subject, status, can }: { id: number; subject: string; status: CreditNoteStatus; can: PurchaseCreditNoteAbilities }) {
  const toast = useToast();
  const [confirm, setConfirm] = useState<CreditNoteAction | null>(useInitialAction<CreditNoteAction>(availablePurchaseCreditNoteActions(status, can)));
  const [reason, setReason] = useState("");
  const [reasonError, setReasonError] = useState("");
  const [busy, setBusy] = useState(false);
  const [postable, setPostable] = useState(false);

  const run = async (action: CreditNoteAction) => {
    if (PURCHASE_CREDIT_NOTE_TRANSITIONS[action].reason && !reason.trim()) {
      setReasonError("Alasan wajib diisi.");
      return;
    }
    setBusy(true);
    const result = await transitionPurchaseCreditNoteAction(id, action, reason);
    setBusy(false);
    if (!result.ok) {
      if (result.errors.reason) {
        setReasonError(result.errors.reason);
        return;
      }
      setConfirm(null);
      toast("Tidak dapat diproses", result.errors._form ?? Object.values(result.errors)[0], "err");
      return;
    }
    setConfirm(null);
    setReason("");
    toast(result.message, subject, "ok");
  };

  const buttons = orderForHeader(
    [
      ...(creditNoteIsEditable(status) && can.edit
        ? [
            {
              key: "edit",
              tone: "neutral" as ActionTone,
              node: (
                <Link key="edit" className="btn" href={`/finance/invoice/purchase-credit-note/${id}/edit`}>
                  <Icon name="pen" size={15} /> Ubah
                </Link>
              ),
            },
          ]
        : []),
      ...availablePurchaseCreditNoteActions(status, can).map((a) => {
        const t = PURCHASE_CREDIT_NOTE_TRANSITIONS[a];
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
                setPostable(false);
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

  const t = confirm ? PURCHASE_CREDIT_NOTE_TRANSITIONS[confirm] : null;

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
          wide={confirm === "post"}
          icon={t.icon}
          tone={t.tone === "danger" ? "danger" : "ok"}
          title={t.title}
          subject={subject}
          body={t.body}
          confirmLabel={t.confirmLabel}
          confirmTone={t.tone === "danger" ? "solid-danger" : "primary"}
          busy={busy}
          confirmDisabled={confirm === "post" && !postable}
          onConfirm={() => run(confirm)}
          onCancel={() => setConfirm(null)}
        >
          {confirm === "post" && <JournalPreview load={() => previewPurchaseCreditNotePostingAction(id)} onReady={setPostable} />}
          {t.reason && (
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
          )}
        </ConfirmDialog>
      )}
    </>
  );
}
