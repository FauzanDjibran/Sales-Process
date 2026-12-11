/**
 * The Purchase Return's lifecycle, written once and read by both sides (P383).
 *
 *   Draft ──submit──> Submitted ──approve──> Open ──close──> Closed
 *     │                   │
 *     └──cancel──> Cancelled   └──reject──> Rejected
 *
 * Approved like a Purchase Order (PR2): a return touches payables and stock, so
 * someone other than the clerk agrees to it. An Open return may be sent out by
 * the warehouse on a Delivery Note `purchase_return`, which closes it once every
 * line is gone; Tutup closes it by hand, releasing what never left. It posts
 * nothing at any step.
 *
 * Client-safe on purpose — no `server-only`, no database import.
 */
import type { IconName } from "@/components/icon";
import type { ActionTone } from "./header-actions";
import type { PermissionCode } from "./permissions";

export type PurchaseReturnStatus = "Draft" | "Submitted" | "Open" | "Closed" | "Cancelled" | "Rejected";

export type PurchaseReturnAction = "submit" | "approve" | "reject" | "cancel" | "close";

/** The order the header offers them in, before `orderForHeader` sorts by tone. */
export const PURCHASE_RETURN_ACTIONS: PurchaseReturnAction[] = ["cancel", "reject", "close", "submit", "approve"];

export type PurchaseReturnTransition = {
  label: string;
  permission: PermissionCode;
  from: PurchaseReturnStatus[];
  to: PurchaseReturnStatus;
  icon: IconName;
  tone: ActionTone;
  title: string;
  body: string;
  confirmLabel: string;
  /** The reason the step asks for, which is stored and shown — its prompt. */
  reason?: string;
  done: string;
};

export const PURCHASE_RETURN_TRANSITIONS: Record<PurchaseReturnAction, PurchaseReturnTransition> = {
  submit: {
    label: "Ajukan",
    permission: "PURCHASE_RETURN_SUBMIT",
    from: ["Draft"],
    to: "Submitted",
    icon: "send",
    tone: "primary",
    title: "Ajukan Purchase Return",
    body:
      "Purchase Return dikunci dan menunggu persetujuan: alasan dan jumlah per barang " +
      "tidak dapat diubah lagi, dan tidak dapat ditarik kembali. Tidak ada journal atau " +
      "pergerakan stok yang dibuat.",
    confirmLabel: "Ya, Ajukan",
    done: "Purchase Return diajukan",
  },
  approve: {
    label: "Setujui",
    permission: "PURCHASE_RETURN_APPROVE",
    from: ["Submitted"],
    to: "Open",
    icon: "check",
    tone: "primary",
    title: "Setujui Purchase Return",
    body:
      "Purchase Return menjadi Open: gudang dapat mengirim barangnya dengan Delivery Note. " +
      "Tidak ada journal atau pergerakan stok yang dibuat sekarang.",
    confirmLabel: "Ya, Setujui",
    done: "Purchase Return disetujui",
  },
  reject: {
    label: "Tolak",
    permission: "PURCHASE_RETURN_APPROVE",
    from: ["Submitted"],
    to: "Rejected",
    icon: "block",
    tone: "danger",
    title: "Tolak Purchase Return",
    body:
      "Purchase Return ditandai Ditolak dan tidak dapat dipakai lagi; jumlahnya kembali dapat " +
      "diretur dengan Purchase Return lain. Status ini final.",
    confirmLabel: "Ya, Tolak",
    reason: "Mengapa Purchase Return ini ditolak…",
    done: "Purchase Return ditolak",
  },
  cancel: {
    label: "Batalkan",
    permission: "PURCHASE_RETURN_CANCEL",
    from: ["Draft"],
    to: "Cancelled",
    icon: "block",
    tone: "danger",
    title: "Batalkan Purchase Return",
    body:
      "Draft ditandai Dibatalkan dan tidak dapat dipakai lagi; jumlahnya kembali dapat " +
      "diretur. Status ini final.",
    confirmLabel: "Ya, Batalkan",
    reason: "Mengapa Purchase Return ini dibatalkan…",
    done: "Purchase Return dibatalkan",
  },
  close: {
    label: "Tutup",
    permission: "PURCHASE_RETURN_CLOSE",
    from: ["Open"],
    to: "Closed",
    icon: "lock",
    tone: "neutral",
    title: "Tutup Purchase Return",
    body:
      "Purchase Return ditutup walaupun belum seluruhnya dikirim gudang. Hanya jumlah yang " +
      "sudah dikirim yang tetap tercatat; sisanya dapat diretur lagi. Status ini final.",
    confirmLabel: "Ya, Tutup",
    reason: "Mengapa Purchase Return ini ditutup…",
    done: "Purchase Return ditutup",
  },
};

