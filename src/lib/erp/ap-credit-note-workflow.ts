/**
 * The Credit Note Pembelian's lifecycle and arithmetic, written once and read
 * by both sides (P393, `Purchase-Return-Plan.md` §6, PD1): the Credit Note
 * Penjualan's (P292) with the roles reversed.
 *
 *   Draft ──post──> Posted
 *     │
 *     └──cancel──> Cancelled
 *
 * Posting reverses what the Invoice Pembelian booked for the goods sent back:
 * the value waiting on Penampung Retur Pembelian, PPN Masukan and the PPh withheld, and lowers
 * Hutang Usaha through a Retur AP item, an open supplier credit (P330).
 *
 * Client-safe on purpose — no `server-only`, no database import.
 */
import type { ActionTone } from "./header-actions";
import type { IconName } from "@/components/icon";
import type { PermissionCode } from "./permissions";
import { percentOf } from "./sales-tax";
import {
  CREDIT_NOTE_HOLDS,
  CREDIT_NOTE_STATUS_BADGE,
  CREDIT_NOTE_STATUS_TEXT,
  creditNoteIsEditable,
  type CreditNoteAction,
  type CreditNoteStatus,
} from "./ar-credit-note-workflow";

export { CREDIT_NOTE_HOLDS, CREDIT_NOTE_STATUS_BADGE, CREDIT_NOTE_STATUS_TEXT, creditNoteIsEditable };
export type { CreditNoteAction, CreditNoteStatus };
export const PURCHASE_CREDIT_NOTE_ACTIONS: CreditNoteAction[] = ["cancel", "post"];

export type PurchaseCreditNoteTransition = {
  label: string;
  permission: PermissionCode;
  from: CreditNoteStatus[];
  to: CreditNoteStatus;
  icon: IconName;
  tone: ActionTone;
  title: string;
  body: string;
  confirmLabel: string;
  reason?: string;
  done: string;
};

export const PURCHASE_CREDIT_NOTE_TRANSITIONS: Record<CreditNoteAction, PurchaseCreditNoteTransition> = {
  post: {
    label: "Posting",
    permission: "PURCHASE_CREDIT_NOTE_POST",
    from: ["Draft"],
    to: "Posted",
    icon: "check",
    tone: "primary",
    title: "Posting Credit Note Pembelian",
    body:
      "Penampung Retur Pembelian, PPN Masukan dan PPh atas barang yang diganti uang dikurangi, dan hutang ke supplier turun " +
      "dengan journal di bawah ini pada Tanggal Credit Note. Nilainya menjadi kredit supplier yang terbuka; Invoice asal tidak " +
      "terpotong. Credit Note yang sudah diposting tidak dapat diubah atau dibatalkan.",
    confirmLabel: "Ya, Posting",
    done: "Credit Note Pembelian diposting",
  },
  cancel: {
    label: "Batalkan",
    permission: "PURCHASE_CREDIT_NOTE_CANCEL",
    from: ["Draft"],
    to: "Cancelled",
    icon: "block",
    tone: "danger",
    title: "Batalkan Credit Note Pembelian",
    body: "Draft ditandai Dibatalkan; barang Ganti Uang-nya kembali menunggu Credit Note. Tidak ada journal yang dibuat. Status ini final.",
    confirmLabel: "Ya, Batalkan",
    reason: "Mengapa Credit Note ini dibatalkan…",
    done: "Credit Note Pembelian dibatalkan",
  },
};

export function purchaseCreditNoteTransitionAllowed(action: CreditNoteAction, status: CreditNoteStatus): boolean {
  return PURCHASE_CREDIT_NOTE_TRANSITIONS[action].from.includes(status);
}

export type PurchaseCreditNoteAbilities = { create: boolean; edit: boolean; post: boolean; cancel: boolean };

export function purchaseCreditNoteAbilities(permissions: Iterable<string>): PurchaseCreditNoteAbilities {
  const held = permissions instanceof Set ? permissions : new Set(permissions);
  return {
    create: held.has("PURCHASE_CREDIT_NOTE_CREATE"),
    edit: held.has("PURCHASE_CREDIT_NOTE_EDIT"),
    post: held.has("PURCHASE_CREDIT_NOTE_POST"),
    cancel: held.has("PURCHASE_CREDIT_NOTE_CANCEL"),
  };
}

export function availablePurchaseCreditNoteActions(status: CreditNoteStatus, can: PurchaseCreditNoteAbilities): CreditNoteAction[] {
  return PURCHASE_CREDIT_NOTE_ACTIONS.filter((a) => purchaseCreditNoteTransitionAllowed(a, status) && can[a]);
}

/**
 * The PPh given back for one Jenis PPh (B31): the PPh on all the net DPP credited
 * so far less the PPh on what was credited before, so the credits of an Invoice
 * add up to exactly the PPh it withheld on those lines (`tax_concept.md` §7.5).
 */
export function creditedPph(rate: number, netBefore: number, net: number, scale = 1): number {
  const on = (dpp: number) => percentOf(Math.round(dpp * scale), rate) / scale;
  return Math.round((on(netBefore + net) - on(netBefore)) * scale) / scale;
}
