/**
 * The Stock Adjustment's lifecycle, written once and read by both sides (P318,
 * P357: a direct correction, no approval).
 *
 *   Draft ──post──> Posted
 *     └──cancel──> Cancelled
 *
 * Posting checks every line against the stock balance again and moves the
 * differences at the moving average. Batalkan asks for a reason and is final.
 *
 * Client-safe on purpose — no `server-only`, no database import.
 */
import type { IconName } from "@/components/icon";
import type { ActionTone } from "./header-actions";
import type { PermissionCode } from "./permissions";

export type StockAdjustmentStatus = "Draft" | "Posted" | "Cancelled";
export type StockAdjustmentAction = "post" | "cancel";
export const STOCK_ADJUSTMENT_ACTIONS: StockAdjustmentAction[] = ["cancel", "post"];

export type StockAdjustmentTransition = {
  label: string;
  permission: PermissionCode;
  from: StockAdjustmentStatus[];
  to: StockAdjustmentStatus;
  icon: IconName;
  tone: ActionTone;
  title: string;
  body: string;
  confirmLabel: string;
  /** The reason the step asks for, which is stored and shown — its prompt. */
  reason?: string;
  done: string;
};

export const STOCK_ADJUSTMENT_TRANSITIONS: Record<StockAdjustmentAction, StockAdjustmentTransition> = {
  post: {
    label: "Posting",
    permission: "STOCK_ADJUSTMENT_POST",
    from: ["Draft"],
    to: "Posted",
    icon: "check",
    tone: "primary",
    title: "Posting Stock Adjustment",
    body: "Stok setiap baris menjadi Qty Baru pada Tanggal, selisihnya dinilai pada harga rata-rata, dengan journal di bawah ini. Stock Adjustment yang sudah diposting tidak dapat diubah atau dibatalkan.",
    confirmLabel: "Ya, Posting",
    done: "Stock Adjustment diposting",
  },
  cancel: {
    label: "Batalkan",
    permission: "STOCK_ADJUSTMENT_CANCEL",
    from: ["Draft"],
    to: "Cancelled",
    icon: "block",
    tone: "danger",
    title: "Batalkan Stock Adjustment",
    body: "Draft ditandai Dibatalkan dan tidak dapat dipakai lagi. Status ini final.",
    confirmLabel: "Ya, Batalkan",
    reason: "Mengapa Stock Adjustment ini dibatalkan…",
    done: "Stock Adjustment dibatalkan",
  },
};

export const stockAdjustmentIsEditable = (s: StockAdjustmentStatus) => s === "Draft";

export type StockAdjustmentAbilities = { create: boolean; edit: boolean; post: boolean; cancel: boolean };

export function stockAdjustmentAbilities(permissions: Iterable<string>): StockAdjustmentAbilities {
  const held = permissions instanceof Set ? permissions : new Set(permissions);
  return {
    create: held.has("STOCK_ADJUSTMENT_CREATE"),
    edit: held.has("STOCK_ADJUSTMENT_EDIT"),
    post: held.has("STOCK_ADJUSTMENT_POST"),
    cancel: held.has("STOCK_ADJUSTMENT_CANCEL"),
  };
}

export function availableStockAdjustmentActions(status: StockAdjustmentStatus, can: StockAdjustmentAbilities): StockAdjustmentAction[] {
  return STOCK_ADJUSTMENT_ACTIONS.filter((a) => STOCK_ADJUSTMENT_TRANSITIONS[a].from.includes(status) && can[a]);
}

export const STOCK_ADJUSTMENT_STATUS_TEXT: Record<StockAdjustmentStatus, string> = {
  Draft: "Draft",
  Posted: "Diposting",
  Cancelled: "Dibatalkan",
};

export const STOCK_ADJUSTMENT_STATUS_BADGE: Record<StockAdjustmentStatus, string> = {
  Draft: "s-warn",
  Posted: "s-ok",
  Cancelled: "s-mute",
};
