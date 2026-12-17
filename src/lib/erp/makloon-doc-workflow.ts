/**
 * The lifecycles of the Makloon documents (Makloon-Plan.md steps 2–4), written
 * once and read by both sides. Each is a Draft that takes one step, or is
 * cancelled with a reason:
 *
 *   Penerimaan Barang Jadi  Draft ──receive──> Received   (stock in at 0, no journal)
 *   Pemakaian Bahan         Draft ──post────> Posted      (stock out, Dr WIP / Cr Persediaan)
 *   Pengeluaran Biaya       Draft ──post────> Posted      (Kas & Bank out, Dr Beban / Cr Kas & Bank)
 *              every one    Draft ──cancel──> Cancelled
 *
 * Client-safe on purpose — no `server-only`, no database import.
 */
import type { IconName } from "@/components/icon";
import type { ActionTone } from "./header-actions";
import type { PermissionCode } from "./permissions";

export type MakloonDocKind = "receipt" | "issue" | "cost-payment";
export type MakloonDocStatus = "Draft" | "Received" | "Posted" | "Cancelled";
/** `step` is the one forward step: Terima on a receipt, Posting on the others. */
export type MakloonDocAction = "step" | "cancel";

export type MakloonDocTransition = {
  label: string;
  permission: PermissionCode;
  from: MakloonDocStatus[];
  to: MakloonDocStatus;
  icon: IconName;
  tone: ActionTone;
  title: string;
  body: string;
  confirmLabel: string;
  reason?: string;
  done: string;
};

type Kind = {
  /** The document's name on screen. */
  name: string;
  base: string;
  /** The table, for the audit trail and the document type. */
  table: "mkl_receipt" | "mkl_issue" | "mkl_cost_payment";
  /** Whether the step writes a journal, so its confirmation shows one by dry run (P103). */
  journal: boolean;
  transitions: Record<MakloonDocAction, MakloonDocTransition>;
  permissions: { view: PermissionCode; create: PermissionCode; edit: PermissionCode };
};

const cancel = (name: string, permission: PermissionCode): MakloonDocTransition => ({
  label: "Batalkan",
  permission,
  from: ["Draft"],
  to: "Cancelled",
  icon: "block",
  tone: "danger",
  title: `Batalkan ${name}`,
  body: "Draft ditandai Dibatalkan dan tidak dapat dipakai lagi. Status ini final.",
  confirmLabel: "Ya, Batalkan",
  reason: `Mengapa ${name} ini dibatalkan…`,
  done: `${name} dibatalkan`,
});

export const MAKLOON_DOC: Record<MakloonDocKind, Kind> = {
  receipt: {
    name: "Penerimaan Barang Jadi",
    base: "/makloon/receipt",
    table: "mkl_receipt",
    journal: false,
    permissions: { view: "MAKLOON_RECEIPT_VIEW", create: "MAKLOON_RECEIPT_CREATE", edit: "MAKLOON_RECEIPT_EDIT" },
    transitions: {
      step: {
        label: "Terima",
        permission: "MAKLOON_RECEIPT_RECEIVE",
        from: ["Draft"],
        to: "Received",
        icon: "check",
        tone: "primary",
        title: "Terima Barang Jadi",
        body: "Barang jadi masuk gudang pada Tanggal Terima dengan nilai 0, tanpa journal; nilainya dibentuk di Penutupan HPP Makloon fiscal period-nya. No. Stok yang kosong diberi nomor otomatis. Penerimaan yang sudah diterima tidak dapat diubah atau dibatalkan.",
        confirmLabel: "Ya, Terima",
        done: "Barang jadi diterima",
      },
      cancel: cancel("Penerimaan Barang Jadi", "MAKLOON_RECEIPT_CANCEL"),
    },
  },
  issue: {
    name: "Pemakaian Bahan",
    base: "/makloon/issue",
    table: "mkl_issue",
    journal: true,
    permissions: { view: "MAKLOON_ISSUE_VIEW", create: "MAKLOON_ISSUE_CREATE", edit: "MAKLOON_ISSUE_EDIT" },
    transitions: {
      step: {
        label: "Posting",
        permission: "MAKLOON_ISSUE_POST",
        from: ["Draft"],
        to: "Posted",
        icon: "check",
        tone: "primary",
        title: "Posting Pemakaian Bahan",
        body: "Bahan keluar gudang pada harga rata-rata bergerak dan menjadi WIP kelompoknya. Pemakaian yang sudah diposting tidak dapat diubah atau dibatalkan.",
        confirmLabel: "Ya, Posting",
        done: "Pemakaian Bahan diposting",
      },
      cancel: cancel("Pemakaian Bahan", "MAKLOON_ISSUE_CANCEL"),
    },
  },
  "cost-payment": {
    name: "Pengeluaran Biaya",
    base: "/makloon/cost-payment",
    table: "mkl_cost_payment",
    journal: true,
    permissions: { view: "MAKLOON_COST_PAYMENT_VIEW", create: "MAKLOON_COST_PAYMENT_CREATE", edit: "MAKLOON_COST_PAYMENT_EDIT" },
    transitions: {
      step: {
        label: "Posting",
        permission: "MAKLOON_COST_PAYMENT_POST",
        from: ["Draft"],
        to: "Posted",
        icon: "check",
        tone: "primary",
        title: "Posting Pengeluaran Biaya",
        body: "Dana keluar dari Kas & Bank sebesar biaya ditambah biaya bank, dan setiap biaya masuk BOP Makloon bulan ini. Pengeluaran yang sudah diposting tidak dapat diubah atau dibatalkan.",
        confirmLabel: "Ya, Posting",
        done: "Pengeluaran Biaya diposting",
      },
      cancel: cancel("Pengeluaran Biaya", "MAKLOON_COST_PAYMENT_CANCEL"),
    },
  },
};

export const MAKLOON_DOC_ACTIONS: MakloonDocAction[] = ["cancel", "step"];
export const makloonDocIsEditable = (s: MakloonDocStatus) => s === "Draft";

export type MakloonDocAbilities = { create: boolean; edit: boolean; step: boolean; cancel: boolean };

export function makloonDocAbilities(kind: MakloonDocKind, permissions: Iterable<string>): MakloonDocAbilities {
  const held = permissions instanceof Set ? permissions : new Set(permissions);
  const k = MAKLOON_DOC[kind];
  return {
    create: held.has(k.permissions.create),
    edit: held.has(k.permissions.edit),
    step: held.has(k.transitions.step.permission),
    cancel: held.has(k.transitions.cancel.permission),
  };
}

export function availableMakloonDocActions(kind: MakloonDocKind, status: MakloonDocStatus, can: MakloonDocAbilities): MakloonDocAction[] {
  return MAKLOON_DOC_ACTIONS.filter((a) => MAKLOON_DOC[kind].transitions[a].from.includes(status) && can[a]);
}

export const MAKLOON_DOC_STATUS_TEXT: Record<MakloonDocStatus, string> = {
  Draft: "Draft",
  Received: "Diterima",
  Posted: "Diposting",
  Cancelled: "Dibatalkan",
};

export const MAKLOON_DOC_STATUS_BADGE: Record<MakloonDocStatus, string> = {
  Draft: "s-warn",
  Received: "s-ok",
  Posted: "s-ok",
  Cancelled: "s-mute",
};
