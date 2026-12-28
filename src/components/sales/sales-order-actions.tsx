"use client";

import { useState } from "react";
import Link from "next/link";
import { Icon } from "@/components/icon";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Field } from "@/components/ui/form";
import { withPrint } from "@/components/ui/print-link";
import { useToast } from "@/components/ui/toast";
import { transitionSalesOrderAction } from "@/app/actions/sales-order";
import { headerButtonClass, orderForHeader, type ActionTone } from "@/lib/erp/header-actions";
import {
  SALES_ORDER_TRANSITIONS,
  availableSalesOrderActions,
  salesOrderIsEditable,
  type SalesOrderAbilities,
  type SalesOrderAction,
  type SalesOrderStatus,
} from "@/lib/erp/sales-order-workflow";
import { useInitialAction } from "@/components/ui/save-buttons";

/** Why a final or waiting order offers no button, for the lock chip. */
const LOCK_TEXT: Partial<Record<SalesOrderStatus, string>> = {
  Submitted: "Menunggu persetujuan",
  Closed: "Sales Order ditutup",
  Cancelled: "Sales Order dibatalkan",
  Rejected: "Sales Order ditolak",
};

/**
 * A Sales Order's lifecycle as buttons in the page header: Ubah (Draft only),
 * Ajukan, Setujui / Tolak, Konfirmasi, Batalkan and Tutup (P79). What is
 * offered comes from the transition table, so this can never offer a step the
 * Server Action would refuse. Ordered danger → neutral → primary in the markup.
 */
export function SalesOrderActions({
  id,
  subject,
  status,
  can,
}: {
  id: number;
  subject: string;
  status: SalesOrderStatus;
  can: SalesOrderAbilities;
}) {
  const toast = useToast();
  const [confirm, setConfirm] = useState<SalesOrderAction | null>(useInitialAction<SalesOrderAction>(availableSalesOrderActions(status, can)));
  const [reason, setReason] = useState("");
  const [reasonError, setReasonError] = useState("");
  const [busy, setBusy] = useState(false);

  const run = async (action: SalesOrderAction) => {
    if (SALES_ORDER_TRANSITIONS[action].reason && !reason.trim()) {
      setReasonError("Alasan wajib diisi.");
      return;
    }
    setBusy(true);
    const result = await transitionSalesOrderAction(id, action, reason);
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

  const actions = availableSalesOrderActions(status, can);
  const buttons = orderForHeader(
    [
      ...(salesOrderIsEditable(status) && can.edit
        ? [
            {
              key: "edit",
              tone: "neutral" as ActionTone,
              node: (
                <Link key="edit" className="btn" href={`/sales/order/${id}/edit`}>
                  <Icon name="pen" size={15} /> Ubah
                </Link>
              ),
            },
          ]
        : []),
      ...actions.map((a) => {
        const t = SALES_ORDER_TRANSITIONS[a];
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

  const t = confirm ? SALES_ORDER_TRANSITIONS[confirm] : null;

  return (
    <>
      {withPrint(buttons, "sales-order", id, status).map((b) => b.node)}
      {!buttons.length && (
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
