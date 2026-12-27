/**
 * The Keputusan Retur's lifecycle and its three outcomes, written once and read
 * by both sides (P413, P418, `Sales-Return-Decision-Plan.md`).
 *
 *   Draft ──submit──> Submitted ──approve──> Open ──close──> Closed
 *     │                   │
 *     └──cancel──> Cancelled   └──reject──> Rejected
 *
 * The approval of a return after billing is here (SR40): money or goods leave
 * the company because of it. It posts nothing at any step. *Ditolak* is the
 * document; *Dikembalikan* is an outcome (SR45) — never the same thing.
 *
 * Client-safe on purpose — no `server-only`, no database import.
 */
import type { IconName } from "@/components/icon";
import type { ActionTone } from "./header-actions";
import type { PermissionCode } from "./permissions";

export type ReturnDecisionStatus = "Draft" | "Submitted" | "Open" | "Closed" | "Cancelled" | "Rejected";

export type ReturnOutcome = "Refund" | "Replacement" | "SentBack";

/** The outcomes in the order every screen shows them (SR45). */
export const RETURN_OUTCOMES: ReturnOutcome[] = ["Refund", "Replacement", "SentBack"];

export const RETURN_OUTCOME_TEXT: Record<ReturnOutcome, string> = {
  Refund: "Ganti Uang",
  Replacement: "Ganti Barang",
  SentBack: "Dikembalikan",
};

/** Goods leave for the customer, so the decision needs an address. */
export const outcomeShips = (o: ReturnOutcome | null) => o === "Replacement" || o === "SentBack";

/** The statuses whose lines hold their Receipt Note line; a Closed one holds only what was carried out (SR39). */
export const RETURN_DECISION_HOLDS: ReturnDecisionStatus[] = ["Draft", "Submitted", "Open", "Closed"];

export type ReturnDecisionAction = "submit" | "approve" | "reject" | "cancel" | "close";

/** The order the header offers them in, before `orderForHeader` sorts by tone. */
export const RETURN_DECISION_ACTIONS: ReturnDecisionAction[] = ["cancel", "reject", "close", "submit", "approve"];

export type ReturnDecisionTransition = {
  label: string;
  permission: PermissionCode;
  from: ReturnDecisionStatus[];
  to: ReturnDecisionStatus;
  icon: IconName;
  tone: ActionTone;
  title: string;
  body: string;
  confirmLabel: string;
  /** The reason the step asks for, which is stored and shown — its prompt. */
  reason?: string;
  done: string;
};

export const RETURN_DECISION_TRANSITIONS: Record<ReturnDecisionAction, ReturnDecisionTransition> = {
  submit: {
    label: "Ajukan",
    permission: "SALES_RETURN_DECISION_SUBMIT",
    from: ["Draft"],
    to: "Submitted",
    icon: "send",
    tone: "primary",
    title: "Ajukan Keputusan Retur",
    body:
      "Keputusan dikunci dan menunggu persetujuan: hasil dan jumlah per barang tidak dapat diubah lagi. " +
      "Tidak ada journal atau pergerakan stok yang dibuat.",
    confirmLabel: "Ya, Ajukan",
    done: "Keputusan diajukan",
  },
  approve: {
    label: "Setujui",
    permission: "SALES_RETURN_DECISION_APPROVE",
    from: ["Submitted"],
    to: "Open",
    icon: "check",
    tone: "primary",
    title: "Setujui Keputusan Retur",
    body:
      "Keputusan menjadi Open dan siap dijalankan: Ganti Uang dengan Credit Note, Ganti Barang dan " +
      "Dikembalikan dengan Delivery Note. Tidak ada journal atau pergerakan stok yang dibuat sekarang.",
    confirmLabel: "Ya, Setujui",
    done: "Keputusan disetujui",
  },
  reject: {
    label: "Tolak",
    permission: "SALES_RETURN_DECISION_APPROVE",
    from: ["Submitted"],
    to: "Rejected",
    icon: "block",
    tone: "danger",
    title: "Tolak Keputusan Retur",
    body: "Keputusan ditandai Ditolak dan jumlahnya kembali menunggu keputusan. Status ini final.",
    confirmLabel: "Ya, Tolak",
    reason: "Mengapa keputusan ini ditolak…",
    done: "Keputusan ditolak",
  },
  cancel: {
    label: "Batalkan",
    permission: "SALES_RETURN_DECISION_CANCEL",
    from: ["Draft"],
    to: "Cancelled",
    icon: "block",
    tone: "danger",
    title: "Batalkan Keputusan Retur",
    body: "Draft ditandai Dibatalkan dan jumlahnya kembali menunggu keputusan. Status ini final.",
    confirmLabel: "Ya, Batalkan",
    reason: "Mengapa keputusan ini dibatalkan…",
    done: "Keputusan dibatalkan",
  },
  close: {
    label: "Tutup",
    permission: "SALES_RETURN_DECISION_CLOSE",
    from: ["Open"],
    to: "Closed",
    icon: "lock",
    tone: "neutral",
    title: "Tutup Keputusan Retur",
    body:
      "Keputusan ditutup walaupun belum seluruhnya dijalankan. Yang belum dijalankan kembali menunggu " +
      "keputusan. Status ini final.",
    confirmLabel: "Ya, Tutup",
    reason: "Mengapa keputusan ini ditutup…",
    done: "Keputusan ditutup",
  },
};

