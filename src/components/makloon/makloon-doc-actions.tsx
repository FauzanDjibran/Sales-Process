"use client";

import { useState } from "react";
import Link from "next/link";
import { Icon } from "@/components/icon";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Field } from "@/components/ui/form";
import { JournalPreview } from "@/components/ui/journal-preview";
import { useInitialAction } from "@/components/ui/save-buttons";
import { useToast } from "@/components/ui/toast";
import { previewMakloonDocAction, transitionMakloonDocAction } from "@/app/actions/makloon-documents";
import { headerButtonClass, orderForHeader, type ActionTone } from "@/lib/erp/header-actions";
import {
  MAKLOON_DOC,
  availableMakloonDocActions,
  makloonDocIsEditable,
  type MakloonDocAbilities,
  type MakloonDocAction,
  type MakloonDocKind,
  type MakloonDocStatus,
} from "@/lib/erp/makloon-doc-workflow";

/**
 * A Makloon document's lifecycle as buttons in the page header. The step that
 * writes a journal shows it by dry run in its confirmation (P103), and stays
 * disabled until it loads or while posting would be refused.
 */
export function MakloonDocActions({ kind, id, subject, status, can }: { kind: MakloonDocKind; id: number; subject: string; status: MakloonDocStatus; can: MakloonDocAbilities }) {
  const toast = useToast();
  const doc = MAKLOON_DOC[kind];
  const actions = availableMakloonDocActions(kind, status, can);
  const [confirm, setConfirm] = useState<MakloonDocAction | null>(useInitialAction<MakloonDocAction>(actions));
  const [reason, setReason] = useState("");
  const [reasonError, setReasonError] = useState("");
  const [busy, setBusy] = useState(false);
  const [postable, setPostable] = useState(false);

  const run = async (action: MakloonDocAction) => {
    if (doc.transitions[action].reason && !reason.trim()) {
      setReasonError("Alasan wajib diisi.");
      return;
    }
    setBusy(true);
    const result = await transitionMakloonDocAction(kind, id, action, reason);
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

  const buttons = orderForHeader(
    [
      ...(makloonDocIsEditable(status) && can.edit
        ? [
            {
              key: "edit",
              tone: "neutral" as ActionTone,
              node: (
                <Link key="edit" className="btn" href={`${doc.base}/${id}/edit`}>
                  <Icon name="pen" size={15} /> Ubah
                </Link>
              ),
            },
          ]
        : []),
      ...actions.map((a) => {
        const t = doc.transitions[a];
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

  const t = confirm ? doc.transitions[confirm] : null;
  const journal = confirm === "step" && doc.journal;
  const lock = status === "Cancelled" ? `${doc.name} dibatalkan` : status === "Received" ? "Sudah diterima" : "Sudah diposting";
  return (
    <>
      {buttons.length ? (
        buttons.map((b) => b.node)
      ) : (
        <span className="lockchip">
          <Icon name="lock" size={13} /> {status === "Draft" ? "Terkunci" : lock}
        </span>
      )}

      {confirm && t && (
        <ConfirmDialog
          open
          wide={Boolean(journal)}
          icon={t.icon}
          tone={t.tone === "danger" ? "danger" : "ok"}
          title={t.title}
          subject={subject}
          body={t.body}
          confirmLabel={t.confirmLabel}
          confirmTone={t.tone === "danger" ? "solid-danger" : "primary"}
          busy={busy}
          confirmDisabled={Boolean(journal) && !postable}
          onConfirm={() => run(confirm)}
          onCancel={() => setConfirm(null)}
        >
          {journal && <JournalPreview load={() => previewMakloonDocAction(kind, id)} onReady={setPostable} />}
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