export function purchaseReturnTransitionAllowed(action: PurchaseReturnAction, status: PurchaseReturnStatus): boolean {
  return PURCHASE_RETURN_TRANSITIONS[action].from.includes(status);
}

/** Only a Draft can be edited; submitting locks the return. */
export function purchaseReturnIsEditable(status: PurchaseReturnStatus): boolean {
  return status === "Draft";
}

/**
 * The statuses whose quantity is taken from the Receipt Note line. A cancelled
 * or rejected return gives it back; a closed one holds only what was sent.
 */
export const PURCHASE_RETURN_HOLDS_QTY: PurchaseReturnStatus[] = ["Draft", "Submitted", "Open", "Closed"];

/** Why goods are sent back to the supplier (PR2) — a catalogue in code. */
export const PURCHASE_RETURN_REASONS = [
  { key: "damaged", label: "Barang rusak" },
  { key: "wrong_item", label: "Salah kirim" },
  { key: "expired", label: "Kadaluarsa" },
  { key: "mismatch", label: "Tidak sesuai spesifikasi" },
  { key: "over_delivery", label: "Lebih kirim" },
  { key: "other", label: "Lainnya" },
] as const;

export type PurchaseReturnReason = (typeof PURCHASE_RETURN_REASONS)[number]["key"];

export function purchaseReturnReasonLabel(key: string): string {
  return PURCHASE_RETURN_REASONS.find((r) => r.key === key)?.label ?? key;
}

/** What the signed-in user may do with Purchase Returns — presentation only. */
export type PurchaseReturnAbilities = {
  create: boolean;
  edit: boolean;
  submit: boolean;
  approve: boolean;
  reject: boolean;
  cancel: boolean;
  close: boolean;
};

export function purchaseReturnAbilities(permissions: Iterable<string>): PurchaseReturnAbilities {
  const held = permissions instanceof Set ? permissions : new Set(permissions);
  return {
    create: held.has("PURCHASE_RETURN_CREATE"),
    edit: held.has("PURCHASE_RETURN_EDIT"),
    submit: held.has("PURCHASE_RETURN_SUBMIT"),
    approve: held.has("PURCHASE_RETURN_APPROVE"),
    reject: held.has("PURCHASE_RETURN_APPROVE"),
    cancel: held.has("PURCHASE_RETURN_CANCEL"),
    close: held.has("PURCHASE_RETURN_CLOSE"),
  };
}

/** The transitions this user may run on a return in this status. */
export function availablePurchaseReturnActions(status: PurchaseReturnStatus, can: PurchaseReturnAbilities): PurchaseReturnAction[] {
  return PURCHASE_RETURN_ACTIONS.filter((a) => purchaseReturnTransitionAllowed(a, status) && can[a]);
}

export const PURCHASE_RETURN_STATUS_TEXT: Record<PurchaseReturnStatus, string> = {
  Draft: "Draft",
  Submitted: "Diajukan",
  Open: "Open",
  Closed: "Ditutup",
  Cancelled: "Dibatalkan",
  Rejected: "Ditolak",
};

export const PURCHASE_RETURN_STATUS_BADGE: Record<PurchaseReturnStatus, string> = {
  Draft: "s-warn",
  Submitted: "s-info",
  Open: "s-ok",
  Closed: "s-mute",
  Cancelled: "s-mute",
  Rejected: "s-bad",
};

/** The final steps that carry a reason, and how the form introduces it. */
export const PURCHASE_RETURN_REASON_TEXT: Partial<Record<PurchaseReturnStatus, string>> = {
  Cancelled: "Dibatalkan",
  Rejected: "Ditolak",
  Closed: "Ditutup",
};
