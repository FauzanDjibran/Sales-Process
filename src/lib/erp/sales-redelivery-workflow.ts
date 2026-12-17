/**
 * The Pengajuan Pengiriman Kembali's lifecycle, written once and read by both
 * sides (P402, SR28).
 *
 *   Draft ──submit──> Submitted ──approve──> Open ──close──> Closed
 *     │                   │
 *     └──cancel──> Cancelled   └──reject──> Rejected
 *
 * Approved like a Sales Return: goods leave stock without being billed, so
 * someone other than the clerk agrees to it. An Open one is shipped by a
 * Delivery Note `return_redelivery`, which closes it once every line has left;
 * Tutup closes it by hand. It posts nothing at any step.
 *
 * Client-safe on purpose — no `server-only`, no database import.
 */
import type { IconName } from "@/components/icon";
import type { ActionTone } from "./header-actions";
import type { PermissionCode } from "./permissions";

export type RedeliveryStatus = "Draft" | "Submitted" | "Open" | "Closed" | "Cancelled" | "Rejected";

export type RedeliveryAction = "submit" | "approve" | "reject" | "cancel" | "close";

/** The order the header offers them in, before `orderForHeader` sorts by tone. */
export const REDELIVERY_ACTIONS: RedeliveryAction[] = ["cancel", "reject", "close", "submit", "approve"];

export type RedeliveryTransition = {
  label: string;
  permission: PermissionCode;
  from: RedeliveryStatus[];
  to: RedeliveryStatus;
  icon: IconName;
  tone: ActionTone;
  title: string;
  body: string;
  confirmLabel: string;
  /** The reason the step asks for, which is stored and shown — its prompt. */
  reason?: string;
  done: string;
};

export const REDELIVERY_TRANSITIONS: Record<RedeliveryAction, RedeliveryTransition> = {
  submit: {
    label: "Ajukan",
    permission: "SALES_REDELIVERY_SUBMIT",
    from: ["Draft"],
    to: "Submitted",
    icon: "send",
    tone: "primary",
    title: "Ajukan Pengiriman Kembali",
    body:
      "Pengajuan dikunci dan menunggu persetujuan: customer, alamat dan jumlah per barang tidak " +
      "dapat diubah lagi. Tidak ada journal atau pergerakan stok yang dibuat.",
    confirmLabel: "Ya, Ajukan",
    done: "Pengajuan diajukan",
  },
  approve: {
    label: "Setujui",
    permission: "SALES_REDELIVERY_APPROVE",
    from: ["Submitted"],
    to: "Open",
    icon: "check",
    tone: "primary",
    title: "Setujui Pengiriman Kembali",
    body:
      "Pengajuan menjadi Open: gudang dapat mengirim barangnya dengan Delivery Note, tanpa Invoice. " +
      "Tidak ada journal atau pergerakan stok yang dibuat sekarang.",
    confirmLabel: "Ya, Setujui",
    done: "Pengajuan disetujui",
  },
  reject: {
    label: "Tolak",
    permission: "SALES_REDELIVERY_APPROVE",
    from: ["Submitted"],
    to: "Rejected",
    icon: "block",
    tone: "danger",
    title: "Tolak Pengiriman Kembali",
    body: "Pengajuan ditandai Ditolak dan tidak dapat dipakai lagi. Status ini final.",
    confirmLabel: "Ya, Tolak",
    reason: "Mengapa pengajuan ini ditolak…",
    done: "Pengajuan ditolak",
  },
  cancel: {
    label: "Batalkan",
    permission: "SALES_REDELIVERY_CANCEL",
    from: ["Draft"],
    to: "Cancelled",
    icon: "block",
    tone: "danger",
    title: "Batalkan Pengiriman Kembali",
    body: "Draft ditandai Dibatalkan dan tidak dapat dipakai lagi. Status ini final.",
    confirmLabel: "Ya, Batalkan",
    reason: "Mengapa pengajuan ini dibatalkan…",
    done: "Pengajuan dibatalkan",
  },
  close: {
    label: "Tutup",
    permission: "SALES_REDELIVERY_CLOSE",
    from: ["Open"],
    to: "Closed",
    icon: "lock",
    tone: "neutral",
    title: "Tutup Pengiriman Kembali",
    body:
      "Pengajuan ditutup walaupun belum seluruhnya dikirim. Yang belum dikirim tidak dapat dikirim " +
      "lagi dari pengajuan ini. Status ini final.",
    confirmLabel: "Ya, Tutup",
    reason: "Mengapa pengajuan ini ditutup…",
    done: "Pengajuan ditutup",
  },
};

export function redeliveryTransitionAllowed(action: RedeliveryAction, status: RedeliveryStatus): boolean {
  return REDELIVERY_TRANSITIONS[action].from.includes(status);
}

/** Only a Draft can be edited; submitting locks it. */
export function redeliveryIsEditable(status: RedeliveryStatus): boolean {
  return status === "Draft";
}

/** What the signed-in user may do — presentation only. */
export type RedeliveryAbilities = {
  create: boolean;
  edit: boolean;
  submit: boolean;
  approve: boolean;
  reject: boolean;
  cancel: boolean;
  close: boolean;
};

export function redeliveryAbilities(permissions: Iterable<string>): RedeliveryAbilities {
  const held = permissions instanceof Set ? permissions : new Set(permissions);
  return {
    create: held.has("SALES_REDELIVERY_CREATE"),
    edit: held.has("SALES_REDELIVERY_EDIT"),
    submit: held.has("SALES_REDELIVERY_SUBMIT"),
    approve: held.has("SALES_REDELIVERY_APPROVE"),
    reject: held.has("SALES_REDELIVERY_APPROVE"),
    cancel: held.has("SALES_REDELIVERY_CANCEL"),
    close: held.has("SALES_REDELIVERY_CLOSE"),
  };
}

/** The transitions this user may run in this status. */
export function availableRedeliveryActions(status: RedeliveryStatus, can: RedeliveryAbilities): RedeliveryAction[] {
  return REDELIVERY_ACTIONS.filter((a) => redeliveryTransitionAllowed(a, status) && can[a]);
}

export const REDELIVERY_STATUS_TEXT: Record<RedeliveryStatus, string> = {
  Draft: "Draft",
  Submitted: "Diajukan",
  Open: "Open",
  Closed: "Ditutup",
  Cancelled: "Dibatalkan",
  Rejected: "Ditolak",
};

export const REDELIVERY_STATUS_BADGE: Record<RedeliveryStatus, string> = {
  Draft: "s-warn",
  Submitted: "s-info",
  Open: "s-ok",
  Closed: "s-mute",
  Cancelled: "s-mute",
  Rejected: "s-bad",
};

/** The final steps that carry a reason, and how the form introduces it. */
export const REDELIVERY_REASON_TEXT: Partial<Record<RedeliveryStatus, string>> = {
  Cancelled: "Dibatalkan",
  Rejected: "Ditolak",
  Closed: "Ditutup",
};
