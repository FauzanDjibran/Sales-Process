"use client";

import { useState } from "react";
import Link from "next/link";
import { Icon } from "@/components/icon";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { JournalPreview } from "@/components/ui/journal-preview";
import { Field } from "@/components/ui/form";
import { useToast } from "@/components/ui/toast";
import { previewStockRevaluationAction, transitionStockRevaluationAction } from "@/app/actions/stock-revaluation";
import { headerButtonClass, orderForHeader, type ActionTone } from "@/lib/erp/header-actions";
import {
  STOCK_REVALUATION_TRANSITIONS,
  availableStockRevaluationActions,
  stockRevaluationIsEditable,
  type StockRevaluationAbilities,
  type StockRevaluationAction,
  type StockRevaluationStatus,
} from "@/lib/erp/stock-revaluation-workflow";
import { useInitialAction } from "@/components/ui/save-buttons";

/** Why a final note offers no button, for the lock chip. */
const LOCK_TEXT: Partial<Record<StockRevaluationStatus, string>> = {
  Posted: "Sudah diposting",
  Cancelled: "Stock Revaluation dibatalkan",
};

/**
 * A Stock Revaluation's lifecycle as buttons in the page header (P356). Posting's
 * confirmation shows the journal it will write, from the posting
 * itself run as a dry run and rolled back (P103).
 */
export function StockRevaluationActions({
  id,
  subject,
  status,
  can,
}: {
  id: number;
  subject: string;
  status: StockRevaluationStatus;
  can: StockRevaluationAbilities;
}) {
  const toast = useToast();
  const [confirm, setConfirm] = useState<StockRevaluationAction | null>(useInitialAction<StockRevaluationAction>(availableStockRevaluationActions(status, can)));
  const [reason, setReason] = useState("");
  const [reasonError, setReasonError] = useState("");
  const [busy, setBusy] = useState(false);
  const [postable, setPostable] = useState(false);

  const run = async (action: StockRevaluationAction) => {
    if (STOCK_REVALUATION_TRANSITIONS[action].reason && !reason.trim()) {
      setReasonError("Alasan wajib diisi.");
      return;
    }
    setBusy(true);
    const result = await transitionStockRevaluationAction(id, action, reason);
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

  const actions = availableStockRevaluationActions(status, can);
  const buttons = orderForHeader(
    [
      ...(stockRevaluationIsEditable(status) && can.edit
        ? [
            {
              key: "edit",
              tone: "neutral" as ActionTone,
              node: (
                <Link key="edit" className="btn" href={`/inventory/stock-revaluation/${id}/edit`}>
                  <Icon name="pen" size={15} /> Ubah
                </Link>
              ),
            },
          ]
        : []),
      ...actions.map((a) => {
        const t = STOCK_REVALUATION_TRANSITIONS[a];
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

  const t = confirm ? STOCK_REVALUATION_TRANSITIONS[confirm] : null;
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
          {confirm === "post" && <JournalPreview load={() => previewStockRevaluationAction(id)} onReady={setPostable} />}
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
