/**
 * The QC Inspection's lifecycle (P391), written once and read by both sides.
 *
 *   Draft ──post──> Posted
 *     └──cancel──> Cancelled
 *
 * Posting checks every line against the stock balance again and moves it to
 * its new status; quantity and value stay. Batalkan asks for a reason and is final.
 *
 * Client-safe on purpose — no `server-only`, no database import.
 */
import type { IconName } from "@/components/icon";
import type { ActionTone } from "./header-actions";
import type { PermissionCode } from "./permissions";

export type QcInspectionStatus = "Draft" | "Posted" | "Cancelled";
export type QcInspectionAction = "post" | "cancel";
export const QC_INSPECTION_ACTIONS: QcInspectionAction[] = ["cancel", "post"];

export type QcInspectionTransition = {
  label: string;
  permission: PermissionCode;
  from: QcInspectionStatus[];
  to: QcInspectionStatus;
  icon: IconName;
  tone: ActionTone;
  title: string;
  body: string;
  confirmLabel: string;
  reason?: string;
  done: string;
};

export const QC_INSPECTION_TRANSITIONS: Record<QcInspectionAction, QcInspectionTransition> = {
  post: {
    label: "Posting",
    permission: "QC_INSPECTION_POST",
    from: ["Draft"],
    to: "Posted",
    icon: "check",
    tone: "primary",
    title: "Posting QC Inspection",
    body: "Stok setiap baris pindah ke Status Baru pada Tanggal, di gudang, lokasi dan lot yang sama. Qty dan nilai persediaan tidak berubah, tidak ada journal. QC Inspection yang sudah diposting tidak dapat diubah atau dibatalkan.",
    confirmLabel: "Ya, Posting",
    done: "QC Inspection diposting",
  },
  cancel: {
    label: "Batalkan",
    permission: "QC_INSPECTION_CANCEL",
    from: ["Draft"],
    to: "Cancelled",
    icon: "block",
    tone: "danger",
    title: "Batalkan QC Inspection",
    body: "Draft ditandai Dibatalkan dan tidak dapat dipakai lagi. Status ini final.",
    confirmLabel: "Ya, Batalkan",
    reason: "Mengapa QC Inspection ini dibatalkan…",
    done: "QC Inspection dibatalkan",
  },
};

export const qcInspectionIsEditable = (s: QcInspectionStatus) => s === "Draft";

export type QcInspectionAbilities = { create: boolean; edit: boolean; post: boolean; cancel: boolean };

export function qcInspectionAbilities(permissions: Iterable<string>): QcInspectionAbilities {
  const held = permissions instanceof Set ? permissions : new Set(permissions);
  return {
    create: held.has("QC_INSPECTION_CREATE"),
    edit: held.has("QC_INSPECTION_EDIT"),
    post: held.has("QC_INSPECTION_POST"),
    cancel: held.has("QC_INSPECTION_CANCEL"),
  };
}

export function availableQcInspectionActions(status: QcInspectionStatus, can: QcInspectionAbilities): QcInspectionAction[] {
  return QC_INSPECTION_ACTIONS.filter((a) => QC_INSPECTION_TRANSITIONS[a].from.includes(status) && can[a]);
}

export const QC_INSPECTION_STATUS_TEXT: Record<QcInspectionStatus, string> = {
  Draft: "Draft",
  Posted: "Diposting",
  Cancelled: "Dibatalkan",
};

export const QC_INSPECTION_STATUS_BADGE: Record<QcInspectionStatus, string> = {
  Draft: "s-warn",
  Posted: "s-ok",
  Cancelled: "s-mute",
};