/** The same steps for goods sent back to a supplier (P423): only who may take them and what carries them out differ. */
export const PURCHASE_RETURN_DECISION_TRANSITIONS = Object.fromEntries(
  Object.entries(RETURN_DECISION_TRANSITIONS).map(([action, t]) => [
    action,
    {
      ...t,
      permission: t.permission.replace("SALES_", "PURCHASE_") as PermissionCode,
      title: `${t.title} Pembelian`,
      ...(action === "approve"
        ? {
            body:
              "Keputusan menjadi Open dan siap dijalankan: Ganti Uang dengan Credit Note Pembelian, Ganti Barang dan " +
              "Dikembalikan dengan Receipt Note. Tidak ada journal atau pergerakan stok yang dibuat sekarang.",
          }
        : {}),
    },
  ])
) as Record<ReturnDecisionAction, ReturnDecisionTransition>;

export function returnDecisionTransitionAllowed(action: ReturnDecisionAction, status: ReturnDecisionStatus): boolean {
  return RETURN_DECISION_TRANSITIONS[action].from.includes(status);
}

/** Only a Draft can be edited; submitting locks it. */
export function returnDecisionIsEditable(status: ReturnDecisionStatus): boolean {
  return status === "Draft";
}

/** What the signed-in user may do — presentation only. */
export type ReturnDecisionAbilities = {
  create: boolean;
  edit: boolean;
  submit: boolean;
  approve: boolean;
  reject: boolean;
  cancel: boolean;
  close: boolean;
};

export function returnDecisionAbilities(permissions: Iterable<string>, side: "SALES" | "PURCHASE" = "SALES"): ReturnDecisionAbilities {
  const held = permissions instanceof Set ? permissions : new Set(permissions);
  const can = (step: string) => held.has(`${side}_RETURN_DECISION_${step}`);
  return {
    create: can("CREATE"),
    edit: can("EDIT"),
    submit: can("SUBMIT"),
    approve: can("APPROVE"),
    reject: can("APPROVE"),
    cancel: can("CANCEL"),
    close: can("CLOSE"),
  };
}

/** The transitions this user may run in this status. */
export function availableReturnDecisionActions(status: ReturnDecisionStatus, can: ReturnDecisionAbilities): ReturnDecisionAction[] {
  return RETURN_DECISION_ACTIONS.filter((a) => returnDecisionTransitionAllowed(a, status) && can[a]);
}

export const RETURN_DECISION_STATUS_TEXT: Record<ReturnDecisionStatus, string> = {
  Draft: "Draft",
  Submitted: "Diajukan",
  Open: "Open",
  Closed: "Ditutup",
  Cancelled: "Dibatalkan",
  Rejected: "Ditolak",
};

export const RETURN_DECISION_STATUS_BADGE: Record<ReturnDecisionStatus, string> = {
  Draft: "s-warn",
  Submitted: "s-info",
  Open: "s-ok",
  Closed: "s-mute",
  Cancelled: "s-mute",
  Rejected: "s-bad",
};

/** The final steps that carry a reason, and how the form introduces it. */
export const RETURN_DECISION_REASON_TEXT: Partial<Record<ReturnDecisionStatus, string>> = {
  Cancelled: "Dibatalkan",
  Rejected: "Ditolak",
  Closed: "Ditutup",
};
