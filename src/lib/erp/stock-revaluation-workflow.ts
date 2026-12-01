/**
 * The Stock Revaluation's lifecycle (P356), written once and read by both sides.
 *
 *   Draft ──post──> Posted
 *     └──cancel──> Cancelled
 *
 * Posting changes each item pool's value without moving a unit, so its average
 * moves. Its own permissions, apart from the Stock Adjustment's quantity count:
 * a value correction is finance's, a count the warehouse's.
 *
 * Client-safe on purpose — no `server-only`, no database import.
 */
import type { IconName } from "@/components/icon";
import type { ActionTone } from "./header-actions";
import type { PermissionCode } from "./permissions";

export type StockRevaluationStatus = "Draft" | "Posted" | "Cancelled";
export type StockRevaluationAction = "post" | "cancel";
export const STOCK_REVALUATION_ACTIONS: StockRevaluationAction[] = ["cancel", "post"];

export type StockRevaluationTransition = {
  label: string;
  permission: PermissionCode;
  from: StockRevaluationStatus[];
  to: StockRevaluationStatus;
  icon: IconName;
  tone: ActionTone;
  title: string;
  body: string;
  confirmLabel: string;
  reason?: string;
  done: string;
};

export const STOCK_REVALUATION_TRANSITIONS: Record<StockRevaluationAction, StockRevaluationTransition> = {
  post: {
    label: "Posting",
    permission: "STOCK_REVALUATION_POST",
    from: ["Draft"],
    to: "Posted",
    icon: "check",
    tone: "primary",
    title: "Posting Stock Revaluation",
    body: "Nilai persediaan tiap barang berubah pada Tanggal tanpa kuantitas, sehingga rata-ratanya berubah, dengan journal di bawah ini. Stock Revaluation yang sudah diposting tidak dapat diubah atau dibatalkan.",
    confirmLabel: "Ya, Posting",
    done: "Stock Revaluation diposting",
  },
  cancel: {
    label: "Batalkan",
    permission: "STOCK_REVALUATION_CANCEL",
    from: ["Draft"],
    to: "Cancelled",
    icon: "block",
    tone: "danger",
    title: "Batalkan Stock Revaluation",
    body: "Draft ditandai Dibatalkan dan tidak dapat dipakai lagi. Status ini final.",
    confirmLabel: "Ya, Batalkan",
    reason: "Mengapa Stock Revaluation ini dibatalkan…",
    done: "Stock Revaluation dibatalkan",
  },
};

export const stockRevaluationIsEditable = (s: StockRevaluationStatus) => s === "Draft";

export type StockRevaluationAbilities = { create: boolean; edit: boolean; post: boolean; cancel: boolean };

export function stockRevaluationAbilities(permissions: Iterable<string>): StockRevaluationAbilities {
  const held = permissions instanceof Set ? permissions : new Set(permissions);
  return {
    create: held.has("STOCK_REVALUATION_CREATE"),
    edit: held.has("STOCK_REVALUATION_EDIT"),
    post: held.has("STOCK_REVALUATION_POST"),
    cancel: held.has("STOCK_REVALUATION_CANCEL"),
  };
}

export function availableStockRevaluationActions(status: StockRevaluationStatus, can: StockRevaluationAbilities): StockRevaluationAction[] {
  return STOCK_REVALUATION_ACTIONS.filter((a) => STOCK_REVALUATION_TRANSITIONS[a].from.includes(status) && can[a]);
}

export const STOCK_REVALUATION_STATUS_TEXT: Record<StockRevaluationStatus, string> = {
  Draft: "Draft",
  Posted: "Diposting",
  Cancelled: "Dibatalkan",
};

export const STOCK_REVALUATION_STATUS_BADGE: Record<StockRevaluationStatus, string> = {
  Draft: "s-warn",
  Posted: "s-ok",
  Cancelled: "s-mute",
};
