"use client";

import { useState } from "react";
import Link from "next/link";
import { Icon } from "@/components/icon";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { JournalPreview } from "@/components/ui/journal-preview";
import { Field } from "@/components/ui/form";
import { useToast } from "@/components/ui/toast";
import { previewInvoicePostingAction, transitionInvoiceAction } from "@/app/actions/ar-invoice";
import { previewPermitInvoicePostingAction, transitionPermitInvoiceAction } from "@/app/actions/permit-invoice";
import { previewChargePostingAction, transitionChargeAction } from "@/app/actions/charge";
import { CHARGE_BASE, CHARGE_TRANSITIONS } from "@/lib/erp/charge-shape";
import { headerButtonClass, orderForHeader, type ActionTone } from "@/lib/erp/header-actions";
import {
  INVOICE_TRANSITIONS,
  PERMIT_INVOICE_TRANSITIONS,
  availableInvoiceActions,
  invoiceIsEditable,
  type InvoiceAbilities,
  type InvoiceAction,
  type InvoiceStatus,
} from "@/lib/erp/ar-invoice-workflow";
import { PrintLink } from "@/components/ui/print-link";
import { useInitialAction } from "@/components/ui/save-buttons";

/** Why a final note offers no button, for the lock chip. */
const LOCK_TEXT: Partial<Record<InvoiceStatus, string>> = {
  Posted: "Invoice diposting",
  Cancelled: "Invoice dibatalkan",
};

/**
 * An Invoice's lifecycle as buttons in the page header: Ubah (Draft only),
 * Batalkan and Posting. Posting's confirmation shows the journal it will write
 * — Piutang and the Uang Muka used debited, Penjualan and PPN Keluaran credited
 * — from the posting itself run as a dry run and rolled back (P103). An Invoice
 * that cannot post (a line billed since, an Uang Muka used since, a missing
 * mapping, a closed period) says why there, with *Ya, Posting* disabled.
 */
export function InvoiceActions({
  id,
  subject,
  status,
  can,
  variant = "sales",
}: {
  id: number;
  subject: string;
  status: InvoiceStatus;
  can: InvoiceAbilities;
  /** Invoice Penjualan, Invoice Perizinan (P137) or a Tagihan Lain-lain of either side. */
  variant?: "sales" | "permit" | "sales_charge" | "purchase_charge";
}) {
  const permit = variant === "permit";
  const charge = variant === "sales_charge" ? "sales" : variant === "purchase_charge" ? "purchase" : null;
  const TRANSITIONS = charge ? CHARGE_TRANSITIONS[charge] : permit ? PERMIT_INVOICE_TRANSITIONS : INVOICE_TRANSITIONS;
  const base = charge ? CHARGE_BASE[charge] : permit ? "/finance/invoice/permit" : "/finance/invoice/sales";
  const toast = useToast();
  const [confirm, setConfirm] = useState<InvoiceAction | null>(useInitialAction<InvoiceAction>(availableInvoiceActions(status, can)));
  const [reason, setReason] = useState("");
  const [reasonError, setReasonError] = useState("");
  const [busy, setBusy] = useState(false);
  const [postable, setPostable] = useState(false);

  const run = async (action: InvoiceAction) => {
    if (TRANSITIONS[action].reason && !reason.trim()) {
      setReasonError("Alasan wajib diisi.");
      return;
    }
    setBusy(true);
    const result = charge
      ? await transitionChargeAction(charge, id, action, reason)
      : await (permit ? transitionPermitInvoiceAction : transitionInvoiceAction)(id, action, reason);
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

  const actions = availableInvoiceActions(status, can);
  const buttons = orderForHeader(
    [
      ...(invoiceIsEditable(status) && can.edit
        ? [
            {
              key: "edit",
              tone: "neutral" as ActionTone,
              node: (
                <Link key="edit" className="btn" href={`${base}/${id}/edit`}>
                  <Icon name="pen" size={15} /> Ubah
                </Link>
              ),
            },
          ]
        : []),
      ...actions.map((a) => {
        const t = TRANSITIONS[a];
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

  const t = confirm ? TRANSITIONS[confirm] : null;

  return (
    <>
      {variant === "sales" && status === "Posted" && <PrintLink doc="sales-invoice" id={id} />}
      {buttons.length ? (
        buttons.map((b) => b.node)
      ) : (
        <span className="lockchip">
          <Icon name="lock" size={13} /> {charge ? (LOCK_TEXT[status] ?? "Terkunci").replace("Invoice", "Tagihan") : (LOCK_TEXT[status] ?? "Terkunci")}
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
          {confirm === "post" && <JournalPreview load={() => (charge ? previewChargePostingAction(charge, id) : (permit ? previewPermitInvoicePostingAction : previewInvoicePostingAction)(id))} onReady={setPostable} />}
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
